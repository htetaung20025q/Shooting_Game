import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  if (typeof globalThis.localStorage === 'undefined') {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
      },
      configurable: true,
    });
  }
});

import { gameEngineSingleton } from '../GameEngine';
import { apiClient } from '../../services/apiClient';
import { mpApiClient } from '../../services/mpApiClient';
import { lobbyStore } from '../../store/useGameStore';

describe('Phase 5: Private Multiplayer Store & API Client Integration', () => {
  it('propagates PrivateLobbySnapshot from GameEngine to React lobbyStore without dropping fields', () => {
    gameEngineSingleton.onPrivateLobbyChanged?.({
      inRoom: true,
      colyseusRoomId: 'col_room_1',
      dbRoomId: 'db_room_1',
      roomCode: 'VG4X-9K2M',
      mode: 'TEAM_5V5',
      ruleset: 'DEATHMATCH',
      mapId: 'sector_zero',
      status: 'LOBBY',
      hostPlayerId: 'player_host',
      selfPlayerId: 'player_host',
      maxPlayers: 10,
      scoreLimit: 50,
      matchDurationSec: 480,
      countdownSec: 0,
      matchTimerSec: 480,
      tatmadawScore: 0,
      eaoScore: 0,
      roundNumber: 0,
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
      players: [
        {
          playerId: 'player_host',
          callsign: 'HOST-01',
          team: 'TATMADAW',
          isHost: true,
          ready: true,
          connected: true,
          kills: 0,
          deaths: 0,
          headshots: 0,
          score: 0,
          pingMs: 14,
        },
      ],
      lastError: null,
    });

    const snap = lobbyStore.getSnapshot();
    expect(snap.privateLobby.inRoom).toBe(true);
    expect(snap.privateLobby.mode).toBe('TEAM_5V5');
    expect(snap.privateLobby.maxPlayers).toBe(10);
    expect(snap.privateLobby.roomCode).toBe('VG4X-9K2M');
    expect(snap.privateLobby.players[0].ready).toBe(true);
  });

  it('rejects unauthenticated MP API calls cleanly and validates Private Room JSON schemas', async () => {
    apiClient.clearSession();
    await expect(mpApiClient.fetchMyStatsAndHistory()).rejects.toThrow(
      /Authentication required/i
    );

    apiClient.setSession('jwt_test_token', 'csrf_test');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          dbRoomId: '11111111-1111-1111-1111-111111111111',
          colyseusRoomId: 'c_duel_1',
          roomCode: 'AB23-CD45',
          mode: 'DUEL_1V1',
          maxPlayers: 2,
          config: {
            mode: 'DUEL_1V1',
            matchDurationSec: 300,
            scoreLimit: 10,
            mapId: 'sector_zero',
          },
          roomEntryToken: 'signed_entry_token',
          reservation: {
            sessionId: 'sess_1',
            room: {
              roomId: 'c_duel_1',
              processId: 'proc_1',
              name: 'duel_1v1',
              clients: 1,
              maxClients: 2,
            },
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    try {
      const created = await mpApiClient.createPrivateRoom({
        mode: 'DUEL_1V1',
        matchDurationSec: 300,
        scoreLimit: 10,
        preferredTeam: 'TATMADAW',
      });
      expect(created.roomCode).toBe('AB23-CD45');
      expect(created.maxPlayers).toBe(2);
      expect(created.reservation.sessionId).toBe('sess_1');
    } finally {
      fetchSpy.mockRestore();
      apiClient.clearSession();
    }
  });
});
