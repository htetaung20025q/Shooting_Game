import * as THREE from 'three';
import type { GameSettings } from '../../contracts/game.contracts';

const SOUND_FILES = [
  'ar_fire',
  'ma1_fire',
  'ak_fire',
  'lmg_fire',
  'pkm_fire',
  'rpg_launch',
  'm79_thump',
  'smg_fire',
  'sniper_fire',
  'svd_fire',
  'shotgun_fire',
  'pistol_fire',
  'glock_fire',
  'reload_mag_out',
  'reload_mag_in',
  'reload_bolt',
  'dry_fire',
  'shell_casing',
  'step_concrete_1',
  'step_concrete_2',
  'step_metal_1',
  'step_dirt_1',
  'impact_concrete',
  'impact_metal',
  'impact_flesh',
  'hitmarker',
  'headshot',
  'explosion',
  'drone_buzz',
  'bomb_whistle',
  'ambience_urban',
] as const;

export type SoundId = (typeof SOUND_FILES)[number];

export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private reverbConvolverIndoor: ConvolverNode | null = null;
  private reverbConvolverOutdoor: ConvolverNode | null = null;
  private indoorWetGain: GainNode | null = null;
  private outdoorWetGain: GainNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;

  private readonly rawDataCache = new Map<SoundId, ArrayBuffer>();
  private readonly decodedBuffers = new Map<SoundId, AudioBuffer>();
  private stepToggle = false;
  private settings: GameSettings;

  public constructor(initialSettings: GameSettings) {
    this.settings = initialSettings;
  }

  public async prefetchRawAudio(): Promise<void> {
    await Promise.all(
      SOUND_FILES.map(async (name) => {
        if (this.rawDataCache.has(name)) return;
        const resp = await fetch(`/assets/audio/${name}.wav`);
        if (resp.ok) {
          this.rawDataCache.set(name, await resp.arrayBuffer());
        }
      })
    );
  }

  public async unlockAndInit(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambienceGain = this.ctx.createGain();
      this.indoorWetGain = this.ctx.createGain();
      this.outdoorWetGain = this.ctx.createGain();

      this.reverbConvolverIndoor = this.ctx.createConvolver();
      this.reverbConvolverIndoor.buffer = this.createImpulseResponse(0.55, 4.8);
      this.reverbConvolverOutdoor = this.ctx.createConvolver();
      this.reverbConvolverOutdoor.buffer = this.createImpulseResponse(1.15, 2.6);

      this.sfxGain.connect(this.masterGain);
      this.sfxGain.connect(this.reverbConvolverIndoor);
      this.sfxGain.connect(this.reverbConvolverOutdoor);
      this.reverbConvolverIndoor.connect(this.indoorWetGain);
      this.reverbConvolverOutdoor.connect(this.outdoorWetGain);
      this.indoorWetGain.connect(this.masterGain);
      this.outdoorWetGain.connect(this.masterGain);

      this.ambienceGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.indoorWetGain.gain.value = 0.05;
      this.outdoorWetGain.gain.value = 0.16;
      this.applySettings(this.settings);

      // Decode all prefetched WAV buffers
      for (const [name, raw] of this.rawDataCache.entries()) {
        if (!this.decodedBuffers.has(name)) {
          const copy = raw.slice(0);
          const buf = await this.ctx.decodeAudioData(copy);
          this.decodedBuffers.set(name, buf);
        }
      }

      this.startAmbienceLoop();
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  private createImpulseResponse(durationSec: number, decayRate: number): AudioBuffer {
    if (!this.ctx) throw new Error('AudioContext missing');
    const len = Math.floor(this.ctx.sampleRate * durationSec);
    const buf = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / this.ctx.sampleRate;
        data[i] = (Math.random() * 2 - 1) * Math.exp(-t * decayRate);
      }
    }
    return buf;
  }

  private startAmbienceLoop(): void {
    if (!this.ctx || !this.ambienceGain || this.ambienceSource) return;
    const buf = this.decodedBuffers.get('ambience_urban');
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.ambienceGain);
    src.start(0);
    this.ambienceSource = src;
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(settings.masterVolume, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(settings.sfxVolume, now, 0.02);
    this.ambienceGain.gain.setTargetAtTime(settings.ambienceVolume * 0.45, now, 0.05);
  }

  public updateListener(camera: THREE.Camera, isIndoors: boolean): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const pos = camera.position;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

    if ('positionX' in l) {
      l.positionX.value = pos.x;
      l.positionY.value = pos.y;
      l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x;
      l.forwardY.value = fwd.y;
      l.forwardZ.value = fwd.z;
      l.upX.value = up.x;
      l.upY.value = up.y;
      l.upZ.value = up.z;
    } else {
      (l as AudioListener).setPosition(pos.x, pos.y, pos.z);
      (l as AudioListener).setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }

    if (this.indoorWetGain && this.outdoorWetGain) {
      const now = this.ctx.currentTime;
      this.indoorWetGain.gain.setTargetAtTime(isIndoors ? 0.28 : 0.03, now, 0.12);
      this.outdoorWetGain.gain.setTargetAtTime(isIndoors ? 0.04 : 0.16, now, 0.12);
    }
  }

  public play2D(soundId: SoundId, volume = 1.0, pitchJitter = 0.03): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const buf = this.decodedBuffers.get(soundId);
    if (!buf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 1.0 + (Math.random() * 2 - 1) * pitchJitter;

    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.sfxGain);
    src.start(0);
  }

  public play3D(
    soundId: SoundId,
    worldPos: THREE.Vector3,
    volume = 1.0,
    refDist = 4.5,
    maxDist = 85.0,
    pitchJitter = 0.05
  ): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const buf = this.decodedBuffers.get(soundId);
    if (!buf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 1.0 + (Math.random() * 2 - 1) * pitchJitter;

    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 1.25;
    panner.positionX.value = worldPos.x;
    panner.positionY.value = worldPos.y;
    panner.positionZ.value = worldPos.z;

    const gain = this.ctx.createGain();
    gain.gain.value = volume;

    src.connect(gain);
    gain.connect(panner);
    panner.connect(this.sfxGain);
    src.start(0);
  }

  public playPlayerFootstep(surface: 'concrete' | 'metal' | 'dirt', sprinting: boolean): void {
    this.stepToggle = !this.stepToggle;
    let id: SoundId = this.stepToggle ? 'step_concrete_1' : 'step_concrete_2';
    if (surface === 'metal') id = 'step_metal_1';
    else if (surface === 'dirt') id = 'step_dirt_1';
    this.play2D(id, sprinting ? 0.52 : 0.34, 0.07);
  }

  public dispose(): void {
    this.ambienceSource?.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
