import * as THREE from 'three';
import type { TargetLockHudState, TargetLockStatus } from '../../contracts/game.contracts';

export type LockableTargetKind = 'HELICOPTER' | 'SKY_DRONE' | 'VEHICLE';

export interface LockableTarget {
  readonly id: string;
  readonly kind: LockableTargetKind;
  readonly name: string;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
}

export interface TargetLockUpdateInput {
  readonly dt: number;
  readonly active: boolean;
  readonly eyeOrigin: THREE.Vector3;
  readonly aimDir: THREE.Vector3;
  readonly camera: THREE.Camera | null;
  readonly targets: readonly LockableTarget[];
  readonly hasLineOfSight: (origin: THREE.Vector3, dir: THREE.Vector3, dist: number) => boolean;
  readonly maxRangeMeters?: number;
  readonly lockDurationSec?: number;
  readonly coneDeg?: number;
  readonly onSeekerBeep?: (locked: boolean) => void;
}

/**
 * Pure proportional-navigation / lead-pursuit steering step for an IR homing missile.
 * Smoothly accelerates up to `maxSpeedMps` and rotates velocity toward the predicted
 * intercept point within `maxTurnRateRadPerSec * dt` — zero NaN risk.
 */
export function stepHomingMissileVelocity(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  targetPos: THREE.Vector3,
  targetVel: THREE.Vector3,
  dt: number,
  maxSpeedMps = 145.0,
  maxTurnRateRadPerSec = 4.2
): void {
  const safeDt = Math.max(0, Math.min(dt, 0.1));
  if (safeDt <= 0) return;

  const currentSpeed = vel.length();
  const nextSpeed = Math.min(maxSpeedMps, Math.max(currentSpeed, 48) + 125.0 * safeDt);

  const toTarget = targetPos.clone().sub(pos);
  const dist = toTarget.length();
  if (dist < 1e-4) return;

  // Compute intercept lead time clamped to [0, 1.8s] so missile cuts off fast-moving helicopters cleanly
  const closingSpeed = Math.max(nextSpeed, 55);
  const leadTime = Math.min(1.8, dist / closingSpeed);
  const interceptPos = targetPos.clone().addScaledVector(targetVel, leadTime);
  const desiredDir = interceptPos.sub(pos);
  if (desiredDir.lengthSq() < 1e-6) return;
  desiredDir.normalize();

  const curDir = currentSpeed > 1e-5 ? vel.clone().divideScalar(currentSpeed) : desiredDir.clone();
  const dot = THREE.MathUtils.clamp(curDir.dot(desiredDir), -1, 1);
  const angle = Math.acos(dot);
  const maxTurn = maxTurnRateRadPerSec * safeDt;

  if (angle <= maxTurn || angle < 1e-4) {
    vel.copy(desiredDir).multiplyScalar(nextSpeed);
    return;
  }

  // Slerp along the shortest great-circle arc from curDir -> desiredDir
  const axis = new THREE.Vector3().crossVectors(curDir, desiredDir);
  if (axis.lengthSq() < 1e-8) {
    vel.copy(desiredDir).multiplyScalar(nextSpeed);
    return;
  }
  axis.normalize();
  curDir.applyAxisAngle(axis, maxTurn).normalize();
  vel.copy(curDir).multiplyScalar(nextSpeed);
}

/**
 * Decoupled FIM-92 Stinger MANPADS Infrared/UV Target Lock-On Seeker System.
 * Prioritizes helicopters first, then enemy UAV sky drones, then ground vehicles
 * within direct line-of-sight and seeker cone bounds.
 */
export class TargetLockSystem {
  private active = false;
  private status: TargetLockStatus = 'IDLE';
  private trackedTargetId: string | null = null;
  private trackedTargetKind: LockableTargetKind | null = null;
  private trackedTargetName: string | null = null;
  private lockProgress = 0; // 0..1
  private distanceMeters = 0;
  private screenX = 0.5;
  private screenY = 0.5;
  private onScreen = false;
  private beepCooldownSec = 0;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpProj = new THREE.Vector3();

  public reset(): void {
    this.active = false;
    this.status = 'IDLE';
    this.trackedTargetId = null;
    this.trackedTargetKind = null;
    this.trackedTargetName = null;
    this.lockProgress = 0;
    this.distanceMeters = 0;
    this.screenX = 0.5;
    this.screenY = 0.5;
    this.onScreen = false;
    this.beepCooldownSec = 0;
  }

  public update(input: TargetLockUpdateInput): TargetLockHudState {
    if (!input.active) {
      this.reset();
      return this.getHudState();
    }

    this.active = true;
    const dt = Math.max(0, Math.min(input.dt, 0.1));
    const maxRange = input.maxRangeMeters ?? 480;
    const lockDuration = Math.max(0.25, input.lockDurationSec ?? 1.35);
    const coneRad = THREE.MathUtils.degToRad(input.coneDeg ?? 11.0);
    const vehicleConeRad = THREE.MathUtils.degToRad(Math.min(6.0, (input.coneDeg ?? 11.0) * 0.6));

    const aimNorm = input.aimDir.clone();
    if (aimNorm.lengthSq() < 1e-6) {
      aimNorm.set(0, 0, -1);
    } else {
      aimNorm.normalize();
    }

    let bestCandidate: LockableTarget | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    let bestDist = 0;

    for (const target of input.targets) {
      this.tmpDir.subVectors(target.position, input.eyeOrigin);
      const dist = this.tmpDir.length();
      if (dist < 4.0 || dist > maxRange) continue;
      this.tmpDir.divideScalar(dist);

      const dot = THREE.MathUtils.clamp(aimNorm.dot(this.tmpDir), -1, 1);
      const angleRad = Math.acos(dot);
      const allowedCone = target.kind === 'VEHICLE' ? vehicleConeRad : coneRad;
      if (angleRad > allowedCone) continue;

      // Anti-wallhack LOS check: cannot lock through solid terrain or buildings
      if (!input.hasLineOfSight(input.eyeOrigin, this.tmpDir, dist)) continue;

      // Priority bias: Helicopters > Sky Drones > Ground Vehicles, plus slight hysteresis for currently tracked target
      const kindBias =
        target.kind === 'HELICOPTER' ? -0.18 : target.kind === 'SKY_DRONE' ? -0.1 : 0.08;
      const stickyBias = target.id === this.trackedTargetId ? -0.04 : 0;
      const score = angleRad + kindBias + stickyBias;

      if (score < bestScore) {
        bestScore = score;
        bestCandidate = target;
        bestDist = dist;
      }
    }

    if (!bestCandidate) {
      // Smoothly decay lock if target leaves cone or breaks LOS
      this.lockProgress = Math.max(0, this.lockProgress - dt * 1.45);
      if (this.lockProgress <= 0.01) {
        this.trackedTargetId = null;
        this.trackedTargetKind = null;
        this.trackedTargetName = null;
        this.distanceMeters = 0;
        this.onScreen = false;
        this.status = 'SCANNING';
      } else {
        this.status = 'ACQUIRING';
      }
      this.beepCooldownSec = Math.max(0, this.beepCooldownSec - dt);
      return this.getHudState();
    }

    if (this.trackedTargetId !== bestCandidate.id) {
      this.trackedTargetId = bestCandidate.id;
      this.trackedTargetKind = bestCandidate.kind;
      this.trackedTargetName = bestCandidate.name;
      this.lockProgress = 0;
    }

    this.distanceMeters = Math.round(bestDist);
    this.lockProgress = Math.min(1, this.lockProgress + dt / lockDuration);
    this.status = this.lockProgress >= 1 ? 'LOCKED' : 'ACQUIRING';

    // Project target world center to normalized [0..1] screen coordinates for floating tracker diamond
    if (input.camera) {
      this.tmpProj.copy(bestCandidate.position).project(input.camera);
      const inFront = this.tmpProj.z >= -1 && this.tmpProj.z <= 1;
      this.screenX = THREE.MathUtils.clamp((this.tmpProj.x + 1) * 0.5, 0.06, 0.94);
      this.screenY = THREE.MathUtils.clamp((1 - this.tmpProj.y) * 0.5, 0.08, 0.92);
      this.onScreen = inFront;
    } else {
      this.screenX = 0.5;
      this.screenY = 0.5;
      this.onScreen = true;
    }

    // Trigger authentic IR seeker growl / solid lock-on audio cadence
    this.beepCooldownSec -= dt;
    if (this.beepCooldownSec <= 0) {
      const isLocked = this.status === 'LOCKED';
      input.onSeekerBeep?.(isLocked);
      this.beepCooldownSec = isLocked ? 0.115 : 0.22 - this.lockProgress * 0.08;
    }

    return this.getHudState();
  }

  public getLockedTarget(): {
    readonly id: string;
    readonly kind: LockableTargetKind;
    readonly name: string;
  } | null {
    if (this.status !== 'LOCKED' || !this.trackedTargetId || !this.trackedTargetKind) {
      return null;
    }
    return {
      id: this.trackedTargetId,
      kind: this.trackedTargetKind,
      name: this.trackedTargetName ?? 'TARGET',
    };
  }

  public getHudState(): TargetLockHudState {
    return {
      active: this.active,
      status: this.status,
      progressPct: Math.round(this.lockProgress * 100),
      targetId: this.trackedTargetId,
      targetKind: this.trackedTargetKind,
      targetName: this.trackedTargetName,
      distanceMeters: this.distanceMeters,
      screenX: Number(this.screenX.toFixed(4)),
      screenY: Number(this.screenY.toFixed(4)),
      onScreen: this.onScreen,
    };
  }
}
