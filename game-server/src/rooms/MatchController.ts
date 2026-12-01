import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import {
  HEAL_CONSTANTS,
  SIMULATION_CONSTANTS,
  type CompletedMatchPlayerInput,
  type MatchOutcome,
  type MultiplayerMode,
  type PrivateMatchConfig,
  type TeamSide,
} from '../../../shared/multiplayerTypes.js';
import { buildDuelSpawns, buildTeamBattleSpawns } from '../../../shared/mapLayout.js';
import type { MatchRepository } from '../db/repositories/MatchRepository.js';
import type { RoomRepository } from '../db/repositories/RoomRepository.js';
import { TeamBalancer, type TeamCountSnapshot } from '../services/TeamBalancer.js';
import type { GameState } from '../state/GameState.js';
import type { PlayerState } from '../state/PlayerState.js';

export interface MatchLifecycleCallbacks {
  onMatchCountdownStarted?: (seconds: number) => void;
  onMatchStarted?: (matchId: string) => void;
  onMatchEnded?: (summary: {
    matchId: string;
    winnerTeam: TeamSide | 'DRAW';
    winnerPlayerId: string | null;
    tatmadawScore: number;
    eaoScore: number;
    durationSec: number;
  }) => void;
}

export class MatchController {
  private currentMatchId: string | null = null;
  private matchStartedAt: Date | null = null;
  private persistingEnd = false;
  private tatmadawSpawnCursor = 0;
  private eaoSpawnCursor = 0;

  public constructor(
    private readonly state: GameState,
    private readonly roomRepo: RoomRepository | null,
    private readonly matchRepo: MatchRepository | null,
    private readonly logger: Logger,
    private readonly callbacks: MatchLifecycleCallbacks = {}
  ) {}

  public getTeamCounts(): TeamCountSnapshot {
    let tatmadaw = 0;
    let eao = 0;
    this.state.players.forEach((p) => {
      if (p.team === 'TATMADAW') tatmadaw++;
      else eao++;
    });
    return { tatmadaw, eao };
  }

  public countConnectedPlayers(): number {
    let n = 0;
    this.state.players.forEach((p) => {
      if (p.connected) n++;
    });
    return n;
  }

  public allPlayersReady(): boolean {
    if (this.state.players.size === 0) return false;
    let readyCount = 0;
    let connectedCount = 0;
    this.state.players.forEach((p) => {
      if (p.connected) {
        connectedCount++;
        if (p.ready) readyCount++;
      }
    });
    return connectedCount > 0 && readyCount === connectedCount;
  }

  public canStartMatch(requesterPlayerId: string): { ok: true } | { ok: false; reason: string } {
    if (requesterPlayerId !== this.state.hostPlayerId) {
      return { ok: false, reason: 'Only the room host can start the match' };
    }
    if (this.state.status !== 'LOBBY') {
      return { ok: false, reason: `Room is currently ${this.state.status}, cannot start` };
    }
    const counts = this.getTeamCounts();
    const balanceCheck = TeamBalancer.validateStartBalance(this.state.mode as MultiplayerMode, counts);
    if (!balanceCheck.ok) {
      return balanceCheck;
    }
    if (!this.allPlayersReady()) {
      return { ok: false, reason: 'All connected players must be READY before starting' };
    }
    return { ok: true };
  }

  public async beginCountdown(requesterPlayerId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const check = this.canStartMatch(requesterPlayerId);
    if (!check.ok) return check;

    if (this.roomRepo && this.state.roomId) {
      await this.roomRepo.transitionStatus(this.state.roomId, 'LOBBY', 'COUNTDOWN');
    }
    this.state.status = 'COUNTDOWN';
    this.state.countdownSec = SIMULATION_CONSTANTS.COUNTDOWN_DURATION_SEC;
    this.callbacks.onMatchCountdownStarted?.(this.state.countdownSec);
    return { ok: true };
  }

  public async cancelCountdownToLobby(): Promise<void> {
    if (this.state.status !== 'COUNTDOWN') return;
    if (this.roomRepo && this.state.roomId) {
      await this.roomRepo.transitionStatus(this.state.roomId, 'COUNTDOWN', 'LOBBY');
    }
    this.state.status = 'LOBBY';
    this.state.countdownSec = 0;
  }

  public async updateConfig(
    requesterPlayerId: string,
    patch: Partial<Pick<PrivateMatchConfig, 'matchDurationSec' | 'scoreLimit' | 'mapId'>>
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (requesterPlayerId !== this.state.hostPlayerId) {
      return { ok: false, reason: 'Only host can change match configuration' };
    }
    if (this.state.status !== 'LOBBY') {
      return { ok: false, reason: 'Match configuration can only change in LOBBY' };
    }

    if (typeof patch.matchDurationSec === 'number') {
      this.state.matchDurationSec = Math.max(
        SIMULATION_CONSTANTS.MIN_MATCH_DURATION_SEC,
        Math.min(SIMULATION_CONSTANTS.MAX_MATCH_DURATION_SEC, Math.round(patch.matchDurationSec))
      );
      this.state.matchTimerSec = this.state.matchDurationSec;
    }
    if (typeof patch.scoreLimit === 'number') {
      const minLimit = this.state.mode === 'DUEL_1V1' ? 3 : 10;
      const maxLimit = this.state.mode === 'DUEL_1V1' ? 30 : 150;
      this.state.scoreLimit = Math.max(minLimit, Math.min(maxLimit, Math.round(patch.scoreLimit)));
    }
    if (patch.mapId) {
      this.state.mapId = patch.mapId;
    }

    if (this.roomRepo && this.state.roomId) {
      await this.roomRepo.updateConfig(this.state.roomId, {
        mode: this.state.mode as MultiplayerMode,
        matchDurationSec: this.state.matchDurationSec,
        scoreLimit: this.state.scoreLimit,
        mapId: this.state.mapId,
      });
    }
    return { ok: true };
  }

  public async stepLifecycle(dt: number): Promise<void> {
    if (this.state.status === 'COUNTDOWN') {
      const counts = this.getTeamCounts();
      const valid = TeamBalancer.validateStartBalance(this.state.mode as MultiplayerMode, counts);
      if (!valid.ok) {
        await this.cancelCountdownToLobby();
        return;
      }
      this.state.countdownSec = Math.max(0, this.state.countdownSec - dt);
      if (this.state.countdownSec <= 0) {
        await this.startActiveMatch();
      }
      return;
    }

    if (this.state.status === 'IN_PROGRESS') {
      this.state.matchTimerSec = Math.max(0, this.state.matchTimerSec - dt);
      const winner = this.evaluateVictoryCondition();
      if (winner) {
        await this.finishMatch(winner.winnerTeam, winner.winnerPlayerId);
      }
    }
  }

  public pickSpawnForTeam(team: TeamSide): { pos: readonly [number, number, number]; yaw: number } {
    const spawns =
      this.state.mode === 'DUEL_1V1'
        ? buildDuelSpawns(this.state.mapId)
        : buildTeamBattleSpawns(this.state.mapId);
    const sideSpawns = spawns.filter((s) => s.team === team);
    const pool = sideSpawns.length > 0 ? sideSpawns : spawns;
    const cursor = team === 'TATMADAW' ? this.tatmadawSpawnCursor++ : this.eaoSpawnCursor++;
    const picked = pool[cursor % pool.length];
    return { pos: picked.pos, yaw: picked.yaw };
  }

  public spawnPlayerAtTeamPoint(player: PlayerState, withSpawnProtection = true): void {
    const spawn = this.pickSpawnForTeam(player.team as TeamSide);
    player.x = spawn.pos[0];
    player.y = spawn.pos[1];
    player.z = spawn.pos[2];
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    player.yaw = spawn.yaw;
    player.pitch = 0;
    player.stance = 'STAND';
    player.hp = player.maxHp;
    player.alive = true;
    player.isReloading = false;
    player.medkits = HEAL_CONSTANTS.STARTING_MEDKITS;
    player.isHealing = false;
    player.healProgress = 0;
    player.vehicleId = '';
    player.seatIndex = -1;
    player.respawnTimerSec = 0;
    player.spawnProtectSec = withSpawnProtection ? SIMULATION_CONSTANTS.SPAWN_PROTECTION_SEC : 0;
  }

  private async startActiveMatch(): Promise<void> {
    if (this.roomRepo && this.state.roomId) {
      await this.roomRepo.transitionStatus(this.state.roomId, 'COUNTDOWN', 'IN_PROGRESS');
    }
    this.currentMatchId = randomUUID();
    this.matchStartedAt = new Date();
    this.persistingEnd = false;

    this.state.status = 'IN_PROGRESS';
    this.state.countdownSec = 0;
    this.state.matchTimerSec = this.state.matchDurationSec;
    this.state.tatmadawScore = 0;
    this.state.eaoScore = 0;
    this.state.winnerTeam = '';
    this.state.winnerPlayerId = '';
    this.state.killFeed.splice(0, this.state.killFeed.length);

    this.state.players.forEach((p) => {
      p.kills = 0;
      p.deaths = 0;
      p.headshots = 0;
      p.damageDealt = 0;
      p.score = 0;
      this.spawnPlayerAtTeamPoint(p, true);
    });

    this.callbacks.onMatchStarted?.(this.currentMatchId);
  }

  private evaluateVictoryCondition(): {
    winnerTeam: TeamSide | 'DRAW';
    winnerPlayerId: string | null;
  } | null {
    if (this.state.mode === 'DUEL_1V1') {
      let leader: PlayerState | null = null;
      this.state.players.forEach((p) => {
        if (!leader || p.kills > leader.kills) leader = p;
      });
      const top = leader as PlayerState | null;
      if (top && top.kills >= this.state.scoreLimit) {
        return { winnerTeam: top.team as TeamSide, winnerPlayerId: top.playerId };
      }
      if (this.state.matchTimerSec <= 0) {
        if (this.state.tatmadawScore === this.state.eaoScore) {
          return { winnerTeam: 'DRAW', winnerPlayerId: null };
        }
        const winTeam: TeamSide =
          this.state.tatmadawScore > this.state.eaoScore ? 'TATMADAW' : 'EAO';
        let winPlayer: string | null = null;
        this.state.players.forEach((p) => {
          if (p.team === winTeam) winPlayer = p.playerId;
        });
        return { winnerTeam: winTeam, winnerPlayerId: winPlayer };
      }
      return null;
    }

    // 5v5 TEAM BATTLE
    if (this.state.tatmadawScore >= this.state.scoreLimit) {
      return { winnerTeam: 'TATMADAW', winnerPlayerId: null };
    }
    if (this.state.eaoScore >= this.state.scoreLimit) {
      return { winnerTeam: 'EAO', winnerPlayerId: null };
    }
    if (this.state.matchTimerSec <= 0) {
      if (this.state.tatmadawScore === this.state.eaoScore) {
        return { winnerTeam: 'DRAW', winnerPlayerId: null };
      }
      return {
        winnerTeam: this.state.tatmadawScore > this.state.eaoScore ? 'TATMADAW' : 'EAO',
        winnerPlayerId: null,
      };
    }
    return null;
  }

  public async finishMatch(winnerTeam: TeamSide | 'DRAW', winnerPlayerId: string | null): Promise<void> {
    if (this.persistingEnd || this.state.status === 'ENDED' || this.state.status === 'CLOSED') {
      return;
    }
    this.persistingEnd = true;
    this.state.status = 'ENDED';
    this.state.winnerTeam = winnerTeam;
    this.state.winnerPlayerId = winnerPlayerId ?? '';

    const endedAt = new Date();
    const startedAt = this.matchStartedAt ?? endedAt;
    const durationSec = Math.max(
      1,
      Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)
    );
    const matchId = this.currentMatchId ?? randomUUID();

    if (this.matchRepo && this.state.roomId) {
      let hasBot = false;
      const players: CompletedMatchPlayerInput[] = [];
      this.state.players.forEach((p) => {
        if (p.isBot) {
          hasBot = true;
          return;
        }
        let result: MatchOutcome = 'DRAW';
        if (winnerTeam !== 'DRAW') {
          result = p.team === winnerTeam ? 'WIN' : 'LOSS';
        }
        players.push({
          playerId: p.playerId,
          team: p.team as TeamSide,
          kills: p.kills,
          deaths: p.deaths,
          headshots: p.headshots,
          damageDealt: p.damageDealt,
          score: p.score,
          result,
        });
      });

      if (!hasBot) {
        try {
          await this.matchRepo.recordCompletedMatchAtomic({
            matchId,
            roomId: this.state.roomId,
            mode: this.state.mode as MultiplayerMode,
            winnerTeam,
            winnerPlayerId,
            tatmadawScore: this.state.tatmadawScore,
            eaoScore: this.state.eaoScore,
            durationSec,
            startedAt,
            endedAt,
            players,
          });
        } catch (err) {
          this.logger.error({ err, matchId, roomId: this.state.roomId }, 'Failed to persist completed match');
        }
      }
    }

    this.callbacks.onMatchEnded?.({
      matchId,
      winnerTeam,
      winnerPlayerId,
      tatmadawScore: this.state.tatmadawScore,
      eaoScore: this.state.eaoScore,
      durationSec,
    });
  }

  public async returnEndedRoomToLobby(requesterPlayerId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (requesterPlayerId !== this.state.hostPlayerId) {
      return { ok: false, reason: 'Only host can return room to lobby' };
    }
    if (this.state.status !== 'ENDED') {
      return { ok: false, reason: 'Room must be ENDED first' };
    }
    if (this.roomRepo && this.state.roomId) {
      await this.roomRepo.transitionStatus(this.state.roomId, 'ENDED', 'LOBBY');
    }
    this.state.status = 'LOBBY';
    this.state.winnerTeam = '';
    this.state.winnerPlayerId = '';
    this.state.matchTimerSec = this.state.matchDurationSec;
    this.state.vehicles.clear();
    this.state.players.forEach((p) => {
      p.ready = p.isBot;
      p.alive = true;
      p.hp = p.maxHp;
      p.medkits = HEAL_CONSTANTS.STARTING_MEDKITS;
      p.isHealing = false;
      p.healProgress = 0;
      p.vehicleId = '';
      p.seatIndex = -1;
    });
    return { ok: true };
  }
}
