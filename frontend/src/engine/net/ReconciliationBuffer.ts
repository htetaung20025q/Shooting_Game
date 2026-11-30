import type { ClientInputCommand } from '../../../../shared/multiplayerTypes';

export interface PredictedFrameRecord {
  readonly seq: number;
  readonly dt: number;
  readonly cmd: ClientInputCommand;
  readonly predictedX: number;
  readonly predictedY: number;
  readonly predictedZ: number;
}

export interface ReconcileAdjustment {
  readonly shouldCorrect: boolean;
  readonly hardSnap: boolean;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly errorMeters: number;
  readonly replayedCount: number;
}

export type KinematicReplayStep = (
  x: number,
  y: number,
  z: number,
  cmd: ClientInputCommand
) => { readonly x: number; readonly y: number; readonly z: number };

/**
 * Bounded Client-Side Prediction & Server Reconciliation Buffer:
 * - Stores local input commands + predicted positions indexed by monotonic `seq`.
 * - Prunes inputs acknowledged by the authoritative Colyseus server (`<= ackSeq`).
 * - Replays unacknowledged inputs when correction exceeds threshold, smoothing small drift
 *   and snapping only on large desyncs (> 1.5m).
 */
export class ReconciliationBuffer {
  private readonly frames: PredictedFrameRecord[] = [];

  public constructor(private readonly maxFrames = 128) {}

  public pushFrame(frame: PredictedFrameRecord): void {
    this.frames.push(frame);
    if (this.frames.length > this.maxFrames) {
      this.frames.shift();
    }
  }

  public get pendingCount(): number {
    return this.frames.length;
  }

  public clear(): void {
    this.frames.length = 0;
  }

  public reconcile(
    ackSeq: number,
    authX: number,
    authY: number,
    authZ: number,
    currentX: number,
    currentY: number,
    currentZ: number,
    replayStep?: KinematicReplayStep
  ): ReconcileAdjustment {
    if (ackSeq <= 0 || this.frames.length === 0) {
      return {
        shouldCorrect: false,
        hardSnap: false,
        targetX: currentX,
        targetY: currentY,
        targetZ: currentZ,
        errorMeters: 0,
        replayedCount: 0,
      };
    }

    const ackIdx = this.frames.findIndex((f) => f.seq === ackSeq);
    if (ackIdx < 0) {
      // Discard any stale older frames strictly below ackSeq
      while (this.frames.length > 0 && this.frames[0].seq <= ackSeq) {
        this.frames.shift();
      }
      return {
        shouldCorrect: false,
        hardSnap: false,
        targetX: currentX,
        targetY: currentY,
        targetZ: currentZ,
        errorMeters: 0,
        replayedCount: 0,
      };
    }

    const ackedFrame = this.frames[ackIdx];
    const errorMeters = Math.hypot(
      ackedFrame.predictedX - authX,
      ackedFrame.predictedY - authY,
      ackedFrame.predictedZ - authZ
    );

    // Drop all frames up through ackSeq
    this.frames.splice(0, ackIdx + 1);

    if (errorMeters <= 0.18) {
      return {
        shouldCorrect: false,
        hardSnap: false,
        targetX: currentX,
        targetY: currentY,
        targetZ: currentZ,
        errorMeters,
        replayedCount: this.frames.length,
      };
    }

    let rx = authX;
    let ry = authY;
    let rz = authZ;
    if (replayStep) {
      for (const unacked of this.frames) {
        const stepped = replayStep(rx, ry, rz, unacked.cmd);
        rx = stepped.x;
        ry = stepped.y;
        rz = stepped.z;
      }
    }

    const hardSnap = errorMeters > 1.5;
    if (hardSnap) {
      return {
        shouldCorrect: true,
        hardSnap: true,
        targetX: rx,
        targetY: ry,
        targetZ: rz,
        errorMeters,
        replayedCount: this.frames.length,
      };
    }

    // Gentle exponential blend removes rubber-band jitter while tracking server truth
    const blend = 0.35;
    return {
      shouldCorrect: true,
      hardSnap: false,
      targetX: currentX + (rx - currentX) * blend,
      targetY: currentY + (ry - currentY) * blend,
      targetZ: currentZ + (rz - currentZ) * blend,
      errorMeters,
      replayedCount: this.frames.length,
    };
  }
}
