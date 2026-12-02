import type { VehicleTypeId } from '../../contracts/game.contracts';
import type { VehicleGear, VehicleSurfaceKind } from '../vehicle/VehiclePhysics';
import type { AudioManager, SoundId } from './AudioManager';

export interface VehicleAudioTelemetry {
  readonly active: boolean;
  readonly vehicleType?: VehicleTypeId;
  readonly speedMps: number;
  readonly lateralSpeedMps: number;
  readonly throttle: number;
  readonly rpmNormalized: number;
  readonly rotorRpm?: number;
  readonly gear: VehicleGear;
  readonly surface: VehicleSurfaceKind;
  readonly tireSkidIntensity: number;
}

function resolveLoopSoundIdForVehicle(vehicleType?: VehicleTypeId): SoundId | null {
  if (vehicleType === 'tank' || vehicleType === 'apc_vehicle') return 'vehicle_tank_track';
  if (vehicleType === 'helicopter') return 'vehicle_helicopter';
  if (vehicleType === 'military_truck') return 'vehicle_truck';
  return null;
}

/**
 * Real-Time Procedural WebAudio Engine + Tire/Surface Synthesizer for Drivable Vehicles.
 * Produces twin-turbo V6 exhaust harmonics with simulated 6-speed shifts alongside
 * surface-adaptive tire noise (asphalt road, off-road gravel, shallow river splash).
 */
export class VehicleAudioSynth {
  private started = false;
  private disposed = false;

  private engineOscPrimary: OscillatorNode | null = null;
  private engineOscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private tireNoiseSrc: AudioBufferSourceNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;

  // Real MP3 sample-backed continuous loop for Tank Tracks, Military Truck & Helicopter Rotors
  private sampleLoopSrc: AudioBufferSourceNode | null = null;
  private sampleLoopGain: GainNode | null = null;
  private activeLoopSoundId: SoundId | null = null;

  // Constant external ambient rotor loop so active helicopters are always heard from the ground too
  private extHeliSrc: AudioBufferSourceNode | null = null;
  private extHeliGain: GainNode | null = null;
  private lastHeliPlaybackRate = 1.0;
  private lastHeliGain = 0;

  public constructor(private readonly audio: AudioManager) {}

  public getActiveLoopSoundId(): SoundId | null {
    return this.activeLoopSoundId;
  }

  public getHelicopterAudioDebugState(): {
    readonly playbackRate: number;
    readonly gain: number;
    readonly externalActive: boolean;
  } {
    return {
      playbackRate: this.lastHeliPlaybackRate,
      gain: this.lastHeliGain,
      externalActive: this.extHeliSrc !== null,
    };
  }

  private stopExternalHelicopterLoop(): void {
    if (this.extHeliSrc) {
      try {
        this.extHeliSrc.stop();
        this.extHeliSrc.disconnect();
      } catch {
        // Ignore already-stopped loop node
      }
      this.extHeliSrc = null;
    }
    if (this.extHeliGain) {
      try {
        this.extHeliGain.disconnect();
      } catch {
        // Safe cleanup
      }
      this.extHeliGain = null;
    }
  }

  private stopSampleLoop(): void {
    if (this.sampleLoopSrc) {
      try {
        this.sampleLoopSrc.stop();
        this.sampleLoopSrc.disconnect();
      } catch {
        // Ignore already-stopped loop node
      }
      this.sampleLoopSrc = null;
    }
    if (this.sampleLoopGain) {
      try {
        this.sampleLoopGain.disconnect();
      } catch {
        // Safe cleanup
      }
      this.sampleLoopGain = null;
    }
    this.activeLoopSoundId = null;
  }

  private ensureSampleLoop(ctx: AudioContext, desiredId: SoundId | null): boolean {
    if (!desiredId) {
      if (this.activeLoopSoundId) this.stopSampleLoop();
      return false;
    }
    if (this.activeLoopSoundId === desiredId && this.sampleLoopSrc && this.sampleLoopGain) {
      return true;
    }
    const envBus = this.audio.getEnvironmentBus();
    const buf = this.audio.getDecodedSoundBuffer(desiredId);
    if (!envBus || !buf) {
      if (this.activeLoopSoundId) this.stopSampleLoop();
      return false;
    }
    this.stopSampleLoop();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    src.connect(gain);
    gain.connect(envBus);
    src.start(0);
    this.sampleLoopSrc = src;
    this.sampleLoopGain = gain;
    this.activeLoopSoundId = desiredId;
    return true;
  }

  private ensureGraph(): boolean {
    if (this.disposed) return false;
    if (this.started) return true;

    const ctx = this.audio.getAudioContext();
    const envBus = this.audio.getEnvironmentBus();
    if (!ctx || !envBus || ctx.state !== 'running') {
      return false;
    }

    // 1. Twin-Turbo V6 Engine Synth (Sawtooth + Sub-Octave Triangle -> Dynamic Lowpass)
    this.engineOscPrimary = ctx.createOscillator();
    this.engineOscPrimary.type = 'sawtooth';
    this.engineOscPrimary.frequency.value = 46;

    this.engineOscSub = ctx.createOscillator();
    this.engineOscSub.type = 'triangle';
    this.engineOscSub.frequency.value = 23;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 240;
    this.engineFilter.Q.value = 2.6;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0001;

    this.engineOscPrimary.connect(this.engineFilter);
    this.engineOscSub.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(envBus);

    // 2. Surface & Skid Noise Synth (White Noise Loop -> Bandpass Filter)
    const sampleCount = Math.floor(ctx.sampleRate * 1.5);
    const noiseBuf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.tireNoiseSrc = ctx.createBufferSource();
    this.tireNoiseSrc.buffer = noiseBuf;
    this.tireNoiseSrc.loop = true;

    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 720;
    this.tireFilter.Q.value = 1.1;

    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0.0001;

    this.tireNoiseSrc.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(envBus);

    this.engineOscPrimary.start();
    this.engineOscSub.start();
    this.tireNoiseSrc.start();
    this.started = true;
    return true;
  }

  public update(dt: number, t: VehicleAudioTelemetry): void {
    const ctx = this.audio.getAudioContext();
    if (!t.active) {
      this.silence(ctx);
      return;
    }
    if (!this.ensureGraph() || !ctx) return;

    const now = ctx.currentTime;
    const smooth = Math.max(0.02, Math.min(0.18, dt * 2.5));
    const absSpeed = Math.abs(t.speedMps);

    // Real MP3 sample-backed loop for Tank Tracks, Military Truck, and Helicopter Rotors
    const desiredLoopId = resolveLoopSoundIdForVehicle(t.vehicleType);
    const hasSampleLoop = this.ensureSampleLoop(ctx, desiredLoopId);
    if (hasSampleLoop && this.sampleLoopSrc && this.sampleLoopGain) {
      let targetRate = 1.0;
      let targetSampleGain = 0.25;
      if (desiredLoopId === 'vehicle_helicopter') {
        // Constant, rock-steady helicopter rotor sound effect (zero pitch warble or throttle drop-outs)
        targetRate = 1.0;
        targetSampleGain = 0.72;
        this.lastHeliPlaybackRate = targetRate;
        this.lastHeliGain = targetSampleGain;
      } else if (desiredLoopId === 'vehicle_tank_track') {
        // Tank track rattle scales strongly with movement speed while idling softly at rest
        const moveFactor = Math.min(1, absSpeed / 12);
        targetRate = 0.78 + moveFactor * 0.48 + Math.abs(t.throttle) * 0.08;
        targetSampleGain = 0.06 + moveFactor * 0.64 + Math.abs(t.throttle) * 0.14;
      } else if (desiredLoopId === 'vehicle_truck') {
        const moveFactor = Math.min(1, absSpeed / 18);
        targetRate = 0.84 + moveFactor * 0.4 + t.rpmNormalized * 0.16;
        targetSampleGain = 0.18 + moveFactor * 0.46 + Math.abs(t.throttle) * 0.16;
      }
      this.sampleLoopSrc.playbackRate.setTargetAtTime(targetRate, now, smooth);
      this.sampleLoopGain.gain.setTargetAtTime(targetSampleGain, now, smooth);
    }

    // Simulated 6-speed transmission sawtooth saw-tooth RPM step wave (full for Ford Raptor / fallback, subtle sub-rumble for sampled vehicles)
    const virtualGear = Math.min(6, Math.max(1, Math.floor(absSpeed / 5.4) + 1));
    const gearLocalRpm = ((absSpeed % 5.4) / 5.4) * 0.55 + t.rpmNormalized * 0.45;
    const baseFreq = t.gear === 'R' ? 54 + absSpeed * 4.2 : 44 + gearLocalRpm * 76 + virtualGear * 6;

    this.engineOscPrimary?.frequency.setTargetAtTime(baseFreq, now, smooth);
    this.engineOscSub?.frequency.setTargetAtTime(baseFreq * 0.5, now, smooth);

    const filterCutoff = 190 + t.rpmNormalized * 520 + Math.abs(t.throttle) * 280;
    this.engineFilter?.frequency.setTargetAtTime(filterCutoff, now, smooth);

    const synthWeight = hasSampleLoop ? (desiredLoopId === 'vehicle_helicopter' ? 0.001 : 0.18) : 1.0;
    const targetEngineGain =
      (0.045 + t.rpmNormalized * 0.08 + Math.abs(t.throttle) * 0.04) * synthWeight;
    this.engineGain?.gain.setTargetAtTime(Math.max(0.0001, targetEngineGain), now, smooth);

    // Surface & tire traction audio modulation
    const tireSpeedFactor = Math.min(1, absSpeed / 22);
    let tireFreq = 760;
    let tireQ = 0.9;
    let targetTireGain = tireSpeedFactor * 0.032;

    if (t.surface === 'SHALLOW_WATER') {
      tireFreq = 1650 + tireSpeedFactor * 600;
      tireQ = 0.7;
      targetTireGain = tireSpeedFactor * 0.14;
    } else if (t.surface === 'OFFROAD') {
      tireFreq = 390 + tireSpeedFactor * 260;
      tireQ = 1.4;
      targetTireGain = tireSpeedFactor * 0.085 + t.tireSkidIntensity * 0.07;
    } else {
      tireFreq = 880 + t.tireSkidIntensity * 1450;
      tireQ = 1.1 + t.tireSkidIntensity * 3.8;
      targetTireGain = tireSpeedFactor * 0.038 + t.tireSkidIntensity * 0.11;
    }

    this.tireFilter?.frequency.setTargetAtTime(tireFreq, now, smooth);
    this.tireFilter?.Q.setTargetAtTime(tireQ, now, smooth);
    this.tireGain?.gain.setTargetAtTime(Math.max(0.0001, targetTireGain), now, smooth);
  }

  /**
   * Drives a constant-rate (1.0x) external helicopter rotor loop whenever a live helicopter
   * is present in the world while the local player is outside it (smoothly attenuated by distance).
   */
  public updateExternalHelicopter(dt: number, active: boolean, distanceMeters: number): void {
    if (this.disposed) return;
    const ctx = this.audio.getAudioContext();
    const maxHearDist = 260;

    if (!active || !ctx || ctx.state !== 'running' || distanceMeters >= maxHearDist) {
      if (this.extHeliGain && ctx) {
        this.extHeliGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      } else if (!active) {
        this.stopExternalHelicopterLoop();
      }
      return;
    }

    if (!this.extHeliSrc || !this.extHeliGain) {
      const envBus = this.audio.getEnvironmentBus();
      const buf = this.audio.getDecodedSoundBuffer('vehicle_helicopter');
      if (!envBus || !buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = 1.0;
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      src.connect(gain);
      gain.connect(envBus);
      src.start(0);
      this.extHeliSrc = src;
      this.extHeliGain = gain;
    }

    const atten = Math.max(0.08, 1 - distanceMeters / maxHearDist);
    const targetGain = 0.62 * atten * atten;
    const smooth = Math.max(0.03, Math.min(0.16, dt * 2.5));
    this.extHeliSrc.playbackRate.setTargetAtTime(1.0, ctx.currentTime, smooth);
    this.extHeliGain.gain.setTargetAtTime(targetGain, ctx.currentTime, smooth);
    this.lastHeliPlaybackRate = 1.0;
    this.lastHeliGain = targetGain;
  }

  private silence(ctx: AudioContext | null): void {
    if (!this.started || !ctx) {
      this.stopSampleLoop();
      return;
    }
    const now = ctx.currentTime;
    this.engineGain?.gain.setTargetAtTime(0.0001, now, 0.08);
    this.tireGain?.gain.setTargetAtTime(0.0001, now, 0.08);
    if (this.sampleLoopGain) {
      this.sampleLoopGain.gain.setTargetAtTime(0.0001, now, 0.08);
    }
  }

  public stop(): void {
    this.silence(this.audio.getAudioContext());
  }

  public stopAll(): void {
    const ctx = this.audio.getAudioContext();
    this.silence(ctx);
    this.stopExternalHelicopterLoop();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.started = false;
    this.stopSampleLoop();
    this.stopExternalHelicopterLoop();
    try {
      this.engineOscPrimary?.stop();
      this.engineOscSub?.stop();
      this.tireNoiseSrc?.stop();
      this.engineOscPrimary?.disconnect();
      this.engineOscSub?.disconnect();
      this.engineFilter?.disconnect();
      this.engineGain?.disconnect();
      this.tireNoiseSrc?.disconnect();
      this.tireFilter?.disconnect();
      this.tireGain?.disconnect();
    } catch {
      // Safe cleanup in suspended or mocked WebAudio state
    }
  }
}
