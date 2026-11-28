import * as THREE from 'three';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { FactionId, WeaponConfig, WeaponId } from '../../contracts/game.contracts';
import { createMuzzleFlashMaterial } from '../renderer/Shaders';

interface WeaponHandAnchors {
  readonly rightGripPos: THREE.Vector3;
  readonly rightGripRot: THREE.Euler;
  readonly leftForegripPos: THREE.Vector3;
  readonly leftForegripRot: THREE.Euler;
}

const WEAPON_HAND_ANCHORS: Record<WeaponId, WeaponHandAnchors> = {
  ma1_carbine: {
    rightGripPos: new THREE.Vector3(0.005, -0.056, 0.072),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.08),
    leftForegripPos: new THREE.Vector3(-0.012, -0.008, -0.21),
    leftForegripRot: new THREE.Euler(0.08, 0.24, 0.56),
  },
  ak47_kalashnikov: {
    rightGripPos: new THREE.Vector3(0.005, -0.056, 0.072),
    rightGripRot: new THREE.Euler(0.22, 0.04, -0.08),
    leftForegripPos: new THREE.Vector3(-0.012, -0.008, -0.195),
    leftForegripRot: new THREE.Euler(0.08, 0.24, 0.58),
  },
  m4a1_tactical: {
    rightGripPos: new THREE.Vector3(0.004, -0.058, 0.066),
    rightGripRot: new THREE.Euler(0.22, 0.04, -0.08),
    leftForegripPos: new THREE.Vector3(-0.01, -0.014, -0.215),
    leftForegripRot: new THREE.Euler(0.1, 0.24, 0.52),
  },
  m249_saw: {
    rightGripPos: new THREE.Vector3(0.005, -0.06, 0.078),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.08),
    leftForegripPos: new THREE.Vector3(-0.018, -0.012, -0.235),
    leftForegripRot: new THREE.Euler(0.1, 0.26, 0.55),
  },
  pkm_mg: {
    rightGripPos: new THREE.Vector3(0.005, -0.058, 0.086),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.08),
    leftForegripPos: new THREE.Vector3(-0.016, -0.01, -0.22),
    leftForegripRot: new THREE.Euler(0.1, 0.25, 0.55),
  },
  mp7_pdw: {
    rightGripPos: new THREE.Vector3(0.004, -0.052, 0.022),
    rightGripRot: new THREE.Euler(0.14, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.008, -0.042, -0.132),
    leftForegripRot: new THREE.Euler(0.08, 0.18, 0.35),
  },
  awm_sniper: {
    rightGripPos: new THREE.Vector3(0.005, -0.058, 0.086),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.01, -0.016, -0.225),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.54),
  },
  svd_marksman: {
    rightGripPos: new THREE.Vector3(0.005, -0.058, 0.092),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.01, -0.01, -0.235),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.55),
  },
  m1014_shotgun: {
    rightGripPos: new THREE.Vector3(0.004, -0.058, 0.098),
    rightGripRot: new THREE.Euler(0.22, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.01, -0.006, -0.22),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.54),
  },
  usp45_pistol: {
    rightGripPos: new THREE.Vector3(0.004, -0.048, 0.028),
    rightGripRot: new THREE.Euler(0.2, 0.04, -0.04),
    leftForegripPos: new THREE.Vector3(-0.016, -0.052, 0.018),
    leftForegripRot: new THREE.Euler(0.2, 0.28, 0.18),
  },
  glock19_pistol: {
    rightGripPos: new THREE.Vector3(0.004, -0.046, 0.026),
    rightGripRot: new THREE.Euler(0.19, 0.04, -0.04),
    leftForegripPos: new THREE.Vector3(-0.015, -0.05, 0.016),
    leftForegripRot: new THREE.Euler(0.19, 0.28, 0.18),
  },
  rpg7_launcher: {
    rightGripPos: new THREE.Vector3(0.004, -0.052, -0.14),
    rightGripRot: new THREE.Euler(0.18, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.008, -0.052, 0.04),
    leftForegripRot: new THREE.Euler(0.15, 0.2, 0.28),
  },
  m79_launcher: {
    rightGripPos: new THREE.Vector3(0.004, -0.056, 0.088),
    rightGripRot: new THREE.Euler(0.24, 0.04, -0.06),
    leftForegripPos: new THREE.Vector3(-0.01, -0.012, -0.155),
    leftForegripRot: new THREE.Euler(0.1, 0.22, 0.52),
  },
  drone_bomber: {
    rightGripPos: new THREE.Vector3(0.082, -0.028, 0.055),
    rightGripRot: new THREE.Euler(0.16, -0.1, -0.18),
    leftForegripPos: new THREE.Vector3(-0.082, -0.028, 0.055),
    leftForegripRot: new THREE.Euler(0.16, 0.1, 0.18),
  },
};

interface ArticulatedWeaponInstance {
  readonly group: THREE.Group;
  readonly boltNode: THREE.Object3D | null;
  readonly boltRestPos: THREE.Vector3;
  readonly magNode: THREE.Object3D | null;
  readonly magRestPos: THREE.Vector3;
  readonly triggerNode: THREE.Object3D | null;
  readonly muzzleNode: THREE.Object3D | null;
  readonly adsLocalOffset: THREE.Vector3;
  readonly leftArm: THREE.Object3D | null;
  readonly rightArm: THREE.Object3D | null;
  readonly sleeveMaterials: THREE.MeshStandardMaterial[];
}

export class WeaponViewModel {
  public readonly rig = new THREE.Group();
  private readonly instances = new Map<WeaponId, ArticulatedWeaponInstance>();
  private activeInstance: ArticulatedWeaponInstance | null = null;
  private activeFaction: FactionId = 'TATMADAW';

  private readonly muzzleFlashGroup = new THREE.Group();
  private readonly muzzleMaterial = createMuzzleFlashMaterial();
  private readonly muzzleLight = new THREE.PointLight(0xffa43b, 0, 8.5, 2.0);
  private muzzleFlashTimer = 0;

  private recoilKickZ = 0;
  private recoilKickPitch = 0;
  private magSlapImpulseY = 0;
  private boltTravel = 0;
  private sniperBoltCycleTimer = 0;
  private equipProgress = 1;
  private swayPos = new THREE.Vector2();
  private breathTime = 0;
  public adsBlend = 0;

  public constructor(private readonly assets: AssetRegistry) {
    const flashGeo = new THREE.PlaneGeometry(0.19, 0.19);
    const p1 = new THREE.Mesh(flashGeo, this.muzzleMaterial);
    const p2 = new THREE.Mesh(flashGeo, this.muzzleMaterial);
    p2.rotation.y = Math.PI * 0.5;
    const p3 = new THREE.Mesh(flashGeo, this.muzzleMaterial);
    p3.rotation.x = Math.PI * 0.5;
    this.muzzleFlashGroup.add(p1, p2, p3, this.muzzleLight);
    this.muzzleFlashGroup.visible = false;
    this.rig.add(this.muzzleFlashGroup);
  }

  private applyCamoToSleeveMaterial(mat: THREE.MeshStandardMaterial, faction: FactionId): void {
    const camo = this.assets.getFactionCamoTextures(faction);
    if (camo.map) {
      mat.map = camo.map;
      mat.normalMap = camo.normalMap;
      mat.roughnessMap = camo.roughnessMap;
      mat.color.setHex(0xffffff);
    } else {
      mat.color.setHex(faction === 'TATMADAW' ? 0x3b542f : 0x243422);
    }
    mat.needsUpdate = true;
  }

  public setFaction(faction: FactionId): void {
    this.activeFaction = faction;
    for (const inst of this.instances.values()) {
      for (const mat of inst.sleeveMaterials) {
        this.applyCamoToSleeveMaterial(mat, faction);
      }
    }
  }

  public equipWeapon(config: WeaponConfig): void {
    let inst = this.instances.get(config.id);
    if (!inst) {
      const group = this.assets.cloneWeaponModel(config.id);
      const armsRoot = this.assets.cloneFirstPersonArms();
      const leftArm = armsRoot.getObjectByName('LeftArm') ?? null;
      const rightArm = armsRoot.getObjectByName('RightArm') ?? null;
      const sleeveMaterials: THREE.MeshStandardMaterial[] = [];

      armsRoot.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
          if (obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.envMapIntensity = 1.2;
            if (obj.material.name === 'FPSleeveFabric') {
              const clonedMat = obj.material.clone();
              this.applyCamoToSleeveMaterial(clonedMat, this.activeFaction);
              obj.material = clonedMat;
              sleeveMaterials.push(clonedMat);
            }
          }
        }
      });

      if (leftArm) group.add(leftArm);
      if (rightArm) group.add(rightArm);

      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
          if (obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.envMapIntensity = Math.max(obj.material.envMapIntensity, 1.35);
          }
        }
      });

      const boltNode = group.getObjectByName('SlideOrBolt') ?? null;
      const magNode = group.getObjectByName('Magazine') ?? null;
      const triggerNode = group.getObjectByName('Trigger') ?? null;
      const muzzleNode = group.getObjectByName('Muzzle') ?? null;
      const adsNode = group.getObjectByName('ADS_Anchor') ?? null;
      const adsLocalOffset = adsNode
        ? adsNode.position.clone().negate()
        : new THREE.Vector3(0, -0.06, -0.14);

      inst = {
        group,
        boltNode,
        boltRestPos: boltNode ? boltNode.position.clone() : new THREE.Vector3(),
        magNode,
        magRestPos: magNode ? magNode.position.clone() : new THREE.Vector3(),
        triggerNode,
        muzzleNode,
        adsLocalOffset,
        leftArm,
        rightArm,
        sleeveMaterials,
      };
      this.instances.set(config.id, inst);
      this.rig.add(group);
    }

    for (const [id, entry] of this.instances) {
      entry.group.visible = id === config.id;
    }
    this.activeInstance = inst;
    this.equipProgress = 0;
  }

  public triggerFireImpulse(config: WeaponConfig, dynamicLightEnabled: boolean): void {
    this.recoilKickZ = Math.min(0.11, this.recoilKickZ + config.recoilKickBack);
    this.recoilKickPitch = Math.min(0.18, this.recoilKickPitch + config.recoilPitchDeg * 0.022);
    this.boltTravel = 0.056;
    if (config.id === 'awm_sniper') {
      this.sniperBoltCycleTimer = 0.92;
    }
    this.muzzleFlashTimer = config.isRocketLauncher ? 0.085 : 0.048;
    this.muzzleMaterial.uniforms.uIntensity.value = 1.0;
    this.muzzleMaterial.uniforms.uSeed.value = Math.random();
    this.muzzleFlashGroup.visible = true;
    this.muzzleLight.intensity = dynamicLightEnabled ? (config.isRocketLauncher ? 12.0 : 5.6) : 0;

    if (this.activeInstance?.muzzleNode) {
      this.muzzleFlashGroup.position
        .copy(this.activeInstance.group.position)
        .add(this.activeInstance.muzzleNode.position);
    }
  }

  public getWorldMuzzleAndEject(camera: THREE.Camera): {
    muzzleWorld: THREE.Vector3;
    ejectWorld: THREE.Vector3;
  } {
    camera.updateMatrixWorld(true);
    const muzzleWorld = new THREE.Vector3(0.12, -0.08, -0.62);
    if (this.activeInstance?.muzzleNode) {
      this.activeInstance.muzzleNode.getWorldPosition(muzzleWorld);
    } else {
      muzzleWorld.applyMatrix4(camera.matrixWorld);
    }
    const ejectWorld = new THREE.Vector3(0.16, -0.06, -0.28).applyMatrix4(camera.matrixWorld);
    return { muzzleWorld, ejectWorld };
  }

  public update(
    dt: number,
    config: WeaponConfig,
    wantsAds: boolean,
    isReloading: boolean,
    reloadProgress: number,
    isSprinting: boolean,
    mouseDx: number,
    mouseDy: number,
    bobOffset: THREE.Vector3,
    ammoInMag = 1
  ): void {
    if (!this.activeInstance) return;
    this.breathTime += dt;
    this.equipProgress = Math.min(1, this.equipProgress + dt * 4.5);

    const targetAds =
      wantsAds &&
      !isReloading &&
      !isSprinting &&
      this.equipProgress > 0.85 &&
      this.sniperBoltCycleTimer <= 0.1
        ? 1
        : 0;
    this.adsBlend = THREE.MathUtils.damp(this.adsBlend, targetAds, config.adsTransitionSpeed, dt);

    const swayScale = 1 - this.adsBlend * 0.82;
    this.swayPos.x = THREE.MathUtils.damp(
      this.swayPos.x,
      THREE.MathUtils.clamp(-mouseDx * 0.00055 * swayScale, -0.028, 0.028),
      11.0,
      dt
    );
    this.swayPos.y = THREE.MathUtils.damp(
      this.swayPos.y,
      THREE.MathUtils.clamp(mouseDy * 0.00055 * swayScale, -0.024, 0.024),
      11.0,
      dt
    );

    const breathX = Math.cos(this.breathTime * 1.4) * 0.0018 * swayScale;
    const breathY = Math.sin(this.breathTime * 2.8) * 0.0022 * swayScale;

    const hipPos = new THREE.Vector3(
      config.hipOffset[0],
      config.hipOffset[1],
      config.hipOffset[2]
    );
    const adsPos = new THREE.Vector3(
      this.activeInstance.adsLocalOffset.x,
      this.activeInstance.adsLocalOffset.y,
      -0.21
    );
    const basePos = hipPos.lerp(adsPos, this.adsBlend);

    const equipDropY = (1 - this.equipProgress) * -0.24;
    const sprintBlend = isSprinting && !wantsAds && !isReloading ? 1 : 0;

    this.recoilKickZ = THREE.MathUtils.damp(this.recoilKickZ, 0, 15.0, dt);
    this.recoilKickPitch = THREE.MathUtils.damp(this.recoilKickPitch, 0, 14.0, dt);
    this.magSlapImpulseY = THREE.MathUtils.damp(this.magSlapImpulseY, 0, 16.0, dt);
    this.boltTravel = THREE.MathUtils.damp(this.boltTravel, 0, 24.0, dt);

    const anchors = WEAPON_HAND_ANCHORS[config.id];
    const leftHandPos = anchors.leftForegripPos.clone();
    const leftHandRot = anchors.leftForegripRot.clone();
    const rightHandPos = anchors.rightGripPos.clone();
    const rightHandRot = anchors.rightGripRot.clone();

    let reloadRoll = 0;
    let reloadPitch = 0;
    let reloadDropY = 0;
    const magNode = this.activeInstance.magNode;
    const boltNode = this.activeInstance.boltNode;

    if (config.id === 'rpg7_launcher') {
      if (!isReloading) {
        if (magNode) {
          magNode.visible = ammoInMag > 0;
          magNode.position.copy(this.activeInstance.magRestPos);
        }
      } else {
        reloadPitch = -Math.sin(reloadProgress * Math.PI) * 0.16;
        reloadRoll = Math.sin(reloadProgress * Math.PI) * 0.28;
        if (magNode) {
          magNode.visible = reloadProgress > 0.2;
          let zForwardOffset = 0;
          let yOffset = 0;
          if (reloadProgress < 0.2) {
            const t = smoothstep01(reloadProgress / 0.2);
            leftHandPos.lerp(new THREE.Vector3(-0.14, -0.18, -0.52), t);
          } else if (reloadProgress < 0.78) {
            const t = smoothstep01((reloadProgress - 0.2) / 0.58);
            zForwardOffset = -(1 - t) * 0.34;
            yOffset = (1 - t) * -0.05;
            magNode.position.set(
              this.activeInstance.magRestPos.x,
              this.activeInstance.magRestPos.y + yOffset,
              this.activeInstance.magRestPos.z + zForwardOffset
            );
            leftHandPos.set(-0.025, 0.015 + yOffset, -0.45 + zForwardOffset);
            leftHandRot.set(0.15, 0.35, 0.78);
            if (reloadProgress > 0.73 && reloadProgress < 0.77) {
              this.recoilKickZ = 0.025;
            }
          } else {
            magNode.position.copy(this.activeInstance.magRestPos);
            const t = smoothstep01((reloadProgress - 0.78) / 0.22);
            leftHandPos.set(-0.025, 0.015, -0.45).lerp(anchors.leftForegripPos, t);
          }
        }
      }
    } else if (config.id === 'm79_launcher') {
      // M79 Break-Action 40mm Grenade Breech Insertion!
      if (isReloading) {
        const breakArc = Math.sin(reloadProgress * Math.PI);
        reloadPitch = breakArc * 0.34;
        reloadRoll = breakArc * 0.24;
        if (boltNode) {
          boltNode.rotation.x = -breakArc * 0.52;
        }
        if (magNode) {
          magNode.visible = true;
          const shellSlide = reloadProgress < 0.5 ? reloadProgress * 0.16 : (1 - reloadProgress) * 0.16;
          magNode.position.set(
            this.activeInstance.magRestPos.x,
            this.activeInstance.magRestPos.y,
            this.activeInstance.magRestPos.z + shellSlide
          );
        }
        leftHandPos.lerp(new THREE.Vector3(-0.02, 0.015, -0.04), breakArc);
      } else {
        if (boltNode) boltNode.rotation.x = 0;
        if (magNode) magNode.position.copy(this.activeInstance.magRestPos);
      }
    } else if (isReloading) {
      this.sniperBoltCycleTimer = 0;
      const isPistol = config.id === 'usp45_pistol' || config.id === 'glock19_pistol';
      const magGrabBase = isPistol
        ? new THREE.Vector3(0, -0.095, 0.036)
        : new THREE.Vector3(0, -0.092, -0.035);
      const boltGrabBase = isPistol
        ? new THREE.Vector3(0, 0.024, 0.02)
        : config.id === 'm4a1_tactical'
          ? new THREE.Vector3(0, 0.038, 0.092)
          : new THREE.Vector3(0.022, 0.026, -0.02);

      reloadRoll = Math.sin(Math.min(1, reloadProgress * 1.15) * Math.PI) * 0.44;
      reloadPitch = Math.sin(reloadProgress * Math.PI) * 0.18;
      reloadDropY = -Math.sin(reloadProgress * Math.PI) * 0.032;

      let magShiftY = 0;
      let magShiftZ = 0;
      if (reloadProgress < 0.16) {
        const t = smoothstep01(reloadProgress / 0.16);
        leftHandPos.lerp(magGrabBase, t);
        leftHandRot.set(0.35 * t, 0.15, 0.65 * t);
      } else if (reloadProgress < 0.42) {
        const t = smoothstep01((reloadProgress - 0.16) / 0.26);
        magShiftY = -t * 0.25;
        magShiftZ = t * 0.035;
        leftHandPos.copy(magGrabBase).add(new THREE.Vector3(0, magShiftY, magShiftZ));
        leftHandRot.set(0.45, 0.12, 0.72);
      } else if (reloadProgress < 0.68) {
        const t = smoothstep01((reloadProgress - 0.42) / 0.26);
        magShiftY = -(1 - t) * 0.25;
        magShiftZ = (1 - t) * 0.035;
        leftHandPos.copy(magGrabBase).add(new THREE.Vector3(0, magShiftY, magShiftZ));
        leftHandRot.set(0.42 - t * 0.12, 0.12, 0.68);
        if (reloadProgress > 0.63 && reloadProgress < 0.67) {
          this.magSlapImpulseY = 0.012;
        }
      } else if (reloadProgress < 0.9) {
        const sub = (reloadProgress - 0.68) / 0.22;
        const reach = smoothstep01(Math.min(1, sub * 2.5));
        const rackPull = Math.sin(sub * Math.PI) * 0.062;
        const boltTarget = boltGrabBase.clone().add(new THREE.Vector3(0, 0, rackPull));
        leftHandPos.copy(magGrabBase).lerp(boltTarget, reach);
        leftHandRot.set(-0.15, 0.22, -0.35);

        if (boltNode) {
          boltNode.position.set(
            this.activeInstance.boltRestPos.x,
            this.activeInstance.boltRestPos.y,
            this.activeInstance.boltRestPos.z + rackPull
          );
        }
      } else {
        const t = smoothstep01((reloadProgress - 0.9) / 0.1);
        leftHandPos.copy(boltGrabBase).lerp(anchors.leftForegripPos, t);
        if (boltNode) boltNode.position.copy(this.activeInstance.boltRestPos);
      }

      if (magNode) {
        magNode.visible = true;
        magNode.position.set(
          this.activeInstance.magRestPos.x,
          this.activeInstance.magRestPos.y + magShiftY,
          this.activeInstance.magRestPos.z + magShiftZ
        );
      }
    } else {
      if (magNode) {
        magNode.visible = true;
        magNode.position.copy(this.activeInstance.magRestPos);
      }

      if (this.sniperBoltCycleTimer > 0 && config.id === 'awm_sniper') {
        this.sniperBoltCycleTimer = Math.max(0, this.sniperBoltCycleTimer - dt);
        const p = 1 - this.sniperBoltCycleTimer / 0.92;
        if (p > 0.18 && p < 0.88) {
          const cycleSin = Math.sin(((p - 0.18) / 0.7) * Math.PI);
          const boltPullZ = cycleSin * 0.078;
          const knobPos = new THREE.Vector3(0.048, 0.014, 0.08 + boltPullZ);
          rightHandPos.lerp(knobPos, Math.min(1, cycleSin * 1.4));
          rightHandRot.x = 0.05 - cycleSin * 0.35;
          reloadRoll = -cycleSin * 0.16;
          if (boltNode) {
            boltNode.position.set(
              this.activeInstance.boltRestPos.x,
              this.activeInstance.boltRestPos.y,
              this.activeInstance.boltRestPos.z + boltPullZ
            );
            boltNode.rotation.z = cycleSin * 0.65;
          }
        } else if (boltNode) {
          boltNode.position.copy(this.activeInstance.boltRestPos);
          boltNode.rotation.z = 0;
        }
      } else if (boltNode) {
        boltNode.rotation.z = 0;
        boltNode.position.set(
          this.activeInstance.boltRestPos.x,
          this.activeInstance.boltRestPos.y,
          this.activeInstance.boltRestPos.z + this.boltTravel
        );
      }
    }

    if (this.activeInstance.leftArm) {
      this.activeInstance.leftArm.position.copy(leftHandPos);
      this.activeInstance.leftArm.rotation.copy(leftHandRot);
    }
    if (this.activeInstance.rightArm) {
      this.activeInstance.rightArm.position.copy(rightHandPos);
      this.activeInstance.rightArm.rotation.copy(rightHandRot);
    }
    if (this.activeInstance.triggerNode) {
      this.activeInstance.triggerNode.rotation.x = 0.25 + this.boltTravel * 4.0;
    }

    const g = this.activeInstance.group;
    g.position.set(
      basePos.x + this.swayPos.x + breathX + bobOffset.x * 0.35 * swayScale - sprintBlend * 0.05,
      basePos.y +
        this.swayPos.y +
        breathY -
        bobOffset.y * 0.35 * swayScale +
        equipDropY +
        reloadDropY +
        this.magSlapImpulseY -
        sprintBlend * 0.04,
      basePos.z + this.recoilKickZ
    );
    g.rotation.set(
      this.recoilKickPitch + reloadPitch - sprintBlend * 0.22,
      sprintBlend * 0.42,
      reloadRoll - this.swayPos.x * 1.4
    );

    if (this.activeInstance.muzzleNode) {
      this.muzzleFlashGroup.position.copy(g.position).add(this.activeInstance.muzzleNode.position);
    }

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      const ratio = this.muzzleFlashTimer / 0.085;
      this.muzzleMaterial.uniforms.uIntensity.value = Math.min(1, ratio * 1.4);
      this.muzzleLight.intensity *= 0.82;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
  }
}

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}
