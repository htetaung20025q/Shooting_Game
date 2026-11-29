import type {
  FactionId,
  MissionDifficulty,
  MissionId,
  MissionType,
  SoldierRole,
} from '../../contracts/game.contracts';
import {
  LANDMARKS,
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

export interface MissionObjectiveSpec {
  readonly id: string;
  readonly title: string;
  readonly titleMm: string;
  readonly optional: boolean;
  readonly kind:
    | 'REACH_AREA'
    | 'DEFEAT_ENEMIES'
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
];

export function getMissionDefinitionById(id: MissionId): MissionDefinition {
  const found = CAMPAIGN_MISSIONS.find((m) => m.id === id);
  return found ?? CAMPAIGN_MISSIONS[0];
}

export function sampleSpawnWorldPos(x: number, z: number): [number, number, number] {
  return [x, sampleWalkableSurfaceHeight(x, z), z];
}
