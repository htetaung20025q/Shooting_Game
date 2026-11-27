import * as THREE from 'three';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { FactionId, HitboxRegion, SoldierRole, TeamId } from '../../contracts/game.contracts';

export interface OperatorRayHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly region: HitboxRegion;
}

export type OperatorAnimAction =
  | 'IDLE'
  | 'WALK'
  | 'RUN'
  | 'SPRINT'
  | 'CROUCH'
  | 'AIM'
  | 'RELOAD'
  | 'DEAD';

export class OperatorRigVisual {
  public readonly root = new THREE.Group();
  public readonly role: SoldierRole;
  private readonly model: THREE.Group;

  // 11-Bone Articulated Human Hierarchy
  private readonly pelvis: THREE.Object3D | null;
  private readonly torso: THREE.Object3D | null;
  private readonly head: THREE.Object3D | null;
  private readonly leftArm: THREE.Object3D | null;
  private readonly leftForeArm: THREE.Object3D | null;
  private readonly rightArm: THREE.Object3D | null;
  private readonly rightForeArm: THREE.Object3D | null;
  private readonly leftLeg: THREE.Object3D | null;
  private readonly leftShin: THREE.Object3D | null;
  private readonly rightLeg: THREE.Object3D | null;
  private readonly rightShin: THREE.Object3D | null;

  private readonly muzzleFlash: THREE.Mesh;
  private readonly allyMarker: THREE.Mesh | null = null;
  private muzzleTimer = 0;

  // Stride-locked locomotion state (prevents foot sliding!)
  private readonly prevWorldPos = new THREE.Vector3();
  private hasPrevPos = false;
  private stridePhase = Math.random() * Math.PI * 2;
  private idleBreathTime = Math.random() * 10;
  private locoBlend = 0;
  private sprintBlend = 0;
  private aimBlend = 0.6;
  private reloadBlend = 0;
  private reloadPhase = 0;
  private shootRecoil = 0;
  private flinchAmount = 0;
  private deathBlend = 0;
  private currentCrouchBlend = 0;

  public constructor(
    assets: AssetRegistry,
    team: TeamId,
    isFriendlyToLocal = false,
    role: SoldierRole = 'RIFLEMAN'
  ) {
    this.role = role;
    const faction: FactionId = team === 'TATMADAW' ? 'TATMADAW' : 'EAO';
    this.model = assets.cloneSoldierRoleModel(faction, role);

    this.pelvis = this.model.getObjectByName('Pelvis') ?? null;
    this.torso = this.model.getObjectByName('Torso') ?? null;
    this.head = this.model.getObjectByName('Head') ?? null;
    this.leftArm = this.model.getObjectByName('LeftArm') ?? null;
    this.leftForeArm = this.model.getObjectByName('LeftForeArm') ?? null;
    this.rightArm = this.model.getObjectByName('RightArm') ?? null;
    this.rightForeArm = this.model.getObjectByName('RightForeArm') ?? null;
    this.leftLeg = this.model.getObjectByName('LeftLeg') ?? null;
    this.leftShin = this.model.getObjectByName('LeftShin') ?? null;
    this.rightLeg = this.model.getObjectByName('RightLeg') ?? null;
    this.rightShin = this.model.getObjectByName('RightShin') ?? null;

    this.muzzleFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffc864 })
    );
    this.muzzleFlash.position.set(0.16, 1.36, -0.88);
    this.muzzleFlash.visible = false;
    this.root.add(this.model, this.muzzleFlash);

    if (isFriendlyToLocal) {
      const markerGeo = new THREE.OctahedronGeometry(0.072, 0);
      const markerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      this.allyMarker = new THREE.Mesh(markerGeo, markerMat);
      this.allyMarker.position.set(0, 2.04, 0);
      this.root.add(this.allyMarker);
    }
  }

  public get jointCount(): number {
    return [
      this.pelvis,
      this.torso,
      this.head,
      this.leftArm,
      this.leftForeArm,
      this.rightArm,
      this.rightForeArm,
      this.leftLeg,
      this.leftShin,
      this.rightLeg,
      this.rightShin,
    ].filter((n) => n !== null).length;
  }

  public triggerFlinch(): void {
    this.flinchAmount = 0.38;
  }

  public triggerMuzzleFlash(): void {
    this.muzzleTimer = 0.055;
    this.shootRecoil = 1.0;
    this.muzzleFlash.visible = true;
  }

  public updateAnimation(
    dt: number,
    worldFeetPos: THREE.Vector3,
    yaw: number,
    horizontalSpeed: number,
    crouched: boolean,
    isDead: boolean,
    isAiming = false,
    isReloading = false
  ): void {
    // Compute true world horizontal displacement so foot stride matches ground speed 1:1
    let stepDist = horizontalSpeed * dt;
    if (this.hasPrevPos) {
      const dx = worldFeetPos.x - this.prevWorldPos.x;
      const dz = worldFeetPos.z - this.prevWorldPos.z;
      const measured = Math.hypot(dx, dz);
      if (measured < 3.0) {
        stepDist = Math.max(measured, horizontalSpeed * dt * 0.65);
      }
    }
    this.prevWorldPos.copy(worldFeetPos);
    this.hasPrevPos = true;

    this.root.position.copy(worldFeetPos);
    this.root.rotation.y = yaw;
    this.idleBreathTime += dt;

    if (this.allyMarker) {
      this.allyMarker.visible = !isDead;
      this.allyMarker.rotation.y += dt * 2.2;
      this.allyMarker.position.y = crouched ? 1.66 : 2.04;
    }

    this.flinchAmount = THREE.MathUtils.damp(this.flinchAmount, 0, 12.0, dt);
    this.shootRecoil = THREE.MathUtils.damp(this.shootRecoil, 0, 18.0, dt);
    this.currentCrouchBlend = THREE.MathUtils.damp(
      this.currentCrouchBlend,
      crouched ? 1 : 0,
      11.0,
      dt
    );
    this.deathBlend = THREE.MathUtils.damp(this.deathBlend, isDead ? 1 : 0, 8.5, dt);

    const targetLoco = THREE.MathUtils.clamp(horizontalSpeed / 3.4, 0, 1);
    const targetSprint = horizontalSpeed > 4.2 && !isAiming && !isReloading ? 1 : 0;
    this.locoBlend = THREE.MathUtils.damp(this.locoBlend, targetLoco, 10.0, dt);
    this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, targetSprint, 8.5, dt);
    this.aimBlend = THREE.MathUtils.damp(
      this.aimBlend,
      isAiming && !isReloading ? 1 : 0.35,
      10.0,
      dt
    );
    this.reloadBlend = THREE.MathUtils.damp(this.reloadBlend, isReloading ? 1 : 0, 9.0, dt);
    if (isReloading) {
      this.reloadPhase = (this.reloadPhase + dt * 2.8) % (Math.PI * 2);
    } else {
      this.reloadPhase = 0;
    }

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) this.muzzleFlash.visible = false;
    }

    // Full articulated ragdoll-style collapse when KIA
    if (isDead || this.deathBlend > 0.02) {
      const d = this.deathBlend;
      this.model.rotation.x = -d * (Math.PI * 0.47);
      this.model.position.y = -d * 0.74;
      if (this.leftLeg) this.leftLeg.rotation.set(0.25 * d, 0, -0.14 * d);
      if (this.leftShin) this.leftShin.rotation.set(-0.42 * d, 0, 0);
      if (this.rightLeg) this.rightLeg.rotation.set(-0.18 * d, 0, 0.16 * d);
      if (this.rightShin) this.rightShin.rotation.set(-0.28 * d, 0, 0);
      if (this.leftArm) this.leftArm.rotation.set(-0.35 * d, 0, -0.55 * d);
      if (this.rightArm) this.rightArm.rotation.set(-0.25 * d, 0, 0.45 * d);
      return;
    }

    this.model.rotation.x = 0;
    this.model.position.y = 0;

    // Stride length scales naturally with crouch / walk / sprint
    const strideLength = THREE.MathUtils.lerp(0.76, 1.08, this.sprintBlend) * (1 - this.currentCrouchBlend * 0.28);
    if (stepDist > 0.0005) {
      this.stridePhase = (this.stridePhase + (stepDist / strideLength) * Math.PI * 2) % (Math.PI * 2);
    }

    const sinP = Math.sin(this.stridePhase);
    const cosP = Math.cos(this.stridePhase);
    const hipAmp = THREE.MathUtils.lerp(0.52, 0.82, this.sprintBlend) * this.locoBlend;
    const bounce = Math.abs(cosP) * 0.042 * this.locoBlend;
    const breath = Math.sin(this.idleBreathTime * 2.1) * 0.014 * (1 - this.locoBlend * 0.6);

    // 1. Pelvis vertical dip & subtle lateral weight transfer
    if (this.pelvis) {
      this.pelvis.position.y = 0.94 - this.currentCrouchBlend * 0.32 + bounce;
      this.pelvis.position.x = sinP * 0.018 * this.locoBlend;
      this.pelvis.rotation.y = -sinP * 0.06 * this.locoBlend;
    }

    // 2. Torso counter-twist, tactical forward lean, recoil & flinch
    if (this.torso) {
      const leanX =
        0.08 +
        this.currentCrouchBlend * 0.26 +
        this.sprintBlend * 0.18 -
        this.flinchAmount * 0.85 -
        this.shootRecoil * 0.08;
      this.torso.rotation.x = leanX + breath;
      this.torso.rotation.y = sinP * 0.08 * this.locoBlend - this.aimBlend * 0.16;
      this.torso.rotation.z = cosP * 0.025 * this.locoBlend;
    }

    // 3. Head stays level on target while torso leans
    if (this.head) {
      this.head.rotation.x =
        -0.06 -
        this.currentCrouchBlend * 0.18 -
        this.sprintBlend * 0.12 +
        this.flinchAmount * 0.55;
      this.head.rotation.y = this.aimBlend * 0.16 + Math.sin(this.idleBreathTime * 0.7) * 0.04 * (1 - this.aimBlend);
    }

    // 4. Articulated Thigh + Knee + Ankle Gait (negative rotation.x on Shin bends knee backward!)
    const crouchThigh = 0.68 * this.currentCrouchBlend;
    const crouchKnee = -1.18 * this.currentCrouchBlend;

    const leftHipPitch = sinP * hipAmp + crouchThigh;
    const rightHipPitch = -sinP * hipAmp + crouchThigh;
    // Knee flexes during forward swing recovery (cosP > 0 for left, cosP < 0 for right)
    const leftKneeFlex = -Math.max(0, cosP) * 0.82 * this.locoBlend + crouchKnee;
    const rightKneeFlex = -Math.max(0, -cosP) * 0.82 * this.locoBlend + crouchKnee;

    if (this.leftLeg) {
      this.leftLeg.rotation.set(leftHipPitch, 0, -0.03);
    }
    if (this.leftShin) {
      this.leftShin.rotation.set(leftKneeFlex, 0, 0);
    }
    if (this.rightLeg) {
      this.rightLeg.rotation.set(rightHipPitch, 0, 0.03);
    }
    if (this.rightShin) {
      this.rightShin.rotation.set(rightKneeFlex, 0, 0);
    }

    // 5. Two-Handed Tactical Weapon Ready / Aim / Sprint / Reload Arm Choreography
    // Note: ForeArm geometry already extends forward along -Z from elbow!
    const aimShoulderR = THREE.MathUtils.lerp(-0.18, -0.46, this.aimBlend);
    const sprintAcross = this.sprintBlend * 0.38;
    const recoilPitch = this.shootRecoil * 0.16;

    if (this.rightArm) {
      this.rightArm.rotation.set(
        aimShoulderR + recoilPitch + this.flinchAmount * 0.35 - this.sprintBlend * 0.15,
        sprintAcross,
        -0.08
      );
    }
    if (this.rightForeArm) {
      this.rightForeArm.rotation.set(
        0.18 * this.aimBlend + recoilPitch * 0.5,
        0.12 + sprintAcross * 0.5,
        0
      );
    }

    if (this.leftArm && this.leftForeArm) {
      if (this.reloadBlend > 0.05) {
        // Left hand drops to chest rig mag pouch and inserts fresh magazine into receiver!
        const magReach = Math.sin(this.reloadPhase);
        this.leftArm.rotation.set(
          -0.38 + magReach * 0.28,
          -0.42 - magReach * 0.12,
          0.22
        );
        this.leftForeArm.rotation.set(
          0.35 + magReach * 0.25,
          -0.45,
          0.18
        );
      } else {
        // Left support hand reaches across chest to grip rifle handguard!
        this.leftArm.rotation.set(
          THREE.MathUtils.lerp(-0.36, -0.58, this.aimBlend) + recoilPitch - sinP * 0.08 * this.sprintBlend,
          -0.52 + sprintAcross * 0.35,
          0.18
        );
        this.leftForeArm.rotation.set(
          0.22 * this.aimBlend,
          -0.36,
          0.12
        );
      }
    }

    this.muzzleFlash.position.set(
      0.14,
      (crouched ? 1.04 : 1.38) + this.aimBlend * 0.06,
      -0.88
    );
  }

  public intersectRay(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxDist: number,
    crouched: boolean
  ): OperatorRayHit | null {
    const base = this.root.position;
    const crouchShift = crouched ? -0.32 : 0;

    const headCenter = new THREE.Vector3(base.x, base.y + 1.62 + crouchShift, base.z);
    const headHitDist = intersectRaySphere(rayOrigin, rayDir, headCenter, 0.195);
    if (headHitDist !== null && headHitDist <= maxDist) {
      return {
        distance: headHitDist,
        point: rayOrigin.clone().addScaledVector(rayDir, headHitDist),
        region: 'HEAD',
      };
    }

    const torsoHitDist = intersectRayVerticalCylinder(
      rayOrigin,
      rayDir,
      base.x,
      base.z,
      base.y + 0.88 + crouchShift * 0.6,
      base.y + 1.47 + crouchShift,
      0.275
    );
    if (torsoHitDist !== null && torsoHitDist <= maxDist) {
      return {
        distance: torsoHitDist,
        point: rayOrigin.clone().addScaledVector(rayDir, torsoHitDist),
        region: 'TORSO',
      };
    }

    const limbHitDist = intersectRayVerticalCylinder(
      rayOrigin,
      rayDir,
      base.x,
      base.z,
      base.y + 0.02,
      base.y + 0.88 + crouchShift * 0.6,
      0.255
    );
    if (limbHitDist !== null && limbHitDist <= maxDist) {
      return {
        distance: limbHitDist,
        point: rayOrigin.clone().addScaledVector(rayDir, limbHitDist),
        region: 'LIMB',
      };
    }

    return null;
  }
}

function intersectRaySphere(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  center: THREE.Vector3,
  radius: number
): number | null {
  const ocX = origin.x - center.x;
  const ocY = origin.y - center.y;
  const ocZ = origin.z - center.z;
  const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

function intersectRayVerticalCylinder(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  cx: number,
  cz: number,
  yMin: number,
  yMax: number,
  radius: number
): number | null {
  const dx = dir.x;
  const dz = dir.z;
  const ox = origin.x - cx;
  const oz = origin.z - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-6) return null;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return null;
  const y = origin.y + dir.y * t;
  return y >= yMin && y <= yMax ? t : null;
}
