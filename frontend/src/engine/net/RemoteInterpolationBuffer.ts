import type { PlayerStance } from '../../../../shared/multiplayerTypes';
import type { WeaponId } from '../../contracts/game.contracts';

export interface RemoteEntitySnapshot {
  readonly timestampMs: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly stance: PlayerStance;
  readonly alive: boolean;
  readonly isReloading: boolean;
  readonly weaponId: WeaponId;
}

export interface InterpolatedEntityPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  horizontalSpeed: number;
  crouched: boolean;
  sprinting: boolean;
  alive: boolean;
  reloading: boolean;
  weaponId: WeaponId;
}

function wrapAngleDelta(fromYaw: number, toYaw: number): number {
  let diff = (toYaw - fromYaw) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Configurable Snapshot Interpolation Buffer with zero per-frame heap allocations.
 */
export class RemoteInterpolationBuffer {
  private readonly snapshots: RemoteEntitySnapshot[] = [];
  private interpBufferMs: number;

  public constructor(
    bufferMs = 100,
    private readonly maxSnapshots = 24
  ) {
    this.interpBufferMs = Math.max(40, Math.min(250, bufferMs));
  }

  public setBufferMs(bufferMs: number): void {
    this.interpBufferMs = Math.max(40, Math.min(250, bufferMs));
  }

  public getBufferMs(): number {
    return this.interpBufferMs;
  }

  public pushSnapshot(snap: RemoteEntitySnapshot): void {
    const len = this.snapshots.length;
    if (len > 0) {
      const prev = this.snapshots[len - 1];
      if (snap.timestampMs <= prev.timestampMs) {
        return;
      }
    }
    this.snapshots.push(snap);
    if (this.snapshots.length > this.maxSnapshots) {
      this.snapshots.shift();
    }
  }

  public clear(): void {
    this.snapshots.length = 0;
  }

  public sampleInto(nowMs: number, out: InterpolatedEntityPose): boolean {
    const len = this.snapshots.length;
    if (len === 0) return false;

    const renderTs = nowMs - this.interpBufferMs;
    const first = this.snapshots[0];
    const last = this.snapshots[len - 1];

    if (renderTs <= first.timestampMs || len === 1) {
      out.x = first.x;
      out.y = first.y;
      out.z = first.z;
      out.yaw = first.yaw;
      out.horizontalSpeed = 0;
      out.crouched = first.stance === 'CROUCH';
      out.sprinting = first.stance === 'SPRINT';
      out.alive = first.alive;
      out.reloading = first.isReloading;
      out.weaponId = first.weaponId;
      return true;
    }

    if (renderTs >= last.timestampMs) {
      const prev = this.snapshots[len - 2];
      const dtSec = Math.max(0.016, (last.timestampMs - prev.timestampMs) / 1000);
      out.x = last.x;
      out.y = last.y;
      out.z = last.z;
      out.yaw = last.yaw;
      out.horizontalSpeed = Math.hypot(last.x - prev.x, last.z - prev.z) / dtSec;
      out.crouched = last.stance === 'CROUCH';
      out.sprinting = last.stance === 'SPRINT';
      out.alive = last.alive;
      out.reloading = last.isReloading;
      out.weaponId = last.weaponId;
      return true;
    }

    for (let i = 0; i < len - 1; i++) {
      const a = this.snapshots[i];
      const b = this.snapshots[i + 1];
      if (renderTs >= a.timestampMs && renderTs <= b.timestampMs) {
        const spanMs = Math.max(1, b.timestampMs - a.timestampMs);
        const alpha = (renderTs - a.timestampMs) / spanMs;
        out.x = a.x + (b.x - a.x) * alpha;
        out.y = a.y + (b.y - a.y) * alpha;
        out.z = a.z + (b.z - a.z) * alpha;
        out.yaw = a.yaw + wrapAngleDelta(a.yaw, b.yaw) * alpha;
        out.horizontalSpeed = Math.hypot(b.x - a.x, b.z - a.z) / (spanMs / 1000);
        out.crouched = (alpha < 0.5 ? a.stance : b.stance) === 'CROUCH';
        out.sprinting = (alpha < 0.5 ? a.stance : b.stance) === 'SPRINT';
        out.alive = a.alive && b.alive ? true : b.alive;
        out.reloading = b.isReloading;
        out.weaponId = b.weaponId;
        return true;
      }
    }

    return false;
  }
}
