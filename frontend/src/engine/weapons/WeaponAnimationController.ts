import * as THREE from 'three';
import type { WeaponConfig, WeaponId } from '../../contracts/game.contracts';
import {
  MagazineAnimationController,
  resolveWeaponAnimationProfile,
} from './MagazineAnimationController';

export interface HandGripAnchors {
  readonly rightGripPos: THREE.Vector3;
  readonly rightGripRot: THREE.Euler;
  readonly leftForegripPos: THREE.Vector3;
  readonly leftForegripRot: THREE.Euler;
}

export const WEAPON_HAND_ANCHORS: Record<WeaponId, HandGripAnchors> = {
  ma1_carbine: {
    rightGripPos: new THREE.Vector3(0.022, -0.056, 0.082),
    rightGripRot: new THREE.Euler(0.12, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.028, -0.012, -0.195),
    leftForegripRot: new THREE.Euler(0.04, -0.04, 0.05),
  },
  ak47_kalashnikov: {
    rightGripPos: new THREE.Vector3(0.022, -0.056, 0.082),
    rightGripRot: new THREE.Euler(0.14, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.028, -0.012, -0.185),
    leftForegripRot: new THREE.Euler(0.04, -0.04, 0.06),
  },
  type81_rifle: {
    rightGripPos: new THREE.Vector3(0.022, -0.056, 0.082),
    rightGripRot: new THREE.Euler(0.14, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.028, -0.012, -0.185),
    leftForegripRot: new THREE.Euler(0.04, -0.04, 0.06),
  },
  m4a1_tactical: {
    rightGripPos: new THREE.Vector3(0.022, -0.058, 0.072),
    rightGripRot: new THREE.Euler(0.12, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.027, -0.014, -0.195),
    leftForegripRot: new THREE.Euler(0.05, -0.04, 0.05),
  },
  scar_h_battle: {
    rightGripPos: new THREE.Vector3(0.022, -0.058, 0.072),
    rightGripRot: new THREE.Euler(0.12, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.028, -0.014, -0.195),
    leftForegripRot: new THREE.Euler(0.05, -0.04, 0.05),
  },
  m249_saw: {
    rightGripPos: new THREE.Vector3(0.024, -0.06, 0.086),
    rightGripRot: new THREE.Euler(0.1, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.034, -0.014, -0.22),
    leftForegripRot: new THREE.Euler(0.05, -0.05, 0.06),
  },
  pkm_mg: {
    rightGripPos: new THREE.Vector3(0.024, -0.058, 0.094),
    rightGripRot: new THREE.Euler(0.1, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.032, -0.012, -0.205),
    leftForegripRot: new THREE.Euler(0.05, -0.05, 0.06),
  },
  mp7_pdw: {
    rightGripPos: new THREE.Vector3(0.02, -0.052, 0.032),
    rightGripRot: new THREE.Euler(0.1, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.024, -0.038, -0.128),
    leftForegripRot: new THREE.Euler(0.08, -0.04, 0.02),
  },
  vector_kriss_smg: {
    rightGripPos: new THREE.Vector3(0.02, -0.052, 0.045),
    rightGripRot: new THREE.Euler(0.11, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.025, -0.034, -0.115),
    leftForegripRot: new THREE.Euler(0.08, -0.04, 0.03),
  },
  awm_sniper: {
    rightGripPos: new THREE.Vector3(0.023, -0.058, 0.092),
    rightGripRot: new THREE.Euler(0.1, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.027, -0.014, -0.208),
    leftForegripRot: new THREE.Euler(0.05, -0.04, 0.05),
  },
  svd_marksman: {
    rightGripPos: new THREE.Vector3(0.023, -0.058, 0.112),
    rightGripRot: new THREE.Euler(0.1, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.027, -0.012, -0.22),
    leftForegripRot: new THREE.Euler(0.05, -0.04, 0.05),
  },
  m1014_shotgun: {
    rightGripPos: new THREE.Vector3(0.022, -0.058, 0.104),
    rightGripRot: new THREE.Euler(0.12, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.028, -0.01, -0.204),
    leftForegripRot: new THREE.Euler(0.05, -0.04, 0.06),
  },
  spas12_shotgun: {
    rightGripPos: new THREE.Vector3(0.022, -0.056, 0.084),
    rightGripRot: new THREE.Euler(0.12, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.028, -0.012, -0.215),
    leftForegripRot: new THREE.Euler(0.05, -0.04, 0.06),
  },
  usp45_pistol: {
    rightGripPos: new THREE.Vector3(0.02, -0.048, 0.038),
    rightGripRot: new THREE.Euler(0.14, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.024, -0.048, 0.022),
    leftForegripRot: new THREE.Euler(0.14, -0.08, 0.06),
  },
  glock19_pistol: {
    rightGripPos: new THREE.Vector3(0.02, -0.046, 0.038),
    rightGripRot: new THREE.Euler(0.14, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.023, -0.046, 0.022),
    leftForegripRot: new THREE.Euler(0.14, -0.08, 0.06),
  },
  deagle_50_pistol: {
    rightGripPos: new THREE.Vector3(0.021, -0.05, 0.036),
    rightGripRot: new THREE.Euler(0.14, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.025, -0.05, 0.022),
    leftForegripRot: new THREE.Euler(0.14, -0.08, 0.06),
  },
  rpg7_launcher: {
    rightGripPos: new THREE.Vector3(0.022, -0.052, -0.132),
    rightGripRot: new THREE.Euler(0.1, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.024, -0.048, 0.044),
    leftForegripRot: new THREE.Euler(0.1, -0.05, 0.04),
  },
  carl_gustaf_at: {
    rightGripPos: new THREE.Vector3(0.022, -0.052, -0.132),
    rightGripRot: new THREE.Euler(0.1, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.024, -0.05, -0.26),
    leftForegripRot: new THREE.Euler(0.1, -0.05, 0.04),
  },
  stinger_manpads: {
    rightGripPos: new THREE.Vector3(0.022, -0.056, -0.115),
    rightGripRot: new THREE.Euler(0.12, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.024, -0.054, -0.27),
    leftForegripRot: new THREE.Euler(0.1, -0.05, 0.04),
  },
  m79_launcher: {
    rightGripPos: new THREE.Vector3(0.022, -0.056, 0.094),
    rightGripRot: new THREE.Euler(0.14, 0.0, 0.0),
    leftForegripPos: new THREE.Vector3(-0.026, -0.012, -0.148),
    leftForegripRot: new THREE.Euler(0.05, -0.04, 0.05),
  },
  drone_bomber: {
    rightGripPos: new THREE.Vector3(0.086, -0.028, 0.058),
    rightGripRot: new THREE.Euler(0.12, 0.04, -0.08),
    leftForegripPos: new THREE.Vector3(-0.086, -0.028, 0.058),
    leftForegripRot: new THREE.Euler(0.12, -0.04, 0.08),
  },
};

export interface WeaponAnimationInput {
  readonly dt: number;
  readonly config: WeaponConfig;
  readonly wantsAds: boolean;
  readonly isReloading: boolean;
  readonly reloadProgress: number;
  readonly shellCycleProgress: number;
  readonly isSprinting: boolean;
  readonly isInspecting: boolean;
  readonly inspectProgress: number;
  readonly switchPhase: 'NONE' | 'HOLSTER' | 'DRAW';
  readonly switchProgress: number;
  readonly actionProgress: number; // >0 during bolt-action sniper cycle or chamber action
  readonly mouseDx: number;
  readonly mouseDy: number;
  readonly bobOffset: THREE.Vector3;
  readonly ammoInMag: number;
  readonly adsLocalOffset: THREE.Vector3;
}

export interface WeaponAnimationOutput {
  readonly adsBlend: number;
  readonly weaponPosition: THREE.Vector3;
  readonly weaponRotation: THREE.Euler;
  readonly leftHandPos: THREE.Vector3;
  readonly leftHandRot: THREE.Euler;
  readonly rightHandPos: THREE.Vector3;
  readonly rightHandRot: THREE.Euler;
  readonly boltOffsetZ: number;
  readonly boltRotX: number;
  readonly boltRotZ: number;
  readonly triggerRotX: number;
  readonly magAttachedVisible: boolean;
  readonly magLocalOffset: THREE.Vector3;
  readonly magLocalEuler: THREE.Euler;
  readonly droppedMagVisible: boolean;
  readonly droppedMagLocalOffset: THREE.Vector3;
  readonly droppedMagLocalEuler: THREE.Euler;
  readonly shellVisible: boolean;
  readonly shellLocalPos: THREE.Vector3;
  readonly shellLocalEuler: THREE.Euler;
}

function smooth01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * AAA First-Person Weapon Animation Controller:
 * Drives Idle, Weapon Inspection [F], Magazine Removal, Magazine Insertion, Reload Transition,
 * Weapon Action (Bolt/Slide/Break), ADS, Shooting Recoil, Sprinting Port Carry, and 2-Stage Switching.
 */
export class WeaponAnimationController {
  public adsBlend = 0;
  public readonly magazineController = new MagazineAnimationController();

  private breathTime = 0;
  private sprintStrideTime = 0;
  private swayPos = new THREE.Vector2();
  private recoilKickZ = 0;
  private recoilKickPitch = 0;
  private recoilKickRoll = 0;
  private boltReciprocationZ = 0;
  private magSlapImpulseY = 0;

  public triggerShotImpulse(config: WeaponConfig): void {
    const profile = resolveWeaponAnimationProfile(config.id);
    const mult = profile === 'PISTOL_SLIDE' ? 1.2 : profile === 'LMG_BELT_BOX' ? 0.92 : 1.0;
    this.recoilKickZ = Math.min(0.115, this.recoilKickZ + config.recoilKickBack * mult);
    this.recoilKickPitch = Math.min(0.2, this.recoilKickPitch + config.recoilPitchDeg * 0.022 * mult);
    this.recoilKickRoll = (Math.random() - 0.5) * 0.045;
    this.boltReciprocationZ = profile === 'PISTOL_SLIDE' ? 0.042 : 0.058;
  }

  public step(inp: WeaponAnimationInput): WeaponAnimationOutput {
    const { dt, config } = inp;
    this.breathTime += dt;
    if (inp.isSprinting) {
      this.sprintStrideTime += dt * 9.5;
    }

    const canAds =
      inp.wantsAds &&
      !inp.isReloading &&
      !inp.isSprinting &&
      !inp.isInspecting &&
      inp.switchPhase === 'NONE' &&
      inp.actionProgress <= 0.05;
    this.adsBlend = THREE.MathUtils.damp(this.adsBlend, canAds ? 1 : 0, config.adsTransitionSpeed, dt);

    const swayScale = 1 - this.adsBlend * 0.85;
    this.swayPos.x = THREE.MathUtils.damp(
      this.swayPos.x,
      THREE.MathUtils.clamp(-inp.mouseDx * 0.00055 * swayScale, -0.028, 0.028),
      11.5,
      dt
    );
    this.swayPos.y = THREE.MathUtils.damp(
      this.swayPos.y,
      THREE.MathUtils.clamp(inp.mouseDy * 0.00055 * swayScale, -0.024, 0.024),
      11.5,
      dt
    );

    const breathX = Math.cos(this.breathTime * 1.45) * 0.0018 * swayScale;
    const breathY = Math.sin(this.breathTime * 2.9) * 0.0022 * swayScale;

    this.recoilKickZ = THREE.MathUtils.damp(this.recoilKickZ, 0, 15.5, dt);
    this.recoilKickPitch = THREE.MathUtils.damp(this.recoilKickPitch, 0, 14.5, dt);
    this.recoilKickRoll = THREE.MathUtils.damp(this.recoilKickRoll, 0, 16.0, dt);
    this.boltReciprocationZ = THREE.MathUtils.damp(this.boltReciprocationZ, 0, 25.0, dt);
    this.magSlapImpulseY = THREE.MathUtils.damp(this.magSlapImpulseY, 0, 16.0, dt);

    const anchors = WEAPON_HAND_ANCHORS[config.id];
    const leftHandPos = anchors.leftForegripPos.clone();
    const leftHandRot = anchors.leftForegripRot.clone();
    const rightHandPos = anchors.rightGripPos.clone();
    const rightHandRot = anchors.rightGripRot.clone();

    const profile = resolveWeaponAnimationProfile(config.id);
    const magPose = this.magazineController.evaluateReload(
      config.id,
      inp.isReloading,
      inp.reloadProgress,
      inp.ammoInMag,
      anchors.leftForegripPos,
      anchors.leftForegripRot,
      inp.shellCycleProgress
    );
    if (magPose.magSeatImpulseY !== 0) {
      this.magSlapImpulseY = magPose.magSeatImpulseY;
    }
    if (magPose.leftHandTargetPos && magPose.leftHandTargetEuler) {
      leftHandPos.copy(magPose.leftHandTargetPos);
      leftHandRot.copy(magPose.leftHandTargetEuler);
    }

    let boltOffsetZ = this.boltReciprocationZ;
    let boltRotX = 0;
    let boltRotZ = 0;
    let extraRoll = magPose.receiverRollRad;
    let extraPitch = magPose.receiverPitchRad;
    let extraYaw = 0;
    let extraOffsetX = 0;
    let extraOffsetY = magPose.receiverDropY;
    let extraOffsetZ = 0;

    // Pistols lock slide back when magazine is empty!
    if (profile === 'PISTOL_SLIDE' && inp.ammoInMag <= 0 && (!inp.isReloading || inp.reloadProgress < 0.78)) {
      boltOffsetZ = Math.max(boltOffsetZ, 0.038);
    }

    // Reload Transition & Weapon Action Phase (p = 0.66..1.0): Charging handle / Slide release / Break-barrel close
    if (inp.isReloading) {
      const p = inp.reloadProgress;
      if (profile === 'LAUNCHER_BREAK') {
        boltRotX = -Math.sin(p * Math.PI) * 0.54;
      } else if (profile !== 'LAUNCHER_RPG' && profile !== 'SHOTGUN_TUBE' && p >= 0.66) {
        const boltGrabBase =
          profile === 'PISTOL_SLIDE'
            ? new THREE.Vector3(-0.012, 0.024, 0.018)
            : profile === 'ASSAULT_STANAG'
              ? new THREE.Vector3(-0.008, 0.038, 0.092)
              : profile === 'LMG_BELT_BOX'
                ? new THREE.Vector3(0.032, 0.022, -0.02)
                : new THREE.Vector3(0.026, 0.026, -0.025);

        if (p < 0.9) {
          const sub = (p - 0.66) / 0.24;
          const reach = smooth01(Math.min(1, sub * 2.4));
          const rackPull = Math.sin(sub * Math.PI) * (profile === 'PISTOL_SLIDE' ? 0.042 : 0.064);
          const boltTarget = boltGrabBase.clone().add(new THREE.Vector3(0, 0, rackPull));
          leftHandPos.lerp(boltTarget, reach);
          leftHandRot.set(-0.14, 0.2, -0.32);
          boltOffsetZ = rackPull;
          if (profile === 'SNIPER_BOLT') {
            boltRotZ = Math.sin(sub * Math.PI) * 0.65;
          }
        } else {
          const t = smooth01((p - 0.9) / 0.1);
          leftHandPos.copy(boltGrabBase).lerp(anchors.leftForegripPos, t);
        }
      } else if (profile === 'SHOTGUN_TUBE' && p >= 0.84) {
        // Final bolt-carrier release rack on M1014
        const sub = (p - 0.84) / 0.16;
        boltOffsetZ = Math.sin(sub * Math.PI) * 0.052;
      }
    }

    // Standalone Weapon Action State (e.g. AWM Bolt-Action Sniper Cycle after firing!)
    if (!inp.isReloading && inp.actionProgress > 0 && profile === 'SNIPER_BOLT') {
      const p = inp.actionProgress;
      if (p > 0.14 && p < 0.9) {
        const cyc = Math.sin(((p - 0.14) / 0.76) * Math.PI);
        const pullZ = cyc * 0.078;
        const knobPos = new THREE.Vector3(0.048, 0.014, 0.08 + pullZ);
        rightHandPos.lerp(knobPos, Math.min(1, cyc * 1.45));
        rightHandRot.x = 0.05 - cyc * 0.36;
        extraRoll -= cyc * 0.18;
        extraPitch += cyc * 0.06;
        boltOffsetZ = pullZ;
        boltRotZ = cyc * 0.68;
      }
    }

    // 3-Beat Interactive Weapon Inspection [F]: Left side receiver check -> Right side mag/bolt check -> Settle
    if (inp.isInspecting && !inp.isReloading && inp.switchPhase === 'NONE') {
      const ip = inp.inspectProgress;
      if (ip < 0.44) {
        const s = Math.sin((ip / 0.44) * Math.PI);
        extraRoll -= s * 0.64;
        extraYaw += s * 0.34;
        extraPitch += s * 0.16;
        extraOffsetX -= s * 0.045;
        extraOffsetY += s * 0.032;
        leftHandPos.lerp(
          new THREE.Vector3(anchors.leftForegripPos.x - 0.04, anchors.leftForegripPos.y - 0.05, anchors.leftForegripPos.z + 0.04),
          s * 0.65
        );
      } else if (ip < 0.88) {
        const s = Math.sin(((ip - 0.44) / 0.44) * Math.PI);
        extraRoll += s * 0.58;
        extraYaw -= s * 0.28;
        extraPitch += s * 0.22;
        extraOffsetX += s * 0.032;
        extraOffsetY += s * 0.025;
      }
    }

    // Sprinting Tactical High-Port Carry with Rhythmic Stride Cadence
    if (inp.isSprinting && !inp.wantsAds && !inp.isReloading && inp.switchPhase === 'NONE') {
      const strideSin = Math.sin(this.sprintStrideTime);
      const strideCos = Math.cos(this.sprintStrideTime * 0.5);
      extraOffsetX -= 0.052 + strideCos * 0.016;
      extraOffsetY -= 0.042 + Math.abs(strideSin) * 0.014;
      extraPitch -= 0.24 - strideSin * 0.04;
      extraYaw += 0.44 + strideCos * 0.05;
      extraRoll -= 0.16;
    }

    // 2-Stage Weapon Switching: Smooth Holster Drop ('HOLSTER') -> Mid-Swap -> Crisp Ready Draw ('DRAW')
    if (inp.switchPhase === 'HOLSTER') {
      const t = smooth01(inp.switchProgress);
      extraOffsetY -= t * 0.28;
      extraOffsetZ += t * 0.06;
      extraPitch -= t * 0.38;
      extraRoll += t * 0.22;
    } else if (inp.switchPhase === 'DRAW') {
      const t = 1 - smooth01(inp.switchProgress);
      extraOffsetY -= t * 0.28;
      extraOffsetZ += t * 0.05;
      extraPitch -= t * 0.34;
      extraRoll -= t * 0.18;
    }

    const hipPos = new THREE.Vector3(config.hipOffset[0], config.hipOffset[1], config.hipOffset[2]);
    const adsPos = new THREE.Vector3(inp.adsLocalOffset.x, inp.adsLocalOffset.y, -0.21);
    const basePos = hipPos.lerp(adsPos, this.adsBlend);

    const weaponPosition = new THREE.Vector3(
      basePos.x + this.swayPos.x + breathX + inp.bobOffset.x * 0.35 * swayScale + extraOffsetX,
      basePos.y +
        this.swayPos.y +
        breathY -
        inp.bobOffset.y * 0.35 * swayScale +
        this.magSlapImpulseY +
        extraOffsetY,
      basePos.z + this.recoilKickZ + extraOffsetZ
    );

    // Subtle AAA hip-carry angle so both left support arm and right trigger arm frame cleanly;
    // smoothly vanishes to 0.0 when aiming down sights (ADS) for dead-center reticle alignment.
    const hipWeight = 1 - this.adsBlend;
    const hipCarryYaw = 0.052 * hipWeight;
    const hipCarryRoll = -0.028 * hipWeight;

    const weaponRotation = new THREE.Euler(
      this.recoilKickPitch + extraPitch,
      extraYaw + hipCarryYaw,
      extraRoll + hipCarryRoll + this.recoilKickRoll - this.swayPos.x * 1.35
    );

    return {
      adsBlend: this.adsBlend,
      weaponPosition,
      weaponRotation,
      leftHandPos,
      leftHandRot,
      rightHandPos,
      rightHandRot,
      boltOffsetZ,
      boltRotX,
      boltRotZ,
      triggerRotX: 0.24 + this.boltReciprocationZ * 4.2,
      magAttachedVisible: magPose.magAttachedVisible,
      magLocalOffset: magPose.magLocalOffset,
      magLocalEuler: magPose.magLocalEuler,
      droppedMagVisible: magPose.droppedMagVisible,
      droppedMagLocalOffset: magPose.droppedMagLocalOffset,
      droppedMagLocalEuler: magPose.droppedMagLocalEuler,
      shellVisible: magPose.shellVisible,
      shellLocalPos: magPose.shellLocalPos,
      shellLocalEuler: magPose.shellLocalEuler,
    };
  }
}
