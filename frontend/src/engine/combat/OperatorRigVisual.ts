import * as THREE from 'three';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { FactionId, HitboxRegion, SoldierRole, TeamId, WeaponId } from '../../contracts/game.contracts';

export interface OperatorRayHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly region: HitboxRegion;
}

// Scales the 1.69m base GLB rig to 1.81m total height (~1.69m eye level) so bots stand exact eye-to-eye with the player
const SOLDIER_HEIGHT_SCALE = 1.07;

const SHARED_MUZZLE_GEO = new THREE.SphereGeometry(0.1, 8, 8);
const SHARED_MUZZLE_MAT = new THREE.MeshBasicMaterial({ color: 0xffc864 });
const SHARED_ALLY_MARKER_GEO = new THREE.OctahedronGeometry(0.048, 0);
const SHARED_ALLY_MARKER_MAT = new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  transparent: true,
  opacity: 0.78,
});

function evaluateHumanLegGait(
  phase: number,
  hipAmp: number,
  sprintBlend: number,
  combatWalkBlend: number,
  locoBlend: number
): { hipPitch: number; kneeFlex: number; hipRoll: number } {
  const s1 = Math.sin(phase);
  const s2 = Math.sin(phase * 2 - 0.35);
  const hipBias = (0.075 * sprintBlend + 0.055 * combatWalkBlend) * locoBlend;
  const hipPitch = (s1 * 0.94 + s2 * 0.11) * hipAmp + hipBias;

  // Double-peak realistic human knee flexion:
  // 1) Swing fold peaks right after toe-off / mid-swing so the boot clears terrain cleanly
  const swingWave = Math.max(0, Math.cos(phase - 0.14));
  const swingKnee =
    Math.pow(swingWave, 1.32) * THREE.MathUtils.lerp(0.94, 1.42, sprintBlend) * locoBlend;

  // 2) Heel-strike weight-acceptance cushion prevents stiff peg-leg vaulting
  const cushionWave = Math.max(0, Math.sin(phase - 0.2));
  const stanceCushion =
    Math.pow(cushionWave, 2.8) * THREE.MathUtils.lerp(0.19, 0.3, combatWalkBlend) * locoBlend;

  // 3) Combat tactical glide keeps slight athletic knee bend while aiming on the move
  const combatBend = 0.11 * combatWalkBlend * locoBlend;

  const kneeFlex = -(swingKnee + stanceCushion + combatBend);
  // Subtle natural abduction/adduction alignment during swing
  const hipRoll = Math.cos(phase) * 0.028 * locoBlend;

  return { hipPitch, kneeFlex, hipRoll };
}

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
  private readonly allyMarker: THREE.Mesh;
  private isFriendlyMarkerEnabled: boolean;
  private readonly origMaterials = new Map<THREE.Mesh, THREE.Material>();
  private readonly weaponAttachmentRoot = new THREE.Group();
  private readonly equippedWeaponMeshes = new Map<WeaponId, THREE.Group>();
  private currentRemoteWeaponId: WeaponId | null = null;
  private hasClonedBlastMats = false;
  private animThrottleCounter = Math.floor(Math.random() * 4);
  private muzzleTimer = 0;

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
  private deathSettledSec = 0;
  private currentCrouchBlend = 0;
  private seatBlend = 0;
  private flinchSideSign = Math.random() > 0.5 ? 1 : -1;
  private readonly deathYawVar = (Math.random() - 0.5) * 0.42;

  // Explosive Heavy-Ordnance Ragdoll Launch State
  private isExplodedDeath = false;
  public readonly blastOffset = new THREE.Vector3();
  private readonly blastVel = new THREE.Vector3();
  private readonly blastSpin = new THREE.Vector3();

  public constructor(
    assets: AssetRegistry,
    team: TeamId,
    isFriendlyToLocal = false,
    role: SoldierRole = 'RIFLEMAN'
  ) {
    this.role = role;
    const faction: FactionId = team === 'TATMADAW' ? 'TATMADAW' : 'EAO';
    this.model = assets.cloneSoldierRoleModel(faction, role);
    this.model.scale.setScalar(SOLDIER_HEIGHT_SCALE);

    this.model.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        this.origMaterials.set(obj, obj.material);
      }
    });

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

    this.muzzleFlash = new THREE.Mesh(SHARED_MUZZLE_GEO, SHARED_MUZZLE_MAT);
    this.muzzleFlash.position.set(
      0.16 * SOLDIER_HEIGHT_SCALE,
      1.36 * SOLDIER_HEIGHT_SCALE,
      -0.88 * SOLDIER_HEIGHT_SCALE
    );
    this.muzzleFlash.visible = false;
    this.root.add(this.model, this.muzzleFlash);

    this.weaponAttachmentRoot.position.set(0.02, -0.22, -0.14);
    this.weaponAttachmentRoot.rotation.set(Math.PI * 0.42, 0, 0);
    if (this.rightForeArm) {
      this.rightForeArm.add(this.weaponAttachmentRoot);
    } else {
      this.model.add(this.weaponAttachmentRoot);
    }

    this.isFriendlyMarkerEnabled = isFriendlyToLocal;
    this.allyMarker = new THREE.Mesh(SHARED_ALLY_MARKER_GEO, SHARED_ALLY_MARKER_MAT);
    this.allyMarker.position.set(0, 2.02 * SOLDIER_HEIGHT_SCALE, 0);
    this.allyMarker.visible = isFriendlyToLocal;
    this.root.add(this.allyMarker);
  }

  public setAllyStatus(isFriendlyToLocal: boolean): void {
    this.isFriendlyMarkerEnabled = isFriendlyToLocal;
    this.allyMarker.visible = isFriendlyToLocal;
  }

  public equipWeaponVisual(weaponId: WeaponId, assets: AssetRegistry): void {
    if (this.currentRemoteWeaponId === weaponId) return;
    this.currentRemoteWeaponId = weaponId;
    for (const [id, meshGroup] of this.equippedWeaponMeshes) {
      meshGroup.visible = id === weaponId;
    }
    if (this.equippedWeaponMeshes.has(weaponId)) return;
    try {
      const cloned = assets.cloneWeaponModel(weaponId);
      cloned.scale.setScalar(0.82);
      cloned.visible = true;
      this.weaponAttachmentRoot.add(cloned);
      this.equippedWeaponMeshes.set(weaponId, cloned);
    } catch {
      // Skip if minimal test AssetRegistry has no loaded GLBs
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
    this.flinchSideSign = Math.random() > 0.5 ? 1 : -1;
  }

  public triggerMuzzleFlash(): void {
    this.muzzleTimer = 0.055;
    this.shootRecoil = 1.0;
    this.muzzleFlash.visible = true;
  }

  /**
   * Launches the 3D human body violently away from an RPG-7, M79, Drone Bomb, or Vehicle Explosion!
   */
  public triggerExplosiveBlast(blastOrigin: THREE.Vector3): void {
    this.isExplodedDeath = true;
    this.blastOffset.set(0, 0, 0);
    const dir = this.root.position.clone().sub(blastOrigin);
    dir.y = 0;
    if (dir.lengthSq() < 0.01) {
      dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    }
    dir.normalize();
    const horizImpulse = 9.5 + Math.random() * 5.5;
    const upImpulse = 6.8 + Math.random() * 3.8;
    this.blastVel.set(dir.x * horizImpulse, upImpulse, dir.z * horizImpulse);
    this.blastSpin.set(
      (Math.random() > 0.5 ? 1 : -1) * (5.5 + Math.random() * 4.0),
      (Math.random() - 0.5) * 6.0,
      (Math.random() - 0.5) * 5.0
    );

    // Lazily clone & char uniform materials ONLY when blasted (keeps shared GPU materials intact for all living soldiers!)
    if (!this.hasClonedBlastMats) {
      this.hasClonedBlastMats = true;
      for (const [mesh, origMat] of this.origMaterials) {
        if (origMat instanceof THREE.MeshStandardMaterial) {
          const charred = origMat.clone();
          charred.color.multiplyScalar(0.42);
          mesh.material = charred;
        }
      }
    }
  }

  public resetAfterRespawn(): void {
    this.deathSettledSec = 0;
    this.deathBlend = 0;
    this.flinchAmount = 0;
    this.shootRecoil = 0;
    this.locoBlend = 0;
    this.hasPrevPos = false;
    this.isExplodedDeath = false;
    this.blastOffset.set(0, 0, 0);
    this.blastVel.set(0, 0, 0);
    this.blastSpin.set(0, 0, 0);
    this.model.rotation.set(0, 0, 0);
    this.model.position.set(0, 0, 0);
    this.allyMarker.visible = this.isFriendlyMarkerEnabled;
    if (this.hasClonedBlastMats) {
      for (const [mesh, origMat] of this.origMaterials) {
        if (mesh.material !== origMat && mesh.material instanceof THREE.Material) {
          mesh.material.dispose();
        }
        mesh.material = origMat;
      }
      this.hasClonedBlastMats = false;
    }
  }

  public updateAnimation(
    dt: number,
    worldFeetPos: THREE.Vector3,
    yaw: number,
    horizontalSpeed: number,
    crouched: boolean,
    isDead: boolean,
    isAiming = false,
    isReloading = false,
    distToCamSq?: number,
    isSeated = false
  ): void {
    if (!isDead && this.isExplodedDeath) {
      this.resetAfterRespawn();
    }
    if (!isDead) {
      this.deathSettledSec = 0;
      // Distance-based bone animation throttling for silky 60 FPS in 50v50 battles!
      if (distToCamSq !== undefined && distToCamSq > 2700) {
        this.animThrottleCounter = (this.animThrottleCounter + 1) & 3;
        const skipFrame =
          distToCamSq > 9000
            ? this.animThrottleCounter !== 0
            : (this.animThrottleCounter & 1) !== 0;
        if (skipFrame) {
          this.root.position.copy(worldFeetPos);
          this.root.rotation.y = yaw;
          if (this.muzzleTimer > 0) {
            this.muzzleTimer -= dt;
            if (this.muzzleTimer <= 0) this.muzzleFlash.visible = false;
          }
          return;
        }
      }
    } else {
      this.deathSettledSec += dt;
      // Once permanent KIA corpse or blast ragdoll has settled on terrain, freeze bone math for 60 FPS!
      if (this.deathSettledSec > 2.4) {
        if (this.allyMarker) this.allyMarker.visible = false;
        this.muzzleFlash.visible = false;
        return;
      }
    }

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

    if (this.isFriendlyMarkerEnabled) {
      this.allyMarker.visible = !isDead;
      this.allyMarker.rotation.y += dt * 2.2;
      this.allyMarker.position.y = crouched ? 1.66 : 2.04;
    } else {
      this.allyMarker.visible = false;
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
    this.seatBlend = isSeated ? 1 : THREE.MathUtils.damp(this.seatBlend, 0, 9.5, dt);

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

    // Explosive Ragdoll Flight OR Natural Two-Stage Knee-Buckle Collapse when KIA
    if (isDead || this.deathBlend > 0.02) {
      if (this.isExplodedDeath) {
        this.blastVel.y -= 21.0 * dt;
        this.blastOffset.addScaledVector(this.blastVel, dt);
        if (this.blastOffset.y <= 0.12 && this.blastVel.y < 0) {
          this.blastOffset.y = 0.12;
          this.blastVel.y = Math.abs(this.blastVel.y) * 0.25;
          this.blastVel.x *= 0.52;
          this.blastVel.z *= 0.52;
          this.blastSpin.multiplyScalar(0.45);
        }
        this.root.position.add(this.blastOffset);
        if (this.blastOffset.y > 0.16) {
          this.model.rotation.x += this.blastSpin.x * dt;
          this.model.rotation.y += this.blastSpin.y * dt;
          this.model.rotation.z += this.blastSpin.z * dt;
        } else {
          this.model.rotation.x = THREE.MathUtils.damp(this.model.rotation.x, -Math.PI * 0.48, 8, dt);
        }
        // Flail articulated limbs outward during blast shockwave flight
        const d = this.deathBlend;
        if (this.leftLeg) this.leftLeg.rotation.set(0.45 * d, 0, -0.35 * d);
        if (this.leftShin) this.leftShin.rotation.set(-0.65 * d, 0, 0);
        if (this.rightLeg) this.rightLeg.rotation.set(-0.38 * d, 0, 0.35 * d);
        if (this.rightShin) this.rightShin.rotation.set(-0.55 * d, 0, 0);
        if (this.leftArm) this.leftArm.rotation.set(-0.85 * d, 0, -0.95 * d);
        if (this.rightArm) this.rightArm.rotation.set(-0.75 * d, 0, 0.85 * d);
        return;
      }

      const d = this.deathBlend;
      const buckle = THREE.MathUtils.smoothstep(d, 0.0, 0.48);
      const slump = THREE.MathUtils.smoothstep(d, 0.22, 1.0);
      this.model.rotation.set(-slump * (Math.PI * 0.47), this.deathYawVar * slump, this.deathYawVar * 0.28 * slump);
      this.model.position.set(0, -buckle * 0.22 - slump * 0.54, 0);
      if (this.torso) this.torso.rotation.set(0.24 * buckle - 0.12 * slump, this.deathYawVar * 0.4 * slump, 0);
      if (this.head) this.head.rotation.set(-0.22 * slump, this.deathYawVar * 0.6 * slump, 0.18 * slump);
      if (this.leftLeg) this.leftLeg.rotation.set(0.55 * buckle - 0.18 * slump, 0, -0.14 * slump);
      if (this.leftShin) this.leftShin.rotation.set(-0.92 * buckle + 0.38 * slump, 0, 0);
      if (this.rightLeg) this.rightLeg.rotation.set(0.35 * buckle - 0.34 * slump, 0, 0.16 * slump);
      if (this.rightShin) this.rightShin.rotation.set(-0.68 * buckle + 0.25 * slump, 0, 0);
      if (this.leftArm) this.leftArm.rotation.set(-0.42 * slump, -0.18 * slump, -0.64 * slump);
      if (this.rightArm) this.rightArm.rotation.set(-0.3 * slump, 0.16 * slump, 0.56 * slump);
      return;
    }

    this.model.rotation.set(0, 0, 0);
    this.model.position.set(0, 0, 0);

    // Smoothly blend Seated Vehicle Passenger Posture <-> Standing Disembark (no snapping!)
    if (this.seatBlend > 0.96) {
      this.locoBlend = 0;
      this.sprintBlend = 0;
      const breath = Math.sin(this.idleBreathTime * 1.85) * 0.012;
      const lookYaw = Math.sin(this.idleBreathTime * 0.52) * 0.16;
      if (this.pelvis) {
        this.pelvis.position.set(0, 0.52, 0.04);
        this.pelvis.rotation.set(0, 0, 0);
      }
      if (this.torso) {
        this.torso.rotation.set(0.06 + breath, 0, 0);
      }
      if (this.head) {
        this.head.rotation.set(0.02, lookYaw, 0);
      }
      if (this.leftLeg) this.leftLeg.rotation.set(1.28, 0.05, -0.04);
      if (this.leftShin) this.leftShin.rotation.set(-1.38, 0, 0);
      if (this.rightLeg) this.rightLeg.rotation.set(1.28, -0.05, 0.04);
      if (this.rightShin) this.rightShin.rotation.set(-1.38, 0, 0);
      if (this.rightArm) this.rightArm.rotation.set(-0.22, 0.24, -0.08);
      if (this.rightForeArm) this.rightForeArm.rotation.set(0.18, 0.16, 0);
      if (this.leftArm) this.leftArm.rotation.set(-0.32, -0.42, 0.14);
      if (this.leftForeArm) this.leftForeArm.rotation.set(0.32, -0.26, 0.12);
      return;
    }

    // Real-human stride length scales naturally between tactical walk (~1.38m full 2-step cycle) and sprint (~2.05m)
    const strideCycleMeters =
      THREE.MathUtils.lerp(1.36, 2.04, this.sprintBlend) * (1 - this.currentCrouchBlend * 0.26);
    if (stepDist > 0.0004) {
      this.stridePhase =
        (this.stridePhase + (stepDist / strideCycleMeters) * Math.PI * 2) % (Math.PI * 2);
    }

    const phaseL = this.stridePhase;
    const phaseR = (this.stridePhase + Math.PI) % (Math.PI * 2);
    const sinP = Math.sin(phaseL);
    const cosP = Math.cos(phaseL);
    const sin2P = Math.sin(phaseL * 2);
    const cos2P = Math.cos(phaseL * 2);

    const combatWalkBlend = this.aimBlend * this.locoBlend * (1 - this.sprintBlend);
    const hipAmp =
      THREE.MathUtils.lerp(0.46, 0.78, this.sprintBlend) *
      (1 - combatWalkBlend * 0.16) *
      this.locoBlend;

    // 1. Asymmetric Biomechanical Left & Right Leg Kinematics (Swing Fold + Heel-Strike Cushion)
    const leftLegGait = evaluateHumanLegGait(
      phaseL,
      hipAmp,
      this.sprintBlend,
      combatWalkBlend,
      this.locoBlend
    );
    const rightLegGait = evaluateHumanLegGait(
      phaseR,
      hipAmp,
      this.sprintBlend,
      combatWalkBlend,
      this.locoBlend
    );

    const crouchThigh = 0.66 * this.currentCrouchBlend;
    const crouchKnee = -1.16 * this.currentCrouchBlend;
    const idleWeightShift = Math.sin(this.idleBreathTime * 0.78) * (1 - this.locoBlend);
    const breath = Math.sin(this.idleBreathTime * 1.95) * 0.012 * (1 - this.locoBlend * 0.45);

    // 2. Grounded Pelvis Height, Lateral Weight Shift, Pelvic Roll & Counter-Yaw (Zero Foot Skating!)
    const maxSplayAngle = Math.max(Math.abs(leftLegGait.hipPitch), Math.abs(rightLegGait.hipPitch));
    const geometricStrideDrop = (1 - Math.cos(maxSplayAngle * 0.85)) * 0.44;
    const midStanceCrest = Math.abs(cosP) * (0.026 + 0.016 * this.sprintBlend) * this.locoBlend;
    const combatSink = 0.032 * combatWalkBlend;

    const pelvisYaw =
      -sinP * THREE.MathUtils.lerp(0.095, 0.155, this.sprintBlend) * this.locoBlend +
      idleWeightShift * 0.028;
    const pelvisRoll =
      Math.sin(phaseL - 0.35) * THREE.MathUtils.lerp(0.044, 0.062, this.sprintBlend) * this.locoBlend +
      idleWeightShift * 0.018;
    const pelvisLatShift =
      -Math.sin(phaseL - 0.42) * THREE.MathUtils.lerp(0.028, 0.02, this.sprintBlend) * this.locoBlend +
      idleWeightShift * 0.014;

    const sb = this.seatBlend;
    if (this.pelvis) {
      const standY =
        0.94 - this.currentCrouchBlend * 0.31 - geometricStrideDrop - combatSink + midStanceCrest;
      this.pelvis.position.y = THREE.MathUtils.lerp(standY, 0.52, sb);
      this.pelvis.position.x = pelvisLatShift * (1 - sb);
      this.pelvis.position.z = THREE.MathUtils.lerp(0, 0.04, sb);
      this.pelvis.rotation.set(
        0.025 * this.sprintBlend * this.locoBlend * (1 - sb),
        pelvisYaw * (1 - sb),
        pelvisRoll * (1 - sb)
      );
    }

    // 3. Athletic Torso Counter-Rotation, Forward Momentum Lean, Directional Flinch & Balance Roll
    const torsoLeanX =
      0.045 +
      0.075 * this.locoBlend +
      0.135 * this.sprintBlend +
      0.26 * this.currentCrouchBlend +
      cos2P * 0.018 * this.locoBlend -
      this.flinchAmount * 0.78 -
      this.shootRecoil * 0.065;
    const torsoCounterYaw =
      -pelvisYaw * THREE.MathUtils.lerp(1.12, 1.25, this.sprintBlend) -
      this.aimBlend * 0.16 +
      this.flinchAmount * 0.36 * this.flinchSideSign;
    const torsoCounterRoll =
      -pelvisRoll * 0.72 + this.aimBlend * 0.022 + this.flinchAmount * 0.22 * this.flinchSideSign;

    if (this.torso) {
      this.torso.rotation.set(
        THREE.MathUtils.lerp(torsoLeanX + breath, 0.06 + breath, sb),
        torsoCounterYaw * (1 - sb),
        torsoCounterRoll * (1 - sb)
      );
    }

    // 4. Human Vestibulo-Ocular Head Stabilization + Subtle Situational Scan / Cheek-Weld Tilt
    const idleScanYaw =
      Math.sin(this.idleBreathTime * 0.52) * 0.14 * (1 - this.aimBlend * 0.85) * (1 - this.sprintBlend * 0.5);
    if (this.head) {
      this.head.rotation.set(
        THREE.MathUtils.lerp(-torsoLeanX * 0.76 + this.flinchAmount * 0.48 - 0.02 * this.aimBlend, 0.02, sb),
        -(pelvisYaw + torsoCounterYaw) * 0.82 * (1 - sb) + idleScanYaw,
        -(pelvisRoll + torsoCounterRoll) * 0.78 * (1 - sb) + 0.055 * this.aimBlend * (1 - sb)
      );
    }

    // Apply Left & Right Leg Joints (blended smoothly into 90-degree vehicle seat during boarding/exiting)
    if (this.leftLeg) {
      this.leftLeg.rotation.set(
        THREE.MathUtils.lerp(leftLegGait.hipPitch + crouchThigh, 1.28, sb),
        THREE.MathUtils.lerp(0.04 * (1 - this.locoBlend), 0.05, sb),
        THREE.MathUtils.lerp(-0.028 - leftLegGait.hipRoll, -0.04, sb)
      );
    }
    if (this.leftShin) {
      this.leftShin.rotation.set(THREE.MathUtils.lerp(leftLegGait.kneeFlex + crouchKnee, -1.38, sb), 0, 0);
    }
    if (this.rightLeg) {
      this.rightLeg.rotation.set(
        THREE.MathUtils.lerp(rightLegGait.hipPitch + crouchThigh, 1.28, sb),
        THREE.MathUtils.lerp(-0.04 * (1 - this.locoBlend), -0.05, sb),
        THREE.MathUtils.lerp(0.028 + rightLegGait.hipRoll, 0.04, sb)
      );
    }
    if (this.rightShin) {
      this.rightShin.rotation.set(THREE.MathUtils.lerp(rightLegGait.kneeFlex + crouchKnee, -1.38, sb), 0, 0);
    }

    // 5. Natural Two-Handed Tactical Rifle Carry (Low-Ready Patrol -> High-Port Sprint -> Shouldered Aim -> Multi-Phase Reload)
    const armStepBounce = sin2P * (0.028 + 0.036 * this.sprintBlend) * this.locoBlend;
    const armCounterSwing = sinP * (0.045 + 0.095 * this.sprintBlend) * this.locoBlend;
    const recoilPitch = this.shootRecoil * 0.14;
    const reloadTilt = this.reloadBlend * Math.sin(this.reloadPhase * 0.5) * 0.16;

    // Low-ready patrol carries rifle slightly angled down (~-0.14), aiming brings buttstock cleanly up (~-0.46)
    const rightShoulderPitch =
      THREE.MathUtils.lerp(-0.14, -0.46, this.aimBlend) -
      0.16 * this.sprintBlend +
      armStepBounce +
      armCounterSwing * 0.55 +
      recoilPitch +
      reloadTilt +
      this.flinchAmount * 0.32 +
      breath * 0.8;
    const rightShoulderYaw =
      THREE.MathUtils.lerp(0.14, 0.04, this.aimBlend) +
      0.34 * this.sprintBlend -
      armCounterSwing * 0.35 +
      this.reloadBlend * 0.12;

    if (this.rightArm) {
      this.rightArm.rotation.set(
        THREE.MathUtils.lerp(rightShoulderPitch, -0.22, sb),
        THREE.MathUtils.lerp(rightShoulderYaw, 0.24, sb),
        THREE.MathUtils.lerp(-0.075, -0.08, sb)
      );
    }
    if (this.rightForeArm) {
      this.rightForeArm.rotation.set(
        THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(0.08, 0.22, this.aimBlend) +
            0.16 * this.sprintBlend +
            recoilPitch * 0.45 -
            armStepBounce * 0.6,
          0.18,
          sb
        ),
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.18, 0.1, this.aimBlend) + 0.24 * this.sprintBlend, 0.16, sb),
        0
      );
    }

    if (this.leftArm && this.leftForeArm) {
      const standLeftArmX =
        THREE.MathUtils.lerp(-0.32, -0.56, this.aimBlend) -
        0.1 * this.sprintBlend +
        armStepBounce -
        armCounterSwing * 0.45 +
        recoilPitch +
        breath * 0.8;
      const standLeftArmY = THREE.MathUtils.lerp(-0.46, -0.52, this.aimBlend) + 0.26 * this.sprintBlend;
      const standLeftForeX = THREE.MathUtils.lerp(0.12, 0.24, this.aimBlend) + 0.12 * this.sprintBlend;
      const standLeftForeY = THREE.MathUtils.lerp(-0.38, -0.34, this.aimBlend);

      const magReach = Math.sin(this.reloadPhase);
      const reloadArmX = -0.28 + magReach * 0.34;
      const reloadArmY = -0.38 - magReach * 0.18;
      const reloadForeX = 0.26 + Math.max(0, magReach) * 0.32;
      const reloadForeY = -0.46 + magReach * 0.14;

      const rb = this.reloadBlend;
      this.leftArm.rotation.set(
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(standLeftArmX, reloadArmX, rb), -0.32, sb),
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(standLeftArmY, reloadArmY, rb), -0.42, sb),
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.16, 0.22, rb), 0.14, sb)
      );
      this.leftForeArm.rotation.set(
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(standLeftForeX, reloadForeX, rb), 0.32, sb),
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(standLeftForeY, reloadForeY, rb), -0.26, sb),
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.1, 0.18, rb), 0.12, sb)
      );
    }

    this.muzzleFlash.position.set(0.14, (crouched ? 1.04 : 1.38) + this.aimBlend * 0.06, -0.88);
  }

  public intersectRay(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxDist: number,
    crouched: boolean
  ): OperatorRayHit | null {
    const base = this.root.position;
    const s = SOLDIER_HEIGHT_SCALE;
    const crouchShift = crouched ? -0.32 * s : 0;

    const headCenter = new THREE.Vector3(base.x, base.y + 1.62 * s + crouchShift, base.z);
    const headHitDist = intersectRaySphere(rayOrigin, rayDir, headCenter, 0.195 * s);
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
      base.y + 0.88 * s + crouchShift * 0.6,
      base.y + 1.47 * s + crouchShift,
      0.275 * s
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
      base.y + 0.88 * s + crouchShift * 0.6,
      0.255 * s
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
