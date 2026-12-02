import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { MULTIPLAYER_MAP_SPECS } from '../../../shared/multiplayerTypes.js';
import { getMapVersionForId, isGisCityMap } from '../../../shared/gisMapRegistry.js';
import {
  buildDuelSpawns,
  buildMapServerColliders,
  buildMultiplayerVehicleSpawns,
  buildTeamBattleSpawns,
} from '../../../shared/mapLayout.js';
import { sampleMapTerrainHeight, sampleMapWalkableHeight } from '../../../shared/terrainMath.js';
import { GameState } from '../state/GameState.js';
import { PlayerState } from '../state/PlayerState.js';
import { CombatSimulationCoordinator } from '../simulation/CombatSimulationCoordinator.js';
import { MatchController } from '../rooms/MatchController.js';

describe('Phase 7: Eastern Bago (bago_east) Authoritative Colyseus Multiplayer & Map Version Sync', () => {
  it('registers bago_east with deterministic mapVersion and authoritative server colliders', () => {
    expect(isGisCityMap('bago_east')).toBe(true);
    expect(getMapVersionForId('bago_east')).toBe('1.0.0');
    expect(MULTIPLAYER_MAP_SPECS.bago_east.boundsHalfX).toBe(1080);
    expect(MULTIPLAYER_MAP_SPECS.bago_east.boundsHalfZ).toBe(820);

    const colliders = buildMapServerColliders('bago_east');
    expect(colliders.length).toBeGreaterThan(500);
    expect(colliders.some((c) => c.id === 'lm_shwemawdaw_pagoda')).toBe(true);
    expect(colliders.some((c) => c.id === 'lm_kanbawzathadi_palace')).toBe(true);

    const duelSpawns = buildDuelSpawns('bago_east');
    const teamSpawns = buildTeamBattleSpawns('bago_east');
    const vehicles = buildMultiplayerVehicleSpawns('bago_east');
    expect(duelSpawns.length).toBe(4);
    expect(teamSpawns.length).toBe(12);
    expect(vehicles.length).toBeGreaterThanOrEqual(4);
  });

  it('synchronizes identical mapId and mapVersion across two clients on bago_east and steps authoritative simulation', () => {
    const logger = pino({ level: 'silent' });
    const state = new GameState();
    state.roomId = 'room_bago_east_test';
    state.mode = 'DUEL_1V1';
    state.ruleset = 'DEATHMATCH';
    state.mapId = 'bago_east';
    state.mapVersion = getMapVersionForId('bago_east');
    state.status = 'IN_PROGRESS';
    state.scoreLimit = 10;
    state.matchDurationSec = 480;
    state.matchTimerSec = 480;

    const clientA = new PlayerState();
    clientA.playerId = 'p_alpha';
    clientA.sessionId = 'sess_alpha';
    clientA.callsign = 'BAGO-ALPHA';
    clientA.team = 'TATMADAW';
    clientA.alive = true;
    clientA.connected = true;
    clientA.ready = true;

    const clientB = new PlayerState();
    clientB.playerId = 'p_bravo';
    clientB.sessionId = 'sess_bravo';
    clientB.callsign = 'BAGO-BRAVO';
    clientB.team = 'EAO';
    clientB.alive = true;
    clientB.connected = true;
    clientB.ready = true;

    state.players.set(clientA.playerId, clientA);
    state.players.set(clientB.playerId, clientB);

    const broadcasts: Array<{ type: string; msg: unknown }> = [];
    const sim = new CombatSimulationCoordinator(logger, {
      broadcast: (type, msg) => broadcasts.push({ type, msg }),
      sendToPlayer: () => {},
    });
    sim.setMapId('bago_east');
    sim.onPlayerJoined(clientA);
    sim.onPlayerJoined(clientB);

    // Spawn both clients using MatchController spawns on bago_east
    const spawns = buildDuelSpawns('bago_east');
    const spA = spawns.find((s) => s.team === 'TATMADAW')!;
    const spB = spawns.find((s) => s.team === 'EAO')!;
    clientA.x = spA.pos[0];
    clientA.y = spA.pos[1];
    clientA.z = spA.pos[2];
    clientB.x = spB.pos[0];
    clientB.y = spB.pos[1];
    clientB.z = spB.pos[2];

    sim.onMatchStarted(state);

    // Both clients observe identical mapId and mapVersion from authoritative state
    expect(state.mapId).toBe('bago_east');
    expect(state.mapVersion).toBe('1.0.0');
    expect(state.vehicles.size).toBeGreaterThanOrEqual(4);

    // Step 15 authoritative ticks at 30 Hz and verify players stay grounded on real Eastern Bago DEM
    const mockController = {
      recordKillAndCheckScore: () => {},
      completeMatch: async () => {},
    } as unknown as MatchController;

    for (let i = 0; i < 15; i++) {
      sim.handleMoveInput(
        clientA,
        {
          seq: i + 1,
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
          ads: false,
          yaw: spA.yaw,
          pitch: 0,
          weaponSlot: 0,
        },
        Date.now(),
        true
      );
      sim.stepSimulation(state, 1 / 30, mockController);
    }

    const groundY = sampleMapWalkableHeight('bago_east', clientA.x, clientA.z);
    expect(Number.isFinite(clientA.x)).toBe(true);
    expect(Math.abs(clientA.y - groundY)).toBeLessThan(1.5);
    expect(Number.isFinite(sampleMapTerrainHeight('border_battlefield', 0, 0))).toBe(true);
  });
});
