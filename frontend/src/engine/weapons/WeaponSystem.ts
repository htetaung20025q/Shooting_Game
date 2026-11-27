import * as THREE from 'three';
import type { FireMode, WeaponConfig, WeaponId } from '../../contracts/game.contracts';
import { WEAPON_REGISTRY } from './WeaponRegistry';

export interface WeaponSlotState {
  weaponId: WeaponId;
  ammoInMag: number;
  ammoReserve: number;
  fireModeIndex: number;
  isReloading: boolean;
  reloadElapsed: number;
  reloadStageFlags: { magOutPlayed: boolean; magInPlayed: boolean; boltPlayed: boolean };
}

export interface ShotRaySpec {
  readonly direction: THREE.Vector3;
  readonly weapon: WeaponConfig;
}

export class WeaponSystem {
  // 3-Slot Tactical Loadout: [0] Primary, [1] Sidearm, [2] Heavy RPG-7 Launcher!
  public slots: [WeaponSlotState, WeaponSlotState, WeaponSlotState];
  public activeSlotIndex: 0 | 1 | 2 = 0;
  private fireCooldown = 0;
  private dynamicBloomRad = 0;
  private burstShotsQueued = 0;

  public constructor(
    primaryId: WeaponId = 'ma1_carbine',
    secondaryId: WeaponId = 'usp45_pistol',
    heavyId: WeaponId = 'rpg7_launcher'
  ) {
    this.slots = [
      this.makeFreshSlot(primaryId),
      this.makeFreshSlot(secondaryId),
      this.makeFreshSlot(heavyId),
    ];
  }

  private makeFreshSlot(weaponId: WeaponId): WeaponSlotState {
    const cfg = WEAPON_REGISTRY[weaponId];
    return {
      weaponId,
      ammoInMag: cfg.magazineSize,
      ammoReserve: cfg.maxReserveAmmo,
      fireModeIndex: 0,
      isReloading: false,
      reloadElapsed: 0,
      reloadStageFlags: { magOutPlayed: false, magInPlayed: false, boltPlayed: false },
    };
  }

  public configureLoadout(
    primaryId: WeaponId,
    secondaryId: WeaponId,
    heavyId: WeaponId = 'rpg7_launcher'
  ): void {
    this.slots = [
      this.makeFreshSlot(primaryId),
      this.makeFreshSlot(secondaryId),
      this.makeFreshSlot(heavyId),
    ];
    this.activeSlotIndex = 0;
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
      this.slots[targetSlot] = this.makeFreshSlot(weaponId);
      this.switchSlot(targetSlot);
    }
  }

  public switchSlot(slotIdx: 0 | 1 | 2): boolean {
    if (this.activeSlotIndex === slotIdx) return false;
    this.activeState.isReloading = false;
    this.activeSlotIndex = slotIdx;
    this.fireCooldown = 0.22;
    this.dynamicBloomRad = 0;
    this.burstShotsQueued = 0;
    return true;
  }

  public get activeState(): WeaponSlotState {
    return this.slots[this.activeSlotIndex];
  }

  public get activeConfig(): WeaponConfig {
    return WEAPON_REGISTRY[this.activeState.weaponId];
  }

  public get activeFireMode(): FireMode {
    const modes = this.activeConfig.fireModes;
    return modes[this.activeState.fireModeIndex % modes.length];
  }

  public cycleFireMode(): FireMode {
    const st = this.activeState;
    const modes = this.activeConfig.fireModes;
    st.fireModeIndex = (st.fireModeIndex + 1) % modes.length;
    this.burstShotsQueued = 0;
    return this.activeFireMode;
  }

  public startReload(): boolean {
    const st = this.activeState;
    const cfg = this.activeConfig;
    if (st.isReloading || st.ammoInMag >= cfg.magazineSize || st.ammoReserve <= 0) {
      return false;
    }
    this.burstShotsQueued = 0;
    st.isReloading = true;
    st.reloadElapsed = 0;
    st.reloadStageFlags = { magOutPlayed: false, magInPlayed: false, boltPlayed: false };
    return true;
  }

  public refillAllAmmo(): void {
    for (const s of this.slots) {
      const cfg = WEAPON_REGISTRY[s.weaponId];
      s.ammoInMag = cfg.magazineSize;
      s.ammoReserve = cfg.maxReserveAmmo;
      s.isReloading = false;
    }
  }

  public get reloadProgress(): number {
    const st = this.activeState;
    if (!st.isReloading) return 0;
    return Math.min(1, st.reloadElapsed / this.activeConfig.reloadDurationSec);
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
    onReloadSound: (soundId: 'reload_mag_out' | 'reload_mag_in' | 'reload_bolt') => void
  ): void {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.dynamicBloomRad = THREE.MathUtils.damp(this.dynamicBloomRad, 0, 7.5, dt);

    const st = this.activeState;
    const cfg = this.activeConfig;
    if (st.isReloading) {
      st.reloadElapsed += dt;
      const p = st.reloadElapsed / cfg.reloadDurationSec;
      if (p >= 0.12 && !st.reloadStageFlags.magOutPlayed) {
        st.reloadStageFlags.magOutPlayed = true;
        onReloadSound('reload_mag_out');
      }
      if (p >= 0.52 && !st.reloadStageFlags.magInPlayed) {
        st.reloadStageFlags.magInPlayed = true;
        onReloadSound('reload_mag_in');
      }
      if (p >= 0.78 && !st.reloadStageFlags.boltPlayed) {
        st.reloadStageFlags.boltPlayed = true;
        onReloadSound('reload_bolt');
      }
      if (st.reloadElapsed >= cfg.reloadDurationSec) {
        const needed = cfg.magazineSize - st.ammoInMag;
        const transfer = Math.min(needed, st.ammoReserve);
        st.ammoInMag += transfer;
        st.ammoReserve -= transfer;
        st.isReloading = false;
        st.reloadElapsed = 0;
      }
    }
  }

  public tryFire(
    fireHeld: boolean,
    fireJustPressed: boolean,
    camera: THREE.Camera,
    adsBlend: number,
    horizontalSpeed: number,
    crouched: boolean
  ): { fired: boolean; dryFire: boolean; rays: ShotRaySpec[] } {
    const st = this.activeState;
    const cfg = this.activeConfig;
    const mode = this.activeFireMode;

    if (st.isReloading) {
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
      if (fireJustPressed) {
        this.fireCooldown = 0.2;
        if (st.ammoReserve > 0) this.startReload();
        return { fired: false, dryFire: true, rays: [] };
      }
      return { fired: false, dryFire: false, rays: [] };
    }

    st.ammoInMag -= 1;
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
