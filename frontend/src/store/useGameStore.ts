import { useSyncExternalStore } from 'react';
import { gameEngineSingleton } from '../engine/GameEngine';
import { missionUiController } from '../engine/mission/MissionUIController';
import { apiClient, type LeaderboardEntryDto } from '../services/apiClient';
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
  };

  private readonly listeners = new Set<() => void>();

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
    this.patch({ authStatus: 'GUEST', profile: null, authError: null });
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
      if (!apiClient.isAuthenticated) {
        const rand = Math.floor(1000 + Math.random() * 8999);
        await this.registerOperator(
          `operator_${rand}`,
          `operator_${rand}@vanguard.local`,
          `TacOps#${rand}!Aa`,
          `UNIT-${rand}`
        );
      }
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
      if (!apiClient.isAuthenticated) {
        const rand = Math.floor(1000 + Math.random() * 8999);
        await this.registerOperator(
          `operator_${rand}`,
          `operator_${rand}@vanguard.local`,
          `TacOps#${rand}!Aa`,
          `UNIT-${rand}`
        );
      }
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
