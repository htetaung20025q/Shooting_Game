import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Client as ColyseusClient } from 'colyseus.js';
import jwt from 'jsonwebtoken';
import type { QueryResultRow } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { loadServerConfig } from '../config/serverConfig.js';
import { runMigrations } from '../db/migrate.js';
import type { DatabaseClient, SqlExecutor, SqlQueryResult } from '../db/pool.js';
import { bootstrapGameServer, type BootstrappedGameServer } from '../server/bootstrapServer.js';
import { GameState } from '../state/GameState.js';
import { createStructuredLogger } from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

async function createPgliteDb(): Promise<DatabaseClient> {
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
      return pg.transaction(async (tx) => {
        return fn({
          query: async <Row extends QueryResultRow = QueryResultRow>(
            text: string,
            params?: ReadonlyArray<unknown>
          ): Promise<SqlQueryResult<Row>> => {
            if (!params || params.length === 0) {
              const results = await tx.exec(text);
              const last = results[results.length - 1];
              return {
                rows: (last?.rows ?? []) as Row[],
                rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
              };
            }
            const res = await tx.query<Row>(text, [...params]);
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
            };
          },
        });
      });
    },
    async close(): Promise<void> {
      await pg.close();
    },
  };
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Condition timed out after ${timeoutMs}ms`);
}

describe('Phase 2: Colyseus Private Rooms, Auth, Capacity, Balance & Reconnection', () => {
  const activeInstances: BootstrappedGameServer[] = [];

  afterEach(async () => {
    while (activeInstances.length > 0) {
      const srv = activeInstances.pop()!;
      await srv.shutdown();
    }
  });

  async function startTestServer() {
    const db = await createPgliteDb();
    await runMigrations(db, MIGRATIONS_DIR);

    const jwtSecret = 'unit_test_jwt_secret_key_32_chars_min';
    const config = loadServerConfig({
      NODE_ENV: 'test',
      PORT: '0',
      JWT_SECRET_KEY: jwtSecret,
      ROOM_CODE_SECRET: 'unit_test_room_hmac_secret_32_chars',
      SIM_TICK_RATE_HZ: '30',
      SNAPSHOT_RATE_HZ: '20',
      RECONNECT_GRACE_SEC: '5',
      CORS_ORIGINS: '*',
    });

    const server = bootstrapGameServer({
      config,
      db,
      logger: createStructuredLogger('silent'),
    });
    const port = await server.listen();
    activeInstances.push(server);

    const makeJwt = (username: string, callsign: string): { userId: string; token: string } => {
      const userId = randomUUID();
      const token = jwt.sign({ sub: userId, username, callsign }, jwtSecret, {
        algorithm: 'HS256',
        expiresIn: '1h',
      });
      return { userId, token };
    };

    return { server, db, port, baseUrl: `http://127.0.0.1:${port}`, wsUrl: `ws://127.0.0.1:${port}`, makeJwt };
  }

  it('rejects unauthenticated requests, direct Colyseus bypasses, invalid codes, duplicate sessions & capacity overflow in 1v1 Duel', async () => {
    const { server, db, baseUrl, wsUrl, makeJwt } = await startTestServer();
    const p1 = makeJwt('alpha', 'ALPHA-1');
    const p2 = makeJwt('bravo', 'BRAVO-2');
    const p3 = makeJwt('charlie', 'CHARLIE-3');

    // 1. Unauthenticated HTTP room creation fails 401
    const unauthRes = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'DUEL_1V1' }),
    });
    expect(unauthRes.status).toBe(401);

    // 2. Authenticated P1 creates private 1v1 Duel room
    const createRes = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${p1.token}`,
      },
      body: JSON.stringify({ mode: 'DUEL_1V1', matchDurationSec: 300, scoreLimit: 10 }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      dbRoomId: string;
      colyseusRoomId: string;
      roomCode: string;
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };
    expect(created.roomCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // Verify PostgreSQL NEVER stores plain room code
    const dbCheck = await db.query<{ room_code_hash: string }>(
      'SELECT room_code_hash FROM game_rooms WHERE id = $1;',
      [created.dbRoomId]
    );
    expect(dbCheck.rows[0].room_code_hash).toHaveLength(64);
    expect(dbCheck.rows[0].room_code_hash).not.toContain(created.roomCode.replace('-', ''));

    // 3. Direct Colyseus bypass without roomEntryToken MUST fail
    const rogueClient = new ColyseusClient(wsUrl);
    await expect(
      rogueClient.joinById(created.colyseusRoomId, { malicious: true }, GameState)
    ).rejects.toThrow();

    // Connect P1 via valid reservation
    const client1 = new ColyseusClient(wsUrl);
    const room1 = await client1.consumeSeatReservation(created.reservation, GameState);
    room1.onMessage('room:welcome', () => undefined);

    await waitForCondition(() => room1.state.players.size === 1);
    expect(room1.state.players.get(p1.userId)?.isHost).toBe(true);

    // 4. Duplicate session attempt by P1 MUST be rejected (409)
    const dupRes = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${p1.token}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    expect(dupRes.status).toBe(409);

    // 5. Wrong code format / nonexistent code rejected
    const badCodeRes = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${p2.token}`,
      },
      body: JSON.stringify({ roomCode: 'ZZZZ-ZZZZ' }),
    });
    expect(badCodeRes.status).toBe(404);

    // 6. P2 joins valid private 1v1 Duel room
    const join2Res = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${p2.token}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    expect(join2Res.status).toBe(200);
    const join2 = (await join2Res.json()) as {
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };
    const client2 = new ColyseusClient(wsUrl);
    const room2 = await client2.consumeSeatReservation(join2.reservation, GameState);
    room2.onMessage('room:welcome', () => undefined);

    await waitForCondition(() => room1.state.players.size === 2 && room2.state.players.size === 2);

    // 7. 3rd player capacity overflow rejected (1v1 max = 2)
    const join3Res = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${p3.token}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    expect(join3Res.status).toBe(409);

    // 8. Non-host cannot update config; host updates config; both ready -> countdown -> IN_PROGRESS
    const errMessages: string[] = [];
    room2.onMessage('room:error', (payload: { message: string }) => errMessages.push(payload.message));
    room2.send('lobby:update_config', { scoreLimit: 15 });
    await waitForCondition(() => errMessages.some((m) => m.includes('host')));

    room1.send('lobby:update_config', { matchDurationSec: 240, scoreLimit: 10 });
    room1.send('lobby:ready', { ready: true });
    room2.send('lobby:ready', { ready: true });
    await waitForCondition(
      () =>
        room1.state.players.get(p1.userId)?.ready === true &&
        room1.state.players.get(p2.userId)?.ready === true
    );

    room1.send('lobby:start_match', {});
    await waitForCondition(() => room1.state.status === 'COUNTDOWN');
    await waitForCondition(() => room1.state.status === 'IN_PROGRESS', 6000);
    expect(room2.state.status).toBe('IN_PROGRESS');

    await room1.leave(true);
    await room2.leave(true);
    await waitForCondition(() => server.roomManager.activeRoomCount === 0);
  }, 15000);

  it('supports 5v5 Team Battle capacity, team switching, and unintentional disconnect reconnection', async () => {
    const { baseUrl, wsUrl, makeJwt } = await startTestServer();
    const host = makeJwt('squad_ldr', 'LDR-01');
    const guest = makeJwt('medic_op', 'SUP-02');

    const createRes = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${host.token}`,
      },
      body: JSON.stringify({ mode: 'TEAM_5V5', preferredTeam: 'TATMADAW' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomCode: string;
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };

    const client1 = new ColyseusClient(wsUrl);
    const room1 = await client1.consumeSeatReservation(created.reservation, GameState);
    room1.onMessage('room:welcome', () => undefined);

    const joinRes = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guest.token}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode, preferredTeam: 'EAO' }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as {
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };
    const client2 = new ColyseusClient(wsUrl);
    let room2 = await client2.consumeSeatReservation(joined.reservation, GameState);
    room2.onMessage('room:welcome', () => undefined);

    await waitForCondition(() => room1.state.players.size === 2);
    expect(room1.state.maxPlayers).toBe(10);
    expect(room1.state.players.get(host.userId)?.team).toBe('TATMADAW');
    expect(room1.state.players.get(guest.userId)?.team).toBe('EAO');

    // Guest switches to TATMADAW then back to EAO
    room2.send('lobby:select_team', { team: 'TATMADAW' });
    await waitForCondition(() => room1.state.players.get(guest.userId)?.team === 'TATMADAW');
    room2.send('lobby:select_team', { team: 'EAO' });
    await waitForCondition(() => room1.state.players.get(guest.userId)?.team === 'EAO');

    const reconToken = room2.reconnectionToken;
    // Simulate unexpected network drop (`leave(false)` triggers unclean close)
    await room2.leave(false);
    await waitForCondition(() => room1.state.players.get(guest.userId)?.connected === false);

    // Reconnect using Colyseus reconnection token
    room2 = await client2.reconnect(reconToken, GameState);
    room2.onMessage('room:welcome', () => undefined);
    await waitForCondition(() => room1.state.players.get(guest.userId)?.connected === true);

    await room1.leave(true);
    await room2.leave(true);
  }, 15000);

  it('allows solo host in 1v1 on city_district to add a test enemy bot, swap teams, and launch match', async () => {
    const { baseUrl, wsUrl, makeJwt } = await startTestServer();
    const host = makeJwt('solo_tester', 'TEST-01');

    const createRes = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${host.token}`,
      },
      body: JSON.stringify({
        mode: 'DUEL_1V1',
        mapId: 'city_district',
        preferredTeam: 'TATMADAW',
        scoreLimit: 5,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      config: { mapId: string };
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };
    expect(created.config.mapId).toBe('city_district');

    const client = new ColyseusClient(wsUrl);
    const room = await client.consumeSeatReservation(created.reservation, GameState);
    room.onMessage('room:welcome', () => undefined);
    room.onMessage('match:countdown', () => undefined);
    room.onMessage('match:started', () => undefined);
    room.onMessage('combat:shot_fx', () => undefined);

    await waitForCondition(() => room.state.players.size === 1);
    expect(room.state.mapId).toBe('city_district');

    // Host spawns test enemy bot on opposite side (EAO)
    room.send('lobby:add_test_bot', {});
    await waitForCondition(() => room.state.players.size === 2);
    const bot = room.state.players.get('bot_rival_01');
    expect(bot?.isBot).toBe(true);
    expect(bot?.team).toBe('EAO');
    expect(bot?.ready).toBe(true);

    // Host switches team to EAO -> bot automatically swaps to TATMADAW
    room.send('lobby:select_team', { team: 'EAO' });
    await waitForCondition(
      () =>
        room.state.players.get(host.userId)?.team === 'EAO' &&
        room.state.players.get('bot_rival_01')?.team === 'TATMADAW'
    );

    // Host marks ready & starts solo match against the test bot
    room.send('lobby:ready', { ready: true });
    await waitForCondition(() => room.state.players.get(host.userId)?.ready === true);
    room.send('lobby:start_match', {});
    await waitForCondition(() => room.state.status === 'IN_PROGRESS', 6000);
    expect(room.state.mapId).toBe('city_district');

    await room.leave(true);
  }, 15000);
});
