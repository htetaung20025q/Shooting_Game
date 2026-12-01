import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  LANDMARKS,
  sampleMainRoadZ,
  sampleRiverCenterX,
  sampleWalkableSurfaceHeight,
} from '../map/TerrainHeightfield';
import { ConvoyController } from '../mission/ConvoyController';
import { MissionEventSystem } from '../mission/MissionEventSystem';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { VehicleManager } from '../vehicle/VehicleManager';
import {
  computeForwardVectorFromYaw,
  computeRightVectorFromYaw,
  computeYawFromDirection,
  FORD_RAPTOR_PHYSICS_CONFIG,
  VehiclePhysics,
} from '../vehicle/VehiclePhysics';

describe('Phase 1: Vehicle Forward Axis Bug Fix & 4-Wheel VehiclePhysics', () => {
  it('aligns local -Z vehicle forward axis with movement headings in Three.js Y-up space', () => {
    const headings: ReadonlyArray<readonly [number, number]> = [
      [0, -1], // North (-Z)
      [1, 0],  // East (+X)
      [0, 1],  // South (+Z)
      [-1, 0], // West (-X)
      [-3, 2], // Diagonal SW
    ];

    for (const [dx, dz] of headings) {
      const yaw = computeYawFromDirection(dx, dz);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      const localNose = new THREE.Vector3(0, 0, -1).applyQuaternion(q).normalize();
      const targetDir = new THREE.Vector3(dx, 0, dz).normalize();
      expect(localNose.dot(targetDir)).toBeGreaterThan(0.9999);

      const fwd = computeForwardVectorFromYaw(yaw);
      const right = computeRightVectorFromYaw(yaw);
      expect(fwd.dot(targetDir)).toBeGreaterThan(0.9999);
      expect(right.dot(fwd)).toBeCloseTo(0, 5);
    }
  });

  it('fixes ConvoyController so trucks and APCs drive forward (-Z nose first) instead of backward', () => {
    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    const root = new THREE.Group();
    const events = new MissionEventSystem();
    const convoy = new ConvoyController(assets, root, events);

    convoy.spawnConvoy([
      {
        id: 'test_convoy_truck',
        kind: 'TRUCK',
        callsign: 'CONVOY-01',
        maxHp: 150,
        speedMps: 5.0,
        startDelaySec: 0,
        waypoints: [
          [40, sampleMainRoadZ(40)],
          [10, sampleMainRoadZ(10)],
          [-20, sampleMainRoadZ(-20)],
        ],
      },
    ]);

    const truck = convoy.vehicles[0];
    const startPos = truck.pos.clone();
    for (let i = 0; i < 30; i++) {
      convoy.update(0.1, (i + 1) * 0.1);
    }

    const moveVec = truck.pos.clone().sub(startPos);
    moveVec.y = 0;
    expect(moveVec.length()).toBeGreaterThan(10);
    moveVec.normalize();

    // Transform local -Z front bumper vector by the Three.js mesh quaternion
    truck.group.updateMatrixWorld(true);
    const localFront = new THREE.Vector3(0, 0, -1).applyQuaternion(truck.group.quaternion);
    localFront.y = 0;
    localFront.normalize();

    expect(localFront.dot(moveVec)).toBeGreaterThan(0.97);
  });

  it('accelerates forward on W (+throttle), reverses on S (-throttle), and spins wheels in correct sign', () => {
    const vp = new VehiclePhysics(FORD_RAPTOR_PHYSICS_CONFIG);
    vp.reset(0, 0, 0, 0); // Facing -Z (North)

    // 1. Hold W (throttle = +1): vehicle must travel toward -Z, enter Gear D, and rotate wheels negatively around +X
    for (let i = 0; i < 60; i++) {
      vp.step(1 / 60, { throttle: 1, steer: 0, handbrake: false }, () => 0);
    }
    expect(vp.forwardSpeedMps).toBeGreaterThan(8.0);
    expect(vp.gear).toBe('D');
    expect(vp.pos.z).toBeLessThan(-3.0);
    expect(vp.wheelSpinRad).toBeLessThan(-5.0);

    // Verify wheel rotation moves top of tire forward (-Z) when wheelSpinRad is negative around +X
    const wheelTopAfterForward = new THREE.Vector3(0, 1, 0).applyAxisAngle(
      new THREE.Vector3(1, 0, 0),
      -0.25
    );
    expect(wheelTopAfterForward.z).toBeLessThan(0);

    // 2. Hold S (throttle = -1): must first brake forward speed, then accelerate backward (+Z) in Gear R
    for (let i = 0; i < 150; i++) {
      vp.step(1 / 60, { throttle: -1, steer: 0, handbrake: false }, () => 0);
    }
    expect(vp.forwardSpeedMps).toBeLessThan(-4.0);
    expect(vp.gear).toBe('R');

    const prevZ = vp.pos.z;
    const prevSpin = vp.wheelSpinRad;
    for (let i = 0; i < 30; i++) {
      vp.step(1 / 60, { throttle: -1, steer: 0, handbrake: false }, () => 0);
    }
    expect(vp.pos.z).toBeGreaterThan(prevZ);
    expect(vp.wheelSpinRad).toBeGreaterThan(prevSpin);
  });

  it('steers Left on A (+steer) and Right on D (-steer), matching Three.js camera yaw convention', () => {
    // Steer Left (A => steer = +1) while moving forward from -Z turns toward -X (increasing yaw)
    const leftTruck = new VehiclePhysics();
    leftTruck.reset(0, 0, 0, 0);
    for (let i = 0; i < 90; i++) {
      leftTruck.step(1 / 60, { throttle: 1, steer: 1, handbrake: false }, () => 0);
    }
    expect(leftTruck.steerAngleRad).toBeGreaterThan(0.15);
    expect(leftTruck.yaw).toBeGreaterThan(0.2);
    expect(leftTruck.pos.x).toBeLessThan(-1.0);

    // Steer Right (D => steer = -1) while moving forward from -Z turns toward +X (decreasing yaw)
    const rightTruck = new VehiclePhysics();
    rightTruck.reset(0, 0, 0, 0);
    for (let i = 0; i < 90; i++) {
      rightTruck.step(1 / 60, { throttle: 1, steer: -1, handbrake: false }, () => 0);
    }
    expect(rightTruck.steerAngleRad).toBeLessThan(-0.15);
    expect(rightTruck.yaw).toBeLessThan(-0.2);
    expect(rightTruck.pos.x).toBeGreaterThan(1.0);
  });

  it('drives across uneven Sector Zero roads and off-road hills with valid 4-wheel suspension', () => {
    const vp = new VehiclePhysics();
    const startX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z) - 24;
    const startZ = LANDMARKS.SOUTH_BRIDGE_Z;
    const roadClassifier = (x: number, z: number) =>
      Math.abs(z - sampleMainRoadZ(x)) < 4.5 ? 'ROAD' : 'OFFROAD';

    // Face East (+X) along the South Bridge road -> yaw = atan2(-1, 0) = -PI/2
    vp.reset(startX, sampleWalkableSurfaceHeight(startX, startZ), startZ, computeYawFromDirection(1, 0));

    let sawRoad = false;
    let sawOffroad = false;
    for (let i = 0; i < 240; i++) {
      // Gently steer off road partway through
      const steer = i > 130 ? 0.65 : 0;
      vp.step(1 / 60, { throttle: 1, steer, handbrake: false }, sampleWalkableSurfaceHeight, roadClassifier);
      if (vp.surface === 'ROAD') sawRoad = true;
      if (vp.surface === 'OFFROAD') sawOffroad = true;
    }

    expect(sawRoad).toBe(true);
    expect(sawOffroad).toBe(true);
    expect(Number.isFinite(vp.pos.y)).toBe(true);
    expect(Number.isFinite(vp.pitchRad)).toBe(true);
    expect(Number.isFinite(vp.rollRad)).toBe(true);
    expect(vp.groundedWheels).toBe(4);
    for (const w of vp.wheels) {
      expect(w.compression).toBeGreaterThanOrEqual(0);
      expect(w.compression).toBeLessThanOrEqual(1);
    }
  });

  it('spawns unified single-cannon MBT tank rig and prevents tank mesh overlap during optic zoom', () => {
    const sceneRoot = new THREE.Group();
    const vm = new VehicleManager(new AssetRegistry(), sceneRoot);
    const tank = vm.spawnVehicle({
      id: 'test_mbt',
      typeId: 'tank',
      faction: 'TATMADAW',
      pos: [0, 0, 0],
      yaw: 0,
    });

    // Verify single unified turret/cannon rig with zero duplicate APC hull/cannon
    let turretCount = 0;
    let barrelCount = 0;
    let muzzleCount = 0;
    let apcNodeCount = 0;
    tank.root.traverse((obj) => {
      if (obj.name === 'Turret_Pivot') turretCount += 1;
      if (obj.name === 'Cannon_Barrel') barrelCount += 1;
      if (obj.name === 'Tank_Muzzle') muzzleCount += 1;
      if (obj.name === 'APC_Root') apcNodeCount += 1;
    });
    expect(turretCount).toBe(1);
    expect(barrelCount).toBe(1);
    expect(muzzleCount).toBe(1);
    expect(apcNodeCount).toBe(0);

    // Mount driver and test gunner optic scope camera (zero overlap + self-tank hidden)
    vm.mountPlayer(tank.id, 'PLAYER', 0);
    const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
    vm.updateCamera(1 / 60, cam, 0, 0, 0.002, 75, () => 0, true);
    expect(tank.root.visible).toBe(false);
    expect(vm.getHudState(true)?.isOpticZoom).toBe(true);
    // Camera mounted cleanly ahead of turret along -Z sight line
    expect(cam.position.z).toBeLessThan(-1.5);

    // Releasing optic zoom restores tank visibility cleanly in CHASE view
    vm.updateCamera(1 / 60, cam, 0, 0, 0.002, 75, () => 0, false);
    expect(tank.root.visible).toBe(true);
    expect(vm.getHudState(false)?.isOpticZoom).toBe(false);

    // Helicopter gunner optic hides self-fuselage so downward aiming is never blocked by black cabin
    const heli = vm.spawnVehicle({
      id: 'test_heli',
      typeId: 'helicopter',
      faction: 'EAO',
      pos: [0, 30, 0],
      yaw: 0,
    });
    vm.mountPlayer(heli.id, 'PLAYER', 0);
    vm.updateCamera(1 / 60, cam, 0, 260, 0.002, 75, () => 0, true);
    expect(heli.root.visible).toBe(false);
    expect(vm.getHudState(true)?.isOpticZoom).toBe(true);
    expect(vm.getNetworkTurretAim().pitch).toBeLessThan(-0.3);

    vm.updateCamera(1 / 60, cam, 0, 0, 0.002, 75, () => 0, false);
    expect(heli.root.visible).toBe(true);
    expect(vm.getHudState(false)?.isOpticZoom).toBe(false);
  });
});
