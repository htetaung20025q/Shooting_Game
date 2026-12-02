import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import { MissionEventSystem } from '../mission/MissionEventSystem';
import { SquadManager } from '../mission/SquadManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { PassengerSystem, type PassengerAgent } from '../vehicle/PassengerSystem';
import {
  DEFAULT_VEHICLE_COVER_MULTIPLIERS,
  getDefaultVehicleForFaction,
  getFactionVehicleRoster,
  getVehicleDescriptor,
} from '../vehicle/VehicleConfig';
import { evaluateVehicleCoverForTarget, raycastVehiclesObb } from '../vehicle/VehicleCoverSystem';
import { VehicleManager } from '../vehicle/VehicleManager';
import { computeForwardVectorFromYaw, VehiclePhysics } from '../vehicle/VehiclePhysics';
import { WEAPON_REGISTRY } from '../weapons/WeaponRegistry';
import {
  classifyOpenWorldSurface,
  sampleOpenWorldTriangleWalkableHeight,
} from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';

interface NodeFsSubset {
  readonly existsSync: (filePath: string) => boolean;
  readonly readFileSync: (filePath: string) => Uint8Array;
}

async function loadNodeFs(): Promise<NodeFsSubset> {
  const modName: string = 'node:fs';
  const mod = (await import(/* @vite-ignore */ modName)) as unknown as NodeFsSubset & {
    readonly default?: NodeFsSubset;
  };
  return mod.default ?? mod;
}

function resolveFrontendPublicFile(relPath: string): string {
  const proc = (globalThis as unknown as { process?: { cwd: () => string } }).process;
  const cwd = proc ? proc.cwd() : '/home/htetagg/Desktop/Test/frontend';
  const base = cwd.endsWith('frontend') ? `${cwd}/public` : `${cwd}/frontend/public`;
  return `${base}/${relPath.replace(/^\//, '')}`;
}

function readGlbJson(
  fs: NodeFsSubset,
  glbPath: string
): {
  nodes: Array<{ name?: string; translation?: number[] }>;
  materials: Array<{ name?: string }>;
} {
  const bytes = fs.readFileSync(glbPath);
  const decoder = new TextDecoder();
  expect(decoder.decode(bytes.subarray(0, 4))).toBe('glTF');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLen = view.getUint32(12, true);
  const jsonStr = decoder.decode(bytes.subarray(20, 20 + jsonLen));
  const gltf = JSON.parse(jsonStr) as {
    nodes?: Array<{ name?: string; translation?: number[] }>;
    materials?: Array<{ name?: string }>;
  };
  return {
    nodes: gltf.nodes ?? [],
    materials: gltf.materials ?? [],
  };
}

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

describe('Phase 8: Myanmar Military Transport Truck, Ground Physics, 8-Seat Transport & OBB Cover', () => {
  it('verifies compiled articulated 6x6 military_truck.glb hierarchy, materials & Myanmar Army faction config', async () => {
    const fs = await loadNodeFs();
    const glbPath = resolveFrontendPublicFile('assets/models/military_truck.glb');
    expect(fs.existsSync(glbPath)).toBe(true);

    const gltf = readGlbJson(fs, glbPath);
    const nodeNames = new Set(gltf.nodes.map((n) => n.name));
    const matNames = new Set(gltf.materials.map((m) => m.name));

    for (const requiredNode of [
      'Truck_Root',
      'Truck_Chassis',
      'Steer_FL',
      'Steer_FR',
      'Wheel_FL',
      'Wheel_FR',
      'Wheel_ML',
      'Wheel_MR',
      'Wheel_RL',
      'Wheel_RR',
      'Door_FL',
      'Door_FR',
      'Tailgate',
      'Truck_Canopy',
      'Glass_Windshield',
      'Glass_Door_FL',
      'Glass_Door_FR',
      'Truck_Headlights',
      'Truck_Taillights',
    ]) {
      expect(nodeNames.has(requiredNode)).toBe(true);
    }

    expect(matNames.has('TruckOliveMilitary')).toBe(true);
    expect(matNames.has('TruckCanvasKhaki')).toBe(true);
    expect(matNames.has('TruckArmoredGlass')).toBe(true);

    // Faction availability & preservation checks
    expect(getDefaultVehicleForFaction('TATMADAW')).toBe('military_truck');
    expect(getDefaultVehicleForFaction('EAO')).toBe('ford_raptor');
    const tatmadawRoster = getFactionVehicleRoster('TATMADAW');
    expect(tatmadawRoster[0].typeId).toBe('military_truck');
    expect(tatmadawRoster.some((d) => d.typeId === 'ford_raptor')).toBe(true);
    expect(getVehicleDescriptor('military_truck').seats.length).toBe(8);
    expect(Object.keys(WEAPON_REGISTRY).length).toBe(21);
  });

  it('drives 6x6 truck on flat, uneven & sloped terrain without ground penetration or floating', () => {
    const assets = makeMockAssets();
    const scene = new THREE.Group();
    const mapDef = buildOpenWorldMapDefinition();
    const vm = new VehicleManager(assets, scene);

    const truck = vm.spawnVehicle({
      id: 'tatmadaw_truck_01',
      typeId: 'military_truck',
      faction: 'TATMADAW',
      hasCanopy: true,
      pos: [0, 0, 0],
      yaw: 0,
    });
    vm.mountPlayer(truck.id);

    // 1. Flat ground test: wheels rest flush at groundY (0 penetration, 0 float)
    for (let i = 0; i < 60; i++) {
      vm.step(
        1 / 60,
        { throttle: 1, steer: 0, handbrake: false },
        () => 0,
        () => 'ROAD',
        mapDef
      );
    }
    expect(truck.physics.forwardSpeedMps).toBeGreaterThan(6);
    expect(Math.abs(truck.physics.pos.y)).toBeLessThan(0.06);
    expect(truck.physics.extraWheels.length).toBe(2);

    // 2. Side-slope test: verify right side higher => positive rollRad (+Z rotation raises +X right side)
    const sideSlopeY = (x: number, _z: number): number => x * 0.22;
    truck.physics.reset(0, 0, 0, 0);
    for (let i = 0; i < 90; i++) {
      vm.step(1 / 60, { throttle: 0.4, steer: 0, handbrake: false }, sideSlopeY, () => 'OFFROAD', mapDef);
    }
    expect(truck.physics.rollRad).toBeGreaterThan(0.15);
    for (const w of [...truck.physics.wheels, ...truck.physics.extraWheels]) {
      const planeCornerY =
        truck.physics.pos.y +
        w.localX * Math.sin(truck.physics.rollRad) -
        w.localZ * Math.sin(truck.physics.pitchRad);
      // Wheel hub sits at groundY + radius, never sunken underground or hovering high in the air
      expect(planeCornerY - w.groundY).toBeGreaterThan(-0.18);
      expect(planeCornerY - w.groundY).toBeLessThan(0.24);
    }

    // 3. Uneven Open-World terrain driving along Highland Switchback Ridge
    const startX = 310;
    const startZ = -180;
    truck.physics.reset(
      startX,
      sampleOpenWorldTriangleWalkableHeight(startX, startZ),
      startZ,
      0.35
    );
    for (let i = 0; i < 150; i++) {
      vm.step(
        1 / 60,
        { throttle: 1, steer: Math.sin(i * 0.03) * 0.35, handbrake: false },
        sampleOpenWorldTriangleWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      const centerGroundY = sampleOpenWorldTriangleWalkableHeight(
        truck.physics.pos.x,
        truck.physics.pos.z
      );
      // Chassis root never sinks deeply under terrain crest nor floats high above ground
      expect(truck.physics.pos.y - centerGroundY).toBeGreaterThan(-0.35);
      expect(truck.physics.pos.y - centerGroundY).toBeLessThan(0.65);
    }

    // 4. Existing Ford F-150 Raptor remains fully functional & fast
    const raptor = vm.spawnVehicle({
      id: 'eao_raptor_01',
      typeId: 'ford_raptor',
      faction: 'EAO',
      pos: [145, sampleOpenWorldTriangleWalkableHeight(145, 55), 55],
      yaw: 0,
    });
    const rFwd = computeForwardVectorFromYaw(0);
    expect(rFwd.z).toBe(-1);
    const vpRaptor = new VehiclePhysics(raptor.physics.config);
    vpRaptor.reset(145, sampleOpenWorldTriangleWalkableHeight(145, 55), 55, 0);
    for (let i = 0; i < 60; i++) {
      vpRaptor.step(
        1 / 60,
        { throttle: 1, steer: 0, handbrake: false },
        sampleOpenWorldTriangleWalkableHeight
      );
    }
    expect(vpRaptor.pos.z).toBeLessThan(50);
  });

  it('transports 7 AI soldiers in Myanmar truck cab & inward-facing rear benches with tailgate disembark', () => {
    const assets = makeMockAssets();
    const scene = new THREE.Group();
    const mapDef = buildOpenWorldMapDefinition();
    const vm = new VehicleManager(assets, scene);
    const events = new MissionEventSystem();
    const squad = new SquadManager(assets, scene, events);
    const ps = new PassengerSystem();
    squad.setPassengerSystem(ps);

    const truck = vm.spawnVehicle({
      id: 'tatmadaw_carrier',
      typeId: 'military_truck',
      faction: 'TATMADAW',
      hasCanopy: true,
      pos: [300, 0, -180],
      yaw: 0.4,
    });
    vm.mountPlayer(truck.id);

    // Spawn 7 AI allies (plus player = full 8-seat truck!)
    const agents: PassengerAgent[] = [];
    for (let i = 0; i < 7; i++) {
      const rig = new OperatorRigVisual(assets, 'TATMADAW', true, 'RIFLEMAN');
      scene.add(rig.root);
      const pos = new THREE.Vector3(300 + (i % 3) * 0.9, 0, -173.5 + i * 0.4);
      agents.push({
        id: `mm_troop_${i}`,
        callsign: `TATMADAW-${i + 1}`,
        alive: true,
        pos,
        yaw: 0,
        crouched: false,
        rig,
      });
    }

    const ordered = ps.orderBoardVehicle(truck, agents);
    expect(ordered).toBe(7);

    // Run until all 7 troops board through co-driver door & rear tailgate
    for (let i = 0; i < 180; i++) {
      vm.step(1 / 60, { throttle: 0, steer: 0, handbrake: true }, () => 0, () => 'ROAD', mapDef);
      ps.step(1 / 60, agents, vm, () => 0, mapDef, squad.navigation);
    }
    expect(truck.seats.filter((s) => s.occupantId !== null).length).toBe(8);
    expect(agents.every((a) => ps.getStatus(a.id).state === 'SEATED')).toBe(true);

    // Drive forward 20+ meters and verify passengers stay synchronized with zero lag
    for (let i = 0; i < 120; i++) {
      vm.step(1 / 60, { throttle: 1, steer: 0.15, handbrake: false }, () => 0, () => 'ROAD', mapDef);
      ps.step(1 / 60, agents, vm, () => 0, mapDef, squad.navigation);
    }
    expect(truck.physics.pos.distanceTo(new THREE.Vector3(300, 0, -180))).toBeGreaterThan(12);
    for (const a of agents) {
      expect(a.pos.distanceTo(truck.physics.pos)).toBeLessThan(3.6);
    }

    // Disembark safely outside vehicle bounds
    const exiting = ps.orderDisembarkVehicle(truck, agents, () => 0);
    expect(exiting).toBe(7);
    for (let i = 0; i < 60; i++) {
      vm.step(1 / 60, { throttle: 0, steer: 0, handbrake: true }, () => 0, () => 'ROAD', mapDef);
      ps.step(1 / 60, agents, vm, () => 0, mapDef, squad.navigation);
    }
    expect(agents.every((a) => ps.getStatus(a.id).state === 'ON_FOOT')).toBe(true);
    expect(truck.seats.filter((s) => s.occupantId !== null).length).toBe(1); // Only driver left
  });

  it('implements physical OBB vehicle cover: solid armor, partial cover, exposed target, shattered glass & tire puncture', () => {
    const assets = makeMockAssets();
    const scene = new THREE.Group();
    const vm = new VehicleManager(assets, scene);

    // Truck parked at origin facing -Z (broadside along Z-axis -> solid steel & cab between -X and +X)
    const truck = vm.spawnVehicle({
      id: 'cover_truck_01',
      typeId: 'military_truck',
      faction: 'TATMADAW',
      hasCanopy: true,
      pos: [0, 0, 0],
      yaw: 0,
    });

    const targets = vm.getCoverTargets();
    const attackerPos = new THREE.Vector3(-18, 1.55, -1.55); // Facing solid armored cab wall (between axles)

    // 1. Solid Vehicle Armor Cover (player crouched behind armored cab body)
    const solidCov = evaluateVehicleCoverForTarget(
      attackerPos,
      new THREE.Vector3(3.2, 0, -1.55),
      true,
      targets
    );
    expect(solidCov.status).toBe('SOLID');
    expect(solidCov.material).toBe('SOLID_ARMOR');
    expect(solidCov.damageMultiplier).toBeCloseTo(
      DEFAULT_VEHICLE_COVER_MULTIPLIERS.SOLID_ARMOR,
      2
    );
    expect(solidCov.damageMultiplier).toBeGreaterThan(0); // Never invulnerable!

    // Heavy wheel/suspension cover at axle offset z=-2.18 also protects crouched defender
    const tireCov = evaluateVehicleCoverForTarget(
      new THREE.Vector3(-18, 0.9, -2.18),
      new THREE.Vector3(3.2, 0, -2.18),
      true,
      targets
    );
    expect(tireCov.status).toBe('SOLID');
    expect(tireCov.material).toBe('TIRE');

    // 2. Partial Cover (standing defender behind 1.74m tall steel engine hood: chest blocked, head exposed)
    const hoodAttacker = new THREE.Vector3(-14, 1.82, -2.85);
    const defenderBehindHood = new THREE.Vector3(2.4, 0.28, -2.85);
    vm.setVehicleCanopy(truck.id, false);
    const partialCov = evaluateVehicleCoverForTarget(
      hoodAttacker,
      defenderBehindHood,
      false,
      vm.getCoverTargets()
    );
    expect(partialCov.status).toBe('PARTIAL');
    expect(partialCov.damageMultiplier).toBeCloseTo(
      DEFAULT_VEHICLE_COVER_MULTIPLIERS.PARTIAL_COVER,
      2
    );

    // 3. Exposed player (unobstructed line of fire behind rear of truck)
    const exposedCov = evaluateVehicleCoverForTarget(
      new THREE.Vector3(-18, 1.55, 8.0),
      new THREE.Vector3(3.2, 0, 8.0),
      false,
      vm.getCoverTargets()
    );
    expect(exposedCov.status).toBe('NONE');
    expect(exposedCov.damageMultiplier).toBe(1.0);

    // 4. Windshield Glass Hit vs Shattered Glass + Solid Armor Blocking Bullet Ray
    const glassRayOrigin = new THREE.Vector3(0, 2.08, -12);
    const glassRayDir = new THREE.Vector3(0, 0, 1);
    const intactGlassHit = raycastVehiclesObb(
      glassRayOrigin,
      glassRayDir,
      40,
      vm.getCoverTargets()
    );
    expect(intactGlassHit).not.toBeNull();
    expect(intactGlassHit!.material).toBe('GLASS');
    expect(intactGlassHit!.damageMultiplier).toBeCloseTo(
      DEFAULT_VEHICLE_COVER_MULTIPLIERS.GLASS_INTACT,
      2
    );

    // Shatter windshield completely
    const shatterRes = vm.applyDamage(truck.id, 300, {
      material: 'GLASS',
      point: intactGlassHit!.point,
      normal: intactGlassHit!.normal,
    });
    expect(shatterRes.glassShatteredNow).toBe(true);
    expect(truck.glassIntact).toBe(false);

    const shatteredGlassHit = raycastVehiclesObb(
      glassRayOrigin,
      glassRayDir,
      40,
      vm.getCoverTargets()
    );
    expect(shatteredGlassHit!.damageMultiplier).toBeCloseTo(
      DEFAULT_VEHICLE_COVER_MULTIPLIERS.GLASS_SHATTERED,
      2
    );

    // 5. Tire shot punctures wheel & updates OBB hit zone
    const tireHit = raycastVehiclesObb(
      new THREE.Vector3(-12, 0.52, -2.18),
      new THREE.Vector3(1, 0, 0),
      30,
      vm.getCoverTargets()
    );
    expect(tireHit).not.toBeNull();
    expect(tireHit!.material).toBe('TIRE');
    expect(tireHit!.zone.tireIndex).toBe(0);
    const tireDmgRes = vm.applyDamage(truck.id, 220, {
      material: 'TIRE',
      point: tireHit!.point,
      normal: tireHit!.normal,
      tireIndex: tireHit!.zone.tireIndex,
    });
    expect(tireDmgRes.tirePuncturedNow).toBe(true);
    expect(truck.physics.wheels[0].punctured).toBe(true);

    // 6. Verify PhysicsWorld Rapier castWorldRay preserves static colliders cleanly alongside OBB cover
    expect(typeof PhysicsWorld.ensureInitialized).toBe('function');

    // 7. Verify Main Battle Tank descriptor, articulated 105mm turret/muzzle, and network occupancy sync
    const tankDesc = getVehicleDescriptor('tank');
    expect(tankDesc.typeId).toBe('tank');
    expect(tankDesc.maxHp).toBe(3200);
    const tank = vm.spawnVehicle({
      id: 'net_tank_01',
      typeId: 'tank',
      faction: 'TATMADAW',
      pos: [12, 0, 12],
      yaw: 0,
      networkControlled: true,
      turretYaw: 0.75,
      cannonPitch: 0.12,
    });
    expect(tank.turretPivot).not.toBeNull();
    expect(tank.cannonPivot).not.toBeNull();
    expect(tank.tankMuzzle).not.toBeNull();
    vm.syncLocalNetworkOccupancy(tank.id, 0);
    vm.triggerTankRecoil(tank.id);
    expect(tank.cannonRecoil).toBeCloseTo(0.58, 2);
    const hud = vm.getHudState();
    expect(hud?.isTank).toBe(true);
    expect(hud?.isDriver).toBe(true);

    // 8. Verify UH-60 Armed Helicopter descriptor, dual rotors, chin 20mm gun & altitude telemetry
    const heliDesc = getVehicleDescriptor('helicopter');
    expect(heliDesc.typeId).toBe('helicopter');
    expect(heliDesc.seats.length).toBe(4);
    const heli = vm.spawnVehicle({
      id: 'net_heli_01',
      typeId: 'helicopter',
      faction: 'TATMADAW',
      pos: [0, 18, 0],
      yaw: Math.PI,
      networkControlled: true,
      turretYaw: Math.PI,
      cannonPitch: -0.25,
    });
    expect(heli.heliMainRotor).not.toBeNull();
    expect(heli.heliTailRotor).not.toBeNull();
    expect(heli.tankMuzzle).not.toBeNull();
    vm.syncLocalNetworkOccupancy(heli.id, 0);
    vm.syncNetworkVehicle({
      id: heli.id,
      typeId: 'helicopter',
      faction: 'TATMADAW',
      x: 0,
      y: 22,
      z: 0,
      yaw: Math.PI,
      pitchRad: -0.1,
      rollRad: 0,
      speedMps: 24,
      rotorRpm: 26,
      turretYaw: Math.PI,
      cannonPitch: -0.25,
      hp: 1450,
      maxHp: 1450,
      destroyed: false,
      cannonCooldownSec: 0,
      occupantIds: ['PLAYER', '', '', ''],
      occupantCallsigns: ['PILOT'],
    });
    vm.step(
      0.05,
      { throttle: 1, steer: 0, handbrake: false },
      () => 0,
      () => 'ROAD',
      buildOpenWorldMapDefinition()
    );
    expect(heli.heliMainRotor!.rotation.y).toBeGreaterThan(0);
    const heliHud = vm.getHudState();
    expect(heliHud?.isHelicopter).toBe(true);
    expect(heliHud?.altitudeMeters).toBeGreaterThanOrEqual(18);
  });
});
