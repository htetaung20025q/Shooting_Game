import type { FireMode, WeaponConfig, WeaponId } from '../../contracts/game.contracts';
import { WEAPON_REGISTRY } from './WeaponRegistry';
import { resolveWeaponAnimationProfile } from './MagazineAnimationController';

export type WeaponHandlingState =
  | 'IDLE'
  | 'ADS'
  | 'SHOOTING'
  | 'SPRINTING'
  | 'INSPECTING'
  | 'RELOAD_MAG_OUT'
  | 'RELOAD_MAG_IN'
  | 'RELOAD_TRANSITION'
  | 'WEAPON_ACTION'
  | 'SWITCHING_OUT'
  | 'SWITCHING_IN';

export type WeaponAnimationEventType =
  | 'RELOAD_STARTED'
  | 'MAGAZINE_REMOVED'
  | 'MAGAZINE_INSERTED'
  | 'SHELL_INSERTED'
  | 'WEAPON_ACTION_PLAYED'
  | 'ANIMATION_COMPLETED'
  | 'WEAPON_SWITCH_STARTED'
  | 'WEAPON_SWITCH_SWAPPED'
  | 'INSPECT_STARTED';

export interface WeaponAnimationEvent {
  readonly type: WeaponAnimationEventType;
  readonly weaponId: WeaponId;
  readonly ammoInMag: number;
  readonly ammoReserve: number;
}

export interface ManagedWeaponSlot {
  weaponId: WeaponId;
  ammoInMag: number;
  ammoReserve: number;
  fireModeIndex: number;
  isReloading: boolean;
  reloadElapsed: number;
  reloadTotalSec: number;
  shellsToLoad: number;
  shellsLoadedSoFar: number;
  ammoCommittedInCurrentReload: boolean;
  reloadStageFlags: {
    magOutPlayed: boolean;
    magInPlayed: boolean;
    boltPlayed: boolean;
  };
}

const HOLSTER_DURATION_SEC = 0.1;
const DRAW_DURATION_SEC = 0.12;
const INSPECT_DURATION_SEC = 2.6;
const SNIPER_BOLT_ACTION_SEC = 0.88;

/**
 * Authoritative First-Person Weapon State Manager:
 * - Synchronizes 3D reload/action keyframes with exact ammunition state transitions.
 * - Updates ammoInMag & ammoReserve at the exact MAGAZINE_INSERTED / SHELL_INSERTED keyframe
 *   rather than when reload starts or after bolt-rack finishes.
 * - Blocks shooting during incompatible states and prevents duplicate reload requests.
 */
export class WeaponStateManager {
  public slots: [ManagedWeaponSlot, ManagedWeaponSlot, ManagedWeaponSlot];
  public activeSlotIndex: 0 | 1 | 2 = 0;
  public visualWeaponId: WeaponId;

  public handlingState: WeaponHandlingState = 'IDLE';
  public switchPhase: 'NONE' | 'HOLSTER' | 'DRAW' = 'NONE';
  public switchElapsed = 0;

  public isInspecting = false;
  public inspectElapsed = 0;

  public actionElapsed = 0;
  public actionDuration = 0;
  private shootingStateHoldSec = 0;

  private readonly listeners = new Set<(ev: WeaponAnimationEvent) => void>();

  public constructor(
    primaryId: WeaponId = 'ma1_carbine',
    secondaryId: WeaponId = 'usp45_pistol',
    heavyId: WeaponId = 'rpg7_launcher'
  ) {
    this.slots = [
      this.createSlot(primaryId),
      this.createSlot(secondaryId),
      this.createSlot(heavyId),
    ];
    this.visualWeaponId = primaryId;
  }

  public onEvent(listener: (ev: WeaponAnimationEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(type: WeaponAnimationEventType, slot: ManagedWeaponSlot): void {
    const ev: WeaponAnimationEvent = {
      type,
      weaponId: slot.weaponId,
      ammoInMag: slot.ammoInMag,
      ammoReserve: slot.ammoReserve,
    };
    for (const fn of this.listeners) {
      fn(ev);
    }
  }

  public createSlot(weaponId: WeaponId): ManagedWeaponSlot {
    const cfg = WEAPON_REGISTRY[weaponId];
    return {
      weaponId,
      ammoInMag: cfg.magazineSize,
      ammoReserve: cfg.maxReserveAmmo,
      fireModeIndex: 0,
      isReloading: false,
      reloadElapsed: 0,
      reloadTotalSec: cfg.reloadDurationSec,
      shellsToLoad: 0,
      shellsLoadedSoFar: 0,
      ammoCommittedInCurrentReload: false,
      reloadStageFlags: { magOutPlayed: false, magInPlayed: false, boltPlayed: false },
    };
  }

  public get activeSlot(): ManagedWeaponSlot {
    return this.slots[this.activeSlotIndex];
  }

  public get activeConfig(): WeaponConfig {
    return WEAPON_REGISTRY[this.activeSlot.weaponId];
  }

  public get activeFireMode(): FireMode {
    const modes = this.activeConfig.fireModes;
    return modes[this.activeSlot.fireModeIndex % modes.length];
  }

  public get reloadProgress(): number {
    const st = this.activeSlot;
    if (!st.isReloading || st.reloadTotalSec <= 0) return 0;
    return Math.min(1, st.reloadElapsed / st.reloadTotalSec);
  }

  public get shellCycleProgress(): number {
    const st = this.activeSlot;
    if (!st.isReloading || st.shellsToLoad <= 0) return 0;
    const p = this.reloadProgress;
    if (p < 0.14 || p > 0.84) return 0;
    const span = (p - 0.14) / 0.7;
    return (span * st.shellsToLoad) % 1;
  }

  public get inspectProgress(): number {
    if (!this.isInspecting) return 0;
    return Math.min(1, this.inspectElapsed / INSPECT_DURATION_SEC);
  }

  public get switchProgress(): number {
    if (this.switchPhase === 'HOLSTER') {
      return Math.min(1, this.switchElapsed / HOLSTER_DURATION_SEC);
    }
    if (this.switchPhase === 'DRAW') {
      return Math.min(1, this.switchElapsed / DRAW_DURATION_SEC);
    }
    return 1;
  }

  public get actionProgress(): number {
    if (this.actionDuration <= 0) return 0;
    return Math.min(1, this.actionElapsed / this.actionDuration);
  }

  public configureLoadout(
    primaryId: WeaponId,
    secondaryId: WeaponId,
    heavyId: WeaponId = 'rpg7_launcher'
  ): void {
    this.slots = [
      this.createSlot(primaryId),
      this.createSlot(secondaryId),
      this.createSlot(heavyId),
    ];
    this.activeSlotIndex = 0;
    this.visualWeaponId = primaryId;
    this.switchPhase = 'NONE';
    this.switchElapsed = 0;
    this.isInspecting = false;
    this.actionDuration = 0;
    this.actionElapsed = 0;
    this.handlingState = 'IDLE';
  }

  public refillAllAmmo(): void {
    for (const s of this.slots) {
      const cfg = WEAPON_REGISTRY[s.weaponId];
      s.ammoInMag = cfg.magazineSize;
      s.ammoReserve = cfg.maxReserveAmmo;
      s.isReloading = false;
      s.reloadElapsed = 0;
      s.ammoCommittedInCurrentReload = false;
    }
  }

  public startInspect(): boolean {
    const st = this.activeSlot;
    if (
      st.isReloading ||
      this.switchPhase !== 'NONE' ||
      this.actionDuration > 0 ||
      this.isInspecting
    ) {
      return false;
    }
    this.isInspecting = true;
    this.inspectElapsed = 0;
    this.handlingState = 'INSPECTING';
    this.emit('INSPECT_STARTED', st);
    return true;
  }

  public cancelInspect(): void {
    if (this.isInspecting) {
      this.isInspecting = false;
      this.inspectElapsed = 0;
    }
  }

  public initiateSwitch(slotIdx: 0 | 1 | 2): boolean {
    if (this.activeSlotIndex === slotIdx) return false;
    // Cancel any incomplete reload cleanly (if mag wasn't inserted yet, ammo stays untouched!)
    const prev = this.activeSlot;
    prev.isReloading = false;
    prev.reloadElapsed = 0;
    this.cancelInspect();
    this.actionDuration = 0;
    this.actionElapsed = 0;

    this.visualWeaponId = prev.weaponId;
    this.activeSlotIndex = slotIdx;
    this.switchPhase = 'HOLSTER';
    this.switchElapsed = 0;
    this.handlingState = 'SWITCHING_OUT';
    this.emit('WEAPON_SWITCH_STARTED', this.activeSlot);
    return true;
  }

  public startReload(): boolean {
    const st = this.activeSlot;
    const cfg = this.activeConfig;
    // Prevent duplicate reload events or reloading during weapon switch / full mag / zero reserve
    if (
      st.isReloading ||
      this.switchPhase !== 'NONE' ||
      st.ammoInMag >= cfg.magazineSize ||
      st.ammoReserve <= 0
    ) {
      return false;
    }

    this.cancelInspect();
    this.actionDuration = 0;
    this.actionElapsed = 0;

    const profile = resolveWeaponAnimationProfile(st.weaponId);
    const needed = Math.min(cfg.magazineSize - st.ammoInMag, st.ammoReserve);
    st.isReloading = true;
    st.reloadElapsed = 0;
    st.shellsToLoad = profile === 'SHOTGUN_TUBE' ? needed : 0;
    st.shellsLoadedSoFar = 0;
    st.ammoCommittedInCurrentReload = false;
    st.reloadTotalSec =
      profile === 'SHOTGUN_TUBE'
        ? Math.max(1.15, 0.55 + needed * 0.34)
        : cfg.reloadDurationSec;
    st.reloadStageFlags = { magOutPlayed: false, magInPlayed: false, boltPlayed: false };
    this.handlingState = 'RELOAD_MAG_OUT';
    this.emit('RELOAD_STARTED', st);
    return true;
  }

  /**
   * Returns true if firing is currently permitted (also supports shotgun fire-interrupt when >=1 shell loaded!).
   */
  public canFireNow(isSprinting: boolean): boolean {
    if (this.switchPhase !== 'NONE') return false;
    if (this.actionDuration > 0) return false;
    if (isSprinting) return false;

    const st = this.activeSlot;
    if (st.isReloading) {
      const profile = resolveWeaponAnimationProfile(st.weaponId);
      if (profile === 'SHOTGUN_TUBE' && st.ammoInMag > 0 && st.shellsLoadedSoFar > 0) {
        // Tactical shotgun interrupt: slam loading gate shut & fire chambered round!
        st.isReloading = false;
        st.reloadElapsed = 0;
        this.handlingState = 'SHOOTING';
        return true;
      }
      return false;
    }
    return true;
  }

  public notifyWeaponFired(): void {
    this.cancelInspect();
    this.shootingStateHoldSec = 0.14;
    this.handlingState = 'SHOOTING';

    const st = this.activeSlot;
    const profile = resolveWeaponAnimationProfile(st.weaponId);
    if (profile === 'SNIPER_BOLT' && st.ammoInMag > 0) {
      this.actionDuration = SNIPER_BOLT_ACTION_SEC;
      this.actionElapsed = 0;
    }
  }

  public step(
    dt: number,
    isAds: boolean,
    isSprinting: boolean,
    onReloadSound: (soundId: 'reload_mag_out' | 'reload_mag_in' | 'reload_bolt') => void
  ): void {
    if (isSprinting || isAds) {
      this.cancelInspect();
    }

    // 1. Step 2-Stage Weapon Switching (HOLSTER -> swap 3D model -> DRAW -> IDLE)
    if (this.switchPhase === 'HOLSTER') {
      this.switchElapsed += dt;
      this.handlingState = 'SWITCHING_OUT';
      if (this.switchElapsed >= HOLSTER_DURATION_SEC) {
        const overflow = this.switchElapsed - HOLSTER_DURATION_SEC;
        this.visualWeaponId = this.activeSlot.weaponId;
        this.switchPhase = 'DRAW';
        this.switchElapsed = overflow;
        this.handlingState = 'SWITCHING_IN';
        this.emit('WEAPON_SWITCH_SWAPPED', this.activeSlot);
        if (this.switchElapsed >= DRAW_DURATION_SEC) {
          this.switchPhase = 'NONE';
          this.switchElapsed = 0;
          this.emit('ANIMATION_COMPLETED', this.activeSlot);
        }
      }
      return;
    }

    if (this.switchPhase === 'DRAW') {
      this.switchElapsed += dt;
      this.handlingState = 'SWITCHING_IN';
      if (this.switchElapsed >= DRAW_DURATION_SEC) {
        this.switchPhase = 'NONE';
        this.switchElapsed = 0;
        this.emit('ANIMATION_COMPLETED', this.activeSlot);
      } else {
        return;
      }
    }

    // 2. Step Post-Shot Bolt-Action / Weapon Action Cycle
    if (this.actionDuration > 0) {
      const prevP = this.actionElapsed / this.actionDuration;
      this.actionElapsed += dt;
      const curP = this.actionElapsed / this.actionDuration;
      this.handlingState = 'WEAPON_ACTION';
      if (prevP < 0.35 && curP >= 0.35) {
        onReloadSound('reload_bolt');
        this.emit('WEAPON_ACTION_PLAYED', this.activeSlot);
      }
      if (this.actionElapsed >= this.actionDuration) {
        this.actionDuration = 0;
        this.actionElapsed = 0;
        this.emit('ANIMATION_COMPLETED', this.activeSlot);
      } else {
        return;
      }
    }

    // 3. Step Synchronized Reload State Machine & Exact Keyframe Ammo Commit
    const st = this.activeSlot;
    const cfg = this.activeConfig;
    if (st.isReloading) {
      st.reloadElapsed += dt;
      const p = st.reloadElapsed / st.reloadTotalSec;
      const profile = resolveWeaponAnimationProfile(st.weaponId);

      if (p >= 0.12 && !st.reloadStageFlags.magOutPlayed) {
        st.reloadStageFlags.magOutPlayed = true;
        onReloadSound('reload_mag_out');
        this.emit('MAGAZINE_REMOVED', st);
      }

      if (profile === 'SHOTGUN_TUBE' && st.shellsToLoad > 0) {
        // Per-shell shotgun tube insertion keyframes across p = [0.18 .. 0.82]
        const shellProgress = Math.max(0, Math.min(1, (p - 0.18) / 0.64));
        const targetLoaded = Math.min(
          st.shellsToLoad,
          Math.floor(shellProgress * st.shellsToLoad + 1e-5)
        );
        while (st.shellsLoadedSoFar < targetLoaded && st.ammoReserve > 0 && st.ammoInMag < cfg.magazineSize) {
          st.shellsLoadedSoFar += 1;
          st.ammoInMag += 1;
          st.ammoReserve -= 1;
          st.reloadStageFlags.magInPlayed = true;
          onReloadSound('reload_mag_in');
          this.emit('SHELL_INSERTED', st);
        }
        this.handlingState = p < 0.84 ? 'RELOAD_MAG_IN' : 'WEAPON_ACTION';
      } else {
        // Magazine-fed & launcher weapons commit ammunition at the exact MAGAZINE_INSERTED keyframe (p = 0.60)!
        const magInsertPoint = profile === 'LAUNCHER_RPG' ? 0.68 : 0.6;
        if (p < 0.4) {
          this.handlingState = 'RELOAD_MAG_OUT';
        } else if (p < magInsertPoint) {
          this.handlingState = 'RELOAD_MAG_IN';
        } else if (p < 0.78) {
          this.handlingState = 'RELOAD_TRANSITION';
        } else {
          this.handlingState = 'WEAPON_ACTION';
        }

        if (p >= 0.52 && !st.reloadStageFlags.magInPlayed) {
          st.reloadStageFlags.magInPlayed = true;
          onReloadSound('reload_mag_in');
        }

        if (p >= magInsertPoint && !st.ammoCommittedInCurrentReload) {
          st.ammoCommittedInCurrentReload = true;
          const needed = cfg.magazineSize - st.ammoInMag;
          const transfer = Math.min(needed, st.ammoReserve);
          st.ammoInMag += transfer;
          st.ammoReserve -= transfer;
          this.emit('MAGAZINE_INSERTED', st);
        }
      }

      if (p >= 0.78 && !st.reloadStageFlags.boltPlayed) {
        st.reloadStageFlags.boltPlayed = true;
        onReloadSound('reload_bolt');
        this.emit('WEAPON_ACTION_PLAYED', st);
      }

      if (st.reloadElapsed >= st.reloadTotalSec) {
        // Safety guarantee for extreme single-step dt jumps in headless tests
        if (!st.ammoCommittedInCurrentReload && profile !== 'SHOTGUN_TUBE') {
          st.ammoCommittedInCurrentReload = true;
          const needed = cfg.magazineSize - st.ammoInMag;
          const transfer = Math.min(needed, st.ammoReserve);
          st.ammoInMag += transfer;
          st.ammoReserve -= transfer;
          this.emit('MAGAZINE_INSERTED', st);
        }
        st.isReloading = false;
        st.reloadElapsed = 0;
        this.handlingState = 'IDLE';
        this.emit('ANIMATION_COMPLETED', st);
      }
      return;
    }

    // 4. Step Interactive Weapon Inspection [F]
    if (this.isInspecting) {
      this.inspectElapsed += dt;
      this.handlingState = 'INSPECTING';
      if (this.inspectElapsed >= INSPECT_DURATION_SEC) {
        this.isInspecting = false;
        this.inspectElapsed = 0;
        this.handlingState = 'IDLE';
        this.emit('ANIMATION_COMPLETED', st);
      }
      return;
    }

    // 5. Locomotion / Combat Handling States
    if (this.shootingStateHoldSec > 0) {
      this.shootingStateHoldSec = Math.max(0, this.shootingStateHoldSec - dt);
      this.handlingState = 'SHOOTING';
    } else if (isSprinting) {
      this.handlingState = 'SPRINTING';
    } else if (isAds) {
      this.handlingState = 'ADS';
    } else {
      this.handlingState = 'IDLE';
    }
  }
}
