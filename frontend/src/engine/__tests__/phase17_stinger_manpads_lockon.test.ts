import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WeaponIdSchema } from '../../contracts/game.contracts';
import { ALL_WEAPON_IDS, WEAPON_REGISTRY } from '../weapons/WeaponRegistry';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { resolveWeaponAnimationProfile } from '../weapons/MagazineAnimationController';
import {
  TargetLockSystem,
  stepHomingMissileVelocity,
  type LockableTarget,
} from '../weapons/TargetLockSystem';

describe('Phase 17: FIM-92 Stinger Anti-Helicopter MANPADS & Target Lock-On', () => {
  it('registers stinger_manpads across Zod schema, WeaponRegistry, AssetRegistry, and launcher animation profiles', () => {
    expect(WeaponIdSchema.parse('stinger_manpads')).toBe('stinger_manpads');
    expect(ALL_WEAPON_IDS).toContain('stinger_manpads');
    expect(AssetRegistry.ALL_MODEL_PATHS).toContain('/assets/models/stinger_manpads.glb');
    expect(resolveWeaponAnimationProfile('stinger_manpads')).toBe('LAUNCHER_RPG');

    const spec = WEAPON_REGISTRY.stinger_manpads;
    expect(spec.category).toBe('HEAVY LAUNCHER');
    expect(spec.isRocketLauncher).toBe(true);
    expect(spec.projectileType).toBe('HOMING_MISSILE');
    expect(spec.damage).toBe(760);
    expect(spec.lockOnRangeMeters).toBe(480);
    expect(spec.unlockLevel).toBe(1);
    expect(spec.unlockCostCredits).toBe(0);
  });

  it('acquires lock onto flying helicopters, prioritizes helicopters over trucks, enforces LOS, and decays off-target', () => {
    const lock = new TargetLockSystem();
    const beeps: boolean[] = [];
    const onSeekerBeep = vi.fn((locked: boolean) => beeps.push(locked));

    const eye = new THREE.Vector3(0, 2, 0);
    const aim = new THREE.Vector3(0, 0.25, -1).normalize();

    const targets: LockableTarget[] = [
      {
        id: 'truck_1',
        kind: 'VEHICLE',
        name: '6x6 TRUCK',
        position: new THREE.Vector3(2, 22, -80),
        velocity: new THREE.Vector3(8, 0, 0),
      },
      {
        id: 'heli_1',
        kind: 'HELICOPTER',
        name: 'UH-60 ARMED HELICOPTER',
        position: new THREE.Vector3(4, 38, -140),
        velocity: new THREE.Vector3(22, 0, -4),
      },
    ];

    // 1. Blocked LOS prevents lock-on (anti-wallhack)
    const blocked = lock.update({
      dt: 0.1,
      active: true,
      eyeOrigin: eye,
      aimDir: aim,
      camera: null,
      targets,
      hasLineOfSight: () => false,
      onSeekerBeep,
    });
    expect(blocked.status).toBe('SCANNING');
    expect(lock.getLockedTarget()).toBeNull();

    // 2. Clear LOS prioritizes the flying helicopter and progresses from ACQUIRING -> LOCKED over 1.35s
    let state = blocked;
    for (let i = 0; i < 16; i++) {
      state = lock.update({
        dt: 0.1,
        active: true,
        eyeOrigin: eye,
        aimDir: aim,
        camera: null,
        targets,
        hasLineOfSight: () => true,
        lockDurationSec: 1.35,
        onSeekerBeep,
      });
    }
    expect(state.status).toBe('LOCKED');
    expect(state.progressPct).toBe(100);
    expect(state.targetId).toBe('heli_1');
    expect(state.targetKind).toBe('HELICOPTER');
    expect(lock.getLockedTarget()?.id).toBe('heli_1');
    expect(beeps.includes(false)).toBe(true);
    expect(beeps.includes(true)).toBe(true);

    // 3. Aiming away from the helicopter cleanly decays and drops the lock
    const awayAim = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < 12; i++) {
      state = lock.update({
        dt: 0.1,
        active: true,
        eyeOrigin: eye,
        aimDir: awayAim,
        camera: null,
        targets,
        hasLineOfSight: () => true,
      });
    }
    expect(state.status).toBe('SCANNING');
    expect(lock.getLockedTarget()).toBeNull();
  });

  it('steers homing SAM missile via proportional lead pursuit to intercept a fast-moving helicopter inside proximity fuse', () => {
    const missilePos = new THREE.Vector3(0, 2.5, 0);
    // Fired initially off-axis (15 degrees left/low) to verify real steering convergence
    const missileVel = new THREE.Vector3(-18, 12, -70);

    const heliPos = new THREE.Vector3(12, 48, -190);
    const heliVel = new THREE.Vector3(26, 1.5, -6);

    let intercepted = false;
    const dt = 0.02;
    for (let step = 0; step < 260; step++) {
      heliPos.addScaledVector(heliVel, dt);
      if (step >= 8) {
        stepHomingMissileVelocity(missilePos, missileVel, heliPos, heliVel, dt, 145.0, 4.2);
      }
      missilePos.addScaledVector(missileVel, dt);

      expect(Number.isFinite(missilePos.x)).toBe(true);
      expect(Number.isFinite(missileVel.y)).toBe(true);

      if (missilePos.distanceTo(heliPos) <= 4.8) {
        intercepted = true;
        break;
      }
    }

    expect(intercepted).toBe(true);
  });
});
