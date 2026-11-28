import * as THREE from 'three';
import type { FactionId } from '../../contracts/game.contracts';
import type { AudioAssetRegistry } from './AudioAssetRegistry';
import {
  FactionVoiceRegistry,
  type FactionVoiceLine,
  type VoiceEventKey,
  type VoicePriority,
} from './FactionVoiceRegistry';
import type { RadioCommunicationManager } from './RadioCommunicationManager';
import type { SubtitleManager } from './SubtitleManager';

/**
 * Silent-Voice Tactical Comms & Subtitle Coordinator:
 * - Soldier spoken voice audio is completely removed (zero voice BufferSource playback).
 * - Preserves 100% of event-driven tactical dialogue text cues (English / မြန်မာ),
 *   cooldown management, priority preemption, and anti-duplicate variation selection.
 */
export class VoiceManager {
  public readonly factionRegistry = new FactionVoiceRegistry();

  private readonly lastTriggerSec = new Map<string, number>();
  private readonly lastPlayedLineByGroup = new Map<string, string>();
  private activeNearbyPriority: VoicePriority | 0 = 0;
  private activeNearbyTimer: ReturnType<typeof setTimeout> | null = null;
  private clockSec = 0;

  public constructor(
    _assets: AudioAssetRegistry,
    private readonly radio: RadioCommunicationManager,
    private readonly subtitles: SubtitleManager
  ) {}

  public advanceClock(dt: number): void {
    this.clockSec += dt;
  }

  public resetCooldowns(): void {
    this.lastTriggerSec.clear();
  }

  public selectVariation(faction: FactionId, event: VoiceEventKey): FactionVoiceLine | null {
    const candidates = this.factionRegistry.getLinesForEvent(faction, event);
    if (candidates.length === 0) return null;

    const groupKey = `${faction}:${event}`;
    const prevId = this.lastPlayedLineByGroup.get(groupKey);
    const pool =
      candidates.length > 1 ? candidates.filter((c) => c.id !== prevId) : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.lastPlayedLineByGroup.set(groupKey, chosen.id);
    return chosen;
  }

  public async triggerVoiceEvent(params: {
    readonly faction: FactionId;
    readonly event: VoiceEventKey;
    readonly ctx: AudioContext | null;
    readonly voiceBus: GainNode | null;
    readonly radioBus: GainNode | null;
    readonly worldPos?: THREE.Vector3;
    readonly forceBypassCooldown?: boolean;
  }): Promise<FactionVoiceLine | null> {
    const candidates = this.factionRegistry.getLinesForEvent(params.faction, params.event);
    if (candidates.length === 0) return null;

    const sample = candidates[0];
    const cdKey = `${params.faction}:${params.event}`;
    const lastAt = this.lastTriggerSec.get(cdKey);
    if (
      !params.forceBypassCooldown &&
      lastAt !== undefined &&
      this.clockSec - lastAt < sample.cooldownSec
    ) {
      return null;
    }

    const line = this.selectVariation(params.faction, params.event);
    if (!line) return null;

    if (line.viaRadio) {
      if (!this.radio.canAcceptPriority(line.priority)) return null;
      this.lastTriggerSec.set(cdKey, this.clockSec);
      const ok = await this.radio.transmit(params.ctx, params.radioBus, line);
      return ok ? line : null;
    }

    if (line.priority < this.activeNearbyPriority) {
      return null;
    }

    this.lastTriggerSec.set(cdKey, this.clockSec);
    this.interruptNearbyVoice();
    this.activeNearbyPriority = line.priority;

    // Zero soldier voice audio — publish bilingual tactical squad text caption directly!
    const holdSec = 2.6;
    this.subtitles.showSubtitle({
      faction: line.faction,
      speakerRole: line.speakerRole,
      speakerLabel: line.speakerLabel,
      speakerLabelEn: line.speakerLabelEn,
      speakerLabelMm: line.speakerLabelMm,
      textMyanmar: line.subtitleMyanmar,
      textEnglish: line.subtitleEnglish,
      viaRadio: false,
      priority: line.priority,
      durationSec: holdSec,
    });

    this.activeNearbyTimer = setTimeout(() => {
      this.activeNearbyTimer = null;
      this.activeNearbyPriority = 0;
    }, Math.round(holdSec * 1000));

    return line;
  }

  public stopAll(): void {
    this.interruptNearbyVoice();
    this.radio.interruptCurrent();
  }

  private interruptNearbyVoice(): void {
    if (this.activeNearbyTimer !== null) {
      clearTimeout(this.activeNearbyTimer);
      this.activeNearbyTimer = null;
    }
    this.activeNearbyPriority = 0;
  }
}
