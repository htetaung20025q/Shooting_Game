import type { VehicleGear, VehicleSurfaceKind } from '../vehicle/VehiclePhysics';
import type { AudioManager } from './AudioManager';

export interface VehicleAudioTelemetry {
  readonly active: boolean;
  readonly speedMps: number;
  readonly lateralSpeedMps: number;
  readonly throttle: number;
  readonly rpmNormalized: number;
  readonly gear: VehicleGear;
  readonly surface: VehicleSurfaceKind;
  readonly tireSkidIntensity: number;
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

  public constructor(private readonly audio: AudioManager) {}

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

    // Simulated 6-speed transmission sawtooth saw-tooth RPM step wave
    const virtualGear = Math.min(6, Math.max(1, Math.floor(absSpeed / 5.4) + 1));
    const gearLocalRpm = ((absSpeed % 5.4) / 5.4) * 0.55 + t.rpmNormalized * 0.45;
    const baseFreq = t.gear === 'R' ? 54 + absSpeed * 4.2 : 44 + gearLocalRpm * 76 + virtualGear * 6;

    this.engineOscPrimary?.frequency.setTargetAtTime(baseFreq, now, smooth);
    this.engineOscSub?.frequency.setTargetAtTime(baseFreq * 0.5, now, smooth);

    const filterCutoff = 190 + t.rpmNormalized * 520 + Math.abs(t.throttle) * 280;
    this.engineFilter?.frequency.setTargetAtTime(filterCutoff, now, smooth);

    const targetEngineGain = 0.045 + t.rpmNormalized * 0.08 + Math.abs(t.throttle) * 0.04;
    this.engineGain?.gain.setTargetAtTime(targetEngineGain, now, smooth);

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

  private silence(ctx: AudioContext | null): void {
    if (!this.started || !ctx) return;
    const now = ctx.currentTime;
    this.engineGain?.gain.setTargetAtTime(0.0001, now, 0.08);
    this.tireGain?.gain.setTargetAtTime(0.0001, now, 0.08);
  }

  public stop(): void {
    this.silence(this.audio.getAudioContext());
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.started = false;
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
