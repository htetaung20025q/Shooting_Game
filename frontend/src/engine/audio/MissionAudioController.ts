import type {
  AIAlertState,
  FactionId,
  MissionId,
  MissionType,
} from '../../contracts/game.contracts';
import type { MusicCategory, MusicManager } from './MusicManager';
import type { VoiceManager } from './VoiceManager';

export interface MissionAudioHost {
  readonly getAudioContext: () => AudioContext | null;
  readonly getMusicBus: () => GainNode | null;
  readonly getVoiceBus: () => GainNode | null;
  readonly getRadioBus: () => GainNode | null;
  readonly setCombatAudioDucked: (ducked: boolean) => void;
}

/**
 * Cinematic Mission Audio Controller:
 * - Dynamically crossfades between EXPLORATION and COMBAT music based on live AI alert state.
 * - Executes the 8-Step Cinematic Mission Completion Sequence ONLY after actual mission victory:
 *     1. Detect verified mission completion
 *     2. Fade out combat/exploration music
 *     3. Duck environmental & weapon combat audio
 *     4. Play heroic victory stinger transition
 *     5. Start Victory / Rescue Success / Campaign Finale soundtrack
 *     6. Trigger Commander Myanmar-language victory voice-over + subtitle
 * - Executes the Mission Defeat audio sequence on mission failure.
 */
export class MissionAudioController {
  private combatHoldTimerSec = 0;
  private outcomeSequenceActive = false;
  private pendingTimers: Array<ReturnType<typeof setTimeout>> = [];

  public constructor(
    private readonly music: MusicManager,
    private readonly voice: VoiceManager,
    private readonly host: MissionAudioHost
  ) {}

  public get isOutcomeSequenceActive(): boolean {
    return this.outcomeSequenceActive;
  }

  public onEnterMainMenu(): void {
    this.clearPendingTimers();
    this.outcomeSequenceActive = false;
    this.host.setCombatAudioDucked(false);
    void this.music.transitionTo(
      'MAIN_MENU',
      this.host.getAudioContext(),
      this.host.getMusicBus(),
      1.0
    );
  }

  public onEnterMissionBriefing(): void {
    this.clearPendingTimers();
    this.outcomeSequenceActive = false;
    this.host.setCombatAudioDucked(false);
    void this.music.transitionTo(
      'MISSION_BRIEFING',
      this.host.getAudioContext(),
      this.host.getMusicBus(),
      0.9
    );
  }

  public onMissionGameplayStart(faction: FactionId): void {
    this.clearPendingTimers();
    this.outcomeSequenceActive = false;
    this.combatHoldTimerSec = 0;
    this.host.setCombatAudioDucked(false);
    void this.music.transitionTo(
      'EXPLORATION',
      this.host.getAudioContext(),
      this.host.getMusicBus(),
      1.1
    );
    void this.voice.triggerVoiceEvent({
      faction,
      event: 'MISSION_STARTED',
      ctx: this.host.getAudioContext(),
      voiceBus: this.host.getVoiceBus(),
      radioBus: this.host.getRadioBus(),
      forceBypassCooldown: true,
    });
  }

  /**
   * Steps natural Exploration <-> Combat soundtrack transitions with 4.5s anti-thrash hysteresis.
   */
  public stepGameplayCombatMusic(dt: number, alertState: AIAlertState): void {
    if (this.outcomeSequenceActive) return;

    if (alertState === 'COMBAT') {
      this.combatHoldTimerSec = 4.5;
      if (this.music.currentCategory !== 'COMBAT') {
        void this.music.transitionTo(
          'COMBAT',
          this.host.getAudioContext(),
          this.host.getMusicBus(),
          0.75
        );
      }
    } else {
      this.combatHoldTimerSec = Math.max(0, this.combatHoldTimerSec - dt);
      if (this.combatHoldTimerSec <= 0 && this.music.currentCategory !== 'EXPLORATION') {
        void this.music.transitionTo(
          'EXPLORATION',
          this.host.getAudioContext(),
          this.host.getMusicBus(),
          1.6
        );
      }
    }
  }

  /**
   * Triggers the Cinematic Mission Victory Sequence strictly upon verified mission completion.
   */
  public triggerMissionVictorySequence(params: {
    readonly missionId: MissionId;
    readonly missionType: MissionType;
    readonly playerFaction: FactionId;
  }): MusicCategory {
    this.clearPendingTimers();
    this.outcomeSequenceActive = true;

    const ctx = this.host.getAudioContext();
    const musicBus = this.host.getMusicBus();

    // Step 2 & 3: Fade out combat music & duck environmental combat audio
    this.music.fadeOutCurrent(ctx, 0.5);
    this.host.setCombatAudioDucked(true);

    // Resolve exact Victory Soundtrack Category
    const victoryTrack: MusicCategory =
      params.missionId === 'op_06_ruins_survival' || params.missionId === 'op_10_town_capture'
        ? 'CAMPAIGN_FINALE'
        : params.missionType === 'RESCUE' || params.missionType === 'ESCORT'
          ? 'RESCUE_SUCCESS'
          : 'VICTORY';

    // Step 4: Play short Victory Transition Stinger
    void this.music.playVictoryStinger(ctx, musicBus);

    // Step 5 & 6: Start Mission Completion Soundtrack & Commander Myanmar Voice-Over
    const tMusic = setTimeout(() => {
      if (!this.outcomeSequenceActive) return;
      void this.music.transitionTo(victoryTrack, this.host.getAudioContext(), this.host.getMusicBus(), 0.9);
    }, 520);

    const tVoice = setTimeout(() => {
      if (!this.outcomeSequenceActive) return;
      void this.voice.triggerVoiceEvent({
        faction: params.playerFaction,
        event: 'MISSION_COMPLETED',
        ctx: this.host.getAudioContext(),
        voiceBus: this.host.getVoiceBus(),
        radioBus: this.host.getRadioBus(),
        forceBypassCooldown: true,
      });
    }, 680);

    this.pendingTimers.push(tMusic, tVoice);
    return victoryTrack;
  }

  /**
   * Triggers the Somber Mission Defeat Sequence upon verified mission failure.
   */
  public triggerMissionDefeatSequence(playerFaction: FactionId): void {
    this.clearPendingTimers();
    this.outcomeSequenceActive = true;

    const ctx = this.host.getAudioContext();
    this.music.fadeOutCurrent(ctx, 0.55);
    this.host.setCombatAudioDucked(true);

    const tMusic = setTimeout(() => {
      if (!this.outcomeSequenceActive) return;
      void this.music.transitionTo(
        'DEFEAT',
        this.host.getAudioContext(),
        this.host.getMusicBus(),
        1.0
      );
    }, 350);

    const tVoice = setTimeout(() => {
      if (!this.outcomeSequenceActive) return;
      void this.voice.triggerVoiceEvent({
        faction: playerFaction,
        event: 'MISSION_FAILED',
        ctx: this.host.getAudioContext(),
        voiceBus: this.host.getVoiceBus(),
        radioBus: this.host.getRadioBus(),
        forceBypassCooldown: true,
      });
    }, 550);

    this.pendingTimers.push(tMusic, tVoice);
  }

  public clearPendingTimers(): void {
    for (const t of this.pendingTimers) clearTimeout(t);
    this.pendingTimers.length = 0;
  }
}
