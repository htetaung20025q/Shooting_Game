import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Client as ColyseusClient, type Room as ClientRoom } from 'colyseus.js';
import jwt from 'jsonwebtoken';
import type { QueryResultRow } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { LANDMARKS, sampleRiverCenterX } from '../../../shared/terrainMath.js';
import { loadServerConfig } from '../config/serverConfig.js';
import { runMigrations } from '../db/migrate.js';
import type { DatabaseClient, SqlExecutor, SqlQueryResult } from '../db/pool.js';
import { MatchController } from '../rooms/MatchController.js';
import { bootstrapGameServer, type BootstrappedGameServer } from '../server/bootstrapServer.js';
import { CombatSimulationCoordinator } from '../simulation/CombatSimulationCoordinator.js';
import { forwardVectorFromAngles } from '../simulation/HitDetection.js';
import { GameState } from '../state/GameState.js';
import { PlayerState } from '../state/PlayerState.js';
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
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  };

  return {
    query: execQuery,
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) =>
        fn({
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
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
        })
      );
    },
    async close(): Promise<void> {
      await pg.close();
    },
  };
}

function aimAngles(sx: number, sy: number, sz: number, tx: number, ty: number, tz: number) {
  const dx = tx - sx;
  const dy = ty - sy;
  const dz = tz - sz;
  const horiz = Math.hypot(dx, dz);
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.max(1e-5, horiz)),
  };
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Condition timed out after ${timeoutMs}ms`);
}

describe('Phase 6: 5v5 Full Match E2E, 10-Player Load Benchmarks, Latency & Packet-Loss Simulation', () => {
  const activeServers: BootstrappedGameServer[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const srv = activeServers.pop()!;
      srv.gameServer.simulateLatency(0);
      await srv.shutdown();
    }
  });

  it('completes a real 10-player (5v5) private Team Battle WebSocket match end-to-end and persists all 10 records to PostgreSQL', async () => {
    const db = await createPgliteDb();
    await runMigrations(db, MIGRATIONS_DIR);
    const jwtSecret = 'phase6_5v5_jwt_secret_key_32_chars_min';
    const server = bootstrapGameServer({
      config: loadServerConfig({
        NODE_ENV: 'test',
        PORT: '0',
        JWT_SECRET_KEY: jwtSecret,
        ROOM_CODE_SECRET: 'phase6_5v5_room_hmac_32_chars',
        RECONNECT_GRACE_SEC: '5',
      }),
      db,
      logger: createStructuredLogger('silent'),
    });
    const port = await server.listen();
    activeServers.push(server);

    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}`;

    const players = Array.from({ length: 11 }, (_, idx) => {
      const id = randomUUID();
      const token = jwt.sign(
        { sub: id, username: `soldier_${idx + 1}`, callsign: `SQD-${idx + 1}` },
        jwtSecret
      );
      return { id, token, seq: 0 };
    });

    // Host (idx 0) creates 5v5 Team Battle with scoreLimit = 10
    const cRes = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${players[0].token}` },
      body: JSON.stringify({
        mode: 'TEAM_5V5',
        scoreLimit: 10,
        matchDurationSec: 300,
        preferredTeam: 'TATMADAW',
      }),
    });
    expect(cRes.status).toBe(201);
    const created = (await cRes.json()) as {
      roomCode: string;
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };

    const rooms: Array<ClientRoom<GameState>> = [];
    const registerNoisyHandlers = (r: ClientRoom<GameState>) => {
      r.onMessage('room:welcome', () => undefined);
      r.onMessage('match:countdown', () => undefined);
      r.onMessage('match:started', () => undefined);
      r.onMessage('match:ended', () => undefined);
      r.onMessage('combat:shot_fx', () => undefined);
      r.onMessage('combat:hit_confirmed', () => undefined);
      r.onMessage('combat:damage_taken', () => undefined);
      r.onMessage('combat:kill_event', () => undefined);
      r.onMessage('combat:respawned', () => undefined);
      r.onMessage('room:error', () => undefined);
    };

    const hostClient = new ColyseusClient(wsUrl);
    const hostRoom = await hostClient.consumeSeatReservation(created.reservation, GameState);
    registerNoisyHandlers(hostRoom);
    rooms.push(hostRoom);

    // Players 1..9 join the 5v5 room (indices 1..4 TATMADAW/balanced, indices 5..9 EAO)
    for (let i = 1; i < 10; i++) {
      const preferredTeam = i < 5 ? 'TATMADAW' : 'EAO';
      const jRes = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${players[i].token}` },
        body: JSON.stringify({ roomCode: created.roomCode, preferredTeam }),
      });
      expect(jRes.status).toBe(200);
      const joined = (await jRes.json()) as {
        reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
      };
      const c = new ColyseusClient(wsUrl);
      const r = await c.consumeSeatReservation(joined.reservation, GameState);
      registerNoisyHandlers(r);
      rooms.push(r);
    }

    // 11th player MUST be rejected with 409 (5v5 capacity max 10)
    const overflowRes = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${players[10].token}` },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    expect(overflowRes.status).toBe(409);

    await waitForCondition(() => (hostRoom.state as GameState).players.size === 10);

    // Check health monitoring endpoint during live room
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as { status: string; activeRooms: number };
    expect(healthBody.status).toBe('ok');
    expect(healthBody.activeRooms).toBe(1);

    // Equip AKM (30-rd mag) for TATMADAW squad and mark all 10 READY
    for (let i = 0; i < 10; i++) {
      if (i < 5) {
        rooms[i].send('lobby:select_loadout', {
          primaryId: 'ak47_kalashnikov',
          secondaryId: 'usp45_pistol',
          heavyId: 'rpg7_launcher',
        });
      }
      rooms[i].send('lobby:ready', { ready: true });
    }

    await waitForCondition(() => {
      const st = hostRoom.state as GameState;
      let readyCount = 0;
      st.players.forEach((p) => {
        if (p.ready) readyCount++;
      });
      return readyCount === 10 && st.players.get(players[0].id)?.activeWeaponId === 'ak47_kalashnikov';
    });

    hostRoom.send('lobby:start_match', {});
    await waitForCondition(() => (hostRoom.state as GameState).status === 'IN_PROGRESS', 7000);

    const bridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
    const bridgeZ = LANDMARKS.SOUTH_BRIDGE_Z;

    // Drive both squads cleanly via obstacle-free bridge approach waypoints until 10 team kills complete
    for (let tick = 0; tick < 850; tick++) {
      const st = hostRoom.state as GameState;
      if (st.status === 'ENDED') break;

      for (let i = 0; i < 10; i++) {
        const ps = st.players.get(players[i].id);
        if (!ps || !ps.alive) continue;

        let targetX: number;
        let targetZ: number;
        if (i < 5) {
          // TATMADAW: clear camp structures via (24, 22), then East ramp -> South Bridge deck
          if (ps.x > 26 && ps.z < 20) {
            targetX = 24;
            targetZ = 22;
          } else if (Math.abs(ps.z - bridgeZ) < 2.2 && Math.abs(ps.x - bridgeX) < 16) {
            targetX = bridgeX + 2.5;
            targetZ = bridgeZ + ((i % 3) - 1) * 0.35;
          } else {
            targetX = bridgeX + 13;
            targetZ = bridgeZ + ((i % 3) - 1) * 0.4;
          }
        } else {
          // EAO: clear village stilt house (-36, 27) via (-28, 34), then West ramp -> South Bridge deck
          if (ps.x < -28) {
            targetX = -26;
            targetZ = bridgeZ + 6;
          } else if (Math.abs(ps.z - bridgeZ) < 2.2 && Math.abs(ps.x - bridgeX) < 16) {
            targetX = bridgeX - 2.5;
            targetZ = bridgeZ + ((i % 3) - 1) * 0.35;
          } else {
            targetX = bridgeX - 13;
            targetZ = bridgeZ + ((i % 3) - 1) * 0.4;
          }
        }

        const distToTarget = Math.hypot(targetX - ps.x, targetZ - ps.z);
        const { yaw } = aimAngles(ps.x, ps.y, ps.z, targetX, ps.y, targetZ);

        rooms[i].send('combat:input', {
          seq: ++players[i].seq,
          dt: 1 / 30,
          forward: distToTarget > 1.2,
          backward: false,
          left: false,
          right: false,
          analogX: 0,
          analogZ: 0,
          sprint: distToTarget > 6,
          crouch: false,
          jump: false,
          ads: false,
          yaw,
          pitch: 0,
          weaponSlot: 0,
        });
      }

      if (tick > 20 && tick % 3 === 0) {
        for (let attackerIdx = 0; attackerIdx < 5; attackerIdx++) {
          const attacker = st.players.get(players[attackerIdx].id);
          if (!attacker || !attacker.alive) continue;
          if (attacker.ammoInMag === 0 && !attacker.isReloading) {
            rooms[attackerIdx].send('combat:reload', { weaponId: 'ak47_kalashnikov' });
            continue;
          }
          // Pick closest alive EAO victim within sightline distance
          let victim: PlayerState | null = null;
          let bestDist = 48;
          for (let vIdx = 5; vIdx < 10; vIdx++) {
            const candidate = st.players.get(players[vIdx].id);
            if (!candidate || !candidate.alive || candidate.spawnProtectSec > 0) continue;
            const d = Math.hypot(attacker.x - candidate.x, attacker.z - candidate.z);
            if (d < bestDist) {
              bestDist = d;
              victim = candidate;
            }
          }
          if (!victim) continue;

          const { yaw, pitch } = aimAngles(
            attacker.x,
            attacker.y + 1.66,
            attacker.z,
            victim.x,
            victim.y + 1.25,
            victim.z
          );
          rooms[attackerIdx].send('combat:fire', {
            seq: players[attackerIdx].seq,
            shotId: `5v5_${attackerIdx}_${tick}`,
            yaw,
            pitch,
            ads: true,
            weaponId: 'ak47_kalashnikov',
          });
        }
      }

      await new Promise((r) => setTimeout(r, 34));
    }

    await waitForCondition(() => (hostRoom.state as GameState).status === 'ENDED', 10_000);
    expect((hostRoom.state as GameState).tatmadawScore).toBeGreaterThanOrEqual(10);

    // Verify all 10 match_players rows and career statistics persisted cleanly in PostgreSQL
    const dbMatchPlayers = await db.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM match_players;');
    expect(Number(dbMatchPlayers.rows[0].cnt)).toBe(10);

    const statsRes = await fetch(`${baseUrl}/api/mp/players/me/stats`, {
      headers: { Authorization: `Bearer ${players[0].token}` },
    });
    expect(statsRes.status).toBe(200);
    const hostStats = (await statsRes.json()) as { statistics: { teamWins: number; totalMatches: number } };
    expect(hostStats.statistics.teamWins).toBe(1);
    expect(hostStats.statistics.totalMatches).toBe(1);

    for (const r of rooms) {
      await r.leave(true);
    }
  }, 55_000);

  it('handles 2-player and 10-player 30 Hz simulation load cleanly within real-time tick budget and tolerates latency + packet loss', async () => {
    const logger = createStructuredLogger('silent');

    const runBench = (playerCount: number, ticks: number) => {
      const state = new GameState();
      state.roomId = randomUUID();
      state.mode = playerCount <= 2 ? 'DUEL_1V1' : 'TEAM_5V5';
      state.status = 'IN_PROGRESS';
      state.scoreLimit = 50;
      state.matchDurationSec = 600;
      state.matchTimerSec = 600;

      const controller = new MatchController(state, null, null, logger);
      const sim = new CombatSimulationCoordinator(logger, {
        broadcast: () => undefined,
        sendToPlayer: () => undefined,
      });

      const list: PlayerState[] = [];
      for (let i = 0; i < playerCount; i++) {
        const p = new PlayerState();
        p.playerId = randomUUID();
        p.callsign = `BENCH-${i}`;
        p.team = i % 2 === 0 ? 'TATMADAW' : 'EAO';
        p.x = (i % 5) * 4 - 8;
        p.y = 1.2;
        p.z = i % 2 === 0 ? 28 : 20;
        p.alive = true;
        p.hp = 100;
        state.players.set(p.playerId, p);
        sim.onPlayerJoined(p);
        list.push(p);
      }

      const durationsMs: number[] = [];
      let seq = 0;
      for (let t = 0; t < ticks; t++) {
        const nowMs = 1_000_000 + t * 33;
        const tickStart = performance.now();

        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          // Simulate 20% packet loss on input sequences (drops every 5th sequence!)
          seq += 1;
          if (t % 5 === 4 && i % 2 === 1) {
            continue;
          }
          sim.handleMoveInput(
            p,
            {
              seq,
              dt: 1 / 30,
              forward: true,
              backward: false,
              left: i % 3 === 0,
              right: false,
              analogX: 0,
              analogZ: 0,
              sprint: true,
              crouch: false,
              jump: t % 30 === 0,
              ads: false,
              yaw: (i * 0.4 + t * 0.02) % Math.PI,
              pitch: 0,
              weaponSlot: 0,
            },
            nowMs
          );
          if (t % 5 === 0) {
            sim.handleFire(
              state,
              p,
              {
                seq,
                shotId: `bench_${i}_${t}`,
                yaw: p.yaw,
                pitch: 0,
                ads: true,
                weaponId: 'ma1_carbine',
              },
              nowMs
            );
          }
        }
        sim.stepSimulation(state, 1 / 30, controller, nowMs);
        durationsMs.push(performance.now() - tickStart);
      }

      durationsMs.sort((a, b) => a - b);
      const meanMs = durationsMs.reduce((a, b) => a + b, 0) / durationsMs.length;
      const p95Ms = durationsMs[Math.floor(durationsMs.length * 0.95)];
      const maxMs = durationsMs[durationsMs.length - 1];
      return { meanMs, p95Ms, maxMs, forwardCheck: forwardVectorFromAngles(0, 0) };
    };

    const twoPlayerMetrics = runBench(2, 150);
    const tenPlayerMetrics = runBench(10, 150);
    console.info(
      `[PHASE6_BENCH] 2p_mean=${twoPlayerMetrics.meanMs.toFixed(3)}ms 2p_p95=${twoPlayerMetrics.p95Ms.toFixed(3)}ms 10p_mean=${tenPlayerMetrics.meanMs.toFixed(3)}ms 10p_p95=${tenPlayerMetrics.p95Ms.toFixed(3)}ms 10p_max=${tenPlayerMetrics.maxMs.toFixed(3)}ms`
    );

    // Must remain well under the 33.33ms 30 Hz server tick budget
    expect(twoPlayerMetrics.meanMs).toBeLessThan(10);
    expect(tenPlayerMetrics.meanMs).toBeLessThan(20);
    expect(tenPlayerMetrics.p95Ms).toBeLessThan(33.33);
    expect(twoPlayerMetrics.forwardCheck.z).toBeCloseTo(-1, 5);

    // Verify Colyseus server transport handles simulated 65ms RTT latency cleanly
    const db = await createPgliteDb();
    await runMigrations(db, MIGRATIONS_DIR);
    const jwtSecret = 'phase6_latency_jwt_secret_key_32_chars';
    const server = bootstrapGameServer({
      config: loadServerConfig({
        NODE_ENV: 'test',
        PORT: '0',
        JWT_SECRET_KEY: jwtSecret,
        ROOM_CODE_SECRET: 'phase6_latency_room_hmac_secret',
      }),
      db,
      logger: createStructuredLogger('silent'),
    });
    server.gameServer.simulateLatency(65);
    const port = await server.listen();
    activeServers.push(server);

    const pId = randomUUID();
    const tok = jwt.sign({ sub: pId, username: 'lag_op', callsign: 'LAG-01' }, jwtSecret);
    const res = await fetch(`http://127.0.0.1:${port}/api/mp/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: JSON.stringify({ mode: 'DUEL_1V1' }),
    });
    const created = (await res.json()) as {
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };
    const c = new ColyseusClient(`ws://127.0.0.1:${port}`);
    const room = await c.consumeSeatReservation(created.reservation, GameState);
    room.onMessage('room:welcome', () => undefined);
    room.onMessage('net:pong', () => undefined);

    let pongReceived = false;
    room.onMessage('net:pong', () => {
      pongReceived = true;
    });
    room.send('net:ping', { clientTs: Math.round(performance.now()), lastRttMs: 65 });
    await waitForCondition(() => pongReceived, 5000);
    await room.leave(true);
  }, 25_000);
});
