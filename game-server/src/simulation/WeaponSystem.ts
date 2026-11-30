import {
  isHeavySlotRestrictedInMode,
  isWeaponCategoryAllowedInMode,
  type MultiplayerMode,
} from '../../../shared/multiplayerTypes.js';
import { SHARED_WEAPON_SPECS, type SharedWeaponId } from '../../../shared/weaponSpecs.js';
import type { PlayerState } from '../state/PlayerState.js';

interface WeaponSlotRuntime {
  weaponId: SharedWeaponId;
  ammoInMag: number;
  ammoReserve: number;
}

interface PlayerWeaponsRuntime {
  slots: [WeaponSlotRuntime, WeaponSlotRuntime, WeaponSlotRuntime];
  activeSlot: 0 | 1 | 2;
  lastFireTsMs: number;
  isReloading: boolean;
  reloadEndsAtMs: number;
}

export type FireValidationFailure =
  | 'PLAYER_DEAD'
  | 'RELOADING'
  | 'WEAPON_MISMATCH'
  | 'LAUNCHER_RESTRICTED'
  | 'FIRE_RATE_EXCEEDED'
  | 'EMPTY_MAGAZINE';

export class WeaponSystem {
  private readonly perPlayer = new Map<string, PlayerWeaponsRuntime>();

  private createSlot(weaponId: SharedWeaponId): WeaponSlotRuntime {
    const spec = SHARED_WEAPON_SPECS[weaponId];
    return {
      weaponId,
      ammoInMag: spec.magazineSize,
      ammoReserve: spec.maxReserveAmmo,
    };
  }

  public initPlayer(
    player: PlayerState,
    primaryId: SharedWeaponId = 'ma1_carbine',
    secondaryId: SharedWeaponId = 'usp45_pistol',
    heavyId: SharedWeaponId = 'rpg7_launcher'
  ): void {
    const rt: PlayerWeaponsRuntime = {
      slots: [
        this.createSlot(primaryId),
        this.createSlot(secondaryId),
        this.createSlot(heavyId),
      ],
      activeSlot: 0,
      lastFireTsMs: 0,
      isReloading: false,
      reloadEndsAtMs: 0,
    };
    this.perPlayer.set(player.playerId, rt);
    this.syncSchema(player, rt);
  }

  public setLoadout(
    player: PlayerState,
    primaryId: SharedWeaponId,
    secondaryId: SharedWeaponId,
    heavyId: SharedWeaponId
  ): boolean {
    const pSpec = SHARED_WEAPON_SPECS[primaryId];
    const sSpec = SHARED_WEAPON_SPECS[secondaryId];
    const hSpec = SHARED_WEAPON_SPECS[heavyId];
    if (sSpec.category !== 'SIDEARM' || hSpec.category !== 'HEAVY LAUNCHER') {
      return false;
    }
    if (pSpec.category === 'SIDEARM' || pSpec.category === 'HEAVY LAUNCHER') {
      return false;
    }
    this.initPlayer(player, primaryId, secondaryId, heavyId);
    return true;
  }

  public clearPlayer(playerId: string): void {
    this.perPlayer.delete(playerId);
  }

  public refillAllAmmo(player: PlayerState): void {
    const rt = this.perPlayer.get(player.playerId);
    if (!rt) {
      this.initPlayer(player);
      return;
    }
    for (const slot of rt.slots) {
      const spec = SHARED_WEAPON_SPECS[slot.weaponId];
      slot.ammoInMag = spec.magazineSize;
      slot.ammoReserve = spec.maxReserveAmmo;
    }
    rt.isReloading = false;
    rt.reloadEndsAtMs = 0;
    rt.activeSlot = 0;
    this.syncSchema(player, rt);
  }

  public getMoveSpeedMultiplier(playerId: string): number {
    const rt = this.perPlayer.get(playerId);
    if (!rt) return 1.0;
    return SHARED_WEAPON_SPECS[rt.slots[rt.activeSlot].weaponId].moveSpeedMultiplier;
  }

  public selectSlot(player: PlayerState, slotIdx: 0 | 1 | 2, mode?: MultiplayerMode): boolean {
    if (slotIdx === 2 && mode && isHeavySlotRestrictedInMode(mode)) {
      return false;
    }
    const rt = this.perPlayer.get(player.playerId);
    if (!rt) return false;
    if (rt.activeSlot === slotIdx) return true;
    rt.activeSlot = slotIdx;
    rt.isReloading = false;
    rt.reloadEndsAtMs = 0;
    this.syncSchema(player, rt);
    return true;
  }

  public startReload(player: PlayerState, weaponId: SharedWeaponId, nowMs = Date.now()): boolean {
    if (!player.alive) return false;
    const rt = this.perPlayer.get(player.playerId);
    if (!rt) return false;
    const slot = rt.slots[rt.activeSlot];
    if (slot.weaponId !== weaponId || rt.isReloading) return false;
    const spec = SHARED_WEAPON_SPECS[slot.weaponId];
    if (slot.ammoInMag >= spec.magazineSize || slot.ammoReserve <= 0) return false;

    rt.isReloading = true;
    rt.reloadEndsAtMs = nowMs + spec.reloadDurationSec * 1000;
    this.syncSchema(player, rt);
    return true;
  }

  public stepReloadTimers(players: Iterable<PlayerState>, nowMs = Date.now()): void {
    for (const player of players) {
      const rt = this.perPlayer.get(player.playerId);
      if (!rt || !rt.isReloading) continue;
      if (nowMs < rt.reloadEndsAtMs) continue;

      const slot = rt.slots[rt.activeSlot];
      const spec = SHARED_WEAPON_SPECS[slot.weaponId];
      const needed = spec.magazineSize - slot.ammoInMag;
      const transfer = Math.min(needed, slot.ammoReserve);
      slot.ammoInMag += transfer;
      slot.ammoReserve -= transfer;
      rt.isReloading = false;
      rt.reloadEndsAtMs = 0;
      this.syncSchema(player, rt);
    }
  }

  /**
   * Authoritatively validates fire rate, active weapon identity, reload completion state,
   * and decrements magazine ammunition on server before running hit detection.
   */
  public validateAndConsumeShot(
    player: PlayerState,
    weaponId: SharedWeaponId,
    nowMs = Date.now(),
    mode?: MultiplayerMode
  ): { ok: true } | { ok: false; reason: FireValidationFailure } {
    if (!player.alive) {
      return { ok: false, reason: 'PLAYER_DEAD' };
    }
    const spec = SHARED_WEAPON_SPECS[weaponId];
    if (mode && !isWeaponCategoryAllowedInMode(mode, spec.category)) {
      return { ok: false, reason: 'LAUNCHER_RESTRICTED' };
    }
    const rt = this.perPlayer.get(player.playerId);
    if (!rt) {
      return { ok: false, reason: 'WEAPON_MISMATCH' };
    }
    const slot = rt.slots[rt.activeSlot];
    if (slot.weaponId !== weaponId) {
      return { ok: false, reason: 'WEAPON_MISMATCH' };
    }
    if (rt.isReloading) {
      return { ok: false, reason: 'RELOADING' };
    }
    const minIntervalMs = (60_000 / spec.rpm) * 0.92;
    if (rt.lastFireTsMs > 0 && nowMs - rt.lastFireTsMs < minIntervalMs) {
      return { ok: false, reason: 'FIRE_RATE_EXCEEDED' };
    }
    if (slot.ammoInMag <= 0) {
      return { ok: false, reason: 'EMPTY_MAGAZINE' };
    }

    slot.ammoInMag -= 1;
    rt.lastFireTsMs = nowMs;
    this.syncSchema(player, rt);
    return { ok: true };
  }

  private syncSchema(player: PlayerState, rt: PlayerWeaponsRuntime): void {
    const slot = rt.slots[rt.activeSlot];
    player.activeSlot = rt.activeSlot;
    player.activeWeaponId = slot.weaponId;
    player.ammoInMag = slot.ammoInMag;
    player.ammoReserve = slot.ammoReserve;
    player.isReloading = rt.isReloading;
  }
}
