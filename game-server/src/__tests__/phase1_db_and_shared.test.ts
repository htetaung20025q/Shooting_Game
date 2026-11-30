import { createHmac, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  buildDuelSpawns,
  buildSectorZeroServerColliders,
  buildTeamBattleSpawns,
} from '../../../shared/mapLayout.js';
import { LANDMARKS, sampleRiverCenterX, sampleTerrainHeight, sampleWalkableSurfaceHeight } from '../../../shared/terrainMath.js';
import { ALL_SHARED_WEAPON_IDS, SHARED_WEAPON_SPECS } from '../../../shared/weaponSpecs.js';
import { runMigrations } from '../db/migrate.js';
import type { DatabaseClient, SqlExecutor, SqlQueryResult } from '../db/pool.js';
import { MatchRepository } from '../db/repositories/MatchRepository.js';
import { PlayerRepository } from '../db/repositories/PlayerRepository.js';
import { RoomRepository } from '../db/repositories/RoomRepository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

async function createInMemoryPostgresClient(): Promise<DatabaseClient> {
  const pg = new PGlite();
  await pg.waitReady;

  const execQuery = async <Row extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: ReadonlyArray<unknown>
  ): Promise<SqlQueryResult<Row>> => {
    if (!params || params.length === 0) {
      const results = await pg.exec(text);
      const last = results[results.length - 1];
      return {
        rows: (last?.rows ?? []) as Row[],
        rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
      };
    }
    const res = await pg.query<Row>(text, [...params]);
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length,
    };
  };

  return {
    query: execQuery,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return pg.transaction(async (pgliteTx) => {
        const txExecutor: SqlExecutor = {
          query: async <Row extends QueryResultRow = QueryResultRow>(
            text: string,
            params?: ReadonlyArray<unknown>
          ): Promise<SqlQueryResult<Row>> => {
            if (!params || params.length === 0) {
              const results = await pgliteTx.exec(text);
              const last = results[results.length - 1];
              return {
                rows: (last?.rows ?? []) as Row[],
                rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
              };
            }
            const res = await pgliteTx.query<Row>(text, [...params]);
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
            };
          },
        };
        return fn(txExecutor);
      });
    },
    async close(): Promise<void> {
      await pg.close();
    },
  };
}

function hashRoomCode(code: string): string {
  return createHmac('sha256', 'test-room-secret').update(code.trim().toUpperCase()).digest('hex');
}

describe('Phase 1: Shared Deterministic Core & PostgreSQL Schema/Repositories', () => {
  it('shares exact Sector Zero terrain math, bridge walkable deck heights, colliders & 18 weapons', () => {
    const bridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
    expect(sampleTerrainHeight(bridgeX, LANDMARKS.SOUTH_BRIDGE_Z)).toBeLessThan(0);
    expect(sampleWalkableSurfaceHeight(bridgeX, LANDMARKS.SOUTH_BRIDGE_Z)).toBeCloseTo(0.72, 2);

    const colliders = buildSectorZeroServerColliders();
    expect(colliders.length).toBeGreaterThan(25);

    const duelSpawns = buildDuelSpawns();
    expect(duelSpawns).toHaveLength(4);
    expect(duelSpawns.some((s) => s.team === 'TATMADAW')).toBe(true);
    expect(duelSpawns.some((s) => s.team === 'EAO')).toBe(true);

    const teamSpawns = buildTeamBattleSpawns();
    expect(teamSpawns.filter((s) => s.team === 'TATMADAW')).toHaveLength(6);
    expect(teamSpawns.filter((s) => s.team === 'EAO')).toHaveLength(6);

    expect(ALL_SHARED_WEAPON_IDS).toHaveLength(18);
    for (const id of ALL_SHARED_WEAPON_IDS) {
      expect(SHARED_WEAPON_SPECS[id].id).toBe(id);
      expect(SHARED_WEAPON_SPECS[id].damage).toBeGreaterThan(0);
    }
  });

  it('applies PostgreSQL migrations idempotently and bridges existing user UUIDs without duplicate identities', async () => {
    const db = await createInMemoryPostgresClient();
    try {
      const firstRun = await runMigrations(db, MIGRATIONS_DIR);
      expect(firstRun).toEqual(['001_multiplayer_v1.sql']);

      const secondRun = await runMigrations(db, MIGRATIONS_DIR);
      expect(secondRun).toEqual([]);

      const playerRepo = new PlayerRepository(db);
      const legacyUuid = randomUUID();
      const firstIdentity = await playerRepo.upsertLinkedPlayer({
        legacyUserId: legacyUuid,
        username: 'ghost_operator',
        callsign: 'GHOST-01',
      });
      expect(firstIdentity.id).toBe(legacyUuid);

      // Updating callsign for same legacy user must reuse the exact same UUID row
      const updatedIdentity = await playerRepo.upsertLinkedPlayer({
        legacyUserId: legacyUuid,
        username: 'ghost_operator',
        callsign: 'GHOST-ALPHA',
      });
      expect(updatedIdentity.id).toBe(firstIdentity.id);
      expect(updatedIdentity.callsign).toBe('GHOST-ALPHA');

      const stats = await playerRepo.getStatistics(firstIdentity.id);
      expect(stats).not.toBeNull();
      expect(stats?.totalMatches).toBe(0);
    } finally {
      await db.close();
    }
  });

  it('enforces hashed room codes, capacity constraints, validated room transitions, and transactional match persistence', async () => {
    const db = await createInMemoryPostgresClient();
    try {
      await runMigrations(db, MIGRATIONS_DIR);
      const playerRepo = new PlayerRepository(db);
      const roomRepo = new RoomRepository(db);
      const matchRepo = new MatchRepository(db);

      const host = await playerRepo.upsertLinkedPlayer({
        legacyUserId: randomUUID(),
        username: 'host_op',
        callsign: 'HOST-01',
      });
      const guest = await playerRepo.upsertLinkedPlayer({
        legacyUserId: randomUUID(),
        username: 'guest_op',
        callsign: 'VIPER-02',
      });

      const plainCode = 'VG9X-7K2M';
      const codeHash = hashRoomCode(plainCode);

      const room = await roomRepo.createPrivateRoom({
        roomCodeHash: codeHash,
        mode: 'DUEL_1V1',
        maxPlayers: 2,
        hostPlayerId: host.id,
        config: {
          mode: 'DUEL_1V1',
          matchDurationSec: 300,
          scoreLimit: 10,
          mapId: 'sector_zero',
        },
      });
      expect(room.roomCodeHash).toHaveLength(64);
      expect(room.roomCodeHash).not.toContain(plainCode);
      expect((await roomRepo.findByCodeHash(codeHash))?.id).toBe(room.id);

      // Constraint violation: 1v1 Duel must reject maxPlayers != 2
      await expect(
        roomRepo.createPrivateRoom({
          roomCodeHash: hashRoomCode('BAD-CAP'),
          mode: 'DUEL_1V1',
          maxPlayers: 10,
          hostPlayerId: host.id,
          config: {
            mode: 'DUEL_1V1',
            matchDurationSec: 300,
            scoreLimit: 10,
            mapId: 'sector_zero',
          },
        })
      ).rejects.toThrow();

      // Illegal transition LOBBY -> ENDED must throw
      await expect(roomRepo.transitionStatus(room.id, 'LOBBY', 'ENDED')).rejects.toThrow();

      await roomRepo.transitionStatus(room.id, 'LOBBY', 'COUNTDOWN');
      await roomRepo.transitionStatus(room.id, 'COUNTDOWN', 'IN_PROGRESS');

      const matchId = randomUUID();
      const matchPayload = {
        matchId,
        roomId: room.id,
        mode: 'DUEL_1V1' as const,
        winnerTeam: 'TATMADAW' as const,
        winnerPlayerId: host.id,
        tatmadawScore: 10,
        eaoScore: 6,
        durationSec: 214,
        startedAt: new Date('2026-11-30T12:00:00Z'),
        endedAt: new Date('2026-11-30T12:03:34Z'),
        players: [
          {
            playerId: host.id,
            team: 'TATMADAW' as const,
            kills: 10,
            deaths: 6,
            headshots: 4,
            damageDealt: 1120,
            score: 1200,
            result: 'WIN' as const,
          },
          {
            playerId: guest.id,
            team: 'EAO' as const,
            kills: 6,
            deaths: 10,
            headshots: 2,
            damageDealt: 780,
            score: 720,
            result: 'LOSS' as const,
          },
        ],
      };

      await matchRepo.recordCompletedMatchAtomic(matchPayload);
      // Duplicate call must be idempotent without double-counting statistics
      await matchRepo.recordCompletedMatchAtomic(matchPayload);

      const hostStats = await playerRepo.getStatistics(host.id);
      expect(hostStats?.duelWins).toBe(1);
      expect(hostStats?.totalKills).toBe(10);
      expect(hostStats?.totalHeadshots).toBe(4);
      expect(hostStats?.totalMatches).toBe(1);

      const guestHistory = await playerRepo.getRecentMatchHistory(guest.id, 10);
      expect(guestHistory).toHaveLength(1);
      expect(guestHistory[0].result).toBe('LOSS');
      expect(guestHistory[0].deaths).toBe(10);

      const updatedRoom = await roomRepo.findById(room.id);
      expect(updatedRoom?.status).toBe('ENDED');
    } finally {
      await db.close();
    }
  });
});
