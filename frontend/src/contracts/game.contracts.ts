import { z } from 'zod';
import type {
  AllySquadOrder,
  DuelRuleset,
  MultiplayerMapId,
  RoundPhase,
  ZombieCityPhase,
  ZombieMissionStyle,
} from '../../../shared/multiplayerTypes';

export const WeaponIdSchema = z.enum([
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
export type WeaponId = z.infer<typeof WeaponIdSchema>;

export const FactionIdSchema = z.enum(['TATMADAW', 'EAO']);
export type FactionId = z.infer<typeof FactionIdSchema>;

export const SoldierRoleSchema = z.enum([
  'RIFLEMAN',
  'HEAVY',
  'SQUAD_LEADER',
  'SUPPORT',
  'AIR_FORCE',
]);
export type SoldierRole = z.infer<typeof SoldierRoleSchema>;

export const SquadPassengerStateSchema = z.enum([
  'ON_FOOT',
  'BOARDING',
  'SEATED',
  'DISEMBARKING',
]);
export type SquadPassengerState = z.infer<typeof SquadPassengerStateSchema>;

export interface SquadRoleMemberStatus {
  readonly id: string;
  readonly callsign: string;
  readonly role: SoldierRole;
  readonly alive: boolean;
  readonly hpPct: number;
  readonly passengerState?: SquadPassengerState;
  readonly seatRole?: string | null;
}

export const FireModeSchema = z.enum(['AUTO', 'BURST', 'SEMI', 'BOLT', 'PUMP', 'LAUNCHER']);
export type FireMode = z.infer<typeof FireModeSchema>;

export const GraphicsPresetSchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'ULTRA']);
export type GraphicsPreset = z.infer<typeof GraphicsPresetSchema>;

export const LanguageModeSchema = z.enum(['EN_MM', 'MM', 'EN']);
export type LanguageMode = z.infer<typeof LanguageModeSchema>;

export const TouchControlsModeSchema = z.enum(['AUTO', 'ON', 'OFF']);
export type TouchControlsMode = z.infer<typeof TouchControlsModeSchema>;

export const GameModeIdSchema = z.enum([
  'CAMPAIGN_MISSION',
  'OPEN_WORLD',
  'BAGO_OPEN_WORLD',
  'PRACTICE_RANGE',
  'SOLO_SKIRMISH',
  'TDM',
  'FFA',
  'DOMINATION',
  'CTF',
]);
export type GameModeId = z.infer<typeof GameModeIdSchema>;

export const BagoActivityModeSchema = z.enum(['FREE_ROAM', 'CITY_PATROL', 'RECON']);
export type BagoActivityMode = z.infer<typeof BagoActivityModeSchema>;

export const BagoCustomWaypointSchema = z.object({
  x: z.number().finite().min(-1060).max(1060),
  z: z.number().finite().min(-800).max(800),
  labelEn: z.string().min(1).max(64),
  labelMm: z.string().min(1).max(96),
});
export type BagoCustomWaypoint = z.infer<typeof BagoCustomWaypointSchema>;

export interface BagoCheckpointHud {
  readonly id: string;
  readonly index: number;
  readonly labelEn: string;
  readonly labelMm: string;
  readonly x: number;
  readonly z: number;
  readonly radiusMeters: number;
  readonly kind: 'PATROL' | 'RECON';
  readonly completed: boolean;
  readonly active: boolean;
  readonly progressPct: number;
  readonly distanceMeters: number;
}

export interface BagoOpsHudState {
  readonly active: boolean;
  readonly activityMode: BagoActivityMode;
  readonly completedCount: number;
  readonly totalCount: number;
  readonly activeScanPct: number;
  readonly activeScanLabelEn: string | null;
  readonly activeScanLabelMm: string | null;
  readonly checkpoints: readonly BagoCheckpointHud[];
  readonly customWaypoint: BagoCustomWaypoint | null;
  readonly visitedLandmarksCount: number;
  readonly totalLandmarksCount: number;
  readonly hostilesAlerted: boolean;
  readonly squadCommand: 'FOLLOW' | 'HOLD' | 'REGROUP';
  readonly squadSeatedCount: number;
  readonly squadTotalCount: number;
  readonly completionBanner: {
    readonly titleEn: string;
    readonly titleMm: string;
    readonly timestamp: number;
  } | null;
}

export const ArtilleryPinSchema = z.object({
  x: z.number().finite(),
  z: z.number().finite(),
});
export type ArtilleryPin = z.infer<typeof ArtilleryPinSchema>;

export interface ArtilleryHudState {
  readonly available: boolean;
  readonly equipped: boolean;
  readonly isPrepared: boolean;
  readonly prepareProgressPct: number;
  readonly salvosRemaining: number;
  readonly maxSalvos: number;
  readonly shellsPerSalvo: number;
  readonly blastRadiusMeters: number;
  readonly cooldownSec: number;
  readonly maxCooldownSec: number;
  readonly pinnedTarget: ArtilleryPin | null;
  readonly pinnedDistanceMeters: number | null;
  readonly aimDistanceMeters: number | null;
  readonly incomingShellsCount: number;
  readonly nextImpactSec: number | null;
}

export const MissionIdSchema = z.enum([
  'op_01_river_outpost',
  'op_02_bridge_defense',
  'op_03_valley_sweep',
  'op_04_village_rescue',
  'op_05_convoy_escort',
  'op_06_ruins_survival',
  'op_07_valley_ambush',
  'op_08_village_civilian_rescue',
  'op_09_hilltop_assault',
  'op_10_town_capture',
  'op_11_ridge_sniper_overwatch',
  'op_12_motorcade_assassination',
]);
export type MissionId = z.infer<typeof MissionIdSchema>;

export const MissionTypeSchema = z.enum([
  'OUTPOST_CAPTURE',
  'BASE_DEFENSE',
  'AREA_SECURITY',
  'RESCUE',
  'ESCORT',
  'SURVIVAL',
  'CONVOY_AMBUSH',
  'TOWN_CAPTURE',
  'VIP_ASSASSINATION',
  'SNIPER_OVERWATCH',
]);
export type MissionType = z.infer<typeof MissionTypeSchema>;

export const RegionIdSchema = z.enum([
  'FOREST',
  'HIGHWAY',
  'BORDER',
  'RIVER',
  'VILLAGE',
  'MOUNTAIN',
  'MILITARY_CAMP',
]);
export type RegionId = z.infer<typeof RegionIdSchema>;

export const OpenWorldMissionCategorySchema = z.enum([
  'FOREST_OPERATIONS',
  'HIGHWAY_OPERATIONS',
  'BORDER_PATROL',
  'VILLAGE_SECURITY',
  'RIVER_CROSSING',
  'MOUNTAIN_OPERATIONS',
  'CAMP_CAPTURE',
  'CONVOY_ESCORT',
  'VIP_ASSASSINATION',
  'SNIPER_OVERWATCH',
]);
export type OpenWorldMissionCategory = z.infer<typeof OpenWorldMissionCategorySchema>;

export const OpenWorldMissionIdSchema = z.enum([
  'ow_camp_capture',
  'ow_highway_interdict',
  'ow_forest_ambush',
  'ow_river_crossing',
  'ow_village_security',
  'ow_convoy_escort',
  'ow_border_patrol',
  'ow_mountain_assault',
  'ow_highway_vip_ambush',
  'ow_border_motorcade_strike',
  'ow_mountain_sniper_overwatch',
  'ow_river_sniper_purge',
  'ow_custom_battle',
]);
export type OpenWorldMissionId = z.infer<typeof OpenWorldMissionIdSchema>;

export const CustomBattleStyleSchema = z.enum([
  'ASSAULT',
  'AMBUSH',
  'CAPTURE',
  'DEFEND',
  'RESCUE',
]);
export type CustomBattleStyle = z.infer<typeof CustomBattleStyleSchema>;

export const WorldTimeOfDaySchema = z.enum(['DAWN', 'DAY', 'DUSK', 'NIGHT']);
export type WorldTimeOfDay = z.infer<typeof WorldTimeOfDaySchema>;

export const VehicleTypeIdSchema = z.enum(['ford_raptor', 'military_truck', 'apc_vehicle', 'tank', 'helicopter']);
export type VehicleTypeId = z.infer<typeof VehicleTypeIdSchema>;

export const VehicleCameraModeSchema = z.enum(['CHASE', 'HOOD']);
export type VehicleCameraMode = z.infer<typeof VehicleCameraModeSchema>;

export interface VehicleHudState {
  readonly vehicleId: string;
  readonly typeId: VehicleTypeId;
  readonly displayName: string;
  readonly faction?: FactionId | 'SHARED';
  readonly hp: number;
  readonly maxHp: number;
  readonly speedKmh: number;
  readonly gear: 'R' | 'N' | 'D';
  readonly surface: 'ROAD' | 'OFFROAD' | 'SHALLOW_WATER';
  readonly rpmPct: number;
  readonly cameraMode: VehicleCameraMode;
  readonly occupiedSeats: number;
  readonly totalSeats: number;
  readonly seatIndex?: number;
  readonly seatRole?: string;
  readonly isDriver?: boolean;
  readonly isTank?: boolean;
  readonly isHelicopter?: boolean;
  readonly isOpticZoom?: boolean;
  readonly altitudeMeters?: number;
  readonly cannonCooldownSec?: number;
  readonly cannonReadyPct?: number;
  readonly occupantCallsigns?: readonly string[];
  readonly intactTires?: number;
  readonly totalTires?: number;
  readonly glassIntact?: boolean;
  readonly hasCanopy?: boolean;
  readonly convoyCount?: number;
  readonly convoyRole?: 'PLAYER_LEAD' | 'AI_ESCORT';
  readonly convoySeatedAllies?: number;
  readonly convoyTotalAllies?: number;
}

export interface VehicleCoverHudState {
  readonly status: 'NONE' | 'SOLID' | 'PARTIAL' | 'GLASS';
  readonly material: string | null;
  readonly mitigationPct: number;
  readonly vehicleName: string | null;
}

export const MissionDifficultySchema = z.enum(['RECRUIT', 'VETERAN', 'ELITE']);
export type MissionDifficulty = z.infer<typeof MissionDifficultySchema>;

export const MissionRatingSchema = z.enum(['S', 'A', 'B', 'C']);
export type MissionRating = z.infer<typeof MissionRatingSchema>;

export const AIAlertStateSchema = z.enum([
  'NEUTRAL',
  'ALERT',
  'COMBAT',
  'SEARCHING',
  'DEFEATED',
]);
export type AIAlertState = z.infer<typeof AIAlertStateSchema>;

export const SquadCommandSchema = z.enum(['FOLLOW', 'HOLD', 'REGROUP']);
export type SquadCommand = z.infer<typeof SquadCommandSchema>;

export const TeamIdSchema = z.enum(['TATMADAW', 'EAO', 'FFA']);
export type TeamId = z.infer<typeof TeamIdSchema>;

export const HitboxRegionSchema = z.enum(['HEAD', 'TORSO', 'LIMB']);
export type HitboxRegion = z.infer<typeof HitboxRegionSchema>;

export interface WeaponConfig {
  readonly id: WeaponId;
  readonly name: string;
  readonly category:
    | 'ASSAULT RIFLE'
    | 'LIGHT MACHINE GUN'
    | 'SUBMACHINE GUN'
    | 'SNIPER RIFLE'
    | 'SHOTGUN'
    | 'SIDEARM'
    | 'HEAVY LAUNCHER';
  readonly modelPath: string;
  readonly caliber: string;
  readonly audioFire: string;
  readonly fireModes: readonly FireMode[];
  readonly damage: number;
  readonly headshotMultiplier: number;
  readonly limbMultiplier: number;
  readonly rpm: number;
  readonly magazineSize: number;
  readonly maxReserveAmmo: number;
  readonly reloadDurationSec: number;
  readonly effectiveRangeMeters: number;
  readonly maxRangeMeters: number;
  readonly pellets: number;
  readonly hipSpreadRad: number;
  readonly adsSpreadRad: number;
  readonly moveSpreadPenaltyRad: number;
  readonly recoilPitchDeg: number;
  readonly recoilYawDeg: number;
  readonly recoilKickBack: number;
  readonly adsFovDeg: number;
  readonly adsTransitionSpeed: number;
  readonly moveSpeedMultiplier: number;
  readonly unlockLevel: number;
  readonly unlockCostCredits: number;
  readonly hipOffset: readonly [number, number, number];
  readonly isRocketLauncher?: boolean;
  readonly projectileType?: 'HITSCAN' | 'ROCKET' | 'GRENADE' | 'DRONE' | 'HOMING_MISSILE';
  readonly splashRadiusMeters?: number;
  readonly lockOnRangeMeters?: number;
  readonly lockOnDurationSec?: number;
  readonly lockOnConeDeg?: number;
}

export type TargetLockStatus = 'IDLE' | 'SCANNING' | 'ACQUIRING' | 'LOCKED';

export interface TargetLockHudState {
  readonly active: boolean;
  readonly status: TargetLockStatus;
  readonly progressPct: number;
  readonly targetId: string | null;
  readonly targetKind: 'HELICOPTER' | 'SKY_DRONE' | 'VEHICLE' | null;
  readonly targetName: string | null;
  readonly distanceMeters: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly onScreen: boolean;
}

export const SettingsSchema = z.object({
  language: LanguageModeSchema.default('EN_MM'),
  touchControls: TouchControlsModeSchema.default('AUTO'),
  graphicsPreset: GraphicsPresetSchema,
  fov: z.number().min(65).max(110),
  mouseSensitivity: z.number().min(0.1).max(4.0),
  adsSensitivityMultiplier: z.number().min(0.2).max(1.2),
  masterVolume: z.number().min(0).max(1),
  musicVolume: z.number().min(0).max(1).default(0.65),
  voiceVolume: z.number().min(0).max(1).default(0),
  radioVolume: z.number().min(0).max(1).default(0.88),
  weaponVolume: z.number().min(0).max(1).default(0.88),
  environmentVolume: z.number().min(0).max(1).default(0.6),
  subtitlesEnabled: z.boolean().default(true),
  sfxVolume: z.number().min(0).max(1).default(0.88),
  ambienceVolume: z.number().min(0).max(1).default(0.6),
  invertY: z.boolean(),
  showFps: z.boolean(),
  ambientOcclusion: z.boolean().optional(),
  weatherEffects: z.boolean().optional(),
});
export type GameSettings = z.infer<typeof SettingsSchema>;

export interface KillFeedEntry {
  readonly id: string;
  readonly killer: string;
  readonly killerTeam: TeamId;
  readonly victim: string;
  readonly victimTeam: TeamId;
  readonly weaponName: string;
  readonly headshot: boolean;
  readonly isPlayerKiller: boolean;
  readonly timestamp: number;
}

export interface ObjectiveMarker {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly owner: TeamId | 'NEUTRAL';
  readonly captureProgress: number;
}

export interface ZombieHudState {
  readonly active: boolean;
  readonly cityStage: number;
  readonly missionStyle: ZombieMissionStyle;
  readonly cityName: string;
  readonly cityNameMm: string;
  readonly holdoutLabel: string;
  readonly holdoutLabelMm: string;
  readonly holdoutHp: number;
  readonly holdoutMaxHp: number;
  readonly phase: ZombieCityPhase;
  readonly wave: number;
  readonly zombiesAlive: number;
  readonly zombiesKilled: number;
  readonly zombiesTotal: number;
  readonly civiliansSaved: number;
  readonly civiliansFollowing: number;
  readonly civiliansTotal: number;
  readonly reconCompleted: number;
  readonly reconTotal: number;
  readonly allySquadCount: number;
  readonly alliesAlive: number;
  readonly alliesSeated: number;
  readonly allySquadOrder: AllySquadOrder;
  readonly activeReconProgressPct: number;
  readonly activeReconName: string | null;
  readonly nearbyRescuePrompt: string | null;
  readonly liberatedCities: readonly MultiplayerMapId[];
  readonly nextCityMapId: MultiplayerMapId | null;
}

export interface MinimapEntity {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly type:
    | 'PLAYER'
    | 'ALLY'
    | 'HOSTILE'
    | 'OBJECTIVE'
    | 'VIP'
    | 'EXTRACT'
    | 'VEHICLE'
    | 'ZOMBIE'
    | 'CIVILIAN'
    | 'RECON_ZONE';
  readonly label?: string;
}

export interface TacticalMapWaypoint {
  readonly id: string;
  readonly stepNumber: number;
  readonly x: number;
  readonly z: number;
  readonly radiusMeters: number;
  readonly labelEn: string;
  readonly labelMm: string;
  readonly status: 'COMPLETED' | 'ACTIVE' | 'UPCOMING';
  readonly kind: 'OBJECTIVE' | 'BRIDGE' | 'VIP' | 'EXTRACTION' | 'DEFENSE' | 'COMBAT';
}

export interface TacticalNavigationState {
  readonly activeStepNumber: number;
  readonly totalSteps: number;
  readonly headlineEn: string;
  readonly headlineMm: string;
  readonly subtextEn: string;
  readonly subtextMm: string;
  readonly targetX: number;
  readonly targetZ: number;
  readonly distanceMeters: number;
  readonly bearingDeg: number;
  readonly activePathPoints: ReadonlyArray<readonly [number, number]>;
  readonly stepWaypoints: readonly TacticalMapWaypoint[];
}

export interface ScoreboardRow {
  readonly id: string;
  readonly callsign: string;
  readonly team: TeamId;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly objectives: number;
  readonly score: number;
  readonly pingMs: number;
  readonly isLocal: boolean;
}

export interface DamageIndicator {
  readonly id: string;
  readonly sourceX: number;
  readonly sourceZ: number;
  readonly amount: number;
  readonly timestamp: number;
}

export interface OpenWorldMissionOutcomeSnapshot {
  readonly missionId: OpenWorldMissionId;
  readonly codeName: string;
  readonly title: string;
  readonly titleMm: string;
  readonly difficulty: MissionDifficulty;
  readonly durationSec: number;
  readonly kills: number;
  readonly headshots: number;
  readonly vehiclesDestroyed: number;
  readonly xpAwarded: number;
  readonly creditsAwarded: number;
  readonly newlyUnlockedRegions: readonly RegionId[];
  readonly nextMissionId: OpenWorldMissionId | null;
}

export interface OpenWorldMissionHudSnapshot {
  readonly missionId: OpenWorldMissionId;
  readonly codeName: string;
  readonly title: string;
  readonly titleMm: string;
  readonly category: OpenWorldMissionCategory;
  readonly stage: string;
  readonly arrivedAtLocation: boolean;
  readonly distanceToObjectiveMeters: number;
  readonly enemiesAlive: number;
  readonly enemiesTotal: number;
  readonly convoyAlive: number;
  readonly convoyTotal: number;
  readonly captureProgressPct: number;
  readonly rescueProgressPct: number;
  readonly needsCapture: boolean;
  readonly needsRescue: boolean;
  readonly canRescueNow: boolean;
  readonly outcome: OpenWorldMissionOutcomeSnapshot | null;
}

export interface HudTelemetrySnapshot {
  readonly isEngineReady: boolean;
  readonly engineInitError?: string | null;
  readonly language: LanguageMode;
  readonly screen:
    | 'MAIN_MENU'
    | 'IN_GAME'
    | 'PAUSED'
    | 'GAME_OVER'
    | 'MISSION_COMPLETE'
    | 'MISSION_FAILED';
  readonly pointerLocked: boolean;
  readonly isTouchActive: boolean;
  readonly isPortrait: boolean;
  readonly isMapOpen: boolean;
  readonly navigation: TacticalNavigationState | null;
  readonly mode: GameModeId;
  readonly mapId?: MultiplayerMapId | 'bago_open_world';
  readonly mapName: string;
  readonly playerFaction: FactionId;
  readonly health: number;
  readonly maxHealth: number;
  readonly medkits: number;
  readonly maxMedkits: number;
  readonly isHealing: boolean;
  readonly healProgress: number;
  readonly stamina: number;
  readonly isReloading: boolean;
  readonly reloadProgress: number;
  readonly isAds: boolean;
  readonly stance: 'STAND' | 'CROUCH' | 'PRONE' | 'SPRINT';
  readonly activeWeaponId: WeaponId;
  readonly activeWeaponName: string;
  readonly activeCategory: string;
  readonly fireMode: FireMode;
  readonly ammoInMag: number;
  readonly ammoReserve: number;
  readonly primaryWeaponId: WeaponId;
  readonly secondaryWeaponId: WeaponId;
  readonly heavyWeaponId: WeaponId;
  readonly crosshairSpreadPx: number;
  readonly lastHitmarker: { readonly timestamp: number; readonly headshot: boolean; readonly fatal: boolean } | null;
  readonly scoreNotification: { readonly text: string; readonly bonus: string | null; readonly timestamp: number } | null;
  readonly killFeed: readonly KillFeedEntry[];
  readonly objectives: readonly ObjectiveMarker[];
  readonly minimapEntities: readonly MinimapEntity[];
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly regionName: string;
  readonly compassDeg: number;
  readonly squadRoles: readonly SquadRoleMemberStatus[];
  readonly isDroneFpActive: boolean;
  readonly droneAltitude: number;
  readonly droneBombsRemaining: number;
  readonly tatmadawScore: number;
  readonly eaoScore: number;
  readonly alliesAlive: number;
  readonly alliesTotal: number;
  readonly enemiesAlive: number;
  readonly enemiesTotal: number;
  readonly scoreLimit: number;
  readonly matchTimerSec: number;
  readonly fps: number;
  readonly pingMs: number;
  readonly isMultiplayerConnected: boolean;
  readonly mpRuleset?: DuelRuleset;
  readonly mpRoundNumber?: number;
  readonly mpRoundPhase?: RoundPhase;
  readonly mpRoundPhaseTimerSec?: number;
  readonly mpSidesSwitched?: boolean;
  readonly mpRoundWinnerTeam?: string;
  readonly mpCaptureOwner?: string;
  readonly mpCaptureLeadingTeam?: string;
  readonly mpCaptureProgress?: number;
  readonly mpCaptureContested?: boolean;
  readonly spectatorTargetCallsign?: string | null;
  readonly respawnCountdownSec: number;
  readonly winnerText: string | null;
  readonly scoreboard: readonly ScoreboardRow[];
  readonly damageIndicators: readonly DamageIndicator[];
  readonly rangeAccuracyPct: number;
  readonly rangeTargetsHit: number;
  readonly activeVehicle: VehicleHudState | null;
  readonly vehicleCover?: VehicleCoverHudState | null;
  readonly nearbyVehiclePrompt: string | null;
  readonly openWorldMission?: OpenWorldMissionHudSnapshot | null;
  readonly zombieHud?: ZombieHudState | null;
  readonly bagoOps?: BagoOpsHudState | null;
  readonly artillery?: ArtilleryHudState | null;
  readonly targetLock?: TargetLockHudState | null;
}

export const PlayerProfileDtoSchema = z.object({
  user_id: z.string(),
  callsign: z.string(),
  level: z.number().int().nonnegative(),
  xp: z.number().int().nonnegative(),
  credits: z.number().int().nonnegative(),
  mmr: z.number().int().nonnegative(),
  rank_tier: z.string(),
  kills: z.number().int().nonnegative(),
  deaths: z.number().int().nonnegative(),
  headshots: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  matches_played: z.number().int().nonnegative(),
  unlocked_weapons: z.array(WeaponIdSchema),
  customization: z.object({
    visorColor: z.string(),
    camoId: z.string(),
  }),
});
export type PlayerProfileDto = z.infer<typeof PlayerProfileDtoSchema>;

export const AuthResponseDtoSchema = z.object({
  access_token: z.string(),
  csrf_token: z.string(),
  user: z.object({
    id: z.string(),
    username: z.string(),
    email: z.string(),
  }),
  profile: PlayerProfileDtoSchema,
});
export type AuthResponseDto = z.infer<typeof AuthResponseDtoSchema>;

export const MissionCompletionRecordDtoSchema = z.object({
  mission_id: MissionIdSchema,
  difficulty: MissionDifficultySchema,
  rating: MissionRatingSchema,
  best_duration_sec: z.number().nonnegative(),
  kills: z.number().int().nonnegative(),
  optional_completed: z.boolean(),
  completions_count: z.number().int().positive(),
});
export type MissionCompletionRecordDto = z.infer<typeof MissionCompletionRecordDtoSchema>;

export const CampaignProgressDtoSchema = z.object({
  unlocked_missions: z.array(MissionIdSchema),
  completed_missions: z.array(MissionCompletionRecordDtoSchema),
});
export type CampaignProgressDto = z.infer<typeof CampaignProgressDtoSchema>;

export const MissionCompleteResponseDtoSchema = z.object({
  xp_awarded: z.number().int().nonnegative(),
  credits_awarded: z.number().int().nonnegative(),
  rating: MissionRatingSchema,
  newly_unlocked_mission: MissionIdSchema.nullable(),
  progress: CampaignProgressDtoSchema,
  profile: PlayerProfileDtoSchema,
});
export type MissionCompleteResponseDto = z.infer<typeof MissionCompleteResponseDtoSchema>;

export const RoomSummaryDtoSchema = z.object({
  id: z.string(),
  room_code: z.string(),
  mode: GameModeIdSchema,
  map_id: z.string(),
  is_ranked: z.boolean(),
  status: z.enum(['WAITING', 'ACTIVE', 'COMPLETED', 'ABORTED']),
  current_players: z.number().int(),
  max_players: z.number().int(),
  score_limit: z.number().int(),
});
export type RoomSummaryDto = z.infer<typeof RoomSummaryDtoSchema>;

export const WsRemotePlayerSchema = z.object({
  id: z.string(),
  callsign: z.string(),
  team: TeamIdSchema,
  pos: z.tuple([z.number(), z.number(), z.number()]),
  vel: z.tuple([z.number(), z.number(), z.number()]),
  yaw: z.number(),
  pitch: z.number(),
  stance: z.enum(['STAND', 'CROUCH', 'PRONE', 'SPRINT']),
  hp: z.number().int(),
  weapon_id: WeaponIdSchema,
  ammo_mag: z.number().int(),
  ammo_reserve: z.number().int(),
  kills: z.number().int(),
  deaths: z.number().int(),
  headshots: z.number().int(),
  objectives: z.number().int(),
  score: z.number().int(),
});
export type WsRemotePlayer = z.infer<typeof WsRemotePlayerSchema>;

export const WsServerPacketSchema = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('welcome'),
    self_id: z.string(),
    team: TeamIdSchema,
    server_tick: z.number().int(),
    mode: GameModeIdSchema,
    score_limit: z.number().int(),
  }),
  z.object({
    t: z.literal('snap'),
    server_tick: z.number().int(),
    ack_seq: z.number().int(),
    clock_ms: z.number(),
    scores: z.object({ tatmadaw: z.number().int(), eao: z.number().int() }),
    timer_s: z.number().int(),
    objectives: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        x: z.number(),
        y: z.number(),
        z: z.number(),
        owner: z.enum(['TATMADAW', 'EAO', 'FFA', 'NEUTRAL']),
        capture_progress: z.number(),
      })
    ),
    players: z.array(WsRemotePlayerSchema),
  }),
  z.object({
    t: z.literal('hit'),
    attacker_id: z.string(),
    victim_id: z.string(),
    hitbox: HitboxRegionSchema,
    dmg: z.number().int(),
    fatal: z.boolean(),
    hp_remaining: z.number().int(),
    origin: z.tuple([z.number(), z.number(), z.number()]),
  }),
  z.object({
    t: z.literal('kill'),
    killer_callsign: z.string(),
    killer_team: TeamIdSchema,
    victim_callsign: z.string(),
    victim_team: TeamIdSchema,
    weapon_id: WeaponIdSchema,
    headshot: z.boolean(),
  }),
  z.object({
    t: z.literal('end'),
    winner_text: z.string(),
    xp_gained: z.number().int(),
    credits_gained: z.number().int(),
    mmr_delta: z.number().int(),
  }),
  z.object({
    t: z.literal('pong'),
    client_ts: z.number(),
  }),
]);
export type WsServerPacket = z.infer<typeof WsServerPacketSchema>;
