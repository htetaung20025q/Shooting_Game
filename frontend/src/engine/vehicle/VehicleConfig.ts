import type { FactionId, VehicleTypeId } from '../../contracts/game.contracts';
import type { VehiclePhysicsConfig } from './VehiclePhysics';

export type VehicleSeatRole =
  | 'DRIVER'
  | 'PASSENGER_FR'
  | 'PASSENGER_RL'
  | 'PASSENGER_RR'
  | 'BED_LEFT'
  | 'BED_RIGHT'
  | 'BED_LEFT_MID'
  | 'BED_RIGHT_MID'
  | 'BED_LEFT_REAR'
  | 'BED_RIGHT_REAR';

export type VehicleDoorName = 'Door_FL' | 'Door_FR' | 'Door_RL' | 'Door_RR' | 'Tailgate';

export type VehicleFactionAffinity = FactionId | 'SHARED';

export type VehicleCoverMaterialKind =
  | 'SOLID_ARMOR'
  | 'CARGO_BED'
  | 'CANVAS'
  | 'GLASS'
  | 'TIRE';

export type VehicleCoverStatus = 'NONE' | 'SOLID' | 'PARTIAL' | 'GLASS';

export interface VehicleCoverDamageMultipliers {
  readonly SOLID_ARMOR: number;
  readonly CARGO_BED: number;
  readonly PARTIAL_COVER: number;
  readonly CANVAS: number;
  readonly GLASS_INTACT: number;
  readonly GLASS_SHATTERED: number;
  readonly TIRE: number;
  readonly EXPOSED: number;
}

/**
 * Configurable incoming projectile multipliers when a vehicle obtrudes between
 * an attacker and a defender. Vehicles are realistic tactical cover, never invulnerable:
 * solid armor plates attenuate bullets heavily while transmitting kinetic/spall threat and
 * damaging vehicle hull HP; intact glass partially degrades shots until shattered.
 */
export const DEFAULT_VEHICLE_COVER_MULTIPLIERS: VehicleCoverDamageMultipliers = {
  SOLID_ARMOR: 0.22,
  CARGO_BED: 0.36,
  PARTIAL_COVER: 0.56,
  CANVAS: 0.84,
  GLASS_INTACT: 0.65,
  GLASS_SHATTERED: 0.96,
  TIRE: 0.42,
  EXPOSED: 1.0,
};

export interface VehicleSeatSpec {
  readonly role: VehicleSeatRole;
  readonly doorName: VehicleDoorName | null;
  readonly localOffset: readonly [number, number, number];
  /** Local Y rotation relative to vehicle -Z forward (0 = forward, +-PI/2 = facing center bench) */
  readonly seatYawOffset: number;
  readonly isBedSeat: boolean;
}

export interface VehicleCoverZoneSpec {
  readonly id: string;
  readonly material: VehicleCoverMaterialKind;
  /** Local center relative to vehicle root [x, y, z] */
  readonly center: readonly [number, number, number];
  /** Half-extents [hx, hy, hz] in vehicle local space */
  readonly halfExtents: readonly [number, number, number];
  /** Whether AI vision line-of-sight is blocked by this zone */
  readonly blocksLineOfSight: boolean;
  /** Incoming projectile attenuation multiplier before vehicle armor degradation */
  readonly damageMultiplier: number;
  /** Tire index (0=FL, 1=FR, 2=RL/ML, 3=RR/MR, 4=RL2, 5=RR2) if this zone is a tire */
  readonly tireIndex?: number;
}

export interface VehicleDescriptor {
  readonly typeId: VehicleTypeId;
  readonly modelPath: string;
  readonly displayName: string;
  readonly displayNameMm: string;
  readonly badge: string;
  readonly badgeMm: string;
  readonly factionAffinity: VehicleFactionAffinity;
  readonly physicsConfig: VehiclePhysicsConfig;
  readonly maxHp: number;
  readonly glassMaxHp: number;
  readonly tireMaxHp: number;
  readonly tireCount: number;
  readonly hasCanvasCanopyOption: boolean;
  readonly hoodCameraOffset: readonly [number, number, number];
  readonly chaseCameraDist: number;
  readonly seats: readonly VehicleSeatSpec[];
  readonly coverZones: readonly VehicleCoverZoneSpec[];
}

export const RAPTOR_PHYSICS_CONFIG: VehiclePhysicsConfig = {
  id: 'ford_raptor',
  wheelbaseMeters: 3.68,
  trackWidthMeters: 2.02,
  wheelRadiusMeters: 0.44,
  maxForwardSpeedMps: 31.0,
  maxReverseSpeedMps: 11.5,
  engineAccelMps2: 11.8,
  reverseAccelMps2: 7.4,
  brakeDecelMps2: 21.0,
  coastDecelMps2: 3.6,
  maxSteerAngleRad: 0.56,
  steerRateRadPerSec: 3.4,
  lateralGripRoad: 9.5,
  lateralGripOffroad: 6.4,
  suspensionRestMeters: 0.52,
  suspensionTravelMeters: 0.34,
  hullHalfExtents: [1.14, 0.96, 2.86],
  groundClearanceMeters: 0.36,
};

export const MYANMAR_TRUCK_PHYSICS_CONFIG: VehiclePhysicsConfig = {
  id: 'military_truck',
  wheelbaseMeters: 4.36,
  trackWidthMeters: 2.28,
  wheelRadiusMeters: 0.54,
  maxForwardSpeedMps: 23.5,
  maxReverseSpeedMps: 9.2,
  engineAccelMps2: 8.8,
  reverseAccelMps2: 5.8,
  brakeDecelMps2: 18.5,
  coastDecelMps2: 3.2,
  maxSteerAngleRad: 0.52,
  steerRateRadPerSec: 2.75,
  lateralGripRoad: 8.6,
  lateralGripOffroad: 5.9,
  suspensionRestMeters: 0.64,
  suspensionTravelMeters: 0.36,
  hullHalfExtents: [1.3, 1.48, 3.24],
  midAxleLocalZ: 0.96,
  groundClearanceMeters: 0.44,
};

export const APC_PHYSICS_CONFIG: VehiclePhysicsConfig = {
  id: 'apc_vehicle',
  wheelbaseMeters: 4.5,
  trackWidthMeters: 2.56,
  wheelRadiusMeters: 0.56,
  maxForwardSpeedMps: 21.0,
  maxReverseSpeedMps: 8.8,
  engineAccelMps2: 7.8,
  reverseAccelMps2: 5.2,
  brakeDecelMps2: 17.0,
  coastDecelMps2: 3.4,
  maxSteerAngleRad: 0.48,
  steerRateRadPerSec: 2.4,
  lateralGripRoad: 8.8,
  lateralGripOffroad: 6.2,
  suspensionRestMeters: 0.68,
  suspensionTravelMeters: 0.32,
  hullHalfExtents: [1.38, 1.25, 3.4],
};

export const TANK_PHYSICS_CONFIG: VehiclePhysicsConfig = {
  id: 'tank',
  wheelbaseMeters: 4.6,
  trackWidthMeters: 2.72,
  wheelRadiusMeters: 0.56,
  maxForwardSpeedMps: 16.8,
  maxReverseSpeedMps: 7.4,
  engineAccelMps2: 6.8,
  reverseAccelMps2: 5.0,
  brakeDecelMps2: 17.5,
  coastDecelMps2: 4.0,
  maxSteerAngleRad: 0.46,
  steerRateRadPerSec: 2.2,
  lateralGripRoad: 9.2,
  lateralGripOffroad: 7.8,
  suspensionRestMeters: 0.68,
  suspensionTravelMeters: 0.26,
  hullHalfExtents: [1.45, 1.35, 3.45],
};

export const HELICOPTER_PHYSICS_CONFIG: VehiclePhysicsConfig = {
  id: 'helicopter',
  wheelbaseMeters: 4.8,
  trackWidthMeters: 2.5,
  wheelRadiusMeters: 0.45,
  maxForwardSpeedMps: 38.0,
  maxReverseSpeedMps: 20.0,
  engineAccelMps2: 18.0,
  reverseAccelMps2: 12.0,
  brakeDecelMps2: 16.0,
  coastDecelMps2: 5.2,
  maxSteerAngleRad: 0.5,
  steerRateRadPerSec: 3.0,
  lateralGripRoad: 8.0,
  lateralGripOffroad: 8.0,
  suspensionRestMeters: 0.65,
  suspensionTravelMeters: 0.25,
  hullHalfExtents: [1.65, 1.45, 4.2],
};

export const VEHICLE_DESCRIPTORS: Readonly<Record<VehicleTypeId, VehicleDescriptor>> = {
  military_truck: {
    typeId: 'military_truck',
    modelPath: '/assets/models/military_truck.glb',
    displayName: 'TATMADAW 6×6 TROOP CARRIER',
    displayNameMm: 'တပ်မတော် ၆×၆ စစ်သယ်ယူပို့ဆောင်ရေးထရပ်',
    badge: 'MYANMAR ARMY • 6×6 TROOP TRUCK',
    badgeMm: 'မြန်မာ့တပ်မတော် • စစ်သားတင်ကား',
    factionAffinity: 'TATMADAW',
    physicsConfig: MYANMAR_TRUCK_PHYSICS_CONFIG,
    maxHp: 1650,
    glassMaxHp: 160,
    tireMaxHp: 140,
    tireCount: 6,
    hasCanvasCanopyOption: true,
    hoodCameraOffset: [0, 2.35, -1.62],
    chaseCameraDist: 8.8,
    seats: [
      {
        role: 'DRIVER',
        doorName: 'Door_FL',
        localOffset: [-0.56, 1.18, -1.86],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'PASSENGER_FR',
        doorName: 'Door_FR',
        localOffset: [0.56, 1.18, -1.86],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'BED_LEFT',
        doorName: 'Tailgate',
        localOffset: [-0.82, 1.06, -0.08],
        seatYawOffset: -Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_RIGHT',
        doorName: 'Tailgate',
        localOffset: [0.82, 1.06, -0.08],
        seatYawOffset: Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_LEFT_MID',
        doorName: 'Tailgate',
        localOffset: [-0.82, 1.06, 0.96],
        seatYawOffset: -Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_RIGHT_MID',
        doorName: 'Tailgate',
        localOffset: [0.82, 1.06, 0.96],
        seatYawOffset: Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_LEFT_REAR',
        doorName: 'Tailgate',
        localOffset: [-0.82, 1.06, 2.02],
        seatYawOffset: -Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_RIGHT_REAR',
        doorName: 'Tailgate',
        localOffset: [0.82, 1.06, 2.02],
        seatYawOffset: Math.PI * 0.5,
        isBedSeat: true,
      },
    ],
    coverZones: [
      {
        id: 'truck_windshield_glass',
        material: 'GLASS',
        center: [0, 2.1, -2.14],
        halfExtents: [0.98, 0.34, 0.09],
        blocksLineOfSight: false,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.GLASS_INTACT,
      },
      {
        id: 'truck_cab_armor',
        material: 'SOLID_ARMOR',
        center: [0, 1.16, -1.74],
        halfExtents: [1.18, 0.58, 0.66],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.SOLID_ARMOR,
      },
      {
        id: 'truck_cab_back_roof_armor',
        material: 'SOLID_ARMOR',
        center: [0, 2.1, -1.48],
        halfExtents: [1.18, 0.4, 0.42],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.SOLID_ARMOR,
      },
      {
        id: 'truck_engine_nose',
        material: 'SOLID_ARMOR',
        center: [0, 1.06, -2.82],
        halfExtents: [1.12, 0.6, 0.48],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.SOLID_ARMOR,
      },
      {
        id: 'truck_bed_armor',
        material: 'CARGO_BED',
        center: [0, 1.24, 1.05],
        halfExtents: [1.24, 0.68, 2.08],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.CARGO_BED,
      },
      {
        id: 'truck_canopy_top',
        material: 'CANVAS',
        center: [0, 2.38, 1.05],
        halfExtents: [1.22, 0.56, 2.06],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.CANVAS,
      },
      {
        id: 'truck_tire_fl',
        material: 'TIRE',
        center: [-1.14, 0.54, -2.18],
        halfExtents: [0.24, 0.54, 0.54],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 0,
      },
      {
        id: 'truck_tire_fr',
        material: 'TIRE',
        center: [1.14, 0.54, -2.18],
        halfExtents: [0.24, 0.54, 0.54],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 1,
      },
      {
        id: 'truck_tire_ml',
        material: 'TIRE',
        center: [-1.14, 0.54, 0.96],
        halfExtents: [0.24, 0.54, 0.54],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 2,
      },
      {
        id: 'truck_tire_mr',
        material: 'TIRE',
        center: [1.14, 0.54, 0.96],
        halfExtents: [0.24, 0.54, 0.54],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 3,
      },
      {
        id: 'truck_tire_rl',
        material: 'TIRE',
        center: [-1.14, 0.54, 2.18],
        halfExtents: [0.24, 0.54, 0.54],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 4,
      },
      {
        id: 'truck_tire_rr',
        material: 'TIRE',
        center: [1.14, 0.54, 2.18],
        halfExtents: [0.24, 0.54, 0.54],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 5,
      },
    ],
  },
  ford_raptor: {
    typeId: 'ford_raptor',
    modelPath: '/assets/models/ford_raptor.glb',
    displayName: 'FORD F-150 RAPTOR 4×4',
    displayNameMm: 'FORD F-150 RAPTOR ၄×၄',
    badge: 'EAO RECON • 4×4 OFF-ROAD',
    badgeMm: 'EAO ကင်းထောက် • ၄×၄ ပစ်ကပ်',
    factionAffinity: 'EAO',
    physicsConfig: RAPTOR_PHYSICS_CONFIG,
    maxHp: 1000,
    glassMaxHp: 120,
    tireMaxHp: 110,
    tireCount: 4,
    hasCanvasCanopyOption: false,
    hoodCameraOffset: [0, 1.62, -0.9],
    chaseCameraDist: 7.4,
    seats: [
      {
        role: 'DRIVER',
        doorName: 'Door_FL',
        localOffset: [-0.48, 0.72, -0.58],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'PASSENGER_FR',
        doorName: 'Door_FR',
        localOffset: [0.48, 0.72, -0.58],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'PASSENGER_RL',
        doorName: 'Door_RL',
        localOffset: [-0.48, 0.74, 0.22],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'PASSENGER_RR',
        doorName: 'Door_RR',
        localOffset: [0.48, 0.74, 0.22],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'BED_LEFT',
        doorName: null,
        localOffset: [-0.52, 0.86, 1.55],
        seatYawOffset: 0,
        isBedSeat: true,
      },
      {
        role: 'BED_RIGHT',
        doorName: null,
        localOffset: [0.52, 0.86, 1.55],
        seatYawOffset: 0,
        isBedSeat: true,
      },
    ],
    coverZones: [
      {
        id: 'raptor_windshield_glass',
        material: 'GLASS',
        center: [0, 1.52, -1.16],
        halfExtents: [0.88, 0.28, 0.08],
        blocksLineOfSight: false,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.GLASS_INTACT,
      },
      {
        id: 'raptor_cab_body',
        material: 'SOLID_ARMOR',
        center: [0, 1.02, -0.95],
        halfExtents: [1.06, 0.72, 1.65],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.SOLID_ARMOR,
      },
      {
        id: 'raptor_bed_body',
        material: 'CARGO_BED',
        center: [0, 0.96, 1.72],
        halfExtents: [1.06, 0.56, 1.12],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.CARGO_BED,
      },
      {
        id: 'raptor_tire_fl',
        material: 'TIRE',
        center: [-1.01, 0.44, -1.84],
        halfExtents: [0.22, 0.44, 0.44],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 0,
      },
      {
        id: 'raptor_tire_fr',
        material: 'TIRE',
        center: [1.01, 0.44, -1.84],
        halfExtents: [0.22, 0.44, 0.44],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 1,
      },
      {
        id: 'raptor_tire_rl',
        material: 'TIRE',
        center: [-1.01, 0.44, 1.84],
        halfExtents: [0.22, 0.44, 0.44],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 2,
      },
      {
        id: 'raptor_tire_rr',
        material: 'TIRE',
        center: [1.01, 0.44, 1.84],
        halfExtents: [0.22, 0.44, 0.44],
        blocksLineOfSight: true,
        damageMultiplier: DEFAULT_VEHICLE_COVER_MULTIPLIERS.TIRE,
        tireIndex: 3,
      },
    ],
  },
  apc_vehicle: {
    typeId: 'apc_vehicle',
    modelPath: '/assets/models/apc_vehicle.glb',
    displayName: '8×8 ARMORED APC',
    displayNameMm: '၈×၈ သံချပ်ကာတိုက်ယာဉ်',
    badge: 'SHARED HEAVY • 8×8 ARMORED',
    badgeMm: 'သံချပ်ကာယာဉ် • အထူးလုံခြုံရေး',
    factionAffinity: 'SHARED',
    physicsConfig: APC_PHYSICS_CONFIG,
    maxHp: 2200,
    glassMaxHp: 240,
    tireMaxHp: 180,
    tireCount: 4,
    hasCanvasCanopyOption: false,
    hoodCameraOffset: [0, 1.92, -1.9],
    chaseCameraDist: 9.0,
    seats: [
      {
        role: 'DRIVER',
        doorName: 'Door_FL',
        localOffset: [-0.52, 1.0, -1.7],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'PASSENGER_FR',
        doorName: 'Door_FR',
        localOffset: [0.52, 1.0, -1.7],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'BED_LEFT',
        doorName: null,
        localOffset: [-0.66, 0.96, 0.4],
        seatYawOffset: -Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_RIGHT',
        doorName: null,
        localOffset: [0.66, 0.96, 0.4],
        seatYawOffset: Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_LEFT_REAR',
        doorName: null,
        localOffset: [-0.66, 0.96, 1.6],
        seatYawOffset: -Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_RIGHT_REAR',
        doorName: null,
        localOffset: [0.66, 0.96, 1.6],
        seatYawOffset: Math.PI * 0.5,
        isBedSeat: true,
      },
    ],
    coverZones: [
      {
        id: 'apc_hull_armor',
        material: 'SOLID_ARMOR',
        center: [0, 1.15, 0],
        halfExtents: [1.34, 0.85, 3.25],
        blocksLineOfSight: true,
        damageMultiplier: 0.14,
      },
    ],
  },
  tank: {
    typeId: 'tank',
    modelPath: '/assets/models/apc_vehicle.glb',
    displayName: 'MAIN BATTLE TANK 105MM',
    displayNameMm: '၁၀၅ မမ ပင်မတိုက်ပွဲဝင်တင့်ကား',
    badge: 'ARMORED • 105MM M68 CANNON',
    badgeMm: 'သံချပ်ကာတင့် • ၁၀၅ မမ အမြောက်',
    factionAffinity: 'SHARED',
    physicsConfig: TANK_PHYSICS_CONFIG,
    maxHp: 3200,
    glassMaxHp: 320,
    tireMaxHp: 280,
    tireCount: 4,
    hasCanvasCanopyOption: false,
    hoodCameraOffset: [0, 2.38, -0.65],
    chaseCameraDist: 9.8,
    seats: [
      {
        role: 'DRIVER',
        doorName: 'Door_FL',
        localOffset: [-0.46, 1.05, -1.65],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'PASSENGER_FR',
        doorName: 'Door_FR',
        localOffset: [0.46, 1.05, -1.65],
        seatYawOffset: 0,
        isBedSeat: false,
      },
    ],
    coverZones: [
      {
        id: 'tank_heavy_armor',
        material: 'SOLID_ARMOR',
        center: [0, 1.25, 0],
        halfExtents: [1.42, 1.1, 3.35],
        blocksLineOfSight: true,
        damageMultiplier: 0.1,
      },
    ],
  },
  helicopter: {
    typeId: 'helicopter',
    modelPath: '/assets/models/apc_vehicle.glb',
    displayName: 'UH-60 ARMED HELICOPTER',
    displayNameMm: 'UH-60 တိုက်ခိုက်ရေး ရဟတ်ယာဉ်',
    badge: 'AIR SUPPORT • 20MM AUTOCANNON',
    badgeMm: 'ဝေဟင်ပစ်ကူ • ၂၀ မမ စက်အမြောက်',
    factionAffinity: 'SHARED',
    physicsConfig: HELICOPTER_PHYSICS_CONFIG,
    maxHp: 1450,
    glassMaxHp: 220,
    tireMaxHp: 220,
    tireCount: 4,
    hasCanvasCanopyOption: false,
    hoodCameraOffset: [0, 1.65, -2.15],
    chaseCameraDist: 12.2,
    seats: [
      {
        role: 'DRIVER',
        doorName: 'Door_FL',
        localOffset: [-0.46, 0.78, -1.65],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'PASSENGER_FR',
        doorName: 'Door_FR',
        localOffset: [0.46, 0.78, -1.65],
        seatYawOffset: 0,
        isBedSeat: false,
      },
      {
        role: 'BED_LEFT',
        doorName: null,
        localOffset: [-0.62, 0.72, -0.25],
        seatYawOffset: -Math.PI * 0.5,
        isBedSeat: true,
      },
      {
        role: 'BED_RIGHT',
        doorName: null,
        localOffset: [0.62, 0.72, -0.25],
        seatYawOffset: Math.PI * 0.5,
        isBedSeat: true,
      },
    ],
    coverZones: [
      {
        id: 'heli_fuselage',
        material: 'SOLID_ARMOR',
        center: [0, 1.45, 0],
        halfExtents: [1.55, 1.25, 3.9],
        blocksLineOfSight: true,
        damageMultiplier: 0.35,
      },
    ],
  },
};

export function getVehicleDescriptor(typeId: VehicleTypeId): VehicleDescriptor {
  return VEHICLE_DESCRIPTORS[typeId] ?? VEHICLE_DESCRIPTORS.ford_raptor;
}

export function getDefaultVehicleForFaction(faction: FactionId): VehicleTypeId {
  return faction === 'TATMADAW' ? 'military_truck' : 'ford_raptor';
}

export function getFactionVehicleRoster(faction: FactionId): readonly VehicleDescriptor[] {
  const all = [
    VEHICLE_DESCRIPTORS.military_truck,
    VEHICLE_DESCRIPTORS.ford_raptor,
    VEHICLE_DESCRIPTORS.apc_vehicle,
  ];
  return [...all].sort((a, b) => {
    const aPrimary = a.factionAffinity === faction ? 0 : a.factionAffinity === 'SHARED' ? 1 : 2;
    const bPrimary = b.factionAffinity === faction ? 0 : b.factionAffinity === 'SHARED' ? 1 : 2;
    return aPrimary - bPrimary;
  });
}
