import type { AudioAssetRegistry } from './AudioAssetRegistry';

export type MusicCategory =
  | 'MAIN_MENU'
  | 'MISSION_BRIEFING'
  | 'EXPLORATION'
  | 'COMBAT'
  | 'VICTORY'
  | 'DEFEAT'
  | 'RESCUE_SUCCESS'
  | 'CAMPAIGN_FINALE';

const MUSIC_TRACK_URLS: Record<MusicCategory, string> = {
  MAIN_MENU: '/assets/audio/music/main_menu.mp3',
  MISSION_BRIEFING: '/assets/audio/music/mission_briefing.mp3',
  EXPLORATION: '/assets/audio/music/exploration.mp3',
  COMBAT: '/assets/audio/music/combat.mp3',
  VICTORY: '/assets/audio/music/victory.mp3',
  DEFEAT: '/assets/audio/music/defeat.mp3',
  RESCUE_SUCCESS: '/assets/audio/music/rescue_success.mp3',
  CAMPAIGN_FINALE: '/assets/audio/music/campaign_finale.mp3',
};

const VICTORY_STINGER_URL = '/assets/audio/music/victory_stinger.mp3';

interface ActiveMusicDeck {
  readonly category: MusicCategory;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

/**
 * Dynamic Dual-Deck Soundtrack & Crossfade Manager:
 * - Supports all 8 soundtrack categories + Victory Transition Stinger.
 * - Guarantees zero duplicate or overlapping loops via monotonic transition tokens.
 * - Smoothly crossfades between Exploration, Combat, Briefing, Menu, and Finale themes.
 */
export class MusicManager {
  private desiredCategory: MusicCategory | null = null;
  private activeDeck: ActiveMusicDeck | null = null;
  private transitionToken = 0;

  public constructor(private readonly assets: AudioAssetRegistry) {}

  public get currentCategory(): MusicCategory | null {
    return this.desiredCategory;
  }

  public get isPlaying(): boolean {
    return this.activeDeck !== null;
  }

  public async transitionTo(
    category: MusicCategory,
    ctx: AudioContext | null,
    musicBus: GainNode | null,
    crossfadeSec = 1.1
  ): Promise<void> {
    // Prevent duplicate soundtrack playback when already playing/targeting the same category
    if (this.desiredCategory === category && (this.activeDeck !== null || !ctx || ctx.state !== 'running')) {
      return;
    }

    this.desiredCategory = category;
    const token = ++this.transitionToken;

    if (!ctx || !musicBus || ctx.state !== 'running') {
      return;
    }

    const url = MUSIC_TRACK_URLS[category];
    const buf = await this.assets.loadAndDecode(ctx, url);
    if (this.transitionToken !== token || !buf) return;

    this.fadeOutActiveDeck(ctx, crossfadeSec);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const deckGain = ctx.createGain();
    const now = ctx.currentTime;
    const targetLevel = category === 'COMBAT' ? 0.72 : category === 'EXPLORATION' ? 0.52 : 0.68;
    deckGain.gain.setValueAtTime(0.0001, now);
    deckGain.gain.linearRampToValueAtTime(targetLevel, now + Math.max(0.08, crossfadeSec));

    src.connect(deckGain);
    deckGain.connect(musicBus);
    src.start(now);

    this.activeDeck = { category, source: src, gain: deckGain };
  }

  public fadeOutCurrent(ctx: AudioContext | null, fadeSec = 0.6): void {
    this.desiredCategory = null;
    this.transitionToken += 1;
    if (ctx && ctx.state === 'running') {
      this.fadeOutActiveDeck(ctx, fadeSec);
    } else {
      this.stopImmediately();
    }
  }

  public async playVictoryStinger(
    ctx: AudioContext | null,
    musicBus: GainNode | null
  ): Promise<number> {
    if (!ctx || !musicBus || ctx.state !== 'running') {
      return 0.65;
    }
    const buf = await this.assets.loadAndDecode(ctx, VICTORY_STINGER_URL);
    if (!buf) return 0.5;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.88;
    src.connect(g);
    g.connect(musicBus);
    src.start(ctx.currentTime);
    return buf.duration;
  }

  /**
   * Resumes pending desired category immediately once the user unlocks browser AudioContext!
   */
  public syncAfterContextUnlock(ctx: AudioContext, musicBus: GainNode): void {
    if (this.desiredCategory && !this.activeDeck) {
      const cat = this.desiredCategory;
      this.desiredCategory = null;
      void this.transitionTo(cat, ctx, musicBus, 0.85);
    }
  }

  public stopImmediately(): void {
    if (this.activeDeck) {
      try {
        this.activeDeck.source.stop();
      } catch {
        // Ignore already stopped source
      }
      this.activeDeck = null;
    }
  }

  private fadeOutActiveDeck(ctx: AudioContext, fadeSec: number): void {
    if (!this.activeDeck) return;
    const outgoing = this.activeDeck;
    this.activeDeck = null;

    const now = ctx.currentTime;
    const dur = Math.max(0.05, fadeSec);
    try {
      outgoing.gain.gain.cancelScheduledValues(now);
      outgoing.gain.gain.setValueAtTime(Math.max(0.0001, outgoing.gain.gain.value), now);
      outgoing.gain.gain.linearRampToValueAtTime(0.0001, now + dur);
      outgoing.source.stop(now + dur + 0.05);
    } catch {
      // Ignore disposed AudioContext edge cases
    }
  }
}
