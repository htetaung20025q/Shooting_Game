import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MissionEventSystem } from '../mission/MissionEventSystem';
import { MissionManager } from '../mission/MissionManager';
import { MissionProgressTracker } from '../mission/MissionProgressTracker';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { buildSectorZeroMapDefinition } from '../map/SectorZeroMap';
import { VehicleManager } from '../vehicle/VehicleManager';
import { PassengerSystem } from '../vehicle/PassengerSystem';
import { SquadManager } from '../mission/SquadManager';
import { MissionLocationManager } from '../world/MissionLocationManager';
import { WorldManager } from '../world/WorldManager';

function createMockAssets(): AssetRegistry {
  const assets = new AssetRegistry();
  assets.cloneModel = () => new THREE.Group();
  assets.cloneSoldierRoleModel = () => new THREE.Group();
  assets.cloneWeaponModel = () => new THREE.Group();
  return assets;
}

describe('Phase 11: VIP Motorcade Ambush & Long-Range Sniper Missions', () => {
  it('stages Open-World VIP highway motorcade (OW-09) with COMMAND_SUV & HVT commander', () => {
    const assets = createMockAssets();
    const root = new THREE.Group();
    const events = new MissionEventSystem();
    const wm = new WorldManager();
    const vm = new VehicleManager(assets, root);
    const ps = new PassengerSystem();
    const squad = new SquadManager(assets, root, events);
    const locMgr = new MissionLocationManager(assets, root, events);

    const journey = locMgr.startMissionJourney(
      'ow_highway_vip_ambush',
      'EAO',
      'VETERAN',
      wm,
      vm,
      squad,
      ps
    );

    expect(journey.spec.category).toBe('VIP_ASSASSINATION');
    expect(journey.spec.recommendedWeapon).toBe('svd_marksman');
    expect(locMgr.convoy.vehicles.length).toBe(3);
    expect(locMgr.convoy.vehicles.some((v) => v.spec.kind === 'COMMAND_SUV')).toBe(true);
    expect(locMgr.enemyAI.getHvtCounts().total).toBe(1);

    const suv = locMgr.convoy.vehicles.find((v) => v.spec.kind === 'COMMAND_SUV')!;
    const hit = locMgr.convoy.applyDamage(suv, 999);
    expect(hit.justDestroyed).toBe(true);

    // Confirm Sniper Overwatch OW-11 & OW-12 configure precision rifles & spotters
    const sniperJourney = locMgr.startMissionJourney(
      'ow_mountain_sniper_overwatch',
      'EAO',
      'ELITE',
      wm,
      vm,
      squad,
      ps
    );
    expect(sniperJourney.spec.category).toBe('SNIPER_OVERWATCH');
    expect(sniperJourney.spec.recommendedWeapon).toBe('awm_sniper');
    expect(locMgr.enemyAI.units.some((u) => u.isSniper)).toBe(true);
  });

  it('completes Campaign OP-12 roadside motorcade ambush when SUV convoy, HVT & bodyguards fall', async () => {
    await PhysicsWorld.ensureInitialized();
    const mapDef = buildSectorZeroMapDefinition();
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef);
    const assets = createMockAssets();
    const root = new THREE.Group();
    const tracker = new MissionProgressTracker();
    await tracker.recordMissionVictory({
      missionId: 'op_09_hilltop_assault',
      difficulty: 'VETERAN',
      durationSec: 120,
      kills: 10,
      headshots: 3,
      optionalCompleted: true,
      squadSurvivedRatio: 1.0,
    });

    const mgr = new MissionManager(assets, root, tracker);
    const def = mgr.startMission('op_12_motorcade_assassination', 'ELITE', 'EAO');
    expect(def.type).toBe('VIP_ASSASSINATION');
    expect(def.recommendedWeapon).toBe('svd_marksman');
    expect(mgr.convoy.vehicles.some((v) => v.spec.kind === 'COMMAND_SUV')).toBe(true);
    expect(mgr.enemyAI.getHvtCounts().total).toBe(1);

    const mapRenderer = new MapRenderer(assets, QUALITY_PROFILES.LOW);
    const audio = {
      playGunshot: () => {},
      playImpact: () => {},
      missionAudio: { triggerMissionVictorySequence: () => {} },
    } as never;

    // Move to ambush overlook [-12, 4]
    const playerFeet = new THREE.Vector3(-12, 0.5, 4);
    const playerEye = new THREE.Vector3(-12, 2.0, 4);
    mgr.update(0.1, playerFeet, playerEye, 0, false, true, false, mapDef, physics, audio, mapRenderer, () => {}, () => {}, () => {});

    // Wreck all 3 motorcade vehicles including GENERAL STAFF ARMORED SUV
    for (const v of mgr.convoy.vehicles) {
      mgr.convoy.applyDamage(v, 500);
    }

    // Eliminate General HVT and bodyguards
    for (const u of mgr.enemyAI.units) {
      mgr.enemyAI.applyDamage(u, 500, 'HEAD', playerEye, mapDef, physics);
    }

    const stepRes = mgr.update(0.1, playerFeet, playerEye, 0, false, true, false, mapDef, physics, audio, mapRenderer, () => {}, () => {}, () => {});
    expect(stepRes.justCompleted).toBe(true);
    expect(mgr.status).toBe('COMPLETED');
  });
});
