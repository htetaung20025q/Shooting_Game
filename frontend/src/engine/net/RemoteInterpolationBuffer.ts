import type { PlayerStance } from '../../../../shared/multiplayerTypes';
import type { WeaponId } from '../../contracts/game.contracts';

export interface RemoteEntitySnapshot {
  readonly timestampMs: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx?: number;
  readonly vy?: number;
  readonly vz?: number;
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

const MAX_EXTRAPOLATION_MS = 45;
const TELEPORT_SNAP_DIST_SQ = 225; // >15m jump in one patch (e.g., respawn) snaps immediately without sliding

function wrapAngleDelta(fromYaw: number, toYaw: number): number {
  let diff = (toYaw - fromYaw) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Adaptive Snapshot Interpolation Buffer with bounded velocity extrapolation & zero per-frame allocations.
 */
export class RemoteInterpolationBuffer {
  private readonly snapshots: RemoteEntitySnapshot[] = [];
  private interpBufferMs: number;

  public constructor(
    bufferMs = 60,
    private readonly maxSnapshots = 24
  ) {
    this.interpBufferMs = Math.max(35, Math.min(250, bufferMs));
  }

  public setBufferMs(bufferMs: number): void {
    this.interpBufferMs = Math.max(35, Math.min(250, bufferMs));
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
      out.horizontalSpeed = Math.hypot(first.vx ?? 0, first.vz ?? 0);
      out.crouched = first.stance === 'CROUCH' || first.stance === 'PRONE';
      out.sprinting = first.stance === 'SPRINT';
      out.alive = first.alive;
      out.reloading = first.isReloading;
      out.weaponId = first.weaponId;
      return true;
    }

    if (renderTs >= last.timestampMs) {
      const prev = this.snapshots[len - 2];
      const dtSec = Math.max(0.016, (last.timestampMs - prev.timestampMs) / 1000);
      const extrapSec = Math.min(MAX_EXTRAPOLATION_MS, renderTs - last.timestampMs) / 1000;
      const vx = last.vx !== undefined ? last.vx : (last.x - prev.x) / dtSec;
      const vy = last.vy !== undefined ? last.vy : (last.y - prev.y) / dtSec;
      const vz = last.vz !== undefined ? last.vz : (last.z - prev.z) / dtSec;
      const canExtrap =
        last.alive &&
        prev.alive &&
        (last.x - prev.x) * (last.x - prev.x) + (last.z - prev.z) * (last.z - prev.z) <=
          TELEPORT_SNAP_DIST_SQ;

      out.x = canExtrap ? last.x + vx * extrapSec : last.x;
      out.y = canExtrap ? last.y + vy * extrapSec * 0.5 : last.y;
      out.z = canExtrap ? last.z + vz * extrapSec : last.z;
      out.yaw = last.yaw;
      out.horizontalSpeed = canExtrap ? Math.hypot(vx, vz) : 0;
      out.crouched = last.stance === 'CROUCH' || last.stance === 'PRONE';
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
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const isTeleport = dx * dx + dz * dz > TELEPORT_SNAP_DIST_SQ || (!a.alive && b.alive);

        if (isTeleport) {
          out.x = b.x;
          out.y = b.y;
          out.z = b.z;
          out.yaw = b.yaw;
          out.horizontalSpeed = 0;
        } else {
          out.x = a.x + dx * alpha;
          out.y = a.y + (b.y - a.y) * alpha;
          out.z = a.z + dz * alpha;
          out.yaw = a.yaw + wrapAngleDelta(a.yaw, b.yaw) * alpha;
          out.horizontalSpeed = Math.hypot(dx, dz) / (spanMs / 1000);
        }
        const st = alpha < 0.5 ? a.stance : b.stance;
        out.crouched = st === 'CROUCH' || st === 'PRONE';
        out.sprinting = st === 'SPRINT';
        out.alive = a.alive && b.alive ? true : b.alive;
        out.reloading = b.isReloading;
        out.weaponId = b.weaponId;
        return true;
      }
    }

    return false;
  }
}
