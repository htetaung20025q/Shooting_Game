import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ALL_WEAPON_IDS, WEAPON_REGISTRY } from '../weapons/WeaponRegistry';
import { WeaponSystem } from '../weapons/WeaponSystem';
import { buildSectorZeroMapDefinition } from '../map/SectorZeroMap';
import {
  BATTLE_CRATERS,
  LANDMARKS,
  sampleRegionName,
  sampleRiverCenterX,
  sampleTerrainHeight,
  sampleWalkableSurfaceHeight,
} from '../map/TerrainHeightfield';
import { SettingsSchema, type GameSettings } from '../../contracts/game.contracts';
import { SpatialAudioEngine } from '../audio/SpatialAudioEngine';
import { FirstPersonCamera } from '../camera/FirstPersonCamera';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { FPSController } from '../player/FPSController';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import { EnemyAISystem } from '../ai/EnemyAISystem';
import { WeaponViewModel } from '../weapons/WeaponViewModel';
import { MapRenderer } from '../renderer/MapRenderer';

function createMock11BoneSoldierGroup(): THREE.Group {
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

describe('Vanguard Myanmar Forest Warfare Gameplay, Physics & Weapon Mechanics', () => {
  it('defines all 20 firearms, heavy launchers & UAV bomber drone with valid ballistics, calibers, and .glb models', () => {
    expect(ALL_WEAPON_IDS).toEqual([
      'ma1_carbine',
      'ak47_kalashnikov',
      'type81_rifle',
      'm4a1_tactical',
      'scar_h_battle',
      'm249_saw',
      'pkm_mg',
      'mp7_pdw',
      'vector_kriss_smg',
      'awm_sniper',
      'svd_marksman',
      'm1014_shotgun',
      'spas12_shotgun',
      'usp45_pistol',
      'glock19_pistol',
      'deagle_50_pistol',
      'rpg7_launcher',
      'carl_gustaf_at',
      'stinger_manpads',
      'm79_launcher',
      'drone_bomber',
    ]);
    for (const id of ALL_WEAPON_IDS) {
      const cfg = WEAPON_REGISTRY[id];
      expect(cfg.damage).toBeGreaterThan(0);
      expect(cfg.rpm).toBeGreaterThanOrEqual(20);
      expect(cfg.magazineSize).toBeGreaterThan(0);
      expect(cfg.caliber.length).toBeGreaterThan(3);
      expect(cfg.modelPath.endsWith('.glb')).toBe(true);
    }
    expect(WEAPON_REGISTRY.scar_h_battle.damage).toBe(48);
    expect(WEAPON_REGISTRY.type81_rifle.damage).toBe(44);
    expect(WEAPON_REGISTRY.vector_kriss_smg.damage).toBe(26);
    expect(WEAPON_REGISTRY.spas12_shotgun.pellets).toBe(8);
    expect(WEAPON_REGISTRY.deagle_50_pistol.damage).toBe(58);
    expect(WEAPON_REGISTRY.carl_gustaf_at.isRocketLauncher).toBe(true);
    expect(WEAPON_REGISTRY.carl_gustaf_at.damage).toBe(245);
    expect(WEAPON_REGISTRY.carl_gustaf_at.splashRadiusMeters).toBe(10.5);
    expect(WEAPON_REGISTRY.rpg7_launcher.isRocketLauncher).toBe(true);
    expect(WEAPON_REGISTRY.rpg7_launcher.splashRadiusMeters).toBe(9.5);
    expect(WEAPON_REGISTRY.m79_launcher.projectileType).toBe('GRENADE');
    expect(WEAPON_REGISTRY.m79_launcher.splashRadiusMeters).toBe(6.8);
    expect(WEAPON_REGISTRY.drone_bomber.projectileType).toBe('DRONE');
    expect(WEAPON_REGISTRY.drone_bomber.splashRadiusMeters).toBe(8.5);
  });

  it('supports 3-slot loadout ([1] Primary, [2] Sidearm, [3] Heavy Launcher) and MA-1 3-round BURST mode', () => {
    const ws = new WeaponSystem('ma1_carbine', 'glock19_pistol', 'rpg7_launcher');
    const cam = new THREE.PerspectiveCamera();

    expect(ws.cycleFireMode()).toBe('BURST');
    const b1 = ws.tryFire(false, true, cam, 1, 0, false);
    expect(b1.fired).toBe(true);
    ws.update(0.1, () => {});
    const b2 = ws.tryFire(false, false, cam, 1, 0, false);
    expect(b2.fired).toBe(true);
    ws.update(0.1, () => {});
    const b3 = ws.tryFire(false, false, cam, 1, 0, false);
    expect(b3.fired).toBe(true);
    expect(ws.activeState.ammoInMag).toBe(32);

    // Switch to Slot 2 (RPG-7 Launcher) & complete 0.22s equip draw
    expect(ws.switchSlot(2)).toBe(true);
    expect(ws.activeConfig.id).toBe('rpg7_launcher');
    ws.update(0.25, () => {});
    const rocketShot = ws.tryFire(false, true, cam, 0, 0, false);
    expect(rocketShot.fired).toBe(true);
    expect(ws.activeState.ammoInMag).toBe(0);
    expect(ws.startReload()).toBe(true);
    ws.update(3.25, () => {});
    expect(ws.activeState.ammoInMag).toBe(1);
    expect(ws.activeState.ammoReserve).toBe(3);
  });

  it('tracks ammunition, firing modes, spread reduction in ADS, and full reload cycle', () => {
    const ws = new WeaponSystem('m4a1_tactical', 'usp45_pistol');
    const cam = new THREE.PerspectiveCamera();

    const hipSpread = ws.computeCurrentSpreadRad(0, 5.0, false);
    const adsCrouchSpread = ws.computeCurrentSpreadRad(1, 0.0, true);
    expect(adsCrouchSpread).toBeLessThan(hipSpread * 0.25);

    const shot = ws.tryFire(true, true, cam, 1, 0, false);
    expect(shot.fired).toBe(true);
    expect(shot.rays).toHaveLength(1);
    expect(ws.activeState.ammoInMag).toBe(29);

    expect(ws.cycleFireMode()).toBe('SEMI');
    expect(ws.startReload()).toBe(true);

    const playedStages: string[] = [];
    ws.update(2.25, (snd) => playedStages.push(snd));
    expect(ws.activeState.isReloading).toBe(false);
    expect(ws.activeState.ammoInMag).toBe(30);
    expect(ws.activeState.ammoReserve).toBe(149);
    expect(playedStages).toEqual(['reload_mag_out', 'reload_mag_in', 'reload_bolt']);
  });

  it('spawns 8 pellets per shot for the M1014 combat shotgun', () => {
    const ws = new WeaponSystem('m1014_shotgun', 'usp45_pistol');
    const cam = new THREE.PerspectiveCamera();
    const shot = ws.tryFire(true, true, cam, 0, 0, false);
    expect(shot.fired).toBe(true);
    expect(shot.rays).toHaveLength(8);
  });

  it('builds 360m x 360m Bago Yoma Myanmar Forest Valley terrain, river channel, bridges, village, and camp', () => {
    const map = buildSectorZeroMapDefinition();
    expect(map.boundsHalfExtent).toBeGreaterThan(150);
    expect(map.blocks.length).toBeGreaterThan(20);
    expect(map.props.length).toBeGreaterThan(35);
    expect(map.coverNodes.length).toBeGreaterThanOrEqual(10);
    expect(map.patrolRoutes.length).toBeGreaterThanOrEqual(4);
    expect(map.dominationZones).toHaveLength(3);
    expect(QUALITY_PROFILES.ULTRA.vegetationDensityMultiplier).toBeGreaterThan(
      QUALITY_PROFILES.LOW.vegetationDensityMultiplier
    );

    // River channel is carved below water level while bridges provide walkable deck elevation
    const southBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
    expect(sampleTerrainHeight(southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z)).toBeLessThan(-0.8);
    expect(sampleWalkableSurfaceHeight(southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z)).toBeGreaterThan(0.6);
    expect(sampleRegionName(LANDMARKS.VILLAGE_CENTER[0], LANDMARKS.VILLAGE_CENTER[1])).toBe(
      'RURAL TEAK VILLAGE'
    );
    expect(
      sampleRegionName(LANDMARKS.MILITARY_CAMP_CENTER[0], LANDMARKS.MILITARY_CAMP_CENTER[1])
    ).toBe('FORWARD MILITARY CAMP');
  });

  it('initializes Rapier3D WASM trimesh terrain physics, character movement, and raycasts', async () => {
    await PhysicsWorld.ensureInitialized();
    const map = buildSectorZeroMapDefinition();
    const physics = new PhysicsWorld();
    physics.buildFromMap(map);

    const [vx, vz] = LANDMARKS.VILLAGE_CENTER;
    const startY = sampleTerrainHeight(vx, vz) + 0.5;
    const controller = new FPSController();
    controller.resetAt([vx, startY, vz], physics);
    controller.input.forward = true;
    controller.input.sprint = true;

    for (let i = 0; i < 45; i++) {
      controller.stepPhysics(
        1 / 60,
        0,
        1.0,
        false,
        physics,
        () => {},
        () => {}
      );
      physics.step();
    }

    expect(controller.feetPos.z).toBeLessThan(vz - 2.0);
    expect(controller.grounded).toBe(true);
    expect(controller.stamina).toBeLessThan(100);

    // Downward raycast hits the 3D terrain trimesh with 'dirt' surface classification
    const groundHit = physics.castWorldRay(
      new THREE.Vector3(vx + 8, startY + 5, vz + 8),
      new THREE.Vector3(0, -1, 0),
      20
    );
    expect(groundHit).not.toBeNull();
    expect(groundHit!.surfaceType).toBe('dirt');
  });

  it('validates 11-bone multi-joint soldier animation, 3-zone hitboxes, and 4-role squad AI', async () => {
    await PhysicsWorld.ensureInitialized();
    const map = buildSectorZeroMapDefinition();
    const physics = new PhysicsWorld();
    physics.buildFromMap(map);

    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();
    mockAssets.cloneSoldierRoleModel = () => createMock11BoneSoldierGroup();

    const rig = new OperatorRigVisual(mockAssets, 'EAO', false, 'SQUAD_LEADER');
    expect(rig.jointCount).toBe(11);

    // Stride-locked locomotion bends knee & swings hips when soldier moves across terrain
    rig.updateAnimation(0.05, new THREE.Vector3(0, 0, -15), 0, 4.5, false, false, true, false);
    rig.updateAnimation(0.05, new THREE.Vector3(0, 0, -14.75), 0, 4.5, false, false, true, false);

    const headHit = rig.intersectRay(
      new THREE.Vector3(0, 1.62, 0),
      new THREE.Vector3(0, 0, -1),
      30,
      false
    );
    expect(headHit?.region).toBe('HEAD');

    const torsoHit = rig.intersectRay(
      new THREE.Vector3(0, 1.2, 0),
      new THREE.Vector3(0, 0, -1),
      30,
      false
    );
    expect(torsoHit?.region).toBe('TORSO');

    const limbHit = rig.intersectRay(
      new THREE.Vector3(0, 0.45, 0),
      new THREE.Vector3(0, 0, -1),
      30,
      false
    );
    expect(limbHit?.region).toBe('LIMB');

    // Verify 20v20 Large-Scale Two-Faction Platoon AI with Permanent Death (Zero Respawns!)
    const sceneRoot = new THREE.Group();
    const ai = new EnemyAISystem(mockAssets, sceneRoot);
    ai.spawnTeamSquads('EAO', 19, 20, map);
    const counts = ai.getSquadAliveCounts();
    expect(counts.alliesAlive).toBe(19);
    expect(counts.alliesTotal).toBe(19);
    expect(counts.enemiesAlive).toBe(20);
    expect(counts.enemiesTotal).toBe(20);

    const friendlyRoles = ai.getFriendlySquadRoles().map((r) => r.role);
    expect(friendlyRoles).toContain('SQUAD_LEADER');
    expect(friendlyRoles).toContain('AIR_FORCE');
    expect(friendlyRoles).toContain('HEAVY');
    expect(friendlyRoles).toContain('SUPPORT');
    expect(ai.hasAliveEaoAirForce()).toBe(true);

    // Strictly verify AIR_FORCE is ONLY in EAO and NEVER in Myanmar Army (TATMADAW) across all 20 soldiers
    const tatmadawBots = ai.bots.filter((b) => b.faction === 'TATMADAW');
    expect(tatmadawBots.length).toBe(20);
    expect(tatmadawBots.some((b) => b.role === 'AIR_FORCE')).toBe(false);

    const enemyBot = ai.bots.find((b) => !b.isAllyToPlayer)!;
    expect(enemyBot.faction).toBe('TATMADAW');
    expect(enemyBot.state).toBe('PATROL');

    ai.notifySoundStimulus(enemyBot.pos.clone().add(new THREE.Vector3(5, 0, 5)), 30, 'EAO');
    expect(enemyBot.state).toBe('INVESTIGATE');

    const dmgRes = ai.applyDamageToBot(
      enemyBot,
      65,
      'TORSO',
      enemyBot.pos.clone().add(new THREE.Vector3(12, 1.5, 12)),
      map,
      physics
    );
    expect(dmgRes.fatal).toBe(false);
    expect(['SEEK_COVER', 'ATTACK']).toContain(enemyBot.state);

    // Fatal explosive blast launches human soldier ragdoll upward & away, and he NEVER revives!
    const blastOrigin = enemyBot.pos.clone().add(new THREE.Vector3(1.5, 0, 1.5));
    const killRes = ai.applyDamageToBot(
      enemyBot,
      100,
      'TORSO',
      blastOrigin,
      map,
      physics,
      blastOrigin
    );
    expect(killRes.fatal).toBe(true);
    expect(enemyBot.state).toBe('DEAD');
    enemyBot.rig.updateAnimation(0.05, enemyBot.pos, enemyBot.yaw, 0, false, true, false, false);
    expect(enemyBot.rig.blastOffset.y).toBeGreaterThan(0.2);

    // Advance 30 full seconds: dead soldier MUST remain permanently DEAD (19/20 alive, never 20/20)!
    const dummyAudio = { play3D: () => {}, play2D: () => {} } as unknown as Parameters<EnemyAISystem['update']>[5];
    const dummyRenderer = { spawnTracer: () => {} } as unknown as Parameters<EnemyAISystem['update']>[6];
    for (let t = 0; t < 60; t++) {
      ai.update(
        0.5,
        new THREE.Vector3(0, 500, 0),
        false,
        map,
        physics,
        dummyAudio,
        dummyRenderer,
        () => {}
      );
    }
    expect(enemyBot.state).toBe('DEAD');
    expect(enemyBot.deaths).toBe(1);
    // Every single soldier killed during the 30s battle MUST remain permanently DEAD (zero revivals!)
    expect(ai.bots.every((b) => (b.deaths > 0 ? b.state === 'DEAD' : true))).toBe(true);
    expect(ai.getSquadAliveCounts().enemiesAlive).toBeLessThanOrEqual(19);
  });

  it('animates LeftArm and RightArm human hands grabbing magazine and racking bolt during reload', () => {
    const mockAssets = new AssetRegistry();
    mockAssets.cloneWeaponModel = () => {
      const g = new THREE.Group();
      const mag = new THREE.Group();
      mag.name = 'Magazine';
      mag.position.set(0, -0.04, -0.03);
      const bolt = new THREE.Group();
      bolt.name = 'SlideOrBolt';
      bolt.position.set(0, 0.02, 0.01);
      g.add(mag, bolt);
      return g;
    };
    mockAssets.cloneFirstPersonArms = () => {
      const arms = new THREE.Group();
      const l = new THREE.Group();
      l.name = 'LeftArm';
      const r = new THREE.Group();
      r.name = 'RightArm';
      arms.add(l, r);
      return arms;
    };

    const vm = new WeaponViewModel(mockAssets);
    vm.setFaction('TATMADAW');
    const cfg = WEAPON_REGISTRY.m4a1_tactical;
    vm.equipWeapon(cfg);

    const leftArm = vm.rig.getObjectByName('LeftArm')!;
    const magNode = vm.rig.getObjectByName('Magazine')!;
    const boltNode = vm.rig.getObjectByName('SlideOrBolt')!;

    vm.update(0.016, cfg, false, false, 0, false, 0, 0, new THREE.Vector3());
    expect(leftArm.position.z).toBeCloseTo(-0.195, 2);

    vm.update(0.016, cfg, false, true, 0.38, false, 0, 0, new THREE.Vector3());
    expect(magNode.position.y).toBeLessThan(-0.2);
    expect(leftArm.position.y).toBeLessThan(-0.25);

    vm.update(0.016, cfg, false, true, 0.79, false, 0, 0, new THREE.Vector3());
    expect(boltNode.position.z).toBeGreaterThan(0.05);
    expect(leftArm.position.y).toBeGreaterThan(0.02);
  });

  it('builds MapRenderer rainforest scene with 3D human range targets and updates all shader uniforms without throwing', () => {
    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();
    const clonedRoles: string[] = [];
    mockAssets.cloneSoldierRoleModel = (faction, role) => {
      clonedRoles.push(`${faction}_${role}`);
      return createMock11BoneSoldierGroup();
    };

    const mapDef = buildSectorZeroMapDefinition();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(86, 16 / 9, 0.08, 1200);
    camera.position.set(12, 15, 24);

    const renderer = new MapRenderer(mockAssets, QUALITY_PROFILES.HIGH);
    renderer.buildMap(scene, mapDef);
    expect(scene.children).toContain(renderer.root);
    expect(scene.background).not.toBeNull();
    // All 4 live-fire range targets use 3D rigged human soldier models instead of flat 2D boards
    expect(clonedRoles).toEqual([
      'TATMADAW_RIFLEMAN',
      'EAO_HEAVY',
      'TATMADAW_SQUAD_LEADER',
      'EAO_SUPPORT',
    ]);
    expect(renderer.rangeTargets[0].group.getObjectByName('LeftForeArm')).toBeDefined();
    expect(renderer.rangeTargets[0].group.getObjectByName('RightShin')).toBeDefined();

    // Verify APCs and Military Trucks are explosive destructible props that turn into charred wrecks
    const apcProp = mapDef.props.find((p) => p.modelPath.includes('apc_vehicle'))!;
    const truckProp = mapDef.props.find((p) => p.modelPath.includes('military_truck'))!;
    expect(apcProp.destructible?.explosive).toBe(true);
    expect(truckProp.destructible?.explosive).toBe(true);

    renderer.destroyPropVisual(
      apcProp.id,
      new THREE.Vector3(apcProp.pos[0], apcProp.pos[1], apcProp.pos[2]),
      true,
      apcProp.modelPath
    );

    // Advance multiple render-loop frames to verify smoke, river, sun-shaft, wind, fireball, and wreck fire updates
    expect(() => {
      renderer.update(0.016, 0.2, camera);
      renderer.update(0.016, 0.8, camera);
      renderer.update(0.016, 3.0, camera);
      renderer.resetProps();
    }).not.toThrow();
  });

  it('places Myanmar & EAO flagpoles, war-ground barbed wire & craters, masks scoped viewmodel tubes, and makes allied AI fight enemies', async () => {
    await PhysicsWorld.ensureInitialized();
    const mapDef = buildSectorZeroMapDefinition();
    const myanmarFlags = mapDef.props.filter((p) => p.modelPath.includes('flagpole_myanmar.glb'));
    const eaoFlags = mapDef.props.filter((p) => p.modelPath.includes('flagpole_eao.glb'));
    const barbedWire = mapDef.props.filter((p) => p.modelPath.includes('barbed_wire.glb'));
    expect(myanmarFlags.length).toBeGreaterThanOrEqual(4);
    expect(eaoFlags.length).toBeGreaterThanOrEqual(4);
    expect(barbedWire.length).toBeGreaterThanOrEqual(8);
    expect(BATTLE_CRATERS.length).toBeGreaterThanOrEqual(10);

    const mockAssets = new AssetRegistry();
    mockAssets.cloneWeaponModel = () => new THREE.Group();
    mockAssets.cloneFirstPersonArms = () => new THREE.Group();
    mockAssets.cloneModel = () => new THREE.Group();
    mockAssets.cloneSoldierRoleModel = () => createMock11BoneSoldierGroup();

    // Scoped weapon (AWM / SVD / RPG-7) cleanly masks 3D tube at full ADS so optical reticle is unobstructed
    const vm = new WeaponViewModel(mockAssets);
    vm.equipWeapon(WEAPON_REGISTRY.awm_sniper);
    for (let i = 0; i < 30; i++) {
      vm.update(0.05, WEAPON_REGISTRY.awm_sniper, true, false, 0, false, 0, 0, new THREE.Vector3(), 5);
    }
    expect(vm.adsBlend).toBeGreaterThan(0.8);
    expect(vm.rig.children.find((c) => c !== vm.rig.children[0])?.visible).toBe(false);

    // Verify Allied Platoon AI responds to combat callouts, actively shoots enemies, and scores kills!
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef);
    const scene = new THREE.Scene();
    const renderer = new MapRenderer(mockAssets, QUALITY_PROFILES.LOW);
    renderer.buildMap(scene, mapDef);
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

    const ai = new EnemyAISystem(mockAssets, renderer.root);
    ai.spawnTeamSquads('TATMADAW', 4, 2, mapDef);
    const allies = ai.bots.filter((b) => b.isAllyToPlayer);
    const enemies = ai.bots.filter((b) => !b.isAllyToPlayer);
    expect(allies).toHaveLength(4);
    expect(enemies).toHaveLength(2);

    // Place allies and 1 low-HP enemy in open flat clearing facing each other at 16m
    const clearingX = LANDMARKS.MILITARY_CAMP_CENTER[0] - 6;
    const clearingZ = LANDMARKS.MILITARY_CAMP_CENTER[1] - 2;
    const clearingY = sampleWalkableSurfaceHeight(clearingX, clearingZ);
    enemies[0].pos.set(clearingX, clearingY, clearingZ - 16);
    enemies[0].hp = 25;
    enemies[1].pos.set(clearingX + 120, clearingY, clearingZ + 120);

    allies.forEach((ally, idx) => {
      ally.pos.set(clearingX + (idx - 1.5) * 2.2, clearingY, clearingZ);
      ally.perceptionTimer = 0;
      ally.fireCooldown = 0;
      ally.reactionTimer = 0;
    });

    ai.notifyAlliedCombatCallout(enemies[0].pos, 80, 'TATMADAW');
    expect(allies.some((a) => a.state === 'INVESTIGATE' || a.state === 'ATTACK')).toBe(true);

    let alliedKills = 0;
    const playerEye = new THREE.Vector3(clearingX, clearingY + 1.65, clearingZ + 8);
    for (let step = 0; step < 60; step++) {
      ai.update(
        0.08,
        playerEye,
        true,
        mapDef,
        physics,
        audio,
        renderer,
        () => {},
        (killer) => {
          if (killer.isAllyToPlayer) alliedKills += 1;
        }
      );
      if (enemies[0].state === 'DEAD') break;
    }

    expect(enemies[0].hp).toBeLessThan(25);
    expect(enemies[0].state).toBe('DEAD');
    expect(alliedKills).toBe(1);
  });

  it('deploys 50v50 TDM in staggered waves (not all 50 at once) and respawns fallen soldiers after 5 seconds', async () => {
    await PhysicsWorld.ensureInitialized();
    const mapDef = buildSectorZeroMapDefinition();
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef);
    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();
    mockAssets.cloneSoldierRoleModel = () => createMock11BoneSoldierGroup();
    const scene = new THREE.Scene();
    const renderer = new MapRenderer(mockAssets, QUALITY_PROFILES.LOW);
    renderer.buildMap(scene, mapDef, physics.compiledTerrain);

    const ai = new EnemyAISystem(mockAssets, renderer.root);
    ai.configureRespawn(true, 5.0);
    ai.spawnTeamSquads('EAO', 49, 50, mapDef, {
      initialAllies: 9,
      initialEnemies: 10,
      waveSize: 10,
      waveIntervalSec: 10.0,
    });

    // Wave 1 only spawns 9 allies (+ player = 10) vs 10 enemies immediately!
    const wave1Counts = ai.getSquadAliveCounts();
    expect(wave1Counts.alliesTotal).toBe(9);
    expect(wave1Counts.enemiesTotal).toBe(10);
    expect(ai.bots.length).toBe(19);

    const sampleEnemy = ai.bots.find((b) => !b.isAllyToPlayer)!;
    const sampleAlly = ai.bots.find((b) => b.isAllyToPlayer && b.role === sampleEnemy.role)!;
    expect(sampleAlly.maxHp).toBe(sampleEnemy.maxHp);

    // Eliminate sampleEnemy and verify 5-second respawn timer brings him back alive with full HP
    const hitRes = ai.applyDamageToBot(
      sampleEnemy,
      200,
      'HEAD',
      new THREE.Vector3(0, 1, 0),
      mapDef,
      physics
    );
    expect(hitRes.fatal).toBe(true);
    expect(sampleEnemy.state).toBe('DEAD');
    expect(sampleEnemy.respawnTimer).toBeCloseTo(5.0, 2);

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
    const playerEye = new THREE.Vector3(-48, 3, 18);
    // Advance 4.0 seconds -> still dead and still on Wave 1
    for (let i = 0; i < 40; i++) {
      ai.update(0.1, playerEye, true, mapDef, physics, audio, renderer, () => {});
    }
    expect(sampleEnemy.state).toBe('DEAD');
    expect(ai.bots.length).toBe(19);

    // Advance 1.2 more seconds (5.2s total) -> respawned alive with full HP!
    for (let i = 0; i < 12; i++) {
      ai.update(0.1, playerEye, true, mapDef, physics, audio, renderer, () => {});
    }
    expect(sampleEnemy.state).not.toBe('DEAD');
    expect(sampleEnemy.hp).toBe(sampleEnemy.maxHp);

    // Advance 5.0 more seconds (10.2s total) -> Wave 2 deploys (+10 allies & +10 enemies = 39 bots)!
    for (let i = 0; i < 50; i++) {
      ai.update(0.1, playerEye, true, mapDef, physics, audio, renderer, () => {});
    }
    expect(ai.bots.length).toBe(39);
  });

  it('supports mobile analog joystick movement, auto-sprint threshold, and touch-look aiming', async () => {
    await PhysicsWorld.ensureInitialized();
    const mapDef = buildSectorZeroMapDefinition();
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef);

    const ctrl = new FPSController();
    const openX = LANDMARKS.VILLAGE_CENTER[0] + 4;
    const openZ = LANDMARKS.VILLAGE_CENTER[1];
    ctrl.resetAt([openX, sampleWalkableSurfaceHeight(openX, openZ) + 0.05, openZ], physics);
    const startZ = ctrl.feetPos.z;

    // 1. Half-push stick forward (-0.5) moves smoothly without sprinting
    ctrl.input.analogMoveX = 0;
    ctrl.input.analogMoveZ = -0.5;
    for (let i = 0; i < 35; i++) {
      ctrl.stepPhysics(1 / 60, 0, 1.0, false, physics, () => {}, () => {});
      physics.step();
    }
    expect(ctrl.stance).toBe('STAND');
    expect(ctrl.feetPos.z).toBeLessThan(startZ - 0.5);

    // 2. Full push stick forward (-0.95) triggers mobile auto-sprint!
    ctrl.input.analogMoveZ = -0.95;
    for (let i = 0; i < 25; i++) {
      ctrl.stepPhysics(1 / 60, 0, 1.0, false, physics, () => {}, () => {});
      physics.step();
    }
    expect(ctrl.stance).toBe('SPRINT');

    // 3. Touch-look swipe rotates yaw & clamps pitch safely
    const cam = new FirstPersonCamera();
    const touchSettings: GameSettings = SettingsSchema.parse({
      language: 'EN_MM',
      touchControls: 'ON',
      graphicsPreset: 'LOW',
      fov: 86,
      mouseSensitivity: 1.0,
      adsSensitivityMultiplier: 0.6,
      masterVolume: 0,
      invertY: false,
      showFps: false,
    });
    cam.consumeMouseLook(120, -40, touchSettings, false);
    expect(cam.yaw).toBeLessThan(0);
    expect(cam.pitch).toBeGreaterThan(0);
  });

  it('ships valid fullscreen landscape PWA manifest, PNG emblem icons, and offline service worker', async () => {
    const fsName: string = 'node:fs';
    const fsMod = (await import(/* @vite-ignore */ fsName)) as unknown as {
      existsSync: (p: string) => boolean;
      readFileSync: (p: string, enc: string) => string;
      statSync: (p: string) => { size: number };
    };
    const proc = (globalThis as unknown as { process?: { cwd: () => string } }).process;
    const cwd = proc ? proc.cwd() : '/home/htetagg/Desktop/Test/frontend';
    const pub = cwd.endsWith('frontend') ? `${cwd}/public` : `${cwd}/frontend/public`;

    const manifestPath = `${pub}/manifest.webmanifest`;
    expect(fsMod.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fsMod.readFileSync(manifestPath, 'utf-8')) as {
      display: string;
      orientation: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };
    expect(manifest.display).toBe('fullscreen');
    expect(manifest.orientation).toBe('landscape');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    expect(fsMod.existsSync(`${pub}/icons/icon-192.png`)).toBe(true);
    expect(fsMod.statSync(`${pub}/icons/icon-192.png`).size).toBeGreaterThan(500);
    expect(fsMod.existsSync(`${pub}/icons/icon-512.png`)).toBe(true);
    expect(fsMod.statSync(`${pub}/icons/icon-512.png`).size).toBeGreaterThan(1000);
    expect(fsMod.existsSync(`${pub}/sw.js`)).toBe(true);
  });
});
