import * as THREE from 'three';

export type VehicleGear = 'R' | 'N' | 'D';
export type VehicleSurfaceKind = 'ROAD' | 'OFFROAD' | 'SHALLOW_WATER';

export interface VehiclePhysicsConfig {
  readonly id: string;
  readonly wheelbaseMeters: number;
  readonly trackWidthMeters: number;
  readonly wheelRadiusMeters: number;
  readonly maxForwardSpeedMps: number;
  readonly maxReverseSpeedMps: number;
  readonly engineAccelMps2: number;
  readonly reverseAccelMps2: number;
  readonly brakeDecelMps2: number;
  readonly coastDecelMps2: number;
  readonly maxSteerAngleRad: number;
  readonly steerRateRadPerSec: number;
  readonly lateralGripRoad: number;
  readonly lateralGripOffroad: number;
  readonly suspensionRestMeters: number;
  readonly suspensionTravelMeters: number;
  readonly hullHalfExtents: readonly [number, number, number];
  /** Optional tandem middle axle Z offset for 6x6 trucks (e.g. +0.96m) */
  readonly midAxleLocalZ?: number;
  /** Minimum chassis underbelly clearance above ground at rest (m) */
  readonly groundClearanceMeters?: number;
}

export const FORD_RAPTOR_PHYSICS_CONFIG: VehiclePhysicsConfig = {
  id: 'ford_raptor',
  wheelbaseMeters: 3.68,
  trackWidthMeters: 2.02,
  wheelRadiusMeters: 0.44,
  maxForwardSpeedMps: 31.0, // ~111 km/h off-road desert/jungle tactical truck
  maxReverseSpeedMps: 11.5,
  engineAccelMps2: 11.8,
  reverseAccelMps2: 7.4,
  brakeDecelMps2: 21.0,
  coastDecelMps2: 3.6,
  maxSteerAngleRad: 0.56, // ~32 deg
  steerRateRadPerSec: 3.4,
  lateralGripRoad: 9.5,
  lateralGripOffroad: 6.4,
  suspensionRestMeters: 0.56,
  suspensionTravelMeters: 0.34,
  hullHalfExtents: [1.14, 0.96, 2.86],
};

export interface VehicleControlInput {
  /** +1 (W throttle forward), -1 (S brake/reverse), 0 (coast) */
  readonly throttle: number;
  /** +1 (A steer left), -1 (D steer right), 0 (center) */
  readonly steer: number;
  readonly handbrake: boolean;
}

export interface VehicleWheelRuntime {
  readonly name: 'FL' | 'FR' | 'ML' | 'MR' | 'RL' | 'RR';
  readonly localX: number;
  readonly localZ: number;
  readonly isFront: boolean;
  worldPos: THREE.Vector3;
  groundY: number;
  compression: number;
  grounded: boolean;
  punctured: boolean;
}

export interface VehicleCollisionSample {
  readonly blocked: boolean;
  readonly pushOutX: number;
  readonly pushOutZ: number;
}

export type TerrainHeightSampler = (x: number, z: number) => number;
export type SurfaceClassifier = (x: number, z: number) => VehicleSurfaceKind;
export type ObstacleCollisionResolver = (
  nextX: number,
  nextY: number,
  nextZ: number,
  yaw: number,
  halfExtents: readonly [number, number, number]
) => VehicleCollisionSample;

/**
 * Canonical Right-Handed Y-Up Three.js Forward Vector for Local -Z Forward Models:
 * Rotating local (0, 0, -1) around +Y by `yaw` gives (-sin(yaw), 0, -cos(yaw)).
 */
export function computeForwardVectorFromYaw(yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}

/**
 * Canonical Right-Handed Y-Up Three.js Right Vector for Local -Z Forward Models:
 * Rotating local (+1, 0, 0) around +Y by `yaw` gives (+cos(yaw), 0, -sin(yaw)).
 */
export function computeRightVectorFromYaw(yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
}

/**
 * Computes Y-rotation `yaw` that aligns a local -Z forward vehicle model with world heading (dx, dz).
 */
export function computeYawFromDirection(dx: number, dz: number): number {
  if (Math.hypot(dx, dz) < 1e-6) return 0;
  return Math.atan2(-dx, -dz);
}

/**
 * Deterministic 4-Wheel Suspension + Bicycle/Slip Vehicle Physics Simulation.
 * Zero arbitrary rotation hacks: local -Z is always front bumper, +X is right, +Y is up.
 */
export class VehiclePhysics {
  public readonly config: VehiclePhysicsConfig;
  public readonly pos = new THREE.Vector3();
  public readonly vel = new THREE.Vector3();
  public yaw = 0;
  public pitchRad = 0;
  public rollRad = 0;
  public steerAngleRad = 0;
  public wheelSpinRad = 0;
  public forwardSpeedMps = 0;
  public lateralSpeedMps = 0;
  public gear: VehicleGear = 'N';
  public surface: VehicleSurfaceKind = 'OFFROAD';
  public engineRpmNormalized = 0.14;
  public tireSkidIntensity = 0;
  public groundedWheels = 4;

  public readonly wheels: readonly [
    VehicleWheelRuntime,
    VehicleWheelRuntime,
    VehicleWheelRuntime,
    VehicleWheelRuntime,
  ];
  public readonly extraWheels: readonly VehicleWheelRuntime[];
  public verticalVel = 0;
  public isBraking = false;

  private bodyDivePitch = 0;
  private bodyLeanRoll = 0;
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();

  public constructor(config: VehiclePhysicsConfig = FORD_RAPTOR_PHYSICS_CONFIG) {
    this.config = config;
    const halfTrack = config.trackWidthMeters * 0.5;
    const halfBase = config.wheelbaseMeters * 0.5;

    const makeWheel = (
      name: VehicleWheelRuntime['name'],
      localX: number,
      localZ: number,
      isFront: boolean
    ): VehicleWheelRuntime => ({
      name,
      localX,
      localZ,
      isFront,
      worldPos: new THREE.Vector3(),
      groundY: 0,
      compression: 0.5,
      grounded: true,
      punctured: false,
    });

    // Local -Z is FRONT, +Z is REAR; -X is LEFT, +X is RIGHT
    this.wheels = [
      makeWheel('FL', -halfTrack, -halfBase, true),
      makeWheel('FR', halfTrack, -halfBase, true),
      makeWheel('RL', -halfTrack, halfBase, false),
      makeWheel('RR', halfTrack, halfBase, false),
    ];

    this.extraWheels =
      config.midAxleLocalZ !== undefined
        ? [
            makeWheel('ML', -halfTrack, config.midAxleLocalZ, false),
            makeWheel('MR', halfTrack, config.midAxleLocalZ, false),
          ]
        : [];
  }

  public reset(x: number, y: number, z: number, yaw = 0): void {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.verticalVel = 0;
    this.yaw = yaw;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.steerAngleRad = 0;
    this.wheelSpinRad = 0;
    this.forwardSpeedMps = 0;
    this.lateralSpeedMps = 0;
    this.gear = 'N';
    this.isBraking = false;
    this.engineRpmNormalized = 0.14;
    this.tireSkidIntensity = 0;
    this.bodyDivePitch = 0;
    this.bodyLeanRoll = 0;
    for (const w of this.wheels) {
      w.groundY = y;
      w.compression = 0.5;
      w.grounded = true;
      w.punctured = false;
    }
    for (const w of this.extraWheels) {
      w.groundY = y;
      w.compression = 0.5;
      w.grounded = true;
      w.punctured = false;
    }
  }

  public getForwardDirection(out = new THREE.Vector3()): THREE.Vector3 {
    return computeForwardVectorFromYaw(this.yaw, out);
  }

  public getRightDirection(out = new THREE.Vector3()): THREE.Vector3 {
    return computeRightVectorFromYaw(this.yaw, out);
  }

  public step(
    rawDt: number,
    input: VehicleControlInput,
    sampleGroundY: TerrainHeightSampler,
    classifySurface: SurfaceClassifier = () => 'OFFROAD',
    resolveObstacles?: ObstacleCollisionResolver,
    worldBoundsHalf = 520
  ): { readonly impactSpeedMps: number } {
    const clampedDt = Math.min(0.05, Math.max(0.0005, rawDt));
    const substeps = clampedDt > 1 / 55 ? Math.min(3, Math.ceil(clampedDt / (1 / 60))) : 1;
    const subDt = clampedDt / substeps;
    let maxImpactSpeedMps = 0;

    for (let s = 0; s < substeps; s++) {
      const res = this.stepSingle(
        subDt,
        input,
        sampleGroundY,
        classifySurface,
        resolveObstacles,
        worldBoundsHalf
      );
      if (res.impactSpeedMps > maxImpactSpeedMps) {
        maxImpactSpeedMps = res.impactSpeedMps;
      }
    }

    return { impactSpeedMps: maxImpactSpeedMps };
  }

  private stepSingle(
    dt: number,
    input: VehicleControlInput,
    sampleGroundY: TerrainHeightSampler,
    classifySurface: SurfaceClassifier,
    resolveObstacles?: ObstacleCollisionResolver,
    worldBoundsHalf = 520
  ): { readonly impactSpeedMps: number } {
    const cfg = this.config;

    const throttle = THREE.MathUtils.clamp(input.throttle, -1, 1);
    const steerInput = THREE.MathUtils.clamp(input.steer, -1, 1);

    // 1. Puncture count penalty (blown tires reduce traction, speed & pull steering slightly)
    const allWheels = [...this.wheels, ...this.extraWheels];
    let puncturedCount = 0;
    let steerPull = 0;
    for (const w of allWheels) {
      if (w.punctured) {
        puncturedCount += 1;
        steerPull += w.localX > 0 ? -0.055 : 0.055;
      }
    }
    const punctureSpeedFactor = Math.max(0.45, 1.0 - puncturedCount * 0.14);

    // 2. Update Front Steering Angle (Speed-sensitive high-speed damping for stability)
    const speedFactor = Math.min(1, Math.abs(this.forwardSpeedMps) / cfg.maxForwardSpeedMps);
    const effectiveMaxSteer = cfg.maxSteerAngleRad * THREE.MathUtils.lerp(1.0, 0.44, speedFactor);
    const targetSteer = THREE.MathUtils.clamp(
      steerInput * effectiveMaxSteer + steerPull * speedFactor,
      -cfg.maxSteerAngleRad,
      cfg.maxSteerAngleRad
    );
    const steerStep = cfg.steerRateRadPerSec * dt;
    if (Math.abs(targetSteer - this.steerAngleRad) <= steerStep) {
      this.steerAngleRad = targetSteer;
    } else {
      this.steerAngleRad += Math.sign(targetSteer - this.steerAngleRad) * steerStep;
    }

    // 3. Surface Traction & Rolling Resistance
    this.surface = classifySurface(this.pos.x, this.pos.z);
    const surfaceSpeedMult =
      (this.surface === 'ROAD' ? 1.0 : this.surface === 'SHALLOW_WATER' ? 0.62 : 0.84) *
      punctureSpeedFactor;
    const maxFwdSpeed = cfg.maxForwardSpeedMps * surfaceSpeedMult;
    const lateralGrip =
      (this.surface === 'ROAD' ? cfg.lateralGripRoad : cfg.lateralGripOffroad) *
      Math.max(0.5, 1.0 - puncturedCount * 0.12);

    // 4. Longitudinal Engine Drive / Brake / Reverse Force (including authentic slope gravity)
    const prevForward = this.forwardSpeedMps;
    let longAccel = 0;
    const slopeGravity = Math.sin(this.pitchRad) * 9.2;
    this.isBraking =
      input.handbrake ||
      (throttle < -0.05 && this.forwardSpeedMps > 0.6) ||
      (throttle > 0.05 && this.forwardSpeedMps < -0.6);

    if (input.handbrake) {
      const sign = Math.sign(this.forwardSpeedMps);
      longAccel = -sign * cfg.brakeDecelMps2 * 1.15;
    } else if (throttle > 0.05) {
      if (this.forwardSpeedMps < -0.6) {
        longAccel = cfg.brakeDecelMps2;
      } else {
        longAccel = cfg.engineAccelMps2 * throttle - slopeGravity;
      }
    } else if (throttle < -0.05) {
      if (this.forwardSpeedMps > 0.6) {
        longAccel = -cfg.brakeDecelMps2;
      } else {
        longAccel = cfg.reverseAccelMps2 * throttle - slopeGravity * 0.65;
      }
    } else {
      if (Math.abs(this.forwardSpeedMps) < 0.15 && Math.abs(this.pitchRad) < 0.08) {
        this.forwardSpeedMps = 0;
      } else {
        longAccel = -Math.sign(this.forwardSpeedMps) * cfg.coastDecelMps2 - slopeGravity * 0.55;
      }
    }

    let nextForward = this.forwardSpeedMps + longAccel * dt;
    if (input.handbrake && Math.sign(nextForward) !== Math.sign(prevForward)) {
      nextForward = 0;
    }
    this.forwardSpeedMps = THREE.MathUtils.clamp(
      nextForward,
      -cfg.maxReverseSpeedMps * punctureSpeedFactor,
      maxFwdSpeed
    );

    // 5. Yaw Integration via Bicycle Steering Kinematics
    if (Math.abs(this.forwardSpeedMps) > 0.12) {
      const yawRate =
        (this.forwardSpeedMps / cfg.wheelbaseMeters) * Math.tan(this.steerAngleRad);
      this.yaw += yawRate * dt;
    }
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));

    // 6. Lateral Slip Damping & World Velocity Projection
    const fwd = this.getForwardDirection(this.tmpFwd);
    const right = this.getRightDirection(this.tmpRight);

    const worldVx = this.vel.x;
    const worldVz = this.vel.z;
    const rawLateral = worldVx * right.x + worldVz * right.z;
    const effectiveGrip = input.handbrake ? lateralGrip * 0.28 : lateralGrip;
    this.lateralSpeedMps = rawLateral * Math.exp(-effectiveGrip * dt);

    this.vel.x = fwd.x * this.forwardSpeedMps + right.x * this.lateralSpeedMps;
    this.vel.z = fwd.z * this.forwardSpeedMps + right.z * this.lateralSpeedMps;

    const candidateX = THREE.MathUtils.clamp(
      this.pos.x + this.vel.x * dt,
      -worldBoundsHalf,
      worldBoundsHalf
    );
    const candidateZ = THREE.MathUtils.clamp(
      this.pos.z + this.vel.z * dt,
      -worldBoundsHalf,
      worldBoundsHalf
    );

    // 7. Obstacle / Building / Bridge Barrier Collision Resolution
    let impactSpeedMps = 0;
    if (resolveObstacles) {
      const col = resolveObstacles(
        candidateX,
        this.pos.y,
        candidateZ,
        this.yaw,
        cfg.hullHalfExtents
      );
      if (col.blocked) {
        impactSpeedMps = Math.abs(this.forwardSpeedMps);
        this.pos.x = candidateX + col.pushOutX;
        this.pos.z = candidateZ + col.pushOutZ;
        this.forwardSpeedMps *= 0.25;
        this.vel.multiplyScalar(0.25);
      } else {
        this.pos.x = candidateX;
        this.pos.z = candidateZ;
      }
    } else {
      this.pos.x = candidateX;
      this.pos.z = candidateZ;
    }

    // 8. Multi-Wheel & Underbelly Terrain Contact Solver (Fixes Ground Penetration & Floating)
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    let sumSupportY = 0;
    let groundedCount = 0;

    for (const w of allWheels) {
      // Transform local (localX, localZ) by rotationY(yaw)
      const wx = this.pos.x + w.localX * cosY + w.localZ * sinY;
      const wz = this.pos.z - w.localX * sinY + w.localZ * cosY;
      const rawGroundY = sampleGroundY(wx, wz);
      const blowoutDrop = w.punctured ? 0.14 : 0;
      w.groundY = rawGroundY;
      w.worldPos.set(wx, rawGroundY + Math.max(0.2, cfg.wheelRadiusMeters - blowoutDrop), wz);
      sumSupportY += rawGroundY - blowoutDrop;
      groundedCount += 1;
    }

    // Center chassis ground clearance check prevents underbelly sinking on convex crests
    const centerGroundY = sampleGroundY(this.pos.x, this.pos.z);
    const frontMidGroundY = sampleGroundY(
      this.pos.x - sinY * (cfg.wheelbaseMeters * 0.25),
      this.pos.z - cosY * (cfg.wheelbaseMeters * 0.25)
    );
    const rearMidGroundY = sampleGroundY(
      this.pos.x + sinY * (cfg.wheelbaseMeters * 0.25),
      this.pos.z + cosY * (cfg.wheelbaseMeters * 0.25)
    );
    const avgWheelY = groundedCount > 0 ? sumSupportY / groundedCount : centerGroundY;
    const maxBellyCrestY = Math.max(centerGroundY, frontMidGroundY, rearMidGroundY) - 0.12;

    // Front vs Rear terrain pitch: positive pitchRad raises -Z nose
    const frontAvgY = (this.wheels[0].groundY + this.wheels[1].groundY) * 0.5;
    const rearAvgY = (this.wheels[2].groundY + this.wheels[3].groundY) * 0.5;
    const terrainPitch = Math.atan2(frontAvgY - rearAvgY, cfg.wheelbaseMeters);

    // Left vs Right terrain roll: around +Z, +roll raises +X (right side) UP!
    const leftAvgY = (this.wheels[0].groundY + this.wheels[2].groundY) * 0.5;
    const rightAvgY = (this.wheels[1].groundY + this.wheels[3].groundY) * 0.5;
    const terrainRoll = Math.atan2(rightAvgY - leftAvgY, cfg.trackWidthMeters);

    const targetDive = THREE.MathUtils.clamp(-longAccel * 0.0042, -0.055, 0.055);
    const targetLean = THREE.MathUtils.clamp(
      (this.forwardSpeedMps * this.steerAngleRad) * 0.0065,
      -0.075,
      0.075
    );
    this.bodyDivePitch = THREE.MathUtils.lerp(this.bodyDivePitch, targetDive, Math.min(1, dt * 8));
    this.bodyLeanRoll = THREE.MathUtils.lerp(this.bodyLeanRoll, targetLean, Math.min(1, dt * 8));

    this.pitchRad = THREE.MathUtils.lerp(
      this.pitchRad,
      terrainPitch + this.bodyDivePitch,
      Math.min(1, dt * 12)
    );
    this.rollRad = THREE.MathUtils.lerp(
      this.rollRad,
      terrainRoll + this.bodyLeanRoll,
      Math.min(1, dt * 12)
    );

    // Ensure every corner plane point cannot force a wheel below ground past max bump travel
    const sinPitch = Math.sin(this.pitchRad);
    const sinRoll = Math.sin(this.rollRad);
    const maxBumpAbsorb = cfg.suspensionTravelMeters * 0.45;
    let requiredMinRootY = Math.max(avgWheelY, maxBellyCrestY);
    for (const w of allWheels) {
      const planeOffset = w.localX * sinRoll - w.localZ * sinPitch;
      const wheelFloorRootY = w.groundY - planeOffset - maxBumpAbsorb;
      if (wheelFloorRootY > requiredMinRootY) {
        requiredMinRootY = wheelFloorRootY;
      }
    }

    // Spring-damper vertical solver with anti-float upper bound & anti-penetration lower bound
    const springError = requiredMinRootY - this.pos.y;
    const springAccel = springError * 68.0 - this.verticalVel * 15.0;
    this.verticalVel += springAccel * dt;
    this.pos.y += this.verticalVel * dt;

    // Strict contact floor: chassis root never sinks below highest terrain contact tolerance
    const hardFloorY = requiredMinRootY - 0.04;
    const maxFloatY = avgWheelY + cfg.suspensionTravelMeters * 0.55;
    if (this.pos.y < hardFloorY) {
      this.pos.y = hardFloorY;
      if (this.verticalVel < 0) this.verticalVel = 0;
    } else if (this.pos.y > maxFloatY) {
      this.pos.y = THREE.MathUtils.lerp(this.pos.y, maxFloatY, Math.min(1, dt * 16));
      if (this.verticalVel > 0) this.verticalVel *= 0.4;
    }

    // Recompute exact per-wheel compression & contact grounding after final pos.y/pitch/roll
    let activeGrounded = 0;
    for (const w of allWheels) {
      const planeCornerY = this.pos.y + w.localX * sinRoll - w.localZ * sinPitch;
      const delta = w.groundY - planeCornerY;
      w.compression = THREE.MathUtils.clamp(
        0.5 + delta / Math.max(0.1, cfg.suspensionTravelMeters * 1.4),
        0,
        1
      );
      w.grounded = delta >= -cfg.suspensionTravelMeters;
      if (w.grounded) activeGrounded += 1;
    }
    this.groundedWheels = activeGrounded;

    // 9. Canonical Wheel Spin Kinematics:
    // Moving forward (-Z) turns top of wheel toward -Z, which is NEGATIVE rotation around +X.
    this.wheelSpinRad -= (this.forwardSpeedMps / cfg.wheelRadiusMeters) * dt;

    // 10. Gear, RPM & Tire Skid Telemetry
    this.gear =
      this.forwardSpeedMps > 0.25 ? 'D' : this.forwardSpeedMps < -0.25 ? 'R' : 'N';
    const speedRatio = Math.min(1, Math.abs(this.forwardSpeedMps) / cfg.maxForwardSpeedMps);
    const targetRpm = Math.min(1, 0.14 + speedRatio * 0.72 + Math.abs(throttle) * 0.22);
    this.engineRpmNormalized = THREE.MathUtils.lerp(
      this.engineRpmNormalized,
      targetRpm,
      Math.min(1, dt * 7.5)
    );

    const slipMag = Math.abs(this.lateralSpeedMps);
    this.tireSkidIntensity = THREE.MathUtils.clamp(
      (slipMag - 2.2) / 5.5 + (input.handbrake && Math.abs(this.forwardSpeedMps) > 3 ? 0.55 : 0),
      0,
      1
    );

    return { impactSpeedMps };
  }
}
