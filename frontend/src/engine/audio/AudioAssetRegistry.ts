/**
 * Centralized Audio Asset Registry:
 * - Preloads essential combat SFX & VHF radio squelch clicks.
 * - Lazy-loads non-essential voice acting variations & soundtrack MP3s on demand.
 * - Deduplicates concurrent network/disk reads, caches decoded AudioBuffers with LRU eviction,
 *   and degrades gracefully if any optional asset is missing without blocking gameplay.
 */
export class AudioAssetRegistry {
  private readonly rawCache = new Map<string, ArrayBuffer>();
  private readonly decodedCache = new Map<string, AudioBuffer>();
  private readonly voiceLruOrder: string[] = [];
  private readonly inFlightFetches = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly maxCachedVoiceBuffers: number;

  public constructor(maxCachedVoiceBuffers = 64) {
    this.maxCachedVoiceBuffers = maxCachedVoiceBuffers;
  }

  public hasDecoded(url: string): boolean {
    return this.decodedCache.has(url);
  }

  public getCachedBuffer(url: string): AudioBuffer | null {
    const buf = this.decodedCache.get(url) ?? null;
    if (buf && url.includes('/voices/')) {
      this.touchVoiceLru(url);
    }
    return buf;
  }

  public get cachedVoiceCount(): number {
    return this.voiceLruOrder.length;
  }

  public async prefetchEssentialUrls(urls: readonly string[]): Promise<void> {
    await Promise.all(urls.map((u) => this.fetchRawBytes(u)));
  }

  public async decodePrefetchedEssentials(ctx: AudioContext): Promise<void> {
    const entries = Array.from(this.rawCache.entries());
    await Promise.all(
      entries.map(async ([url, raw]) => {
        if (this.decodedCache.has(url)) return;
        try {
          const decoded = await ctx.decodeAudioData(raw.slice(0));
          this.decodedCache.set(url, decoded);
        } catch {
          // Gracefully ignore malformed/unsupported audio in headless test mocks
        }
      })
    );
  }

  /**
   * Lazy-loads & decodes an audio asset on demand, caching the resulting AudioBuffer.
   */
  public async loadAndDecode(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    const existing = this.getCachedBuffer(url);
    if (existing) return existing;

    const raw = await this.fetchRawBytes(url);
    if (!raw) return null;

    try {
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      this.storeDecodedBuffer(url, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  public registerDecodedBufferForTesting(url: string, buffer: AudioBuffer): void {
    this.storeDecodedBuffer(url, buffer);
  }

  private storeDecodedBuffer(url: string, buffer: AudioBuffer): void {
    this.decodedCache.set(url, buffer);
    if (url.includes('/voices/')) {
      this.touchVoiceLru(url);
      while (this.voiceLruOrder.length > this.maxCachedVoiceBuffers) {
        const oldest = this.voiceLruOrder.shift();
        if (oldest) {
          this.decodedCache.delete(oldest);
          this.rawCache.delete(oldest);
        }
      }
    }
  }

  private touchVoiceLru(url: string): void {
    const idx = this.voiceLruOrder.indexOf(url);
    if (idx !== -1) {
      this.voiceLruOrder.splice(idx, 1);
    }
    this.voiceLruOrder.push(url);
  }

  private async fetchRawBytes(url: string): Promise<ArrayBuffer | null> {
    const cached = this.rawCache.get(url);
    if (cached) return cached;

    const pending = this.inFlightFetches.get(url);
    if (pending) return pending;

    const promise = (async (): Promise<ArrayBuffer | null> => {
      try {
        if (typeof globalThis.fetch !== 'function') return null;
        const resp = await globalThis.fetch(url);
        if (!resp.ok) return null;
        const buf = await resp.arrayBuffer();
        if (buf.byteLength === 0) return null;
        this.rawCache.set(url, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.inFlightFetches.delete(url);
      }
    })();

    this.inFlightFetches.set(url, promise);
    return promise;
  }
}
