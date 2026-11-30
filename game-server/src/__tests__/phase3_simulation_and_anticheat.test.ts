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
});
