import type { HitboxZone, TeamSide } from '../../../shared/multiplayerTypes.js';
import { SHARED_WEAPON_SPECS, type SharedWeaponId } from '../../../shared/weaponSpecs.js';
import { KillFeedEntrySchema, type GameState } from '../state/GameState.js';
import type { PlayerState } from '../state/PlayerState.js';

export interface DamageEventResult {
  readonly attackerId: string;
  readonly victimId: string;
  readonly damageApplied: number;
  readonly zone: HitboxZone;
  readonly fatal: boolean;
  readonly victimHpRemaining: number;
}

export type DamageSourceWeaponId =
  | SharedWeaponId
  | 'tank_cannon'
  | 'heli_cannon'
  | 'artillery_120mm'
  | 'vehicle_blast'
  | 'vehicle_ram';

export class DamageSystem {
  public computeWeaponDamage(
    weaponId: SharedWeaponId,
    zone: HitboxZone,
    distanceMeters: number
  ): number {
    const spec = SHARED_WEAPON_SPECS[weaponId];
    const zoneMult =
      zone === 'HEAD'
        ? spec.headshotMultiplier
        : zone === 'LIMB'
          ? spec.limbMultiplier
          : 1.0;

    let falloff = 1.0;
    if (distanceMeters > spec.effectiveRangeMeters) {
      const span = Math.max(1, spec.maxRangeMeters - spec.effectiveRangeMeters);
      const t = Math.min(1, (distanceMeters - spec.effectiveRangeMeters) / span);
      falloff = 1.0 - t * 0.45;
    }

    return Math.max(1, Math.round(spec.damage * zoneMult * falloff));
  }

  public computeSplashDamage(
    weaponId: SharedWeaponId,
    distanceToBlastMeters: number
  ): number {
    const spec = SHARED_WEAPON_SPECS[weaponId];
    const radius = spec.splashRadiusMeters ?? 6.5;
    if (distanceToBlastMeters > radius) return 0;
    const falloff = Math.max(0.2, 1 - distanceToBlastMeters / radius);
    return Math.max(1, Math.round(spec.damage * falloff));
  }

  /**
   * Authoritatively applies damage to victim, awards score/kills, pushes KillFeed entry,
   * and returns the exact event result. Zero trust in client health/damage claims.
   */
  public applyDamage(
    state: GameState,
    attacker: PlayerState,
    victim: PlayerState,
    rawDamage: number,
    zone: HitboxZone,
    weaponId: DamageSourceWeaponId,
    respawnDelaySec: number
  ): DamageEventResult | null {
    if (!victim.alive || victim.hp <= 0) return null;
    if (victim.playerId === attacker.playerId) return null;
    if (victim.team === attacker.team) return null;
    if (victim.spawnProtectSec > 0) return null;

    const applied = Math.min(victim.hp, Math.max(1, Math.round(rawDamage)));
    victim.hp -= applied;
    attacker.damageDealt += applied;
    attacker.roundDamageDealt += applied;

    const fatal = victim.hp <= 0;
    if (fatal) {
      victim.hp = 0;
      victim.alive = false;
      victim.isReloading = false;
      victim.deaths += 1;
      victim.respawnTimerSec =
        state.ruleset === 'ELIMINATION_BO5' ? 0 : respawnDelaySec;

      attacker.kills += 1;
      if (zone === 'HEAD') {
        attacker.headshots += 1;
        attacker.score += 125;
      } else {
        attacker.score += 100;
      }

      if (state.ruleset === 'DEATHMATCH') {
        const killerTeam = attacker.team as TeamSide;
        if (killerTeam === 'TATMADAW') {
          state.tatmadawScore += 1;
        } else {
          state.eaoScore += 1;
        }
      }

      const feed = new KillFeedEntrySchema();
      feed.id = `${state.serverTick}_${attacker.playerId.slice(0, 4)}_${victim.playerId.slice(0, 4)}`;
      feed.killerCallsign = attacker.callsign;
      feed.killerTeam = attacker.team;
      feed.victimCallsign = victim.callsign;
      feed.victimTeam = victim.team;
      feed.weaponId = weaponId;
      feed.headshot = zone === 'HEAD';
      feed.serverTick = state.serverTick;

      state.killFeed.unshift(feed);
      while (state.killFeed.length > 8) {
        state.killFeed.pop();
      }
    }

    return {
      attackerId: attacker.playerId,
      victimId: victim.playerId,
      damageApplied: applied,
      zone,
      fatal,
      victimHpRemaining: victim.hp,
    };
  }
}
