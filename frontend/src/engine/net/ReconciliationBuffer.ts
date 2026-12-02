import {
  SIMULATION_CONSTANTS,
  type ClientInputCommand,
  type MultiplayerMapId,
} from '../../../../shared/multiplayerTypes';
import {
  clampNumber,
  getMapBoundsHalfX,
  getMapBoundsHalfZ,
  sampleMapTerrainHeight,
  sampleMapWalkableHeight,
} from '../../../../shared/terrainMath';
import { SHARED_WEAPON_SPECS, type SharedWeaponId } from '../../../../shared/weaponSpecs';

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
 * Creates a deterministic kinematic replay stepper matching server `MovementSystem.ts`
 * so unacknowledged client inputs are replayed forward from authoritative server truth
 * instead of rubber-banding the player backward in time.
 */
export function createClientKinematicReplayStep(
  initialVx: number,
  initialVy: number,
  initialVz: number,
  weaponSlotIds: readonly [SharedWeaponId, SharedWeaponId, SharedWeaponId],
  mapId: MultiplayerMapId = 'sector_zero'
): KinematicReplayStep {
  let vx = Number.isFinite(initialVx) ? initialVx : 0;
  let vy = Number.isFinite(initialVy) ? initialVy : 0;
  let vz = Number.isFinite(initialVz) ? initialVz : 0;
  let grounded = Math.abs(vy) < 0.25;
  const boundsHalfX = getMapBoundsHalfX(mapId);
  const boundsHalfZ = getMapBoundsHalfZ(mapId);

  return (x: number, y: number, z: number, cmd: ClientInputCommand) => {
    const dt = clampNumber(cmd.dt, 0.004, 0.08);
    const wId = weaponSlotIds[cmd.weaponSlot] ?? weaponSlotIds[0];
    const weaponMoveMult = SHARED_WEAPON_SPECS[wId]?.moveSpeedMultiplier ?? 1.0;

    const digitalZ = (cmd.backward ? 1 : 0) - (cmd.forward ? 1 : 0);
    const digitalX = (cmd.right ? 1 : 0) - (cmd.left ? 1 : 0);
    const rawX = clampNumber(digitalX + cmd.analogX, -1, 1);
    const rawZ = clampNumber(digitalZ + cmd.analogZ, -1, 1);
    const analogMag = Math.min(1, Math.hypot(rawX, rawZ));

    let wishX = 0;
    let wishZ = 0;
    if (analogMag > 0.001) {
      const nx = rawX / analogMag;
      const nz = rawZ / analogMag;
      const cos = Math.cos(cmd.yaw);
      const sin = Math.sin(cmd.yaw);
      wishX = nx * cos + nz * sin;
      wishZ = -nx * sin + nz * cos;
    }

    const forwardReq = cmd.forward || cmd.analogZ < -0.25;
    const touchAutoSprint = cmd.analogZ <= -0.82 && Math.abs(cmd.analogX) < 0.65;
    const isProne = Boolean(cmd.prone);
    const isCrouch = cmd.crouch && !isProne;
    const canSprint = (cmd.sprint || touchAutoSprint) && !isCrouch && !isProne && !cmd.ads && forwardReq;

    let maxSpeed = SIMULATION_CONSTANTS.SPEED_STAND * weaponMoveMult;
    if (isProne) {
      maxSpeed = SIMULATION_CONSTANTS.SPEED_PRONE * weaponMoveMult * Math.max(0.35, analogMag);
    } else if (isCrouch) {
      maxSpeed = SIMULATION_CONSTANTS.SPEED_CROUCH * weaponMoveMult * Math.max(0.35, analogMag);
    } else if (canSprint && wishX * wishX + wishZ * wishZ > 0.1) {
      maxSpeed = SIMULATION_CONSTANTS.SPEED_SPRINT * weaponMoveMult;
    } else {
      if (cmd.ads) maxSpeed *= SIMULATION_CONSTANTS.SPEED_ADS_MULT;
      if (analogMag > 0.02 && analogMag < 0.98) {
        maxSpeed *= Math.max(0.28, analogMag);
      }
    }

    const hSpeed = Math.hypot(vx, vz);
    if (grounded) {
      if (hSpeed > 0.001) {
        const drop = Math.max(hSpeed, 2.2) * SIMULATION_CONSTANTS.GROUND_FRICTION * dt;
        const factor = Math.max(0, hSpeed - drop) / hSpeed;
        vx *= factor;
        vz *= factor;
      }
      vx += wishX * maxSpeed * SIMULATION_CONSTANTS.GROUND_ACCEL * dt;
      vz += wishZ * maxSpeed * SIMULATION_CONSTANTS.GROUND_ACCEL * dt;
      const newSpeed = Math.hypot(vx, vz);
      if (newSpeed > maxSpeed && newSpeed > 0) {
        const s = maxSpeed / newSpeed;
        vx *= s;
        vz *= s;
      }
    } else {
      vx += wishX * maxSpeed * SIMULATION_CONSTANTS.AIR_ACCEL * dt;
      vz += wishZ * maxSpeed * SIMULATION_CONSTANTS.AIR_ACCEL * dt;
      const newSpeed = Math.hypot(vx, vz);
      const airCap = maxSpeed * 1.08;
      if (newSpeed > airCap && newSpeed > 0) {
        const s = airCap / newSpeed;
        vx *= s;
        vz *= s;
      }
    }

    if (grounded) {
      if (vy < 0) vy = -1.5;
    } else {
      vy = Math.max(-36, vy - SIMULATION_CONSTANTS.GRAVITY * dt);
    }

    if (cmd.jump && grounded && !isCrouch && !isProne) {
      vy = SIMULATION_CONSTANTS.JUMP_VELOCITY;
      grounded = false;
    }

    const nextX = clampNumber(x + vx * dt, -boundsHalfX, boundsHalfX);
    const nextZ = clampNumber(z + vz * dt, -boundsHalfZ, boundsHalfZ);
    let nextY = y + vy * dt;
    const floorY = Math.max(
      sampleMapTerrainHeight(mapId, nextX, nextZ),
      sampleMapWalkableHeight(mapId, nextX, nextZ)
    );
    if (nextY <= floorY || (nextY - floorY <= 0.15 && vy <= 0)) {
      nextY = floorY;
      vy = 0;
      grounded = true;
    } else {
      grounded = false;
    }

    return { x: nextX, y: nextY, z: nextZ };
  };
}

/**
 * Bounded Client-Side Prediction & Server Reconciliation Buffer:
 * - Stores local input commands + predicted positions indexed by monotonic `seq`.
 * - Prunes inputs acknowledged by the authoritative Colyseus server (`<= ackSeq`).
 * - Replays unacknowledged inputs forward when correction exceeds threshold, smoothing small drift
 *   and snapping only on large desyncs (> 1.5m).
 */
export class ReconciliationBuffer {
  private readonly frames: PredictedFrameRecord[] = [];
  private lastProcessedAckSeq = 0;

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
    this.lastProcessedAckSeq = 0;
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
    if (ackSeq <= 0 || ackSeq <= this.lastProcessedAckSeq || this.frames.length === 0) {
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
      while (this.frames.length > 0 && this.frames[0].seq <= ackSeq) {
        this.frames.shift();
      }
      this.lastProcessedAckSeq = ackSeq;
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

    this.lastProcessedAckSeq = ackSeq;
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

    const postReplayError = Math.hypot(rx - currentX, ry - currentY, rz - currentZ);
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

    if (postReplayError <= 0.12) {
      return {
        shouldCorrect: false,
        hardSnap: false,
        targetX: currentX,
        targetY: currentY,
        targetZ: currentZ,
        errorMeters: postReplayError,
        replayedCount: this.frames.length,
      };
    }

    // Gentle exponential blend removes rubber-band jitter while converging smoothly on server truth
    const blend = 0.28;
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
