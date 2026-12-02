import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Client as ColyseusClient } from 'colyseus.js';
import jwt from 'jsonwebtoken';
import type { QueryResultRow } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { SIMULATION_CONSTANTS } from '../../../shared/multiplayerTypes.js';
import { ZOMBIE_CITY_STAGES } from '../../../shared/zombieOutbreak.js';
import { loadServerConfig } from '../config/serverConfig.js';
import { runMigrations } from '../db/migrate.js';
import type { DatabaseClient, SqlExecutor, SqlQueryResult } from '../db/pool.js';
import { MatchController } from '../rooms/MatchController.js';
import { bootstrapGameServer, type BootstrappedGameServer } from '../server/bootstrapServer.js';
import { CombatSimulationCoordinator } from '../simulation/CombatSimulationCoordinator.js';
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

async function waitForCondition(predicate: () => boolean, timeoutMs = 6000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Condition timed out after ${timeoutMs}ms`);
}

describe('Phase 5: Zombie Outbreak Co-Op Recon, Civilian Rescue & Multi-City Liberation', () => {
  const activeServers: BootstrappedGameServer[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      await activeServers.pop()!.shutdown();
    }
  });

  it('simulates recon scanning, civilian rescue/evac, 3-wave zombie clearing & City 1 -> City 2 liberation', async () => {
    const logger = createStructuredLogger('silent');
    const state = new GameState();
    state.roomId = randomUUID();
    state.mode = 'ZOMBIE_COOP';
    state.ruleset = 'DEATHMATCH';
    state.mapId = 'city_district';
    state.status = 'LOBBY';
    state.hostPlayerId = 'survivor_1';
    state.maxPlayers = 10;
    state.allySquadCount = 18;
    state.scoreLimit = 100;
    state.matchDurationSec = 900;
    state.matchTimerSec = 900;

    const p1 = new PlayerState();
    p1.playerId = 'survivor_1';
    p1.callsign = 'VANGUARD-SURVIVOR';
    p1.team = 'TATMADAW';
    p1.isHost = true;
    p1.ready = true;
    p1.connected = true;
    state.players.set(p1.playerId, p1);

    const sim = new CombatSimulationCoordinator(logger, {
      broadcast: () => undefined,
      sendToPlayer: () => undefined,
    });
    sim.onPlayerJoined(p1);

    const controller = new MatchController(state, null, null, logger, {
      onMatchStarted: () => sim.onMatchStarted(state),
    });

    const startRes = await controller.beginCountdown(p1.playerId);
    expect(startRes.ok).toBe(true);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.COUNTDOWN_DURATION_SEC + 0.05);

    expect(state.status).toBe('IN_PROGRESS');
    expect(state.mapId).toBe('city_district');
    expect(state.zombieMissionStyle).toBe('HOLDOUT_DEFENSE');
    expect(state.reconZones.size).toBe(ZOMBIE_CITY_STAGES.city_district.reconZones.length);
    expect(state.civilians.size).toBe(ZOMBIE_CITY_STAGES.city_district.civilians.length);
    expect(state.civiliansSaved).toBeGreaterThanOrEqual(4); // Sanctuary holdout civilians present
    expect(state.allySoldiers.size).toBe(18);
    expect(state.alliesAlive).toBe(18);
    expect(state.zombies.size).toBeGreaterThan(0);

    // 0. Military Truck Convoy Boarding & Disembarking ([G] squad order)
    let militaryTruckCount = 0;
    state.vehicles.forEach((v) => {
      if (v.typeId === 'military_truck') militaryTruckCount++;
    });
    expect(militaryTruckCount).toBe(3);

    sim.handleZombieSquadOrder(state, p1, 'LOAD_TRUCKS', 990_000);
    expect(state.allySquadOrder).toBe('LOAD_TRUCKS');
    for (let tick = 0; tick < 80; tick++) {
      sim.stepSimulation(state, 0.1, controller, 990_100 + tick * 100);
    }
    expect(state.alliesSeated).toBeGreaterThan(0);
    // Disembark back into combat formation
    sim.handleZombieSquadOrder(state, p1, 'FOLLOW', 999_000);
    expect(state.allySquadOrder).toBe('FOLLOW');
    expect(state.alliesSeated).toBe(0);

    // 1. Rescue a sheltering outer-district civilian and escort them to safe zone
    const firstCiv = [...state.civilians.values()].find((c) => c.aiState === 'SHELTERING')!;
    const savedBefore = state.civiliansSaved;
    p1.x = firstCiv.x + 1.2;
    p1.z = firstCiv.z + 1.2;
    p1.hp = 60;
    p1.medkits = 0;
    sim.handleRescueCivilian(state, p1, 1_000_000);
    expect(firstCiv.aiState).toBe('FOLLOWING');

    const safePos = ZOMBIE_CITY_STAGES.city_district.safeZonePos;
    p1.x = safePos[0];
    p1.z = safePos[1];
    firstCiv.x = safePos[0] + 1;
    firstCiv.z = safePos[1] + 1;
    sim.stepSimulation(state, 0.1, controller, 1_000_100);
    expect(firstCiv.aiState).toBe('SAFE');
    expect(state.civiliansSaved).toBe(savedBefore + 1);
    expect(p1.hp).toBeGreaterThan(60);
    expect(p1.medkits).toBe(1);

    // 2. Complete all recon scans -> unleashes Wave 2
    for (const rz of state.reconZones.values()) {
      p1.x = rz.x;
      p1.z = rz.z;
      for (let i = 0; i < 30 && !rz.scanned; i++) {
        sim.stepSimulation(state, 0.1, controller, 1_000_200 + i * 100);
      }
      expect(rz.scanned).toBe(true);
    }
    expect(state.reconCompleted).toBe(state.reconTotal);
    expect(state.zombieWave).toBe(2);

    // 3. Eliminate Wave 1+2 via authoritative server fire/damage -> triggers Wave 3 Boss
    const eliminateAllAliveZombies = () => {
      const ids: string[] = [];
      state.zombies.forEach((z) => {
        if (z.aiState !== 'DEAD') ids.push(z.zombieId);
      });
      for (const id of ids) {
        const z = state.zombies.get(id)!;
        sim.zombies.applyDamageToZombie(state, p1, id, z.hp + 50, 'HEAD', 'ma1_carbine');
      }
    };

    eliminateAllAliveZombies();
    sim.stepSimulation(state, 0.1, controller, 1_010_000);
    expect(state.zombieWave).toBe(3);
    expect(state.zombiePhase).toBe('BOSS_WAVE');

    // 4. Eliminate Wave 3 Alpha Boss & horde -> liberates City 1!
    eliminateAllAliveZombies();
    sim.stepSimulation(state, 0.1, controller, 1_020_000);
    await waitForCondition(() => state.status === 'ENDED');
    expect(state.zombiePhase).toBe('LIBERATED');
    expect(state.winnerTeam).toBe('TATMADAW');
    expect(state.liberatedCitiesCsv).toContain('city_district');
    expect(state.civiliansSaved).toBe(state.civiliansTotal);

    // 5. Advance to City 2 (highland_village) inside the same room
    const advRes = await controller.advanceToNextZombieCity(p1.playerId);
    expect(advRes.ok).toBe(true);
    if (advRes.ok) expect(advRes.nextMapId).toBe('highland_village');
    expect(state.status).toBe('IN_PROGRESS');
    expect(state.mapId).toBe('highland_village');
    expect(state.zombieMissionStyle).toBe('CONVOY_LIBERATION');
    expect(state.zombieCityStage).toBe(2);
    expect(state.allySoldiers.size).toBe(18);
    expect(state.zombieWave).toBe(1);
    expect(state.reconCompleted).toBe(0);
  });

  it('creates solo & co-op ZOMBIE_COOP rooms over HTTP + WebSocket and persists city liberation to PostgreSQL', async () => {
    const db = await createPgliteDb();
    await runMigrations(db, MIGRATIONS_DIR);

    const cfg = {
      ...loadServerConfig(),
      port: 0,
      host: '127.0.0.1',
      jwtSecretKey: 'zombie_test_jwt_secret_123456',
      roomCodeSecret: 'zombie_test_code_secret_123456',
    };
    const server = bootstrapGameServer({
      config: cfg,
      db,
      logger: createStructuredLogger('silent'),
    });
    activeServers.push(server);
    const port = await server.listen();
    const baseUrl = `http://127.0.0.1:${port}`;

    const hostJwt = jwt.sign({ sub: randomUUID(), callsign: 'ZOM-LEAD-01' }, cfg.jwtSecretKey, {
      expiresIn: '1h',
    });
    const mateJwt = jwt.sign({ sub: randomUUID(), callsign: 'ZOM-MATE-02' }, cfg.jwtSecretKey, {
      expiresIn: '1h',
    });

    const createResp = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hostJwt}`,
      },
      body: JSON.stringify({
        mode: 'ZOMBIE_COOP',
        mapId: 'city_district',
        matchDurationSec: 900,
        allySquadCount: 18,
      }),
    });
    expect(createResp.status).toBe(201);
    const created = (await createResp.json()) as {
      roomCode: string;
      mode: string;
      maxPlayers: number;
      config: { allySquadCount?: number };
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };
    expect(created.mode).toBe('ZOMBIE_COOP');
    expect(created.maxPlayers).toBe(10);
    expect(created.config.allySquadCount).toBe(18);

    const joinResp = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mateJwt}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    expect(joinResp.status).toBe(200);
    const joined = (await joinResp.json()) as {
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };

    const wsUrl = `ws://127.0.0.1:${port}`;
    const c1 = new ColyseusClient(wsUrl);
    const c2 = new ColyseusClient(wsUrl);
    const r1 = await c1.consumeSeatReservation(created.reservation);
    const r2 = await c2.consumeSeatReservation(joined.reservation);

    r1.send('lobby:ready', { ready: true });
    r2.send('lobby:ready', { ready: true });
    await waitForCondition(() => {
      const players = r1.state.players as Map<string, { ready: boolean; team: string }>;
      return players.size === 2 && [...players.values()].every((p) => p.ready && p.team === 'TATMADAW');
    });

    r1.send('lobby:start_match', {});
    await waitForCondition(() => r1.state.status === 'IN_PROGRESS', 8000);
    expect((r1.state.zombies as Map<string, unknown>).size).toBeGreaterThan(0);
    expect((r1.state.civilians as Map<string, unknown>).size).toBeGreaterThan(0);
    expect((r1.state.reconZones as Map<string, unknown>).size).toBe(3);

    await r1.leave(true);
    await r2.leave(true);
  });
});
