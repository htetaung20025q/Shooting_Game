import { SIMULATION_CONSTANTS, type PlayerStance } from '../../../shared/multiplayerTypes.js';

export interface SpatialHistorySample {
  readonly timestampMs: number;
  readonly serverTick: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly stance: PlayerStance;
  readonly alive: boolean;
}

export class SnapshotManager {
  private readonly historyByPlayer = new Map<string, SpatialHistorySample[]>();

  public recordPlayerSample(playerId: string, sample: SpatialHistorySample): void {
    let list = this.historyByPlayer.get(playerId);
    if (!list) {
      list = [];
      this.historyByPlayer.set(playerId, list);
    }
    list.push(sample);
    if (list.length > SIMULATION_CONSTANTS.MAX_HISTORY_FRAMES) {
      list.shift();
    }
  }

  public clearPlayer(playerId: string): void {
    this.historyByPlayer.delete(playerId);
  }

  public clearAll(): void {
    this.historyByPlayer.clear();
  }

  /**
   * Lag-compensation lookup interpolating player position/stance at `targetTsMs`
   * (clamped to a maximum 250ms rewind window to prevent abuse).
   */
  public sampleAtTime(
    playerId: string,
    nowMs: number,
    rewindMs: number
  ): SpatialHistorySample | null {
    const list = this.historyByPlayer.get(playerId);
    if (!list || list.length === 0) return null;

    const clampedRewind = Math.max(0, Math.min(250, rewindMs));
    const targetTs = nowMs - clampedRewind;

    if (targetTs <= list[0].timestampMs) return list[0];
    const last = list[list.length - 1];
    if (targetTs >= last.timestampMs) return last;

    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      if (targetTs >= a.timestampMs && targetTs <= b.timestampMs) {
        const span = Math.max(1, b.timestampMs - a.timestampMs);
        const alpha = (targetTs - a.timestampMs) / span;
        return {
          timestampMs: targetTs,
          serverTick: alpha < 0.5 ? a.serverTick : b.serverTick,
          x: a.x + (b.x - a.x) * alpha,
          y: a.y + (b.y - a.y) * alpha,
          z: a.z + (b.z - a.z) * alpha,
          stance: alpha < 0.5 ? a.stance : b.stance,
          alive: a.alive && b.alive,
        };
      }
    }
    return last;
  }
}
