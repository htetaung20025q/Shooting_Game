import type { SharedWeaponId } from './weaponSpecs.js';

export type MultiplayerMode = 'DUEL_1V1' | 'TEAM_5V5' | 'ZOMBIE_COOP';
export type DuelRuleset = 'ELIMINATION_BO5' | 'SECTOR_CONTROL' | 'DEATHMATCH';
export type ZombieCityPhase = 'RECON' | 'CLEARING' | 'BOSS_WAVE' | 'LIBERATED' | 'FAILED';
export type ZombieMissionStyle = 'HOLDOUT_DEFENSE' | 'CONVOY_LIBERATION';
export type ZombieArchetypeId = 'WALKER' | 'RUNNER' | 'BRUTE' | 'ALPHA_BOSS';
export type ZombieAiState = 'IDLE' | 'PATROL' | 'HUNT' | 'ATTACK' | 'DEAD';
export type CivilianAiState = 'SHELTERING' | 'FOLLOWING' | 'SAFE' | 'DEAD';
export type AllySoldierRole = 'RIFLEMAN' | 'SUPPORT' | 'HEAVY' | 'SQUAD_LEADER';
export type AllySoldierAiState = 'FOLLOW' | 'DEFEND' | 'BOARDING' | 'SEATED' | 'COMBAT' | 'DEAD';
export type AllySquadOrder = 'FOLLOW' | 'LOAD_TRUCKS' | 'DEFEND_HOLDOUT';
export type RoundPhase = 'PRE_ROUND' | 'ACTIVE' | 'ROUND_END' | 'MATCH_END';
export type MultiplayerMapId =
  | 'bago_east'
  | 'border_battlefield'
  | 'sector_zero'
  | 'city_district'
  | 'highland_village';
export type TeamSide = 'TATMADAW' | 'EAO';
export type RoomLifecycleStatus = 'LOBBY' | 'COUNTDOWN' | 'IN_PROGRESS' | 'ENDED' | 'CLOSED';
export type MatchOutcome = 'WIN' | 'LOSS' | 'DRAW';
export type PlayerStance = 'STAND' | 'CROUCH' | 'PRONE' | 'SPRINT';
export type HitboxZone = 'HEAD' | 'TORSO' | 'LIMB';

export interface MultiplayerMapSpec {
  readonly id: MultiplayerMapId;
  readonly name: string;
  readonly nameMm: string;
  readonly summary: string;
  readonly summaryMm: string;
  readonly sizeMeters: number;
  readonly sizeMetersX?: number;
  readonly sizeMetersZ?: number;
  readonly segments: number;
  readonly boundsHalfExtent: number;
  readonly boundsHalfX?: number;
  readonly boundsHalfZ?: number;
  readonly mapVersion?: string;
}

export const MULTIPLAYER_MAP_SPECS: Readonly<Record<MultiplayerMapId, MultiplayerMapSpec>> = {
  bago_east: {
    id: 'bago_east',
    name: 'EASTERN BAGO CITY (REAL GIS // SHWEMAWDAW)',
    nameMm: 'ပဲခူးမြို့ အရှေ့ပိုင်း (မြေပုံအစစ် // ရွှေမော်ဓော)',
    summary:
      'Geographically & architecturally accurate Eastern Bago city section: Bago River bridges, Myoma Market, Clock Tower, Shwemawdaw Pagoda, Kanbawzathadi Palace & 6,754 OSM buildings.',
    summaryMm:
      'ပဲခူးမြစ်တံတား၊ မြို့မဈေး၊ နာရီစင်၊ ရွှေမော်ဓောစေတီတော်၊ ကမ္ဘောဇသာဒီနန်းတော်နှင့် မြို့ပြအဆောက်အဦ ၆,၇၅၄ ခုပါဝင်သော ပဲခူးမြို့အရှေ့ပိုင်း မြေပုံအစစ်။',
    sizeMeters: 2160,
    sizeMetersX: 2160,
    sizeMetersZ: 1640,
    segments: 192,
    boundsHalfExtent: 1080,
    boundsHalfX: 1080,
    boundsHalfZ: 820,
    mapVersion: '1.0.0',
  },
  border_battlefield: {
    id: 'border_battlefield',
    name: 'BORDER BATTLEFIELD (HIGHWAY & TRENCHES)',
    nameMm: 'နယ်စပ်စစ်မြေပြင် (အဝေးပြေးလမ်းနှင့် ကတုတ်ကျင်း)',
    summary:
      '720m × 540m tactical border arena with customs checkpoint, continuous highway corridor, dense forest flanks, walkable trench network & separated bases.',
    summaryMm:
      '၇၂၀ × ၅၄၀ မီတာ နယ်စပ်စစ်ဆေးရေးဂိတ်၊ အဝေးပြေးလမ်းမ၊ တောနက်တောင်တန်း၊ ကတုတ်ကျင်းကွန်ရက်နှင့် စခန်းကြီး ၂ ခု။',
    sizeMeters: 720,
    sizeMetersX: 720,
    sizeMetersZ: 540,
    segments: 270,
    boundsHalfExtent: 344,
    boundsHalfX: 344,
    boundsHalfZ: 254,
  },
  city_district: {
    id: 'city_district',
    name: 'CITY DISTRICT (URBAN SECTOR)',
    nameMm: 'မြို့ပြတိုက်ပွဲဇုန် (City District)',
    summary: '640m × 640m downtown boulevards, enterable rooftops, central canal bridges & outer suburb village.',
    summaryMm: '၆၄၀ မီတာ မြို့ပြလမ်းမကြီးများ၊ တိုက်ခန်းခေါင်မိုးများ၊ တူးမြောင်းတံတား ၂ စင်းနှင့် ဆင်ခြေဖုံးရွာ။',
    sizeMeters: 640,
    segments: 160,
    boundsHalfExtent: 300,
  },
  highland_village: {
    id: 'highland_village',
    name: 'HIGHLAND VILLAGE & BAZAAR',
    nameMm: 'တောင်ပေါ်ကျေးရွာနှင့် ဈေးတန်း',
    summary: '640m × 640m multi-hamlet Burmese village, brick bazaar square, monastery terrace, rice paddies & river bridges.',
    summaryMm: '၆၄၀ မီတာ ရွာကြီး ၄ စု၊ အုတ်ဈေးတန်း၊ ဘုန်းကြီးကျောင်းဝင်း၊ လယ်ကွင်းနှင့် တံတား ၂ စင်း။',
    sizeMeters: 640,
    segments: 160,
    boundsHalfExtent: 300,
  },
  sector_zero: {
    id: 'sector_zero',
    name: 'BAGO YOMA VALLEY',
    nameMm: 'ပဲခူးရိုးမ တောတွင်းတိုက်ပွဲ',
    summary: '360m × 360m compact forest river valley, teak stilt village, south bridge & forward military camp.',
    summaryMm: '၃၆၀ မီတာ တောတွင်းမြစ်ချောင်း၊ ရွာငယ်၊ တောင်တံတားနှင့် ရှေ့တန်းတပ်စခန်း။',
    sizeMeters: 360,
    segments: 160,
    boundsHalfExtent: 162,
  },
};

export const SIMULATION_CONSTANTS = {
  TICK_RATE_HZ: 30,
  FIXED_DT_SEC: 1 / 30,
  SNAPSHOT_RATE_HZ: 30,
  DEFAULT_INTERP_BUFFER_MS: 60,
  DUEL_MAX_PLAYERS: 2,
  DUEL_DEFAULT_SCORE_LIMIT: 10,
  DUEL_BO5_ROUNDS_TO_WIN: 3,
  DUEL_BO5_MAX_ROUNDS: 5,
  DUEL_ROUND_DURATION_SEC: 480,
  DUEL_PRE_ROUND_SEC: 3,
  DUEL_ROUND_END_SEC: 4,
  DUEL_SWITCH_SIDES_AFTER_ROUND: 3,
  SECTOR_CONTROL_CENTER: [0, 0] as readonly [number, number],
  SECTOR_CONTROL_RADIUS_METERS: 18,
  SECTOR_CONTROL_CAPTURE_RATE_PER_SEC: 20, // 5s uncontested capture
  SECTOR_CONTROL_POINTS_PER_SEC: 2.5,
  SECTOR_CONTROL_SCORE_LIMIT: 100,
  TEAM_BATTLE_MAX_PLAYERS: 10,
  TEAM_MAX_PER_SIDE: 5,
  ZOMBIE_COOP_MAX_PLAYERS: 10,
  ZOMBIE_DEFAULT_ALLY_SQUAD: 12,
  ZOMBIE_MAX_ALLY_SQUAD: 24,
  ZOMBIE_RECON_RADIUS_METERS: 17,
  ZOMBIE_RECON_DURATION_SEC: 2.2,
  ZOMBIE_RESCUE_RADIUS_METERS: 4.5,
  TEAM_DEFAULT_SCORE_LIMIT: 50,
  DEFAULT_MATCH_DURATION_SEC: 480,
  MIN_MATCH_DURATION_SEC: 120,
  MAX_MATCH_DURATION_SEC: 1200,
  COUNTDOWN_DURATION_SEC: 3,
  RESPAWN_DELAY_SEC: 4,
  SPAWN_PROTECTION_SEC: 1.5,
  PLAYER_CAPSULE_RADIUS: 0.36,
  PLAYER_STAND_HEIGHT: 1.76,
  PLAYER_CROUCH_HEIGHT: 1.2,
  PLAYER_PRONE_HEIGHT: 0.78,
  PLAYER_STAND_EYE_HEIGHT: 1.66,
  PLAYER_CROUCH_EYE_HEIGHT: 1.06,
  PLAYER_PRONE_EYE_HEIGHT: 0.52,
  SPEED_STAND: 5.3,
  SPEED_SPRINT: 7.85,
  SPEED_CROUCH: 2.85,
  SPEED_PRONE: 1.55,
  SPEED_ADS_MULT: 0.68,
  GROUND_ACCEL: 15.5,
  GROUND_FRICTION: 10.5,
  AIR_ACCEL: 3.6,
  JUMP_VELOCITY: 7.9,
  GRAVITY: 22.0,
  WORLD_BOUNDS_HALF: 162,
  MAX_HISTORY_FRAMES: 64,
  RECONNECT_GRACE_SEC: 30,
} as const;

export interface PrivateMatchConfig {
  readonly mode: MultiplayerMode;
  readonly matchDurationSec: number;
  readonly scoreLimit: number;
  readonly mapId: MultiplayerMapId;
  readonly mapVersion?: string;
  readonly ruleset?: DuelRuleset;
  readonly allySquadCount?: number;
}

export interface ClientInputCommand {
  readonly seq: number;
  readonly dt: number;
  readonly forward: boolean;
  readonly backward: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly analogX: number;
  readonly analogZ: number;
  readonly sprint: boolean;
  readonly crouch: boolean;
  readonly prone?: boolean;
  readonly jump: boolean;
  readonly ads: boolean;
  readonly yaw: number;
  readonly pitch: number;
  readonly weaponSlot: 0 | 1 | 2;
}

export interface ClientFireCommand {
  readonly seq: number;
  readonly shotId: string;
  readonly yaw: number;
  readonly pitch: number;
  readonly ads: boolean;
  readonly weaponId: SharedWeaponId;
  readonly interpDelayMs?: number;
}

export interface ClientReloadCommand {
  readonly weaponId: SharedWeaponId;
}

export type SharedVehicleTypeId = 'military_truck' | 'ford_raptor' | 'tank' | 'helicopter';

export interface SharedVehicleSeatDef {
  readonly role: string;
  readonly localOffset: readonly [number, number, number];
}

export interface SharedVehicleSpec {
  readonly typeId: SharedVehicleTypeId;
  readonly displayName: string;
  readonly maxHp: number;
  readonly maxForwardSpeedMps: number;
  readonly maxReverseSpeedMps: number;
  readonly engineAccelMps2: number;
  readonly brakeDecelMps2: number;
  readonly coastDecelMps2: number;
  readonly maxTurnRateRadPerSec: number;
  readonly hullHalfExtents: readonly [number, number, number];
  readonly hasCannon: boolean;
  readonly seats: readonly SharedVehicleSeatDef[];
}

export const TANK_CANNON_SPECS = {
  weaponId: 'tank_cannon' as const,
  name: '105MM M68 TANK CANNON',
  cooldownSec: 2.4,
  infantrySplashDamage: 195,
  vehicleDirectDamage: 680,
  splashRadiusMeters: 8.8,
  maxRangeMeters: 290,
  muzzleHeightOffset: 2.28,
  muzzleForwardOffset: 4.15,
} as const;

export const HELI_CANNON_SPECS = {
  weaponId: 'heli_cannon' as const,
  name: '20MM HELI AUTOCANNON',
  cooldownSec: 0.18,
  infantrySplashDamage: 52,
  vehicleDirectDamage: 105,
  splashRadiusMeters: 3.8,
  maxRangeMeters: 310,
  muzzleHeightOffset: -0.45,
  muzzleForwardOffset: 3.3,
  maxAltitudeAboveGround: 68,
} as const;

export const HEAL_CONSTANTS = {
  STARTING_MEDKITS: 2,
  MAX_MEDKITS: 3,
  CHANNEL_DURATION_SEC: 1.8,
  HEAL_AMOUNT: 55,
} as const;

export const SHARED_VEHICLE_SPECS: Readonly<Record<SharedVehicleTypeId, SharedVehicleSpec>> = {
  military_truck: {
    typeId: 'military_truck',
    displayName: 'TATMADAW 6×6 TROOP CARRIER',
    maxHp: 1650,
    maxForwardSpeedMps: 23.5,
    maxReverseSpeedMps: 9.2,
    engineAccelMps2: 9.4,
    brakeDecelMps2: 19.0,
    coastDecelMps2: 3.4,
    maxTurnRateRadPerSec: 1.45,
    hullHalfExtents: [1.3, 1.48, 3.24],
    hasCannon: false,
    seats: [
      { role: 'DRIVER', localOffset: [-0.56, 1.18, -1.86] },
      { role: 'PASSENGER_FR', localOffset: [0.56, 1.18, -1.86] },
      { role: 'BED_LEFT', localOffset: [-0.82, 1.06, -0.08] },
      { role: 'BED_RIGHT', localOffset: [0.82, 1.06, -0.08] },
      { role: 'BED_LEFT_MID', localOffset: [-0.82, 1.06, 0.96] },
      { role: 'BED_RIGHT_MID', localOffset: [0.82, 1.06, 0.96] },
      { role: 'BED_LEFT_REAR', localOffset: [-0.82, 1.06, 2.02] },
      { role: 'BED_RIGHT_REAR', localOffset: [0.82, 1.06, 2.02] },
    ],
  },
  ford_raptor: {
    typeId: 'ford_raptor',
    displayName: 'FORD F-150 RAPTOR 4×4',
    maxHp: 1000,
    maxForwardSpeedMps: 31.0,
    maxReverseSpeedMps: 11.5,
    engineAccelMps2: 12.2,
    brakeDecelMps2: 22.0,
    coastDecelMps2: 3.6,
    maxTurnRateRadPerSec: 1.8,
    hullHalfExtents: [1.14, 0.96, 2.86],
    hasCannon: false,
    seats: [
      { role: 'DRIVER', localOffset: [-0.48, 0.72, -0.58] },
      { role: 'PASSENGER_FR', localOffset: [0.48, 0.72, -0.58] },
      { role: 'PASSENGER_RL', localOffset: [-0.48, 0.74, 0.22] },
      { role: 'PASSENGER_RR', localOffset: [0.48, 0.74, 0.22] },
      { role: 'BED_LEFT', localOffset: [-0.52, 0.86, 1.55] },
      { role: 'BED_RIGHT', localOffset: [0.52, 0.86, 1.55] },
    ],
  },
  tank: {
    typeId: 'tank',
    displayName: 'MAIN BATTLE TANK 105MM',
    maxHp: 3200,
    maxForwardSpeedMps: 16.8,
    maxReverseSpeedMps: 7.4,
    engineAccelMps2: 6.8,
    brakeDecelMps2: 17.5,
    coastDecelMps2: 4.0,
    maxTurnRateRadPerSec: 1.15,
    hullHalfExtents: [1.45, 1.35, 3.45],
    hasCannon: true,
    seats: [
      { role: 'DRIVER', localOffset: [-0.46, 1.05, -1.65] },
      { role: 'PASSENGER_FR', localOffset: [0.46, 1.05, -1.65] },
    ],
  },
  helicopter: {
    typeId: 'helicopter',
    displayName: 'UH-60 ARMED HELICOPTER',
    maxHp: 1450,
    maxForwardSpeedMps: 38.0,
    maxReverseSpeedMps: 20.0,
    engineAccelMps2: 18.0,
    brakeDecelMps2: 16.0,
    coastDecelMps2: 5.2,
    maxTurnRateRadPerSec: 2.4,
    hullHalfExtents: [1.65, 1.45, 4.2],
    hasCannon: true,
    seats: [
      { role: 'DRIVER', localOffset: [-0.46, 0.78, -1.65] },
      { role: 'PASSENGER_FR', localOffset: [0.46, 0.78, -1.65] },
      { role: 'BED_LEFT', localOffset: [-0.62, 0.72, -0.25] },
      { role: 'BED_RIGHT', localOffset: [0.62, 0.72, -0.25] },
    ],
  },
};

export interface ClientVehicleInteractCommand {
  readonly vehicleId?: string;
}

export interface ClientVehicleDriveCommand {
  readonly seq: number;
  readonly dt: number;
  readonly throttle: number;
  readonly steer: number;
  readonly strafe?: number;
  readonly ascend?: boolean;
  readonly descend?: boolean;
  readonly boost?: boolean;
  readonly handbrake: boolean;
  readonly turretYaw: number;
  readonly cannonPitch: number;
}

export interface ClientTankFireCommand {
  readonly shotId: string;
  readonly turretYaw: number;
  readonly cannonPitch: number;
}

export interface PlayerIdentityRecord {
  readonly id: string;
  readonly legacyUserId: string | null;
  readonly username: string;
  readonly callsign: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GameRoomRecord {
  readonly id: string;
  readonly roomCodeHash: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly hostPlayerId: string;
  readonly status: RoomLifecycleStatus;
  readonly configJson: PrivateMatchConfig;
  readonly createdAt: string;
  readonly closedAt: string | null;
}

export interface CompletedMatchPlayerInput {
  readonly playerId: string;
  readonly team: TeamSide;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly damageDealt: number;
  readonly score: number;
  readonly result: MatchOutcome;
}

export interface CompletedMatchInput {
  readonly matchId: string;
  readonly roomId: string;
  readonly mode: MultiplayerMode;
  readonly winnerTeam: TeamSide | 'DRAW' | null;
  readonly winnerPlayerId: string | null;
  readonly tatmadawScore: number;
  readonly eaoScore: number;
  readonly durationSec: number;
  readonly startedAt: Date;
  readonly endedAt: Date;
  readonly players: readonly CompletedMatchPlayerInput[];
  readonly zombieCityClear?: {
    readonly cityId: MultiplayerMapId;
    readonly civiliansSaved: number;
    readonly zombiesKilled: number;
  };
}

export interface ZombieCityProgressRecord {
  readonly cityId: MultiplayerMapId;
  readonly liberatedCount: number;
  readonly zombiesKilled: number;
  readonly civiliansSaved: number;
  readonly bestClearSec: number | null;
  readonly lastLiberatedAt: string;
}

export interface PlayerStatisticsRecord {
  readonly playerId: string;
  readonly duelWins: number;
  readonly duelLosses: number;
  readonly teamWins: number;
  readonly teamLosses: number;
  readonly totalKills: number;
  readonly totalDeaths: number;
  readonly totalHeadshots: number;
  readonly totalDamageDealt: number;
  readonly totalMatches: number;
  readonly zombieKills?: number;
  readonly citiesLiberated?: number;
  readonly civiliansRescued?: number;
  readonly updatedAt: string;
}

export interface PlayerMatchHistoryItem {
  readonly matchId: string;
  readonly mode: MultiplayerMode;
  readonly team: TeamSide;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly damageDealt: number;
  readonly score: number;
  readonly result: MatchOutcome;
  readonly tatmadawScore: number;
  readonly eaoScore: number;
  readonly durationSec: number;
  readonly endedAt: string;
}
