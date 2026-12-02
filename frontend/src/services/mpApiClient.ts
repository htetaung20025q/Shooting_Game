import { z } from 'zod';
import {
  SIMULATION_CONSTANTS,
  type DuelRuleset,
  type MultiplayerMapId,
  type MultiplayerMode,
  type PlayerMatchHistoryItem,
  type PlayerStatisticsRecord,
  type TeamSide,
  type ZombieCityProgressRecord,
} from '../../../shared/multiplayerTypes';
import { apiClient } from './apiClient';

const ReservationSchema = z.object({
  sessionId: z.string(),
  room: z.object({
    roomId: z.string(),
    processId: z.string(),
    name: z.string(),
    clients: z.number(),
    maxClients: z.number(),
    locked: z.boolean().optional(),
  }).passthrough(),
}).passthrough();

const CreatePrivateRoomResponseSchema = z.object({
  dbRoomId: z.string(),
  colyseusRoomId: z.string(),
  roomCode: z.string(),
  mode: z.enum(['DUEL_1V1', 'TEAM_5V5', 'ZOMBIE_COOP']),
  maxPlayers: z.number().int(),
  config: z.object({
    mode: z.enum(['DUEL_1V1', 'TEAM_5V5', 'ZOMBIE_COOP']),
    matchDurationSec: z.number().int(),
    scoreLimit: z.number().int(),
    mapId: z
      .enum(['bago_east', 'border_battlefield', 'sector_zero', 'city_district', 'highland_village'])
      .default('border_battlefield'),
    mapVersion: z.string().optional(),
    ruleset: z.enum(['ELIMINATION_BO5', 'SECTOR_CONTROL', 'DEATHMATCH']).optional(),
    allySquadCount: z.number().int().min(0).max(24).optional(),
  }),
  roomEntryToken: z.string(),
  reservation: ReservationSchema,
});

const JoinPrivateRoomResponseSchema = z.object({
  dbRoomId: z.string(),
  colyseusRoomId: z.string(),
  mode: z.enum(['DUEL_1V1', 'TEAM_5V5', 'ZOMBIE_COOP']),
  maxPlayers: z.number().int(),
  roomEntryToken: z.string(),
  reservation: ReservationSchema,
});

const PlayerStatsResponseSchema = z.object({
  player: z.object({
    id: z.string(),
    legacyUserId: z.string().nullable(),
    username: z.string(),
    callsign: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
  statistics: z
    .object({
      playerId: z.string(),
      duelWins: z.number().int(),
      duelLosses: z.number().int(),
      teamWins: z.number().int(),
      teamLosses: z.number().int(),
      totalKills: z.number().int(),
      totalDeaths: z.number().int(),
      totalHeadshots: z.number().int(),
      totalDamageDealt: z.number(),
      totalMatches: z.number().int(),
      zombieKills: z.number().int().optional(),
      citiesLiberated: z.number().int().optional(),
      civiliansRescued: z.number().int().optional(),
      updatedAt: z.string(),
    })
    .nullable(),
  history: z.array(
    z.object({
      matchId: z.string(),
      mode: z.enum(['DUEL_1V1', 'TEAM_5V5', 'ZOMBIE_COOP']),
      team: z.enum(['TATMADAW', 'EAO']),
      kills: z.number().int(),
      deaths: z.number().int(),
      headshots: z.number().int(),
      damageDealt: z.number().int(),
      score: z.number().int(),
      result: z.enum(['WIN', 'LOSS', 'DRAW']),
      tatmadawScore: z.number().int(),
      eaoScore: z.number().int(),
      durationSec: z.number().int(),
      endedAt: z.string(),
    })
  ),
  zombieProgress: z
    .array(
      z.object({
        cityId: z.enum(['bago_east', 'border_battlefield', 'sector_zero', 'city_district', 'highland_village']),
        liberatedCount: z.number().int(),
        zombiesKilled: z.number().int(),
        civiliansSaved: z.number().int(),
        bestClearSec: z.number().int().nullable(),
        lastLiberatedAt: z.string(),
      })
    )
    .optional(),
});

export type CreatePrivateRoomResponse = z.infer<typeof CreatePrivateRoomResponseSchema>;
export type JoinPrivateRoomResponse = z.infer<typeof JoinPrivateRoomResponseSchema>;

export interface MultiplayerStatsOverview {
  readonly statistics: PlayerStatisticsRecord | null;
  readonly history: readonly PlayerMatchHistoryItem[];
  readonly zombieProgress: readonly ZombieCityProgressRecord[];
}

function resolveMpApiBase(): string {
  const mpBase = (import.meta.env.VITE_MP_API_BASE_URL ?? import.meta.env.VITE_API_BASE_URL ?? '')
    .trim()
    .replace(/\/+$/, '');
  return mpBase;
}

async function mpRequest<T>(
  path: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  init: RequestInit
): Promise<T> {
  const token = apiClient.getAccessToken();
  if (!token) {
    throw new Error('Authentication required before accessing private multiplayer rooms');
  }

  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  headers.set('Authorization', `Bearer ${token}`);

  const resp = await fetch(`${resolveMpApiBase()}/api/mp${path}`, {
    ...init,
    headers,
  });

  const payload: unknown = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const detail =
      typeof payload === 'object' && payload !== null && 'detail' in payload
        ? String((payload as { detail: unknown }).detail)
        : `Multiplayer request failed (${resp.status})`;
    throw new Error(detail);
  }
  return schema.parse(payload);
}

export const mpApiClient = {
  createPrivateRoom: async (params: {
    mode: MultiplayerMode;
    mapId?: MultiplayerMapId;
    ruleset?: DuelRuleset;
    matchDurationSec?: number;
    scoreLimit?: number;
    preferredTeam?: TeamSide;
    allySquadCount?: number;
  }): Promise<CreatePrivateRoomResponse> => {
    const resolvedRuleset: DuelRuleset | undefined =
      params.mode === 'DUEL_1V1'
        ? (params.ruleset ??
          (params.mapId === 'border_battlefield' ? 'ELIMINATION_BO5' : 'DEATHMATCH'))
        : undefined;
    const defaultScore =
      params.mode === 'ZOMBIE_COOP'
        ? 100
        : params.mode === 'DUEL_1V1'
          ? resolvedRuleset === 'ELIMINATION_BO5'
            ? SIMULATION_CONSTANTS.DUEL_BO5_ROUNDS_TO_WIN
            : resolvedRuleset === 'SECTOR_CONTROL'
              ? SIMULATION_CONSTANTS.SECTOR_CONTROL_SCORE_LIMIT
              : SIMULATION_CONSTANTS.DUEL_DEFAULT_SCORE_LIMIT
          : SIMULATION_CONSTANTS.TEAM_DEFAULT_SCORE_LIMIT;
    const defaultDuration =
      params.mode === 'ZOMBIE_COOP'
        ? 900
        : resolvedRuleset === 'ELIMINATION_BO5'
          ? SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC
          : SIMULATION_CONSTANTS.DEFAULT_MATCH_DURATION_SEC;
    return mpRequest('/rooms/create', CreatePrivateRoomResponseSchema, {
      method: 'POST',
      body: JSON.stringify({
        mode: params.mode,
        mapId: params.mapId,
        ruleset: resolvedRuleset,
        matchDurationSec: params.matchDurationSec ?? defaultDuration,
        scoreLimit: params.scoreLimit ?? defaultScore,
        preferredTeam: params.preferredTeam,
        allySquadCount: params.allySquadCount,
      }),
    });
  },

  joinPrivateRoomByCode: async (params: {
    roomCode: string;
    preferredTeam?: TeamSide;
  }): Promise<JoinPrivateRoomResponse> => {
    return mpRequest('/rooms/join-by-code', JoinPrivateRoomResponseSchema, {
      method: 'POST',
      body: JSON.stringify({
        roomCode: params.roomCode.trim().toUpperCase(),
        preferredTeam: params.preferredTeam,
      }),
    });
  },

  fetchMyStatsAndHistory: async (): Promise<MultiplayerStatsOverview> => {
    const res = await mpRequest('/players/me/stats', PlayerStatsResponseSchema, {
      method: 'GET',
    });
    return {
      statistics: res.statistics,
      history: res.history,
      zombieProgress: res.zombieProgress ?? [],
    };
  },
};
