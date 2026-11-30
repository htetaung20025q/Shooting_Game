import type { SharedWeaponId } from './weaponSpecs.js';

export type MultiplayerMode = 'DUEL_1V1' | 'TEAM_5V5';
export type TeamSide = 'TATMADAW' | 'EAO';
export type RoomLifecycleStatus = 'LOBBY' | 'COUNTDOWN' | 'IN_PROGRESS' | 'ENDED' | 'CLOSED';
export type MatchOutcome = 'WIN' | 'LOSS' | 'DRAW';
export type PlayerStance = 'STAND' | 'CROUCH' | 'SPRINT';
export type HitboxZone = 'HEAD' | 'TORSO' | 'LIMB';

export const SIMULATION_CONSTANTS = {
  TICK_RATE_HZ: 30,
  FIXED_DT_SEC: 1 / 30,
  SNAPSHOT_RATE_HZ: 20,
  DEFAULT_INTERP_BUFFER_MS: 100,
  DUEL_MAX_PLAYERS: 2,
  DUEL_DEFAULT_SCORE_LIMIT: 10,
  TEAM_BATTLE_MAX_PLAYERS: 10,
  TEAM_MAX_PER_SIDE: 5,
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
  PLAYER_STAND_EYE_HEIGHT: 1.66,
  PLAYER_CROUCH_EYE_HEIGHT: 1.06,
  SPEED_STAND: 5.3,
  SPEED_SPRINT: 7.85,
  SPEED_CROUCH: 2.85,
  SPEED_ADS_MULT: 0.68,
  GROUND_ACCEL: 15.5,
  GROUND_FRICTION: 10.5,
  AIR_ACCEL: 3.6,
  JUMP_VELOCITY: 7.9,
  GRAVITY: 22.0,
  WORLD_BOUNDS_HALF: 168,
  MAX_HISTORY_FRAMES: 64,
  RECONNECT_GRACE_SEC: 30,
} as const;

export interface PrivateMatchConfig {
  readonly mode: MultiplayerMode;
  readonly matchDurationSec: number;
  readonly scoreLimit: number;
  readonly mapId: 'sector_zero';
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
}

export interface ClientReloadCommand {
  readonly weaponId: SharedWeaponId;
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

export function isHeavySlotRestrictedInMode(mode: MultiplayerMode): boolean {
  return mode === 'DUEL_1V1';
}

export function isWeaponCategoryAllowedInMode(mode: MultiplayerMode, category: string): boolean {
  if (mode === 'DUEL_1V1' && category === 'HEAVY LAUNCHER') {
    return false;
  }
  return true;
}
