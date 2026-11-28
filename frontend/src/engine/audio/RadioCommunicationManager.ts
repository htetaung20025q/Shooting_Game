import type { AudioAssetRegistry } from './AudioAssetRegistry';
import type { FactionVoiceLine, VoicePriority } from './FactionVoiceRegistry';
import type { SubtitleManager } from './SubtitleManager';

const PTT_START_URL = '/assets/audio/radio_ptt_start.mp3';

/**
 * Silent-Voice VHF Military Radio Text & Telemetry Manager:
 * - Zero spoken human/TTS voice audio playback (soldier voice removed per design).
 * - Emits a subtle 90ms walkie-talkie PTT squelch click on radioBus (if enabled)
 *   and publishes bilingual (English / မြန်မာ) radio text captions to SubtitleManager.
 * - Preserves priority-based preemption so critical HQ dispatches override routine chatter.
 */
export class RadioCommunicationManager {
  private activePriority: VoicePriority | 0 = 0;
  private activeDoneTimer: ReturnType<typeof setTimeout> | null = null;
  private transmissionCounter = 0;

  public constructor(
    private readonly registry: AudioAssetRegistry,
    private readonly subtitles: SubtitleManager
  ) {}

  public get isTransmitting(): boolean {
    return this.activePriority > 0;
  }

  public canAcceptPriority(priority: VoicePriority): boolean {
    return priority >= this.activePriority;
  }

  public interruptCurrent(): void {
    if (this.activeDoneTimer !== null) {
      clearTimeout(this.activeDoneTimer);
      this.activeDoneTimer = null;
    }
    this.activePriority = 0;
  }

  public async transmit(
    ctx: AudioContext | null,
    radioBus: GainNode | null,
    line: FactionVoiceLine
  ): Promise<boolean> {
    if (!this.canAcceptPriority(line.priority)) {
      return false;
    }

    if (this.isTransmitting) {
      this.interruptCurrent();
    }

    const token = ++this.transmissionCounter;
    this.activePriority = line.priority;
    const displayDurationSec = line.priority >= 4 ? 3.8 : 3.0;

    // Optional subtle 90ms VHF PTT squelch click only — ZERO spoken voice audio!
    if (ctx && radioBus && ctx.state === 'running') {
      const pttStartBuf = this.registry.getCachedBuffer(PTT_START_URL);
      if (pttStartBuf) {
        const startClick = ctx.createBufferSource();
        startClick.buffer = pttStartBuf;
        const clickGain = ctx.createGain();
        clickGain.gain.value = 0.35;
        startClick.connect(clickGain);
        clickGain.connect(radioBus);
        startClick.start(ctx.currentTime);
      }
    }

    this.subtitles.showSubtitle({
      faction: line.faction,
      speakerRole: line.speakerRole,
      speakerLabel: line.speakerLabel,
      speakerLabelEn: line.speakerLabelEn,
      speakerLabelMm: line.speakerLabelMm,
      textMyanmar: line.subtitleMyanmar,
      textEnglish: line.subtitleEnglish,
      viaRadio: true,
      priority: line.priority,
      durationSec: displayDurationSec,
    });

    this.activeDoneTimer = setTimeout(() => {
      if (this.transmissionCounter === token) {
        this.activeDoneTimer = null;
        this.activePriority = 0;
      }
    }, Math.round(displayDurationSec * 1000));

    return true;
  }
}
