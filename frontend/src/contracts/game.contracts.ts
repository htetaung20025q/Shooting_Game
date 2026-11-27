import { z } from 'zod';

export const WeaponIdSchema = z.enum([
  'ma1_carbine',
  'ak47_kalashnikov',
  'm4a1_tactical',
  'm249_saw',
  'pkm_mg',
  'mp7_pdw',
  'awm_sniper',
  'svd_marksman',
  'm1014_shotgun',
  'usp45_pistol',
  'glock19_pistol',
  'rpg7_launcher',
  'm79_launcher',
]);
export type WeaponId = z.infer<typeof WeaponIdSchema>;

export const FactionIdSchema = z.enum(['TATMADAW', 'EAO']);
export type FactionId = z.infer<typeof FactionIdSchema>;

export const SoldierRoleSchema = z.enum(['RIFLEMAN', 'HEAVY', 'SQUAD_LEADER', 'SUPPORT']);
export type SoldierRole = z.infer<typeof SoldierRoleSchema>;

export interface SquadRoleMemberStatus {
  readonly id: string;
  readonly callsign: string;
  readonly role: SoldierRole;
  readonly alive: boolean;
  readonly hpPct: number;
}

export const FireModeSchema = z.enum(['AUTO', 'BURST', 'SEMI', 'BOLT', 'PUMP', 'LAUNCHER']);
export type FireMode = z.infer<typeof FireModeSchema>;

export const GraphicsPresetSchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'ULTRA']);
export type GraphicsPreset = z.infer<typeof GraphicsPresetSchema>;

export const GameModeIdSchema = z.enum([
  'PRACTICE_RANGE',
  'SOLO_SKIRMISH',
  'TDM',
  'FFA',
  'DOMINATION',
  'CTF',
]);
export type GameModeId = z.infer<typeof GameModeIdSchema>;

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
  readonly projectileType?: 'HITSCAN' | 'ROCKET' | 'GRENADE';
  readonly splashRadiusMeters?: number;
}

export const SettingsSchema = z.object({
  graphicsPreset: GraphicsPresetSchema,
  fov: z.number().min(65).max(110),
  mouseSensitivity: z.number().min(0.1).max(4.0),
  adsSensitivityMultiplier: z.number().min(0.2).max(1.2),
  masterVolume: z.number().min(0).max(1),
  sfxVolume: z.number().min(0).max(1),
  ambienceVolume: z.number().min(0).max(1),
  invertY: z.boolean(),
  showFps: z.boolean(),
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

export interface MinimapEntity {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly type: 'PLAYER' | 'ALLY' | 'HOSTILE' | 'OBJECTIVE';
  readonly label?: string;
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

export interface HudTelemetrySnapshot {
  readonly screen: 'MAIN_MENU' | 'IN_GAME' | 'PAUSED' | 'GAME_OVER';
  readonly pointerLocked: boolean;
  readonly mode: GameModeId;
  readonly mapName: string;
  readonly playerFaction: FactionId;
  readonly health: number;
  readonly maxHealth: number;
  readonly stamina: number;
  readonly isReloading: boolean;
  readonly reloadProgress: number;
  readonly isAds: boolean;
  readonly stance: 'STAND' | 'CROUCH' | 'SPRINT';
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
  readonly tatmadawScore: number;
  readonly eaoScore: number;
  readonly alliesAlive: number;
  readonly enemiesAlive: number;
  readonly scoreLimit: number;
  readonly matchTimerSec: number;
  readonly fps: number;
  readonly pingMs: number;
  readonly isMultiplayerConnected: boolean;
  readonly respawnCountdownSec: number;
  readonly winnerText: string | null;
  readonly scoreboard: readonly ScoreboardRow[];
  readonly damageIndicators: readonly DamageIndicator[];
  readonly rangeAccuracyPct: number;
  readonly rangeTargetsHit: number;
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
  stance: z.enum(['STAND', 'CROUCH', 'SPRINT']),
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
