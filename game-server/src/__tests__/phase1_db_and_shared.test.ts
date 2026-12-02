import { createHmac, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { QueryResultRow } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  buildDuelSpawns,
  buildMapServerColliders,
  buildSectorZeroServerColliders,
  buildTeamBattleSpawns,
} from '../../../shared/mapLayout.js';
import {
  getMapBoundsHalf,
  LANDMARKS,
  sampleMapTerrainHeight,
  sampleMapWalkableHeight,
  sampleRiverCenterX,
  sampleTerrainHeight,
  sampleWalkableSurfaceHeight,
} from '../../../shared/terrainMath.js';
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
  it('shares exact Sector Zero terrain math, bridge walkable deck heights, colliders & 14 weapons', () => {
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

    expect(ALL_SHARED_WEAPON_IDS).toHaveLength(21);
    for (const id of ALL_SHARED_WEAPON_IDS) {
      expect(SHARED_WEAPON_SPECS[id].id).toBe(id);
      expect(SHARED_WEAPON_SPECS[id].damage).toBeGreaterThan(0);
    }

    // Multi-arena 640m maps: City District & Highland Village
    for (const arenaId of ['city_district', 'highland_village'] as const) {
      expect(getMapBoundsHalf(arenaId)).toBe(300);
      expect(buildMapServerColliders(arenaId).length).toBeGreaterThan(35);
      const aDuel = buildDuelSpawns(arenaId);
      const tat = aDuel.find((s) => s.team === 'TATMADAW')!;
      const eao = aDuel.find((s) => s.team === 'EAO')!;
      const sep = Math.hypot(tat.pos[0] - eao.pos[0], tat.pos[2] - eao.pos[2]);
      expect(sep).toBeGreaterThan(120);
      expect(buildTeamBattleSpawns(arenaId).length).toBe(12);
    }
    expect(sampleMapTerrainHeight('city_district', 0, 0)).toBeLessThan(-0.8);
    expect(sampleMapWalkableHeight('city_district', 0, 0)).toBeGreaterThan(1.4);
  });

  it('applies PostgreSQL migrations idempotently and bridges existing user UUIDs without duplicate identities', async () => {
    const db = await createInMemoryPostgresClient();
    try {
      const firstRun = await runMigrations(db, MIGRATIONS_DIR);
      expect(firstRun).toEqual([
        '001_multiplayer_v1.sql',
        '002_rename_mp_matches.sql',
        '003_zombie_outbreak.sql',
        '004_zombie_battalion_capacity.sql',
      ]);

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

      // Concurrent first-login upserts for the same UUID must never fail with 23505 players_pkey
      const concurrentUuid = randomUUID();
      const [r1, r2, r3] = await Promise.all([
        playerRepo.upsertLinkedPlayer({
          legacyUserId: concurrentUuid,
          username: 'race_op',
          callsign: 'RACE-01',
        }),
        playerRepo.upsertLinkedPlayer({
          legacyUserId: concurrentUuid,
          username: 'race_op',
          callsign: 'RACE-01',
        }),
        playerRepo.upsertLinkedPlayer({
          legacyUserId: concurrentUuid,
          username: 'race_op',
          callsign: 'RACE-01',
        }),
      ]);
      expect(r1.id).toBe(concurrentUuid);
      expect(r2.id).toBe(concurrentUuid);
      expect(r3.id).toBe(concurrentUuid);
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

  it('coexists cleanly with FastAPI legacy matches table in a shared PostgreSQL database', async () => {
    const db = await createInMemoryPostgresClient();
    try {
      // Simulate FastAPI Base.metadata.create_all creating public.matches (no room_id column)
      await db.query(`
        CREATE TABLE matches (
          id VARCHAR(36) PRIMARY KEY,
          room_code VARCHAR(12) NOT NULL UNIQUE,
          mode VARCHAR(24) NOT NULL,
          map_id VARCHAR(32) NOT NULL DEFAULT 'sector_zero',
          is_ranked BOOLEAN NOT NULL DEFAULT FALSE,
          status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
          max_players SMALLINT NOT NULL DEFAULT 8,
          current_players SMALLINT NOT NULL DEFAULT 0,
          score_limit INTEGER NOT NULL DEFAULT 30,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          ended_at TIMESTAMPTZ NULL
        );
        INSERT INTO matches (id, room_code, mode) VALUES ('fastapi-match-1', 'ABC123', 'TDM');
      `);

      const applied = await runMigrations(db, MIGRATIONS_DIR);
      expect(applied).toEqual([
        '001_multiplayer_v1.sql',
        '002_rename_mp_matches.sql',
        '003_zombie_outbreak.sql',
        '004_zombie_battalion_capacity.sql',
      ]);

      // FastAPI's matches table and row remain untouched
      const fastapiRows = await db.query<{ id: string; room_code: string }>(
        'SELECT id, room_code FROM matches;'
      );
      expect(fastapiRows.rows).toEqual([{ id: 'fastapi-match-1', room_code: 'ABC123' }]);

      // Multiplayer repositories persist and query mp_matches independently
      const playerRepo = new PlayerRepository(db);
      const roomRepo = new RoomRepository(db);
      const matchRepo = new MatchRepository(db);
      const host = await playerRepo.upsertLinkedPlayer({
        legacyUserId: randomUUID(),
        username: 'shared_host',
        callsign: 'SHOST-1',
      });
      const room = await roomRepo.createPrivateRoom({
        roomCodeHash: hashRoomCode('SHRD-9999'),
        mode: 'DUEL_1V1',
        maxPlayers: 2,
        hostPlayerId: host.id,
        config: { mode: 'DUEL_1V1', matchDurationSec: 300, scoreLimit: 10, mapId: 'sector_zero' },
      });
      await roomRepo.transitionStatus(room.id, 'LOBBY', 'COUNTDOWN');
      await roomRepo.transitionStatus(room.id, 'COUNTDOWN', 'IN_PROGRESS');

      await matchRepo.recordCompletedMatchAtomic({
        matchId: randomUUID(),
        roomId: room.id,
        mode: 'DUEL_1V1',
        winnerTeam: 'TATMADAW',
        winnerPlayerId: host.id,
        tatmadawScore: 10,
        eaoScore: 4,
        durationSec: 120,
        startedAt: new Date('2026-11-30T14:00:00Z'),
        endedAt: new Date('2026-11-30T14:02:00Z'),
        players: [
          {
            playerId: host.id,
            team: 'TATMADAW',
            kills: 10,
            deaths: 4,
            headshots: 3,
            damageDealt: 1050,
            score: 1100,
            result: 'WIN',
          },
        ],
      });

      const history = await playerRepo.getRecentMatchHistory(host.id, 10);
      expect(history).toHaveLength(1);
      expect(history[0].tatmadawScore).toBe(10);
    } finally {
      await db.close();
    }
  });

  it('migrates legacy 001 game-server matches table to mp_matches via 002 without data loss', async () => {
    const db = await createInMemoryPostgresClient();
    try {
      const playerId = randomUUID();
      const roomId = randomUUID();
      const matchId = randomUUID();
      const mpId = randomUUID();

      // Simulate an existing DB where old 001_multiplayer_v1.sql already ran with table `matches`
      await db.query(`
        CREATE TABLE schema_migrations (
          version VARCHAR(64) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        INSERT INTO schema_migrations (version) VALUES ('001_multiplayer_v1.sql');

        CREATE TABLE players (
          id UUID PRIMARY KEY,
          legacy_user_id VARCHAR(36) UNIQUE NULL,
          username VARCHAR(32) NOT NULL UNIQUE,
          callsign VARCHAR(24) NOT NULL UNIQUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE game_rooms (
          id UUID PRIMARY KEY,
          room_code_hash CHAR(64) NOT NULL UNIQUE,
          mode VARCHAR(16) NOT NULL,
          max_players SMALLINT NOT NULL,
          host_player_id UUID NOT NULL REFERENCES players(id),
          status VARCHAR(16) NOT NULL,
          config_json JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          closed_at TIMESTAMPTZ NULL
        );
        CREATE TABLE matches (
          id UUID PRIMARY KEY,
          room_id UUID NOT NULL REFERENCES game_rooms(id) ON DELETE CASCADE,
          mode VARCHAR(16) NOT NULL,
          winner_team VARCHAR(16) NULL,
          winner_player_id UUID NULL REFERENCES players(id) ON DELETE SET NULL,
          tatmadaw_score INTEGER NOT NULL DEFAULT 0,
          eao_score INTEGER NOT NULL DEFAULT 0,
          duration_sec INTEGER NOT NULL DEFAULT 0,
          started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          ended_at TIMESTAMPTZ NULL
        );
        CREATE INDEX ix_matches_room_id ON matches (room_id);
        CREATE INDEX ix_matches_ended_at_desc ON matches (ended_at DESC);
        CREATE TABLE match_players (
          id UUID PRIMARY KEY,
          match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
          player_id UUID NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
          team VARCHAR(16) NOT NULL,
          kills INTEGER NOT NULL DEFAULT 0,
          deaths INTEGER NOT NULL DEFAULT 0,
          headshots INTEGER NOT NULL DEFAULT 0,
          damage_dealt INTEGER NOT NULL DEFAULT 0,
          score INTEGER NOT NULL DEFAULT 0,
          result VARCHAR(12) NOT NULL,
          CONSTRAINT uq_mp_match_player UNIQUE (match_id, player_id)
        );
        CREATE TABLE player_statistics (
          player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
          duel_wins INTEGER NOT NULL DEFAULT 0,
          duel_losses INTEGER NOT NULL DEFAULT 0,
          team_wins INTEGER NOT NULL DEFAULT 0,
          team_losses INTEGER NOT NULL DEFAULT 0,
          total_kills INTEGER NOT NULL DEFAULT 0,
          total_deaths INTEGER NOT NULL DEFAULT 0,
          total_headshots INTEGER NOT NULL DEFAULT 0,
          total_damage_dealt BIGINT NOT NULL DEFAULT 0,
          total_matches INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await db.query(
        'INSERT INTO players (id, legacy_user_id, username, callsign) VALUES ($1, $2, $3, $4);',
        [playerId, playerId, 'legacy_user', 'LEG-01']
      );
      await db.query(
        `INSERT INTO game_rooms (id, room_code_hash, mode, max_players, host_player_id, status, config_json)
         VALUES ($1, $2, 'DUEL_1V1', 2, $3, 'ENDED', '{}'::jsonb);`,
        [roomId, hashRoomCode('LEGC-0001'), playerId]
      );
      await db.query(
        `INSERT INTO matches (id, room_id, mode, winner_team, winner_player_id, tatmadaw_score, eao_score, duration_sec, ended_at)
         VALUES ($1, $2, 'DUEL_1V1', 'TATMADAW', $3, 10, 5, 180, NOW());`,
        [matchId, roomId, playerId]
      );
      await db.query(
        `INSERT INTO match_players (id, match_id, player_id, team, kills, deaths, headshots, damage_dealt, score, result)
         VALUES ($1, $2, $3, 'TATMADAW', 10, 5, 4, 1000, 1200, 'WIN');`,
        [mpId, matchId, playerId]
      );

      const applied = await runMigrations(db, MIGRATIONS_DIR);
      expect(applied).toEqual([
        '002_rename_mp_matches.sql',
        '003_zombie_outbreak.sql',
        '004_zombie_battalion_capacity.sql',
      ]);

      const playerRepo = new PlayerRepository(db);
      const history = await playerRepo.getRecentMatchHistory(playerId, 10);
      expect(history).toHaveLength(1);
      expect(history[0].matchId).toBe(matchId);
      expect(history[0].kills).toBe(10);
    } finally {
      await db.close();
    }
  });
});
