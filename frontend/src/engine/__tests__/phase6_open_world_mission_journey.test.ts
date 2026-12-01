import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '../audio/AudioManager';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { MissionEventSystem } from '../mission/MissionEventSystem';
import { SquadManager } from '../mission/SquadManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';
import { PassengerSystem } from '../vehicle/PassengerSystem';
import { VehicleManager } from '../vehicle/VehicleManager';
import { computeYawFromDirection } from '../vehicle/VehiclePhysics';
import { MissionLocationManager } from '../world/MissionLocationManager';
import {
  buildOpenWorldCompiledTerrain,
  classifyOpenWorldSurface,
  sampleOpenWorldWalkableHeight,
} from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';
import { OPEN_WORLD_MISSIONS, WorldManager } from '../world/WorldManager';

function createMockSoldierGroup(): THREE.Group {
  const root = new THREE.Group();
  for (const n of [
    'Pelvis',
    'Torso',
    'Head',
    'LeftArm',
    'LeftForeArm',
    'RightArm',
    'RightForeArm',
    'LeftLeg',
    'LeftShin',
    'RightLeg',
    'RightShin',
  ]) {
    const g = new THREE.Group();
    g.name = n;
    root.add(g);
  }
  return root;
}

describe('Phase 6: Open-World MissionLocationManager & End-to-End Playable Journey', () => {
  it('stages every mission across all 8 categories cleanly at its staging region without teleportation', () => {
    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    assets.cloneSoldierRoleModel = () => createMockSoldierGroup();

    const sceneRoot = new THREE.Group();
    const events = new MissionEventSystem();
    const worldMgr = new WorldManager();
    const vehMgr = new VehicleManager(assets, sceneRoot);
    const squadMgr = new SquadManager(assets, sceneRoot, events);
    const pax = new PassengerSystem();
    squadMgr.setPassengerSystem(pax);
    const locMgr = new MissionLocationManager(assets, sceneRoot, events);

    for (const m of OPEN_WORLD_MISSIONS) {
      const staged = locMgr.startMissionJourney(
        m.id,
        'TATMADAW',
        'VETERAN',
        worldMgr,
        vehMgr,
        squadMgr,
        pax
      );
      expect(worldMgr.journeyStage).toBe('BOARDING_SQUAD');
      expect(locMgr.enemyAI.units.length).toBe(m.enemyCount);
      expect(locMgr.convoy.vehicles.length).toBe(m.convoyVehicleCount);
      expect(squadMgr.members.length).toBe(3);

      // Verify staged vehicle is at staging base (distinct distance away from missionLocation)
      const distStartToTarget = Math.hypot(
        staged.vehicle.physics.pos.x - m.missionLocation[0],
        staged.vehicle.physics.pos.z - m.missionLocation[1]
      );
      expect(distStartToTarget).toBeGreaterThan(40);
    }
  });

  it('completes playable OW-01 journey: Stage -> Mount/Board -> Drive along GPS route -> Arrive/Disembark -> Capture -> Unlock HIGHWAYS/FOREST', async () => {
    await PhysicsWorld.ensureInitialized();
    const mapDef = buildOpenWorldMapDefinition();
    const compiledTerrain = buildOpenWorldCompiledTerrain();
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef, compiledTerrain);

    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    assets.cloneSoldierRoleModel = () => createMockSoldierGroup();

    const sceneRoot = new THREE.Group();
    const scene = new THREE.Scene();
    scene.add(sceneRoot);
    const mapRenderer = new MapRenderer(assets, QUALITY_PROFILES.LOW);
    mapRenderer.buildMap(scene, mapDef, compiledTerrain);

    const audio = new AudioManager({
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
    });

    const events = new MissionEventSystem();
    const worldMgr = new WorldManager();
    const vehMgr = new VehicleManager(assets, sceneRoot);
    const squadMgr = new SquadManager(assets, sceneRoot, events);
    const pax = new PassengerSystem();
    squadMgr.setPassengerSystem(pax);
    const locMgr = new MissionLocationManager(assets, sceneRoot, events);

    const staged = locMgr.startMissionJourney(
      'ow_camp_capture',
      'EAO',
      'VETERAN',
      worldMgr,
      vehMgr,
      squadMgr,
      pax
    );

    const playerPos = new THREE.Vector3(...staged.playerPos);
    const navPre = locMgr.getNavigationState(
      playerPos.x,
      playerPos.z,
      false,
      worldMgr.journeyStage
    );
    expect(navPre?.headlineEn).toContain('[E]');

    // Mount vehicle & board squad
    vehMgr.mountPlayer(staged.vehicle.id);
    pax.orderBoardVehicle(staged.vehicle, squadMgr.members);

    // Let squad settle into SEATED, then drive cleanly toward OW-01 target ([310, -180])
    for (let i = 0; i < 120; i++) {
      vehMgr.step(
        1 / 60,
        { throttle: 0, steer: 0, handbrake: true },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      pax.step(
        1 / 60,
        squadMgr.members,
        vehMgr,
        sampleOpenWorldWalkableHeight,
        mapDef,
        squadMgr.navigation
      );
      locMgr.step(
        1 / 60,
        playerPos,
        staged.vehicle.physics.yaw,
        false,
        true,
        false,
        'EAO',
        vehMgr,
        squadMgr,
        pax,
        worldMgr,
        mapDef,
        physics,
        audio as never,
        mapRenderer,
        () => {},
        () => {},
        () => {}
      );
    }
    expect(worldMgr.journeyStage).toBe('DRIVING_TO_MISSION');
    expect(squadMgr.getSquadStatuses().every((s) => s.passengerState === 'SEATED')).toBe(true);

    // Steer vehicle along Highway 8 route waypoints toward OW-01 Camp Perimeter ([340, -210])
    const route = [...staged.spec.routeWaypoints, staged.spec.missionLocation];
    const [goalX, goalZ] = staged.spec.missionLocation;
    let wpCursor = 0;
    for (let i = 0; i < 1200; i++) {
      const activePt = route[Math.min(wpCursor, route.length - 1)];
      const wpDist = Math.hypot(
        activePt[0] - staged.vehicle.physics.pos.x,
        activePt[1] - staged.vehicle.physics.pos.z
      );
      if (wpDist < 22 && wpCursor < route.length - 1) {
        wpCursor++;
      }
      const steerPt = route[Math.min(wpCursor, route.length - 1)];
      const dx = steerPt[0] - staged.vehicle.physics.pos.x;
      const dz = steerPt[1] - staged.vehicle.physics.pos.z;
      const goalDist = Math.hypot(
        goalX - staged.vehicle.physics.pos.x,
        goalZ - staged.vehicle.physics.pos.z
      );
      const desiredYaw = computeYawFromDirection(dx, dz);
      const yawErr = Math.atan2(
        Math.sin(desiredYaw - staged.vehicle.physics.yaw),
        Math.cos(desiredYaw - staged.vehicle.physics.yaw)
      );
      const steer = Math.max(-1, Math.min(1, yawErr * 2.4));
      const arrivedClose = goalDist < staged.spec.arrivalRadiusMeters * 0.65;

      vehMgr.step(
        1 / 60,
        { throttle: arrivedClose ? 0 : 1, steer, handbrake: arrivedClose },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      playerPos.copy(staged.vehicle.physics.pos);
      pax.step(
        1 / 60,
        squadMgr.members,
        vehMgr,
        sampleOpenWorldWalkableHeight,
        mapDef,
        squadMgr.navigation
      );
      locMgr.step(
        1 / 60,
        playerPos,
        staged.vehicle.physics.yaw,
        false,
        true,
        false,
        'EAO',
        vehMgr,
        squadMgr,
        pax,
        worldMgr,
        mapDef,
        physics,
        audio as never,
        mapRenderer,
        () => {},
        () => {},
        () => {}
      );
      if (locMgr.arrivedAtTarget && Math.abs(staged.vehicle.physics.forwardSpeedMps) < 1.0) {
        break;
      }
    }

    expect(staged.vehicle.destroyed).toBe(false);
    const finalDist = Math.hypot(
      goalX - staged.vehicle.physics.pos.x,
      goalZ - staged.vehicle.physics.pos.z
    );
    expect(
      finalDist,
      `pos=(${staged.vehicle.physics.pos.x.toFixed(1)}, ${staged.vehicle.physics.pos.z.toFixed(1)}), wpCursor=${wpCursor}, yaw=${staged.vehicle.physics.yaw.toFixed(2)}`
    ).toBeLessThanOrEqual(staged.spec.arrivalRadiusMeters);
    expect(locMgr.arrivedAtTarget).toBe(true);
    expect(worldMgr.journeyStage).toBe('MISSION_COMBAT');

    // Dismount & finish disembarkation animation
    vehMgr.dismountPlayer(sampleOpenWorldWalkableHeight);
    for (let i = 0; i < 40; i++) {
      pax.step(
        1 / 60,
        squadMgr.members,
        vehMgr,
        sampleOpenWorldWalkableHeight,
        mapDef,
        squadMgr.navigation
      );
    }
    expect(squadMgr.getSquadStatuses().every((s) => s.passengerState === 'ON_FOOT')).toBe(true);

    // Eliminate garrison & destroy enemy convoy vehicles, then capture Camp HQ zone cleanly
    for (const u of locMgr.enemyAI.units) {
      locMgr.enemyAI.applyDamage(u, 500, 'HEAD', playerPos, mapDef, physics);
      locMgr.killsCount += 1;
    }
    for (const cv of locMgr.convoy.vehicles) {
      locMgr.convoy.applyDamage(cv, 600);
      locMgr.vehiclesDestroyedCount += 1;
    }

    playerPos.set(goalX, sampleOpenWorldWalkableHeight(goalX, goalZ), goalZ);
    let completed = false;
    for (let i = 0; i < 420; i++) {
      const res = locMgr.step(
        1 / 60,
        playerPos,
        0,
        false,
        true,
        false,
        'EAO',
        vehMgr,
        squadMgr,
        pax,
        worldMgr,
        mapDef,
        physics,
        audio as never,
        mapRenderer,
        () => {},
        () => {},
        () => {}
      );
      if (res.missionCompletedNow) {
        completed = true;
        break;
      }
    }

    expect(completed).toBe(true);
    expect(worldMgr.journeyStage).toBe('COMPLETED');
    expect(worldMgr.isMissionCompleted('ow_camp_capture')).toBe(true);
    expect(locMgr.completedOutcome?.xpAwarded).toBeGreaterThan(0);
    expect(locMgr.completedOutcome?.creditsAwarded).toBeGreaterThan(0);
  });
});
