import { useSyncExternalStore } from 'react';
import type {
  DuelRuleset,
  MultiplayerMapId,
  MultiplayerMode,
  PlayerMatchHistoryItem,
  PlayerStatisticsRecord,
  TeamSide,
  ZombieCityProgressRecord,
} from '../../../shared/multiplayerTypes';
import { gameEngineSingleton } from '../engine/GameEngine';
import type { PrivateLobbySnapshot } from '../engine/net/ColyseusMultiplayerManager';
import { missionUiController } from '../engine/mission/MissionUIController';
import { apiClient, type LeaderboardEntryDto } from '../services/apiClient';
import { mpApiClient } from '../services/mpApiClient';
import type {
  FactionId,
  GameModeId,
  HudTelemetrySnapshot,
  PlayerProfileDto,
  RoomSummaryDto,
  WeaponId,
} from '../contracts/game.contracts';

export function useHudTelemetry(): HudTelemetrySnapshot {
  return useSyncExternalStore(
    gameEngineSingleton.subscribe,
    gameEngineSingleton.getSnapshot,
    gameEngineSingleton.getSnapshot
  );
}

const EMPTY_PRIVATE_LOBBY: PrivateLobbySnapshot = {
  inRoom: false,
  colyseusRoomId: '',
  dbRoomId: '',
  roomCode: null,
  mode: 'DUEL_1V1',
  ruleset: 'ELIMINATION_BO5',
  mapId: 'border_battlefield',
  status: 'LOBBY',
  hostPlayerId: '',
  selfPlayerId: '',
  maxPlayers: 2,
  scoreLimit: 3,
  matchDurationSec: 480,
  countdownSec: 0,
  matchTimerSec: 480,
  tatmadawScore: 0,
  eaoScore: 0,
  roundNumber: 1,
  roundPhase: 'ACTIVE',
  roundPhaseTimerSec: 0,
  sidesSwitched: false,
  roundWinnerTeam: '',
  captureOwner: '',
  captureLeadingTeam: '',
  captureProgress: 0,
  captureContested: false,
  winnerTeam: '',
  winnerPlayerId: '',
  zombieCityStage: 1,
  zombiePhase: 'RECON',
  zombieWave: 1,
  zombieKilledInCity: 0,
  zombieTotalInCity: 0,
  civiliansSaved: 0,
  civiliansTotal: 0,
  reconCompleted: 0,
  reconTotal: 0,
  liberatedCities: [],
  players: [],
  lastError: null,
};

export interface LobbyStateSnapshot {
  readonly authStatus: 'GUEST' | 'LOADING' | 'AUTHENTICATED' | 'ERROR';
  readonly authError: string | null;
  readonly profile: PlayerProfileDto | null;
  readonly rooms: readonly RoomSummaryDto[];
  readonly roomsLoading: boolean;
  readonly roomsError: string | null;
  readonly leaderboards: readonly LeaderboardEntryDto[];
  readonly leaderboardsLoading: boolean;
  readonly leaderboardsError: string | null;
  readonly matchmakingBusy: boolean;
  readonly mpBusy: boolean;
  readonly mpError: string | null;
  readonly privateLobby: PrivateLobbySnapshot;
  readonly mpStats: PlayerStatisticsRecord | null;
  readonly mpHistory: readonly PlayerMatchHistoryItem[];
  readonly zombieProgress: readonly ZombieCityProgressRecord[];
}

class LobbyStoreController {
  private state: LobbyStateSnapshot = {
    authStatus: 'GUEST',
    authError: null,
    profile: null,
    rooms: [],
    roomsLoading: false,
    roomsError: null,
    leaderboards: [],
    leaderboardsLoading: false,
    leaderboardsError: null,
    matchmakingBusy: false,
    mpBusy: false,
    mpError: null,
    privateLobby: EMPTY_PRIVATE_LOBBY,
    mpStats: null,
    mpHistory: [],
    zombieProgress: [],
  };

  private readonly listeners = new Set<() => void>();

  public constructor() {
    gameEngineSingleton.onPrivateLobbyChanged = (snap) => {
      this.patch({
        privateLobby: snap,
        ...(snap.lastError ? { mpError: snap.lastError } : {}),
      });
    };
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): LobbyStateSnapshot => this.state;

  private patch(partial: Partial<LobbyStateSnapshot>): void {
    this.state = { ...this.state, ...partial };
    for (const fn of this.listeners) fn();
  }

  public applyUpdatedProfile(profile: PlayerProfileDto): void {
    this.patch({ profile });
  }

  public clearMpError(): void {
    this.patch({ mpError: null });
  }

  public async registerOperator(
    username: string,
    email: string,
    password: string,
    callsign: string
  ): Promise<boolean> {
    this.patch({ authStatus: 'LOADING', authError: null });
    try {
      const res = await apiClient.register({ username, email, password, callsign });
      gameEngineSingleton.localCallsign = res.profile.callsign;
      this.patch({ authStatus: 'AUTHENTICATED', profile: res.profile, authError: null });
      return true;
    } catch (err) {
      this.patch({
        authStatus: 'ERROR',
        authError: err instanceof Error ? err.message : 'Registration failed',
      });
      return false;
    }
  }

  public async loginOperator(usernameOrEmail: string, password: string): Promise<boolean> {
    this.patch({ authStatus: 'LOADING', authError: null });
    try {
      const res = await apiClient.login({ username_or_email: usernameOrEmail, password });
      gameEngineSingleton.localCallsign = res.profile.callsign;
      this.patch({ authStatus: 'AUTHENTICATED', profile: res.profile, authError: null });
      return true;
    } catch (err) {
      this.patch({
        authStatus: 'ERROR',
        authError: err instanceof Error ? err.message : 'Authentication failed',
      });
      return false;
    }
  }

  public logout(): void {
    apiClient.clearSession();
    gameEngineSingleton.localCallsign = 'GHOST-01';
    this.patch({
      authStatus: 'GUEST',
      profile: null,
      authError: null,
      mpStats: null,
      mpHistory: [],
    });
  }

  private async ensureAuthenticatedIdentity(): Promise<string> {
    if (!apiClient.isAuthenticated || !this.state.profile) {
      const rand = Math.floor(1000 + Math.random() * 8999);
      const ok = await this.registerOperator(
        `operator_${rand}`,
        `operator_${rand}@vanguard.local`,
        `TacOps#${rand}!Aa`,
        `UNIT-${rand}`
      );
      if (!ok || !this.state.profile) {
        throw new Error(this.state.authError ?? 'Operator authentication failed');
      }
    }
    return this.state.profile.user_id;
  }

  public async createPrivateMultiplayerRoom(params: {
    mode: MultiplayerMode;
    mapId?: MultiplayerMapId;
    ruleset?: DuelRuleset;
    matchDurationSec: number;
    scoreLimit: number;
    preferredTeam: TeamSide;
    allySquadCount?: number;
  }): Promise<boolean> {
    this.patch({ mpBusy: true, mpError: null });
    try {
      const playerId = await this.ensureAuthenticatedIdentity();
      gameEngineSingleton.setPlayerFaction(params.preferredTeam);
      const created = await mpApiClient.createPrivateRoom(params);
      await gameEngineSingleton.connectPrivateMultiplayerSession({
        reservation: created.reservation as Parameters<
          typeof gameEngineSingleton.connectPrivateMultiplayerSession
        >[0]['reservation'],
        dbRoomId: created.dbRoomId,
        colyseusRoomId: created.colyseusRoomId,
        roomCode: created.roomCode,
        playerId,
      });
      this.patch({ mpBusy: false, mpError: null });
      return true;
    } catch (err) {
      this.patch({
        mpBusy: false,
        mpError: err instanceof Error ? err.message : 'Failed to create private room',
      });
      return false;
    }
  }

  public async joinPrivateMultiplayerRoom(params: {
    roomCode: string;
    preferredTeam: TeamSide;
  }): Promise<boolean> {
    this.patch({ mpBusy: true, mpError: null });
    try {
      const playerId = await this.ensureAuthenticatedIdentity();
      gameEngineSingleton.setPlayerFaction(params.preferredTeam);
      const joined = await mpApiClient.joinPrivateRoomByCode(params);
      await gameEngineSingleton.connectPrivateMultiplayerSession({
        reservation: joined.reservation as Parameters<
          typeof gameEngineSingleton.connectPrivateMultiplayerSession
        >[0]['reservation'],
        dbRoomId: joined.dbRoomId,
        colyseusRoomId: joined.colyseusRoomId,
        roomCode: params.roomCode.trim().toUpperCase(),
        playerId,
      });
      this.patch({ mpBusy: false, mpError: null });
      return true;
    } catch (err) {
      this.patch({
        mpBusy: false,
        mpError: err instanceof Error ? err.message : 'Failed to join private room',
      });
      return false;
    }
  }

  public async leavePrivateMultiplayerRoom(): Promise<void> {
    this.patch({ mpBusy: true, mpError: null });
    try {
      await gameEngineSingleton.leavePrivateMultiplayerSession();
    } finally {
      this.patch({ mpBusy: false, privateLobby: EMPTY_PRIVATE_LOBBY });
    }
  }

  public async refreshPrivateMpStats(): Promise<void> {
    if (!apiClient.isAuthenticated) return;
    try {
      const res = await mpApiClient.fetchMyStatsAndHistory();
      this.patch({
        mpStats: res.statistics,
        mpHistory: res.history,
        zombieProgress: res.zombieProgress,
      });
    } catch {
      // Non-blocking background refresh
    }
  }

  public async refreshRooms(): Promise<void> {
    this.patch({ roomsLoading: true, roomsError: null });
    try {
      const rooms = await apiClient.fetchRooms();
      this.patch({ rooms, roomsLoading: false });
    } catch (err) {
      this.patch({
        roomsLoading: false,
        roomsError: err instanceof Error ? err.message : 'Backend rooms unreachable',
      });
    }
  }

  public async refreshLeaderboards(): Promise<void> {
    this.patch({ leaderboardsLoading: true, leaderboardsError: null });
    try {
      const leaderboards = await apiClient.fetchLeaderboards();
      this.patch({ leaderboards, leaderboardsLoading: false });
    } catch (err) {
      this.patch({
        leaderboardsLoading: false,
        leaderboardsError: err instanceof Error ? err.message : 'Leaderboards unavailable',
      });
    }
  }

  public async unlockWeapon(weaponId: WeaponId): Promise<void> {
    if (!apiClient.isAuthenticated) return;
    try {
      const profile = await apiClient.unlockWeapon(weaponId);
      this.patch({ profile });
    } catch (err) {
      this.patch({ authError: err instanceof Error ? err.message : 'Unlock failed' });
    }
  }

  public async quickDeployMultiplayer(
    mode: GameModeId,
    isRanked: boolean,
    preferredFaction: FactionId = gameEngineSingleton.playerFaction
  ): Promise<void> {
    this.patch({ matchmakingBusy: true, roomsError: null });
    try {
      await this.ensureAuthenticatedIdentity();
      gameEngineSingleton.setPlayerFaction(preferredFaction);
      const room = await apiClient.matchmakeOrJoin(mode, isRanked, preferredFaction);
      const ticket = await apiClient.issueWsTicket();
      this.patch({ matchmakingBusy: false });
      gameEngineSingleton.startMultiplayerMatch(room.id, ticket, room.mode);
    } catch (err) {
      this.patch({
        matchmakingBusy: false,
        roomsError: err instanceof Error ? err.message : 'Matchmaking failed',
      });
    }
  }

  public async joinRoomById(
    room: RoomSummaryDto,
    preferredFaction: FactionId = gameEngineSingleton.playerFaction
  ): Promise<void> {
    this.patch({ matchmakingBusy: true, roomsError: null });
    try {
      await this.ensureAuthenticatedIdentity();
      gameEngineSingleton.setPlayerFaction(preferredFaction);
      const joined = await apiClient.joinSpecificRoom(room.id, preferredFaction);
      const ticket = await apiClient.issueWsTicket();
      this.patch({ matchmakingBusy: false });
      gameEngineSingleton.startMultiplayerMatch(joined.id, ticket, joined.mode);
    } catch (err) {
      this.patch({
        matchmakingBusy: false,
        roomsError: err instanceof Error ? err.message : 'Room join failed',
      });
    }
  }
}

export const lobbyStore = new LobbyStoreController();
missionUiController.progressTracker.onProfileSynced = (profile) => {
  lobbyStore.applyUpdatedProfile(profile);
};

export function useLobbyState(): LobbyStateSnapshot {
  return useSyncExternalStore(
    lobbyStore.subscribe,
    lobbyStore.getSnapshot,
    lobbyStore.getSnapshot
  );
}
