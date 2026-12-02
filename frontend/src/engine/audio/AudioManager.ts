import * as THREE from 'three';
import type { FactionId, GameSettings } from '../../contracts/game.contracts';
import { AudioAssetRegistry } from './AudioAssetRegistry';
import { MissionAudioController } from './MissionAudioController';
import { MusicManager } from './MusicManager';
import { RadioCommunicationManager } from './RadioCommunicationManager';
import { subtitleManagerSingleton, type SubtitleManager } from './SubtitleManager';
import { VoiceEventController } from './VoiceEventController';
import { VoiceManager } from './VoiceManager';

export const CORE_SOUND_IDS = [
  'ar_fire',
  'ma1_fire',
  'ak_fire',
  'lmg_fire',
  'pkm_fire',
  'rpg_launch',
  'heli_missile_fire',
  'm79_thump',
  'smg_fire',
  'sniper_fire',
  'svd_fire',
  'shotgun_fire',
  'pistol_fire',
  'glock_fire',
  'gun_reload',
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
  'weapon_switch',
  'vehicle_tank_track',
  'vehicle_helicopter',
  'vehicle_truck',
] as const;

export type SoundId = (typeof CORE_SOUND_IDS)[number];

const MAX_SIMULTANEOUS_SOURCES = 24;

const MP3_SOUND_URLS: Readonly<Partial<Record<SoundId, string>>> = {
  weapon_switch: '/assets/audio/weapon_switch.mp3',
  pistol_fire: '/assets/audio/pistol_fire.mp3',
  glock_fire: '/assets/audio/pistol_fire.mp3',
  rpg_launch: '/assets/audio/rpg_launch.mp3',
  heli_missile_fire: '/assets/audio/heli_missile_fire.mp3',
  explosion: '/assets/audio/explosion.mp3',
  gun_reload: '/assets/audio/gun_reload.mp3',
  vehicle_tank_track: '/assets/audio/vehicle_tank_track.mp3',
  vehicle_helicopter: '/assets/audio/vehicle_helicopter.mp3',
  vehicle_truck: '/assets/audio/vehicle_truck.mp3',
};

export function soundUrlFor(id: SoundId): string {
  return MP3_SOUND_URLS[id] ?? `/assets/audio/${id}.wav`;
}

/**
 * Unified 6-Bus WebAudio Architecture (AudioManager):
 * - Separates Master, Music, Voice, Radio, Weapon SFX, and Environment buses.
 * - Enforces MAX_SIMULTANEOUS_SOURCES voice-stealing limiter for stable 60 FPS performance.
 * - Coordinates AudioAssetRegistry, MusicManager, VoiceManager, RadioCommunicationManager,
 *   VoiceEventController, MissionAudioController, and SubtitleManager cleanly.
 */
export class AudioManager {
  public readonly assetRegistry = new AudioAssetRegistry(64);
  public readonly subtitles: SubtitleManager = subtitleManagerSingleton;
  public readonly radioManager: RadioCommunicationManager;
  public readonly voiceManager: VoiceManager;
  public readonly musicManager: MusicManager;
  public readonly voiceEvents: VoiceEventController;
  public readonly missionAudio: MissionAudioController;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private weaponGain: GainNode | null = null;
  private environmentGain: GainNode | null = null;

  private reverbConvolverIndoor: ConvolverNode | null = null;
  private reverbConvolverOutdoor: ConvolverNode | null = null;
  private indoorWetGain: GainNode | null = null;
  private outdoorWetGain: GainNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;

  private readonly activeOneShots = new Set<AudioBufferSourceNode>();
  private readonly listenerFwd = new THREE.Vector3();
  private readonly listenerUp = new THREE.Vector3();
  private stepToggle = false;
  private combatDucked = false;
  private settings: GameSettings;
  private activeFactionProvider: () => FactionId = () => 'TATMADAW';
  private combatContextProvider: () => boolean = () => false;
  private unlockPromise: Promise<void> | null = null;

  public constructor(initialSettings: GameSettings) {
    this.settings = initialSettings;
    this.subtitles.setEnabled(initialSettings.subtitlesEnabled ?? true);

    this.radioManager = new RadioCommunicationManager(this.assetRegistry, this.subtitles);
    this.voiceManager = new VoiceManager(this.assetRegistry, this.radioManager, this.subtitles);
    this.musicManager = new MusicManager(this.assetRegistry);

    this.voiceEvents = new VoiceEventController(this.voiceManager, {
      getAudioContext: () => this.ctx,
      getVoiceBus: () => this.voiceGain,
      getRadioBus: () => this.radioGain,
      getPlayerFaction: () => this.activeFactionProvider(),
      isInCombatContext: () => this.combatContextProvider(),
    });

    this.missionAudio = new MissionAudioController(this.musicManager, this.voiceManager, {
      getAudioContext: () => this.ctx,
      getMusicBus: () => this.musicGain,
      getVoiceBus: () => this.voiceGain,
      getRadioBus: () => this.radioGain,
      setCombatAudioDucked: (ducked) => {
        this.combatDucked = ducked;
        this.applySettings(this.settings);
      },
    });
  }

  public bindContextProviders(
    getFaction: () => FactionId,
    isInCombat: () => boolean
  ): void {
    this.activeFactionProvider = getFaction;
    this.combatContextProvider = isInCombat;
  }

  public getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  public getEnvironmentBus(): GainNode | null {
    return this.environmentGain;
  }

  public getDecodedSoundBuffer(id: SoundId): AudioBuffer | null {
    return this.assetRegistry.getCachedBuffer(soundUrlFor(id));
  }

  public async prefetchRawAudio(): Promise<void> {
    const essentialUrls: string[] = [
      ...CORE_SOUND_IDS.map((id) => soundUrlFor(id)),
      '/assets/audio/radio_ptt_start.mp3',
      '/assets/audio/radio_ptt_end.mp3',
      '/assets/audio/radio_static_loop.mp3',
      '/assets/audio/music/main_menu.mp3',
      '/assets/audio/music/victory_stinger.mp3',
    ];
    await this.assetRegistry.prefetchEssentialUrls(essentialUrls);
  }

  public async unlockAndInit(): Promise<void> {
    if (this.unlockPromise) {
      await this.unlockPromise;
      return;
    }
    const run = async (): Promise<void> => {
      if (!this.ctx) {
        if (typeof window === 'undefined' || !window.AudioContext) return;
        this.ctx = new window.AudioContext();

        this.masterGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();
        this.voiceGain = this.ctx.createGain();
        this.radioGain = this.ctx.createGain();
        this.weaponGain = this.ctx.createGain();
        this.environmentGain = this.ctx.createGain();
        this.indoorWetGain = this.ctx.createGain();
        this.outdoorWetGain = this.ctx.createGain();

        this.reverbConvolverIndoor = this.ctx.createConvolver();
        this.reverbConvolverIndoor.buffer = this.createImpulseResponse(0.55, 4.8);
        this.reverbConvolverOutdoor = this.ctx.createConvolver();
        this.reverbConvolverOutdoor.buffer = this.createImpulseResponse(1.15, 2.6);

        // Route Weapon SFX through dry + indoor/outdoor convolution reverb
        this.weaponGain.connect(this.masterGain);
        this.weaponGain.connect(this.reverbConvolverIndoor);
        this.weaponGain.connect(this.reverbConvolverOutdoor);
        this.reverbConvolverIndoor.connect(this.indoorWetGain);
        this.reverbConvolverOutdoor.connect(this.outdoorWetGain);
        this.indoorWetGain.connect(this.masterGain);
        this.outdoorWetGain.connect(this.masterGain);

        // Route dedicated Music, 3D Voice, VHF Radio, and Environment buses to Master
        this.musicGain.connect(this.masterGain);
        this.voiceGain.connect(this.masterGain);
        this.radioGain.connect(this.masterGain);
        this.environmentGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.indoorWetGain.gain.value = 0.05;
        this.outdoorWetGain.gain.value = 0.16;

        this.applySettings(this.settings);
        await this.assetRegistry.decodePrefetchedEssentials(this.ctx);
        this.startAmbienceLoop();
      }

      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      if (this.ctx && this.musicGain && this.ctx.state === 'running') {
        this.musicManager.syncAfterContextUnlock(this.ctx, this.musicGain);
      }
    };

    this.unlockPromise = run();
    try {
      await this.unlockPromise;
    } finally {
      this.unlockPromise = null;
    }
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    this.subtitles.setEnabled(settings.subtitlesEnabled ?? true);

    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const duckMult = this.combatDucked ? 0.28 : 1.0;

    const weaponVol = (settings.weaponVolume ?? settings.sfxVolume ?? 0.88) * duckMult;
    const envVol = (settings.environmentVolume ?? settings.ambienceVolume ?? 0.6) * 0.45 * duckMult;
    const musicVol = settings.musicVolume ?? 0.65;
    const voiceVol = 0; // Spoken soldier voice audio disabled — text captions only
    const radioVol = settings.radioVolume ?? 0.88;

    this.masterGain.gain.setTargetAtTime(settings.masterVolume, now, 0.02);
    this.musicGain?.gain.setTargetAtTime(musicVol, now, 0.04);
    this.voiceGain?.gain.setTargetAtTime(voiceVol, now, 0.03);
    this.radioGain?.gain.setTargetAtTime(radioVol, now, 0.03);
    this.weaponGain?.gain.setTargetAtTime(weaponVol, now, 0.03);
    this.environmentGain?.gain.setTargetAtTime(envVol, now, 0.05);
  }

  public step(dt: number): void {
    this.voiceManager.advanceClock(dt);
  }

  public updateListener(camera: THREE.Camera, isIndoors: boolean): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const pos = camera.position;
    this.listenerFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const fwd = this.listenerFwd;
    const up = this.listenerUp;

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

  public play2D(
    soundId: SoundId,
    volume = 1.0,
    pitchJitter = 0.03,
    pitchBase = 1.0
  ): void {
    const bus = this.isEnvironmentSound(soundId) ? this.environmentGain : this.weaponGain;
    if (!this.ctx || !bus || this.ctx.state !== 'running') return;
    const buf = this.assetRegistry.getCachedBuffer(soundUrlFor(soundId));
    if (!buf) return;

    this.enforceSimultaneousSourceCap();
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.max(
      0.45,
      pitchBase + (Math.random() * 2 - 1) * pitchJitter
    );

    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(bus);
    this.trackOneShot(src);
    src.start(0);
  }

  /**
   * Synthesizes authentic FIM-92 Stinger IR/UV Seeker audio cue:
   * - Acquiring: low-mid pulsed seeker growl (~740 Hz)
   * - Locked: crisp high-pitch continuous lock chime (~1480 Hz)
   */
  public playSeekerBeep(locked: boolean): void {
    if (!this.ctx || !this.weaponGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = locked ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(locked ? 1480 : 720, now);
    if (!locked) {
      osc.frequency.exponentialRampToValueAtTime(840, now + 0.06);
    }

    const dur = locked ? 0.095 : 0.075;
    const peak = locked ? 0.16 : 0.09;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(this.weaponGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  public play3D(
    soundId: SoundId,
    worldPos: THREE.Vector3,
    volume = 1.0,
    refDist = 4.5,
    maxDist = 85.0,
    pitchJitter = 0.05,
    pitchBase = 1.0
  ): void {
    const bus = this.isEnvironmentSound(soundId) ? this.environmentGain : this.weaponGain;
    if (!this.ctx || !bus || this.ctx.state !== 'running') return;
    const buf = this.assetRegistry.getCachedBuffer(soundUrlFor(soundId));
    if (!buf) return;

    this.enforceSimultaneousSourceCap();
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.max(
      0.45,
      pitchBase + (Math.random() * 2 - 1) * pitchJitter
    );

    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 1.15;
    panner.positionX.value = worldPos.x;
    panner.positionY.value = worldPos.y;
    panner.positionZ.value = worldPos.z;

    const gain = this.ctx.createGain();
    gain.gain.value = volume;

    src.connect(gain);
    gain.connect(panner);
    panner.connect(bus);
    this.trackOneShot(src);
    src.start(0);
  }

  public playSurfaceImpact(
    surface: 'concrete' | 'metal' | 'dirt' | 'wood',
    worldPos: THREE.Vector3,
    volume = 0.56
  ): void {
    if (surface === 'metal') {
      this.play3D('impact_metal', worldPos, volume, 3.5, 65, 0.08, 1.04);
    } else if (surface === 'wood') {
      // Resonant low timber splinter impact on trench duckboards & wooden revetments
      this.play3D('impact_concrete', worldPos, volume * 0.78, 3.0, 58, 0.09, 0.62);
    } else if (surface === 'dirt') {
      this.play3D('step_dirt_1', worldPos, volume * 0.9, 3.0, 52, 0.1, 0.78);
    } else {
      this.play3D('impact_concrete', worldPos, volume, 3.5, 65, 0.08, 1.0);
    }
  }

  public playPlayerFootstep(
    surface: 'concrete' | 'metal' | 'dirt' | 'wood',
    sprinting: boolean
  ): void {
    this.stepToggle = !this.stepToggle;
    let id: SoundId = this.stepToggle ? 'step_concrete_1' : 'step_concrete_2';
    let volMult = sprinting ? 0.54 : 0.34;
    let pitchBase = 1.0;
    if (surface === 'metal') {
      id = 'step_metal_1';
      pitchBase = 1.02;
    } else if (surface === 'dirt') {
      id = 'step_dirt_1';
      pitchBase = 0.95;
    } else if (surface === 'wood') {
      // Hollow timber duckboard knock inside excavated trenches
      id = this.stepToggle ? 'step_dirt_1' : 'step_concrete_2';
      volMult = sprinting ? 0.58 : 0.4;
      pitchBase = 0.72;
    }
    this.play2D(id, volMult, 0.08, pitchBase);
  }

  public playRemoteFootstep(
    worldPos: THREE.Vector3,
    sprinting: boolean,
    crouched: boolean
  ): void {
    // Tactical range cap: sprinting steps travel farther than crouched sneaking; prone is silent
    this.stepToggle = !this.stepToggle;
    const id: SoundId = this.stepToggle ? 'step_concrete_1' : 'step_dirt_1';
    const volume = sprinting ? 0.46 : crouched ? 0.16 : 0.3;
    const maxDist = sprinting ? 34 : crouched ? 12 : 24;
    this.play3D(id, worldPos, volume, 2.5, maxDist, 0.09, 0.94);
  }

  public dispose(): void {
    this.voiceEvents.dispose();
    this.missionAudio.clearPendingTimers();
    this.voiceManager.stopAll();
    this.musicManager.stopImmediately();
    try {
      this.ambienceSource?.stop();
    } catch {
      // Ignore stopped source
    }
    void this.ctx?.close();
    this.ctx = null;
  }

  private isEnvironmentSound(id: SoundId): boolean {
    return (
      id === 'ambience_urban' ||
      id === 'drone_buzz' ||
      id === 'vehicle_tank_track' ||
      id === 'vehicle_helicopter' ||
      id === 'vehicle_truck' ||
      id === 'step_concrete_1' ||
      id === 'step_concrete_2' ||
      id === 'step_metal_1' ||
      id === 'step_dirt_1'
    );
  }

  private enforceSimultaneousSourceCap(): void {
    while (this.activeOneShots.size >= MAX_SIMULTANEOUS_SOURCES) {
      const oldest = this.activeOneShots.values().next().value;
      if (!oldest) break;
      this.activeOneShots.delete(oldest);
      try {
        oldest.stop();
      } catch {
        // Ignore stopped node
      }
    }
  }

  private trackOneShot(src: AudioBufferSourceNode): void {
    this.activeOneShots.add(src);
    src.onended = () => {
      this.activeOneShots.delete(src);
    };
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
    if (!this.ctx || !this.environmentGain || this.ambienceSource) return;
    const buf = this.assetRegistry.getCachedBuffer(soundUrlFor('ambience_urban'));
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.environmentGain);
    src.start(0);
    this.ambienceSource = src;
  }
}
