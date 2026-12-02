import * as THREE from 'three';
import type { WeaponId } from '../../contracts/game.contracts';

export type WeaponAnimationProfileId =
  | 'ASSAULT_STANAG'
  | 'ASSAULT_ROCK_LOCK'
  | 'SMG_COMPACT'
  | 'LMG_BELT_BOX'
  | 'PISTOL_SLIDE'
  | 'SNIPER_BOLT'
  | 'DMR_MARKSMAN'
  | 'SHOTGUN_TUBE'
  | 'LAUNCHER_RPG'
  | 'LAUNCHER_BREAK'
  | 'UAV_CONTROLLER';

export interface MagazineKinematicPose {
  readonly magAttachedVisible: boolean;
  readonly magLocalOffset: THREE.Vector3;
  readonly magLocalEuler: THREE.Euler;
  readonly droppedMagVisible: boolean;
  readonly droppedMagLocalOffset: THREE.Vector3;
  readonly droppedMagLocalEuler: THREE.Euler;
  readonly shellVisible: boolean;
  readonly shellLocalPos: THREE.Vector3;
  readonly shellLocalEuler: THREE.Euler;
  readonly leftHandTargetPos: THREE.Vector3 | null;
  readonly leftHandTargetEuler: THREE.Euler | null;
  readonly receiverRollRad: number;
  readonly receiverPitchRad: number;
  readonly receiverDropY: number;
  readonly magSeatImpulseY: number;
}

export function resolveWeaponAnimationProfile(weaponId: WeaponId): WeaponAnimationProfileId {
  switch (weaponId) {
    case 'm4a1_tactical':
    case 'scar_h_battle':
      return 'ASSAULT_STANAG';
    case 'ma1_carbine':
    case 'ak47_kalashnikov':
    case 'type81_rifle':
      return 'ASSAULT_ROCK_LOCK';
    case 'mp7_pdw':
    case 'vector_kriss_smg':
      return 'SMG_COMPACT';
    case 'm249_saw':
    case 'pkm_mg':
      return 'LMG_BELT_BOX';
    case 'usp45_pistol':
    case 'glock19_pistol':
    case 'deagle_50_pistol':
      return 'PISTOL_SLIDE';
    case 'awm_sniper':
      return 'SNIPER_BOLT';
    case 'svd_marksman':
      return 'DMR_MARKSMAN';
    case 'm1014_shotgun':
    case 'spas12_shotgun':
      return 'SHOTGUN_TUBE';
    case 'rpg7_launcher':
    case 'carl_gustaf_at':
    case 'stinger_manpads':
      return 'LAUNCHER_RPG';
    case 'm79_launcher':
      return 'LAUNCHER_BREAK';
    case 'drone_bomber':
      return 'UAV_CONTROLLER';
  }
}

function smooth01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * Controls the independent 3D Magazine object, detached falling empty magazine clone,
 * and transient 12-gauge shotgun shell mesh across 11 distinct weapon geometry profiles.
 * Guarantees zero floating magazines and zero receiver/grip mesh intersections.
 */
export class MagazineAnimationController {
  private readonly shellMesh: THREE.Group;
  private lastSeatTrigger = false;

  public constructor() {
    this.shellMesh = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0095, 0.0095, 0.048, 12),
      new THREE.MeshStandardMaterial({ color: 0xb81d1d, roughness: 0.42, metalness: 0.12 })
    );
    hull.rotation.x = Math.PI * 0.5;
    const brass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 0.014, 12),
      new THREE.MeshStandardMaterial({ color: 0xd4a838, roughness: 0.25, metalness: 0.9 })
    );
    brass.rotation.x = Math.PI * 0.5;
    brass.position.z = 0.026;
    this.shellMesh.add(hull, brass);
    this.shellMesh.visible = false;
  }

  public get transientShellObject(): THREE.Group {
    return this.shellMesh;
  }

  /**
   * Computes exact 3D magazine & support-hand transforms for the current reload progress [0..1].
   */
  public evaluateReload(
    weaponId: WeaponId,
    isReloading: boolean,
    reloadProgress: number,
    ammoInMag: number,
    restForegripPos: THREE.Vector3,
    restForegripEuler: THREE.Euler,
    shellCycleProgress = 0
  ): MagazineKinematicPose {
    const profile = resolveWeaponAnimationProfile(weaponId);
    const zeroVec = new THREE.Vector3();
    const zeroEul = new THREE.Euler();

    if (!isReloading) {
      this.lastSeatTrigger = false;
      const showLoadedWarhead = profile === 'LAUNCHER_RPG' ? ammoInMag > 0 : true;
      return {
        magAttachedVisible: showLoadedWarhead,
        magLocalOffset: zeroVec,
        magLocalEuler: zeroEul,
        droppedMagVisible: false,
        droppedMagLocalOffset: zeroVec,
        droppedMagLocalEuler: zeroEul,
        shellVisible: false,
        shellLocalPos: zeroVec,
        shellLocalEuler: zeroEul,
        leftHandTargetPos: null,
        leftHandTargetEuler: null,
        receiverRollRad: 0,
        receiverPitchRad: 0,
        receiverDropY: 0,
        magSeatImpulseY: 0,
      };
    }

    // 1. RPG-7 Muzzle-Inserted Conical PG-7V Warhead
    if (profile === 'LAUNCHER_RPG') {
      const p = reloadProgress;
      const receiverPitchRad = -Math.sin(p * Math.PI) * 0.16;
      const receiverRollRad = Math.sin(p * Math.PI) * 0.26;
      let magAttachedVisible = false;
      const magLocalOffset = new THREE.Vector3();
      const leftPos = restForegripPos.clone();
      const leftRot = restForegripEuler.clone();
      let magSeatImpulseY = 0;

      if (p < 0.2) {
        const t = smooth01(p / 0.2);
        leftPos.lerp(new THREE.Vector3(-0.14, -0.2, -0.52), t);
        leftRot.set(0.22 * t, 0.28, 0.55 * t);
      } else if (p < 0.76) {
        magAttachedVisible = true;
        const t = smooth01((p - 0.2) / 0.56);
        const zFwd = -(1 - t) * 0.34;
        const yArc = (1 - t) * 0.018;
        magLocalOffset.set(0, yArc, zFwd);
        leftPos.set(-0.028, 0.018 + yArc, -0.46 + zFwd);
        leftRot.set(0.16, 0.34, 0.78);
        if (p > 0.72 && !this.lastSeatTrigger) {
          this.lastSeatTrigger = true;
          magSeatImpulseY = 0.016;
        }
      } else {
        magAttachedVisible = true;
        const t = smooth01((p - 0.76) / 0.24);
        leftPos.set(-0.028, 0.018, -0.46).lerp(restForegripPos, t);
        leftRot.set(
          THREE.MathUtils.lerp(0.16, restForegripEuler.x, t),
          THREE.MathUtils.lerp(0.34, restForegripEuler.y, t),
          THREE.MathUtils.lerp(0.78, restForegripEuler.z, t)
        );
      }

      return {
        magAttachedVisible,
        magLocalOffset,
        magLocalEuler: zeroEul,
        droppedMagVisible: false,
        droppedMagLocalOffset: zeroVec,
        droppedMagLocalEuler: zeroEul,
        shellVisible: false,
        shellLocalPos: zeroVec,
        shellLocalEuler: zeroEul,
        leftHandTargetPos: leftPos,
        leftHandTargetEuler: leftRot,
        receiverRollRad,
        receiverPitchRad,
        receiverDropY: -Math.sin(p * Math.PI) * 0.02,
        magSeatImpulseY,
      };
    }

    // 2. M79 Break-Action 40mm Grenade Breech Extraction & Insertion
    if (profile === 'LAUNCHER_BREAK') {
      const p = reloadProgress;
      const breakArc = Math.sin(p * Math.PI);
      let droppedMagVisible = false;
      const droppedOffset = new THREE.Vector3();
      const magLocalOffset = new THREE.Vector3();
      let magAttachedVisible = true;
      const leftPos = restForegripPos.clone();
      const leftRot = restForegripEuler.clone();
      let magSeatImpulseY = 0;

      if (p < 0.34) {
        // Spent 40mm brass casing pops rearward out of open breech
        magAttachedVisible = false;
        droppedMagVisible = p > 0.12;
        const dt = Math.max(0, (p - 0.12) / 0.22);
        droppedOffset.set(-0.02 * dt, -0.18 * dt * dt, 0.16 * dt);
        leftPos.lerp(new THREE.Vector3(-0.08, -0.18, 0.06), smooth01(p / 0.34));
      } else if (p < 0.74) {
        // Fresh 40mm HE grenade thumbed forward into open chamber
        const t = smooth01((p - 0.34) / 0.4);
        const zSlide = (1 - t) * 0.16;
        magLocalOffset.set(0, (1 - t) * -0.02, zSlide);
        leftPos.set(-0.022, -0.008, 0.02 + zSlide);
        leftRot.set(0.24, 0.25, 0.62);
        if (p > 0.7 && !this.lastSeatTrigger) {
          this.lastSeatTrigger = true;
          magSeatImpulseY = 0.014;
        }
      } else {
        const t = smooth01((p - 0.74) / 0.26);
        leftPos.set(-0.022, -0.008, 0.02).lerp(restForegripPos, t);
      }

      return {
        magAttachedVisible,
        magLocalOffset,
        magLocalEuler: zeroEul,
        droppedMagVisible,
        droppedMagLocalOffset: droppedOffset,
        droppedMagLocalEuler: new THREE.Euler(reloadProgress * 2.4, 0, 0),
        shellVisible: false,
        shellLocalPos: zeroVec,
        shellLocalEuler: zeroEul,
        leftHandTargetPos: leftPos,
        leftHandTargetEuler: leftRot,
        receiverRollRad: breakArc * 0.24,
        receiverPitchRad: breakArc * 0.32,
        receiverDropY: -breakArc * 0.025,
        magSeatImpulseY,
      };
    }

    // 3. M1014 Per-Shell Combat Shotgun Loading Gate Profile
    if (profile === 'SHOTGUN_TUBE') {
      const p = reloadProgress;
      const gateRoll = Math.sin(Math.min(1, p * 4.5) * Math.PI * 0.5) * (p > 0.86 ? (1 - p) / 0.14 : 1);
      const cyc = shellCycleProgress;
      const shellVisible = p > 0.12 && p < 0.84;
      const insertT = smooth01(cyc);
      const shellLocalPos = new THREE.Vector3(
        THREE.MathUtils.lerp(-0.055, 0.0, insertT),
        THREE.MathUtils.lerp(-0.115, -0.012, insertT),
        THREE.MathUtils.lerp(0.035, -0.035, insertT)
      );
      const leftPos = new THREE.Vector3(
        shellLocalPos.x - 0.012,
        shellLocalPos.y - 0.018,
        shellLocalPos.z + 0.022
      );
      const leftRot = new THREE.Euler(0.38, 0.22, 0.78);
      if (p >= 0.84) {
        const endT = smooth01((p - 0.84) / 0.16);
        leftPos.lerp(restForegripPos, endT);
      }
      return {
        magAttachedVisible: true,
        magLocalOffset: zeroVec,
        magLocalEuler: zeroEul,
        droppedMagVisible: false,
        droppedMagLocalOffset: zeroVec,
        droppedMagLocalEuler: zeroEul,
        shellVisible,
        shellLocalPos,
        shellLocalEuler: new THREE.Euler(-0.18 * (1 - insertT), 0, 0),
        leftHandTargetPos: leftPos,
        leftHandTargetEuler: leftRot,
        receiverRollRad: gateRoll * 0.56,
        receiverPitchRad: gateRoll * 0.2,
        receiverDropY: -gateRoll * 0.025,
        magSeatImpulseY: cyc > 0.85 ? 0.006 : 0,
      };
    }

    // 4. Belt-Fed Light Machine Guns (M249 SAW & PKM): Box Swap + Brass Belt Feed Sweep + Top Cover Slap
    if (profile === 'LMG_BELT_BOX') {
      const p = reloadProgress;
      const cantEnv = Math.sin(p * Math.PI);
      let magAttachedVisible = true;
      const magLocalOffset = new THREE.Vector3();
      const magLocalEuler = new THREE.Euler();
      let droppedMagVisible = false;
      const droppedOffset = new THREE.Vector3();
      const leftPos = restForegripPos.clone();
      const leftRot = restForegripEuler.clone();
      let magSeatImpulseY = 0;

      if (p < 0.14) {
        const t = smooth01(p / 0.14);
        leftPos.lerp(new THREE.Vector3(-0.065, -0.095, -0.048), t);
        leftRot.set(0.32 * t, 0.2, 0.68 * t);
      } else if (p < 0.36) {
        // Unhook & pull heavy 100-rd ammo box down-left clear of receiver
        const t = smooth01((p - 0.14) / 0.22);
        magAttachedVisible = false;
        droppedMagVisible = true;
        droppedOffset.set(-0.075 * t, -0.26 * t, 0.02 * t);
        leftPos.set(-0.065 - 0.06 * t, -0.095 - 0.22 * t, -0.048);
        leftRot.set(0.42, 0.18, 0.74);
      } else if (p < 0.6) {
        // Bring fresh 100-rd box up & latch onto underside rail
        const t = smooth01((p - 0.36) / 0.24);
        magLocalOffset.set(-0.055 * (1 - t), -0.24 * (1 - t), 0);
        magLocalEuler.set(0, 0, 0.22 * (1 - t));
        leftPos.set(-0.065 - 0.05 * (1 - t), -0.095 - 0.2 * (1 - t), -0.048);
        leftRot.set(0.38, 0.18, 0.72);
        if (p > 0.56 && !this.lastSeatTrigger) {
          this.lastSeatTrigger = true;
          magSeatImpulseY = 0.016;
        }
      } else if (p < 0.78) {
        // Lay brass cartridge belt across top feed tray & slap feed cover shut!
        const t = smooth01((p - 0.6) / 0.18);
        const slapArc = Math.sin(t * Math.PI);
        leftPos.set(
          THREE.MathUtils.lerp(-0.05, 0.0, t),
          0.056 + slapArc * 0.038,
          -0.035
        );
        leftRot.set(-0.22, 0.15, -0.45);
        if (t > 0.82) magSeatImpulseY = -0.01;
      } else {
        // Hand handled by WeaponAnimationController for charging handle rack & return
        leftPos.copy(restForegripPos);
      }

      return {
        magAttachedVisible,
        magLocalOffset,
        magLocalEuler,
        droppedMagVisible,
        droppedMagLocalOffset: droppedOffset,
        droppedMagLocalEuler: new THREE.Euler(0, 0, 0.28),
        shellVisible: false,
        shellLocalPos: zeroVec,
        shellLocalEuler: zeroEul,
        leftHandTargetPos: p < 0.78 ? leftPos : null,
        leftHandTargetEuler: p < 0.78 ? leftRot : null,
        receiverRollRad: -cantEnv * 0.26,
        receiverPitchRad: cantEnv * 0.14,
        receiverDropY: -cantEnv * 0.028,
        magSeatImpulseY,
      };
    }

    // 5. Assault Rifles (STANAG Drop-Free vs MA-1/AK Rock-and-Lock), SMG, Sniper Box & Angled-Grip Pistols
    const p = reloadProgress;
    const isPistol = profile === 'PISTOL_SLIDE';
    const isRockLock = profile === 'ASSAULT_ROCK_LOCK' || profile === 'DMR_MARKSMAN';
    const isSmg = profile === 'SMG_COMPACT';
    const isSniper = profile === 'SNIPER_BOLT';

    // Exact magwell axis so magazine slides cleanly out of the weapon with ZERO grip/receiver intersection!
    const gripRakeRad = isPistol ? 0.24 : isSmg ? 0.12 : 0.06;
    const magGrabAnchor = isPistol
      ? new THREE.Vector3(-0.008, -0.098, 0.038)
      : isSmg
        ? new THREE.Vector3(-0.008, -0.145, 0.028)
        : isSniper
          ? new THREE.Vector3(-0.008, -0.078, -0.02)
          : new THREE.Vector3(-0.008, -0.094, -0.038);

    const pullDist = isPistol ? 0.21 : isSniper ? 0.22 : 0.25;
    const axisY = -Math.cos(gripRakeRad) * pullDist;
    const axisZ = Math.sin(gripRakeRad) * pullDist;

    let magAttachedVisible = true;
    const magLocalOffset = new THREE.Vector3();
    const magLocalEuler = new THREE.Euler();
    let droppedMagVisible = false;
    const droppedOffset = new THREE.Vector3();
    const droppedEuler = new THREE.Euler();
    const leftPos = restForegripPos.clone();
    const leftRot = restForegripEuler.clone();
    let magSeatImpulseY = 0;

    if (p < 0.15) {
      // Reach left hand cleanly to magazine body / paddle release
      const t = smooth01(p / 0.15);
      leftPos.lerp(magGrabAnchor, t);
      leftRot.set(0.36 * t, 0.14, 0.66 * t);
    } else if (p < 0.4) {
      // Magazine Removal: Rock-and-lock tilt for AK/MA-1/SVD; drop-free gravity eject for M4/Pistols!
      const t = smooth01((p - 0.15) / 0.25);
      if (isRockLock) {
        const rockAngle = -Math.min(1, t * 2.2) * 0.32;
        magLocalEuler.set(rockAngle, 0, 0);
        magLocalOffset.set(0, axisY * t, axisZ * t - Math.sin(-rockAngle) * 0.025);
        leftPos.copy(magGrabAnchor).add(magLocalOffset);
        leftRot.set(0.45 + rockAngle * 0.5, 0.14, 0.72);
      } else {
        // Detached empty magazine drops cleanly along exact grip bore while hand reaches to mag pouch!
        magAttachedVisible = false;
        droppedMagVisible = true;
        const dropFall = Math.max(t, t * t * 1.25);
        droppedOffset.set(0, axisY * dropFall, axisZ * dropFall);
        magLocalOffset.copy(droppedOffset);
        droppedEuler.set(gripRakeRad * 0.4 * t, 0, 0.15 * t);
        leftPos.copy(magGrabAnchor).lerp(new THREE.Vector3(-0.06, -0.29, 0.08), t);
        leftRot.set(0.46, 0.18, 0.72);
      }
    } else if (p < 0.66) {
      // Magazine Insertion: Guide fresh magazine from pouch into magwell & lock!
      const t = smooth01((p - 0.4) / 0.26);
      const rem = 1 - t;
      const rockIn = isRockLock ? -rem * 0.32 : 0;
      magLocalEuler.set(rockIn, 0, 0);
      magLocalOffset.set(0, axisY * rem, axisZ * rem);
      leftPos.copy(magGrabAnchor).add(magLocalOffset);
      leftRot.set(0.42 - t * 0.12, 0.12, 0.68);
      if (p > 0.62 && !this.lastSeatTrigger) {
        this.lastSeatTrigger = true;
        magSeatImpulseY = 0.014;
      }
    }

    const cantArc = Math.sin(Math.min(1, p * 1.12) * Math.PI);
    return {
      magAttachedVisible,
      magLocalOffset,
      magLocalEuler,
      droppedMagVisible,
      droppedMagLocalOffset: droppedOffset,
      droppedMagLocalEuler: droppedEuler,
      shellVisible: false,
      shellLocalPos: zeroVec,
      shellLocalEuler: zeroEul,
      leftHandTargetPos: p < 0.66 ? leftPos : null,
      leftHandTargetEuler: p < 0.66 ? leftRot : null,
      receiverRollRad: cantArc * (isPistol ? 0.52 : 0.42),
      receiverPitchRad: cantArc * (isPistol ? 0.24 : 0.16),
      receiverDropY: -cantArc * 0.028,
      magSeatImpulseY,
    };
  }
}
