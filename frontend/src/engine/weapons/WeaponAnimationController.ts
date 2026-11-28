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
    rightGripPos: new THREE.Vector3(0.004, -0.058, 0.078),
    rightGripRot: new THREE.Euler(0.22, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.014, -0.012, -0.215),
    leftForegripRot: new THREE.Euler(0.08, 0.22, 0.54),
  },
  ak47_kalashnikov: {
    rightGripPos: new THREE.Vector3(0.004, -0.058, 0.078),
    rightGripRot: new THREE.Euler(0.24, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.014, -0.012, -0.2),
    leftForegripRot: new THREE.Euler(0.08, 0.22, 0.56),
  },
  m4a1_tactical: {
    rightGripPos: new THREE.Vector3(0.004, -0.06, 0.07),
    rightGripRot: new THREE.Euler(0.22, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.012, -0.018, -0.215),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.5),
  },
  m249_saw: {
    rightGripPos: new THREE.Vector3(0.005, -0.062, 0.082),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.02, -0.016, -0.24),
    leftForegripRot: new THREE.Euler(0.1, 0.24, 0.54),
  },
  pkm_mg: {
    rightGripPos: new THREE.Vector3(0.005, -0.06, 0.09),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.018, -0.014, -0.225),
    leftForegripRot: new THREE.Euler(0.1, 0.24, 0.54),
  },
  mp7_pdw: {
    rightGripPos: new THREE.Vector3(0.004, -0.054, 0.024),
    rightGripRot: new THREE.Euler(0.14, 0.04, -0.05),
    leftForegripPos: new THREE.Vector3(-0.01, -0.046, -0.135),
    leftForegripRot: new THREE.Euler(0.08, 0.18, 0.34),
  },
  awm_sniper: {
    rightGripPos: new THREE.Vector3(0.005, -0.06, 0.088),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.05),
    leftForegripPos: new THREE.Vector3(-0.012, -0.018, -0.228),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.52),
  },
  svd_marksman: {
    rightGripPos: new THREE.Vector3(0.005, -0.06, 0.108),
    rightGripRot: new THREE.Euler(0.19, 0.04, -0.05),
    leftForegripPos: new THREE.Vector3(-0.012, -0.014, -0.24),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.54),
  },
  m1014_shotgun: {
    rightGripPos: new THREE.Vector3(0.004, -0.06, 0.1),
    rightGripRot: new THREE.Euler(0.22, 0.04, -0.05),
    leftForegripPos: new THREE.Vector3(-0.012, -0.01, -0.222),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.52),
  },
  usp45_pistol: {
    rightGripPos: new THREE.Vector3(0.004, -0.05, 0.03),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.04),
    leftForegripPos: new THREE.Vector3(-0.016, -0.054, 0.02),
    leftForegripRot: new THREE.Euler(0.2, 0.26, 0.18),
  },
  glock19_pistol: {
    rightGripPos: new THREE.Vector3(0.004, -0.048, 0.03),
    rightGripRot: new THREE.Euler(0.22, 0.04, -0.04),
    leftForegripPos: new THREE.Vector3(-0.015, -0.052, 0.02),
    leftForegripRot: new THREE.Euler(0.22, 0.26, 0.18),
  },
  rpg7_launcher: {
    rightGripPos: new THREE.Vector3(0.004, -0.054, -0.14),
    rightGripRot: new THREE.Euler(0.18, 0.04, -0.05),
    leftForegripPos: new THREE.Vector3(-0.01, -0.054, 0.042),
    leftForegripRot: new THREE.Euler(0.15, 0.2, 0.28),
  },
  m79_launcher: {
    rightGripPos: new THREE.Vector3(0.004, -0.058, 0.09),
    rightGripRot: new THREE.Euler(0.24, 0.04, -0.05),
    leftForegripPos: new THREE.Vector3(-0.012, -0.014, -0.158),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.5),
  },
  drone_bomber: {
    rightGripPos: new THREE.Vector3(0.082, -0.028, 0.055),
    rightGripRot: new THREE.Euler(0.16, -0.1, -0.18),
    leftForegripPos: new THREE.Vector3(-0.082, -0.028, 0.055),
    leftForegripRot: new THREE.Euler(0.16, 0.1, 0.18),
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

    const weaponRotation = new THREE.Euler(
      this.recoilKickPitch + extraPitch,
      extraYaw,
      extraRoll + this.recoilKickRoll - this.swayPos.x * 1.35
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
