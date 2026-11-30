import * as THREE from 'three';
import type { FireMode, WeaponConfig, WeaponId } from '../../contracts/game.contracts';
import { WEAPON_REGISTRY } from './WeaponRegistry';
import {
  WeaponStateManager,
  type ManagedWeaponSlot,
  type WeaponAnimationEvent,
  type WeaponHandlingState,
} from './WeaponStateManager';

export type WeaponSlotState = ManagedWeaponSlot;

export interface ShotRaySpec {
  readonly direction: THREE.Vector3;
  readonly weapon: WeaponConfig;
}

export class WeaponSystem {
  public readonly stateManager: WeaponStateManager;
  private fireCooldown = 0;
  private dynamicBloomRad = 0;
  private burstShotsQueued = 0;

  public constructor(
    primaryId: WeaponId = 'ma1_carbine',
    secondaryId: WeaponId = 'usp45_pistol',
    heavyId: WeaponId = 'rpg7_launcher'
  ) {
    this.stateManager = new WeaponStateManager(primaryId, secondaryId, heavyId);
  }

  public get slots(): [WeaponSlotState, WeaponSlotState, WeaponSlotState] {
    return this.stateManager.slots;
  }

  public get activeSlotIndex(): 0 | 1 | 2 {
    return this.stateManager.activeSlotIndex;
  }

  public get activeState(): WeaponSlotState {
    return this.stateManager.activeSlot;
  }

  public get activeConfig(): WeaponConfig {
    return this.stateManager.activeConfig;
  }

  public get visualWeaponConfig(): WeaponConfig {
    return WEAPON_REGISTRY[this.stateManager.visualWeaponId];
  }

  public get activeFireMode(): FireMode {
    return this.stateManager.activeFireMode;
  }

  public get handlingState(): WeaponHandlingState {
    return this.stateManager.handlingState;
  }

  public get reloadProgress(): number {
    return this.stateManager.reloadProgress;
  }

  public onAnimationEvent(listener: (ev: WeaponAnimationEvent) => void): () => void {
    return this.stateManager.onEvent(listener);
  }

  public configureLoadout(
    primaryId: WeaponId,
    secondaryId: WeaponId,
    heavyId: WeaponId = 'rpg7_launcher'
  ): void {
    this.stateManager.configureLoadout(primaryId, secondaryId, heavyId);
    this.fireCooldown = 0;
    this.dynamicBloomRad = 0;
    this.burstShotsQueued = 0;
  }

  public equipSpecificWeapon(weaponId: WeaponId): void {
    if (this.slots[0].weaponId === weaponId) {
      this.switchSlot(0);
    } else if (this.slots[1].weaponId === weaponId) {
      this.switchSlot(1);
    } else if (this.slots[2].weaponId === weaponId) {
      this.switchSlot(2);
    } else {
      const cfg = WEAPON_REGISTRY[weaponId];
      const targetSlot: 0 | 1 | 2 =
        cfg.category === 'HEAVY LAUNCHER' ? 2 : cfg.category === 'SIDEARM' ? 1 : 0;
      this.slots[targetSlot] = this.stateManager.createSlot(weaponId);
      if (this.activeSlotIndex === targetSlot) {
        this.stateManager.visualWeaponId = weaponId;
      } else {
        this.switchSlot(targetSlot);
      }
    }
  }

  public switchSlot(slotIdx: 0 | 1 | 2): boolean {
    if (!this.stateManager.initiateSwitch(slotIdx)) return false;
    this.fireCooldown = 0.22;
    this.dynamicBloomRad = 0;
    this.burstShotsQueued = 0;
    return true;
  }

  public startInspect(): boolean {
    return this.stateManager.startInspect();
  }

  public cycleFireMode(): FireMode {
    const st = this.activeState;
    const modes = this.activeConfig.fireModes;
    st.fireModeIndex = (st.fireModeIndex + 1) % modes.length;
    this.burstShotsQueued = 0;
    return this.activeFireMode;
  }

  public startReload(): boolean {
    this.burstShotsQueued = 0;
    return this.stateManager.startReload();
  }

  public refillAllAmmo(): void {
    this.stateManager.refillAllAmmo();
  }

  public syncAuthoritativeSlotState(
    weaponId: WeaponId,
    ammoInMag: number,
    ammoReserve: number,
    isReloading: boolean
  ): void {
    const active = this.stateManager.activeSlot;
    if (active.weaponId !== weaponId) return;
    if (!active.isReloading && !isReloading) {
      active.ammoInMag = Math.max(0, ammoInMag);
      active.ammoReserve = Math.max(0, ammoReserve);
    } else if (!isReloading && active.isReloading) {
      active.ammoInMag = Math.max(0, ammoInMag);
      active.ammoReserve = Math.max(0, ammoReserve);
      active.isReloading = false;
      active.reloadElapsed = 0;
    }
  }

  public computeCurrentSpreadRad(adsBlend: number, horizontalSpeed: number, crouched: boolean): number {
    const cfg = this.activeConfig;
    const base = THREE.MathUtils.lerp(cfg.hipSpreadRad, cfg.adsSpreadRad, adsBlend);
    const speedFactor =
      Math.min(1, horizontalSpeed / 6.5) * cfg.moveSpreadPenaltyRad * (1 - adsBlend * 0.65);
    const stanceScale = crouched ? 0.72 : 1.0;
    return (base + speedFactor + this.dynamicBloomRad) * stanceScale;
  }

  public update(
    dt: number,
    onReloadSound: (soundId: 'reload_mag_out' | 'reload_mag_in' | 'reload_bolt') => void,
    isAds = false,
    isSprinting = false
  ): void {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.dynamicBloomRad = THREE.MathUtils.damp(this.dynamicBloomRad, 0, 7.5, dt);
    this.stateManager.step(dt, isAds, isSprinting, onReloadSound);

    // Seamless auto-reload whenever the active magazine is empty and reserve ammo is available
    const st = this.activeState;
    if (
      st.ammoInMag <= 0 &&
      st.ammoReserve > 0 &&
      !st.isReloading &&
      this.fireCooldown <= 0 &&
      !isSprinting &&
      this.stateManager.canFireNow(false)
    ) {
      this.burstShotsQueued = 0;
      this.startReload();
    }
  }

  public tryFire(
    fireHeld: boolean,
    fireJustPressed: boolean,
    camera: THREE.Camera,
    adsBlend: number,
    horizontalSpeed: number,
    crouched: boolean,
    isSprinting = false
  ): { fired: boolean; dryFire: boolean; rays: ShotRaySpec[] } {
    const st = this.activeState;
    const cfg = this.activeConfig;
    const mode = this.activeFireMode;

    if (!this.stateManager.canFireNow(isSprinting)) {
      return { fired: false, dryFire: false, rays: [] };
    }

    if (mode === 'BURST' && fireJustPressed && this.fireCooldown <= 0 && this.burstShotsQueued === 0) {
      this.burstShotsQueued = Math.min(3, Math.max(1, st.ammoInMag));
    }

    const triggerValid =
      mode === 'AUTO'
        ? fireHeld
        : mode === 'BURST'
          ? this.burstShotsQueued > 0
          : fireJustPressed;

    if (!triggerValid || this.fireCooldown > 0) {
      return { fired: false, dryFire: false, rays: [] };
    }

    if (st.ammoInMag <= 0) {
      this.burstShotsQueued = 0;
      if (st.ammoReserve > 0) {
        this.fireCooldown = 0.2;
        this.startReload();
        return { fired: false, dryFire: fireJustPressed, rays: [] };
      }
      if (fireJustPressed) {
        this.fireCooldown = 0.2;
        return { fired: false, dryFire: true, rays: [] };
      }
      return { fired: false, dryFire: false, rays: [] };
    }

    st.ammoInMag -= 1;
    this.stateManager.notifyWeaponFired();

    if (mode === 'BURST') {
      this.burstShotsQueued = Math.max(0, this.burstShotsQueued - 1);
      this.fireCooldown = this.burstShotsQueued > 0 ? 60.0 / (cfg.rpm * 1.15) : 0.22;
    } else {
      this.fireCooldown = 60.0 / cfg.rpm;
    }

    const spreadRad = this.computeCurrentSpreadRad(adsBlend, horizontalSpeed, crouched);
    this.dynamicBloomRad = Math.min(0.038, this.dynamicBloomRad + cfg.recoilPitchDeg * 0.0038);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    const rays: ShotRaySpec[] = [];
    for (let i = 0; i < cfg.pellets; i++) {
      const r = spreadRad * Math.sqrt(Math.random());
      const theta = Math.random() * Math.PI * 2;
      const dir = forward
        .clone()
        .addScaledVector(right, Math.cos(theta) * r)
        .addScaledVector(up, Math.sin(theta) * r)
        .normalize();
      rays.push({ direction: dir, weapon: cfg });
    }

    return { fired: true, dryFire: false, rays };
  }
}
