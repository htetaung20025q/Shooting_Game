import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export interface PlayerInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  analogMoveX: number; // -1 (left) .. +1 (right) for virtual joystick
  analogMoveZ: number; // -1 (forward) .. +1 (backward) for virtual joystick
  sprint: boolean;
  crouch: boolean;
  prone: boolean;
  jumpQueued: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  adsHeld: boolean;
  reloadQueued: boolean;
  fireModeQueued: boolean;
  scoreboardHeld: boolean;
  weaponSlotQueued: number | null;
}

export class FPSController {
  public readonly feetPos = new THREE.Vector3(0, 0.2, 40);
  public readonly eyePos = new THREE.Vector3(0, 1.88, 40);
  public readonly velocity = new THREE.Vector3();

  public grounded = false;
  public stamina = 100;
  public stance: 'STAND' | 'CROUCH' | 'PRONE' | 'SPRINT' = 'STAND';
  public surfaceBelow: 'concrete' | 'metal' | 'dirt' | 'wood' = 'concrete';

  private currentEyeHeight = 1.66;
  private coyoteTimer = 0;
  private stepDistanceAccum = 0;

  public readonly input: PlayerInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    analogMoveX: 0,
    analogMoveZ: 0,
    sprint: false,
    crouch: false,
    prone: false,
    jumpQueued: false,
    fireHeld: false,
    fireJustPressed: false,
    adsHeld: false,
    reloadQueued: false,
    fireModeQueued: false,
    scoreboardHeld: false,
    weaponSlotQueued: null,
  };

  public resetAt(pos: readonly [number, number, number], physics: PhysicsWorld): void {
    this.feetPos.set(pos[0], pos[1], pos[2]);
    this.velocity.set(0, 0, 0);
    this.stamina = 100;
    this.currentEyeHeight = 1.66;
    physics.setPlayerPosition(pos[0], pos[1], pos[2]);
    this.eyePos.set(pos[0], pos[1] + this.currentEyeHeight, pos[2]);
  }

  public stepPhysics(
    dt: number,
    yaw: number,
    weaponMoveMultiplier: number,
    isAds: boolean,
    physics: PhysicsWorld,
    onFootstep: (surface: 'concrete' | 'metal' | 'dirt' | 'wood', sprinting: boolean) => void,
    onLand: (impactSpeed: number) => void
  ): void {
    const prevGrounded = this.grounded;
    const prevVy = this.velocity.y;

    // 1. Compute Combined Digital (WASD) + Analog (Touch Thumbstick) Wish Direction on XZ Plane
    const digitalZ = (this.input.backward ? 1 : 0) - (this.input.forward ? 1 : 0);
    const digitalX = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const rawMoveX = THREE.MathUtils.clamp(digitalX + this.input.analogMoveX, -1, 1);
    const rawMoveZ = THREE.MathUtils.clamp(digitalZ + this.input.analogMoveZ, -1, 1);
    const analogMagnitude = Math.min(1, Math.hypot(rawMoveX, rawMoveZ));

    const wishDir = new THREE.Vector3(rawMoveX, 0, rawMoveZ);
    if (wishDir.lengthSq() > 0.001) {
      wishDir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    }

    // 2. Determine Stance & Speed with Overhead Clearance Validation (never clip into dugout roofs!)
    const wantsProneRaw = this.input.prone;
    const wantsCrouchRaw = this.input.crouch && !wantsProneRaw;
    let wantsProne = wantsProneRaw;
    let wantsCrouch = wantsCrouchRaw;
    const desiredHeight = wantsProne ? 0.78 : wantsCrouch ? 1.2 : 1.76;
    const currentHeight = this.stance === 'PRONE' ? 0.78 : this.stance === 'CROUCH' ? 1.2 : 1.76;
    if (desiredHeight > currentHeight + 0.05 && !physics.hasOverheadClearance(desiredHeight)) {
      if (this.stance === 'PRONE' && physics.hasOverheadClearance(1.2)) {
        wantsProne = false;
        wantsCrouch = true;
      } else if (this.stance === 'PRONE') {
        wantsProne = true;
        wantsCrouch = false;
      } else {
        wantsProne = false;
        wantsCrouch = true;
      }
    }

    const forwardRequested = this.input.forward || this.input.analogMoveZ < -0.25;
    const touchAutoSprint = this.input.analogMoveZ <= -0.82 && Math.abs(this.input.analogMoveX) < 0.65;
    const canSprint =
      (this.input.sprint || touchAutoSprint) &&
      !wantsCrouch &&
      !wantsProne &&
      !isAds &&
      forwardRequested &&
      this.stamina > 6;

    let maxSpeed = 5.3 * weaponMoveMultiplier;
    if (wantsProne) {
      this.stance = 'PRONE';
      maxSpeed = 1.55 * weaponMoveMultiplier * Math.max(0.35, analogMagnitude);
      this.stamina = Math.min(100, this.stamina + 28 * dt);
    } else if (wantsCrouch) {
      this.stance = 'CROUCH';
      maxSpeed = 2.85 * weaponMoveMultiplier * Math.max(0.35, analogMagnitude);
      this.stamina = Math.min(100, this.stamina + 24 * dt);
    } else if (canSprint && wishDir.lengthSq() > 0.1) {
      this.stance = 'SPRINT';
      maxSpeed = 7.85 * weaponMoveMultiplier;
      this.stamina = Math.max(0, this.stamina - 22 * dt);
    } else {
      this.stance = 'STAND';
      if (isAds) maxSpeed *= 0.68;
      if (analogMagnitude > 0.02 && analogMagnitude < 0.98) {
        maxSpeed *= Math.max(0.28, analogMagnitude);
      }
      this.stamina = Math.min(100, this.stamina + 18 * dt);
    }

    // 3. Smooth Ground / Air Acceleration & Friction
    const horizVel = new THREE.Vector2(this.velocity.x, this.velocity.z);
    if (this.grounded) {
      const speed = horizVel.length();
      if (speed > 0.001) {
        const drop = Math.max(speed, 2.2) * 10.5 * dt;
        horizVel.multiplyScalar(Math.max(0, speed - drop) / speed);
      }
      const accel = 15.5;
      horizVel.x += wishDir.x * maxSpeed * accel * dt;
      horizVel.y += wishDir.z * maxSpeed * accel * dt;
      if (horizVel.length() > maxSpeed) {
        horizVel.setLength(maxSpeed);
      }
    } else {
      const airAccel = 3.6;
      horizVel.x += wishDir.x * maxSpeed * airAccel * dt;
      horizVel.y += wishDir.z * maxSpeed * airAccel * dt;
      if (horizVel.length() > maxSpeed * 1.08) {
        horizVel.setLength(maxSpeed * 1.08);
      }
    }
    this.velocity.x = horizVel.x;
    this.velocity.z = horizVel.y;

    // 4. Gravity & Coyote-Time Jump
    if (this.grounded) {
      this.coyoteTimer = 0.1;
      if (this.velocity.y < 0) this.velocity.y = -1.5;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      this.velocity.y = Math.max(-36, this.velocity.y - 22.0 * dt);
    }

    if (this.input.jumpQueued && this.coyoteTimer > 0 && !wantsCrouch && !wantsProne) {
      this.velocity.y = 7.9;
      this.coyoteTimer = 0;
      this.grounded = false;
    }
    this.input.jumpQueued = false;

    // 5. Swept Rapier Capsule Move
    const result = physics.moveCharacter(
      {
        x: this.velocity.x * dt,
        y: this.velocity.y * dt,
        z: this.velocity.z * dt,
      },
      wantsCrouch,
      wantsProne
    );
    this.feetPos.copy(result.feetPos);
    this.grounded = result.grounded;
    this.surfaceBelow = result.surfaceType;

    // 6. Landing Impulse & Stride-Synced Footsteps
    if (!prevGrounded && this.grounded && prevVy < -3.2) {
      onLand(Math.abs(prevVy));
      onFootstep(this.surfaceBelow, true);
    }

    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && hSpeed > 0.8) {
      this.stepDistanceAccum += hSpeed * dt;
      const strideLen =
        this.stance === 'SPRINT'
          ? 2.25
          : this.stance === 'PRONE'
            ? 1.15
            : this.stance === 'CROUCH'
              ? 1.55
              : 1.9;
      if (this.stepDistanceAccum >= strideLen) {
        this.stepDistanceAccum = 0;
        onFootstep(this.surfaceBelow, this.stance === 'SPRINT');
      }
    } else {
      this.stepDistanceAccum = 0.9;
    }

    // 7. Smooth Eye Height Transition
    const targetEye = wantsProne ? 0.52 : wantsCrouch ? 1.06 : 1.66;
    this.currentEyeHeight = THREE.MathUtils.damp(this.currentEyeHeight, targetEye, 14.0, dt);
    this.eyePos.set(this.feetPos.x, this.feetPos.y + this.currentEyeHeight, this.feetPos.z);
  }

  public get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }
}
