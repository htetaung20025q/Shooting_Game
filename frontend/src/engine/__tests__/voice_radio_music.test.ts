import { describe, expect, it } from 'vitest';
import { SettingsSchema, type GameSettings } from '../../contracts/game.contracts';
import { formatMissionTypeLabel, tText } from '../../i18n/localization';
import { AudioAssetRegistry } from '../audio/AudioAssetRegistry';
import { AudioManager, CORE_SOUND_IDS, soundUrlFor } from '../audio/AudioManager';
import { VehicleAudioSynth } from '../audio/VehicleAudioSynth';
import { FactionVoiceRegistry } from '../audio/FactionVoiceRegistry';
import { MissionAudioController } from '../audio/MissionAudioController';
import { MusicManager } from '../audio/MusicManager';
import { RadioCommunicationManager } from '../audio/RadioCommunicationManager';
import { SubtitleManager } from '../audio/SubtitleManager';
import { VoiceManager } from '../audio/VoiceManager';
import { CAMPAIGN_MISSIONS, getMissionDefinitionById } from '../mission/MissionDefinition';

interface NodeFsSubset {
  readonly existsSync: (filePath: string) => boolean;
  readonly statSync: (filePath: string) => { readonly size: number };
}

async function loadNodeFs(): Promise<NodeFsSubset> {
  const modName: string = 'node:fs';
  const mod = (await import(/* @vite-ignore */ modName)) as unknown as NodeFsSubset & {
    readonly default?: NodeFsSubset;
  };
  return mod.default ?? mod;
}

function resolveFrontendPublicFile(relPath: string): string {
  const proc = (globalThis as unknown as { process?: { cwd: () => string } }).process;
  const cwd = proc ? proc.cwd() : '/home/htetagg/Desktop/Test/frontend';
  const base = cwd.endsWith('frontend') ? `${cwd}/public` : `${cwd}/frontend/public`;
  return `${base}/${relPath.replace(/^\//, '')}`;
}

const DEFAULT_TEST_SETTINGS: GameSettings = SettingsSchema.parse({
  language: 'EN_MM',
  graphicsPreset: 'LOW',
  fov: 86,
  mouseSensitivity: 1.0,
  adsSensitivityMultiplier: 0.6,
  masterVolume: 0.85,
  musicVolume: 0.65,
  voiceVolume: 0,
  radioVolume: 0.88,
  weaponVolume: 0.88,
  environmentVolume: 0.6,
  subtitlesEnabled: true,
  sfxVolume: 0.88,
  ambienceVolume: 0.6,
  invertY: false,
  showFps: false,
});

describe('Bilingual (EN / မြန်မာ), နယ်မြေရှင်းလင်းရေး Missions, Silent Soldier Voice & Cinematic Music QA', () => {
  it('confirms soldier voice audio MP3s are removed while all 40 bilingual text cues and all 8 cinematic music tracks remain intact', async () => {
    const fs = await loadNodeFs();
    const registry = new FactionVoiceRegistry();
    const mmLib = registry.getLibrary('TATMADAW');
    const eaoLib = registry.getLibrary('EAO');

    expect(mmLib.length).toBeGreaterThanOrEqual(20);
    expect(eaoLib.length).toBeGreaterThanOrEqual(20);

    // Confirm soldier voice audio directory is removed from public/assets/audio/voices
    expect(fs.existsSync(resolveFrontendPublicFile('assets/audio/voices'))).toBe(false);

    // Both factions include all 5 speaker roles with both Myanmar script AND English text (zero audioUrl)
    const roles = ['SOLDIER', 'SQUAD_LEADER', 'RADIO_OPERATOR', 'COMMANDER', 'BRIEFING'] as const;
    for (const role of roles) {
      expect(registry.getLinesByRole('TATMADAW', role).length).toBeGreaterThan(0);
      expect(registry.getLinesByRole('EAO', role).length).toBeGreaterThan(0);
    }

    const myanmarScriptRegex = /[\u1000-\u109F]/;
    for (const line of [...mmLib, ...eaoLib]) {
      expect('audioUrl' in (line as unknown as Record<string, unknown>)).toBe(false);
      expect(myanmarScriptRegex.test(line.subtitleMyanmar)).toBe(true);
      expect(line.subtitleEnglish.length).toBeGreaterThan(5);
    }

    // Verify "နယ်မြေရှင်းလင်းရေး" Area Clearance mission & bilingual formatting
    const op03 = getMissionDefinitionById('op_03_valley_sweep');
    const op01 = getMissionDefinitionById('op_01_river_outpost');
    expect(op03.titleMm).toBe('နယ်မြေရှင်းလင်းရေး');
    expect(op01.titleMm.includes('နယ်မြေရှင်းလင်းရေး')).toBe(true);
    expect(formatMissionTypeLabel('AREA_SECURITY', 'EN_MM')).toBe(
      'နယ်မြေရှင်းလင်းရေး // AREA CLEARANCE'
    );
    expect(tText('VALLEY AREA CLEARANCE', 'နယ်မြေရှင်းလင်းရေး', 'MM')).toBe(
      'နယ်မြေရှင်းလင်းရေး'
    );
    expect(tText('VALLEY AREA CLEARANCE', 'နယ်မြေရှင်းလင်းရေး', 'EN')).toBe(
      'VALLEY AREA CLEARANCE'
    );
    for (const m of CAMPAIGN_MISSIONS) {
      expect(myanmarScriptRegex.test(m.titleMm)).toBe(true);
      expect(myanmarScriptRegex.test(m.descriptionMm)).toBe(true);
    }

    // Verify all 8 music categories + victory stinger + VHF PTT click assets exist on disk
    const requiredMusicAndRadio = [
      'assets/audio/music/main_menu.mp3',
      'assets/audio/music/mission_briefing.mp3',
      'assets/audio/music/exploration.mp3',
      'assets/audio/music/combat.mp3',
      'assets/audio/music/victory.mp3',
      'assets/audio/music/victory_stinger.mp3',
      'assets/audio/music/defeat.mp3',
      'assets/audio/music/rescue_success.mp3',
      'assets/audio/music/campaign_finale.mp3',
      'assets/audio/radio_ptt_start.mp3',
      'assets/audio/radio_ptt_end.mp3',
      'assets/audio/weapon_switch.mp3',
    ];
    for (const rel of requiredMusicAndRadio) {
      const full = resolveFrontendPublicFile(rel);
      expect(fs.existsSync(full)).toBe(true);
      const minBytes = rel.includes('/music/') ? 20000 : 1024;
      expect(fs.statSync(full).size).toBeGreaterThan(minBytes);
    }
  });

  it('prevents duplicate back-to-back variations, enforces cooldowns, plays zero soldier speech, and synchronizes bilingual EN/MM subtitles', async () => {
    const assets = new AudioAssetRegistry();
    const subtitles = new SubtitleManager();
    const radio = new RadioCommunicationManager(assets, subtitles);
    const voice = new VoiceManager(assets, radio, subtitles);

    let prevId = '';
    for (let i = 0; i < 12; i++) {
      const picked = voice.selectVariation('EAO', 'ENEMY_DETECTED')!;
      expect(picked.id).not.toBe(prevId);
      prevId = picked.id;
    }

    const first = await voice.triggerVoiceEvent({
      faction: 'TATMADAW',
      event: 'ENEMY_DETECTED',
      ctx: null,
      voiceBus: null,
      radioBus: null,
    });
    expect(first).not.toBeNull();
    expect(subtitles.getSnapshot()?.textMyanmar).toBe(first!.subtitleMyanmar);
    expect(subtitles.getSnapshot()?.textEnglish).toBe(first!.subtitleEnglish);
    expect(subtitles.getSnapshot()?.viaRadio).toBe(false);

    const blockedByCooldown = await voice.triggerVoiceEvent({
      faction: 'TATMADAW',
      event: 'ENEMY_DETECTED',
      ctx: null,
      voiceBus: null,
      radioBus: null,
    });
    expect(blockedByCooldown).toBeNull();

    voice.advanceClock(10.0);
    const afterCooldown = await voice.triggerVoiceEvent({
      faction: 'TATMADAW',
      event: 'ENEMY_DETECTED',
      ctx: null,
      voiceBus: null,
      radioBus: null,
    });
    expect(afterCooldown).not.toBeNull();

    const cmdLine = await voice.triggerVoiceEvent({
      faction: 'EAO',
      event: 'MISSION_COMPLETED',
      ctx: null,
      voiceBus: null,
      radioBus: null,
      forceBypassCooldown: true,
    });
    expect(cmdLine?.viaRadio).toBe(true);
    expect(radio.isTransmitting).toBe(true);
    expect(subtitles.getSnapshot()?.viaRadio).toBe(true);
    expect(subtitles.getSnapshot()?.textEnglish).toBe(cmdLine!.subtitleEnglish);

    subtitles.setEnabled(false);
    expect(subtitles.getSnapshot()).toBeNull();
    voice.stopAll();
  });

  it('executes dynamic Exploration <-> Combat music transitions, Cinematic Victory sequence, Defeat sequence, and AudioManager settings', async () => {
    const assets = new AudioAssetRegistry();
    const subtitles = new SubtitleManager();
    const radio = new RadioCommunicationManager(assets, subtitles);
    const voice = new VoiceManager(assets, radio, subtitles);
    const music = new MusicManager(assets);

    let duckedState = false;
    const ctrl = new MissionAudioController(music, voice, {
      getAudioContext: () => null,
      getMusicBus: () => null,
      getVoiceBus: () => null,
      getRadioBus: () => null,
      setCombatAudioDucked: (d) => {
        duckedState = d;
      },
    });

    ctrl.onMissionGameplayStart('EAO');
    expect(music.currentCategory).toBe('EXPLORATION');
    expect(duckedState).toBe(false);

    ctrl.stepGameplayCombatMusic(0.2, 'COMBAT');
    expect(music.currentCategory).toBe('COMBAT');
    ctrl.stepGameplayCombatMusic(1.0, 'SEARCHING');
    expect(music.currentCategory).toBe('COMBAT');
    ctrl.stepGameplayCombatMusic(4.0, 'NEUTRAL');
    expect(music.currentCategory).toBe('EXPLORATION');

    const trackSweep = ctrl.triggerMissionVictorySequence({
      missionId: 'op_03_valley_sweep',
      missionType: 'AREA_SECURITY',
      playerFaction: 'TATMADAW',
    });
    expect(duckedState).toBe(true);
    expect(trackSweep).toBe('VICTORY');
    expect(ctrl.isOutcomeSequenceActive).toBe(true);
    ctrl.clearPendingTimers();

    const trackRescue = ctrl.triggerMissionVictorySequence({
      missionId: 'op_04_village_rescue',
      missionType: 'RESCUE',
      playerFaction: 'EAO',
    });
    expect(trackRescue).toBe('RESCUE_SUCCESS');
    ctrl.clearPendingTimers();

    const trackFinale = ctrl.triggerMissionVictorySequence({
      missionId: 'op_06_ruins_survival',
      missionType: 'SURVIVAL',
      playerFaction: 'EAO',
    });
    expect(trackFinale).toBe('CAMPAIGN_FINALE');
    ctrl.clearPendingTimers();

    ctrl.triggerMissionDefeatSequence('TATMADAW');
    expect(ctrl.isOutcomeSequenceActive).toBe(true);
    ctrl.clearPendingTimers();

    const mgr = new AudioManager(DEFAULT_TEST_SETTINGS);
    expect(mgr.subtitles.isEnabled).toBe(true);
    mgr.applySettings({ ...DEFAULT_TEST_SETTINGS, subtitlesEnabled: false });
    expect(mgr.subtitles.isEnabled).toBe(false);
    mgr.voiceManager.stopAll();
  });

  it('registers and verifies all 8 real MP3 vehicle, weapon, reload, and explosion audio assets', async () => {
    const fs = await loadNodeFs();
    const mp3SoundExpectations = [
      { id: 'vehicle_tank_track' as const, file: 'assets/audio/vehicle_tank_track.mp3' },
      { id: 'vehicle_helicopter' as const, file: 'assets/audio/vehicle_helicopter.mp3' },
      { id: 'vehicle_truck' as const, file: 'assets/audio/vehicle_truck.mp3' },
      { id: 'heli_missile_fire' as const, file: 'assets/audio/heli_missile_fire.mp3' },
      { id: 'pistol_fire' as const, file: 'assets/audio/pistol_fire.mp3' },
      { id: 'glock_fire' as const, file: 'assets/audio/pistol_fire.mp3' },
      { id: 'explosion' as const, file: 'assets/audio/explosion.mp3' },
      { id: 'gun_reload' as const, file: 'assets/audio/gun_reload.mp3' },
      { id: 'rpg_launch' as const, file: 'assets/audio/rpg_launch.mp3' },
    ];

    for (const item of mp3SoundExpectations) {
      expect(CORE_SOUND_IDS).toContain(item.id);
      expect(soundUrlFor(item.id)).toBe(`/${item.file}`);
      const full = resolveFrontendPublicFile(item.file);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(10_000);
    }

    // Verify VehicleAudioSynth gracefully handles all vehicle types including sampled loops
    const mgr = new AudioManager(DEFAULT_TEST_SETTINGS);
    const synth = new VehicleAudioSynth(mgr);
    for (const vehicleType of ['tank', 'military_truck', 'helicopter', 'ford_raptor'] as const) {
      synth.update(1 / 60, {
        active: true,
        vehicleType,
        speedMps: 12,
        lateralSpeedMps: 0.4,
        throttle: 0.8,
        rpmNormalized: 0.6,
        rotorRpm: 0.9,
        gear: 'D',
        surface: 'ROAD',
        tireSkidIntensity: 0,
      });
    }
    synth.stop();
    synth.dispose();
  });
});
