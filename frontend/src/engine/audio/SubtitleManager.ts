import type { FactionId } from '../../contracts/game.contracts';
import type { VoicePriority, VoiceSpeakerRole } from './FactionVoiceRegistry';

export interface ActiveSubtitleCue {
  readonly id: string;
  readonly faction: FactionId;
  readonly speakerRole: VoiceSpeakerRole;
  readonly speakerLabel: string;
  readonly speakerLabelEn: string;
  readonly speakerLabelMm: string;
  readonly textMyanmar: string;
  readonly textEnglish: string;
  readonly viaRadio: boolean;
  readonly radioFrequencyMhz: string;
  readonly priority: VoicePriority;
  readonly startedAtMs: number;
  readonly expiresAtMs: number;
}

/**
 * Event-driven Bilingual (English / မြန်မာ) Tactical Comms & Radio Subtitle Manager:
 * Publishes squad and VHF radio text captions decoupled from React rendering via external store.
 */
export class SubtitleManager {
  private enabled = true;
  private activeCue: ActiveSubtitleCue | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();
  private seq = 0;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.activeCue) {
      this.clear();
    } else {
      this.notify();
    }
  }

  public get isEnabled(): boolean {
    return this.enabled;
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): ActiveSubtitleCue | null => {
    if (!this.enabled) return null;
    return this.activeCue;
  };

  public showSubtitle(params: {
    readonly faction: FactionId;
    readonly speakerRole: VoiceSpeakerRole;
    readonly speakerLabel: string;
    readonly speakerLabelEn?: string;
    readonly speakerLabelMm?: string;
    readonly textMyanmar: string;
    readonly textEnglish?: string;
    readonly viaRadio: boolean;
    readonly priority: VoicePriority;
    readonly durationSec: number;
  }): void {
    if (!this.enabled) return;
    if (this.activeCue && params.priority < this.activeCue.priority) {
      const now = Date.now();
      if (now < this.activeCue.expiresAtMs) return;
    }

    if (this.expiryTimer !== null) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }

    const now = Date.now();
    const holdMs = Math.max(2200, Math.round((params.durationSec + 0.4) * 1000));
    const freq =
      params.faction === 'TATMADAW'
        ? params.speakerRole === 'COMMANDER'
          ? '148.50 MHz'
          : '142.25 MHz'
        : params.speakerRole === 'COMMANDER'
          ? '154.80 MHz'
          : '151.40 MHz';

    const cueId = `sub_${++this.seq}`;
    this.activeCue = {
      id: cueId,
      faction: params.faction,
      speakerRole: params.speakerRole,
      speakerLabel: params.speakerLabel,
      speakerLabelEn: params.speakerLabelEn ?? params.speakerLabel,
      speakerLabelMm: params.speakerLabelMm ?? params.speakerLabel,
      textMyanmar: params.textMyanmar,
      textEnglish: params.textEnglish ?? '',
      viaRadio: params.viaRadio,
      radioFrequencyMhz: freq,
      priority: params.priority,
      startedAtMs: now,
      expiresAtMs: now + holdMs,
    };
    this.notify();

    this.expiryTimer = setTimeout(() => {
      if (this.activeCue?.id === cueId) {
        this.activeCue = null;
        this.expiryTimer = null;
        this.notify();
      }
    }, holdMs);
  }

  public clear(): void {
    if (this.expiryTimer !== null) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
    if (this.activeCue !== null) {
      this.activeCue = null;
      this.notify();
    }
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn();
    }
  }
}

export const subtitleManagerSingleton = new SubtitleManager();
