import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '../audio/AudioManager';
import { EnemyAISystem } from '../ai/EnemyAISystem';
import { buildBagoEastMapDefinition } from '../map/BagoEastMap';
import { MissionEventSystem } from '../mission/MissionEventSystem';
import { SquadManager } from '../mission/SquadManager';
import { SquadNavigation } from '../mission/SquadNavigation';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { PassengerSystem } from '../vehicle/PassengerSystem';
import { VehicleManager } from '../vehicle/VehicleManager';
import {
  BagoOperationsManager,
  getBagoEastLandmarkQuickPins,
} from '../world/BagoOperationsManager';
import { sampleMapWalkableHeight } from '../../../../shared/terrainMath';

function createMockSoldierGroup(): THREE.Group {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.name = 'Pelvis';
  const torso = new THREE.Group();
  torso.name = 'Torso';
  const head = new THREE.Group();
  head.name = 'Head';
  const leftArm = new THREE.Group();
  leftArm.name = 'LeftArm';
  const leftForeArm = new THREE.Group();
  leftForeArm.name = 'LeftForeArm';
  const rightArm = new THREE.Group();
  rightArm.name = 'RightArm';
  const rightForeArm = new THREE.Group();
  rightForeArm.name = 'RightForeArm';
  const leftLeg = new THREE.Group();
  leftLeg.name = 'LeftLeg';
  const leftShin = new THREE.Group();
  leftShin.name = 'LeftShin';
  const rightLeg = new THREE.Group();
  rightLeg.name = 'RightLeg';
  const rightShin = new THREE.Group();
  rightShin.name = 'RightShin';

  leftArm.add(leftForeArm);
  rightArm.add(rightForeArm);
  torso.add(head, leftArm, rightArm);
  leftLeg.add(leftShin);
  rightLeg.add(rightShin);
  pelvis.add(torso, leftLeg, rightLeg);
  root.add(pelvis);
  return root;
}

function createSilentAudio(): AudioManager {
  return new AudioManager({
    language: 'EN_MM',
    touchControls: 'AUTO',
    graphicsPreset: 'LOW',
    fov: 86,
    mouseSensitivity: 1,
    adsSensitivityMultiplier: 0.58,
    masterVolume: 0,
    musicVolume: 0,
    voiceVolume: 0,
    radioVolume: 0,
    weaponVolume: 0,
    environmentVolume: 0,
    subtitlesEnabled: false,
    sfxVolume: 0,
    ambienceVolume: 0,
    invertY: false,
    showFps: false,
    ambientOcclusion: false,
    weatherEffects: false,
  });
}

describe('Phase 15: Eastern Bago Open-World (Free Roam / မြို့ပတ် / ကင်းထောက်) & Truck/Car Squad Transport', () => {
  it('supports Free Roam custom GPS waypoint pinning with bounds clamping and landmark discovery', () => {
    const ops = new BagoOperationsManager();
    ops.start('FREE_ROAM', 'TATMADAW', -250, -246);

    const quickPins = getBagoEastLandmarkQuickPins();
    expect(quickPins.length).toBeGreaterThanOrEqual(7);
    expect(quickPins.some((p) => p.id === 'shwemawdaw_pagoda')).toBe(true);
    expect(quickPins.some((p) => p.id === 'kanbawzathadi_palace')).toBe(true);

    // Out-of-bounds waypoint gets safely clamped inside Eastern Bago playable bounds
    const clamped = ops.setCustomWaypoint(9999, -9999, 'Shwemawdaw Edge', 'ရွှေမော်ဓော');
    expect(clamped).not.toBeNull();
    expect(clamped!.x).toBe(1060);
    expect(clamped!.z).toBe(-800);

    // Pin Shwemawdaw Pagoda and verify navigation guides there
    const shwemawdaw = quickPins.find((p) => p.id === 'shwemawdaw_pagoda')!;
    ops.setCustomWaypoint(shwemawdaw.x, shwemawdaw.z, shwemawdaw.labelEn, shwemawdaw.labelMm);
    const nav = ops.buildNavigationState(-250, -246);
    expect(nav).not.toBeNull();
    expect(nav!.targetX).toBe(shwemawdaw.x);
    expect(nav!.targetZ).toBe(shwemawdaw.z);
    expect(nav!.distanceMeters).toBeGreaterThan(500);

    // Arriving at Shwemawdaw discovers the landmark and auto-clears the custom GPS pin
    ops.update({
      dt: 0.1,
      playerX: shwemawdaw.x,
      playerZ: shwemawdaw.z,
      observerX: shwemawdaw.x,
      observerZ: shwemawdaw.z,
      isAdsOrOptic: false,
      isDroneActive: false,
      hostilesAlerted: false,
      squadCommand: 'FOLLOW',
      squadSeatedCount: 0,
      squadTotalCount: 11,
      nowMs: 1000,
    });
    const hud = ops.getHudState()!;
    expect(hud.customWaypoint).toBeNull();
    expect(hud.visitedLandmarksCount).toBeGreaterThanOrEqual(1);
  });

  it('completes 7-checkpoint Eastern Bago City Patrol (မြို့ပတ်) and 5-sector Tactical Recon (ကင်းထောက်)', () => {
    const ops = new BagoOperationsManager();
    ops.start('CITY_PATROL', 'TATMADAW', -250, -246);

    const patrolHud = ops.getHudState()!;
    expect(patrolHud.activityMode).toBe('CITY_PATROL');
    expect(patrolHud.totalCount).toBe(7);

    // Drive through all 7 patrol checkpoints sequentially
    let allDone = false;
    for (const cp of patrolHud.checkpoints) {
      const res = ops.update({
        dt: 0.1,
        playerX: cp.x,
        playerZ: cp.z,
        observerX: cp.x,
        observerZ: cp.z,
        isAdsOrOptic: false,
        isDroneActive: false,
        hostilesAlerted: false,
        squadCommand: 'FOLLOW',
        squadSeatedCount: 7,
        squadTotalCount: 11,
        nowMs: 2000,
      });
      expect(res.newlyCompletedLabel).not.toBeNull();
      allDone = res.allCompletedNow;
    }
    expect(allDone).toBe(true);
    expect(ops.getHudState()!.completedCount).toBe(7);

    // Switch live to RECON (ကင်းထောက်) without restarting
    ops.setActivityMode('RECON', 3000);
    const reconHud = ops.getHudState()!;
    expect(reconHud.activityMode).toBe('RECON');
    expect(reconHud.totalCount).toBe(5);

    // Observe the 3rd recon site out-of-order using UAV/ADS speed boost until 100% scanned
    const targetRecon = reconHud.checkpoints[2];
    ops.update({
      dt: 1.0,
      playerX: targetRecon.x,
      playerZ: targetRecon.z,
      observerX: targetRecon.x,
      observerZ: targetRecon.z,
      isAdsOrOptic: true,
      isDroneActive: false,
      hostilesAlerted: false,
      squadCommand: 'HOLD',
      squadSeatedCount: 0,
      squadTotalCount: 11,
      nowMs: 4000,
    });
    expect(ops.getHudState()!.activeScanPct).toBeGreaterThan(20);

    // Complete scan
    const doneRes = ops.update({
      dt: 4.0,
      playerX: targetRecon.x,
      playerZ: targetRecon.z,
      observerX: targetRecon.x,
      observerZ: targetRecon.z,
      isAdsOrOptic: true,
      isDroneActive: false,
      hostilesAlerted: false,
      squadCommand: 'HOLD',
      squadSeatedCount: 0,
      squadTotalCount: 11,
      nowMs: 8000,
    });
    expect(doneRes.newlyCompletedLabel).not.toBeNull();
    expect(ops.getHudState()!.completedCount).toBe(1);
  });

  it('loads 7 teammates into a 6x6 Truck and 5 teammates into a Ford Raptor Car, moves them while driving, and safely disembarks', () => {
    const mapDef = buildBagoEastMapDefinition(false);
    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    assets.cloneSoldierRoleModel = () => createMockSoldierGroup();

    const sceneRoot = new THREE.Group();
    const audio = createSilentAudio();
    const vehicleManager = new VehicleManager(assets, sceneRoot, audio);
    const passengerSystem = new PassengerSystem();
    const events = new MissionEventSystem();
    const squad = new SquadManager(assets, sceneRoot, events);
    squad.setPassengerSystem(passengerSystem);

    const sampleY = (x: number, z: number): number => sampleMapWalkableHeight('bago_east', x, z);

    // Spawn 11 allied teammates around Tatmadaw Compound motor pool
    squad.spawnSquad(11, 'TATMADAW', { x: -232, z: -252, yaw: Math.PI }, sampleY);

    // 1. Test 6x6 Military Truck (8 total seats: Driver + 7 teammates)
    const truck = vehicleManager.spawnVehicle({
      id: 'bago_test_truck',
      typeId: 'military_truck',
      faction: 'TATMADAW',
      hasCanopy: true,
      convoyRole: 'PLAYER_LEAD',
      pos: [-232, sampleY(-232, -256) + 0.15, -256],
      yaw: Math.PI,
    });
    vehicleManager.mountPlayer(truck.id);
    const truckLoaded = passengerSystem.orderBoardVehicle(truck, squad.members, false);
    expect(truckLoaded).toBe(7);

    // Step boarding until all 7 teammates are seated inside the truck
    for (let i = 0; i < 160; i++) {
      vehicleManager.step(1 / 20, { throttle: 0, steer: 0, handbrake: true }, sampleY, () => 'ROAD', mapDef, 1060);
      passengerSystem.step(1 / 20, squad.members, vehicleManager, sampleY, mapDef, squad.navigation);
    }
    expect(passengerSystem.getSeatedCountInVehicle(truck.id)).toBe(7);
    expect(truck.seats.filter((s) => s.occupantId !== null).length).toBe(8);

    // Drive forward — verify seated teammates travel with the truck
    const startZ = truck.physics.pos.z;
    for (let i = 0; i < 40; i++) {
      vehicleManager.step(1 / 20, { throttle: 1, steer: 0, handbrake: false }, sampleY, () => 'ROAD', mapDef, 1060);
      passengerSystem.step(1 / 20, squad.members, vehicleManager, sampleY, mapDef, squad.navigation);
    }
    expect(Math.abs(truck.physics.pos.z - startZ)).toBeGreaterThan(4);
    const seatedM = squad.members.find((m) => passengerSystem.getStatus(m.id).state === 'SEATED')!;
    expect(Math.hypot(seatedM.pos.x - truck.physics.pos.x, seatedM.pos.z - truck.physics.pos.z)).toBeLessThan(4.5);

    // Disembark all 7 teammates cleanly
    const disembarked = passengerSystem.orderDisembarkVehicle(truck, squad.members, sampleY);
    expect(disembarked).toBe(7);
    for (let i = 0; i < 20; i++) {
      passengerSystem.step(1 / 20, squad.members, vehicleManager, sampleY, mapDef, squad.navigation);
    }
    expect(passengerSystem.getSeatedCountInVehicle(truck.id)).toBe(0);
    vehicleManager.dismountPlayer(sampleY);

    // 2. Test Ford F-150 Raptor Car (6 total seats: Driver + 5 teammates)
    const car = vehicleManager.spawnVehicle({
      id: 'bago_test_raptor',
      typeId: 'ford_raptor',
      faction: 'EAO',
      convoyRole: 'PLAYER_LEAD',
      pos: [-238, sampleY(-238, -236) + 0.15, -236],
      yaw: Math.PI,
    });
    vehicleManager.mountPlayer(car.id);
    const carLoaded = passengerSystem.orderBoardVehicle(car, squad.members, false);
    expect(carLoaded).toBe(5);
    for (let i = 0; i < 160; i++) {
      vehicleManager.step(1 / 20, { throttle: 0, steer: 0, handbrake: true }, sampleY, () => 'ROAD', mapDef, 1060);
      passengerSystem.step(1 / 20, squad.members, vehicleManager, sampleY, mapDef, squad.navigation);
    }
    expect(passengerSystem.getSeatedCountInVehicle(car.id)).toBe(5);
    expect(car.seats.filter((s) => s.occupantId !== null).length).toBe(6);
  });

  it('bridges EnemyAISystem allied bots into PassengerSystem so War-mode teammates also ride Trucks & Cars', () => {
    const mapDef = buildBagoEastMapDefinition(false);
    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    assets.cloneSoldierRoleModel = () => createMockSoldierGroup();

    const sceneRoot = new THREE.Group();
    const audio = createSilentAudio();
    const vehicleManager = new VehicleManager(assets, sceneRoot, audio);
    const passengerSystem = new PassengerSystem();
    const aiSystem = new EnemyAISystem(assets, sceneRoot);
    aiSystem.setPassengerSystem(passengerSystem);
    aiSystem.spawnTeamSquads('TATMADAW', 8, 2, mapDef);

    const sampleY = (x: number, z: number): number => sampleMapWalkableHeight('bago_east', x, z);
    const truck = vehicleManager.spawnVehicle({
      id: 'bago_war_truck',
      typeId: 'military_truck',
      faction: 'TATMADAW',
      pos: [-250, sampleY(-250, -246) + 0.15, -246],
      yaw: Math.PI,
    });
    vehicleManager.mountPlayer(truck.id);

    const agents = aiSystem.getAlliedPassengerAgents();
    expect(agents.length).toBe(8);
    const assigned = passengerSystem.orderBoardVehicle(truck, agents, false);
    expect(assigned).toBe(7);

    const nav = new SquadNavigation();
    for (let i = 0; i < 160; i++) {
      vehicleManager.step(1 / 20, { throttle: 0, steer: 0, handbrake: true }, sampleY, () => 'ROAD', mapDef, 1060);
      passengerSystem.step(1 / 20, agents, vehicleManager, sampleY, mapDef, nav);
    }

    expect(passengerSystem.getSeatedCountInVehicle(truck.id)).toBe(7);
    const roles = aiSystem.getFriendlySquadRoles();
    expect(roles.filter((r) => r.passengerState === 'SEATED').length).toBe(7);
  });

  it('keeps BAGO_OPEN_WORLD in IN_GAME without triggering timer/score GAME_OVER', async () => {
    const g = globalThis as unknown as {
      localStorage?: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
      window?: { innerWidth: number; innerHeight: number; addEventListener: () => void };
    };
    if (!g.localStorage) {
      g.localStorage = { getItem: () => null, setItem: () => undefined };
    }
    if (!g.window) {
      g.window = { innerWidth: 1280, innerHeight: 720, addEventListener: () => undefined };
    }
    const { GameEngine } = await import('../GameEngine');
    const engine = new GameEngine();
    const internal = engine as unknown as {
      activeMode: string;
      screenState: string;
      matchTimerSec: number;
      scoreLimit: number;
      tatmadawScore: number;
      eaoScore: number;
      aiSystem: EnemyAISystem;
      updateSoloMatchLogic: (dt: number) => void;
    };
    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    assets.cloneSoldierRoleModel = () => createMockSoldierGroup();
    internal.aiSystem = new EnemyAISystem(assets, new THREE.Group());
    internal.activeMode = 'BAGO_OPEN_WORLD';
    internal.screenState = 'IN_GAME';
    internal.matchTimerSec = 0;
    internal.scoreLimit = 10;
    internal.tatmadawScore = 25;
    engine.bagoOps.start('CITY_PATROL', 'EAO', -80, 16);

    internal.updateSoloMatchLogic(1 / 60);

    expect(internal.screenState).toBe('IN_GAME');
    expect(engine.getSnapshot().winnerText).toBeNull();
  });
});
