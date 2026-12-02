import * as THREE from 'three';
import type { VehicleCameraMode, VehicleTypeId } from '../../contracts/game.contracts';
import type { TacticalMapDefinition } from '../map/MapTypes';
import type { AudioManager } from '../audio/AudioManager';
import { VehicleAudioSynth } from '../audio/VehicleAudioSynth';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import {
  getVehicleDescriptor,
  type VehicleCoverMaterialKind,
  type VehicleDoorName,
  type VehicleFactionAffinity,
  type VehicleSeatRole,
} from './VehicleConfig';
import {
  type CoverVehicleTarget,
  raycastVehiclesObb,
  type VehicleObbRayHit,
} from './VehicleCoverSystem';
import { VehicleEffectsPool } from './VehicleEffectsPool';
import {
  computeRightVectorFromYaw,
  type ObstacleCollisionResolver,
  type SurfaceClassifier,
  type TerrainHeightSampler,
  VehiclePhysics,
  type VehicleControlInput,
  type VehicleGear,
  type VehiclePhysicsConfig,
  type VehicleSurfaceKind,
  type VehicleWheelRuntime,
} from './VehiclePhysics';

export type { VehicleSeatRole } from './VehicleConfig';

export interface VehicleSeatSlot {
  readonly index: number;
  readonly role: VehicleSeatRole;
  readonly doorName: VehicleDoorName | null;
  readonly localOffset: readonly [number, number, number];
  readonly seatYawOffset: number;
  readonly isBedSeat: boolean;
  readonly anchor: THREE.Object3D;
  occupantId: string | null;
}

export interface DrivableVehicleSpawnSpec {
  readonly id: string;
  readonly typeId: VehicleTypeId;
  readonly pos: readonly [number, number, number];
  readonly yaw: number;
  readonly displayName?: string;
  readonly faction?: VehicleFactionAffinity;
  readonly hasCanopy?: boolean;
  readonly convoyRole?: 'PLAYER_LEAD' | 'AI_ESCORT';
  readonly convoyOrderIndex?: number;
  readonly networkControlled?: boolean;
  readonly turretYaw?: number;
  readonly cannonPitch?: number;
}

export interface DrivableVehicleRuntime {
  readonly id: string;
  readonly typeId: VehicleTypeId;
  readonly displayName: string;
  readonly faction: VehicleFactionAffinity;
  readonly convoyRole: 'PLAYER_LEAD' | 'AI_ESCORT';
  readonly convoyOrderIndex: number;
  convoyFollowEnabled: boolean;
  convoyHaltedForBoarding: boolean;
  hasCanopy: boolean;
  readonly physics: VehiclePhysics;
  readonly root: THREE.Group;
  readonly chassisNode: THREE.Object3D;
  readonly steerFL: THREE.Object3D | null;
  readonly steerFR: THREE.Object3D | null;
  readonly wheelFL: THREE.Object3D | null;
  readonly wheelFR: THREE.Object3D | null;
  readonly wheelML: THREE.Object3D | null;
  readonly wheelMR: THREE.Object3D | null;
  readonly wheelRL: THREE.Object3D | null;
  readonly wheelRR: THREE.Object3D | null;
  readonly doors: Readonly<Record<VehicleDoorName, THREE.Object3D | null>>;
  readonly doorOpenTarget: Record<VehicleDoorName, number>;
  readonly canopyNode: THREE.Object3D | null;
  readonly glassNodes: readonly THREE.Object3D[];
  readonly taillightMats: readonly THREE.MeshStandardMaterial[];
  readonly seats: readonly VehicleSeatSlot[];
  readonly cannonPivot: THREE.Object3D | null;
  readonly cannonBarrel: THREE.Object3D | null;
  readonly turretPivot: THREE.Object3D | null;
  readonly tankMuzzle: THREE.Object3D | null;
  readonly heliMainRotor: THREE.Object3D | null;
  readonly heliTailRotor: THREE.Object3D | null;
  rotorRpm: number;
  netTargetRotorRpm: number;
  altitudeMeters: number;
  turretYaw: number;
  cannonPitch: number;
  cannonRecoil: number;
  cannonCooldownSec: number;
  networkControlled: boolean;
  occupantCallsigns: string[];
  netTargetX: number;
  netTargetY: number;
  netTargetZ: number;
  netTargetYaw: number;
  netTargetPitch: number;
  netTargetRoll: number;
  netTargetSpeedMps: number;
  netTargetTurretYaw: number;
  netTargetCannonPitch: number;
  hp: number;
  maxHp: number;
  glassHp: number;
  readonly maxGlassHp: number;
  glassIntact: boolean;
  readonly tireHp: number[];
  readonly maxTireHp: number;
  destroyed: boolean;
  smokeTimer: number;
  exhaustTimer: number;
}

export interface VehicleTelemetryReport {
  readonly vehicleId: string;
  readonly typeId: VehicleTypeId;
  readonly displayName: string;
  readonly faction: VehicleFactionAffinity;
  readonly hp: number;
  readonly maxHp: number;
  readonly speedKmh: number;
  readonly gear: VehicleGear;
  readonly surface: VehicleSurfaceKind;
  readonly rpmPct: number;
  readonly cameraMode: VehicleCameraMode;
  readonly occupiedSeats: number;
  readonly totalSeats: number;
  readonly seatIndex: number;
  readonly seatRole: string;
  readonly isDriver: boolean;
  readonly isTank: boolean;
  readonly isHelicopter: boolean;
  readonly isOpticZoom: boolean;
  readonly altitudeMeters: number;
  readonly cannonCooldownSec: number;
  readonly cannonReadyPct: number;
  readonly occupantCallsigns: readonly string[];
  readonly intactTires: number;
  readonly totalTires: number;
  readonly glassIntact: boolean;
  readonly hasCanopy: boolean;
  readonly convoyCount: number;
  readonly convoyRole: 'PLAYER_LEAD' | 'AI_ESCORT';
  readonly convoySeatedAllies: number;
  readonly convoyTotalAllies: number;
}

export interface VehicleRayHit {
  readonly vehicle: DrivableVehicleRuntime;
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly normal?: THREE.Vector3;
  readonly material?: VehicleCoverMaterialKind;
  readonly tireIndex?: number;
}

function buildFallbackVehicleRig(cfg: VehiclePhysicsConfig, isTruck: boolean): THREE.Group {
  const root = new THREE.Group();
  root.name = isTruck ? 'Truck_Root' : 'Raptor_Root';

  const chassis = new THREE.Group();
  chassis.name = isTruck ? 'Truck_Chassis' : 'Raptor_Chassis';
  const bodyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.hullHalfExtents[0] * 1.85, 0.9, cfg.hullHalfExtents[2] * 1.9),
    new THREE.MeshStandardMaterial({
      color: isTruck ? 0x364428 : 0x6f756a,
      roughness: 0.55,
      metalness: 0.3,
    })
  );
  bodyMesh.position.y = isTruck ? 1.35 : 0.98;
  chassis.add(bodyMesh);

  const doorSpecs: ReadonlyArray<readonly [VehicleDoorName, number, number]> = isTruck
    ? [
        ['Door_FL', -1.13, -2.2],
        ['Door_FR', 1.13, -2.2],
        ['Tailgate', 0, 3.16],
      ]
    : [
        ['Door_FL', -1.03, -1.24],
        ['Door_FR', 1.03, -1.24],
        ['Door_RL', -1.03, -0.32],
        ['Door_RR', 1.03, -0.32],
      ];
  for (const [name, dx, dz] of doorSpecs) {
    const door = new THREE.Group();
    door.name = name;
    door.position.set(dx, 1.06, dz);
    chassis.add(door);
  }
  root.add(chassis);

  const halfT = cfg.trackWidthMeters * 0.5;
  const halfB = cfg.wheelbaseMeters * 0.5;
  const r = cfg.wheelRadiusMeters;
  const wheelGeo = new THREE.CylinderGeometry(r, r, 0.34, 16);
  wheelGeo.rotateZ(Math.PI * 0.5);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x181a1c, roughness: 0.88 });

  const makeWheel = (name: string): THREE.Group => {
    const w = new THREE.Group();
    w.name = name;
    w.add(new THREE.Mesh(wheelGeo, wheelMat));
    return w;
  };

  const steerFL = new THREE.Group();
  steerFL.name = 'Steer_FL';
  steerFL.position.set(-halfT, r, -halfB);
  steerFL.add(makeWheel('Wheel_FL'));

  const steerFR = new THREE.Group();
  steerFR.name = 'Steer_FR';
  steerFR.position.set(halfT, r, -halfB);
  steerFR.add(makeWheel('Wheel_FR'));

  if (cfg.midAxleLocalZ !== undefined) {
    const wheelML = makeWheel('Wheel_ML');
    wheelML.position.set(-halfT, r, cfg.midAxleLocalZ);
    const wheelMR = makeWheel('Wheel_MR');
    wheelMR.position.set(halfT, r, cfg.midAxleLocalZ);
    root.add(wheelML, wheelMR);
  }

  const wheelRL = makeWheel('Wheel_RL');
  wheelRL.position.set(-halfT, r, halfB);
  const wheelRR = makeWheel('Wheel_RR');
  wheelRR.position.set(halfT, r, halfB);

  root.add(steerFL, steerFR, wheelRL, wheelRR);
  return root;
}

function buildTankRig(faction: VehicleFactionAffinity): {
  readonly root: THREE.Group;
  readonly chassis: THREE.Group;
  readonly turretPivot: THREE.Group;
  readonly cannonPivot: THREE.Group;
  readonly cannonBarrel: THREE.Group;
  readonly tankMuzzle: THREE.Object3D;
} {
  const root = new THREE.Group();
  root.name = 'Tank_Root';

  const hullColor = faction === 'EAO' ? 0x2f412c : 0x424d34;
  const turretColor = faction === 'EAO' ? 0x293826 : 0x3b462e;

  const hullMat = new THREE.MeshStandardMaterial({
    color: hullColor,
    roughness: 0.58,
    metalness: 0.42,
  });
  const turretMat = new THREE.MeshStandardMaterial({
    color: turretColor,
    roughness: 0.54,
    metalness: 0.45,
  });
  const eraMat = new THREE.MeshStandardMaterial({
    color: faction === 'EAO' ? 0x243020 : 0x323b28,
    roughness: 0.62,
    metalness: 0.38,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x202420,
    roughness: 0.68,
    metalness: 0.54,
  });
  const trackMat = new THREE.MeshStandardMaterial({
    color: 0x161816,
    roughness: 0.88,
    metalness: 0.28,
  });
  const opticGlassMat = new THREE.MeshStandardMaterial({
    color: 0x4ea87a,
    emissive: 0x123824,
    emissiveIntensity: 0.45,
    roughness: 0.14,
    metalness: 0.35,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffe8b0,
    emissive: 0xffd27a,
    emissiveIntensity: 0.8,
    roughness: 0.25,
    metalness: 0.1,
  });

  const chassis = new THREE.Group();
  chassis.name = 'Truck_Chassis';
  root.add(chassis);

  // 1. Armored Lower & Upper Main Battle Tank Hull (single unified hull, zero duplicate APC turret)
  const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.72, 5.95), hullMat);
  lowerHull.position.set(0, 0.72, 0.08);
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  chassis.add(lowerHull);

  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.42, 5.45), hullMat);
  upperDeck.position.set(0, 1.24, 0.16);
  upperDeck.castShadow = true;
  upperDeck.receiveShadow = true;
  chassis.add(upperDeck);

  // Heavy sloped front glacis plate + lower chin armor
  const frontGlacis = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.26, 1.42), hullMat);
  frontGlacis.position.set(0, 1.06, -2.86);
  frontGlacis.rotation.x = 0.44;
  frontGlacis.castShadow = true;
  frontGlacis.receiveShadow = true;
  chassis.add(frontGlacis);

  const lowerGlacis = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.48, 0.65), trimMat);
  lowerGlacis.position.set(0, 0.56, -3.12);
  lowerGlacis.rotation.x = -0.42;
  chassis.add(lowerGlacis);

  // Front glacis ERA reactive armor bricks
  for (let i = -2; i <= 2; i++) {
    const brick = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.36), eraMat);
    brick.position.set(i * 0.47, 1.15, -2.92);
    brick.rotation.x = 0.44;
    chassis.add(brick);
  }

  // Driver periscope hood & dual armored headlights
  const driverHood = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.42), trimMat);
  driverHood.position.set(-0.56, 1.48, -2.18);
  chassis.add(driverHood);
  const driverSlit = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.06), opticGlassMat);
  driverSlit.position.set(-0.56, 1.5, -2.38);
  chassis.add(driverSlit);

  for (const sx of [-1.05, 1.05]) {
    const lampGuard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.22), trimMat);
    lampGuard.position.set(sx, 1.38, -2.98);
    chassis.add(lampGuard);
    const lampLens = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.05), headlightMat);
    lampLens.position.set(sx, 1.38, -3.09);
    chassis.add(lampLens);
  }

  // Rear engine deck cooling louvers, dual exhausts & external fuel drums
  for (let i = 0; i < 4; i++) {
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.06, 0.24), trimMat);
    grille.position.set(0, 1.47, 1.55 + i * 0.34);
    chassis.add(grille);
  }
  const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.82, 0.24), hullMat);
  rearPlate.position.set(0, 0.98, 2.98);
  chassis.add(rearPlate);

  const drumGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.92, 12);
  drumGeo.rotateZ(Math.PI * 0.5);
  for (const sx of [-0.66, 0.66]) {
    const drum = new THREE.Mesh(drumGeo, eraMat);
    drum.position.set(sx, 1.18, 3.22);
    drum.castShadow = true;
    chassis.add(drum);
  }

  // 2. Heavy Track Sponsons, Continuous Track Belts, Road Wheels & ERA Side Skirts
  const roadWheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.42, 14);
  roadWheelGeo.rotateZ(Math.PI * 0.5);
  const wheelHubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.45, 10);
  wheelHubGeo.rotateZ(Math.PI * 0.5);

  const wheelSlots: Array<{ name: string; z: number }> = [
    { name: 'Wheel_FL', z: -2.2 },
    { name: 'Wheel_ML', z: -0.45 },
    { name: 'Wheel_RL', z: 1.3 },
  ];

  for (const side of [-1, 1] as const) {
    const tx = side * 1.26;
    // Continuous track upper & lower runs + front/rear sloped ends
    const trackTop = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 5.55), trackMat);
    trackTop.position.set(tx, 0.92, 0.02);
    chassis.add(trackTop);

    const trackBottom = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 4.95), trackMat);
    trackBottom.position.set(tx, 0.08, 0.05);
    chassis.add(trackBottom);

    const trackFront = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.96), trackMat);
    trackFront.position.set(tx, 0.48, -2.74);
    trackFront.rotation.x = 0.76;
    chassis.add(trackFront);

    const trackRear = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.92), trackMat);
    trackRear.position.set(tx, 0.48, 2.74);
    trackRear.rotation.x = -0.76;
    chassis.add(trackRear);

    // Armored side skirt + segmented ERA armor plates
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 6.2), hullMat);
    fender.position.set(tx, 1.12, 0.02);
    fender.castShadow = true;
    chassis.add(fender);

    for (let s = 0; s < 6; s++) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.48, 0.92), eraMat);
      skirt.position.set(side * 1.56, 0.86, -2.42 + s * 0.98);
      skirt.castShadow = true;
      skirt.receiveShadow = true;
      chassis.add(skirt);
    }

    // 6 Road wheels per side (front/mid/rear wired to wheelSpinRad animation names)
    const wheelZPositions = [-2.2, -1.32, -0.45, 0.42, 1.3, 2.18];
    wheelZPositions.forEach((wz, idx) => {
      const wg = new THREE.Group();
      const sideChar = side < 0 ? 'L' : 'R';
      if (idx === 0) wg.name = `Wheel_F${sideChar}`;
      else if (idx === 2) wg.name = `Wheel_M${sideChar}`;
      else if (idx === 4) wg.name = `Wheel_R${sideChar}`;
      wg.position.set(tx, 0.44, wz);
      const tire = new THREE.Mesh(roadWheelGeo, trackMat);
      const hub = new THREE.Mesh(wheelHubGeo, hullMat);
      wg.add(tire, hub);
      root.add(wg);
    });
  }
  void wheelSlots;

  // 3. Single Enhanced 105mm Composite MBT Turret (360° independent rotation)
  const turretPivot = new THREE.Group();
  turretPivot.name = 'Turret_Pivot';
  turretPivot.position.set(0, 1.46, 0.08);
  chassis.add(turretPivot);

  const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.18, 0.18, 20), trimMat);
  turretRing.position.set(0, 0.08, 0);
  turretPivot.add(turretRing);

  // Low-profile sloped composite turret core
  const turretCore = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.62, 2.38), turretMat);
  turretCore.position.set(0, 0.42, 0.06);
  turretCore.castShadow = true;
  turretCore.receiveShadow = true;
  turretPivot.add(turretCore);

  // Angled composite wedge cheeks (modern MBT arrowhead profile)
  for (const side of [-1, 1] as const) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.54, 1.18), turretMat);
    cheek.position.set(side * 0.68, 0.38, -1.12);
    cheek.rotation.y = side * -0.42;
    cheek.rotation.x = 0.16;
    cheek.castShadow = true;
    cheek.receiveShadow = true;
    turretPivot.add(cheek);

    // Turret cheek ERA blocks
    const cheekEra = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.32, 0.14), eraMat);
    cheekEra.position.set(side * 0.74, 0.4, -1.62);
    cheekEra.rotation.y = side * -0.42;
    turretPivot.add(cheekEra);

    // Side turret stowage armor boxes
    const sideBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 1.72), eraMat);
    sideBox.position.set(side * 1.08, 0.42, 0.32);
    sideBox.castShadow = true;
    turretPivot.add(sideBox);

    // 4-barrel smoke grenade discharger pod
    const smokeBase = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.36), trimMat);
    smokeBase.position.set(side * 1.06, 0.56, -0.78);
    smokeBase.rotation.y = side * -0.35;
    turretPivot.add(smokeBase);
    for (let t = 0; t < 3; t++) {
      const tubeGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.28, 8);
      tubeGeo.rotateX(Math.PI * 0.35);
      const tube = new THREE.Mesh(tubeGeo, trimMat);
      tube.position.set(side * (1.12 + t * 0.02), 0.66, -0.9 - t * 0.08);
      tube.rotation.y = side * -0.35;
      turretPivot.add(tube);
    }
  }

  // Rear ammunition bustle & slatted stowage cage
  const bustle = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.52, 0.96), turretMat);
  bustle.position.set(0, 0.46, 1.56);
  bustle.castShadow = true;
  turretPivot.add(bustle);

  const bustleRack = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.36, 0.42), trimMat);
  bustleRack.position.set(0, 0.48, 2.18);
  turretPivot.add(bustleRack);

  // Commander's cupola hatch (right) + Gunner's primary thermal sight housing (left)
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.24, 14), trimMat);
  cupola.position.set(0.46, 0.82, 0.28);
  turretPivot.add(cupola);
  const hatchLid = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.06, 14), turretMat);
  hatchLid.position.set(0.46, 0.95, 0.28);
  turretPivot.add(hatchLid);

  const thermalHousing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.48), trimMat);
  thermalHousing.position.set(-0.52, 0.84, -0.58);
  turretPivot.add(thermalHousing);
  const thermalLens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.06), opticGlassMat);
  thermalLens.position.set(-0.52, 0.84, -0.83);
  turretPivot.add(thermalLens);

  // Twin flexible radio whip antennas
  for (const sx of [-0.72, 0.72]) {
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 1.75, 6), trimMat);
    ant.position.set(sx, 1.52, 1.78);
    ant.rotation.x = 0.12;
    turretPivot.add(ant);
  }

  // 4. Single 105mm M68 Rifled Main Cannon with Mantlet, Bore Evacuator & Muzzle Brake
  const cannonPivot = new THREE.Group();
  cannonPivot.name = 'Cannon_Pivot';
  cannonPivot.position.set(0, 0.4, -1.32);
  turretPivot.add(cannonPivot);

  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 0.56), trimMat);
  mantlet.castShadow = true;
  cannonPivot.add(mantlet);

  // Flush coaxial 7.62mm MG port inside right mantlet cheek
  const coaxGeo = new THREE.CylinderGeometry(0.022, 0.025, 0.42, 8);
  coaxGeo.rotateX(Math.PI * 0.5);
  const coaxBarrel = new THREE.Mesh(coaxGeo, trimMat);
  coaxBarrel.position.set(0.24, 0.04, -0.44);
  cannonPivot.add(coaxBarrel);

  const cannonBarrel = new THREE.Group();
  cannonBarrel.name = 'Cannon_Barrel';
  cannonPivot.add(cannonBarrel);

  // Reinforced gun breech collar
  const collarGeo = new THREE.CylinderGeometry(0.155, 0.175, 0.65, 14);
  collarGeo.rotateX(Math.PI * 0.5);
  const collarMesh = new THREE.Mesh(collarGeo, trimMat);
  collarMesh.position.set(0, 0, -0.48);
  cannonBarrel.add(collarMesh);

  // Main 105mm tapered cannon tube
  const tubeGeo = new THREE.CylinderGeometry(0.095, 0.128, 3.72, 14);
  tubeGeo.rotateX(Math.PI * 0.5);
  const tubeMesh = new THREE.Mesh(tubeGeo, turretMat);
  tubeMesh.position.set(0, 0, -2.14);
  tubeMesh.castShadow = true;
  cannonBarrel.add(tubeMesh);

  // Cylindrical bore evacuator (fume extractor)
  const evacGeo = new THREE.CylinderGeometry(0.168, 0.168, 0.68, 14);
  evacGeo.rotateX(Math.PI * 0.5);
  const evacMesh = new THREE.Mesh(evacGeo, eraMat);
  evacMesh.position.set(0, 0, -1.96);
  evacMesh.castShadow = true;
  cannonBarrel.add(evacMesh);

  // Muzzle brake + top muzzle reference sensor
  const brakeGeo = new THREE.CylinderGeometry(0.145, 0.125, 0.34, 14);
  brakeGeo.rotateX(Math.PI * 0.5);
  const brakeMesh = new THREE.Mesh(brakeGeo, trimMat);
  brakeMesh.position.set(0, 0, -4.02);
  cannonBarrel.add(brakeMesh);

  const mrsNub = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.09, 0.08), trimMat);
  mrsNub.position.set(0, 0.14, -3.96);
  cannonBarrel.add(mrsNub);

  const tankMuzzle = new THREE.Object3D();
  tankMuzzle.name = 'Tank_Muzzle';
  tankMuzzle.position.set(0, 0, -4.22);
  cannonBarrel.add(tankMuzzle);

  return { root, chassis, turretPivot, cannonPivot, cannonBarrel, tankMuzzle };
}

function buildHelicopterRig(): {
  readonly root: THREE.Group;
  readonly mainRotor: THREE.Group;
  readonly tailRotor: THREE.Group;
  readonly chinGun: THREE.Group;
  readonly heliMuzzle: THREE.Object3D;
} {
  const root = new THREE.Group();
  root.name = 'Helicopter_Root';

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x333f2e,
    roughness: 0.52,
    metalness: 0.44,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e2220,
    roughness: 0.65,
    metalness: 0.55,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x6ea6b8,
    roughness: 0.14,
    metalness: 0.3,
    transparent: true,
    opacity: 0.62,
  });

  const chassis = new THREE.Group();
  chassis.name = 'Truck_Chassis';
  root.add(chassis);

  // Main streamlined cabin fuselage
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.38, 4.65), hullMat);
  cabin.position.set(0, 1.48, -0.35);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  chassis.add(cabin);

  // Nose & glazed pilot cockpit canopy
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.85, 1.35), hullMat);
  nose.position.set(0, 1.25, -3.05);
  nose.rotation.x = 0.25;
  chassis.add(nose);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.72, 1.45), glassMat);
  canopy.position.set(0, 1.88, -2.55);
  canopy.rotation.x = 0.46;
  chassis.add(canopy);

  // Overhead twin turbine housing
  const turbine = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.56, 2.75), trimMat);
  turbine.position.set(0, 2.42, -0.15);
  chassis.add(turbine);

  // Stub weapon wings & rocket/gun pods
  const stubWing = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.2, 0.92), hullMat);
  stubWing.position.set(0, 1.55, -0.3);
  chassis.add(stubWing);
  for (const sx of [-1.95, 1.95]) {
    const podGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.55, 10);
    podGeo.rotateX(Math.PI * 0.5);
    const pod = new THREE.Mesh(podGeo, trimMat);
    pod.position.set(sx, 1.38, -0.55);
    chassis.add(pod);
  }

  // Landing Skids
  const skidGeo = new THREE.CylinderGeometry(0.06, 0.06, 4.4, 8);
  skidGeo.rotateX(Math.PI * 0.5);
  for (const sx of [-1.05, 1.05]) {
    const skid = new THREE.Mesh(skidGeo, trimMat);
    skid.position.set(sx, 0.08, -0.45);
    chassis.add(skid);
    for (const sz of [-1.45, 0.65]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.78, 8), trimMat);
      strut.position.set(sx * 0.85, 0.44, sz);
      strut.rotation.z = sx > 0 ? 0.24 : -0.24;
      chassis.add(strut);
    }
  }

  // Tail boom + vertical stabilizer + tail rotor
  const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.66, 4.4), hullMat);
  tailBoom.position.set(0, 1.72, 3.85);
  tailBoom.castShadow = true;
  chassis.add(tailBoom);

  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 0.95), hullMat);
  tailFin.position.set(0, 2.38, 5.75);
  tailFin.rotation.x = -0.28;
  chassis.add(tailFin);

  const tailRotor = new THREE.Group();
  tailRotor.name = 'Heli_TailRotor';
  tailRotor.position.set(0.24, 2.55, 5.95);
  const trBlade1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.65, 0.16), trimMat);
  const trBlade2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 1.65), trimMat);
  tailRotor.add(trBlade1, trBlade2);
  chassis.add(tailRotor);

  // Main 4-blade rotor mast
  const mainRotor = new THREE.Group();
  mainRotor.name = 'Heli_MainRotor';
  mainRotor.position.set(0, 2.88, -0.15);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 10), trimMat);
  mast.position.set(0, -0.15, 0);
  mainRotor.add(mast);
  const bladeNS = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 11.4), trimMat);
  const bladeEW = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.04, 0.32), trimMat);
  mainRotor.add(bladeNS, bladeEW);
  chassis.add(mainRotor);

  // Chin 20mm Autocannon Gimbal
  const chinGun = new THREE.Group();
  chinGun.name = 'Heli_ChinGun';
  chinGun.position.set(0, 0.72, -3.25);
  const barrelGeo = new THREE.CylinderGeometry(0.06, 0.07, 1.35, 8);
  barrelGeo.rotateX(Math.PI * 0.5);
  const barrel = new THREE.Mesh(barrelGeo, trimMat);
  barrel.position.set(0, 0, -0.55);
  chinGun.add(barrel);
  const heliMuzzle = new THREE.Object3D();
  heliMuzzle.name = 'Heli_Muzzle';
  heliMuzzle.position.set(0, 0, -1.35);
  chinGun.add(heliMuzzle);
  chassis.add(chinGun);

  return { root, mainRotor, tailRotor, chinGun, heliMuzzle };
}

/**
 * Manages Drivable Tactical Vehicles (Myanmar Army 6x6 Transport Truck, Ford F-150 Raptor, 8x8 APC):
 * - Spawns & attaches articulated GLB rigs (Steer_FL/FR, 4x4/6x6 wheels, Door_FL..RR, Tailgate, Canopy, seats)
 * - Runs multi-wheel + underbelly terrain contact solver (zero ground penetration or floating)
 * - Coordinates OBB cover raycasting, glass/tire/hull damage, pooled FX, and procedural engine/crash audio
 */
export class VehicleManager {
  public readonly vehicles: DrivableVehicleRuntime[] = [];
  public activePlayerVehicleId: string | null = null;
  public activePlayerSeatIndex = -1;
  public cameraMode: VehicleCameraMode = 'CHASE';
  private isTankOpticViewActive = false;

  private cameraOrbitYaw = 0;
  private cameraOrbitPitch = 0.22;
  private readonly camCurrentPos = new THREE.Vector3();
  private readonly camLookAtTarget = new THREE.Vector3();
  private camInitialized = false;

  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpSmokePos = new THREE.Vector3();
  private readonly tmpImpactNormal = new THREE.Vector3(0, 1, 0);
  private readonly audioSynth: VehicleAudioSynth | null;
  private readonly audioManagerRef: AudioManager | null;
  private readonly effectsPool: VehicleEffectsPool;
  private lodCullCounter = 0;
  private readonly leadTrail: Array<{ readonly x: number; readonly z: number; readonly cumDist: number }> =
    [];
  private leadTrailCumDist = 0;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    audioManager?: AudioManager
  ) {
    this.audioManagerRef = audioManager ?? null;
    this.audioSynth = audioManager ? new VehicleAudioSynth(audioManager) : null;
    this.effectsPool = new VehicleEffectsPool(sceneRoot, 96);
  }

  public clearAll(): void {
    this.activePlayerVehicleId = null;
    this.activePlayerSeatIndex = -1;
    this.isTankOpticViewActive = false;
    this.camInitialized = false;
    this.leadTrail.length = 0;
    this.leadTrailCumDist = 0;
    this.audioSynth?.stopAll();
    this.effectsPool.clear();
    for (const v of this.vehicles) {
      this.sceneRoot.remove(v.root);
    }
    this.vehicles.length = 0;
  }

  public spawnVehicle(spec: DrivableVehicleSpawnSpec): DrivableVehicleRuntime {
    const existing = this.vehicles.find((v) => v.id === spec.id);
    if (existing) {
      this.sceneRoot.remove(existing.root);
      this.vehicles.splice(this.vehicles.indexOf(existing), 1);
    }

    const desc = getVehicleDescriptor(spec.typeId);
    const resolvedFaction = spec.faction ?? desc.factionAffinity;
    let heliRig: ReturnType<typeof buildHelicopterRig> | null = null;
    let tankRig: ReturnType<typeof buildTankRig> | null = null;
    let root: THREE.Group;
    if (spec.typeId === 'helicopter') {
      heliRig = buildHelicopterRig();
      root = heliRig.root;
    } else if (spec.typeId === 'tank') {
      tankRig = buildTankRig(resolvedFaction);
      root = tankRig.root;
    } else {
      root = this.assets.cloneModel(desc.modelPath);
      if (root.children.length === 0) {
        root = buildFallbackVehicleRig(desc.physicsConfig, spec.typeId === 'military_truck');
      }
    }
    root.name = `DrivableVehicle_${spec.id}`;
    root.rotation.order = 'YXZ';

    const physics = new VehiclePhysics(desc.physicsConfig);
    physics.reset(spec.pos[0], spec.pos[1], spec.pos[2], spec.yaw);
    root.position.copy(physics.pos);
    root.rotation.set(0, spec.yaw, 0, 'YXZ');

    const chassisNode =
      root.getObjectByName('Truck_Chassis') ??
      root.getObjectByName('Raptor_Chassis') ??
      root;

    const steerFL = root.getObjectByName('Steer_FL') ?? null;
    const steerFR = root.getObjectByName('Steer_FR') ?? null;
    const wheelFL = root.getObjectByName('Wheel_FL') ?? null;
    const wheelFR = root.getObjectByName('Wheel_FR') ?? null;
    const wheelML = root.getObjectByName('Wheel_ML') ?? null;
    const wheelMR = root.getObjectByName('Wheel_MR') ?? null;
    const wheelRL = root.getObjectByName('Wheel_RL') ?? null;
    const wheelRR = root.getObjectByName('Wheel_RR') ?? null;

    const doors: Record<VehicleDoorName, THREE.Object3D | null> = {
      Door_FL: root.getObjectByName('Door_FL') ?? null,
      Door_FR: root.getObjectByName('Door_FR') ?? null,
      Door_RL: root.getObjectByName('Door_RL') ?? null,
      Door_RR: root.getObjectByName('Door_RR') ?? null,
      Tailgate: root.getObjectByName('Tailgate') ?? null,
    };

    const canopyNode = root.getObjectByName('Truck_Canopy') ?? null;
    const hasCanopy = spec.hasCanopy ?? desc.hasCanvasCanopyOption;
    if (canopyNode) {
      canopyNode.visible = hasCanopy;
    }

    const glassNodes: THREE.Object3D[] = [];
    for (const glassName of [
      'Glass_Windshield',
      'Glass_RearCab',
      'Glass_Door_FL',
      'Glass_Door_FR',
    ]) {
      const gn = root.getObjectByName(glassName);
      if (gn) glassNodes.push(gn);
    }

    const taillightMats: THREE.MeshStandardMaterial[] = [];
    const taillightGroup = root.getObjectByName('Truck_Taillights');
    if (taillightGroup) {
      taillightGroup.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
          child.material = child.material.clone();
          taillightMats.push(child.material);
        }
      });
    }

    const seats: VehicleSeatSlot[] = desc.seats.map((s, index) => {
      const anchor = new THREE.Object3D();
      anchor.name = `Seat_${s.role}`;
      anchor.position.set(s.localOffset[0], s.localOffset[1], s.localOffset[2]);
      chassisNode.add(anchor);
      return {
        index,
        role: s.role,
        doorName: s.doorName,
        localOffset: s.localOffset,
        seatYawOffset: s.seatYawOffset,
        isBedSeat: s.isBedSeat,
        anchor,
        occupantId: null,
      };
    });

    const convoyRole = spec.convoyRole ?? 'PLAYER_LEAD';
    const convoyOrderIndex = spec.convoyOrderIndex ?? 0;

    if (tankRig) {
      tankRig.turretPivot.rotation.y = (spec.turretYaw ?? spec.yaw) - spec.yaw;
      tankRig.cannonPivot.rotation.x = spec.cannonPitch ?? 0.02;
    }

    const runtime: DrivableVehicleRuntime = {
      id: spec.id,
      typeId: spec.typeId,
      displayName: spec.displayName ?? desc.displayName,
      faction: resolvedFaction,
      convoyRole,
      convoyOrderIndex,
      convoyFollowEnabled: true,
      convoyHaltedForBoarding: false,
      hasCanopy,
      physics,
      root,
      chassisNode,
      steerFL,
      steerFR,
      wheelFL,
      wheelFR,
      wheelML,
      wheelMR,
      wheelRL,
      wheelRR,
      doors,
      doorOpenTarget: { Door_FL: 0, Door_FR: 0, Door_RL: 0, Door_RR: 0, Tailgate: 0 },
      canopyNode,
      glassNodes,
      taillightMats,
      seats,
      turretPivot: tankRig?.turretPivot ?? null,
      cannonPivot: tankRig?.cannonPivot ?? heliRig?.chinGun ?? null,
      cannonBarrel: tankRig?.cannonBarrel ?? null,
      tankMuzzle: tankRig?.tankMuzzle ?? heliRig?.heliMuzzle ?? null,
      heliMainRotor: heliRig?.mainRotor ?? null,
      heliTailRotor: heliRig?.tailRotor ?? null,
      rotorRpm: 0,
      netTargetRotorRpm: 0,
      altitudeMeters: 0,
      turretYaw: spec.turretYaw ?? spec.yaw,
      cannonPitch: spec.cannonPitch ?? 0.02,
      cannonRecoil: 0,
      cannonCooldownSec: 0,
      networkControlled: Boolean(spec.networkControlled),
      occupantCallsigns: [],
      netTargetX: spec.pos[0],
      netTargetY: spec.pos[1],
      netTargetZ: spec.pos[2],
      netTargetYaw: spec.yaw,
      netTargetPitch: 0,
      netTargetRoll: 0,
      netTargetSpeedMps: 0,
      netTargetTurretYaw: spec.turretYaw ?? spec.yaw,
      netTargetCannonPitch: spec.cannonPitch ?? 0.02,
      hp: desc.maxHp,
      maxHp: desc.maxHp,
      glassHp: desc.glassMaxHp,
      maxGlassHp: desc.glassMaxHp,
      glassIntact: true,
      tireHp: new Array<number>(desc.tireCount).fill(desc.tireMaxHp),
      maxTireHp: desc.tireMaxHp,
      destroyed: false,
      smokeTimer: 0,
      exhaustTimer: 0,
    };

    this.sceneRoot.add(root);
    this.vehicles.push(runtime);
    if (convoyRole === 'PLAYER_LEAD' && convoyOrderIndex === 0 && this.leadTrail.length === 0) {
      // Seed reverse staging trail points so escort trucks follow clean road heading immediately
      const sinY = Math.sin(spec.yaw);
      const cosY = Math.cos(spec.yaw);
      for (let d = 24; d >= 0; d -= 4) {
        const bx = spec.pos[0] + sinY * d;
        const bz = spec.pos[2] + cosY * d;
        if (this.leadTrail.length > 0) {
          const prev = this.leadTrail[this.leadTrail.length - 1];
          this.leadTrailCumDist += Math.hypot(bx - prev.x, bz - prev.z);
        }
        this.leadTrail.push({ x: bx, z: bz, cumDist: this.leadTrailCumDist });
      }
    }
    return runtime;
  }

  public getConvoyVehicles(): DrivableVehicleRuntime[] {
    return [...this.vehicles].sort((a, b) => a.convoyOrderIndex - b.convoyOrderIndex);
  }

  public setConvoyHaltedForBoarding(halted: boolean): void {
    for (const v of this.vehicles) {
      v.convoyHaltedForBoarding = halted;
    }
  }

  public setConvoyFollowEnabled(enabled: boolean): void {
    for (const v of this.vehicles) {
      if (v.convoyRole === 'AI_ESCORT') {
        v.convoyFollowEnabled = enabled;
      }
    }
  }

  public setVehicleCanopy(vehicleId: string, enabled: boolean): boolean {
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (!v) return false;
    v.hasCanopy = enabled;
    if (v.canopyNode) {
      v.canopyNode.visible = enabled;
    }
    return true;
  }

  public getPlayerVehicle(): DrivableVehicleRuntime | null {
    if (!this.activePlayerVehicleId) return null;
    return this.vehicles.find((v) => v.id === this.activePlayerVehicleId) ?? null;
  }

  public getCoverTargets(): CoverVehicleTarget[] {
    return this.vehicles.map((v) => ({
      id: v.id,
      typeId: v.typeId,
      pos: v.physics.pos,
      yaw: v.physics.yaw,
      pitchRad: v.physics.pitchRad,
      rollRad: v.physics.rollRad,
      destroyed: v.destroyed,
      glassIntact: v.glassIntact,
      hasCanopy: v.hasCanopy,
    }));
  }

  public toggleCameraMode(): VehicleCameraMode {
    this.cameraMode = this.cameraMode === 'CHASE' ? 'HOOD' : 'CHASE';
    return this.cameraMode;
  }

  public findNearestInteractable(
    playerPos: THREE.Vector3,
    maxDistMeters = 5.2
  ): { readonly vehicle: DrivableVehicleRuntime; readonly distMeters: number } | null {
    let best: DrivableVehicleRuntime | null = null;
    let bestDist = maxDistMeters;
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const d = Math.hypot(v.physics.pos.x - playerPos.x, v.physics.pos.z - playerPos.z);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best ? { vehicle: best, distMeters: bestDist } : null;
  }

  public syncNetworkVehicle(params: {
    readonly id: string;
    readonly typeId: VehicleTypeId;
    readonly faction: VehicleFactionAffinity;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitchRad: number;
    readonly rollRad: number;
    readonly speedMps: number;
    readonly rotorRpm?: number;
    readonly turretYaw: number;
    readonly cannonPitch: number;
    readonly hp: number;
    readonly maxHp: number;
    readonly destroyed: boolean;
    readonly cannonCooldownSec: number;
    readonly occupantIds: readonly string[];
    readonly occupantCallsigns: readonly string[];
  }): DrivableVehicleRuntime {
    let v = this.vehicles.find((item) => item.id === params.id);
    if (!v) {
      v = this.spawnVehicle({
        id: params.id,
        typeId: params.typeId,
        faction: params.faction,
        pos: [params.x, params.y, params.z],
        yaw: params.yaw,
        networkControlled: true,
        turretYaw: params.turretYaw,
        cannonPitch: params.cannonPitch,
      });
    }
    v.networkControlled = true;
    v.netTargetX = params.x;
    v.netTargetY = params.y;
    v.netTargetZ = params.z;
    v.netTargetYaw = params.yaw;
    v.netTargetPitch = params.pitchRad;
    v.netTargetRoll = params.rollRad;
    v.netTargetSpeedMps = params.speedMps;
    v.netTargetRotorRpm = params.rotorRpm ?? (params.typeId === 'helicopter' ? 14 : 0);
    v.netTargetTurretYaw = params.turretYaw;
    v.netTargetCannonPitch = params.cannonPitch;
    v.hp = params.hp;
    v.maxHp = params.maxHp;
    v.destroyed = params.destroyed;
    v.cannonCooldownSec = params.cannonCooldownSec;
    v.occupantCallsigns = [...params.occupantCallsigns];
    for (let i = 0; i < v.seats.length; i++) {
      v.seats[i].occupantId = params.occupantIds[i] || null;
    }
    return v;
  }

  public triggerTankRecoil(vehicleId: string): void {
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (v) v.cannonRecoil = 0.58;
  }

  public getTankMuzzleWorldPos(vehicleId: string, out: THREE.Vector3): boolean {
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (!v?.tankMuzzle) return false;
    v.root.updateWorldMatrix(true, true);
    v.tankMuzzle.getWorldPosition(out);
    return true;
  }

  public getNetworkTurretAim(): { readonly yaw: number; readonly pitch: number } {
    const v = this.getPlayerVehicle();
    if (v?.typeId === 'helicopter') {
      const pitch = THREE.MathUtils.clamp(0.08 - this.cameraOrbitPitch, -0.92, 0.32);
      return { yaw: this.cameraOrbitYaw, pitch };
    }
    const pitch = THREE.MathUtils.clamp(0.18 - this.cameraOrbitPitch, -0.18, 0.42);
    return { yaw: this.cameraOrbitYaw, pitch };
  }

  public syncLocalNetworkOccupancy(vehicleId: string, seatIndex: number): void {
    if (!vehicleId || seatIndex < 0) {
      if (this.activePlayerVehicleId) {
        const prev = this.getPlayerVehicle();
        if (prev) prev.root.visible = !prev.destroyed;
        this.activePlayerVehicleId = null;
        this.activePlayerSeatIndex = -1;
        this.isTankOpticViewActive = false;
        this.audioSynth?.stop();
      }
      return;
    }
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (!v) return;
    if (this.activePlayerVehicleId !== vehicleId || this.activePlayerSeatIndex !== seatIndex) {
      this.activePlayerVehicleId = vehicleId;
      this.activePlayerSeatIndex = seatIndex;
      this.cameraOrbitYaw =
        v.typeId === 'tank' || v.typeId === 'helicopter' ? v.turretYaw : v.physics.yaw;
      this.cameraOrbitPitch = v.typeId === 'helicopter' ? 0.24 : 0.2;
      this.camInitialized = false;
    }
  }

  public mountPlayer(
    vehicleId: string,
    playerOccupantId = 'PLAYER',
    seatIndex = 0
  ): DrivableVehicleRuntime | null {
    const v = this.vehicles.find((item) => item.id === vehicleId && !item.destroyed);
    if (!v) return null;
    const clampedSeat = Math.max(0, Math.min(v.seats.length - 1, seatIndex));
    this.activePlayerVehicleId = v.id;
    this.activePlayerSeatIndex = clampedSeat;
    v.seats[clampedSeat].occupantId = playerOccupantId;
    if (clampedSeat === 0) v.doorOpenTarget.Door_FL = 0;
    this.cameraOrbitYaw = v.typeId === 'tank' ? v.turretYaw : v.physics.yaw;
    this.cameraOrbitPitch = 0.2;
    this.camInitialized = false;
    return v;
  }

  public dismountPlayer(
    sampleWalkableHeight: TerrainHeightSampler,
    obstacleResolver?: ObstacleCollisionResolver
  ): { readonly exitPos: THREE.Vector3; readonly exitYaw: number } | null {
    const v = this.getPlayerVehicle();
    if (!v) return null;
    this.isTankOpticViewActive = false;
    v.root.visible = !v.destroyed;

    if (
      this.activePlayerSeatIndex >= 0 &&
      this.activePlayerSeatIndex < v.seats.length &&
      v.seats[this.activePlayerSeatIndex].occupantId === 'PLAYER'
    ) {
      v.seats[this.activePlayerSeatIndex].occupantId = null;
    } else if (v.seats[0].occupantId === 'PLAYER') {
      v.seats[0].occupantId = null;
    }
    this.activePlayerVehicleId = null;
    this.activePlayerSeatIndex = -1;
    this.audioSynth?.stop();

    const right = computeRightVectorFromYaw(v.physics.yaw, this.tmpRight);
    const fwd = v.physics.getForwardDirection(this.tmpFwd);
    const sideClearance = v.physics.config.hullHalfExtents[0] + 1.15;

    const candidates: ReadonlyArray<readonly [number, number]> = [
      [v.physics.pos.x - right.x * sideClearance, v.physics.pos.z - right.z * sideClearance],
      [v.physics.pos.x + right.x * sideClearance, v.physics.pos.z + right.z * sideClearance],
      [
        v.physics.pos.x - fwd.x * (v.physics.config.hullHalfExtents[2] + 1.2),
        v.physics.pos.z - fwd.z * (v.physics.config.hullHalfExtents[2] + 1.2),
      ],
    ];

    let chosenX = candidates[0][0];
    let chosenZ = candidates[0][1];
    for (const [cx, cz] of candidates) {
      const gy = sampleWalkableHeight(cx, cz);
      if (!obstacleResolver || !obstacleResolver(cx, gy, cz, 0, [0.45, 0.9, 0.45]).blocked) {
        chosenX = cx;
        chosenZ = cz;
        break;
      }
    }

    const exitY = sampleWalkableHeight(chosenX, chosenZ) + 0.12;
    return {
      exitPos: new THREE.Vector3(chosenX, exitY, chosenZ),
      exitYaw: v.physics.yaw,
    };
  }

  public raycastVehiclesObb(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
    ignoreVehicleId?: string | null
  ): VehicleObbRayHit | null {
    return raycastVehiclesObb(
      origin,
      direction,
      maxDistance,
      this.getCoverTargets(),
      undefined,
      ignoreVehicleId
    );
  }

  public raycastVehicles(ray: THREE.Ray, maxDistance: number): VehicleRayHit | null {
    const obbHit = this.raycastVehiclesObb(ray.origin, ray.direction, maxDistance);
    if (!obbHit) return null;
    const v = this.vehicles.find((item) => item.id === obbHit.vehicleId);
    if (!v) return null;
    return {
      vehicle: v,
      distance: obbHit.distance,
      point: obbHit.point,
      normal: obbHit.normal,
      material: obbHit.material,
      tireIndex: obbHit.zone.tireIndex,
    };
  }

  public applyDamage(
    vehicleId: string,
    damage: number,
    options?: {
      readonly material?: VehicleCoverMaterialKind;
      readonly point?: THREE.Vector3;
      readonly normal?: THREE.Vector3;
      readonly tireIndex?: number;
    }
  ): {
    readonly damaged: boolean;
    readonly destroyedNow: boolean;
    readonly glassShatteredNow: boolean;
    readonly tirePuncturedNow: boolean;
    readonly worldPos: THREE.Vector3;
  } {
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (!v || v.destroyed) {
      return {
        damaged: false,
        destroyedNow: false,
        glassShatteredNow: false,
        tirePuncturedNow: false,
        worldPos: new THREE.Vector3(),
      };
    }

    const matKind = options?.material ?? 'SOLID_ARMOR';
    let glassShatteredNow = false;
    let tirePuncturedNow = false;

    // Spawn material-appropriate pooled FX particles
    if (options?.point) {
      const nrm = options.normal ?? this.tmpImpactNormal;
      const fxKind =
        matKind === 'GLASS'
          ? 'GLASS'
          : matKind === 'TIRE'
            ? 'TIRE_RUBBER'
            : matKind === 'CANVAS'
              ? 'CANVAS'
              : 'SPARK';
      this.effectsPool.spawnImpact(fxKind, options.point, nrm);
    }

    // Track per-zone damage (shattering glass or puncturing tires)
    let hullDamage = damage;
    if (matKind === 'GLASS') {
      if (v.glassIntact) {
        v.glassHp = Math.max(0, v.glassHp - damage);
        if (v.glassHp <= 0) {
          v.glassIntact = false;
          glassShatteredNow = true;
          for (const gn of v.glassNodes) {
            gn.visible = false;
          }
          if (options?.point) {
            this.effectsPool.spawnImpact('GLASS', options.point, options.normal ?? this.tmpImpactNormal);
          }
        }
      }
      hullDamage = Math.round(damage * 0.25);
    } else if (matKind === 'TIRE' && options?.tireIndex !== undefined) {
      const tIdx = options.tireIndex;
      if (tIdx >= 0 && tIdx < v.tireHp.length && v.tireHp[tIdx] > 0) {
        v.tireHp[tIdx] = Math.max(0, v.tireHp[tIdx] - damage);
        if (v.tireHp[tIdx] <= 0) {
          tirePuncturedNow = true;
          const allWheels = [...v.physics.wheels, ...v.physics.extraWheels];
          const targetWheel =
            allWheels[tIdx] ?? allWheels[Math.min(tIdx, allWheels.length - 1)];
          if (targetWheel) {
            targetWheel.punctured = true;
          }
        }
      }
      hullDamage = Math.round(damage * 0.35);
    } else if (matKind === 'CANVAS') {
      hullDamage = Math.round(damage * 0.3);
    }

    v.hp = Math.max(0, v.hp - hullDamage);
    const destroyedNow = v.hp <= 0 && !v.destroyed;
    if (destroyedNow) {
      v.destroyed = true;
      v.glassIntact = false;
      v.physics.forwardSpeedMps = 0;
      v.physics.vel.set(0, 0, 0);
      v.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          obj.material = obj.material.clone();
          obj.material.color.multiplyScalar(0.28);
          obj.material.emissive.setHex(0x160a02);
        }
      });
    }

    return {
      damaged: true,
      destroyedNow,
      glassShatteredNow,
      tirePuncturedNow,
      worldPos: v.physics.pos.clone(),
    };
  }

  public step(
    dt: number,
    driverInput: VehicleControlInput,
    sampleGroundY: TerrainHeightSampler,
    classifySurface: SurfaceClassifier,
    mapDef: TacticalMapDefinition,
    worldBoundsHalf = 524,
    onVehicleDestroyed?: (v: DrivableVehicleRuntime) => void,
    listenerPos?: THREE.Vector3
  ): void {
    this.effectsPool.step(dt);
    this.lodCullCounter = (this.lodCullCounter + 1) % 10;

    // Record breadcrumb trail on the active player vehicle (or primary lead vehicle)
    const leadVeh =
      this.getPlayerVehicle() ??
      this.vehicles.find((veh) => veh.convoyRole === 'PLAYER_LEAD' && !veh.destroyed) ??
      null;
    if (leadVeh) {
      const lx = leadVeh.physics.pos.x;
      const lz = leadVeh.physics.pos.z;
      const last = this.leadTrail[this.leadTrail.length - 1];
      if (!last) {
        this.leadTrail.push({ x: lx, z: lz, cumDist: 0 });
      } else {
        const seg = Math.hypot(lx - last.x, lz - last.z);
        if (seg >= 1.6) {
          this.leadTrailCumDist += seg;
          this.leadTrail.push({ x: lx, z: lz, cumDist: this.leadTrailCumDist });
          if (this.leadTrail.length > 360) {
            this.leadTrail.shift();
          }
        }
      }
    }

    const convoyOrdered = this.getConvoyVehicles();

    for (const v of this.vehicles) {
      const isDrivenByPlayer = !v.destroyed && v.id === this.activePlayerVehicleId;
      if (v.networkControlled) {
        if (v.cannonCooldownSec > 0) {
          v.cannonCooldownSec = Math.max(0, v.cannonCooldownSec - dt);
        }
        const blend = Math.min(1, dt * 16);
        v.physics.pos.x = THREE.MathUtils.lerp(v.physics.pos.x, v.netTargetX, blend);
        v.physics.pos.y = THREE.MathUtils.lerp(v.physics.pos.y, v.netTargetY, blend);
        v.physics.pos.z = THREE.MathUtils.lerp(v.physics.pos.z, v.netTargetZ, blend);

        const lerpAngle = (cur: number, target: number): number => {
          const diff = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
          return cur + diff * blend;
        };
        v.physics.yaw = lerpAngle(v.physics.yaw, v.netTargetYaw);
        v.physics.pitchRad = THREE.MathUtils.lerp(v.physics.pitchRad, v.netTargetPitch, blend);
        v.physics.rollRad = THREE.MathUtils.lerp(v.physics.rollRad, v.netTargetRoll, blend);
        v.physics.forwardSpeedMps = v.netTargetSpeedMps;
        v.physics.gear =
          Math.abs(v.physics.forwardSpeedMps) < 0.35
            ? 'N'
            : v.physics.forwardSpeedMps < 0
              ? 'R'
              : 'D';
        v.physics.wheelSpinRad -=
          (v.physics.forwardSpeedMps / Math.max(0.25, v.physics.config.wheelRadiusMeters)) * dt;
        v.physics.engineRpmNormalized = THREE.MathUtils.clamp(
          0.16 + Math.abs(v.physics.forwardSpeedMps) / Math.max(1, v.physics.config.maxForwardSpeedMps),
          0.14,
          1
        );

        // If local player is currently driving Tank or Helicopter, reflect immediate local turret/gun aim
        if (
          isDrivenByPlayer &&
          (v.typeId === 'tank' || v.typeId === 'helicopter') &&
          this.activePlayerSeatIndex === 0
        ) {
          const aim = this.getNetworkTurretAim();
          v.turretYaw = aim.yaw;
          v.cannonPitch = aim.pitch;
        } else {
          v.turretYaw = lerpAngle(v.turretYaw, v.netTargetTurretYaw);
          v.cannonPitch = THREE.MathUtils.lerp(v.cannonPitch, v.netTargetCannonPitch, blend);
        }

        v.altitudeMeters = Math.max(
          0,
          Math.round(v.physics.pos.y - sampleGroundY(v.physics.pos.x, v.physics.pos.z))
        );
        v.rotorRpm = THREE.MathUtils.damp(v.rotorRpm, v.netTargetRotorRpm, 5.5, dt);
        if (v.heliMainRotor) {
          v.heliMainRotor.rotation.y += (v.destroyed ? 0 : Math.max(2.5, v.rotorRpm)) * dt;
        }
        if (v.heliTailRotor) {
          v.heliTailRotor.rotation.x += (v.destroyed ? 0 : Math.max(4.0, v.rotorRpm * 2.2)) * dt;
        }

        const hideForLocalOptic =
          isDrivenByPlayer &&
          (v.typeId === 'tank' || v.typeId === 'helicopter') &&
          this.activePlayerSeatIndex === 0 &&
          this.isTankOpticViewActive;
        v.root.visible = !v.destroyed && !hideForLocalOptic;
        v.root.position.copy(v.physics.pos);
        v.root.rotation.set(v.physics.pitchRad, v.physics.yaw, v.physics.rollRad, 'YXZ');

        if (v.wheelFL) v.wheelFL.rotation.x = v.physics.wheelSpinRad;
        if (v.wheelFR) v.wheelFR.rotation.x = v.physics.wheelSpinRad;
        if (v.wheelML) v.wheelML.rotation.x = v.physics.wheelSpinRad;
        if (v.wheelMR) v.wheelMR.rotation.x = v.physics.wheelSpinRad;
        if (v.wheelRL) v.wheelRL.rotation.x = v.physics.wheelSpinRad;
        if (v.wheelRR) v.wheelRR.rotation.x = v.physics.wheelSpinRad;

        v.cannonRecoil = THREE.MathUtils.damp(v.cannonRecoil, 0, 12, dt);
        if (v.turretPivot) v.turretPivot.rotation.y = v.turretYaw - v.physics.yaw;
        if (v.cannonPivot) {
          v.cannonPivot.rotation.x = v.cannonPitch;
          if (v.typeId === 'helicopter') {
            v.cannonPivot.rotation.y = v.turretYaw - v.physics.yaw;
          }
        }
        if (v.cannonBarrel) v.cannonBarrel.position.z = v.cannonRecoil;

        if (isDrivenByPlayer) {
          this.audioSynth?.update(dt, {
            active: true,
            vehicleType: v.typeId,
            speedMps: v.physics.forwardSpeedMps,
            lateralSpeedMps: 0,
            throttle: this.activePlayerSeatIndex === 0 ? driverInput.throttle : 0,
            rpmNormalized: v.physics.engineRpmNormalized,
            rotorRpm: v.rotorRpm,
            gear: v.physics.gear,
            surface: v.physics.surface,
            tireSkidIntensity: 0,
          });
        }
        continue;
      }

      const input: VehicleControlInput = isDrivenByPlayer
        ? driverInput
        : !v.destroyed && v.convoyRole === 'AI_ESCORT'
          ? this.computeAiEscortInput(v, convoyOrdered, leadVeh)
          : { throttle: 0, steer: 0, handbrake: v.destroyed || Math.abs(v.physics.forwardSpeedMps) < 1.0 };

      const obstacleResolver = this.buildMapObstacleResolver(mapDef, v.id);
      const prevPosY = v.physics.pos.y;
      const { impactSpeedMps } = v.physics.step(
        dt,
        input,
        sampleGroundY,
        classifySurface,
        obstacleResolver,
        worldBoundsHalf
      );

      // Collision sound + crash damage
      if (!v.destroyed && impactSpeedMps > 4.2 && this.audioManagerRef) {
        const vol = THREE.MathUtils.clamp(impactSpeedMps / 18, 0.25, 1.0);
        this.audioManagerRef.play3D('impact_metal', v.physics.pos, vol, 5.0, 65.0, 0.08);
      }
      if (!v.destroyed && impactSpeedMps > 11.0) {
        const crashDmg = Math.round((impactSpeedMps - 10.0) * 14);
        const dmgRes = this.applyDamage(v.id, crashDmg, {
          material: 'SOLID_ARMOR',
          point: v.physics.pos.clone().add(new THREE.Vector3(0, 1.1, 0)),
        });
        if (dmgRes.destroyedNow) {
          onVehicleDestroyed?.(v);
        }
      }

      // Apply Vehicle Transform (Canonical -Z forward, YXZ rotation order)
      if (Number.isFinite(v.physics.pos.y)) {
        v.root.position.copy(v.physics.pos);
      } else {
        v.physics.pos.y = prevPosY;
      }
      v.root.rotation.set(v.physics.pitchRad, v.physics.yaw, v.physics.rollRad, 'YXZ');

      // Sync Independent Suspension Compression & Chassis Heave (only on nested chassis child)
      const wheels = v.physics.wheels;
      const avgComp =
        (wheels[0].compression + wheels[1].compression + wheels[2].compression + wheels[3].compression) *
        0.25;
      if (v.chassisNode !== v.root) {
        v.chassisNode.position.y = THREE.MathUtils.damp(
          v.chassisNode.position.y,
          -(avgComp - 0.5) * 0.08,
          14,
          dt
        );
      }

      // Per-Wheel Terrain-Locked Visual Alignment: prevents wheels sinking or floating on hills
      const sinP = Math.sin(v.physics.pitchRad);
      const sinR = Math.sin(v.physics.rollRad);
      const computeWheelHubY = (w: VehicleWheelRuntime): number => {
        const cornerPlaneY = v.physics.pos.y + w.localX * sinR - w.localZ * sinP;
        const contactDelta = w.groundY - cornerPlaneY;
        const clampedTravel = THREE.MathUtils.clamp(contactDelta, -0.14, 0.22);
        const hubRadius = Math.max(0.24, v.physics.config.wheelRadiusMeters - (w.punctured ? 0.14 : 0));
        return hubRadius + clampedTravel;
      };

      v.cannonRecoil = THREE.MathUtils.damp(v.cannonRecoil, 0, 12, dt);
      if (v.turretPivot) v.turretPivot.rotation.y = v.turretYaw - v.physics.yaw;
      if (v.cannonPivot) v.cannonPivot.rotation.x = v.cannonPitch;
      if (v.cannonBarrel) v.cannonBarrel.position.z = v.cannonRecoil;

      // Sync Front Steering Knuckles (+Y Yaw) & Hubs
      const innerSteer = v.physics.steerAngleRad;
      const outerSteer = innerSteer * 0.92;
      if (v.steerFL) {
        v.steerFL.rotation.y = innerSteer >= 0 ? innerSteer : outerSteer;
        v.steerFL.position.y = computeWheelHubY(wheels[0]);
      }
      if (v.steerFR) {
        v.steerFR.rotation.y = innerSteer <= 0 ? innerSteer : outerSteer;
        v.steerFR.position.y = computeWheelHubY(wheels[1]);
      }

      // Sync Rolling Tires (+X axis, negative rate rolls top forward toward -Z)
      if (v.wheelFL) v.wheelFL.rotation.x = v.physics.wheelSpinRad;
      if (v.wheelFR) v.wheelFR.rotation.x = v.physics.wheelSpinRad;
      if (v.wheelML) {
        v.wheelML.rotation.x = v.physics.wheelSpinRad;
        if (v.physics.extraWheels[0]) {
          v.wheelML.position.y = computeWheelHubY(v.physics.extraWheels[0]);
        }
      }
      if (v.wheelMR) {
        v.wheelMR.rotation.x = v.physics.wheelSpinRad;
        if (v.physics.extraWheels[1]) {
          v.wheelMR.position.y = computeWheelHubY(v.physics.extraWheels[1]);
        }
      }
      if (v.wheelRL) {
        v.wheelRL.rotation.x = v.physics.wheelSpinRad;
        v.wheelRL.position.y = computeWheelHubY(wheels[2]);
      }
      if (v.wheelRR) {
        v.wheelRR.rotation.x = v.physics.wheelSpinRad;
        v.wheelRR.position.y = computeWheelHubY(wheels[3]);
      }

      // Brake-light emissive intensity reactivity
      const brakeEmissive = v.destroyed ? 0.1 : v.physics.isBraking ? 2.8 : 0.85;
      for (const mat of v.taillightMats) {
        mat.emissiveIntensity = brakeEmissive;
      }

      // Smoothly animate articulated cab doors & hinged rear tailgate
      for (const doorKey of ['Door_FL', 'Door_FR', 'Door_RL', 'Door_RR'] as const) {
        const doorObj = v.doors[doorKey];
        if (!doorObj) continue;
        const sideSign = doorKey.endsWith('L') ? -1 : 1;
        const targetAngle = sideSign * v.doorOpenTarget[doorKey];
        doorObj.rotation.y = THREE.MathUtils.damp(doorObj.rotation.y, targetAngle, 10, dt);
      }
      if (v.doors.Tailgate) {
        v.doors.Tailgate.rotation.x = THREE.MathUtils.damp(
          v.doors.Tailgate.rotation.x,
          v.doorOpenTarget.Tailgate,
          9,
          dt
        );
      }

      // Progressive Engine Smoke (< 60% HP) & Critical Flame (< 25% HP or destroyed)
      const hpRatio = v.hp / Math.max(1, v.maxHp);
      if (v.destroyed || hpRatio < 0.6) {
        v.smokeTimer -= dt;
        if (v.smokeTimer <= 0) {
          v.smokeTimer = v.destroyed ? 0.14 : hpRatio < 0.25 ? 0.16 : 0.28;
          const sinY = Math.sin(v.physics.yaw);
          const cosY = Math.cos(v.physics.yaw);
          const hoodDist = v.typeId === 'military_truck' ? 2.55 : 1.95;
          this.tmpSmokePos.set(
            v.physics.pos.x - sinY * hoodDist,
            v.physics.pos.y + (v.typeId === 'military_truck' ? 1.72 : 1.38),
            v.physics.pos.z - cosY * hoodDist
          );
          this.effectsPool.spawnEnginePlume(this.tmpSmokePos, v.destroyed || hpRatio < 0.25);
        }
      } else if (Math.abs(v.physics.forwardSpeedMps) > 2.2) {
        v.exhaustTimer -= dt;
        if (v.exhaustTimer <= 0) {
          v.exhaustTimer = 0.14;
          const sinY = Math.sin(v.physics.yaw);
          const cosY = Math.cos(v.physics.yaw);
          const rearDist = v.typeId === 'military_truck' ? 3.2 : 2.35;
          this.tmpSmokePos.set(
            v.physics.pos.x + sinY * rearDist + cosY * 0.55,
            v.physics.pos.y + 0.45,
            v.physics.pos.z + cosY * rearDist - sinY * 0.55
          );
          this.effectsPool.spawnExhaustPuff(this.tmpSmokePos, sinY, cosY, v.physics.forwardSpeedMps);
        }
      }

      // Periodic LOD distance culling of subtle glass panes on very distant unmounted vehicles
      if (this.lodCullCounter === 0 && !isDrivenByPlayer) {
        const camDist = this.camInitialized ? this.camCurrentPos.distanceTo(v.physics.pos) : 0;
        const showDetails = camDist <= 140;
        for (const gn of v.glassNodes) {
          if (v.glassIntact) {
            gn.visible = showDetails;
          }
        }
      }

      // Drive Real-Time Engine & Surface Audio Synthesizer
      if (isDrivenByPlayer) {
        this.audioSynth?.update(dt, {
          active: true,
          vehicleType: v.typeId,
          speedMps: v.physics.forwardSpeedMps,
          lateralSpeedMps: v.physics.lateralSpeedMps,
          throttle: driverInput.throttle,
          rpmNormalized: v.physics.engineRpmNormalized,
          rotorRpm: v.rotorRpm,
          gear: v.physics.gear,
          surface: v.physics.surface,
          tireSkidIntensity: v.physics.tireSkidIntensity,
        });
      }
    }

    const playerVeh = this.getPlayerVehicle();
    if (!playerVeh) {
      this.audioSynth?.stop();
    }

    // Keep helicopter rotor sound constant whenever an active helicopter is in the match (cockpit OR ground)
    if (playerVeh?.typeId === 'helicopter' && !playerVeh.destroyed) {
      this.audioSynth?.updateExternalHelicopter(dt, false, 999);
    } else {
      const refPos = listenerPos ?? (this.camInitialized ? this.camCurrentPos : null);
      let nearestHeliDist = Number.POSITIVE_INFINITY;
      for (const v of this.vehicles) {
        if (v.destroyed || v.typeId !== 'helicopter') continue;
        const d = refPos ? refPos.distanceTo(v.physics.pos) : 0;
        if (d < nearestHeliDist) nearestHeliDist = d;
      }
      this.audioSynth?.updateExternalHelicopter(
        dt,
        Number.isFinite(nearestHeliDist),
        nearestHeliDist
      );
    }
  }

  public updateCamera(
    dt: number,
    camera: THREE.PerspectiveCamera,
    mouseDeltaX: number,
    mouseDeltaY: number,
    sensitivity: number,
    baseFov: number,
    sampleGroundY: TerrainHeightSampler,
    isOpticZoom = false
  ): void {
    const v = this.getPlayerVehicle();
    if (!v) return;

    const desc = getVehicleDescriptor(v.typeId);
    const isTankGunner =
      (v.typeId === 'tank' || v.typeId === 'helicopter') && this.activePlayerSeatIndex === 0;
    const isHeli = v.typeId === 'helicopter';
    const isEnclosedGunnerOptic = isTankGunner && (isOpticZoom || this.cameraMode === 'HOOD');
    this.isTankOpticViewActive = isEnclosedGunnerOptic;

    // Hide the local driver/pilot's own tank or helicopter mesh while looking through enclosed
    // gunner optics (RMB zoom / HOOD) so the turret, fuselage, or chin never blocks the sight.
    for (const veh of this.vehicles) {
      if (veh.id === v.id && isEnclosedGunnerOptic) {
        veh.root.visible = false;
      } else {
        veh.root.visible = !veh.destroyed;
      }
    }

    if (this.cameraMode === 'HOOD' || (isTankGunner && isOpticZoom)) {
      if (isTankGunner) {
        this.cameraOrbitYaw -= mouseDeltaX * sensitivity * (isOpticZoom ? 0.46 : 0.88);
        this.cameraOrbitPitch = THREE.MathUtils.clamp(
          this.cameraOrbitPitch + mouseDeltaY * sensitivity * (isOpticZoom ? 0.42 : 0.78),
          isHeli ? -0.24 : -0.18,
          isHeli ? 1.0 : 0.42
        );
        const aim = this.getNetworkTurretAim();
        const fwdX = -Math.sin(aim.yaw) * Math.cos(aim.pitch);
        const fwdY = Math.sin(aim.pitch);
        const fwdZ = -Math.cos(aim.yaw) * Math.cos(aim.pitch);
        // Align Tank sight with 105mm turret bore and Helicopter sight with chin FLIR / 20mm pod
        const mountY = isHeli ? -0.42 : 2.08;
        const mountFwd = isHeli ? 1.65 : 1.95;
        camera.position.set(
          v.physics.pos.x + fwdX * mountFwd,
          v.physics.pos.y + mountY + (isHeli ? fwdY * 0.4 : fwdY * 0.45),
          v.physics.pos.z + fwdZ * mountFwd
        );
        this.camLookAtTarget.set(
          camera.position.x + fwdX * 120,
          camera.position.y + fwdY * 120,
          camera.position.z + fwdZ * 120
        );
        camera.lookAt(this.camLookAtTarget);
      } else {
        const cosY = Math.cos(v.physics.yaw);
        const sinY = Math.sin(v.physics.yaw);
        const [ox, oy, oz] = desc.hoodCameraOffset;
        const hoodWorldX = v.physics.pos.x + ox * cosY + oz * sinY;
        const hoodWorldZ = v.physics.pos.z - ox * sinY + oz * cosY;
        const hoodWorldY = v.physics.pos.y + oy;
        const aheadX = hoodWorldX - 24 * sinY;
        const aheadZ = hoodWorldZ - 24 * cosY;

        camera.position.set(hoodWorldX, hoodWorldY, hoodWorldZ);
        this.camLookAtTarget.set(
          aheadX,
          hoodWorldY - 0.8 + Math.sin(v.physics.pitchRad) * 18,
          aheadZ
        );
        camera.lookAt(this.camLookAtTarget);
      }
    } else {
      this.cameraOrbitYaw -= mouseDeltaX * sensitivity;
      this.cameraOrbitPitch = THREE.MathUtils.clamp(
        this.cameraOrbitPitch + mouseDeltaY * sensitivity * 0.8,
        isHeli ? -0.24 : 0.02,
        isHeli ? 1.0 : 0.72
      );

      if (!isTankGunner && Math.abs(mouseDeltaX) < 0.0005 && Math.abs(v.physics.forwardSpeedMps) > 1.8) {
        const targetYaw =
          v.physics.forwardSpeedMps >= 0 ? v.physics.yaw : v.physics.yaw + Math.PI;
        const diff = Math.atan2(
          Math.sin(targetYaw - this.cameraOrbitYaw),
          Math.cos(targetYaw - this.cameraOrbitYaw)
        );
        this.cameraOrbitYaw += diff * Math.min(1, dt * 3.4);
      }

      const speedBoostDist = Math.min(1.6, Math.abs(v.physics.forwardSpeedMps) * 0.045);
      const chaseDist = desc.chaseCameraDist + speedBoostDist;
      const horizDist = chaseDist * Math.cos(this.cameraOrbitPitch);
      const camOffsetY = (isHeli ? 3.35 : 2.0) + chaseDist * Math.sin(this.cameraOrbitPitch);

      const desiredX = v.physics.pos.x + Math.sin(this.cameraOrbitYaw) * horizDist;
      const desiredZ = v.physics.pos.z + Math.cos(this.cameraOrbitYaw) * horizDist;
      const groundAtCam = sampleGroundY(desiredX, desiredZ);
      const desiredY = Math.max(groundAtCam + 1.05, v.physics.pos.y + camOffsetY);

      if (!this.camInitialized) {
        this.camCurrentPos.set(desiredX, desiredY, desiredZ);
        this.camInitialized = true;
      } else {
        this.camCurrentPos.x = THREE.MathUtils.damp(this.camCurrentPos.x, desiredX, 11.5, dt);
        this.camCurrentPos.y = THREE.MathUtils.damp(this.camCurrentPos.y, desiredY, 10.0, dt);
        this.camCurrentPos.z = THREE.MathUtils.damp(this.camCurrentPos.z, desiredZ, 11.5, dt);
      }

      camera.position.copy(this.camCurrentPos);
      if (isTankGunner) {
        const aim = this.getNetworkTurretAim();
        const fwdX = -Math.sin(aim.yaw) * Math.cos(aim.pitch);
        const fwdY = Math.sin(aim.pitch);
        const fwdZ = -Math.cos(aim.yaw) * Math.cos(aim.pitch);
        this.camLookAtTarget.set(
          v.physics.pos.x + fwdX * 36,
          v.physics.pos.y + 2.25 + fwdY * 36,
          v.physics.pos.z + fwdZ * 36
        );
      } else {
        this.camLookAtTarget.set(
          v.physics.pos.x,
          v.physics.pos.y + (v.typeId === 'military_truck' ? 1.8 : 1.35),
          v.physics.pos.z
        );
      }
      camera.lookAt(this.camLookAtTarget);
    }

    const speedRatio = Math.min(
      1,
      Math.abs(v.physics.forwardSpeedMps) / v.physics.config.maxForwardSpeedMps
    );
    const targetFov = isTankGunner && isOpticZoom ? Math.max(28, baseFov * 0.42) : baseFov + speedRatio * 10.0;
    if (Math.abs(camera.fov - targetFov) > 0.04) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7.5, dt);
      camera.updateProjectionMatrix();
    }
  }

  public getHudState(opticZoomHeld = false): VehicleTelemetryReport | null {
    const v = this.getPlayerVehicle();
    if (!v) return null;
    const occupied = v.seats.filter((s) => s.occupantId !== null).length;
    const intactTires = v.tireHp.filter((hp) => hp > 0).length;
    const totalSeated = this.vehicles.reduce(
      (sum, veh) => sum + veh.seats.filter((s) => s.occupantId !== null).length,
      0
    );
    const totalCapacity = this.vehicles.reduce((sum, veh) => sum + veh.seats.length, 0);
    const activeSeatIdx = Math.max(0, this.activePlayerSeatIndex);
    const seatSpec = v.seats[activeSeatIdx] ?? v.seats[0];
    const cannonReadyPct =
      v.typeId === 'tank'
        ? Math.round(Math.max(0, Math.min(1, 1 - v.cannonCooldownSec / 2.4)) * 100)
        : v.typeId === 'helicopter'
          ? Math.round(Math.max(0, Math.min(1, 1 - v.cannonCooldownSec / 0.18)) * 100)
          : 100;
    return {
      vehicleId: v.id,
      typeId: v.typeId,
      displayName: v.displayName,
      faction: v.faction,
      hp: v.hp,
      maxHp: v.maxHp,
      speedKmh: Math.round(Math.abs(v.physics.forwardSpeedMps) * 3.6),
      gear: v.physics.gear,
      surface: v.physics.surface,
      rpmPct: Math.round(v.physics.engineRpmNormalized * 100),
      cameraMode: this.cameraMode,
      occupiedSeats: occupied,
      totalSeats: v.seats.length,
      seatIndex: activeSeatIdx,
      seatRole: seatSpec?.role ?? 'DRIVER',
      isDriver: activeSeatIdx === 0,
      isTank: v.typeId === 'tank',
      isHelicopter: v.typeId === 'helicopter',
      isOpticZoom:
        (v.typeId === 'tank' || v.typeId === 'helicopter') &&
        activeSeatIdx === 0 &&
        (this.isTankOpticViewActive || opticZoomHeld || this.cameraMode === 'HOOD'),
      altitudeMeters: v.altitudeMeters,
      cannonCooldownSec: Number(v.cannonCooldownSec.toFixed(1)),
      cannonReadyPct,
      occupantCallsigns: v.occupantCallsigns,
      intactTires,
      totalTires: v.tireHp.length,
      glassIntact: v.glassIntact,
      hasCanopy: v.hasCanopy,
      convoyCount: this.vehicles.length,
      convoyRole: v.convoyRole,
      convoySeatedAllies: totalSeated,
      convoyTotalAllies: totalCapacity,
    };
  }

  private computeAiEscortInput(
    v: DrivableVehicleRuntime,
    convoyOrdered: readonly DrivableVehicleRuntime[],
    leadVeh: DrivableVehicleRuntime | null
  ): VehicleControlInput {
    if (!v.convoyFollowEnabled || v.convoyHaltedForBoarding || !leadVeh) {
      return { throttle: 0, steer: 0, handbrake: true };
    }

    // Must have an active escort driver occupant (seat 0 or any passenger) OR autonomous convoy driver
    const idxInConvoy = convoyOrdered.findIndex((c) => c.id === v.id);
    const aheadVeh =
      idxInConvoy > 0
        ? convoyOrdered
            .slice(0, idxInConvoy)
            .reverse()
            .find((c) => !c.destroyed) ?? leadVeh
        : leadVeh;

    const dxAhead = aheadVeh.physics.pos.x - v.physics.pos.x;
    const dzAhead = aheadVeh.physics.pos.z - v.physics.pos.z;
    const distToAhead = Math.hypot(dxAhead, dzAhead);

    // Dynamic braking distance keeps convoy trucks from rear-ending under sudden bridge/hazard stops
    const safeStopDist = 11.2 + Math.max(0, v.physics.forwardSpeedMps) * 0.42;
    if (
      distToAhead < safeStopDist ||
      (Math.abs(leadVeh.physics.forwardSpeedMps) < 0.8 && distToAhead < 13.8)
    ) {
      return { throttle: 0, steer: 0, handbrake: true };
    }

    // Look up trail anchor point behind lead vehicle along recorded bread-crumb path
    let targetX = aheadVeh.physics.pos.x;
    let targetZ = aheadVeh.physics.pos.z;
    if (this.leadTrail.length >= 2) {
      const slotOffsetMeters = Math.max(0, v.convoyOrderIndex * 12.5 - 6.0);
      const desiredCum = Math.max(0, this.leadTrailCumDist - slotOffsetMeters);
      let chosen = this.leadTrail[this.leadTrail.length - 1];
      for (let i = this.leadTrail.length - 1; i >= 0; i--) {
        if (this.leadTrail[i].cumDist <= desiredCum) {
          chosen = this.leadTrail[i];
          break;
        }
      }
      // If vehicle is far from trail or ahead moved cleanly beyond chosen point, aim ahead on trail
      const distChosen = Math.hypot(chosen.x - v.physics.pos.x, chosen.z - v.physics.pos.z);
      if (distChosen > 4.0) {
        targetX = chosen.x;
        targetZ = chosen.z;
      }
    }

    const dx = targetX - v.physics.pos.x;
    const dz = targetZ - v.physics.pos.z;
    const targetDist = Math.hypot(dx, dz);
    if (targetDist < 1.5) {
      return { throttle: 0, steer: 0, handbrake: true };
    }

    const targetYaw = Math.atan2(-dx, -dz);
    const angleErr = Math.atan2(
      Math.sin(targetYaw - v.physics.yaw),
      Math.cos(targetYaw - v.physics.yaw)
    );
    // +steer increases yaw (+yaw turns left in Three.js -Z forward convention)
    const steer = THREE.MathUtils.clamp(angleErr / 0.52, -1, 1);

    const gapExcess = distToAhead - 11.2;
    let throttle = THREE.MathUtils.clamp(0.32 + gapExcess * 0.085, 0.32, 1.0);
    if (Math.abs(angleErr) > 1.25) {
      throttle *= 0.45;
    }

    return { throttle, steer, handbrake: false };
  }

  private buildMapObstacleResolver(
    mapDef: TacticalMapDefinition,
    selfVehicleId?: string
  ): ObstacleCollisionResolver {
    return (nextX, nextY, nextZ, yaw, halfExtents) => {
      const vehHx = halfExtents[0];
      const vehHz = halfExtents[2];
      const vehR = Math.max(vehHx, vehHz) * 0.72;
      let pushOutX = 0;
      let pushOutZ = 0;
      let blocked = false;

      // Exact 2D OBB-vs-OBB (SAT) separation against vehicles & rotated architectural blocks
      for (const other of this.vehicles) {
        if (other.id === selfVehicleId) continue;
        if (Math.abs(nextY - other.physics.pos.y) > 3.2) continue;
        const push = resolve2DObbPushOut(
          nextX,
          nextZ,
          yaw,
          vehHx,
          vehHz,
          other.physics.pos.x,
          other.physics.pos.z,
          other.physics.yaw,
          other.physics.config.hullHalfExtents[0],
          other.physics.config.hullHalfExtents[2]
        );
        if (push) {
          pushOutX += push[0];
          pushOutZ += push[1];
          blocked = true;
        }
      }

      for (const blk of mapDef.blocks) {
        if (blk.surface === 'water' || blk.invisible) continue;
        const topY = blk.pos[1] + blk.size[1] * 0.5;
        const botY = blk.pos[1] - blk.size[1] * 0.5;
        if (topY <= nextY + 0.5 || botY >= nextY + 2.4) continue;
        const push = resolve2DObbPushOut(
          nextX,
          nextZ,
          yaw,
          vehHx,
          vehHz,
          blk.pos[0],
          blk.pos[2],
          blk.rotY ?? 0,
          blk.size[0] * 0.5,
          blk.size[2] * 0.5
        );
        if (push) {
          pushOutX += push[0];
          pushOutZ += push[1];
          blocked = true;
        }
      }

      for (const prop of mapDef.props) {
        if (
          prop.modelPath.includes('tree') ||
          prop.modelPath.includes('palm') ||
          prop.modelPath.includes('wire') ||
          prop.modelPath.includes('bridge')
        ) {
          continue;
        }
        const pr = Math.max(prop.colliderHalfExtents[0], prop.colliderHalfExtents[2]) + vehR;
        const dx = nextX - prop.pos[0];
        const dz = nextZ - prop.pos[2];
        const dist = Math.hypot(dx, dz);
        if (dist < pr && dist > 1e-4) {
          const push = pr - dist;
          pushOutX += (dx / dist) * push;
          pushOutZ += (dz / dist) * push;
          blocked = true;
        }
      }

      return { blocked, pushOutX, pushOutZ };
    };
  }

  public dispose(): void {
    this.audioSynth?.dispose();
    this.effectsPool.dispose();
    this.clearAll();
  }
}

/**
 * 2D Separating Axis Theorem (SAT) minimum-translation-vector solver between two Y-rotated OBBs in XZ.
 * Matches Three.js Object3D.rotation.y: local +X -> (cos, -sin), local +Z -> (sin, cos).
 */
function resolve2DObbPushOut(
  ax: number,
  az: number,
  aYaw: number,
  ahx: number,
  ahz: number,
  bx: number,
  bz: number,
  bYaw: number,
  bhx: number,
  bhz: number
): readonly [number, number] | null {
  const dx = ax - bx;
  const dz = az - bz;
  const maxR = Math.hypot(ahx, ahz) + Math.hypot(bhx, bhz);
  if (dx * dx + dz * dz >= maxR * maxR) return null;

  const cosA = Math.cos(aYaw);
  const sinA = Math.sin(aYaw);
  const cosB = Math.cos(bYaw);
  const sinB = Math.sin(bYaw);

  const aux = cosA;
  const auz = -sinA;
  const avx = sinA;
  const avz = cosA;

  const bux = cosB;
  const buz = -sinB;
  const bvx = sinB;
  const bvz = cosB;

  let minOverlap = Infinity;
  let bestAxisX = 0;
  let bestAxisZ = 0;
  let bestSign = 1;

  const axes: ReadonlyArray<readonly [number, number]> = [
    [aux, auz],
    [avx, avz],
    [bux, buz],
    [bvx, bvz],
  ];

  for (const [nx, nz] of axes) {
    const dist = dx * nx + dz * nz;
    const projA =
      ahx * Math.abs(aux * nx + auz * nz) + ahz * Math.abs(avx * nx + avz * nz);
    const projB =
      bhx * Math.abs(bux * nx + buz * nz) + bhz * Math.abs(bvx * nx + bvz * nz);
    const overlap = projA + projB - Math.abs(dist);
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxisX = nx;
      bestAxisZ = nz;
      bestSign = dist >= 0 ? 1 : -1;
    }
  }

  return [bestSign * minOverlap * bestAxisX, bestSign * minOverlap * bestAxisZ];
}
