import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Client as ColyseusClient } from 'colyseus.js';
import jwt from 'jsonwebtoken';
import type { QueryResultRow } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { SIMULATION_CONSTANTS } from '../../../shared/multiplayerTypes.js';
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

function setupHarness(ruleset: 'ELIMINATION_BO5' | 'SECTOR_CONTROL') {
  const logger = createStructuredLogger('silent');
  const roundEvents: Array<{ type: string; payload: unknown }> = [];

  const state = new GameState();
  state.roomId = randomUUID();
  state.mode = 'DUEL_1V1';
  state.ruleset = ruleset;
  state.mapId = 'border_battlefield';
  state.status = 'LOBBY';
  state.scoreLimit =
    ruleset === 'ELIMINATION_BO5'
      ? SIMULATION_CONSTANTS.DUEL_BO5_ROUNDS_TO_WIN
      : SIMULATION_CONSTANTS.SECTOR_CONTROL_SCORE_LIMIT;
  state.matchDurationSec = SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC;
  state.matchTimerSec = SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC;

  const p1 = new PlayerState();
  p1.playerId = randomUUID();
  p1.callsign = 'ALPHA';
  p1.team = 'TATMADAW';
  p1.isHost = true;
  p1.ready = true;
  p1.connected = true;

  const p2 = new PlayerState();
  p2.playerId = randomUUID();
  p2.callsign = 'BRAVO';
  p2.team = 'EAO';
  p2.ready = true;
  p2.connected = true;

  state.hostPlayerId = p1.playerId;
  state.players.set(p1.playerId, p1);
  state.players.set(p2.playerId, p2);

  let sim: CombatSimulationCoordinator;
  const controller = new MatchController(state, null, null, logger, {
    onMatchStarted: () => sim.onMatchStarted(state),
    onRoundStarted: (roundNumber, sidesSwitched) => {
      sim.onRoundStarted(state);
      roundEvents.push({ type: 'round:started', payload: { roundNumber, sidesSwitched } });
    },
    onRoundEnded: (summary) => {
      roundEvents.push({ type: 'round:ended', payload: summary });
    },
  });

  sim = new CombatSimulationCoordinator(logger, {
    broadcast: (type, msg) => roundEvents.push({ type, payload: msg }),
    sendToPlayer: () => undefined,
  });
  sim.setMapId('border_battlefield');
  sim.onPlayerJoined(p1);
  sim.onPlayerJoined(p2);

  return { state, controller, sim, p1, p2, roundEvents };
}

describe('Phase 5: 1v1 Best-of-5 Tactical Elimination & Sector Control', () => {
  const activeServers: BootstrappedGameServer[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      await activeServers.pop()!.shutdown();
    }
  });

  it('enforces PRE_ROUND freeze, no mid-round respawn, no medkits, Round-3 side switch, ammo refill & Bo5 victory', async () => {
    const { state, controller, sim, p1, p2, roundEvents } = setupHarness('ELIMINATION_BO5');

    const startRes = await controller.beginCountdown(p1.playerId);
    expect(startRes.ok).toBe(true);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.COUNTDOWN_DURATION_SEC + 0.05);

    expect(state.status).toBe('IN_PROGRESS');
    expect(state.roundNumber).toBe(1);
    expect(state.roundPhase).toBe('PRE_ROUND');
    expect(state.vehicles.size).toBeGreaterThan(0);
    expect(p1.medkits).toBe(0);
    expect(p2.medkits).toBe(0);
    expect(state.matchTimerSec).toBe(SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC);

    // PRE_ROUND blocks movement translation, weapon fire, and healing
    const startX = p1.x;
    const startZ = p1.z;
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
      1_000_000,
      state.roundPhase !== 'PRE_ROUND'
    );
    expect(p1.x).toBe(startX);
    expect(p1.z).toBe(startZ);

    sim.handleStartHeal(state, p1, 1_000_050);
    expect(p1.isHealing).toBe(false);

    sim.handleFire(
      state,
      p1,
      {
        seq: 1,
        shotId: 'pre-round-shot',
        yaw: 0,
        pitch: 0,
        ads: false,
        weaponId: p1.activeWeaponId,
      },
      1_000_100
    );
    expect(p1.ammoInMag).toBe(35);

    // Advance past 3s PRE_ROUND
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC + 0.05);
    expect(state.roundPhase).toBe('ACTIVE');

    // Simulate Round 1: consume ammo, eliminate P2, verify no respawn occurs even after 6s
    p1.ammoInMag = 11;
    p2.alive = false;
    p2.hp = 0;
    p2.respawnTimerSec = 0.5;
    await controller.stepLifecycle(0.1);
    sim.stepSimulation(state, 5.0, controller, 1_010_000);
    expect(p2.alive).toBe(false);
    expect(state.roundPhase).toBe('ROUND_END');
    expect(state.roundWinnerTeam).toBe('TATMADAW');
    expect(state.tatmadawScore).toBe(1);
    expect(p1.roundWins).toBe(1);

    // Transition Round 1 -> Round 2 (4s ROUND_END), confirm ammo refilled and clock reset to 480s
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_ROUND_END_SEC + 0.05);
    expect(state.roundNumber).toBe(2);
    expect(state.roundPhase).toBe('PRE_ROUND');
    expect(p1.ammoInMag).toBe(35);
    expect(p2.alive).toBe(true);
    expect(p2.hp).toBe(100);
    expect(state.matchTimerSec).toBe(SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC);

    // Round 2 goes to EAO (P2)
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC + 0.05);
    p1.alive = false;
    p1.hp = 0;
    await controller.stepLifecycle(0.1);
    expect(state.eaoScore).toBe(1);
    expect(p2.roundWins).toBe(1);

    // Round 3 goes to TATMADAW (P1 -> 2 wins total)
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_ROUND_END_SEC + 0.05);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC + 0.05);
    expect(state.roundNumber).toBe(3);
    expect(state.sidesSwitched).toBe(false);
    p2.alive = false;
    p2.hp = 0;
    await controller.stepLifecycle(0.1);
    expect(state.tatmadawScore).toBe(2);

    // Round 3 -> Round 4 triggers SIDE SWITCH! P1 moves to EAO with their 2 wins; P2 moves to TATMADAW with 1 win
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_ROUND_END_SEC + 0.05);
    expect(state.roundNumber).toBe(4);
    expect(state.sidesSwitched).toBe(true);
    expect(p1.team).toBe('EAO');
    expect(p2.team).toBe('TATMADAW');
    expect(state.eaoScore).toBe(2);
    expect(state.tatmadawScore).toBe(1);
    expect(p1.x).toBeGreaterThan(200); // EAO East base side after swap!
    expect(p2.x).toBeLessThan(-200); // TATMADAW West base side after swap!

    // Round 4: P1 (now EAO) eliminates P2 -> reaches 3 round wins -> Match ends cleanly
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC + 0.05);
    p2.alive = false;
    p2.hp = 0;
    await controller.stepLifecycle(0.1);

    expect(state.status).toBe('ENDED');
    expect(state.roundPhase).toBe('MATCH_END');
    expect(state.winnerTeam).toBe('EAO');
    expect(state.winnerPlayerId).toBe(p1.playerId);
    expect(state.eaoScore).toBe(3);
    expect(roundEvents.some((e) => e.type === 'round:ended')).toBe(true);
  });

  it('handles simultaneous elimination DRAW and timer-expiry HP / roundDamageDealt tiebreaks deterministically', async () => {
    const { state, controller, p1, p2 } = setupHarness('ELIMINATION_BO5');

    await controller.beginCountdown(p1.playerId);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.COUNTDOWN_DURATION_SEC + 0.05);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC + 0.05);

    // Round 1: Simultaneous KO -> DRAW
    p1.alive = false;
    p1.hp = 0;
    p2.alive = false;
    p2.hp = 0;
    await controller.stepLifecycle(0.1);
    expect(state.roundWinnerTeam).toBe('DRAW');
    expect(state.tatmadawScore).toBe(0);
    expect(state.eaoScore).toBe(0);

    // Round 2: Timer expires with P1 lower HP (45 vs 85) -> EAO wins round
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_ROUND_END_SEC + 0.05);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC + 0.05);
    p1.hp = 45;
    p2.hp = 85;
    state.matchTimerSec = 0.05;
    await controller.stepLifecycle(0.1);
    expect(state.roundWinnerTeam).toBe('EAO');
    expect(state.eaoScore).toBe(1);

    // Round 3: Timer expires with equal HP (70 vs 70) -> higher roundDamageDealt (P1 65 vs P2 30) wins round
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_ROUND_END_SEC + 0.05);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC + 0.05);
    p1.hp = 70;
    p2.hp = 70;
    p1.roundDamageDealt = 65;
    p2.roundDamageDealt = 30;
    state.matchTimerSec = 0.05;
    await controller.stepLifecycle(0.1);
    expect(state.roundWinnerTeam).toBe('TATMADAW');
    expect(state.tatmadawScore).toBe(1);
  });

  it('runs server-authoritative Sector Control capture, contest pause & point victory to 100', async () => {
    const { state, controller, p1, p2 } = setupHarness('SECTOR_CONTROL');

    await controller.beginCountdown(p1.playerId);
    await controller.stepLifecycle(SIMULATION_CONSTANTS.COUNTDOWN_DURATION_SEC + 0.05);

    expect(state.status).toBe('IN_PROGRESS');
    expect(state.ruleset).toBe('SECTOR_CONTROL');
    expect(state.scoreLimit).toBe(100);

    // Place P1 inside center [0, 0] within 18m; P2 stays outside
    p1.x = 5;
    p1.z = -4;
    p2.x = 120;
    p2.z = 80;

    // 2.5s uncontested -> ~50% capture progress
    for (let i = 0; i < 25; i++) {
      await controller.stepLifecycle(0.1);
    }
    expect(state.captureContested).toBe(false);
    expect(state.captureLeadingTeam).toBe('TATMADAW');
    expect(state.captureProgress).toBeGreaterThanOrEqual(49);
    expect(state.captureOwner).toBe('');

    // P2 enters -> Contested! Progress and scoring pause
    p2.x = -6;
    p2.z = 3;
    const progressBeforeContest = state.captureProgress;
    await controller.stepLifecycle(1.0);
    expect(state.captureContested).toBe(true);
    expect(state.captureProgress).toBeCloseTo(progressBeforeContest, 4);

    // P2 leaves -> P1 finishes capture (another 3s) and then accrues points to 100
    p2.x = 120;
    p2.z = 80;
    for (let i = 0; i < 30; i++) {
      await controller.stepLifecycle(0.1);
    }
    expect(state.captureOwner).toBe('TATMADAW');
    expect(state.captureProgress).toBe(100);
    expect(state.tatmadawScore).toBeGreaterThan(0);

    // Step until scoreLimit 100 reached (~40s at 2.5 pts/s)
    for (let i = 0; i < 450 && state.status === 'IN_PROGRESS'; i++) {
      await controller.stepLifecycle(0.1);
    }
    expect(state.status).toBe('ENDED');
    expect(state.winnerTeam).toBe('TATMADAW');
    expect(state.tatmadawScore).toBe(100);
  });

  it('forfeits Bo5 Border Battlefield match cleanly on WebSocket disconnect and persists result to PostgreSQL', async () => {
    const db = await createPgliteDb();
    await runMigrations(db, MIGRATIONS_DIR);

    const logger = createStructuredLogger('silent');
    const cfg = loadServerConfig({
      PORT: '0',
      JWT_SECRET: 'phase5-secret-key',
      DATABASE_URL: 'postgres://pglite-in-memory',
      ALLOWED_ORIGINS: 'http://localhost:5173',
      TICK_RATE_HZ: '30',
      RECONNECT_GRACE_SEC: '0',
    });

    const server = bootstrapGameServer({ config: cfg, db, logger });
    const port = await server.listen();
    activeServers.push(server);
    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}`;

    const id1 = randomUUID();
    const id2 = randomUUID();
    const hostToken = jwt.sign(
      { sub: id1, username: 'viper1', callsign: 'VIPER-1' },
      cfg.jwtSecretKey,
      { expiresIn: '1h' }
    );
    const guestToken = jwt.sign(
      { sub: id2, username: 'cobra2', callsign: 'COBRA-2' },
      cfg.jwtSecretKey,
      { expiresIn: '1h' }
    );

    const createRes = await fetch(`${baseUrl}/api/mp/rooms/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hostToken}`,
      },
      body: JSON.stringify({
        mode: 'DUEL_1V1',
        mapId: 'border_battlefield',
        ruleset: 'ELIMINATION_BO5',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomCode: string;
      config: { ruleset?: string; mapId: string };
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };
    expect(created.config.ruleset).toBe('ELIMINATION_BO5');

    const joinRes = await fetch(`${baseUrl}/api/mp/rooms/join-by-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as {
      reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    };

    const clientA = new ColyseusClient(wsUrl);
    const clientB = new ColyseusClient(wsUrl);
    const roomA = await clientA.consumeSeatReservation(created.reservation, GameState);
    const roomB = await clientB.consumeSeatReservation(joined.reservation, GameState);

    roomA.onMessage('room:welcome', () => undefined);
    roomA.onMessage('match:countdown', () => undefined);
    roomA.onMessage('match:started', () => undefined);
    roomA.onMessage('round:started', () => undefined);
    roomA.onMessage('round:ended', () => undefined);
    roomA.onMessage('match:ended', () => undefined);
    roomB.onMessage('room:welcome', () => undefined);
    roomB.onMessage('match:countdown', () => undefined);
    roomB.onMessage('match:started', () => undefined);
    roomB.onMessage('round:started', () => undefined);
    roomB.onMessage('round:ended', () => undefined);
    roomB.onMessage('match:ended', () => undefined);

    await waitForCondition(() => roomA.state.players.size === 2 && roomB.state.players.size === 2);
    expect(roomA.state.ruleset).toBe('ELIMINATION_BO5');
    expect(roomA.state.mapId).toBe('border_battlefield');

    roomA.send('lobby:ready', { ready: true });
    roomB.send('lobby:ready', { ready: true });
    await waitForCondition(() => {
      let ready = 0;
      roomA.state.players.forEach((p: { ready: boolean }) => {
        if (p.ready) ready++;
      });
      return ready === 2;
    });

    roomA.send('lobby:start_match', {});
    await waitForCondition(() => roomA.state.status === 'IN_PROGRESS', 8000);
    expect(roomA.state.roundNumber).toBe(1);
    expect(roomA.state.roundPhase).toBe('PRE_ROUND');

    // Guest leaves cleanly -> Host wins by forfeit -> persisted to PostgreSQL
    await roomB.leave(true);
    await waitForCondition(() => roomA.state.status === 'ENDED', 5000);
    expect(roomA.state.winnerTeam).toBe('TATMADAW');

    const persisted = await db.query<{ status: string; winner_team: string }>(
      `SELECT m.winner_team, r.status
       FROM mp_matches m
       JOIN game_rooms r ON r.id = m.room_id
       LIMIT 1;`
    );
    expect(persisted.rows.length).toBe(1);
    expect(persisted.rows[0].winner_team).toBe('TATMADAW');

    await roomA.leave(true);
  });
});
