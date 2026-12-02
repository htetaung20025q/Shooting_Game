import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARTILLERY_120MM_CONFIG,
  ArtilleryStrikeSystem,
  type ArtilleryImpactEvent,
} from '../combat/ArtilleryStrikeSystem';
import { ArtilleryMortarVisual } from '../combat/ArtilleryMortarVisual';

describe('Phase 16: Position 4 — 120mm Artillery Direct Shoot & Map-Pin Fire Support', () => {
  it('validates and clamps map-pinned coordinates strictly within playable bounds', () => {
    const sys = new ArtilleryStrikeSystem();

    // Non-finite inputs rejected safely via Zod schema
    expect(sys.setPin(Number.NaN, 10, 1080, 820)).toBeNull();
    expect(sys.setPin(10, Number.POSITIVE_INFINITY, 1080, 820)).toBeNull();
    expect(sys.getPin()).toBeNull();

    // Out-of-bounds coordinates safely clamped inside Eastern Bago bounds
    const clamped = sys.setPin(5000, -4000, 1080, 820);
    expect(clamped).toEqual({ x: 1074, z: -814 });
    expect(sys.getMinimapEntities().length).toBe(1);

    sys.clearPin();
    expect(sys.getPin()).toBeNull();
    expect(sys.getMinimapEntities().length).toBe(0);
  });

  it('enforces atomic salvo ammo, cooldown anti-spam, and launches 3 staggered 120mm HE shells to impact', () => {
    const sys = new ArtilleryStrikeSystem();
    sys.equipped = true;

    let seed = 42;
    const rng = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    const fire1 = sys.fireSalvo({
      targetX: 220,
      targetZ: -140,
      boundsHalfX: 1080,
      boundsHalfZ: 820,
      attackerFaction: 'TATMADAW',
      attackerCallsign: 'GHOST-01',
      rng,
    });
    expect(fire1.ok).toBe(true);
    expect(sys.getSalvosRemaining()).toBe(ARTILLERY_120MM_CONFIG.MAX_SALVOS - 1);
    expect(sys.getCooldownSec()).toBe(ARTILLERY_120MM_CONFIG.COOLDOWN_SEC);

    // Immediate second click blocked by cooldown (zero TOCTOU double-fire)
    const fireSpam = sys.fireSalvo({
      targetX: 220,
      targetZ: -140,
      boundsHalfX: 1080,
      boundsHalfZ: 820,
      attackerFaction: 'TATMADAW',
      attackerCallsign: 'GHOST-01',
      rng,
    });
    expect(fireSpam.ok).toBe(false);
    expect(fireSpam.reason).toBe('COOLDOWN');
    expect(sys.getSalvosRemaining()).toBe(ARTILLERY_120MM_CONFIG.MAX_SALVOS - 1);

    const impacts: ArtilleryImpactEvent[] = [];
    let launchedCount = 0;
    let whistleCount = 0;
    let removedMeshes = 0;

    // Step 5 seconds of ballistic flight (3 staggered shells dropping from 165m altitude)
    for (let i = 0; i < 100; i++) {
      sys.step({
        dt: 0.05,
        sampleGroundY: () => 8.5,
        createShellMesh: (pos) => {
          const g = new THREE.Group();
          g.position.copy(pos);
          return g;
        },
        onShellLaunched: () => {
          launchedCount++;
        },
        onShellWhistle: () => {
          whistleCount++;
        },
        onShellImpact: (ev) => {
          impacts.push(ev);
        },
        onRemoveMesh: () => {
          removedMeshes++;
        },
      });
    }

    expect(launchedCount).toBe(ARTILLERY_120MM_CONFIG.SHELLS_PER_SALVO);
    expect(whistleCount).toBe(ARTILLERY_120MM_CONFIG.SHELLS_PER_SALVO);
    expect(impacts.length).toBe(ARTILLERY_120MM_CONFIG.SHELLS_PER_SALVO);
    expect(removedMeshes).toBe(ARTILLERY_120MM_CONFIG.SHELLS_PER_SALVO);

    for (const imp of impacts) {
      expect(imp.blastRadiusMeters).toBe(ARTILLERY_120MM_CONFIG.BLAST_RADIUS_METERS);
      expect(imp.maxDamage).toBe(ARTILLERY_120MM_CONFIG.MAX_DAMAGE);
      expect(Math.hypot(imp.impactPoint.x - 220, imp.impactPoint.z - -140)).toBeLessThan(14);
      expect(imp.impactPoint.y).toBeCloseTo(8.65, 1);
    }

    // Wait out remaining cooldown and verify next salvo fires cleanly
    for (let i = 0; i < 70; i++) {
      sys.step({
        dt: 0.05,
        sampleGroundY: () => 8.5,
        onShellImpact: () => undefined,
      });
    }
    expect(sys.canFire()).toBe(true);

    // Verify clean reset restores ammo and removes any in-flight shells
    sys.fireSalvo({
      targetX: 0,
      targetZ: 0,
      boundsHalfX: 360,
      boundsHalfZ: 360,
      attackerFaction: 'EAO',
      attackerCallsign: 'GHOST-01',
      rng,
    });
    sys.step({
      dt: 0.05,
      sampleGroundY: () => 0,
      createShellMesh: () => new THREE.Group(),
      onShellImpact: () => undefined,
    });
    let resetRemoved = 0;
    sys.reset(() => {
      resetRemoved++;
    });
    expect(resetRemoved).toBeGreaterThanOrEqual(1);
    expect(sys.equipped).toBe(false);
    expect(sys.getPin()).toBeNull();
    expect(sys.getSalvosRemaining()).toBe(ARTILLERY_120MM_CONFIG.MAX_SALVOS);
  });

  it('plays the 3-stage 3D 120mm mortar prepare animation, traverses toward target, and animates shell launch recoil', () => {
    const sceneRoot = new THREE.Group();
    const mortar = new ArtilleryMortarVisual(sceneRoot);
    expect(mortar.root.visible).toBe(false);
    expect(mortar.isPrepared).toBe(false);

    const playerPos = new THREE.Vector3(10, 5, 20);
    mortar.beginPrepare(playerPos, 0, () => 5.0);
    expect(mortar.root.visible).toBe(true);
    expect(mortar.root.position.y).toBeCloseTo(5.0, 2);
    expect(mortar.isPrepared).toBe(false);

    const events: string[] = [];
    for (let i = 0; i < 32; i++) {
      mortar.update({
        dt: 0.05,
        playerFeetPos: playerPos,
        playerYaw: 0,
        targetXZ: [120, -180],
        sampleGroundY: () => 5.0,
        callbacks: {
          onBaseplateSlam: () => events.push('SLAM'),
          onBarrelLock: () => events.push('LOCK'),
          onPrepareComplete: () => events.push('READY'),
        },
      });
    }

    expect(events).toEqual(['SLAM', 'LOCK', 'READY']);
    expect(mortar.isPrepared).toBe(true);
    expect(mortar.prepareProgressPct).toBe(100);

    // Fire 120mm shell out of barrel -> spawns rising launch projectile & smoke
    let smokeCount = 0;
    const beforeChildren = sceneRoot.children.length;
    mortar.triggerRoundFire(() => {
      smokeCount++;
    });
    expect(smokeCount).toBeGreaterThanOrEqual(3);
    expect(sceneRoot.children.length).toBeGreaterThan(beforeChildren);

    // Stow hides mortar cleanly
    mortar.stow();
    expect(mortar.root.visible).toBe(false);
    expect(mortar.isPrepared).toBe(false);
  });
});
