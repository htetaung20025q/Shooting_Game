import type {
  FactionId,
  MissionDifficulty,
  MissionId,
  MissionType,
  SoldierRole,
  WeaponId,
} from '../../contracts/game.contracts';
import {
  LANDMARKS,
  sampleMainRoadZ,
  sampleRiverCenterX,
  sampleWalkableSurfaceHeight,
} from '../map/TerrainHeightfield';

export interface MissionEnemySpawnSpec {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly role?: SoldierRole;
  readonly patrolRadius: number;
  readonly sectorTag?: string;
  readonly isHvt?: boolean;
  readonly isSniper?: boolean;
  readonly customCallsign?: string;
  readonly hpMultiplier?: number;
}

export interface MissionCaptureZoneSpec {
  readonly id: string;
  readonly name: string;
  readonly nameMm: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly captureDurationSec: number;
  readonly initialOwner: 'ENEMY' | 'NEUTRAL';
  readonly requiredEnemiesDefeatedInSector?: {
    readonly sectorTag: string;
    readonly count: number;
  };
}

export interface MissionWaveSpec {
  readonly triggerDelaySec: number;
  readonly spawns: readonly MissionEnemySpawnSpec[];
}

export interface MissionNpcSpec {
  readonly id: string;
  readonly callsign: string;
  readonly mode: 'RESCUE_CAPTIVE' | 'ESCORT_VIP';
  readonly startX: number;
  readonly startZ: number;
  readonly maxHp: number;
  readonly waypoints: ReadonlyArray<readonly [number, number]>;
  readonly extractionRadius: number;
}

export interface MissionDefenseTargetSpec {
  readonly label: string;
  readonly labelMm: string;
  readonly x: number;
  readonly z: number;
  readonly maxHp: number;
}

export interface MissionConvoyVehicleSpec {
  readonly id: string;
  readonly kind: 'APC' | 'TRUCK' | 'COMMAND_SUV';
  readonly callsign: string;
  readonly maxHp: number;
  readonly speedMps: number;
  readonly startDelaySec: number;
  readonly waypoints: ReadonlyArray<readonly [number, number]>;
}

export interface MissionObjectiveSpec {
  readonly id: string;
  readonly title: string;
  readonly titleMm: string;
  readonly optional: boolean;
  readonly kind:
    | 'REACH_AREA'
    | 'DEFEAT_ENEMIES'
    | 'ELIMINATE_HVT'
    | 'HEADSHOT_KILLS'
    | 'CAPTURE_ZONE'
    | 'DEFEND_WAVES'
    | 'RESCUE_INTERACT'
    | 'EXTRACT_NPC'
    | 'SURVIVE_TIMER'
    | 'DESTROY_VEHICLE'
    | 'SQUAD_SURVIVAL'
    | 'STEALTH_APPROACH'
    | 'PROTECT_INTEGRITY';
  readonly targetCount?: number;
  readonly zoneId?: string;
  readonly areaPos?: readonly [number, number];
  readonly areaRadius?: number;
  readonly sequentialStep?: number; // Lower step must complete before next sequential step activates
}

export interface MissionDefinition {
  readonly id: MissionId;
  readonly orderIndex: number;
  readonly codeName: string;
  readonly title: string;
  readonly titleMm: string;
  readonly type: MissionType;
  readonly description: string;
  readonly descriptionMm: string;
  readonly locationLabel: string;
  readonly locationLabelMm: string;
  readonly mapId: string;
  readonly prerequisiteMissionId: MissionId | null;
  readonly defaultPlayerFaction: FactionId;
  readonly recommendedDifficulty: MissionDifficulty;
  readonly recommendedWeapon?: WeaponId;
  readonly playerSpawn: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly squadSize: number;
  readonly timeLimitSec: number;
  readonly survivalDurationSec?: number;
  readonly prepGraceSec?: number;
  readonly rewards: {
    readonly baseXp: number;
    readonly baseCredits: number;
    readonly optionalBonusCredits: number;
    readonly parDurationSec: number;
  };
  readonly initialEnemies: readonly MissionEnemySpawnSpec[];
  readonly waves: readonly MissionWaveSpec[];
  readonly captureZones: readonly MissionCaptureZoneSpec[];
  readonly convoyVehicles?: readonly MissionConvoyVehicleSpec[];
  readonly npc?: MissionNpcSpec;
  readonly defenseTarget?: MissionDefenseTargetSpec;
  readonly objectives: readonly MissionObjectiveSpec[];
}

const [campX, campZ] = LANDMARKS.MILITARY_CAMP_CENTER;
const [vilX, vilZ] = LANDMARKS.VILLAGE_CENTER;
const [ruinX, ruinZ] = LANDMARKS.RUINS_CENTER;
const southBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
const northBridgeX = sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z);

/**
 * 6-Mission Fictionalized Tactical Campaign in Bago Yoma Valley.
 * Covers all 6 required mission archetypes:
 *   A. Outpost Capture  B. Base Defense  C. Area Security
 *   D. Rescue Mission   E. Escort        F. Survival
 */
export const CAMPAIGN_MISSIONS: readonly MissionDefinition[] = [
  // =========================================================================
  // MISSION 1 (A. OUTPOST CAPTURE) — Unlocked Initially
  // =========================================================================
  {
    id: 'op_01_river_outpost',
    orderIndex: 1,
    codeName: 'OP-01 // IRON MONSOON',
    title: 'OUTPOST CAPTURE & AREA CLEARANCE',
    titleMm: 'ရှေ့တန်းစခန်း သိမ်းပိုက်ရေးနှင့် နယ်မြေရှင်းလင်းရေး',
    type: 'OUTPOST_CAPTURE',
    description:
      'Cross the jungle river from the west bank while enemy sentries remain in Neutral patrol. Break the Forward Camp garrison resistance and capture the command sector.',
    descriptionMm:
      'အနောက်ဘက် မြစ်ကမ်းမှ တောတွင်းမြစ်ကိုဖြတ်၍ ချဉ်းကပ်ပါ။ ရှေ့တန်းစခန်းရှိ ရန်သူ့ကင်းတပ်များကို နယ်မြေရှင်းလင်းပြီး ကွပ်ကဲရေးစခန်းကို သိမ်းပိုက်ထိန်းချုပ်ပါ။',
    locationLabel: 'EAST CLEARING // FORWARD MILITARY CAMP',
    locationLabelMm: 'အရှေ့ဘက်လွင်ပြင် // ရှေ့တန်းစစ်စခန်း',
    mapId: 'sector_zero',
    prerequisiteMissionId: null,
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'RECRUIT',
    playerSpawn: { x: southBridgeX - 18, z: LANDMARKS.SOUTH_BRIDGE_Z - 14, yaw: -1.15 },
    squadSize: 8,
    timeLimitSec: 540,
    rewards: {
      baseXp: 400,
      baseCredits: 320,
      optionalBonusCredits: 150,
      parDurationSec: 240,
    },
    initialEnemies: [
      { x: campX - 16, z: campZ + 2, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'camp' },
      { x: campX - 6, z: campZ - 8, yaw: 0.4, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'camp' },
      { x: campX + 6, z: campZ + 3, yaw: -1.2, role: 'HEAVY', patrolRadius: 7, sectorTag: 'camp' },
      { x: campX + 11, z: campZ - 9, yaw: 2.1, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'camp' },
      { x: campX - 2, z: campZ + 11, yaw: 0.0, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'camp' },
      { x: campX - 22, z: campZ - 10, yaw: 1.3, role: 'RIFLEMAN', patrolRadius: 10, sectorTag: 'camp' },
      { x: campX + 16, z: campZ + 8, yaw: -1.5, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'camp' },
      { x: campX - 12, z: campZ + 16, yaw: 0.8, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'camp' },
      { x: campX + 18, z: campZ - 2, yaw: -1.8, role: 'HEAVY', patrolRadius: 7, sectorTag: 'camp' },
      { x: campX - 24, z: campZ + 6, yaw: 1.5, role: 'SQUAD_LEADER', patrolRadius: 9, sectorTag: 'camp' },
      { x: campX + 4, z: campZ - 18, yaw: 2.8, role: 'RIFLEMAN', patrolRadius: 10, sectorTag: 'camp' },
      { x: campX - 10, z: campZ - 19, yaw: 2.5, role: 'SUPPORT', patrolRadius: 9, sectorTag: 'camp' },
      { x: campX + 14, z: campZ + 16, yaw: -0.6, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'camp' },
      { x: campX - 18, z: campZ - 2, yaw: 1.6, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'camp' },
      { x: southBridgeX + 14, z: LANDMARKS.SOUTH_BRIDGE_Z - 4, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'camp' },
      { x: southBridgeX + 16, z: LANDMARKS.SOUTH_BRIDGE_Z + 5, yaw: 1.5, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'camp' },
    ],
    waves: [],
    captureZones: [
      {
        id: 'zone_forward_camp',
        name: 'FORWARD CAMP COMMAND [C]',
        nameMm: 'ရှေ့တန်းစခန်း ကွပ်ကဲရေး [C]',
        x: campX,
        z: campZ,
        radius: 14.5,
        captureDurationSec: 12.0,
        initialOwner: 'ENEMY',
        requiredEnemiesDefeatedInSector: { sectorTag: 'camp', count: 8 },
      },
    ],
    objectives: [
      {
        id: 'm1_recon_perimeter',
        title: 'Advance to Forward Camp Outer Perimeter',
        titleMm: 'ရှေ့တန်းစခန်း အပြင်ဘက်စည်းသို့ ချီတက်ပါ',
        optional: false,
        kind: 'REACH_AREA',
        areaPos: [campX, campZ],
        areaRadius: 46,
        sequentialStep: 1,
      },
      {
        id: 'm1_break_resistance',
        title: 'Neutralize Outpost Garrison Defenders (8 Required)',
        titleMm: 'စခန်းစောင့် ရန်သူများအား နယ်မြေရှင်းလင်းပါ (၈ ဦး)',
        optional: false,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 8,
        sequentialStep: 2,
      },
      {
        id: 'm1_capture_outpost',
        title: 'Capture & Hold Forward Camp Command Zone',
        titleMm: 'ရှေ့တန်းစခန်း ကွပ်ကဲရေးနယ်မြေကို သိမ်းပိုက်ထိန်းချုပ်ပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'zone_forward_camp',
        sequentialStep: 3,
      },
      {
        id: 'm1_opt_destroy_apc',
        title: 'Destroy Enemy Armored APC or Supply Truck with Heavy Launcher',
        titleMm: 'ရန်သူ့သံချပ်ကာယာဉ် သို့မဟုတ် ထောက်ပံ့ရေးကားကို ဖျက်ဆီးပါ',
        optional: true,
        kind: 'DESTROY_VEHICLE',
        targetCount: 1,
      },
    ],
  },

  // =========================================================================
  // MISSION 2 (B. BASE DEFENSE) — Unlocks after OP-01
  // =========================================================================
  {
    id: 'op_02_bridge_defense',
    orderIndex: 2,
    codeName: 'OP-02 // JADE BULWARK',
    title: 'SOUTH RIVER BRIDGE BASE DEFENSE',
    titleMm: 'မြစ်ကူးတံတား အခြေစိုက်စခန်း ခံစစ်ကာကွယ်ရေး',
    type: 'BASE_DEFENSE',
    description:
      'Establish a defensive line with your squad around the Allied Munitions Cache on the West Bridgehead and repel 3 enemy counter-attack waves.',
    descriptionMm:
      'အနောက်ဘက် တံတားထိပ်ရှိ မဟာမိတ် ခဲယမ်းသိုလှောင်ရုံတွင် ခံစစ်စည်းတည်ဆောက်ပြီး ရန်သူ့တန်ပြန်ထိုးစစ် လှိုင်း (၃) ကြိမ်ကို တွန်းလှန်ချေမှုန်းပါ။',
    locationLabel: 'RIVER VALLEY // SOUTH WOODEN BRIDGE',
    locationLabelMm: 'မြစ်ဝှမ်းဒေသ // တောင်ဘက် သစ်သားတံတား',
    mapId: 'sector_zero',
    prerequisiteMissionId: 'op_01_river_outpost',
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    playerSpawn: { x: southBridgeX - 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 4, yaw: -1.57 },
    squadSize: 9,
    timeLimitSec: 540,
    prepGraceSec: 9.0,
    rewards: {
      baseXp: 500,
      baseCredits: 380,
      optionalBonusCredits: 175,
      parDurationSec: 260,
    },
    defenseTarget: {
      label: 'ALLIED MUNITIONS CACHE',
      labelMm: 'မဟာမိတ် ခဲယမ်းသိုလှောင်ရုံ',
      x: southBridgeX - 15,
      z: LANDMARKS.SOUTH_BRIDGE_Z,
      maxHp: 650,
    },
    // Forward enemy scouts across the river start NEUTRAL during tactical preparation!
    initialEnemies: [
      { x: southBridgeX + 24, z: LANDMARKS.SOUTH_BRIDGE_Z - 8, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 7 },
      { x: southBridgeX + 26, z: LANDMARKS.SOUTH_BRIDGE_Z + 8, yaw: 1.6, role: 'RIFLEMAN', patrolRadius: 7 },
      { x: southBridgeX + 30, z: LANDMARKS.SOUTH_BRIDGE_Z - 14, yaw: 1.5, role: 'SUPPORT', patrolRadius: 8 },
      { x: southBridgeX + 30, z: LANDMARKS.SOUTH_BRIDGE_Z + 14, yaw: 1.5, role: 'SQUAD_LEADER', patrolRadius: 8 },
    ],
    waves: [
      {
        triggerDelaySec: 9.0,
        spawns: [
          { x: southBridgeX + 28, z: LANDMARKS.SOUTH_BRIDGE_Z - 4, yaw: 1.57, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: southBridgeX + 30, z: LANDMARKS.SOUTH_BRIDGE_Z + 3, yaw: 1.57, role: 'SQUAD_LEADER', patrolRadius: 6 },
          { x: southBridgeX + 34, z: LANDMARKS.SOUTH_BRIDGE_Z - 9, yaw: 1.57, role: 'SUPPORT', patrolRadius: 6 },
          { x: southBridgeX + 34, z: LANDMARKS.SOUTH_BRIDGE_Z + 9, yaw: 1.57, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: southBridgeX + 38, z: LANDMARKS.SOUTH_BRIDGE_Z - 2, yaw: 1.57, role: 'HEAVY', patrolRadius: 6 },
          { x: southBridgeX + 38, z: LANDMARKS.SOUTH_BRIDGE_Z + 5, yaw: 1.57, role: 'RIFLEMAN', patrolRadius: 6 },
        ],
      },
      {
        triggerDelaySec: 6.0,
        spawns: [
          { x: southBridgeX + 32, z: LANDMARKS.SOUTH_BRIDGE_Z, yaw: 1.57, role: 'HEAVY', patrolRadius: 6 },
          { x: southBridgeX + 28, z: LANDMARKS.SOUTH_BRIDGE_Z + 9, yaw: 1.57, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: southBridgeX - 6, z: LANDMARKS.SOUTH_BRIDGE_Z - 32, yaw: 3.1, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: southBridgeX + 34, z: LANDMARKS.SOUTH_BRIDGE_Z - 6, yaw: 1.57, role: 'SUPPORT', patrolRadius: 6 },
          { x: southBridgeX - 10, z: LANDMARKS.SOUTH_BRIDGE_Z - 35, yaw: 3.1, role: 'SQUAD_LEADER', patrolRadius: 6 },
          { x: southBridgeX + 38, z: LANDMARKS.SOUTH_BRIDGE_Z + 4, yaw: 1.57, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: southBridgeX + 40, z: LANDMARKS.SOUTH_BRIDGE_Z - 10, yaw: 1.57, role: 'SUPPORT', patrolRadius: 6 },
        ],
      },
      {
        triggerDelaySec: 6.0,
        spawns: [
          { x: southBridgeX + 30, z: LANDMARKS.SOUTH_BRIDGE_Z - 2, yaw: 1.57, role: 'SQUAD_LEADER', patrolRadius: 6 },
          { x: southBridgeX + 33, z: LANDMARKS.SOUTH_BRIDGE_Z + 5, yaw: 1.57, role: 'HEAVY', patrolRadius: 6 },
          { x: southBridgeX - 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 34, yaw: 0.0, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: southBridgeX + 36, z: LANDMARKS.SOUTH_BRIDGE_Z - 8, yaw: 1.57, role: 'SUPPORT', patrolRadius: 6 },
          { x: southBridgeX - 16, z: LANDMARKS.SOUTH_BRIDGE_Z + 36, yaw: 0.0, role: 'HEAVY', patrolRadius: 6 },
          { x: southBridgeX + 38, z: LANDMARKS.SOUTH_BRIDGE_Z + 11, yaw: 1.57, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: southBridgeX + 42, z: LANDMARKS.SOUTH_BRIDGE_Z - 3, yaw: 1.57, role: 'SUPPORT', patrolRadius: 6 },
          { x: southBridgeX + 42, z: LANDMARKS.SOUTH_BRIDGE_Z + 6, yaw: 1.57, role: 'RIFLEMAN', patrolRadius: 6 },
        ],
      },
    ],
    captureZones: [],
    objectives: [
      {
        id: 'm2_repel_waves',
        title: 'Repel All 3 Enemy Assault Waves & Clear Bridgehead',
        titleMm: 'ရန်သူ့ထိုးစစ် လှိုင်း (၃) ကြိမ်လုံးကို တွန်းလှန်ရှင်းလင်းပါ',
        optional: false,
        kind: 'DEFEND_WAVES',
        targetCount: 3,
      },
      {
        id: 'm2_opt_cache_intact',
        title: 'Maintain Munitions Cache Integrity Above 70%',
        titleMm: 'ခဲယမ်းသိုလှောင်ရုံ ကြံ့ခိုင်မှု ၇၀% အထက် ထိန်းသိမ်းပါ',
        optional: true,
        kind: 'PROTECT_INTEGRITY',
        targetCount: 70,
      },
    ],
  },

  // =========================================================================
  // MISSION 3 (C. AREA SECURITY // နယ်မြေရှင်းလင်းရေး) — Unlocks after OP-02
  // =========================================================================
  {
    id: 'op_03_valley_sweep',
    orderIndex: 3,
    codeName: 'OP-03 // EMERALD SWEEP',
    title: 'VALLEY AREA CLEARANCE',
    titleMm: 'နယ်မြေရှင်းလင်းရေး',
    type: 'AREA_SECURITY',
    description:
      'Sweep the rainforest valley and conduct complete area clearance across three strategic sectors: Rural Teak Village, North Crossing, and Mossy Brick Ruins.',
    descriptionMm:
      'သစ်တောတောင်ကြား တစ်လျှောက် နယ်မြေရှင်းလင်းရေး ဆောင်ရွက်ပြီး ကျွန်းသစ်ရွာ၊ မြောက်ဘက်တံတားနှင့် ရှေးဟောင်းဘုရားပျက် စစ်နယ်မြေ (၃) ခုလုံးကို သိမ်းပိုက်ထိန်းချုပ်ပါ။',
    locationLabel: 'VALLEY WIDE // VILLAGE • NORTH BRIDGE • RUINS',
    locationLabelMm: 'တောင်ကြားနယ်မြေ // ကျေးရွာ • မြောက်တံတား • ဘုရားပျက်',
    mapId: 'sector_zero',
    prerequisiteMissionId: 'op_02_bridge_defense',
    defaultPlayerFaction: 'TATMADAW',
    recommendedDifficulty: 'VETERAN',
    playerSpawn: { x: 4, z: 6, yaw: 1.2 },
    squadSize: 9,
    timeLimitSec: 660,
    rewards: {
      baseXp: 580,
      baseCredits: 440,
      optionalBonusCredits: 200,
      parDurationSec: 300,
    },
    initialEnemies: [
      // Sector 1: Teak Village neutral garrison (6 soldiers)
      { x: vilX - 4, z: vilZ - 4, yaw: 0.5, role: 'SQUAD_LEADER', patrolRadius: 9, sectorTag: 'sec_village' },
      { x: vilX + 7, z: vilZ + 5, yaw: -1.1, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'sec_village' },
      { x: vilX - 9, z: vilZ + 7, yaw: 2.2, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'sec_village' },
      { x: vilX + 11, z: vilZ - 8, yaw: -0.6, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'sec_village' },
      { x: vilX - 13, z: vilZ - 2, yaw: 1.2, role: 'HEAVY', patrolRadius: 7, sectorTag: 'sec_village' },
      { x: vilX + 3, z: vilZ + 13, yaw: 0.0, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'sec_village' },
      // Sector 2: North River Bridge neutral garrison (6 soldiers)
      { x: northBridgeX - 10, z: LANDMARKS.NORTH_BRIDGE_Z + 2, yaw: -1.5, role: 'HEAVY', patrolRadius: 8, sectorTag: 'sec_bridge' },
      { x: northBridgeX + 10, z: LANDMARKS.NORTH_BRIDGE_Z - 3, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'sec_bridge' },
      { x: northBridgeX - 14, z: LANDMARKS.NORTH_BRIDGE_Z - 6, yaw: -1.2, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'sec_bridge' },
      { x: northBridgeX + 14, z: LANDMARKS.NORTH_BRIDGE_Z + 6, yaw: 1.4, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'sec_bridge' },
      { x: northBridgeX - 6, z: LANDMARKS.NORTH_BRIDGE_Z + 10, yaw: 0.2, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'sec_bridge' },
      { x: northBridgeX + 8, z: LANDMARKS.NORTH_BRIDGE_Z - 11, yaw: 2.8, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'sec_bridge' },
      // Sector 3: Ancient Brick Ruins neutral garrison (6 soldiers)
      { x: ruinX - 4, z: ruinZ - 3, yaw: 0.2, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'sec_ruins' },
      { x: ruinX + 5, z: ruinZ + 4, yaw: -2.4, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'sec_ruins' },
      { x: ruinX - 9, z: ruinZ + 6, yaw: 1.1, role: 'HEAVY', patrolRadius: 7, sectorTag: 'sec_ruins' },
      { x: ruinX + 9, z: ruinZ - 7, yaw: -1.2, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'sec_ruins' },
      { x: ruinX, z: ruinZ + 11, yaw: 0.0, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'sec_ruins' },
      { x: ruinX - 2, z: ruinZ - 11, yaw: 3.1, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'sec_ruins' },
    ],
    waves: [],
    captureZones: [
      {
        id: 'sec_zone_village',
        name: 'SECTOR ALPHA // TEAK VILLAGE',
        nameMm: 'ကဏ္ဍ (က) ကျွန်းသစ်ရွာ နယ်မြေရှင်းလင်းရေး',
        x: vilX,
        z: vilZ,
        radius: 13.5,
        captureDurationSec: 9.0,
        initialOwner: 'ENEMY',
      },
      {
        id: 'sec_zone_bridge',
        name: 'SECTOR BRAVO // NORTH BRIDGE',
        nameMm: 'ကဏ္ဍ (ခ) မြောက်ဘက်တံတား နယ်မြေရှင်းလင်းရေး',
        x: northBridgeX,
        z: LANDMARKS.NORTH_BRIDGE_Z,
        radius: 12.0,
        captureDurationSec: 9.0,
        initialOwner: 'ENEMY',
      },
      {
        id: 'sec_zone_ruins',
        name: 'SECTOR CHARLIE // ANCIENT RUINS',
        nameMm: 'ကဏ္ဍ (ဂ) ရှေးဟောင်းဘုရားပျက် နယ်မြေရှင်းလင်းရေး',
        x: ruinX,
        z: ruinZ,
        radius: 13.0,
        captureDurationSec: 9.0,
        initialOwner: 'ENEMY',
      },
    ],
    objectives: [
      {
        id: 'm3_sec_alpha',
        title: 'Clear & Secure Sector Alpha: Rural Teak Village',
        titleMm: 'ကဏ္ဍ (က) ကျွန်းသစ်ရွာ နယ်မြေရှင်းလင်းရေး ဆောင်ရွက်ပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'sec_zone_village',
      },
      {
        id: 'm3_sec_bravo',
        title: 'Clear & Secure Sector Bravo: North River Crossing',
        titleMm: 'ကဏ္ဍ (ခ) မြောက်ဘက်တံတား နယ်မြေရှင်းလင်းရေး ဆောင်ရွက်ပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'sec_zone_bridge',
      },
      {
        id: 'm3_sec_charlie',
        title: 'Clear & Secure Sector Charlie: Mossy Brick Ruins',
        titleMm: 'ကဏ္ဍ (ဂ) ရှေးဟောင်းဘုရားပျက် နယ်မြေရှင်းလင်းရေး ဆောင်ရွက်ပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'sec_zone_ruins',
      },
      {
        id: 'm3_opt_squad_alive',
        title: 'Keep All Allied Squad Soldiers Alive Until Completion',
        titleMm: 'စစ်ဆင်ရေးပြီးဆုံးသည်အထိ မဟာမိတ်စစ်သည်အားလုံး အသက်ရှင်ပါစေ',
        optional: true,
        kind: 'SQUAD_SURVIVAL',
      },
    ],
  },

  // =========================================================================
  // MISSION 4 (D. RESCUE MISSION) — Unlocks after OP-03
  // =========================================================================
  {
    id: 'op_04_village_rescue',
    orderIndex: 4,
    codeName: 'OP-04 // SILENT CANOPY',
    title: 'CAPTIVE RECON OPERATOR RESCUE',
    titleMm: 'ဖမ်းဆီးခံ ကင်းထောက်စစ်သည် ကယ်ဆယ်ရေး',
    type: 'RESCUE',
    description:
      'Infiltrate the Rural Teak-Stilt Village, locate captive Recon Specialist KESTREL-04, complete the rescue interaction [E], and escort him across the South Bridge to extraction.',
    descriptionMm:
      'ကျွန်းသစ်ရွာအတွင်းသို့ ထိုးဖောက်ဝင်ရောက်ပြီး ဖမ်းဆီးခံထားရသော KESTREL-04 အား [E] နှိပ်၍ ကယ်တင်ကာ တောင်ဘက်တံတားကိုဖြတ်၍ ကယ်ဆယ်ရေးဇုန်သို့ ပို့ဆောင်ပါ။',
    locationLabel: 'WEST VALLEY // RURAL TEAK VILLAGE',
    locationLabelMm: 'အနောက်ဘက်တောင်ကြား // ကျွန်းသစ်ရွာ',
    mapId: 'sector_zero',
    prerequisiteMissionId: 'op_03_valley_sweep',
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    playerSpawn: { x: vilX - 18, z: vilZ - 42, yaw: 3.0 },
    squadSize: 6,
    timeLimitSec: 540,
    rewards: {
      baseXp: 650,
      baseCredits: 500,
      optionalBonusCredits: 225,
      parDurationSec: 270,
    },
    npc: {
      id: 'npc_kestrel_04',
      callsign: 'KESTREL-04',
      mode: 'RESCUE_CAPTIVE',
      startX: vilX + 2,
      startZ: vilZ - 2,
      maxHp: 220,
      waypoints: [
        [vilX + 20, vilZ + 3],
        [southBridgeX - 14, LANDMARKS.SOUTH_BRIDGE_Z - 1],
        [southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z],
        [southBridgeX + 14, LANDMARKS.SOUTH_BRIDGE_Z],
        [southBridgeX + 20, LANDMARKS.SOUTH_BRIDGE_Z],
      ],
      extractionRadius: 9.5,
    },
    initialEnemies: [
      { x: vilX - 8, z: vilZ - 14, yaw: 3.1, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX + 9, z: vilZ - 6, yaw: 1.4, role: 'SQUAD_LEADER', patrolRadius: 7, sectorTag: 'village' },
      { x: vilX - 5, z: vilZ + 9, yaw: -0.6, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX + 15, z: vilZ + 8, yaw: -1.5, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'village' },
      { x: vilX - 15, z: vilZ + 2, yaw: 1.5, role: 'HEAVY', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX + 4, z: vilZ - 18, yaw: 2.9, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'village' },
      { x: vilX - 2, z: vilZ + 18, yaw: 0.1, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX + 18, z: vilZ - 12, yaw: -1.2, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'village' },
      { x: vilX + 12, z: vilZ + 18, yaw: -0.8, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'village' },
      { x: southBridgeX - 4, z: LANDMARKS.SOUTH_BRIDGE_Z - 3, yaw: 1.5, role: 'HEAVY', patrolRadius: 7, sectorTag: 'bridge' },
      { x: southBridgeX - 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 5, yaw: 1.6, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'bridge' },
      { x: southBridgeX + 8, z: LANDMARKS.SOUTH_BRIDGE_Z - 6, yaw: 1.5, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'bridge' },
      { x: southBridgeX + 10, z: LANDMARKS.SOUTH_BRIDGE_Z + 8, yaw: 1.4, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'bridge' },
      { x: southBridgeX - 18, z: LANDMARKS.SOUTH_BRIDGE_Z - 9, yaw: 1.8, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'bridge' },
    ],
    waves: [],
    captureZones: [],
    objectives: [
      {
        id: 'm4_locate_npc',
        title: 'Infiltrate Teak Village & Locate Captive KESTREL-04',
        titleMm: 'ကျွန်းသစ်ရွာသို့ ဝင်ရောက်ပြီး KESTREL-04 ကို ရှာဖွေပါ',
        optional: false,
        kind: 'REACH_AREA',
        areaPos: [vilX + 2, vilZ - 2],
        areaRadius: 12,
        sequentialStep: 1,
      },
      {
        id: 'm4_rescue_npc',
        title: 'Hold [E] Beside KESTREL-04 to Free Recon Specialist',
        titleMm: 'KESTREL-04 အနီးတွင် [E] ဖိထား၍ ကယ်တင်ပါ',
        optional: false,
        kind: 'RESCUE_INTERACT',
        sequentialStep: 2,
      },
      {
        id: 'm4_extract_npc',
        title: 'Escort KESTREL-04 Safely Across South Bridge to Extraction Zone',
        titleMm: 'KESTREL-04 အား တောင်ဘက်တံတားမှတစ်ဆင့် ကယ်ဆယ်ရေးဇုန်သို့ ပို့ဆောင်ပါ',
        optional: false,
        kind: 'EXTRACT_NPC',
        sequentialStep: 3,
      },
      {
        id: 'm4_opt_stealth',
        title: 'Reach Village Perimeter Before Triggering Enemy Combat Alert',
        titleMm: 'ရန်သူ တိုက်ပွဲသတိပေးချက် မမြည်မီ ရွာအနီးသို့ တိတ်တဆိတ် ချဉ်းကပ်ပါ',
        optional: true,
        kind: 'STEALTH_APPROACH',
        areaPos: [vilX + 2, vilZ - 2],
        areaRadius: 22,
      },
    ],
  },

  // =========================================================================
  // MISSION 5 (E. ESCORT MISSION) — Unlocks after OP-04
  // =========================================================================
  {
    id: 'op_05_convoy_escort',
    orderIndex: 5,
    codeName: 'OP-05 // GOLDEN TRAIL',
    title: 'ALLIED FIELD ENVOY ESCORT',
    titleMm: 'ဆက်သွယ်ရေးအရာရှိ လုံခြုံရေး လိုက်ပါပို့ဆောင်မှု',
    type: 'ESCORT',
    description:
      'Stay close to Allied Field Comms Officer ENVOY-DELTA and protect him from river ambush squads as he advances from the West Road to the Eastern Ridge.',
    descriptionMm:
      'မဟာမိတ် ဆက်သွယ်ရေးအရာရှိ ENVOY-DELTA အနီးမှ လိုက်ပါကာကွယ်ပြီး မြစ်ကူးတံတား ခြုံခိုတိုက်ခိုက်မှုများကို ရှင်းလင်းလျက် အရှေ့ဘက်ကုန်းကြောသို့ ပို့ဆောင်ပါ။',
    locationLabel: 'CENTRAL CORRIDOR // RIVER CROSSING TO EAST RIDGE',
    locationLabelMm: 'ဗဟိုစစ်ကြောင်းလမ်း // မြစ်ကူးတံတားမှ အရှေ့ဘက်ကုန်းကြော',
    mapId: 'sector_zero',
    prerequisiteMissionId: 'op_04_village_rescue',
    defaultPlayerFaction: 'TATMADAW',
    recommendedDifficulty: 'ELITE',
    playerSpawn: { x: -34, z: 36, yaw: -1.45 },
    squadSize: 8,
    timeLimitSec: 540,
    rewards: {
      baseXp: 720,
      baseCredits: 560,
      optionalBonusCredits: 250,
      parDurationSec: 280,
    },
    npc: {
      id: 'npc_envoy_delta',
      callsign: 'ENVOY-DELTA',
      mode: 'ESCORT_VIP',
      startX: -30,
      startZ: 37,
      maxHp: 260,
      waypoints: [
        [-16, 36],
        [southBridgeX - 12, LANDMARKS.SOUTH_BRIDGE_Z],
        [southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z],
        [southBridgeX + 14, LANDMARKS.SOUTH_BRIDGE_Z],
        [32, 12],
      ],
      extractionRadius: 9.5,
    },
    initialEnemies: [
      { x: southBridgeX - 6, z: LANDMARKS.SOUTH_BRIDGE_Z - 8, yaw: 1.1, role: 'RIFLEMAN', patrolRadius: 7 },
      { x: southBridgeX + 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 4, yaw: 1.6, role: 'AIR_FORCE', patrolRadius: 8 },
      { x: southBridgeX + 16, z: LANDMARKS.SOUTH_BRIDGE_Z - 10, yaw: 1.4, role: 'HEAVY', patrolRadius: 7 },
      { x: 22, z: 18, yaw: 1.8, role: 'SQUAD_LEADER', patrolRadius: 9 },
      { x: 30, z: 6, yaw: 0.8, role: 'SUPPORT', patrolRadius: 8 },
      { x: southBridgeX - 10, z: LANDMARKS.SOUTH_BRIDGE_Z + 9, yaw: 1.7, role: 'RIFLEMAN', patrolRadius: 8 },
      { x: southBridgeX + 10, z: LANDMARKS.SOUTH_BRIDGE_Z - 14, yaw: 1.3, role: 'SUPPORT', patrolRadius: 8 },
      { x: southBridgeX + 22, z: LANDMARKS.SOUTH_BRIDGE_Z + 8, yaw: 1.6, role: 'AIR_FORCE', patrolRadius: 9 },
      { x: 16, z: 26, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 8 },
      { x: 26, z: 24, yaw: 1.9, role: 'HEAVY', patrolRadius: 8 },
      { x: 36, z: 16, yaw: 1.4, role: 'SQUAD_LEADER', patrolRadius: 8 },
      { x: 20, z: 2, yaw: 0.5, role: 'RIFLEMAN', patrolRadius: 9 },
      { x: 38, z: 4, yaw: 1.1, role: 'SUPPORT', patrolRadius: 8 },
      { x: 28, z: -4, yaw: 0.4, role: 'AIR_FORCE', patrolRadius: 8 },
    ],
    waves: [],
    captureZones: [],
    objectives: [
      {
        id: 'm5_escort_destination',
        title: 'Keep ENVOY-DELTA Alive & Escort Him to Eastern Ridge Extraction',
        titleMm: 'ENVOY-DELTA အား ဘေးကင်းစွာ အရှေ့ဘက်ကုန်းကြောသို့ လိုက်ပါပို့ဆောင်ပါ',
        optional: false,
        kind: 'EXTRACT_NPC',
      },
      {
        id: 'm5_opt_envoy_hp',
        title: 'Complete Escort with ENVOY-DELTA Above 70% Health',
        titleMm: 'ENVOY-DELTA ကျန်းမာရေး ၇၀% အထက်ဖြင့် ပို့ဆောင်မှု ပြီးမြောက်ပါစေ',
        optional: true,
        kind: 'PROTECT_INTEGRITY',
        targetCount: 70,
      },
    ],
  },

  // =========================================================================
  // MISSION 6 (F. SURVIVAL MISSION) — Unlocks after OP-05
  // =========================================================================
  {
    id: 'op_06_ruins_survival',
    orderIndex: 6,
    codeName: 'OP-06 // LAST BASTION',
    title: 'ANCIENT RUINS LAST STAND & CLEARANCE',
    titleMm: 'နောက်ဆုံးခံစစ်နှင့် နယ်မြေရှင်းလင်းရေး',
    type: 'SURVIVAL',
    description:
      'Hold the Mossy Brick Jungle Ruins with your squad against converging elite assault units and Heavy RPG teams until extraction airlift arrives.',
    descriptionMm:
      'ရှေးဟောင်းအုတ်ဘုရားပျက် နယ်မြေတွင် သင့်တပ်စိတ်နှင့်အတူ အခိုင်အမာ ခံစစ်ယူပြီး ဝိုင်းပတ်တိုက်ခိုက်လာသော ရန်သူ့အထူးတပ်ဖွဲ့များကို အချိန်ပြည့်သည်အထိ ကြံ့ကြံ့ခံ ချေမှုန်းပါ။',
    locationLabel: 'SOUTH-EAST CLEARING // ANCIENT BRICK RUINS',
    locationLabelMm: 'အရှေ့တောင်ဘက်လွင်ပြင် // ရှေးဟောင်းဘုရားပျက်',
    mapId: 'sector_zero',
    prerequisiteMissionId: 'op_05_convoy_escort',
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'ELITE',
    playerSpawn: { x: ruinX, z: ruinZ + 2, yaw: 0.0 },
    squadSize: 9,
    timeLimitSec: 300,
    survivalDurationSec: 90,
    prepGraceSec: 7.0,
    rewards: {
      baseXp: 850,
      baseCredits: 680,
      optionalBonusCredits: 300,
      parDurationSec: 120,
    },
    initialEnemies: [
      { x: ruinX - 24, z: ruinZ - 18, yaw: -0.7, role: 'RIFLEMAN', patrolRadius: 8 },
      { x: ruinX + 24, z: ruinZ - 16, yaw: 0.7, role: 'RIFLEMAN', patrolRadius: 8 },
      { x: ruinX - 24, z: ruinZ + 20, yaw: -2.3, role: 'SUPPORT', patrolRadius: 8 },
      { x: ruinX + 24, z: ruinZ + 20, yaw: 2.3, role: 'SQUAD_LEADER', patrolRadius: 8 },
    ],
    waves: [
      {
        triggerDelaySec: 7.0,
        spawns: [
          { x: ruinX - 28, z: ruinZ - 20, yaw: -0.6, role: 'SQUAD_LEADER', patrolRadius: 6 },
          { x: ruinX + 28, z: ruinZ - 18, yaw: 0.6, role: 'SUPPORT', patrolRadius: 6 },
          { x: ruinX, z: ruinZ - 32, yaw: 3.14, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: ruinX - 18, z: ruinZ - 30, yaw: -0.3, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: ruinX + 18, z: ruinZ - 30, yaw: 0.3, role: 'HEAVY', patrolRadius: 6 },
          { x: ruinX, z: ruinZ + 32, yaw: 0.0, role: 'RIFLEMAN', patrolRadius: 6 },
        ],
      },
      {
        triggerDelaySec: 22.0,
        spawns: [
          { x: ruinX - 30, z: ruinZ + 18, yaw: -2.2, role: 'HEAVY', patrolRadius: 6 },
          { x: ruinX + 30, z: ruinZ + 16, yaw: 2.2, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: ruinX + 4, z: ruinZ - 34, yaw: 3.14, role: 'SUPPORT', patrolRadius: 6 },
          { x: ruinX - 32, z: ruinZ - 4, yaw: -1.5, role: 'SQUAD_LEADER', patrolRadius: 6 },
          { x: ruinX + 32, z: ruinZ - 4, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: ruinX - 12, z: ruinZ + 32, yaw: -0.2, role: 'SUPPORT', patrolRadius: 6 },
          { x: ruinX + 12, z: ruinZ + 32, yaw: 0.2, role: 'RIFLEMAN', patrolRadius: 6 },
        ],
      },
      {
        triggerDelaySec: 25.0,
        spawns: [
          { x: ruinX - 26, z: ruinZ - 26, yaw: -0.8, role: 'HEAVY', patrolRadius: 6 },
          { x: ruinX + 26, z: ruinZ - 26, yaw: 0.8, role: 'SQUAD_LEADER', patrolRadius: 6 },
          { x: ruinX - 2, z: ruinZ + 32, yaw: 0.0, role: 'SUPPORT', patrolRadius: 6 },
          { x: ruinX - 34, z: ruinZ + 8, yaw: -1.8, role: 'HEAVY', patrolRadius: 6 },
          { x: ruinX + 34, z: ruinZ + 8, yaw: 1.8, role: 'SUPPORT', patrolRadius: 6 },
          { x: ruinX - 16, z: ruinZ - 34, yaw: -0.4, role: 'RIFLEMAN', patrolRadius: 6 },
          { x: ruinX + 16, z: ruinZ - 34, yaw: 0.4, role: 'RIFLEMAN', patrolRadius: 6 },
        ],
      },
    ],
    captureZones: [],
    objectives: [
      {
        id: 'm6_survive_clock',
        title: 'Survive Hostile Siege at Ancient Ruins (90s)',
        titleMm: 'ရှေးဟောင်းဘုရားပျက်တွင် ရန်သူ့ဝိုင်းပတ်တိုက်ခိုက်မှုကို (၉၀ စက္ကန့်) ကြံ့ကြံ့ခံပါ',
        optional: false,
        kind: 'SURVIVE_TIMER',
        targetCount: 90,
      },
      {
        id: 'm6_opt_eliminations',
        title: 'Neutralize At Least 6 Siege Attackers',
        titleMm: 'လာရောက်တိုက်ခိုက်သော ရန်သူ အနည်းဆုံး (၆) ဦးကို ချေမှုန်းရှင်းလင်းပါ',
        optional: true,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 6,
      },
    ],
  },

  // =========================================================================
  // MISSION 7 (MYANMAR CONFLICT ARCHETYPE // VALLEY CONVOY AMBUSH)
  // "တောင်ကြားထဲမှာနေရာယူထားပြီး ရန်သူကားလာကိုတိုက်ခိုက်"
  // =========================================================================
  {
    id: 'op_07_valley_ambush',
    orderIndex: 7,
    codeName: 'OP-07 // GORGE AMBUSH',
    title: 'VALLEY ROAD CONVOY AMBUSH',
    titleMm: 'တောင်ကြား ချုံခိုတိုက်ပွဲ (ရန်သူ့ယာဉ်တန်း ဖြတ်တောက်တိုက်ခိုက်ရေး)',
    type: 'CONVOY_AMBUSH',
    description:
      'Take concealed firing positions on the Valley Ridge Overlook above the mountain pass road. Wait as the incoming enemy armored convoy enters the gorge, destroy all 3 military vehicles, and eliminate escort guards.',
    descriptionMm:
      'တောင်ကြား ကားလမ်းအပေါ်စီး ကုန်းစောင်းတွင် ချုံခိုနေရာယူထားပါ။ တောင်ကြားလမ်းအတိုင်း ချဉ်းကပ်လာသော ရန်သူ့စစ်ကားနှင့် သံချပ်ကာယာဉ်တန်း (၃) စီးလုံးကို ပစ်ခတ်ဖျက်ဆီးပြီး ယာဉ်တန်းစောင့် ရန်သူများကို ချေမှုန်းပါ။',
    locationLabel: 'CENTRAL VALLEY PASS // CONVOY CORRIDOR',
    locationLabelMm: 'တောင်ကြား စစ်ကြောင်းကားလမ်း // ချုံခိုကုန်းစောင်း',
    mapId: 'sector_zero',
    prerequisiteMissionId: null,
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    playerSpawn: { x: -24, z: -2, yaw: -0.75 },
    squadSize: 8,
    timeLimitSec: 540,
    rewards: {
      baseXp: 760,
      baseCredits: 620,
      optionalBonusCredits: 260,
      parDurationSec: 260,
    },
    convoyVehicles: [
      {
        id: 'convoy_lead_truck',
        kind: 'TRUCK',
        callsign: 'CONVOY-LEAD TRUCK',
        maxHp: 145,
        speedMps: 4.1,
        startDelaySec: 4.0,
        waypoints: [
          [42, sampleMainRoadZ(42)],
          [24, sampleMainRoadZ(24)],
          [southBridgeX + 10, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX - 16, sampleMainRoadZ(southBridgeX - 16)],
          [-32, sampleMainRoadZ(-32)],
        ],
      },
      {
        id: 'convoy_escort_apc',
        kind: 'APC',
        callsign: 'ARMORED ESCORT APC',
        maxHp: 190,
        speedMps: 3.9,
        startDelaySec: 6.5,
        waypoints: [
          [48, sampleMainRoadZ(48)],
          [28, sampleMainRoadZ(28)],
          [southBridgeX + 14, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX - 12, sampleMainRoadZ(southBridgeX - 12)],
          [-24, sampleMainRoadZ(-24)],
        ],
      },
      {
        id: 'convoy_rear_truck',
        kind: 'TRUCK',
        callsign: 'MUNITIONS SUPPLY TRUCK',
        maxHp: 145,
        speedMps: 3.8,
        startDelaySec: 9.0,
        waypoints: [
          [52, sampleMainRoadZ(52)],
          [32, sampleMainRoadZ(32)],
          [southBridgeX + 16, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX + 4, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX - 8, sampleMainRoadZ(southBridgeX - 8)],
          [-16, sampleMainRoadZ(-16)],
        ],
      },
    ],
    initialEnemies: [
      { x: 18, z: sampleMainRoadZ(18) - 5, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 10, sectorTag: 'convoy' },
      { x: 22, z: sampleMainRoadZ(22) + 6, yaw: 1.6, role: 'SUPPORT', patrolRadius: 9, sectorTag: 'convoy' },
      { x: southBridgeX + 8, z: LANDMARKS.SOUTH_BRIDGE_Z - 6, yaw: 1.4, role: 'SQUAD_LEADER', patrolRadius: 9, sectorTag: 'convoy' },
      { x: southBridgeX + 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 7, yaw: 1.5, role: 'HEAVY', patrolRadius: 8, sectorTag: 'convoy' },
      { x: southBridgeX - 6, z: LANDMARKS.SOUTH_BRIDGE_Z - 8, yaw: 1.3, role: 'RIFLEMAN', patrolRadius: 10, sectorTag: 'convoy' },
      { x: southBridgeX - 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 8, yaw: 1.8, role: 'RIFLEMAN', patrolRadius: 10, sectorTag: 'convoy' },
      { x: -16, z: sampleMainRoadZ(-16) - 6, yaw: 2.1, role: 'AIR_FORCE', patrolRadius: 9, sectorTag: 'convoy' },
      { x: -20, z: sampleMainRoadZ(-20) + 7, yaw: 1.9, role: 'SUPPORT', patrolRadius: 9, sectorTag: 'convoy' },
      { x: 28, z: sampleMainRoadZ(28) - 8, yaw: 1.4, role: 'HEAVY', patrolRadius: 9, sectorTag: 'convoy' },
      { x: 34, z: sampleMainRoadZ(34) + 6, yaw: 1.6, role: 'RIFLEMAN', patrolRadius: 10, sectorTag: 'convoy' },
      { x: 10, z: 16, yaw: 2.4, role: 'SQUAD_LEADER', patrolRadius: 9, sectorTag: 'convoy' },
      { x: -4, z: 18, yaw: 2.6, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'convoy' },
    ],
    waves: [],
    captureZones: [],
    objectives: [
      {
        id: 'm7_ambush_position',
        title: 'Take Valley Ridge Ambush Position Overlooking Road',
        titleMm: 'တောင်ကြား ကားလမ်းအပေါ်စီး ချုံခိုနေရာသို့ နေရာယူပါ',
        optional: false,
        kind: 'REACH_AREA',
        areaPos: [-12, 6],
        areaRadius: 17,
        sequentialStep: 1,
      },
      {
        id: 'm7_destroy_convoy',
        title: 'Ambush & Destroy Incoming Enemy Convoy Vehicles (3 Vehicles)',
        titleMm: 'ချဉ်းကပ်လာသော ရန်သူ့စစ်ကားနှင့် သံချပ်ကာယာဉ်တန်း (၃) စီးကို ဖျက်ဆီးပါ',
        optional: false,
        kind: 'DESTROY_VEHICLE',
        targetCount: 3,
        sequentialStep: 2,
      },
      {
        id: 'm7_clear_escorts',
        title: 'Neutralize Convoy Escort Guards (10 Hostiles)',
        titleMm: 'ယာဉ်တန်းစောင့် ရန်သူတပ်ဖွဲ့ (၁၀) ဦးကို ချေမှုန်းရှင်းလင်းပါ',
        optional: false,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 10,
        sequentialStep: 3,
      },
      {
        id: 'm7_opt_squad_survival',
        title: 'Complete Convoy Ambush With Zero Allied Squad Casualties',
        titleMm: 'မဟာမိတ်တပ်စိတ် အကျအဆုံးမရှိဘဲ ချုံခိုတိုက်ပွဲကို အောင်မြင်ပါစေ',
        optional: true,
        kind: 'SQUAD_SURVIVAL',
      },
    ],
  },

  // =========================================================================
  // MISSION 8 (MYANMAR CONFLICT ARCHETYPE // VILLAGE CIVILIAN RESCUE)
  // "ရွာထဲကရန်သူတွေကိုတိုက်ပြီး ပြည်သူတွေကိုကယ်ထုတ်"
  // =========================================================================
  {
    id: 'op_08_village_civilian_rescue',
    orderIndex: 8,
    codeName: 'OP-08 // SAFE HARBOR',
    title: 'VILLAGE CLEARANCE & CIVILIAN RESCUE',
    titleMm: 'ကျေးရွာရှင်းလင်းရေးနှင့် ပြည်သူများ ကယ်ထုတ်ရေး',
    type: 'RESCUE',
    description:
      'Assault the enemy occupation force holding the Rural Teak-Stilt Village, neutralize the village garrison, hold [E] to free trapped Villagers at the central stone well, and escort them safely across South Bridge to extraction.',
    descriptionMm:
      'ကျွန်းသစ်ကျေးရွာအတွင်း တပ်စွဲထားသော ရန်သူတပ်ဖွဲ့များကို တိုက်ခိုက်ရှင်းလင်းပြီး ရွာလယ်တွင် ပိတ်မိနေသော ပြည်သူများကို [E] ဖိ၍ ကယ်ထုတ်ကာ တောင်ဘက်တံတားမှတစ်ဆင့် ဘေးကင်းရာသို့ ပို့ဆောင်ပါ။',
    locationLabel: 'WEST VALLEY // OCCUPIED RURAL TEAK VILLAGE',
    locationLabelMm: 'အနောက်တောင်ကြား // ကျွန်းသစ်ကျေးရွာ',
    mapId: 'sector_zero',
    prerequisiteMissionId: null,
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'VETERAN',
    playerSpawn: { x: vilX - 30, z: vilZ + 24, yaw: -2.4 },
    squadSize: 8,
    timeLimitSec: 600,
    rewards: {
      baseXp: 800,
      baseCredits: 660,
      optionalBonusCredits: 280,
      parDurationSec: 280,
    },
    npc: {
      id: 'npc_villagers_group',
      callsign: 'VILLAGERS-GROUP',
      mode: 'RESCUE_CAPTIVE',
      startX: vilX - 1,
      startZ: vilZ + 1,
      maxHp: 280,
      waypoints: [
        [vilX + 20, vilZ + 3],
        [southBridgeX - 14, LANDMARKS.SOUTH_BRIDGE_Z - 1],
        [southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z],
        [southBridgeX + 16, LANDMARKS.SOUTH_BRIDGE_Z],
        [southBridgeX + 24, LANDMARKS.SOUTH_BRIDGE_Z + 2],
      ],
      extractionRadius: 10.0,
    },
    initialEnemies: [
      { x: vilX - 10, z: vilZ + 10, yaw: 2.3, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'village' },
      { x: vilX + 6, z: vilZ - 8, yaw: 1.6, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX - 6, z: vilZ - 10, yaw: 3.0, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX + 12, z: vilZ + 7, yaw: -1.4, role: 'HEAVY', patrolRadius: 7, sectorTag: 'village' },
      { x: vilX - 14, z: vilZ - 2, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'village' },
      { x: vilX + 2, z: vilZ + 14, yaw: 0.2, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX + 16, z: vilZ - 12, yaw: -1.1, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'village' },
      { x: vilX - 16, z: vilZ + 14, yaw: 2.0, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'village' },
      { x: vilX + 10, z: vilZ + 18, yaw: -0.7, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'village' },
      { x: southBridgeX - 12, z: LANDMARKS.SOUTH_BRIDGE_Z - 4, yaw: 1.6, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'bridge' },
      { x: southBridgeX - 4, z: LANDMARKS.SOUTH_BRIDGE_Z + 5, yaw: 1.5, role: 'HEAVY', patrolRadius: 7, sectorTag: 'bridge' },
      { x: southBridgeX + 8, z: LANDMARKS.SOUTH_BRIDGE_Z - 5, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'bridge' },
      { x: southBridgeX + 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 7, yaw: 1.4, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'bridge' },
    ],
    waves: [],
    captureZones: [],
    objectives: [
      {
        id: 'm8_clear_village_enemies',
        title: 'Fight & Clear Occupying Enemy Garrison in Village (10 Hostiles)',
        titleMm: 'ရွာထဲရှိ ရန်သူတပ်ဖွဲ့ (၁၀) ဦးကို တိုက်ခိုက်ရှင်းလင်းပါ',
        optional: false,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 10,
        sequentialStep: 1,
      },
      {
        id: 'm8_free_civilians',
        title: 'Hold [E] Near Trapped Civilians (VILLAGERS-GROUP) to Evacuate',
        titleMm: 'ရွာလယ်ရှိ ပြည်သူများ (VILLAGERS-GROUP) အနီး [E] ဖိ၍ ကယ်ထုတ်ပါ',
        optional: false,
        kind: 'RESCUE_INTERACT',
        sequentialStep: 2,
      },
      {
        id: 'm8_extract_civilians',
        title: 'Escort Civilians Across South Bridge to Safe Extraction Zone',
        titleMm: 'ပြည်သူများအား တောင်ဘက်တံတားမှ ဘေးကင်းရာ ကယ်ဆယ်ရေးဇုန်သို့ ပို့ဆောင်ပါ',
        optional: false,
        kind: 'EXTRACT_NPC',
        sequentialStep: 3,
      },
      {
        id: 'm8_opt_civilian_safety',
        title: 'Keep Rescued Civilians Above 75% Safety Integrity',
        titleMm: 'ကယ်ထုတ်ထားသော ပြည်သူများ ဘေးကင်းလုံခြုံမှု ၇၅% အထက် ထိန်းသိမ်းပါ',
        optional: true,
        kind: 'PROTECT_INTEGRITY',
        targetCount: 75,
      },
    ],
  },

  // =========================================================================
  // MISSION 9 (MYANMAR CONFLICT ARCHETYPE // HIGHLAND STRATEGIC BASE RAID)
  // "ဗျူဟာကုန်း တောင်ကုန်းစခန်း သိမ်းပိုက်ရေး"
  // =========================================================================
  {
    id: 'op_09_hilltop_assault',
    orderIndex: 9,
    codeName: 'OP-09 // HIGHLAND CREST',
    title: 'STRATEGIC HILLTOP BASE ASSAULT',
    titleMm: 'ဗျူဟာကုန်း တောင်ကုန်းစခန်း သိမ်းပိုက်ရေး',
    type: 'OUTPOST_CAPTURE',
    description:
      'Climb the steep NE Mountain Ridge through bunker crossfire, clear hilltop defenders, destroy 2 armored artillery-support vehicles guarding the crest, and capture the Tactical Hilltop Battery.',
    descriptionMm:
      'အရှေ့မြောက်ဘက် တောင်ကြောပေါ်ရှိ ခံတပ်ဗျူဟာကုန်းသို့ တက်ရောက်တိုက်ခိုက်ပြီး တောင်ကုန်းစောင့် ရန်သူများနှင့် သံချပ်ကာယာဉ် (၂) စီးကို ချေမှုန်းကာ ဗျူဟာကုန်းစခန်းကို သိမ်းပိုက်ပါ။',
    locationLabel: 'NE HIGHLAND RIDGE // ARTILLERY OVERLOOK',
    locationLabelMm: 'အရှေ့မြောက် ဗျူဟာကုန်း // တောင်ကုန်းစစ်စခန်း',
    mapId: 'sector_zero',
    prerequisiteMissionId: null,
    defaultPlayerFaction: 'TATMADAW',
    recommendedDifficulty: 'ELITE',
    playerSpawn: { x: 24, z: -56, yaw: -0.7 },
    squadSize: 9,
    timeLimitSec: 600,
    rewards: {
      baseXp: 880,
      baseCredits: 720,
      optionalBonusCredits: 320,
      parDurationSec: 300,
    },
    convoyVehicles: [
      {
        id: 'hilltop_support_truck',
        kind: 'TRUCK',
        callsign: 'HILLTOP AMMO TRUCK',
        maxHp: 140,
        speedMps: 0,
        startDelaySec: 0,
        waypoints: [[56, -72]],
      },
      {
        id: 'hilltop_guard_apc',
        kind: 'APC',
        callsign: 'CREST ARMORED APC',
        maxHp: 185,
        speedMps: 0,
        startDelaySec: 0,
        waypoints: [[68, -88]],
      },
    ],
    initialEnemies: [
      { x: 40, z: -68, yaw: 2.3, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'hilltop' },
      { x: 48, z: -74, yaw: 2.1, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'hilltop' },
      { x: 54, z: -82, yaw: 2.5, role: 'HEAVY', patrolRadius: 8, sectorTag: 'hilltop' },
      { x: 60, z: -78, yaw: 1.9, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'hilltop' },
      { x: 64, z: -84, yaw: 2.2, role: 'HEAVY', patrolRadius: 7, sectorTag: 'hilltop' },
      { x: 70, z: -80, yaw: 1.8, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'hilltop' },
      { x: 66, z: -92, yaw: 2.9, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'hilltop' },
      { x: 58, z: -90, yaw: 2.6, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'hilltop' },
      { x: 74, z: -88, yaw: 2.0, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'hilltop' },
      { x: 50, z: -64, yaw: 2.1, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'hilltop' },
      { x: 76, z: -74, yaw: 1.4, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'hilltop' },
      { x: 62, z: -68, yaw: 2.0, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'hilltop' },
    ],
    waves: [],
    captureZones: [
      {
        id: 'zone_ne_hilltop',
        name: 'STRATEGIC HILLTOP CREST [H]',
        nameMm: 'ဗျူဟာကုန်း ခံတပ်ထိပ် [H]',
        x: 64,
        z: -84,
        radius: 14.0,
        captureDurationSec: 11.0,
        initialOwner: 'ENEMY',
        requiredEnemiesDefeatedInSector: { sectorTag: 'hilltop', count: 8 },
      },
    ],
    objectives: [
      {
        id: 'm9_clear_ridge_garrison',
        title: 'Assault Mountain Ridge & Neutralize Hilltop Garrison (10 Hostiles)',
        titleMm: 'တောင်ကုန်းစောင့် ရန်သူတပ်ဖွဲ့ (၁၀) ဦးကို တိုက်ခိုက်ချေမှုန်းပါ',
        optional: false,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 10,
        sequentialStep: 1,
      },
      {
        id: 'm9_destroy_hill_armor',
        title: 'Destroy Armored Support APC & Ammo Truck on the Ridge (2 Vehicles)',
        titleMm: 'တောင်ကုန်းပေါ်ရှိ ရန်သူ့သံချပ်ကာယာဉ်နှင့် ခဲယမ်းကား (၂) စီးကို ဖျက်ဆီးပါ',
        optional: false,
        kind: 'DESTROY_VEHICLE',
        targetCount: 2,
        sequentialStep: 2,
      },
      {
        id: 'm9_capture_hilltop',
        title: 'Capture & Hold Strategic Hilltop Command Zone',
        titleMm: 'ဗျူဟာကုန်း ကွပ်ကဲရေးစခန်းကို သိမ်းပိုက်ထိန်းချုပ်ပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'zone_ne_hilltop',
        sequentialStep: 3,
      },
      {
        id: 'm9_opt_zero_losses',
        title: 'Complete Highland Assault With Zero Allied Casualties',
        titleMm: 'မဟာမိတ်စစ်သည် အကျအဆုံးမရှိဘဲ ဗျူဟာကုန်းကို သိမ်းပိုက်ပါ',
        optional: true,
        kind: 'SQUAD_SURVIVAL',
      },
    ],
  },

  // =========================================================================
  // MISSION 10 (MYANMAR CONFLICT ARCHETYPE // TOWN LIBERATION SIEGE)
  // "မြို့သိမ်းတိုက်ပွဲ"
  // =========================================================================
  {
    id: 'op_10_town_capture',
    orderIndex: 10,
    codeName: 'OP-10 // LIBERATION DAWN',
    title: 'GARRISON TOWN LIBERATION SIEGE',
    titleMm: 'မြို့သိမ်းတိုက်ပွဲ (ဗျူဟာမြောက် စစ်ဆေးရေးဂိတ်နှင့် ဌာနချုပ် သိမ်းပိုက်ရေး)',
    type: 'TOWN_CAPTURE',
    description:
      'Execute a full-scale combined-arms Town Capture operation: breach the West Highway Checkpoint, break through the East Bridgehead Garrison, crush the defending battalion & counter-attack wave, and capture Town Command HQ.',
    descriptionMm:
      'မြို့သိမ်းတိုက်ပွဲ စစ်ဆင်ရေးကြီး ဆင်နွှဲပါ — မြို့ဝင် စစ်ဆေးရေးဂိတ်၊ တံတားထိပ် ခံတပ်နှင့် မြို့လယ်တပ်ဖွဲ့များကို ဖြိုခွင်းပြီး နောက်ဆုံး မြို့သိမ်း ဌာနချုပ်ကို သိမ်းပိုက်အလံတင်ပါ။',
    locationLabel: 'GARRISON TOWN CORRIDOR // CHECKPOINT TO COMMAND HQ',
    locationLabelMm: 'မြို့ပြစစ်ဆင်ရေးနယ်မြေ // စစ်ဆေးရေးဂိတ်မှ ဌာနချုပ်အထိ',
    mapId: 'sector_zero',
    prerequisiteMissionId: null,
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'ELITE',
    playerSpawn: { x: southBridgeX - 36, z: LANDMARKS.SOUTH_BRIDGE_Z + 12, yaw: -1.4 },
    squadSize: 10,
    timeLimitSec: 720,
    rewards: {
      baseXp: 1050,
      baseCredits: 900,
      optionalBonusCredits: 400,
      parDurationSec: 360,
    },
    initialEnemies: [
      // Sector 1: West Highway Gate Checkpoint
      { x: southBridgeX - 18, z: LANDMARKS.SOUTH_BRIDGE_Z - 4, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 8, sectorTag: 'town_west' },
      { x: southBridgeX - 12, z: LANDMARKS.SOUTH_BRIDGE_Z + 5, yaw: 1.6, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'town_west' },
      { x: southBridgeX - 15, z: LANDMARKS.SOUTH_BRIDGE_Z - 11, yaw: 1.4, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'town_west' },
      // Sector 2: East Bridgehead Garrison & Police Post
      { x: southBridgeX + 14, z: LANDMARKS.SOUTH_BRIDGE_Z - 5, yaw: 1.5, role: 'HEAVY', patrolRadius: 8, sectorTag: 'town_bridge' },
      { x: southBridgeX + 20, z: LANDMARKS.SOUTH_BRIDGE_Z + 4, yaw: 1.6, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'town_bridge' },
      { x: southBridgeX + 24, z: LANDMARKS.SOUTH_BRIDGE_Z - 10, yaw: 1.7, role: 'AIR_FORCE', patrolRadius: 9, sectorTag: 'town_bridge' },
      { x: southBridgeX + 28, z: LANDMARKS.SOUTH_BRIDGE_Z + 9, yaw: 1.4, role: 'SUPPORT', patrolRadius: 9, sectorTag: 'town_bridge' },
      // Sector 3: Garrison Command HQ & Barracks
      { x: campX - 18, z: campZ + 4, yaw: 1.3, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'town_hq' },
      { x: campX - 10, z: campZ - 8, yaw: 1.5, role: 'HEAVY', patrolRadius: 8, sectorTag: 'town_hq' },
      { x: campX, z: campZ + 2, yaw: 1.2, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'town_hq' },
      { x: campX + 8, z: campZ + 12, yaw: -1.3, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'town_hq' },
      { x: campX + 14, z: campZ - 6, yaw: -1.6, role: 'HEAVY', patrolRadius: 8, sectorTag: 'town_hq' },
      { x: campX - 4, z: campZ + 18, yaw: 0.2, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'town_hq' },
      { x: campX + 18, z: campZ + 6, yaw: -1.7, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'town_hq' },
      { x: campX - 20, z: campZ - 14, yaw: 2.1, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'town_hq' },
      { x: campX + 4, z: campZ - 18, yaw: 2.8, role: 'SUPPORT', patrolRadius: 9, sectorTag: 'town_hq' },
    ],
    waves: [],
    captureZones: [
      {
        id: 'zone_town_west_gate',
        name: 'SECTOR 1 // WEST HIGHWAY CHECKPOINT',
        nameMm: 'ကဏ္ဍ (၁) မြို့ဝင် စစ်ဆေးရေးဂိတ်',
        x: southBridgeX - 15,
        z: LANDMARKS.SOUTH_BRIDGE_Z,
        radius: 12.0,
        captureDurationSec: 9.0,
        initialOwner: 'ENEMY',
      },
      {
        id: 'zone_town_bridgehead',
        name: 'SECTOR 2 // BRIDGEHEAD GARRISON POST',
        nameMm: 'ကဏ္ဍ (၂) တံတားထိပ် မြို့စောင့်စခန်း',
        x: southBridgeX + 20,
        z: LANDMARKS.SOUTH_BRIDGE_Z - 4,
        radius: 13.0,
        captureDurationSec: 10.0,
        initialOwner: 'ENEMY',
      },
      {
        id: 'zone_town_hq',
        name: 'SECTOR 3 // TOWN COMMAND HQ',
        nameMm: 'ကဏ္ဍ (၃) မြို့သိမ်း ဗျူဟာကုန်း ဌာနချုပ်',
        x: campX,
        z: campZ + 4,
        radius: 15.0,
        captureDurationSec: 12.0,
        initialOwner: 'ENEMY',
        requiredEnemiesDefeatedInSector: { sectorTag: 'town_hq', count: 6 },
      },
    ],
    objectives: [
      {
        id: 'm10_seize_west_gate',
        title: 'Breach & Capture West Highway Checkpoint',
        titleMm: 'မြို့ဝင် စစ်ဆေးရေးဂိတ်ကို ထိုးဖောက်သိမ်းပိုက်ပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'zone_town_west_gate',
        sequentialStep: 1,
      },
      {
        id: 'm10_seize_bridgehead',
        title: 'Cross South Bridge & Capture Bridgehead Garrison Post',
        titleMm: 'တောင်တံတားကိုဖြတ်၍ တံတားထိပ် မြို့စောင့်စခန်းကို သိမ်းပိုက်ပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'zone_town_bridgehead',
        sequentialStep: 2,
      },
      {
        id: 'm10_crush_town_garrison',
        title: 'Eliminate Town Garrison & HQ Defenders (14 Hostiles)',
        titleMm: 'မြို့စောင့်တပ်ဖွဲ့နှင့် ဌာနချုပ်ခံစစ် ရန်သူ (၁၄) ဦးကို ချေမှုန်းပါ',
        optional: false,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 14,
        sequentialStep: 3,
      },
      {
        id: 'm10_capture_town_hq',
        title: 'Capture Central Town Command HQ & Raise Faction Banner',
        titleMm: 'မြို့သိမ်း ဗျူဟာကုန်း ဌာနချုပ်ကို သိမ်းပိုက်အောင်ပွဲခံပါ',
        optional: false,
        kind: 'CAPTURE_ZONE',
        zoneId: 'zone_town_hq',
        sequentialStep: 4,
      },
      {
        id: 'm10_opt_destroy_town_armor',
        title: 'Destroy 2 Enemy Armored Vehicles Defending the Town',
        titleMm: 'မြို့စောင့် ရန်သူ့သံချပ်ကာယာဉ်နှင့် စစ်ကား (၂) စီးကို ဖျက်ဆီးပါ',
        optional: true,
        kind: 'DESTROY_VEHICLE',
        targetCount: 2,
      },
    ],
  },

  // =========================================================================
  // MISSION 11 (SNIPER SPECIAL OPS // RUINS RIDGE OVERWATCH)
  // =========================================================================
  {
    id: 'op_11_ridge_sniper_overwatch',
    orderIndex: 11,
    codeName: 'OP-11 // SILENT OVERWATCH',
    title: 'RUINS RIDGE LONG-RANGE SNIPER ELIMINATION',
    titleMm: 'ရှေးဟောင်းအပျက်အစီး တောင်ကုန်း စနိုက်ပါ တာဝေးလုပ်ကြံရေး',
    type: 'SNIPER_OVERWATCH',
    description:
      'Infiltrate the northern ridge overlooking the Ancient Ruins & North Bridge with your AWM .338 Magnum Sniper Rifle. Assassinate the Enemy Sniper Commander (HVT) and pick off hostile spotters & bridge sentries.',
    descriptionMm:
      'မြောက်ဘက်တောင်ကုန်းပေါ်မှနေ၍ AWM စနိုက်ပါရိုင်ဖယ်ဖြင့် ရှေးဟောင်းအပျက်အစီးစခန်းနှင့် မြောက်တံတားရှိ ရန်သူ့အရာရှိ (HVT)၊ စနိုက်ပါများနှင့် ကင်းတပ်များကို တာဝေးမှ တိကျစွာ လုပ်ကြံချေမှုန်းပါ။',
    locationLabel: 'NORTHERN OVERWATCH RIDGE // ANCIENT RUINS',
    locationLabelMm: 'မြောက်ဘက်တောင်ကုန်း စနိုက်ပါနေရာ // ရှေးဟောင်းအပျက်အစီး',
    mapId: 'sector_zero',
    prerequisiteMissionId: 'op_07_valley_ambush',
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'ELITE',
    recommendedWeapon: 'awm_sniper',
    playerSpawn: { x: -46, z: -46, yaw: -2.25 },
    squadSize: 3,
    timeLimitSec: 480,
    rewards: {
      baseXp: 920,
      baseCredits: 780,
      optionalBonusCredits: 340,
      parDurationSec: 260,
    },
    initialEnemies: [
      {
        x: ruinX + 2,
        z: ruinZ - 4,
        yaw: 0.7,
        role: 'SQUAD_LEADER',
        patrolRadius: 5,
        sectorTag: 'ruins',
        isHvt: true,
        customCallsign: 'CMD. THURA [HVT]',
        hpMultiplier: 1.5,
      },
      { x: ruinX - 10, z: ruinZ + 6, yaw: 1.1, role: 'RIFLEMAN', patrolRadius: 7, sectorTag: 'ruins', isSniper: true, customCallsign: 'RUINS-SNIPER-01' },
      { x: ruinX + 12, z: ruinZ + 5, yaw: 0.5, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'ruins' },
      { x: ruinX - 4, z: ruinZ - 14, yaw: 0.9, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'ruins', isSniper: true, customCallsign: 'RUINS-SPOTTER-02' },
      { x: ruinX + 16, z: ruinZ - 12, yaw: 1.4, role: 'HEAVY', patrolRadius: 8, sectorTag: 'ruins' },
      { x: northBridgeX - 14, z: LANDMARKS.NORTH_BRIDGE_Z - 6, yaw: 1.8, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'bridge' },
      { x: northBridgeX - 8, z: LANDMARKS.NORTH_BRIDGE_Z + 8, yaw: 1.2, role: 'AIR_FORCE', patrolRadius: 8, sectorTag: 'bridge' },
      { x: northBridgeX + 10, z: LANDMARKS.NORTH_BRIDGE_Z - 7, yaw: 1.6, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'bridge' },
      { x: northBridgeX + 14, z: LANDMARKS.NORTH_BRIDGE_Z + 7, yaw: 2.1, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'bridge', isSniper: true, customCallsign: 'BRIDGE-SNIPER-03' },
      { x: -10, z: -26, yaw: 1.5, role: 'RIFLEMAN', patrolRadius: 10, sectorTag: 'ruins' },
      { x: 18, z: -18, yaw: 2.0, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'ruins' },
    ],
    waves: [],
    captureZones: [],
    objectives: [
      {
        id: 'm11_eliminate_hvt',
        title: 'Assassinate Enemy Sector Commander (CMD. THURA [HVT])',
        titleMm: 'ရန်သူ့စခန်းမှူး အရာရှိကြီး (HVT) ကို စနိုက်ပါဖြင့် လုပ်ကြံပါ',
        optional: false,
        kind: 'ELIMINATE_HVT',
        targetCount: 1,
        sequentialStep: 1,
      },
      {
        id: 'm11_neutralize_snipers',
        title: 'Eliminate Ruins Spotters & Bridge Sentries (9 Hostiles)',
        titleMm: 'အပျက်အစီးစခန်းနှင့် တံတားစောင့် ရန်သူ (၉) ဦးကို ချေမှုန်းပါ',
        optional: false,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 9,
        sequentialStep: 1,
      },
      {
        id: 'm11_opt_headshots',
        title: 'Score 4 Precision Sniper Headshots',
        titleMm: 'စနိုက်ပါဖြင့် တိကျသော Headshot (၄) ချက် ရယူပါ',
        optional: true,
        kind: 'HEADSHOT_KILLS',
        targetCount: 4,
      },
      {
        id: 'm11_opt_stealth',
        title: 'Reach Northern Perimeter Ridge Undetected',
        titleMm: 'ရန်သူသတိမထားမိခင် တောင်ကုန်းစွန်းနေရာသို့ ရောက်ရှိပါ',
        optional: true,
        kind: 'STEALTH_APPROACH',
        areaPos: [-32, -32],
        areaRadius: 18,
      },
    ],
  },

  // =========================================================================
  // MISSION 12 (ROADSIDE VIP MOTORCADE AMBUSH & ASSASSINATION)
  // =========================================================================
  {
    id: 'op_12_motorcade_assassination',
    orderIndex: 12,
    codeName: 'OP-12 // DECAPITATION STRIKE',
    title: 'ROADSIDE GENERAL MOTORCADE AMBUSH',
    titleMm: 'ကားလမ်းစောင့်ဆိုင်း ဗိုလ်ချုပ်ယာဉ်တန်း ချုံခိုလုပ်ကြံရေး',
    type: 'VIP_ASSASSINATION',
    description:
      'Wait in ambush beside the Central Valley Highway overlooking the South Bridge approach. As the high-ranking Enemy General’s armored Ford Raptor & APC motorcade enters the kill-zone, wreck all 3 convoy vehicles and assassinate the General.',
    descriptionMm:
      'တောင်တံတားချဉ်းကပ် ကားလမ်းဘေးတွင် ချုံခိုစောင့်ဆိုင်းနေပါ။ ရန်သူ့ဗိုလ်ချုပ်ကြီး စီးနင်းလာသည့် သံချပ်ကာယာဉ်တန်း (၃) စီး ကားလမ်းအတိုင်း ဝင်ရောက်လာချိန်တွင် ချေမှုန်းဖျက်ဆီး၍ ဗိုလ်ချုပ်ကြီးကို လုပ်ကြံပါ။',
    locationLabel: 'SOUTH HIGHWAY BLUFF // VIP ROUTE',
    locationLabelMm: 'ကားလမ်းမကြီး ချုံခိုနေရာ // VIP ယာဉ်တန်းလမ်းကြောင်း',
    mapId: 'sector_zero',
    prerequisiteMissionId: 'op_09_hilltop_assault',
    defaultPlayerFaction: 'EAO',
    recommendedDifficulty: 'ELITE',
    recommendedWeapon: 'svd_marksman',
    playerSpawn: { x: -16, z: -2, yaw: -0.9 },
    squadSize: 6,
    timeLimitSec: 520,
    rewards: {
      baseXp: 1020,
      baseCredits: 880,
      optionalBonusCredits: 380,
      parDurationSec: 270,
    },
    convoyVehicles: [
      {
        id: 'vip_lead_truck',
        kind: 'TRUCK',
        callsign: 'ESCORT VANGUARD TRUCK',
        maxHp: 150,
        speedMps: 4.5,
        startDelaySec: 6.0,
        waypoints: [
          [48, sampleMainRoadZ(48)],
          [26, sampleMainRoadZ(26)],
          [southBridgeX + 8, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX - 10, sampleMainRoadZ(southBridgeX - 10)],
          [-26, sampleMainRoadZ(-26)],
        ],
      },
      {
        id: 'vip_command_suv',
        kind: 'COMMAND_SUV',
        callsign: 'GENERAL STAFF ARMORED SUV',
        maxHp: 175,
        speedMps: 4.5,
        startDelaySec: 8.0,
        waypoints: [
          [52, sampleMainRoadZ(52)],
          [30, sampleMainRoadZ(30)],
          [southBridgeX + 10, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX - 6, sampleMainRoadZ(southBridgeX - 6)],
          [-20, sampleMainRoadZ(-20)],
        ],
      },
      {
        id: 'vip_rear_apc',
        kind: 'APC',
        callsign: 'MOTORCADE REAR APC',
        maxHp: 210,
        speedMps: 4.3,
        startDelaySec: 10.0,
        waypoints: [
          [56, sampleMainRoadZ(56)],
          [34, sampleMainRoadZ(34)],
          [southBridgeX + 12, LANDMARKS.SOUTH_BRIDGE_Z],
          [southBridgeX - 2, sampleMainRoadZ(southBridgeX - 2)],
          [-14, sampleMainRoadZ(-14)],
        ],
      },
    ],
    initialEnemies: [
      {
        x: southBridgeX + 14,
        z: LANDMARKS.SOUTH_BRIDGE_Z - 4,
        yaw: 1.5,
        role: 'SQUAD_LEADER',
        patrolRadius: 6,
        sectorTag: 'motorcade',
        isHvt: true,
        customCallsign: 'GEN. HTET [VIP HVT]',
        hpMultiplier: 1.85,
      },
      { x: southBridgeX + 10, z: LANDMARKS.SOUTH_BRIDGE_Z + 5, yaw: 1.5, role: 'HEAVY', patrolRadius: 7, sectorTag: 'motorcade' },
      { x: southBridgeX + 18, z: LANDMARKS.SOUTH_BRIDGE_Z + 4, yaw: 1.6, role: 'SUPPORT', patrolRadius: 8, sectorTag: 'motorcade' },
      { x: 24, z: sampleMainRoadZ(24) - 6, yaw: 1.4, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'motorcade' },
      { x: 28, z: sampleMainRoadZ(28) + 6, yaw: 1.5, role: 'SQUAD_LEADER', patrolRadius: 8, sectorTag: 'motorcade' },
      { x: 36, z: sampleMainRoadZ(36) - 6, yaw: 1.4, role: 'HEAVY', patrolRadius: 9, sectorTag: 'motorcade' },
      { x: -12, z: sampleMainRoadZ(-12) - 6, yaw: 1.8, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'motorcade' },
      { x: -18, z: sampleMainRoadZ(-18) + 6, yaw: 2.0, role: 'SUPPORT', patrolRadius: 9, sectorTag: 'motorcade' },
      { x: 14, z: 22, yaw: 2.2, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'motorcade' },
      { x: 4, z: 24, yaw: 2.4, role: 'RIFLEMAN', patrolRadius: 9, sectorTag: 'motorcade' },
    ],
    waves: [],
    captureZones: [],
    objectives: [
      {
        id: 'm12_ambush_overlook',
        title: 'Take Concealed Roadside Ambush Position',
        titleMm: 'ကားလမ်းဘေး ချုံခိုနေရာသို့ နေရာယူစောင့်ဆိုင်းပါ',
        optional: false,
        kind: 'REACH_AREA',
        areaPos: [-12, 4],
        areaRadius: 18,
        sequentialStep: 1,
      },
      {
        id: 'm12_wreck_motorcade',
        title: 'Intercept & Destroy Incoming VIP Motorcade (3 Vehicles)',
        titleMm: 'ချဉ်းကပ်လာသော ဗိုလ်ချုပ်ယာဉ်တန်း (၃) စီးကို တိုက်ခိုက်ဖျက်ဆီးပါ',
        optional: false,
        kind: 'DESTROY_VEHICLE',
        targetCount: 3,
        sequentialStep: 2,
      },
      {
        id: 'm12_kill_general',
        title: 'Assassinate High-Ranking General (GEN. HTET [HVT])',
        titleMm: 'ရာထူးမြင့် ဗိုလ်ချုပ် (HVT) ကို လုပ်ကြံသုတ်သင်ပါ',
        optional: false,
        kind: 'ELIMINATE_HVT',
        targetCount: 1,
        sequentialStep: 2,
      },
      {
        id: 'm12_clear_bodyguards',
        title: 'Eliminate Motorcade Escort Guards (9 Hostiles)',
        titleMm: 'ယာဉ်တန်းကိုယ်ရံတော် ရန်သူ (၉) ဦးကို ချေမှုန်းပါ',
        optional: false,
        kind: 'DEFEAT_ENEMIES',
        targetCount: 9,
        sequentialStep: 3,
      },
      {
        id: 'm12_opt_zero_kia',
        title: 'Complete Assassination With Zero Allied Squad Casualties',
        titleMm: 'မဟာမိတ်တပ်စိတ် အကျအဆုံးမရှိဘဲ အောင်မြင်စေပါ',
        optional: true,
        kind: 'SQUAD_SURVIVAL',
      },
    ],
  },
];

export function getMissionDefinitionById(id: MissionId): MissionDefinition {
  const found = CAMPAIGN_MISSIONS.find((m) => m.id === id);
  return found ?? CAMPAIGN_MISSIONS[0];
}

export function sampleSpawnWorldPos(x: number, z: number): [number, number, number] {
  return [x, sampleWalkableSurfaceHeight(x, z), z];
}
