import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SpatialAudioEngine } from '../audio/SpatialAudioEngine';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { buildSectorZeroMapDefinition } from '../map/SectorZeroMap';
import { sampleWalkableSurfaceHeight } from '../map/TerrainHeightfield';
import { AIStateMachine } from '../mission/AIStateMachine';
import { CAMPAIGN_MISSIONS } from '../mission/MissionDefinition';
import { MissionManager } from '../mission/MissionManager';
import { MissionProgressTracker } from '../mission/MissionProgressTracker';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';

// Minimal localStorage polyfill for Node/Vitest environment
const memoryStore = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memoryStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memoryStore.set(k, v);
      },
      removeItem: (k: string) => {
        memoryStore.delete(k);
      },
      clear: () => {
        memoryStore.clear();
      },
    },
    configurable: true,
  });
}

function buildMockSoldierHierarchy(): THREE.Group {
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
  leftArm.add(leftForeArm);
  const rightArm = new THREE.Group();
  rightArm.name = 'RightArm';
  const rightForeArm = new THREE.Group();
  rightForeArm.name = 'RightForeArm';
  rightArm.add(rightForeArm);
  torso.add(head, leftArm, rightArm);

  const leftLeg = new THREE.Group();
  leftLeg.name = 'LeftLeg';
  const leftShin = new THREE.Group();
  leftShin.name = 'LeftShin';
  leftLeg.add(leftShin);
  const rightLeg = new THREE.Group();
  rightLeg.name = 'RightLeg';
  const rightShin = new THREE.Group();
  rightShin.name = 'RightShin';
  rightLeg.add(rightShin);

  pelvis.add(torso, leftLeg, rightLeg);
  root.add(pelvis);
  return root;
}

function createMissionTestHarness() {
  const assets = new AssetRegistry();
  assets.cloneModel = () => new THREE.Group();
  assets.cloneSoldierRoleModel = () => buildMockSoldierHierarchy();

  const mapDef = buildSectorZeroMapDefinition();
  const physics = new PhysicsWorld();
  physics.buildFromMap(mapDef);

  const scene = new THREE.Scene();
  const mapRenderer = new MapRenderer(assets, QUALITY_PROFILES.LOW);
  mapRenderer.buildMap(scene, mapDef);

  const audio = new SpatialAudioEngine({
    language: 'EN_MM',
    touchControls: 'AUTO',
    graphicsPreset: 'LOW',
    fov: 86,
    mouseSensitivity: 1,
    adsSensitivityMultiplier: 0.6,
    masterVolume: 0,
    musicVolume: 0,
    voiceVolume: 0,
    radioVolume: 0,
    weaponVolume: 0,
    environmentVolume: 0,
    subtitlesEnabled: true,
    sfxVolume: 0,
    ambienceVolume: 0,
    invertY: false,
    showFps: false,
  });

  const tracker = new MissionProgressTracker();
  tracker.resetProgressForTesting();
  const manager = new MissionManager(assets, mapRenderer.root, tracker);

  return { assets, mapDef, physics, mapRenderer, audio, tracker, manager };
}

describe('Tactical Mission-Based FPS Gameplay System — 10 Acceptance Tests', () => {
  beforeEach(async () => {
    await PhysicsWorld.ensureInitialized();
    memoryStore.clear();
  });

  it('defines all 12 campaign missions including Valley Convoy Ambush, Sniper Overwatch & Motorcade Assassination', () => {
    expect(CAMPAIGN_MISSIONS).toHaveLength(12);
    expect(CAMPAIGN_MISSIONS.map((m) => m.type)).toEqual([
      'OUTPOST_CAPTURE',
      'BASE_DEFENSE',
      'AREA_SECURITY',
      'RESCUE',
      'ESCORT',
      'SURVIVAL',
      'CONVOY_AMBUSH',
      'RESCUE',
      'OUTPOST_CAPTURE',
      'TOWN_CAPTURE',
      'SNIPER_OVERWATCH',
      'VIP_ASSASSINATION',
    ]);
  });

  it('Acceptance 1, 2 & 3: Mission starts with all enemies NEUTRAL (zero unprovoked attacks), transitions Neutral->Alert->Combat->Searching->Neutral, and returns fire in Combat', () => {
    const { mapDef, physics, mapRenderer, audio, manager } = createMissionTestHarness();
    const def = manager.startMission('op_01_river_outpost', 'VETERAN', 'EAO');

    const spawnY = sampleWalkableSurfaceHeight(def.playerSpawn.x, def.playerSpawn.z);
    const playerFeet = new THREE.Vector3(def.playerSpawn.x, spawnY, def.playerSpawn.z);
    const playerEye = playerFeet.clone().add(new THREE.Vector3(0, 1.65, 0));

    let playerHitsTaken = 0;

    // 1. Simulate 5 full seconds at insertion point: NO enemy attacks or leaves NEUTRAL!
    for (let i = 0; i < 50; i++) {
      manager.update(
        0.1,
        playerFeet,
        playerEye,
        def.playerSpawn.yaw,
        false,
        true,
        false,
        mapDef,
        physics,
        audio,
        mapRenderer,
        () => {
          playerHitsTaken += 1;
        },
        () => {},
        () => {}
      );
    }
    expect(playerHitsTaken).toBe(0);
    expect(manager.enemyAI.getOverallAlertState()).toBe('NEUTRAL');
    expect(manager.enemyAI.units.every((u) => u.fsm.state === 'NEUTRAL')).toBe(true);

    // 2. Player fires a rifle shot within acoustic range of Forward Camp -> nearby sentries transition to ALERT / COMBAT & propagate via radio!
    const firstSentry = manager.enemyAI.units[0];
    const shotPos = firstSentry.pos.clone().add(new THREE.Vector3(-28, 0, 0));
    manager.notifyPlayerWeaponFired(shotPos, 54.0);
    expect(['ALERT', 'COMBAT']).toContain(firstSentry.fsm.state);

    // 3. Player damages the sentry -> immediate COMBAT state + squad radio propagation + enemy returns fire when in LOS!
    const closeFeet = firstSentry.pos.clone().add(new THREE.Vector3(-8, 0, 0));
    closeFeet.y = sampleWalkableSurfaceHeight(closeFeet.x, closeFeet.z);
    const closeEye = closeFeet.clone().add(new THREE.Vector3(0, 1.65, 0));

    manager.enemyAI.applyDamage(firstSentry, 25, 'TORSO', closeFeet, mapDef, physics);
    expect(firstSentry.fsm.state).toBe('COMBAT');
    expect(manager.enemyAI.getOverallAlertState()).toBe('COMBAT');

    for (let i = 0; i < 60; i++) {
      manager.update(
        0.1,
        closeFeet,
        closeEye,
        0,
        false,
        true,
        false,
        mapDef,
        physics,
        audio,
        mapRenderer,
        () => {
          playerHitsTaken += 1;
        },
        () => {},
        () => {}
      );
    }
    expect(playerHitsTaken).toBeGreaterThan(0);

    // Verify clean Searching -> Neutral decay on pure AIStateMachine when LOS is lost
    const fsm = new AIStateMachine();
    expect(fsm.state).toBe('NEUTRAL');
    fsm.onDamaged([10, 0, 10]);
    expect(fsm.state).toBe('COMBAT');
    fsm.step({ dt: 8.5, hasLineOfSight: false, targetDistance: 99, forwardDotTarget: -1, targetPos: null });
    expect(fsm.state).toBe('SEARCHING');
    fsm.step({ dt: 10.0, hasLineOfSight: false, targetDistance: 99, forwardDotTarget: -1, targetPos: null });
    expect(fsm.state).toBe('NEUTRAL');
  });

  it('Acceptance 4, 5, 6, 7 & 10: Complete Outpost Capture mission end-to-end (eligibility, contested pause, capture completion, victory, and persistent unlock of OP-02)', async () => {
    const { mapDef, physics, mapRenderer, audio, tracker, manager } = createMissionTestHarness();

    // Initially ONLY Mission 1 is unlocked (no fake hardcoded unlocks!)
    expect(tracker.isMissionUnlocked('op_01_river_outpost')).toBe(true);
    expect(tracker.isMissionUnlocked('op_02_bridge_defense')).toBe(false);
    expect(() => manager.startMission('op_02_bridge_defense', 'VETERAN', 'EAO')).toThrow();

    manager.startMission('op_01_river_outpost', 'VETERAN', 'EAO');
    const zone = manager.captureZones.zones[0];
    const zoneFeet = new THREE.Vector3(
      zone.x,
      sampleWalkableSurfaceHeight(zone.x, zone.z),
      zone.z
    );
    const zoneEye = zoneFeet.clone().add(new THREE.Vector3(0, 1.65, 0));

    // Step 1: Enter Forward Camp perimeter -> Objective 1 (REACH_AREA) completes, but Capture Zone is NOT yet eligible until 3 defenders are defeated!
    manager.update(
      0.5,
      zoneFeet,
      zoneEye,
      0,
      false,
      true,
      false,
      mapDef,
      physics,
      audio,
      mapRenderer,
      () => {},
      () => {},
      () => {}
    );
    expect(manager.objectives.states[0].status).toBe('COMPLETED');
    expect(zone.isEligible).toBe(false);
    expect(zone.progress).toBe(0);

    // Step 2: Defeat 8 garrison defenders -> Objective 2 (DEFEAT_ENEMIES) completes & zone becomes eligible!
    for (let i = 0; i < 8; i++) {
      const enm = manager.enemyAI.units[i];
      const res = manager.enemyAI.applyDamage(enm, 500, 'HEAD', zoneFeet, mapDef, physics);
      expect(res.fatal).toBe(true);
      expect(enm.fsm.state).toBe('DEFEATED');
    }

    // Place 1 surviving armored enemy INSIDE the capture zone to verify CONTESTED PAUSE!
    const contestingEnemy = manager.enemyAI.units[8];
    contestingEnemy.hp = 250;
    contestingEnemy.pos.set(zone.x + 2, zoneFeet.y, zone.z + 2);
    for (let k = 9; k < manager.enemyAI.units.length; k++) {
      manager.enemyAI.units[k].pos.set(zone.x + 60, zoneFeet.y, zone.z + 60);
    }

    manager.update(
      1.0,
      zoneFeet,
      zoneEye,
      0,
      false,
      true,
      false,
      mapDef,
      physics,
      audio,
      mapRenderer,
      () => {},
      () => {},
      () => {}
    );
    expect(manager.objectives.states[1].status).toBe('COMPLETED');
    expect(zone.isEligible).toBe(true);
    expect(zone.isContested).toBe(true);
    expect(zone.progress).toBe(0); // Strictly paused while contested!

    // Eliminate the contesting enemy inside the zone -> capture progress now advances smoothly to 100%!
    manager.enemyAI.applyDamage(contestingEnemy, 500, 'HEAD', zoneFeet, mapDef, physics);

    let completed = false;
    for (let step = 0; step < 30; step++) {
      const res = manager.update(
        0.6,
        zoneFeet,
        zoneEye,
        0,
        false,
        true,
        false,
        mapDef,
        physics,
        audio,
        mapRenderer,
        () => {},
        () => {},
        () => {}
      );
      if (res.justCompleted) {
        completed = true;
        break;
      }
    }

    expect(completed).toBe(true);
    expect(zone.completed).toBe(true);
    expect(zone.owner).toBe('ALLY');
    expect(manager.status).toBe('COMPLETED');

    // Wait microtask for async MissionProgressTracker persistence
    await new Promise((r) => setTimeout(r, 15));
    expect(tracker.isMissionUnlocked('op_02_bridge_defense')).toBe(true);
    expect(tracker.getCompletionRecord('op_01_river_outpost')?.completions_count).toBe(1);

    // Reload a brand-new MissionProgressTracker instance to verify localStorage persistence!
    const reloadedTracker = new MissionProgressTracker();
    expect(reloadedTracker.isMissionUnlocked('op_02_bridge_defense')).toBe(true);
    expect(reloadedTracker.isMissionUnlocked('op_03_valley_sweep')).toBe(false);
  });

  it('Acceptance 8 & 9: Mission failure (Operator KIA or VIP KIA) and Mission Restart cleanly reset all gameplay state', () => {
    const { mapDef, physics, manager } = createMissionTestHarness();
    manager.startMission('op_01_river_outpost', 'ELITE', 'TATMADAW');

    // Verify Myanmar Army squad strictly has zero AIR_FORCE soldiers
    expect(manager.squad.members.some((m) => m.role === 'AIR_FORCE')).toBe(false);

    // Alert & kill 1 enemy, issue HOLD squad order, then trigger Player Defeat
    const e0 = manager.enemyAI.units[0];
    const pFeet = new THREE.Vector3(0, 2, 0);
    manager.issueSquadCommand('HOLD', pFeet);
    expect(manager.squad.activeCommand).toBe('HOLD');
    manager.enemyAI.applyDamage(e0, 500, 'HEAD', pFeet, mapDef, physics);
    expect(manager.enemyAI.getCounts().defeated).toBe(1);

    manager.onPlayerDefeated();
    expect(manager.status).toBe('FAILED');
    expect(manager.failureReason).toBe('OPERATOR KILLED IN ACTION');

    // Restart mission -> status returns to ACTIVE, squad command resets to FOLLOW, all 16 enemies alive & NEUTRAL!
    manager.startMission('op_01_river_outpost', 'ELITE', 'TATMADAW');
    expect(manager.status).toBe('ACTIVE');
    expect(manager.failureReason).toBeNull();
    expect(manager.squad.activeCommand).toBe('FOLLOW');
    expect(manager.enemyAI.getCounts()).toEqual({ alive: 16, defeated: 0, total: 16 });
    expect(manager.enemyAI.getOverallAlertState()).toBe('NEUTRAL');
  });

  it('verifies Rescue [E] hold interaction and VIP Escort extraction mechanics', () => {
    const { mapDef, physics, mapRenderer, audio, tracker, manager } = createMissionTestHarness();
    // Complete prerequisites legitimately to unlock OP-04 Rescue
    void tracker.recordMissionVictory({
      missionId: 'op_01_river_outpost',
      difficulty: 'RECRUIT',
      durationSec: 120,
      kills: 4,
      headshots: 1,
      optionalCompleted: false,
      squadSurvivedRatio: 1,
    });
    void tracker.recordMissionVictory({
      missionId: 'op_02_bridge_defense',
      difficulty: 'RECRUIT',
      durationSec: 150,
      kills: 10,
      headshots: 2,
      optionalCompleted: false,
      squadSurvivedRatio: 1,
    });
    void tracker.recordMissionVictory({
      missionId: 'op_03_valley_sweep',
      difficulty: 'RECRUIT',
      durationSec: 180,
      kills: 7,
      headshots: 2,
      optionalCompleted: true,
      squadSurvivedRatio: 1,
    });

    expect(tracker.isMissionUnlocked('op_04_village_rescue')).toBe(true);
    manager.startMission('op_04_village_rescue', 'RECRUIT', 'EAO');
    const vip = manager.npc.vip!;
    expect(vip.isRescued).toBe(false);

    // Move player next to captive KESTREL-04 and hold [E] for 1.5s
    const nearVip = vip.pos.clone().add(new THREE.Vector3(1.2, 0, 1.2));
    const nearVipEye = nearVip.clone().add(new THREE.Vector3(0, 1.65, 0));
    for (let i = 0; i < 16; i++) {
      manager.update(
        0.1,
        nearVip,
        nearVipEye,
        0,
        true,
        true,
        true, // interactHeld = [E]
        mapDef,
        physics,
        audio,
        mapRenderer,
        () => {},
        () => {},
        () => {}
      );
    }
    expect(vip.isRescued).toBe(true);

    // Escort VIP into Extraction Zone -> completes Rescue Mission!
    vip.pos.copy(vip.extractionPos);
    const res = manager.update(
      0.2,
      vip.extractionPos,
      vip.extractionPos.clone().add(new THREE.Vector3(0, 1.65, 0)),
      0,
      false,
      true,
      false,
      mapDef,
      physics,
      audio,
      mapRenderer,
      () => {},
      () => {},
      () => {}
    );
    expect(vip.isExtracted).toBe(true);
    expect(res.justCompleted).toBe(true);
    expect(manager.status).toBe('COMPLETED');
  });

  it('verifies Allied Campaign Squad holds fire in NEUTRAL stealth, then aggressively engages ALERT/COMBAT enemies & launches Heavy RPGs', () => {
    const { mapDef, physics, mapRenderer, audio, manager } = createMissionTestHarness();
    manager.startMission('op_01_river_outpost', 'VETERAN', 'TATMADAW');

    const clearingX = -44;
    const clearingZ = 18;
    const clearingY = sampleWalkableSurfaceHeight(clearingX, clearingZ);
    const pFeet = new THREE.Vector3(clearingX, clearingY, clearingZ);
    const pEye = pFeet.clone().add(new THREE.Vector3(0, 1.65, 0));

    // Isolate targetEnemy at 15m in open sightline so squad focuses fire on this target
    for (let k = 1; k < manager.enemyAI.units.length; k++) {
      manager.enemyAI.units[k].pos.set(130, 2, 130);
    }
    const targetEnemy = manager.enemyAI.units[0];
    targetEnemy.pos.set(clearingX, sampleWalkableSurfaceHeight(clearingX, clearingZ - 15), clearingZ - 15);
    targetEnemy.hp = 35;
    const startHp = targetEnemy.hp;

    manager.squad.members.forEach((m, idx) => {
      m.pos.set(clearingX + (idx - 2) * 2.4, clearingY, clearingZ - 1);
      m.fireCooldown = 0;
      m.rocketCooldown = 0;
    });

    // While all enemies are NEUTRAL, allied squad strictly holds fire!
    expect(targetEnemy.fsm.state).toBe('NEUTRAL');
    manager.squad.update(0.1, pFeet, 0, false, manager.enemyAI.units, physics, audio, mapRenderer, () => {});
    expect(targetEnemy.hp).toBe(startHp);

    // Once player fires a weapon nearby, enemy enters ALERT/COMBAT and allied squad opens fire & launches Heavy RPG!
    manager.notifyPlayerWeaponFired(pFeet, 60);
    expect(['ALERT', 'COMBAT']).toContain(targetEnemy.fsm.state);

    let squadKills = 0;
    let alliedRocketsLaunched = 0;
    for (let step = 0; step < 35; step++) {
      manager.update(
        0.1,
        pFeet,
        pEye,
        0,
        false,
        true,
        false,
        mapDef,
        physics,
        audio,
        mapRenderer,
        () => {},
        () => {
          squadKills += 1;
        },
        (_orig, _dir, faction) => {
          if (faction === 'TATMADAW') alliedRocketsLaunched += 1;
        }
      );
      if (targetEnemy.fsm.state === 'DEFEATED') break;
    }

    expect(alliedRocketsLaunched).toBeGreaterThanOrEqual(1);
    expect(targetEnemy.fsm.state).toBe('DEFEATED');
    expect(squadKills).toBeGreaterThanOrEqual(1);
  });

  it('computes step-by-step map arrow routes across river bridges, multi-sector clearance, and OP-04 VIP escort', () => {
    const { mapDef, physics, mapRenderer, audio, tracker, manager } = createMissionTestHarness();

    // 1. OP-01 cross-river Step 1 routes across wooden bridge (3 path points: Player -> Bridge -> Camp)
    const m1 = manager.startMission('op_01_river_outpost', 'VETERAN', 'EAO');
    const navM1 = manager.getNavigationState(m1.playerSpawn.x, m1.playerSpawn.z);
    expect(navM1.activeStepNumber).toBe(1);
    expect(navM1.totalSteps).toBe(3);
    expect(navM1.activePathPoints.length).toBe(3);
    expect(navM1.stepWaypoints).toHaveLength(3);

    void tracker.recordMissionVictory({
      missionId: 'op_01_river_outpost',
      difficulty: 'RECRUIT',
      durationSec: 120,
      kills: 8,
      headshots: 2,
      optionalCompleted: false,
      squadSurvivedRatio: 1,
    });
    void tracker.recordMissionVictory({
      missionId: 'op_02_bridge_defense',
      difficulty: 'RECRUIT',
      durationSec: 140,
      kills: 10,
      headshots: 2,
      optionalCompleted: false,
      squadSurvivedRatio: 1,
    });

    // 2. OP-03 နယ်မြေရှင်းလင်းရေး orders 3 sectors step-by-step and advances when a sector completes
    manager.startMission('op_03_valley_sweep', 'VETERAN', 'TATMADAW');
    const navM3 = manager.getNavigationState(-40, 15);
    expect(navM3.stepWaypoints).toHaveLength(3);
    expect(navM3.activeStepNumber).toBe(1);
    expect(navM3.stepWaypoints.filter((w) => w.status === 'ACTIVE')).toHaveLength(1);

    void tracker.recordMissionVictory({
      missionId: 'op_03_valley_sweep',
      difficulty: 'RECRUIT',
      durationSec: 160,
      kills: 12,
      headshots: 3,
      optionalCompleted: true,
      squadSurvivedRatio: 1,
    });

    // 3. OP-04 Rescue Step 1 -> Step 2 [E] -> Step 3 South Bridge & Extraction LZ arrow chain
    manager.startMission('op_04_village_rescue', 'VETERAN', 'EAO');
    const vip = manager.npc.vip!;
    const minimapEnts = manager.npc.getMinimapEntities();
    expect(minimapEnts.some((e) => e.type === 'VIP')).toBe(true);
    expect(minimapEnts.some((e) => e.type === 'EXTRACT')).toBe(true);

    const navStep1 = manager.getNavigationState(-66, -24);
    expect(navStep1.activeStepNumber).toBe(1);
    expect(navStep1.totalSteps).toBe(3);

    // Move beside KESTREL-04 and rescue him to advance to Step 3 (Escort Across South Bridge)
    const besideVip = new THREE.Vector3(vip.pos.x + 1, vip.pos.y, vip.pos.z);
    const eyePos = besideVip.clone().add(new THREE.Vector3(0, 1.65, 0));
    for (let i = 0; i < 18; i++) {
      manager.update(0.12, besideVip, eyePos, 0, false, true, true, mapDef, physics, audio, mapRenderer, () => {}, () => {}, () => {});
    }
    expect(vip.isRescued).toBe(true);

    // Escorting within 18m leads Player -> VIP -> South Bridge -> Extraction LZ
    const navEscortClose = manager.getNavigationState(vip.pos.x + 2, vip.pos.z);
    expect(navEscortClose.activeStepNumber).toBe(3);
    expect(navEscortClose.activePathPoints.length).toBeGreaterThanOrEqual(4);

    // If player wanders far behind VIP (> 34m and further from extraction), primary target redirects back to VIP!
    const navEscortFar = manager.getNavigationState(vip.pos.x - 45, vip.pos.z - 45);
    expect(navEscortFar.targetX).toBeCloseTo(vip.pos.x, 1);
    expect(navEscortFar.targetZ).toBeCloseTo(vip.pos.z, 1);

    // Real Rapier3D physics escort walk: neutralize enemies and verify KESTREL-04 walks all the way
    // from Teak Village across the South Wooden Bridge into the Extraction Zone without ever getting stuck!
    for (const u of manager.enemyAI.units) {
      manager.enemyAI.applyDamage(u, 9999, 'HEAD', vip.pos, mapDef, physics);
    }
    const extractFeet = vip.extractionPos.clone();
    const extractEye = extractFeet.clone().add(new THREE.Vector3(0, 1.65, 0));
    let completedEscort = false;
    for (let step = 0; step < 300; step++) {
      const res = manager.update(
        0.1,
        extractFeet,
        extractEye,
        0,
        false,
        true,
        false,
        mapDef,
        physics,
        audio,
        mapRenderer,
        () => {},
        () => {},
        () => {}
      );
      if (res.justCompleted) {
        completedEscort = true;
        break;
      }
    }
    expect(vip.isExtracted).toBe(true);
    expect(completedEscort).toBe(true);
    expect(manager.status).toBe('COMPLETED');
  });

  it('completes OP-07 Valley Road Convoy Ambush with moving enemy vehicles and OP-08 Village Civilian Rescue', () => {
    const { mapDef, physics, mapRenderer, audio, tracker, manager } = createMissionTestHarness();

    // 1. OP-07 Valley Road Convoy Ambush must be unlocked right away
    expect(tracker.isMissionUnlocked('op_07_valley_ambush')).toBe(true);
    const op07 = manager.startMission('op_07_valley_ambush', 'VETERAN', 'EAO');
    expect(manager.convoy.vehicles).toHaveLength(3);

    const startVehicleX = manager.convoy.vehicles[0].pos.x;
    const ridgePos = new THREE.Vector3(-12, sampleWalkableSurfaceHeight(-12, 6), 6);
    const ridgeEye = ridgePos.clone().add(new THREE.Vector3(0, 1.65, 0));

    // Step 10 seconds: reach ambush ridge overlook & verify convoy moves along valley road
    for (let i = 0; i < 100; i++) {
      manager.update(0.1, ridgePos, ridgeEye, 0, false, true, false, mapDef, physics, audio, mapRenderer, () => {}, () => {}, () => {});
    }
    expect(manager.convoy.vehicles[0].pos.x).toBeLessThan(startVehicleX);
    expect(manager.convoy.getMinimapEntities().some((e) => e.type === 'VEHICLE')).toBe(true);
    expect(manager.objectives.states[0].status).toBe('COMPLETED');

    // Destroy all 3 convoy vehicles & clear escort guards -> Mission Complete
    for (const v of manager.convoy.vehicles) {
      const res = manager.convoy.applyDamage(v, 500);
      expect(res.justDestroyed).toBe(true);
    }
    for (const u of manager.enemyAI.units) {
      manager.enemyAI.applyDamage(u, 9999, 'HEAD', ridgePos, mapDef, physics);
    }
    const endRes = manager.update(0.1, ridgePos, ridgeEye, 0, false, true, false, mapDef, physics, audio, mapRenderer, () => {}, () => {}, () => {});
    expect(endRes.justCompleted).toBe(true);
    expect(manager.status).toBe('COMPLETED');
    expect(op07.type).toBe('CONVOY_AMBUSH');

    // 2. OP-08 Village Civilian Rescue & OP-10 Town Capture must also be unlocked immediately
    expect(tracker.isMissionUnlocked('op_08_village_civilian_rescue')).toBe(true);
    expect(tracker.isMissionUnlocked('op_10_town_capture')).toBe(true);
    manager.startMission('op_08_village_civilian_rescue', 'VETERAN', 'EAO');
    expect(manager.npc.vip?.spec.callsign).toBe('VILLAGERS-GROUP');
  });
});
