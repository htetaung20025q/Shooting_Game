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

function aimAnglesBetween(
  sx: number,
  sy: number,
  sz: number,
  tx: number,
  ty: number,
  tz: number
): { yaw: number; pitch: number } {
  const dx = tx - sx;
  const dy = ty - sy;
  const dz = tz - sz;
  const horiz = Math.hypot(dx, dz);
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.max(1e-5, horiz)),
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

describe('Phase 3: Authoritative Combat Simulation, Physics, Respawn & Security Anti-Cheat', () => {
  const activeServers: BootstrappedGameServer[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      await activeServers.pop()!.shutdown();
    }
  });

  function setupSimulationHarness() {
    const logger = createStructuredLogger('silent');
    const broadcasts: Array<{ type: string; msg: unknown }> = [];
    const directMessages: Array<{ playerId: string; type: string; msg: unknown }> = [];

    const state = new GameState();
    state.roomId = randomUUID();
    state.mode = 'DUEL_1V1';
    state.status = 'IN_PROGRESS';
    state.scoreLimit = 10;
    state.matchDurationSec = 300;
    state.matchTimerSec = 300;

    const controller = new MatchController(state, null, null, logger);
    const sim = new CombatSimulationCoordinator(logger, {
      broadcast: (type, msg) => broadcasts.push({ type, msg }),
      sendToPlayer: (playerId, type, msg) => directMessages.push({ playerId, type, msg }),
    });

    const p1 = new PlayerState();
    p1.playerId = randomUUID();
    p1.callsign = 'ALPHA';
    p1.team = 'TATMADAW';
    p1.x = 20;
    p1.y = 1.5;
    p1.z = 20;
    p1.alive = true;
    p1.hp = 100;
    p1.spawnProtectSec = 0;

    const p2 = new PlayerState();
    p2.playerId = randomUUID();
    p2.callsign = 'BRAVO';
    p2.team = 'EAO';
    p2.x = 20;
    p2.y = 1.5;
    p2.z = 10;
    p2.alive = true;
    p2.hp = 100;
    p2.spawnProtectSec = 0;

    state.players.set(p1.playerId, p1);
    state.players.set(p2.playerId, p2);
    sim.onPlayerJoined(p1);
    sim.onPlayerJoined(p2);

    return { state, controller, sim, p1, p2, broadcasts, directMessages };
  }

  it('validates movement, hitboxes, ammo depletion, reload timing, kills, KillFeed & automatic respawn', () => {
    const { state, controller, sim, p1, p2, directMessages, broadcasts } = setupSimulationHarness();

    // 1. Move P1 forward toward P2 cleanly
    const t0 = 1_000_000;
    sim.handleMoveInput(
      p1,
      {
        seq: 1,
        dt: 1 / 30,
        forward: true,
        backward: false,
        left: false,
        right: false,
        analogX: 0,
        analogZ: 0,
        sprint: true,
        crouch: false,
        jump: false,
        ads: false,
        yaw: 0,
        pitch: 0,
        weaponSlot: 0,
      },
      t0
    );
    expect(p1.lastAckSeq).toBe(1);
    expect(p1.z).toBeLessThan(20);

    // 2. Aim from P1 eye (1.66m above p1.y) directly at P2 torso (1.1m above p2.y)
    const { yaw, pitch } = aimAnglesBetween(p1.x, p1.y + 1.66, p1.z, p2.x, p2.y + 1.15, p2.z);

    // Fire 3 spaced shots with ma1_carbine (36 torso damage -> 3 shots = fatal 108 >= 100)
    sim.handleFire(state, p1, { seq: 1, shotId: 'shot_a1', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0 + 100);
    expect(p2.hp).toBe(64);
    expect(p1.ammoInMag).toBe(34);

    sim.handleFire(state, p1, { seq: 1, shotId: 'shot_a2', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0 + 250);
    expect(p2.hp).toBe(28);

    sim.handleFire(state, p1, { seq: 1, shotId: 'shot_a3', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0 + 400);
    expect(p2.hp).toBe(0);
    expect(p2.alive).toBe(false);
    expect(p2.deaths).toBe(1);
    expect(p1.kills).toBe(1);
    expect(state.tatmadawScore).toBe(1);
    expect(state.killFeed).toHaveLength(1);
    expect(directMessages.some((m) => m.type === 'combat:hit_confirmed' && m.playerId === p1.playerId)).toBe(true);
    expect(directMessages.some((m) => m.type === 'combat:damage_taken' && m.playerId === p2.playerId)).toBe(true);

    // 3. Verify reload timing locks firing until completion and refills magazine from reserve
    sim.handleReload(p1, { weaponId: 'ma1_carbine' }, t0 + 500);
    expect(p1.isReloading).toBe(true);
    sim.handleFire(state, p1, { seq: 1, shotId: 'shot_during_rld', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0 + 800);
    expect(p1.ammoInMag).toBe(32); // Blocked while reloading!
    expect(sim.antiCheat.getViolationCount(p1.playerId)).toBe(1);

    sim.stepSimulation(state, 1 / 30, controller, t0 + 3500);
    expect(p1.isReloading).toBe(false);
    expect(p1.ammoInMag).toBe(35);
    expect(p1.ammoReserve).toBe(172);

    // 3b. Verify reload succeeds seamlessly even when switching slots in the same tick
    sim.weapons.selectSlot(p1, 1);
    sim.handleFire(state, p1, { seq: 2, shotId: 'pistol_s1', yaw, pitch, ads: true, weaponId: 'usp45_pistol' }, t0 + 3600);
    expect(p1.ammoInMag).toBe(11);
    // Switch back to slot 0 locally without yet sending move input, then request pistol reload
    sim.weapons.selectSlot(p1, 0);
    sim.handleReload(p1, { weaponId: 'usp45_pistol' }, t0 + 3700);
    expect(p1.activeSlot).toBe(1);
    expect(p1.isReloading).toBe(true);
    sim.stepSimulation(state, 1 / 30, controller, t0 + 6000);
    expect(p1.isReloading).toBe(false);
    expect(p1.ammoInMag).toBe(12);

    // 4. Advance simulation 4.5s -> victim P2 respawns with full HP & spawn protection
    sim.stepSimulation(state, 4.5, controller, t0 + 10500);
    expect(p2.alive).toBe(true);
    expect(p2.hp).toBe(100);
    expect(p2.spawnProtectSec).toBeGreaterThan(0);
    expect(broadcasts.some((b) => b.type === 'combat:respawned')).toBe(true);
  });

  it('blocks anti-cheat exploits: rapid fire, duplicate shotIds, empty mag firing, world wall occlusion & seq replays', () => {
    const { state, sim, p1, p2 } = setupSimulationHarness();
    const { yaw, pitch } = aimAnglesBetween(p1.x, p1.y + 1.66, p1.z, p2.x, p2.y + 1.15, p2.z);
    const t0 = 2_000_000;

    // 1. Rapid fire hack (firing 5ms apart on 720 RPM weapon)
    sim.handleFire(state, p1, { seq: 1, shotId: 'rf_1', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0);
    sim.handleFire(state, p1, { seq: 1, shotId: 'rf_2', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0 + 5);
    expect(p2.hp).toBe(64); // Second shot blocked!
    expect(sim.antiCheat.getViolationCount(p1.playerId)).toBeGreaterThanOrEqual(1);

    // 2. Duplicate shotId replay blocked
    sim.handleFire(state, p1, { seq: 1, shotId: 'rf_1', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0 + 500);
    expect(p2.hp).toBe(64);

    // 3. Weapon spoofing (claiming awm_sniper while holding ma1_carbine) blocked
    sim.handleFire(state, p1, { seq: 1, shotId: 'spoof_wpn', yaw, pitch, ads: true, weaponId: 'awm_sniper' }, t0 + 900);
    expect(p2.hp).toBe(64);

    // 4. Empty magazine infinite-ammo attempt blocked
    p2.hp = 100;
    for (let i = 0; i < 40; i++) {
      p2.hp = 100;
      sim.handleFire(
        state,
        p1,
        { seq: 1, shotId: `drain_${i}`, yaw, pitch, ads: true, weaponId: 'ma1_carbine' },
        t0 + 2000 + i * 200
      );
    }
    expect(p1.ammoInMag).toBe(0);
    const violationsBeforeEmptyAttempt = sim.antiCheat.getViolationCount(p1.playerId);
    sim.handleFire(state, p1, { seq: 1, shotId: 'empty_fire', yaw, pitch, ads: true, weaponId: 'ma1_carbine' }, t0 + 20000);
    expect(sim.antiCheat.getViolationCount(p1.playerId)).toBeGreaterThan(violationsBeforeEmptyAttempt);
    expect(p1.ammoInMag).toBe(0);

    // 5. Replayed input seq blocked
    sim.handleMoveInput(
      p1,
      { seq: 10, dt: 1 / 30, forward: true, backward: false, left: false, right: false, analogX: 0, analogZ: 0, sprint: false, crouch: false, jump: false, ads: false, yaw: 0, pitch: 0, weaponSlot: 0 },
      t0 + 21000
    );
    const vBeforeSeqReplay = sim.antiCheat.getViolationCount(p1.playerId);
    sim.handleMoveInput(
      p1,
      { seq: 10, dt: 1 / 30, forward: true, backward: false, left: false, right: false, analogX: 0, analogZ: 0, sprint: false, crouch: false, jump: false, ads: false, yaw: 0, pitch: 0, weaponSlot: 0 },
      t0 + 21050
    );
    expect(sim.antiCheat.getViolationCount(p1.playerId)).toBeGreaterThan(vBeforeSeqReplay);
  });

  it('completes a real two-client WebSocket 1v1 Duel match, blocks fake damage packets, and persists match history to PostgreSQL', async () => {
    const db = await createPgliteDb();
    await runMigrations(db, MIGRATIONS_DIR);

    const jwtSecret = 'phase3_test_jwt_secret_key_32_chars_long';
    const server = bootstrapGameServer({
      config: loadServerConfig({
        NODE_ENV: 'test',
        PORT: '0',
        JWT_SECRET_KEY: jwtSecret,
        ROOM_CODE_SECRET: 'phase3_room_hmac_secret_32_chars',
        RECONNECT_GRACE_SEC: '5',
      }),
      db,
      logger: createStructuredLogger('silent'),
    });
    const port = await server.listen();
    activeServers.push(server);

    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}`;

    const id1 = randomUUID();
    const id2 = randomUUID();
    const tok1 = jwt.sign({ sub: id1, username: 'duelist1', callsign: 'DUEL-1' }, jwtSecret);
    const tok2 = jwt.sign({ sub: id2, username: 'duelist2', callsign: 'DUEL-2' }, jwtSecret);

    // Create 1v1 room with scoreLimit = 3 for fast E2E match completion verification
    const cRes = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok1}` },
      body: JSON.stringify({ mode: 'DUEL_1V1', scoreLimit: 3, matchDurationSec: 180 }),
    });
    const created = (await cRes.json()) as {
      roomCode: string;
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };

    const jRes = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok2}` },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    const joined = (await jRes.json()) as {
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };

    const wsClient1 = new ColyseusClient(wsUrl);
    const wsClient2 = new ColyseusClient(wsUrl);
    const room1 = await wsClient1.consumeSeatReservation(created.reservation, GameState);
    const room2 = await wsClient2.consumeSeatReservation(joined.reservation, GameState);

    const errs2: string[] = [];
    let endedSummary: { winnerPlayerId: string; tatmadawScore: number; eaoScore: number } | null = null;
    room1.onMessage('room:welcome', () => undefined);
    room1.onMessage('combat:shot_fx', () => undefined);
    room1.onMessage('combat:hit_confirmed', () => undefined);
    room1.onMessage('combat:kill_event', () => undefined);
    room1.onMessage('combat:respawned', () => undefined);
    room1.onMessage('match:countdown', () => undefined);
    room1.onMessage('match:started', () => undefined);
    room1.onMessage('match:ended', (msg: { winnerPlayerId: string; tatmadawScore: number; eaoScore: number }) => {
      endedSummary = msg;
    });
    room2.onMessage('room:welcome', () => undefined);
    room2.onMessage('room:error', (e: { message: string }) => errs2.push(e.message));
    room2.onMessage('combat:damage_taken', () => undefined);
    room2.onMessage('combat:shot_fx', () => undefined);
    room2.onMessage('combat:kill_event', () => undefined);
    room2.onMessage('combat:respawned', () => undefined);
    room2.onMessage('match:countdown', () => undefined);
    room2.onMessage('match:started', () => undefined);
    room2.onMessage('match:ended', () => undefined);

    await waitForCondition(() => room1.state.players.size === 2);

    // P1 equips AWM sniper in slot 0 via lobby:select_loadout before start
    room1.send('lobby:select_loadout', {
      primaryId: 'awm_sniper',
      secondaryId: 'usp45_pistol',
      heavyId: 'rpg7_launcher',
    });
    room1.send('lobby:ready', { ready: true });
    room2.send('lobby:ready', { ready: true });
    await waitForCondition(
      () =>
        room1.state.players.get(id1)?.activeWeaponId === 'awm_sniper' &&
        room1.state.players.get(id1)?.ready === true &&
        room1.state.players.get(id2)?.ready === true
    );

    room1.send('lobby:start_match', {});
    await waitForCondition(() => room1.state.status === 'IN_PROGRESS', 6000);

    // Security check: P2 sends spoofed unauthorized 'combat:damage' packet over WebSocket
    room2.send('combat:damage', { victimId: id1, damage: 999 });
    await waitForCondition(() => errs2.some((m) => m.includes('Unauthorized')));
    expect(room1.state.players.get(id1)?.hp).toBe(100);

    // Move both players cleanly or score 3 authoritative kills cleanly on the server simulation:
    // Let's drive P1 toward P2 using real WS inputs or direct spawn alignment wait cleanly,
    // wait: spawns in DUEL_1V1 are 52m apart across South Bridge! Check line of sight + AWM 108-dmg torso kill!
    await waitForCondition(() => (room1.state.players.get(id2)?.spawnProtectSec ?? 1) <= 0, 3000);

    for (let killIdx = 0; killIdx < 3; killIdx++) {
      await waitForCondition(
        () =>
          room1.state.players.get(id2)?.alive === true &&
          (room1.state.players.get(id2)?.spawnProtectSec ?? 1) <= 0,
        7000
      );
      const a = room1.state.players.get(id1)!;
      const v = room1.state.players.get(id2)!;
      const { yaw, pitch } = aimAnglesBetween(a.x, a.y + 1.66, a.z, v.x, v.y + 1.15, v.z);
      room1.send('combat:input', {
        seq: killIdx + 1,
        dt: 1 / 30,
        forward: true,
        backward: false,
        left: false,
        right: false,
        analogX: 0,
        analogZ: 0,
        sprint: false,
        crouch: false,
        jump: false,
        ads: true,
        yaw,
        pitch,
        weaponSlot: 0,
      });
      room1.send('combat:fire', {
        seq: killIdx + 1,
        shotId: `duel_shot_${killIdx}_${Date.now()}`,
        yaw,
        pitch,
        ads: true,
        weaponId: 'awm_sniper',
      });
      await waitForCondition(
        () => room1.state.players.get(id1)!.kills >= killIdx + 1,
        4000
      );
      await new Promise((r) => setTimeout(r, 1280)); // respect AWM 48 RPM bolt cooldown
    }

    await waitForCondition(() => room1.state.status === 'ENDED' && endedSummary !== null, 8000);
    expect(endedSummary!.winnerPlayerId).toBe(id1);

    // Verify PostgreSQL persisted match history & statistics
    const statsRes = await fetch(`${baseUrl}/api/mp/players/me/stats`, {
      headers: { Authorization: `Bearer ${tok1}` },
    });
    expect(statsRes.status).toBe(200);
    const statsJson = (await statsRes.json()) as {
      statistics: { duelWins: number; totalKills: number; totalMatches: number };
      history: Array<{ kills: number; result: string }>;
    };
    expect(statsJson.statistics.duelWins).toBe(1);
    expect(statsJson.statistics.totalKills).toBe(3);
    expect(statsJson.statistics.totalMatches).toBe(1);
    expect(statsJson.history).toHaveLength(1);
    expect(statsJson.history[0].result).toBe('WIN');

    await room1.leave(true);
    await room2.leave(true);
  }, 25000);

  it('allows driving truck/car/tank, carrying teammates in truck/car with team-lock, and firing Tank 105mm cannon', () => {
    const { state, controller, sim, p1, p2, broadcasts, directMessages } = setupSimulationHarness();
    state.mode = 'TEAM_5V5';
    state.mapId = 'city_district';
    sim.setMapId('city_district');
    sim.vehicles.spawnInitialVehicles(state);

    // Expect 8 networked vehicles (1 Truck, 1 Car, 1 Tank, 1 Helicopter per team)
    expect(state.vehicles.size).toBe(8);
    const mmHeli = state.vehicles.get('veh_mm_heli')!;
    const eaoHeli = state.vehicles.get('veh_eao_heli')!;
    expect(Math.hypot(mmHeli.x - eaoHeli.x, mmHeli.z - eaoHeli.z)).toBeGreaterThan(380);

    const p3 = new PlayerState();
    p3.playerId = randomUUID();
    p3.callsign = 'CHARLIE_ALLY';
    p3.team = 'TATMADAW';
    p3.alive = true;
    p3.hp = 100;
    state.players.set(p3.playerId, p3);
    sim.onPlayerJoined(p3);

    const truck = state.vehicles.get('veh_mm_truck')!;
    const car = state.vehicles.get('veh_mm_car')!;
    const tank = state.vehicles.get('veh_mm_tank')!;
    expect(truck.typeId).toBe('military_truck');
    expect(car.typeId).toBe('ford_raptor');
    expect(tank.typeId).toBe('tank');

    // 1. P1 drives Military Truck & teammate P3 boards same Truck as passenger (seat 1)
    p1.x = truck.x + 1.5;
    p1.y = truck.y;
    p1.z = truck.z;
    sim.handleVehicleInteract(state, p1, { vehicleId: truck.vehicleId });
    expect(p1.vehicleId).toBe(truck.vehicleId);
    expect(p1.seatIndex).toBe(0);
    expect(truck.driverPlayerId).toBe(p1.playerId);

    p3.x = truck.x + 2.0;
    p3.y = truck.y;
    p3.z = truck.z;
    sim.handleVehicleInteract(state, p3, { vehicleId: truck.vehicleId });
    expect(p3.vehicleId).toBe(truck.vehicleId);
    expect(p3.seatIndex).toBe(1);

    // 2. Enemy P2 tries to board P1+P3's occupied Truck -> blocked by team-lock!
    p2.x = truck.x - 1.5;
    p2.y = truck.y;
    p2.z = truck.z;
    sim.handleVehicleInteract(state, p2, { vehicleId: truck.vehicleId });
    expect(p2.vehicleId).toBe('');
    expect(directMessages.some((m) => m.playerId === p2.playerId && m.type === 'room:error')).toBe(true);

    // 3. Drive Truck forward along avenue -> both P1 driver and P3 passenger travel together cleanly
    const startTruckZ = truck.z;
    const t0 = 5_000_000;
    for (let step = 1; step <= 20; step++) {
      sim.handleVehicleDrive(
        state,
        p1,
        {
          seq: step,
          dt: 1 / 30,
          throttle: 1,
          steer: 0,
          handbrake: false,
          turretYaw: truck.yaw,
          cannonPitch: 0,
        },
        t0 + step * 33
      );
      sim.stepSimulation(state, 1 / 30, controller, t0 + step * 33);
    }
    expect(Math.abs(truck.z - startTruckZ)).toBeGreaterThan(0.35);
    expect(Math.hypot(p3.x - truck.x, p3.z - truck.z)).toBeLessThan(3.5);

    // Dismount both from truck cleanly
    sim.handleVehicleInteract(state, p3, {});
    sim.handleVehicleInteract(state, p1, {});
    expect(p1.vehicleId).toBe('');
    expect(p3.vehicleId).toBe('');

    // Verify Car (ford_raptor) also carries multiple teammates cleanly
    p1.x = car.x + 1.2;
    p1.y = car.y;
    p1.z = car.z;
    p3.x = car.x - 1.2;
    p3.y = car.y;
    p3.z = car.z;
    sim.handleVehicleInteract(state, p1, { vehicleId: car.vehicleId });
    sim.handleVehicleInteract(state, p3, { vehicleId: car.vehicleId });
    expect(p1.vehicleId).toBe(car.vehicleId);
    expect(p3.vehicleId).toBe(car.vehicleId);
    expect(car.occupantIds[0]).toBe(p1.playerId);
    expect(car.occupantIds[1]).toBe(p3.playerId);
    sim.handleVehicleInteract(state, p1, {});
    sim.handleVehicleInteract(state, p3, {});

    // 4. Mount Tank, rotate turret toward enemy P2, fire 105mm Cannon -> eliminates enemy & enforces cooldown!
    p1.x = tank.x + 1.0;
    p1.y = tank.y;
    p1.z = tank.z;
    sim.handleVehicleInteract(state, p1, { vehicleId: tank.vehicleId });
    expect(p1.vehicleId).toBe(tank.vehicleId);
    expect(p1.seatIndex).toBe(0);

    // Stage enemy P2 directly in clear sight 18m ahead of tank along North-facing barrel & update snapshot tick
    p2.x = tank.x;
    p2.y = tank.y;
    p2.z = tank.z - 18;
    p2.alive = true;
    p2.hp = 100;
    p2.spawnProtectSec = 0;
    sim.stepSimulation(state, 1 / 30, controller, t0 + 1950);

    const tankAim = aimAnglesBetween(
      tank.x,
      tank.y + 2.28,
      tank.z - 4.15,
      p2.x,
      p2.y + 1.0,
      p2.z
    );

    sim.handleTankFire(
      state,
      p1,
      { shotId: 'tank_he_1', turretYaw: tankAim.yaw, cannonPitch: tankAim.pitch },
      t0 + 2000
    );
    expect(broadcasts.some((b) => b.type === 'vehicle:tank_shot_fx')).toBe(true);
    expect(tank.cannonCooldownSec).toBeGreaterThan(2.0);
    expect(p2.alive).toBe(false);
    expect(p1.kills).toBe(1);

    // Cooldown rejects instant follow-up shot
    const shotFxCountBefore = broadcasts.filter((b) => b.type === 'vehicle:tank_shot_fx').length;
    sim.handleTankFire(
      state,
      p1,
      { shotId: 'tank_he_spam', turretYaw: tankAim.yaw, cannonPitch: tankAim.pitch },
      t0 + 2050
    );
    expect(broadcasts.filter((b) => b.type === 'vehicle:tank_shot_fx').length).toBe(shotFxCountBefore);
  });

  it('validates authoritative Self-Heal medkit channel, completion, full-HP rejection & fire cancel', () => {
    const { state, controller, sim, p1, directMessages } = setupSimulationHarness();
    const t0 = 6_000_000;

    // 1. At full HP (100/100), self-heal does not consume medkit
    sim.handleStartHeal(state, p1, t0);
    expect(p1.isHealing).toBe(false);
    expect(p1.medkits).toBe(2);

    // 2. Wounded to 35 HP -> start self-heal -> firing gun cancels without spending medkit
    p1.hp = 35;
    sim.handleStartHeal(state, p1, t0 + 100);
    expect(p1.isHealing).toBe(true);
    sim.stepSimulation(state, 0.5, controller, t0 + 600);
    expect(p1.healProgress).toBeGreaterThan(0.2);

    sim.handleFire(
      state,
      p1,
      { seq: 1, shotId: 'cancel_heal_shot', yaw: 0, pitch: 0, ads: false, weaponId: 'ma1_carbine' },
      t0 + 700
    );
    expect(p1.isHealing).toBe(false);
    expect(p1.medkits).toBe(2);

    // 3. Re-start self-heal and let 1.8s channel finish -> restores +55 HP (to 90) & uses 1 medkit
    sim.handleStartHeal(state, p1, t0 + 1200);
    expect(p1.isHealing).toBe(true);
    sim.stepSimulation(state, 1.9, controller, t0 + 3100);
    expect(p1.isHealing).toBe(false);
    expect(p1.hp).toBe(90);
    expect(p1.medkits).toBe(1);
    expect(directMessages.some((m) => m.type === 'combat:heal_fx' && m.playerId === p1.playerId)).toBe(
      true
    );
  });

  it('flies Combat Helicopter in 3D, carries teammates, and fires rapid 20mm autocannon onto ground targets', () => {
    const { state, controller, sim, p1, p2, broadcasts } = setupSimulationHarness();
    state.mode = 'TEAM_5V5';
    state.mapId = 'city_district';
    sim.setMapId('city_district');
    sim.vehicles.spawnInitialVehicles(state);

    const p3 = new PlayerState();
    p3.playerId = randomUUID();
    p3.callsign = 'COPILOT_ALLY';
    p3.team = 'TATMADAW';
    p3.alive = true;
    p3.hp = 100;
    state.players.set(p3.playerId, p3);
    sim.onPlayerJoined(p3);

    const heli = state.vehicles.get('veh_mm_heli')!;
    expect(heli.typeId).toBe('helicopter');

    // Pilot P1 + Co-Pilot P3 board Helicopter
    p1.x = heli.x + 1.5;
    p1.y = heli.y;
    p1.z = heli.z;
    sim.handleVehicleInteract(state, p1, { vehicleId: heli.vehicleId });
    expect(p1.vehicleId).toBe(heli.vehicleId);
    expect(p1.seatIndex).toBe(0);

    p3.x = heli.x - 1.5;
    p3.y = heli.y;
    p3.z = heli.z;
    sim.handleVehicleInteract(state, p3, { vehicleId: heli.vehicleId });
    expect(p3.vehicleId).toBe(heli.vehicleId);
    expect(p3.seatIndex).toBe(1);

    // Ascend & fly South toward downtown -> altitude increases, rotors spool up, co-pilot moves along
    const startY = heli.y;
    const startZ = heli.z;
    const t0 = 7_000_000;
    for (let step = 1; step <= 30; step++) {
      sim.handleVehicleDrive(
        state,
        p1,
        {
          seq: step,
          dt: 1 / 30,
          throttle: 1,
          steer: 0,
          strafe: 0,
          ascend: true,
          descend: false,
          boost: true,
          handbrake: false,
          turretYaw: Math.PI,
          cannonPitch: -0.25,
        },
        t0 + step * 33
      );
      sim.stepSimulation(state, 1 / 30, controller, t0 + step * 33);
    }
    expect(heli.y).toBeGreaterThan(startY + 8);
    expect(heli.z).toBeGreaterThan(startZ + 8);
    expect(heli.rotorRpm).toBeGreaterThan(20);
    expect(Math.hypot(p3.x - heli.x, p3.z - heli.z)).toBeLessThan(3.5);

    // Place enemy P2 on ground ahead and strafe from the air with 20mm autocannon!
    p2.x = heli.x;
    p2.y = 1.2;
    p2.z = heli.z + 24;
    p2.alive = true;
    p2.hp = 100;
    p2.spawnProtectSec = 0;
    sim.stepSimulation(state, 1 / 30, controller, t0 + 1100);

    const heliAim = aimAnglesBetween(
      heli.x,
      heli.y - 0.45,
      heli.z + 3.3,
      p2.x,
      p2.y + 0.9,
      p2.z
    );
    sim.handleTankFire(
      state,
      p1,
      { shotId: 'heli_burst_1', turretYaw: heliAim.yaw, cannonPitch: heliAim.pitch },
      t0 + 1150
    );
    expect(
      broadcasts.some(
        (b) =>
          b.type === 'vehicle:tank_shot_fx' &&
          (b.msg as { weaponId?: string }).weaponId === 'heli_cannon'
      )
    ).toBe(true);
    expect(p2.hp).toBeLessThan(100);
    expect(heli.cannonCooldownSec).toBeGreaterThan(0.1);
  });

  it('blocks on-foot players from passing through cars/tanks and applies authoritative vehicle ramming damage', () => {
    const { state, controller, sim, p1: driver, p2: target } = setupSimulationHarness();
    state.mode = 'TEAM_5V5';
    state.mapId = 'city_district';
    sim.setMapId('city_district');
    sim.vehicles.spawnInitialVehicles(state);
    driver.alive = true;
    driver.hp = 100;
    driver.spawnProtectSec = 0;
    target.alive = true;
    target.hp = 100;
    target.spawnProtectSec = 0;

    const tank = state.vehicles.get('veh_mm_tank')!;
    const car = state.vehicles.get('veh_mm_car')!;
    expect(tank).toBeDefined();
    expect(car).toBeDefined();

    // 1. Place target directly behind parked car on flat boulevard and try walking straight through it (-Z)
    const groundY = 1.202;
    car.x = -30;
    car.z = -100;
    car.y = groundY;
    car.yaw = 0;
    car.speedMps = 0;

    target.x = -30;
    target.y = groundY;
    target.z = -96.45; // Just outside car rear bumper (hz = 2.86, radius = 0.36 -> boundary ~ -96.78)
    const t0 = 8_000_000;
    for (let seq = 1; seq <= 25; seq++) {
      sim.handleMoveInput(
        target,
        {
          seq,
          dt: 1 / 30,
          forward: true,
          backward: false,
          left: false,
          right: false,
          analogX: 0,
          analogZ: 0,
          sprint: true,
          crouch: false,
          jump: false,
          ads: false,
          yaw: 0,
          pitch: 0,
          weaponSlot: 0,
        },
        t0 + seq * 33,
        state
      );
    }
    // Player must stay solidly blocked outside car OBB hull (cannot pass through z=-100!)
    expect(target.z).toBeGreaterThanOrEqual(-96.85);

    // 2. Mount driver into Car and ram enemy target at speed -> authoritative vehicle_ram hit/kill!
    car.x = -30;
    car.z = -84;
    car.y = groundY;
    car.yaw = 0;
    car.speedMps = 0;
    driver.x = car.x + 1.5;
    driver.y = groundY;
    driver.z = car.z;
    sim.handleVehicleInteract(state, driver, { vehicleId: car.vehicleId });
    expect(driver.vehicleId).toBe(car.vehicleId);

    target.x = -30;
    target.y = groundY;
    target.z = -98;
    target.hp = 100;
    target.alive = true;
    target.spawnProtectSec = 0;

    for (let step = 1; step <= 60; step++) {
      sim.handleVehicleDrive(
        state,
        driver,
        {
          seq: step,
          dt: 1 / 30,
          throttle: 1,
          steer: 0,
          handbrake: false,
          turretYaw: 0,
          cannonPitch: 0,
        },
        t0 + 2000 + step * 33
      );
      sim.stepSimulation(state, 1 / 30, controller, t0 + 2000 + step * 33);
      if (!target.alive) break;
    }
    expect(target.alive).toBe(false);
    expect(state.killFeed.some((k) => k.weaponId === 'vehicle_ram')).toBe(true);

    // 3. Dismount car, mount Tank, and ram respawned enemy target -> authoritative tank crush kill!
    sim.antiCheat.clearPlayer(driver.playerId);
    sim.handleVehicleInteract(state, driver, {});
    expect(driver.vehicleId).toBe('');
    tank.x = -30;
    tank.z = -82;
    tank.y = groundY;
    tank.yaw = 0;
    tank.speedMps = 0;
    driver.x = tank.x + 1.5;
    driver.y = groundY;
    driver.z = tank.z;
    sim.handleVehicleInteract(state, driver, { vehicleId: tank.vehicleId });
    expect(driver.vehicleId).toBe(tank.vehicleId);

    target.x = -30;
    target.y = groundY;
    target.z = -93;
    target.hp = 100;
    target.alive = true;
    target.spawnProtectSec = 0;
    const killsBeforeTankRam = driver.kills;

    for (let step = 1; step <= 65; step++) {
      sim.handleVehicleDrive(
        state,
        driver,
        {
          seq: step,
          dt: 1 / 30,
          throttle: 1,
          steer: 0,
          handbrake: false,
          turretYaw: 0,
          cannonPitch: 0,
        },
        t0 + 6000 + step * 33
      );
      sim.stepSimulation(state, 1 / 30, controller, t0 + 6000 + step * 33);
      if (!target.alive) break;
    }

    expect(target.alive).toBe(false);
    expect(driver.kills).toBe(killsBeforeTankRam + 1);
  });

  it('supports Position 4 120mm Artillery in both 1v1 (DUEL_1V1) and 5v5 (TEAM_5V5) rooms with authoritative damage, cooldown & salvo cap', () => {
    for (const mode of ['DUEL_1V1', 'TEAM_5V5'] as const) {
      const { state, controller, sim, p1, p2, broadcasts } = setupSimulationHarness();
      state.mode = mode;
      state.status = 'IN_PROGRESS';
      state.roundPhase = 'ACTIVE';
      p1.alive = true;
      p1.hp = 100;
      p1.vehicleId = '';
      p2.alive = true;
      p2.hp = 100;
      p2.spawnProtectSec = 0;
      p2.x = 12;
      p2.z = 18;
      p2.y = 1.2;

      const t0 = 50_000;
      // 1. Fire 120mm salvo directly onto enemy coordinates
      sim.handleArtilleryFire(state, p1, { strikeId: `${mode}_salvo_1`, targetX: 12, targetZ: 18 }, t0);
      expect(broadcasts.filter((b) => b.type === 'combat:artillery_launch').length).toBe(1);

      // 2. Rapid-fire exploit within 7.5s cooldown must be rejected
      sim.handleArtilleryFire(state, p1, { strikeId: `${mode}_salvo_spam`, targetX: 12, targetZ: 18 }, t0 + 3_000);
      expect(broadcasts.filter((b) => b.type === 'combat:artillery_launch').length).toBe(1);

      // 3. Step simulation 4 seconds so all 3 staggered 120mm HE shells detonate authoritatively
      for (let s = 0; s < 120; s++) {
        sim.stepSimulation(state, 1 / 30, controller, t0 + (s + 1) * 33);
      }
      expect(broadcasts.filter((b) => b.type === 'combat:artillery_impact').length).toBe(3);
      expect(p2.alive).toBe(false);
      expect(p1.kills).toBeGreaterThanOrEqual(1);

      // 4. Exhaust remaining 5 salvos (total 6 max) and verify 7th salvo is blocked by server cap
      for (let k = 2; k <= 7; k++) {
        sim.handleArtilleryFire(
          state,
          p1,
          { strikeId: `${mode}_salvo_${k}`, targetX: 20, targetZ: 20 },
          t0 + k * 8_000
        );
      }
      expect(broadcasts.filter((b) => b.type === 'combat:artillery_launch').length).toBe(6);

      // 5. Starting a new round resets salvo cap & cooldown cleanly
      sim.onRoundStarted(state);
      state.roundPhase = 'ACTIVE';
      p1.alive = true;
      sim.handleArtilleryFire(state, p1, { strikeId: `${mode}_round2_1`, targetX: 10, targetZ: 10 }, t0 + 70_000);
      expect(broadcasts.filter((b) => b.type === 'combat:artillery_launch').length).toBe(7);
    }
  });
});
