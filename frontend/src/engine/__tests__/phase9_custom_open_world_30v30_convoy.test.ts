import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SpatialAudioEngine } from '../audio/SpatialAudioEngine';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { MissionEventSystem } from '../mission/MissionEventSystem';
import { SquadManager } from '../mission/SquadManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';
import { PassengerSystem } from '../vehicle/PassengerSystem';
import { VehicleManager } from '../vehicle/VehicleManager';
import { MissionLocationManager } from '../world/MissionLocationManager';
import {
  classifyOpenWorldSurface,
  sampleOpenWorldTriangleWalkableHeight,
} from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';
import { WorldUIController } from '../world/WorldUIController';

function makeMockAssets(): AssetRegistry {
  const assets = new AssetRegistry();
  assets.cloneModel = () => new THREE.Group();
  const buildRig = (): THREE.Group => {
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
  };
  assets.cloneSoldierRoleModel = buildRig;
  assets.cloneSoldierModel = buildRig;
  assets.cloneWeaponModel = () => new THREE.Group();
  return assets;
}

describe('Phase 9: Custom Open-World 30v30 Battle Planner & Multi-Vehicle AI Convoy', () => {
  it('configures custom 30v30 battle pins on World Map and computes exact overflow convoy vehicles', () => {
    const ui = new WorldUIController();
    const wm = ui.worldManager;

    ui.setPlannerMode('CUSTOM');
    ui.setCustomStagingRegion('MILITARY_CAMP');
    ui.selectVehicle('military_truck');
    ui.setCustomBattleStyle('AMBUSH');
    ui.setCustomForceCounts({ allyCount: 99, enemyCount: 45, enemyArmorCount: 2 });

    expect(wm.customAllyCount).toBe(30);
    expect(wm.customEnemyCount).toBe(30);
    expect(wm.customEnemyArmorCount).toBe(2);

    // Click map to place Pocket 1 (Highway Corridor), then add Pocket 2 (River Crossing)
    ui.setCustomMapTool('REPLACE_ENEMY');
    ui.handleMapClick(0.63, 0.55); // ~(140, 54)
    ui.setCustomMapTool('ADD_ENEMY_PIN');
    ui.handleMapClick(0.47, 0.54); // ~(-32, 43)

    const snap = ui.getSnapshot();
    expect(snap.map.plannerMode).toBe('CUSTOM');
    expect(snap.map.customScenario.enemyPins.length).toBe(2);
    // 30 Allies in 8-seat 6x6 Military Trucks => Math.ceil(30 / 8) = 4 Trucks (1 Lead + 3 Escort)
    expect(snap.map.customScenario.seatsPerVehicle).toBe(8);
    expect(snap.map.customScenario.convoyVehiclesRequired).toBe(4);

    // Switching to 6-seat Ford Raptor for 30 allies => Math.ceil(30 / 6) = 5 Raptors
    ui.selectVehicle('ford_raptor');
    expect(ui.getSnapshot().map.customScenario.convoyVehiclesRequired).toBe(5);
  });

  it('stages 4-truck convoy for 30 allies vs 30 enemies, follows lead trail in convoy, and disembarks all', async () => {
    const assets = makeMockAssets();
    const scene = new THREE.Group();
    const mapDef = buildOpenWorldMapDefinition();
    await PhysicsWorld.ensureInitialized();
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef);

    const events = new MissionEventSystem();
    const vm = new VehicleManager(assets, scene);
    const ps = new PassengerSystem();
    const squad = new SquadManager(assets, scene, events);
    squad.setPassengerSystem(ps);
    const mloc = new MissionLocationManager(assets, scene, events);

    const ui = new WorldUIController();
    const wm = ui.worldManager;
    ui.setPlannerMode('CUSTOM');
    ui.setCustomStagingRegion('HIGHWAY');
    ui.selectVehicle('military_truck');
    ui.setCustomBattleStyle('ASSAULT');
    ui.setCustomForceCounts({ allyCount: 30, enemyCount: 30, enemyArmorCount: 1 });
    ui.setCustomMapTool('REPLACE_ENEMY');
    ui.handleMapClick(0.32, 0.58); // ~(-194, 86) across valley
    ui.setCustomMapTool('ADD_ENEMY_PIN');
    ui.handleMapClick(0.28, 0.64); // ~(-237, 151)

    const launch = mloc.startMissionJourney(
      'ow_custom_battle',
      'TATMADAW',
      'VETERAN',
      wm,
      vm,
      squad,
      ps
    );

    // Verify 4 x 8-seat 6x6 Military Trucks + 29 AI allies (+ 1 player = 30) + 30 enemies across 2 pockets
    const convoyVehs = vm.getConvoyVehicles();
    expect(convoyVehs.length).toBe(4);
    expect(convoyVehs[0].convoyRole).toBe('PLAYER_LEAD');
    expect(convoyVehs[1].convoyRole).toBe('AI_ESCORT');
    expect(convoyVehs[2].convoyRole).toBe('AI_ESCORT');
    expect(convoyVehs[3].convoyRole).toBe('AI_ESCORT');
    expect(squad.members.length).toBe(29);
    expect(mloc.enemyAI.units.length).toBe(30);

    // Mount Lead Truck & board all 29 AI soldiers across all 4 trucks
    vm.mountPlayer(launch.vehicle.id);
    vm.setConvoyFollowEnabled(true);
    const assigned = ps.orderBoardConvoy(convoyVehs, squad.members);
    expect(assigned).toBe(29);

    for (let i = 0; i < 220; i++) {
      vm.step(
        1 / 60,
        { throttle: 0, steer: 0, handbrake: true },
        sampleOpenWorldTriangleWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      ps.step(1 / 60, squad.members, vm, sampleOpenWorldTriangleWalkableHeight, mapDef, squad.navigation);
    }

    expect(ps.getSeatedCountInConvoy(convoyVehs)).toBe(29);
    const hud = vm.getHudState();
    expect(hud).not.toBeNull();
    expect(hud!.convoyCount).toBe(4);
    expect(hud!.convoySeatedAllies).toBe(30); // Player (1) + 29 AI soldiers across 4 trucks

    // Lead truck drives forward 50+ meters while escort trucks follow along breadcrumb trail
    const escortStartPos = convoyVehs.map((v) => v.physics.pos.clone());
    vm.setConvoyHaltedForBoarding(false);
    for (let i = 0; i < 260; i++) {
      vm.step(
        1 / 60,
        { throttle: 0.72, steer: Math.sin(i * 0.012) * 0.14, handbrake: false },
        sampleOpenWorldTriangleWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      ps.step(1 / 60, squad.members, vm, sampleOpenWorldTriangleWalkableHeight, mapDef, squad.navigation);
    }

    // Verify ALL 3 escort trucks physically drove forward following lead without piling into each other
    expect(launch.vehicle.physics.pos.distanceTo(escortStartPos[0])).toBeGreaterThan(35);
    for (let k = 1; k < convoyVehs.length; k++) {
      expect(convoyVehs[k].physics.pos.distanceTo(escortStartPos[k])).toBeGreaterThan(15);
      const distToAhead = convoyVehs[k].physics.pos.distanceTo(convoyVehs[k - 1].physics.pos);
      expect(distToAhead).toBeGreaterThan(8.5);
      expect(distToAhead).toBeLessThan(65.0);
    }
    expect(ps.getSeatedCountInConvoy(convoyVehs)).toBe(29);

    // Halt convoy & disembark all 29 soldiers safely onto terrain
    vm.setConvoyFollowEnabled(false);
    const dis = ps.orderDisembarkConvoy(convoyVehs, squad.members, sampleOpenWorldTriangleWalkableHeight);
    expect(dis).toBe(29);
    for (let i = 0; i < 50; i++) {
      vm.step(
        1 / 60,
        { throttle: 0, steer: 0, handbrake: true },
        sampleOpenWorldTriangleWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      ps.step(1 / 60, squad.members, vm, sampleOpenWorldTriangleWalkableHeight, mapDef, squad.navigation);
    }
    expect(ps.hasAnyConvoyPassengers(convoyVehs)).toBe(false);

    // Step 30v30 combat simulation smoothly without errors
    const mapRenderer = new MapRenderer(assets, QUALITY_PROFILES.LOW);
    const audio = new SpatialAudioEngine({
      language: 'EN',
      touchControls: 'OFF',
      graphicsPreset: 'LOW',
      fov: 82,
      mouseSensitivity: 1,
      adsSensitivityMultiplier: 0.6,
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
    const playerPos = launch.vehicle.physics.pos.clone();
    for (let i = 0; i < 16; i++) {
      const res = mloc.step(
        1 / 60,
        playerPos,
        0,
        false,
        true,
        false,
        'TATMADAW',
        vm,
        squad,
        ps,
        wm,
        mapDef,
        physics,
        audio,
        mapRenderer,
        () => {},
        () => {},
        () => {}
      );
      expect(res.missionCompletedNow).toBe(false);
    }
  });
});
