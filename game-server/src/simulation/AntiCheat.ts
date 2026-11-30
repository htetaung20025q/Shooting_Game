import type { Logger } from 'pino';

export type AntiCheatViolationType =
  | 'INPUT_RATE_LIMIT'
  | 'DUPLICATE_SHOT_ID'
  | 'STALE_OR_REPLAYED_SEQ'
  | 'INVALID_FIRE_STATE'
  | 'FIRE_RATE_EXCEEDED'
  | 'EMPTY_MAG_FIRE_ATTEMPT'
  | 'RELOAD_IN_PROGRESS_FIRE'
  | 'WEAPON_MISMATCH'
  | 'LAUNCHER_RESTRICTED_IN_DUEL'
  | 'SPEED_OR_TELEPORT_ANOMALY'
  | 'UNAUTHORIZED_MESSAGE_TYPE';

interface PlayerRateState {
  windowStartMs: number;
  inputCount: number;
  fireAttemptCount: number;
  seenShotIds: string[];
  seenShotSet: Set<string>;
  violationCount: number;
}

export class AntiCheatService {
  private readonly perPlayer = new Map<string, PlayerRateState>();

  public constructor(private readonly logger: Logger) {}

  private ensureState(playerId: string, nowMs: number): PlayerRateState {
    let st = this.perPlayer.get(playerId);
    if (!st) {
      st = {
        windowStartMs: nowMs,
        inputCount: 0,
        fireAttemptCount: 0,
        seenShotIds: [],
        seenShotSet: new Set<string>(),
        violationCount: 0,
      };
      this.perPlayer.set(playerId, st);
    }
    if (nowMs - st.windowStartMs >= 1000) {
      st.windowStartMs = nowMs;
      st.inputCount = 0;
      st.fireAttemptCount = 0;
    }
    return st;
  }

  public clearPlayer(playerId: string): void {
    this.perPlayer.delete(playerId);
  }

  public checkInputRateLimit(playerId: string, nowMs = Date.now(), maxPerSec = 90): boolean {
    const st = this.ensureState(playerId, nowMs);
    st.inputCount += 1;
    if (st.inputCount > maxPerSec) {
      if (st.inputCount === maxPerSec + 1) {
        this.recordViolation(playerId, 'INPUT_RATE_LIMIT', { count: st.inputCount });
      }
      return false;
    }
    return true;
  }

  public checkUniqueShotId(playerId: string, shotId: string): boolean {
    const st = this.ensureState(playerId, Date.now());
    if (st.seenShotSet.has(shotId)) {
      this.recordViolation(playerId, 'DUPLICATE_SHOT_ID', { shotId });
      return false;
    }
    st.seenShotSet.add(shotId);
    st.seenShotIds.push(shotId);
    if (st.seenShotIds.length > 256) {
      const oldest = st.seenShotIds.shift();
      if (oldest) st.seenShotSet.delete(oldest);
    }
    return true;
  }

  public validateMovementDelta(
    playerId: string,
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    dtSec: number,
    maxSpeedMps: number
  ): boolean {
    const dist = Math.hypot(nextX - prevX, nextZ - prevZ);
    const maxAllowed = maxSpeedMps * dtSec + 0.6;
    if (dist > maxAllowed) {
      this.recordViolation(playerId, 'SPEED_OR_TELEPORT_ANOMALY', {
        dist: Number(dist.toFixed(3)),
        maxAllowed: Number(maxAllowed.toFixed(3)),
      });
      return false;
    }
    return true;
  }

  public recordViolation(
    playerId: string,
    type: AntiCheatViolationType,
    details: Record<string, unknown> = {}
  ): number {
    const st = this.ensureState(playerId, Date.now());
    st.violationCount += 1;
    this.logger.warn({ event: 'ANTICHEAT_VIOLATION', playerId, type, violationCount: st.violationCount, details });
    return st.violationCount;
  }

  public getViolationCount(playerId: string): number {
    return this.perPlayer.get(playerId)?.violationCount ?? 0;
  }
}
