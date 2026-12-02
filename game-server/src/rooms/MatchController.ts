import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import {
  HEAL_CONSTANTS,
  SIMULATION_CONSTANTS,
  type CompletedMatchPlayerInput,
  type DuelRuleset,
  type MatchOutcome,
  type MultiplayerMapId,
  type MultiplayerMode,
  type PrivateMatchConfig,
  type TeamSide,
} from '../../../shared/multiplayerTypes.js';
import { getNextZombieCityMapId } from '../../../shared/zombieOutbreak.js';
import { buildDuelSpawns, buildTeamBattleSpawns } from '../../../shared/mapLayout.js';
import type { MatchRepository } from '../db/repositories/MatchRepository.js';
import type { RoomRepository } from '../db/repositories/RoomRepository.js';
import { TeamBalancer, type TeamCountSnapshot } from '../services/TeamBalancer.js';
import type { GameState } from '../state/GameState.js';
import type { PlayerState } from '../state/PlayerState.js';

export interface MatchLifecycleCallbacks {
  onMatchCountdownStarted?: (seconds: number) => void;
  onMatchStarted?: (matchId: string) => void;
  onRoundStarted?: (roundNumber: number, sidesSwitched: boolean) => void;
  onRoundEnded?: (summary: {
    roundNumber: number;
    winnerTeam: TeamSide | 'DRAW';
    tatmadawScore: number;
    eaoScore: number;
    sidesSwitchedNext: boolean;
  }) => void;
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
  private sectorScoreTatmadaw = 0;
  private sectorScoreEao = 0;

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
    patch: Partial<Pick<PrivateMatchConfig, 'matchDurationSec' | 'scoreLimit' | 'mapId' | 'ruleset' | 'allySquadCount'>>
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (requesterPlayerId !== this.state.hostPlayerId) {
      return { ok: false, reason: 'Only host can change match configuration' };
    }
    if (this.state.status !== 'LOBBY') {
      return { ok: false, reason: 'Match configuration can only change in LOBBY' };
    }

    if (patch.ruleset && this.state.mode === 'DUEL_1V1') {
      this.state.ruleset = patch.ruleset;
      if (patch.ruleset === 'ELIMINATION_BO5') {
        this.state.scoreLimit = SIMULATION_CONSTANTS.DUEL_BO5_ROUNDS_TO_WIN;
        if (typeof patch.matchDurationSec !== 'number') {
          this.state.matchDurationSec = SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC;
          this.state.matchTimerSec = SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC;
        }
      } else if (patch.ruleset === 'SECTOR_CONTROL') {
        this.state.scoreLimit = SIMULATION_CONSTANTS.SECTOR_CONTROL_SCORE_LIMIT;
      } else if (typeof patch.scoreLimit !== 'number') {
        this.state.scoreLimit = SIMULATION_CONSTANTS.DUEL_DEFAULT_SCORE_LIMIT;
      }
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
      const maxLimit = this.state.mode === 'DUEL_1V1' ? 100 : 150;
      this.state.scoreLimit = Math.max(minLimit, Math.min(maxLimit, Math.round(patch.scoreLimit)));
    }
    if (patch.mapId) {
      this.state.mapId = patch.mapId;
    }
    if (typeof patch.allySquadCount === 'number' && this.state.mode === 'ZOMBIE_COOP') {
      this.state.allySquadCount = Math.max(
        0,
        Math.min(SIMULATION_CONSTANTS.ZOMBIE_MAX_ALLY_SQUAD, Math.round(patch.allySquadCount))
      );
    }

    if (this.roomRepo && this.state.roomId) {
      await this.roomRepo.updateConfig(this.state.roomId, {
        mode: this.state.mode as MultiplayerMode,
        matchDurationSec: this.state.matchDurationSec,
        scoreLimit: this.state.scoreLimit,
        mapId: this.state.mapId,
        ruleset: this.state.ruleset as DuelRuleset,
        allySquadCount: this.state.allySquadCount,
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
      if (this.state.mode === 'DUEL_1V1' && this.state.ruleset === 'ELIMINATION_BO5') {
        await this.stepEliminationBo5(dt);
        return;
      }

      this.state.matchTimerSec = Math.max(0, this.state.matchTimerSec - dt);
      if (this.state.mode === 'DUEL_1V1' && this.state.ruleset === 'SECTOR_CONTROL') {
        this.stepSectorControl(dt);
      }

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
    player.medkits =
      this.state.ruleset === 'ELIMINATION_BO5' ? 0 : HEAL_CONSTANTS.STARTING_MEDKITS;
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
    this.sectorScoreTatmadaw = 0;
    this.sectorScoreEao = 0;

    const isElimBo5 = this.state.mode === 'DUEL_1V1' && this.state.ruleset === 'ELIMINATION_BO5';

    this.state.status = 'IN_PROGRESS';
    this.state.countdownSec = 0;
    this.state.matchTimerSec = this.state.matchDurationSec;
    this.state.tatmadawScore = 0;
    this.state.eaoScore = 0;
    this.state.roundNumber = isElimBo5 ? 1 : 0;
    this.state.roundPhase = isElimBo5 ? 'PRE_ROUND' : 'ACTIVE';
    this.state.roundPhaseTimerSec = isElimBo5 ? SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC : 0;
    this.state.sidesSwitched = false;
    this.state.roundWinnerTeam = '';
    this.state.captureOwner = '';
    this.state.captureLeadingTeam = '';
    this.state.captureProgress = 0;
    this.state.captureContested = false;
    this.state.winnerTeam = '';
    this.state.winnerPlayerId = '';
    this.state.killFeed.splice(0, this.state.killFeed.length);

    this.state.players.forEach((p) => {
      p.kills = 0;
      p.deaths = 0;
      p.headshots = 0;
      p.damageDealt = 0;
      p.score = 0;
      p.roundWins = 0;
      p.roundDamageDealt = 0;
      this.spawnPlayerAtTeamPoint(p, !isElimBo5);
    });

    this.callbacks.onMatchStarted?.(this.currentMatchId);
    if (isElimBo5) {
      this.callbacks.onRoundStarted?.(1, false);
    }
  }

  private async stepEliminationBo5(dt: number): Promise<void> {
    if (this.state.roundPhase === 'PRE_ROUND') {
      this.state.roundPhaseTimerSec = Math.max(0, this.state.roundPhaseTimerSec - dt);
      if (this.state.roundPhaseTimerSec <= 0) {
        this.state.roundPhase = 'ACTIVE';
        this.state.roundPhaseTimerSec = 0;
      }
      return;
    }

    if (this.state.roundPhase === 'ACTIVE') {
      this.state.matchTimerSec = Math.max(0, this.state.matchTimerSec - dt);

      let tatAlive = 0;
      let eaoAlive = 0;
      let tatHp = 0;
      let eaoHp = 0;
      let tatDmg = 0;
      let eaoDmg = 0;

      this.state.players.forEach((p) => {
        if (p.team === 'TATMADAW') {
          if (p.alive) tatAlive++;
          tatHp += p.alive ? p.hp : 0;
          tatDmg += p.roundDamageDealt;
        } else {
          if (p.alive) eaoAlive++;
          eaoHp += p.alive ? p.hp : 0;
          eaoDmg += p.roundDamageDealt;
        }
      });

      if (tatAlive === 0 && eaoAlive === 0) {
        await this.concludeEliminationRound('DRAW');
        return;
      }
      if (tatAlive === 0 && eaoAlive > 0) {
        await this.concludeEliminationRound('EAO');
        return;
      }
      if (eaoAlive === 0 && tatAlive > 0) {
        await this.concludeEliminationRound('TATMADAW');
        return;
      }

      if (this.state.matchTimerSec <= 0) {
        if (tatHp > eaoHp) {
          await this.concludeEliminationRound('TATMADAW');
        } else if (eaoHp > tatHp) {
          await this.concludeEliminationRound('EAO');
        } else if (tatDmg > eaoDmg) {
          await this.concludeEliminationRound('TATMADAW');
        } else if (eaoDmg > tatDmg) {
          await this.concludeEliminationRound('EAO');
        } else {
          await this.concludeEliminationRound('DRAW');
        }
      }
      return;
    }

    if (this.state.roundPhase === 'ROUND_END') {
      this.state.roundPhaseTimerSec = Math.max(0, this.state.roundPhaseTimerSec - dt);
      if (this.state.roundPhaseTimerSec <= 0) {
        this.advanceEliminationRound();
      }
    }
  }

  private async concludeEliminationRound(winnerTeam: TeamSide | 'DRAW'): Promise<void> {
    this.state.roundPhase = 'ROUND_END';
    this.state.roundWinnerTeam = winnerTeam;
    this.state.roundPhaseTimerSec = SIMULATION_CONSTANTS.DUEL_ROUND_END_SEC;

    if (winnerTeam !== 'DRAW') {
      this.state.players.forEach((p) => {
        if (p.team === winnerTeam) {
          p.roundWins += 1;
          p.score += 100;
        }
      });
      if (winnerTeam === 'TATMADAW') {
        this.state.tatmadawScore += 1;
      } else {
        this.state.eaoScore += 1;
      }
    }

    const willSwitchSidesNext =
      !this.state.sidesSwitched &&
      this.state.roundNumber === SIMULATION_CONSTANTS.DUEL_SWITCH_SIDES_AFTER_ROUND;

    this.callbacks.onRoundEnded?.({
      roundNumber: this.state.roundNumber,
      winnerTeam,
      tatmadawScore: this.state.tatmadawScore,
      eaoScore: this.state.eaoScore,
      sidesSwitchedNext: willSwitchSidesNext,
    });

    const targetRoundsToWin = this.state.scoreLimit || SIMULATION_CONSTANTS.DUEL_BO5_ROUNDS_TO_WIN;
    const matchReachedWin =
      this.state.tatmadawScore >= targetRoundsToWin ||
      this.state.eaoScore >= targetRoundsToWin ||
      this.state.roundNumber >= SIMULATION_CONSTANTS.DUEL_BO5_MAX_ROUNDS;

    if (matchReachedWin) {
      let finalTeam: TeamSide | 'DRAW' = 'DRAW';
      let finalPlayerId: string | null = null;
      if (this.state.tatmadawScore > this.state.eaoScore) {
        finalTeam = 'TATMADAW';
      } else if (this.state.eaoScore > this.state.tatmadawScore) {
        finalTeam = 'EAO';
      } else {
        // After max 5 rounds with equal round score (due to a DRAW round), tiebreak by cumulative damage dealt
        let tatDmg = 0;
        let eaoDmg = 0;
        this.state.players.forEach((p) => {
          if (p.team === 'TATMADAW') tatDmg += p.damageDealt;
          else eaoDmg += p.damageDealt;
        });
        if (tatDmg > eaoDmg) finalTeam = 'TATMADAW';
        else if (eaoDmg > tatDmg) finalTeam = 'EAO';
      }
      if (finalTeam !== 'DRAW') {
        this.state.players.forEach((p) => {
          if (p.team === finalTeam) finalPlayerId = p.playerId;
        });
      }
      await this.finishMatch(finalTeam, finalPlayerId);
    }
  }

  private advanceEliminationRound(): void {
    this.state.roundNumber += 1;
    let switchedNow = false;
    if (
      !this.state.sidesSwitched &&
      this.state.roundNumber > SIMULATION_CONSTANTS.DUEL_SWITCH_SIDES_AFTER_ROUND
    ) {
      this.state.sidesSwitched = true;
      switchedNow = true;
      this.state.players.forEach((p) => {
        p.team = p.team === 'TATMADAW' ? 'EAO' : 'TATMADAW';
      });
      // Carry each player's personal roundWins over to their swapped side so Bo5 progress stays attached to the player
      let tatScore = 0;
      let eaoScore = 0;
      this.state.players.forEach((p) => {
        if (p.team === 'TATMADAW') tatScore = Math.max(tatScore, p.roundWins);
        else eaoScore = Math.max(eaoScore, p.roundWins);
      });
      this.state.tatmadawScore = tatScore;
      this.state.eaoScore = eaoScore;
    }

    this.state.roundPhase = 'PRE_ROUND';
    this.state.roundPhaseTimerSec = SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC;
    this.state.roundWinnerTeam = '';
    this.state.matchTimerSec = this.state.matchDurationSec;

    this.state.players.forEach((p) => {
      p.roundDamageDealt = 0;
      this.spawnPlayerAtTeamPoint(p, false);
    });

    this.callbacks.onRoundStarted?.(this.state.roundNumber, switchedNow);
  }

  private stepSectorControl(dt: number): void {
    const [cx, cz] = SIMULATION_CONSTANTS.SECTOR_CONTROL_CENTER;
    const radiusSq =
      SIMULATION_CONSTANTS.SECTOR_CONTROL_RADIUS_METERS *
      SIMULATION_CONSTANTS.SECTOR_CONTROL_RADIUS_METERS;

    let tatInside = 0;
    let eaoInside = 0;
    this.state.players.forEach((p) => {
      if (!p.alive || !p.connected) return;
      const dx = p.x - cx;
      const dz = p.z - cz;
      if (dx * dx + dz * dz <= radiusSq) {
        if (p.team === 'TATMADAW') tatInside++;
        else eaoInside++;
      }
    });

    if (tatInside > 0 && eaoInside > 0) {
      this.state.captureContested = true;
      return;
    }
    this.state.captureContested = false;

    const rate = SIMULATION_CONSTANTS.SECTOR_CONTROL_CAPTURE_RATE_PER_SEC * dt;
    if (tatInside > 0 || eaoInside > 0) {
      const capturer: TeamSide = tatInside > 0 ? 'TATMADAW' : 'EAO';
      if (this.state.captureOwner === '') {
        if (this.state.captureLeadingTeam === '' || this.state.captureLeadingTeam === capturer) {
          this.state.captureLeadingTeam = capturer;
          this.state.captureProgress = Math.min(100, this.state.captureProgress + rate);
          if (this.state.captureProgress >= 100) {
            this.state.captureOwner = capturer;
            this.state.captureProgress = 100;
          }
        } else {
          this.state.captureProgress = Math.max(0, this.state.captureProgress - rate);
          if (this.state.captureProgress <= 0) {
            this.state.captureLeadingTeam = capturer;
          }
        }
      } else if (this.state.captureOwner !== capturer) {
        this.state.captureProgress = Math.max(0, this.state.captureProgress - rate);
        if (this.state.captureProgress <= 0) {
          this.state.captureOwner = '';
          this.state.captureLeadingTeam = capturer;
        }
      } else {
        this.state.captureProgress = Math.min(100, this.state.captureProgress + rate);
      }
    }

    if (this.state.captureOwner === 'TATMADAW') {
      this.sectorScoreTatmadaw += SIMULATION_CONSTANTS.SECTOR_CONTROL_POINTS_PER_SEC * dt;
      this.state.tatmadawScore = Math.min(
        this.state.scoreLimit,
        Math.floor(this.sectorScoreTatmadaw)
      );
    } else if (this.state.captureOwner === 'EAO') {
      this.sectorScoreEao += SIMULATION_CONSTANTS.SECTOR_CONTROL_POINTS_PER_SEC * dt;
      this.state.eaoScore = Math.min(
        this.state.scoreLimit,
        Math.floor(this.sectorScoreEao)
      );
    }
  }

  private evaluateVictoryCondition(): {
    winnerTeam: TeamSide | 'DRAW';
    winnerPlayerId: string | null;
  } | null {
    if (this.state.mode === 'DUEL_1V1') {
      if (this.state.ruleset === 'SECTOR_CONTROL') {
        if (this.state.tatmadawScore >= this.state.scoreLimit) {
          return this.resolveTeamWinner('TATMADAW');
        }
        if (this.state.eaoScore >= this.state.scoreLimit) {
          return this.resolveTeamWinner('EAO');
        }
        if (this.state.matchTimerSec <= 0) {
          if (this.state.tatmadawScore !== this.state.eaoScore) {
            return this.resolveTeamWinner(
              this.state.tatmadawScore > this.state.eaoScore ? 'TATMADAW' : 'EAO'
            );
          }
          if (this.state.captureOwner === 'TATMADAW' || this.state.captureOwner === 'EAO') {
            return this.resolveTeamWinner(this.state.captureOwner);
          }
          return { winnerTeam: 'DRAW', winnerPlayerId: null };
        }
        return null;
      }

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
        return this.resolveTeamWinner(
          this.state.tatmadawScore > this.state.eaoScore ? 'TATMADAW' : 'EAO'
        );
      }
      return null;
    }

    // ZOMBIE CO-OP CITY LIBERATION (victory triggered by ZombieSimulationSystem on full city clear)
    if (this.state.mode === 'ZOMBIE_COOP') {
      if (this.state.matchTimerSec <= 0 && this.state.zombiePhase !== 'LIBERATED') {
        this.state.zombiePhase = 'FAILED';
        return { winnerTeam: 'EAO', winnerPlayerId: null };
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

  private resolveTeamWinner(team: TeamSide): {
    winnerTeam: TeamSide;
    winnerPlayerId: string | null;
  } {
    let winPlayer: string | null = null;
    this.state.players.forEach((p) => {
      if (p.team === team) winPlayer = p.playerId;
    });
    return { winnerTeam: team, winnerPlayerId: winPlayer };
  }

  public async finishMatch(winnerTeam: TeamSide | 'DRAW', winnerPlayerId: string | null): Promise<void> {
    if (this.persistingEnd || this.state.status === 'ENDED' || this.state.status === 'CLOSED') {
      return;
    }
    this.persistingEnd = true;
    this.state.status = 'ENDED';
    this.state.roundPhase = 'MATCH_END';
    this.state.roundPhaseTimerSec = 0;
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
            zombieCityClear:
              this.state.mode === 'ZOMBIE_COOP' && winnerTeam === 'TATMADAW'
                ? {
                    cityId: this.state.mapId,
                    civiliansSaved: this.state.civiliansSaved,
                    zombiesKilled: this.state.zombieKilledInCity,
                  }
                : undefined,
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
    this.state.tatmadawScore = 0;
    this.state.eaoScore = 0;
    this.state.roundNumber = this.state.ruleset === 'ELIMINATION_BO5' ? 1 : 0;
    this.state.roundPhase = 'ACTIVE';
    this.state.roundPhaseTimerSec = 0;
    this.state.sidesSwitched = false;
    this.state.roundWinnerTeam = '';
    this.state.captureOwner = '';
    this.state.captureLeadingTeam = '';
    this.state.captureProgress = 0;
    this.state.captureContested = false;
    this.sectorScoreTatmadaw = 0;
    this.sectorScoreEao = 0;
    this.state.vehicles.clear();
    this.state.allySoldiers.clear();
    this.state.alliesAlive = 0;
    this.state.alliesSeated = 0;
    this.state.holdoutHp = 1000;
    this.state.zombies.clear();
    this.state.civilians.clear();
    this.state.reconZones.clear();
    this.state.zombieKilledInCity = 0;
    this.state.zombieTotalInCity = 0;
    this.state.civiliansSaved = 0;
    this.state.civiliansTotal = 0;
    this.state.reconCompleted = 0;
    this.state.reconTotal = 0;
    this.state.zombieWave = 1;
    this.state.zombiePhase = 'RECON';
    this.state.players.forEach((p) => {
      p.ready = p.isBot;
      p.alive = true;
      p.hp = p.maxHp;
      p.roundWins = 0;
      p.roundDamageDealt = 0;
      p.medkits =
        this.state.ruleset === 'ELIMINATION_BO5' ? 0 : HEAL_CONSTANTS.STARTING_MEDKITS;
      p.isHealing = false;
      p.healProgress = 0;
      p.vehicleId = '';
      p.seatIndex = -1;
    });
    return { ok: true };
  }

  public async advanceToNextZombieCity(
    requesterPlayerId: string,
    requestedMapId?: MultiplayerMapId
  ): Promise<{ ok: true; nextMapId: MultiplayerMapId } | { ok: false; reason: string }> {
    if (requesterPlayerId !== this.state.hostPlayerId) {
      return { ok: false, reason: 'Only host can advance to the next infested city' };
    }
    if (this.state.mode !== 'ZOMBIE_COOP') {
      return { ok: false, reason: 'City advance is only available in Zombie Outbreak mode' };
    }
    if (this.state.status !== 'ENDED' && this.state.zombiePhase !== 'LIBERATED') {
      return { ok: false, reason: 'Current city must be liberated first' };
    }

    const nextMapId = requestedMapId ?? getNextZombieCityMapId(this.state.mapId);
    if (!nextMapId) {
      return { ok: false, reason: 'All 4 cities have already been liberated!' };
    }

    if (this.roomRepo && this.state.roomId) {
      if (this.state.status === 'ENDED') {
        await this.roomRepo.transitionStatus(this.state.roomId, 'ENDED', 'LOBBY');
      }
      await this.roomRepo.updateConfig(this.state.roomId, {
        mode: 'ZOMBIE_COOP',
        matchDurationSec: this.state.matchDurationSec,
        scoreLimit: this.state.scoreLimit,
        mapId: nextMapId,
        ruleset: 'DEATHMATCH',
        allySquadCount: this.state.allySquadCount,
      });
      await this.roomRepo.transitionStatus(this.state.roomId, 'LOBBY', 'COUNTDOWN');
    }

    this.state.mapId = nextMapId;
    this.state.status = 'COUNTDOWN';
    await this.startActiveMatch();
    return { ok: true, nextMapId };
  }
}
