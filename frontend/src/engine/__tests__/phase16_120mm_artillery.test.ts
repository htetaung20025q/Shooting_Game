import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARTILLERY_120MM_CONFIG,
  ArtilleryStrikeSystem,
  type ArtilleryImpactEvent,
} from '../combat/ArtilleryStrikeSystem';
import { ArtilleryMortarVisual } from '../combat/ArtilleryMortarVisual';
import { VehicleAudioSynth } from '../audio/VehicleAudioSynth';
import type { AudioManager } from '../audio/AudioManager';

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

  it('keeps helicopter rotor sound effect constant (1.0x rate, steady gain) both in cockpit and from ground', () => {
    const mkParam = () => ({
      value: 1,
      setTargetAtTime: function (v: number) {
        this.value = v;
      },
    });
    const mkNode = () => ({
      connect: () => undefined,
      disconnect: () => undefined,
      start: () => undefined,
      stop: () => undefined,
      loop: false,
      buffer: null as unknown,
      playbackRate: mkParam(),
      frequency: mkParam(),
      Q: mkParam(),
      gain: mkParam(),
      type: 'sine',
    });
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      sampleRate: 44100,
      createOscillator: mkNode,
      createBiquadFilter: mkNode,
      createGain: mkNode,
      createBufferSource: mkNode,
      createBuffer: () => ({ getChannelData: () => new Float32Array(64) }),
    };
    const fakeBus = mkNode();
    const fakeAudio = {
      getAudioContext: () => fakeCtx,
      getEnvironmentBus: () => fakeBus,
      getDecodedSoundBuffer: () => ({ duration: 4.0 }),
    } as unknown as AudioManager;

    const synth = new VehicleAudioSynth(fakeAudio);

    // 1. Inside helicopter at hover (0 m/s, low rotorRpm) vs high speed (38 m/s, high rotorRpm) -> constant 1.0x rate & 0.72 gain
    synth.update(0.05, {
      active: true,
      vehicleType: 'helicopter',
      speedMps: 0,
      lateralSpeedMps: 0,
      throttle: 0,
      rpmNormalized: 0.1,
      rotorRpm: 0.25,
      gear: 'N',
      surface: 'ROAD',
      tireSkidIntensity: 0,
    });
    const hoverAudio = synth.getHelicopterAudioDebugState();
    expect(hoverAudio.playbackRate).toBe(1.0);
    expect(hoverAudio.gain).toBeCloseTo(0.72, 2);

    synth.update(0.05, {
      active: true,
      vehicleType: 'helicopter',
      speedMps: 38,
      lateralSpeedMps: 5,
      throttle: 1.0,
      rpmNormalized: 1.0,
      rotorRpm: 1.15,
      gear: 'D',
      surface: 'ROAD',
      tireSkidIntensity: 0,
    });
    const fastAudio = synth.getHelicopterAudioDebugState();
    expect(fastAudio.playbackRate).toBe(1.0);
    expect(fastAudio.gain).toBeCloseTo(0.72, 2);

    // 2. Standing on the ground with a live helicopter 45m overhead -> constant 1.0x external rotor loop
    synth.stop();
    synth.updateExternalHelicopter(0.05, true, 45);
    const extAudio = synth.getHelicopterAudioDebugState();
    expect(extAudio.externalActive).toBe(true);
    expect(extAudio.playbackRate).toBe(1.0);
    expect(extAudio.gain).toBeGreaterThan(0.35);

    // 3. Match exit / clearAll cleanly stops external loop
    synth.stopAll();
    expect(synth.getHelicopterAudioDebugState().externalActive).toBe(false);
    synth.dispose();
  });
});
