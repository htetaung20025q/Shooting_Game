import * as THREE from 'three';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { FactionId, WeaponConfig, WeaponId } from '../../contracts/game.contracts';
import { createMuzzleFlashMaterial } from '../renderer/Shaders';
import { WeaponAnimationController } from './WeaponAnimationController';
import type { WeaponStateManager } from './WeaponStateManager';

interface ArticulatedWeaponInstance {
  readonly group: THREE.Group;
  readonly boltNode: THREE.Object3D | null;
  readonly boltRestPos: THREE.Vector3;
  readonly magNode: THREE.Object3D | null;
  readonly magRestPos: THREE.Vector3;
  readonly magRestEuler: THREE.Euler;
  readonly droppedMagNode: THREE.Object3D | null;
  readonly triggerNode: THREE.Object3D | null;
  readonly muzzleNode: THREE.Object3D | null;
  readonly adsLocalOffset: THREE.Vector3;
  readonly leftArm: THREE.Object3D | null;
  readonly rightArm: THREE.Object3D | null;
  readonly sleeveMaterials: THREE.MeshStandardMaterial[];
}

export class WeaponViewModel {
  public readonly rig = new THREE.Group();
  public readonly animController = new WeaponAnimationController();

  private readonly instances = new Map<WeaponId, ArticulatedWeaponInstance>();
  private activeInstance: ArticulatedWeaponInstance | null = null;
  private equippedWeaponId: WeaponId | null = null;
  private activeFaction: FactionId = 'TATMADAW';

  private readonly muzzleFlashGroup = new THREE.Group();
  private readonly muzzlePlanesGroup = new THREE.Group();
  private readonly muzzleMaterial = createMuzzleFlashMaterial();
  private readonly muzzleLight = new THREE.PointLight(0xffa43b, 0, 8.5, 2.0);
  private muzzleFlashTimer = 0;

  private legacySwitchProgress = 1;
  private legacyBoltCycleTimer = 0;

  public get adsBlend(): number {
    return this.animController.adsBlend;
  }

  public constructor(private readonly assets: AssetRegistry) {
    const flashGeo = new THREE.PlaneGeometry(0.19, 0.19);
    const p1 = new THREE.Mesh(flashGeo, this.muzzleMaterial);
    const p2 = new THREE.Mesh(flashGeo, this.muzzleMaterial);
    p2.rotation.y = Math.PI * 0.5;
    const p3 = new THREE.Mesh(flashGeo, this.muzzleMaterial);
    p3.rotation.x = Math.PI * 0.5;
    this.muzzlePlanesGroup.add(p1, p2, p3);
    this.muzzlePlanesGroup.visible = false;
    // Keep muzzleFlashGroup + muzzleLight always visible (intensity=0 when idle) so firing
    // NEVER changes Three.js NUM_POINT_LIGHTS or triggers a full-scene shader recompile on first shot!
    this.muzzleFlashGroup.add(this.muzzlePlanesGroup, this.muzzleLight);
    this.muzzleFlashGroup.visible = true;
    this.rig.add(this.muzzleFlashGroup);
  }

  public setPrewarmVisible(visible: boolean): void {
    this.muzzlePlanesGroup.visible = visible;
    this.muzzleMaterial.uniforms.uIntensity.value = visible ? 0.01 : 0.0;
  }

  private applyCamoToSleeveMaterial(mat: THREE.MeshStandardMaterial, faction: FactionId): void {
    const camo = this.assets.getFactionCamoTextures(faction);
    if (camo.map) {
      mat.map = camo.map;
      mat.normalMap = camo.normalMap;
      mat.roughnessMap = camo.roughnessMap;
      mat.aoMap = camo.aoMap;
      mat.aoMapIntensity = 0.62;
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

      const corduraTex = this.assets.createTiledMaterial('concrete', 2, 2);
      const gunmetalTex = this.assets.createTiledMaterial('gunmetal', 2, 2);
      const skinTex = this.assets.createTiledMaterial('human_warface', 1, 1);

      armsRoot.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
          if (obj.material instanceof THREE.MeshStandardMaterial) {
            const m = obj.material.clone();
            m.envMapIntensity = 1.05;
            if (m.name === 'FPSkinMaterial') {
              if (skinTex.map) {
                m.map = skinTex.map;
                m.normalMap = skinTex.normalMap;
                m.roughnessMap = skinTex.roughnessMap;
                m.aoMap = skinTex.aoMap;
                m.aoMapIntensity = 0.36;
                m.color.setHex(0xffffff);
              }
              m.normalScale = new THREE.Vector2(0.24, 0.24);
              m.roughness = 0.66;
              m.metalness = 0.01;
              m.envMapIntensity = 0.45;
            } else if (m.name === 'FPSleeveFabric') {
              this.applyCamoToSleeveMaterial(m, this.activeFaction);
              m.normalScale = new THREE.Vector2(0.75, 0.75);
              m.roughness = 0.88;
              m.envMapIntensity = 0.68;
              sleeveMaterials.push(m);
            } else if (m.name === 'FPGloveMaterial') {
              // Tactile woven Nomex/microfiber tactical glove texture
              if (corduraTex.normalMap) {
                m.normalMap = corduraTex.normalMap;
                m.aoMap = corduraTex.aoMap;
                m.aoMapIntensity = 0.52;
                m.normalScale = new THREE.Vector2(0.48, 0.48);
              }
              m.roughness = 0.78;
              m.metalness = 0.05;
              m.envMapIntensity = 0.78;
            } else if (m.name === 'FPGloveLeather') {
              if (corduraTex.normalMap) {
                m.normalMap = corduraTex.normalMap;
                m.aoMap = corduraTex.aoMap;
                m.aoMapIntensity = 0.45;
                m.normalScale = new THREE.Vector2(0.35, 0.35);
              }
              m.roughness = 0.58;
              m.metalness = 0.08;
              m.envMapIntensity = 0.92;
            } else if (m.name === 'FPKnuckleShell') {
              // Satin-sheen molded carbon/polymer hard-knuckle guard catching crisp specular highlights!
              if (gunmetalTex.normalMap) {
                m.normalMap = gunmetalTex.normalMap;
                m.aoMap = gunmetalTex.aoMap;
                m.normalScale = new THREE.Vector2(0.22, 0.22);
              }
              m.roughness = 0.28;
              m.metalness = 0.42;
              m.envMapIntensity = 1.45;
            } else if (m.name === 'TacticalWatch') {
              m.roughness = 0.3;
              m.metalness = 0.72;
              m.envMapIntensity = 1.35;
            } else if (m.name === 'TacticalWatchDial') {
              m.roughness = 0.1;
              m.metalness = 0.25;
              m.envMapIntensity = 1.4;
            }
            m.needsUpdate = true;
            obj.material = m;
          }
        }
      });

      if (leftArm) group.add(leftArm);
      if (rightArm) group.add(rightArm);

      const boltNode = group.getObjectByName('SlideOrBolt') ?? null;
      const magNode = group.getObjectByName('Magazine') ?? null;
      const triggerNode = group.getObjectByName('Trigger') ?? null;
      const muzzleNode = group.getObjectByName('Muzzle') ?? null;
      const adsNode = group.getObjectByName('ADS_Anchor') ?? null;
      const adsLocalOffset = adsNode
        ? adsNode.position.clone().negate()
        : new THREE.Vector3(0, -0.06, -0.14);

      // Independent clone of the 3D Magazine object for gravity drop-free ejection!
      let droppedMagNode: THREE.Object3D | null = null;
      if (magNode) {
        droppedMagNode = magNode.clone(true);
        droppedMagNode.name = 'DetachedDroppedMagazine';
        droppedMagNode.visible = false;
        group.add(droppedMagNode);
      }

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

      inst = {
        group,
        boltNode,
        boltRestPos: boltNode ? boltNode.position.clone() : new THREE.Vector3(),
        magNode,
        magRestPos: magNode ? magNode.position.clone() : new THREE.Vector3(),
        magRestEuler: magNode ? magNode.rotation.clone() : new THREE.Euler(),
        droppedMagNode,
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

    // Attach transient 12-gauge shell mesh to shotgun rig when equipped
    const shellObj = this.animController.magazineController.transientShellObject;
    if (shellObj.parent !== inst.group) {
      inst.group.add(shellObj);
    }

    this.activeInstance = inst;
    this.equippedWeaponId = config.id;
    this.legacySwitchProgress = 0;
  }

  public triggerFireImpulse(config: WeaponConfig, dynamicLightEnabled: boolean): void {
    this.animController.triggerShotImpulse(config);
    if (config.id === 'awm_sniper') {
      this.legacyBoltCycleTimer = 0.88;
    }
    this.muzzleFlashTimer = config.isRocketLauncher ? 0.085 : 0.048;
    this.muzzleMaterial.uniforms.uIntensity.value = 1.0;
    this.muzzleMaterial.uniforms.uSeed.value = Math.random();
    this.muzzlePlanesGroup.visible = true;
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
    ammoInMag = 1,
    stateManager?: WeaponStateManager
  ): void {
    // Synchronize visible 3D weapon mesh with 2-stage HOLSTER -> DRAW swap!
    const targetVisualId = stateManager ? stateManager.visualWeaponId : config.id;
    if (this.equippedWeaponId !== targetVisualId) {
      const targetCfg =
        targetVisualId === config.id
          ? config
          : stateManager
            ? stateManager.slots.find((s) => s.weaponId === targetVisualId)
              ? config
              : config
            : config;
      this.equipWeapon({ ...targetCfg, id: targetVisualId });
    }

    if (!this.activeInstance) return;

    this.legacySwitchProgress = Math.min(1, this.legacySwitchProgress + dt * 5.0);
    if (this.legacyBoltCycleTimer > 0) {
      this.legacyBoltCycleTimer = Math.max(0, this.legacyBoltCycleTimer - dt);
    }

    const switchPhase = stateManager
      ? stateManager.switchPhase
      : this.legacySwitchProgress < 1
        ? 'DRAW'
        : 'NONE';
    const switchProgress = stateManager ? stateManager.switchProgress : this.legacySwitchProgress;
    const actionProgress = stateManager
      ? stateManager.actionProgress
      : this.legacyBoltCycleTimer > 0
        ? 1 - this.legacyBoltCycleTimer / 0.88
        : 0;

    const out = this.animController.step({
      dt,
      config,
      wantsAds,
      isReloading,
      reloadProgress,
      shellCycleProgress: stateManager ? stateManager.shellCycleProgress : 0,
      isSprinting,
      isInspecting: stateManager ? stateManager.isInspecting : false,
      inspectProgress: stateManager ? stateManager.inspectProgress : 0,
      switchPhase,
      switchProgress,
      actionProgress,
      mouseDx,
      mouseDy,
      bobOffset,
      ammoInMag,
      adsLocalOffset: this.activeInstance.adsLocalOffset,
    });

    const {
      group: g,
      magNode,
      magRestPos,
      magRestEuler,
      droppedMagNode,
      boltNode,
      boltRestPos,
      triggerNode,
      leftArm,
      rightArm,
    } = this.activeInstance;

    // 1. Separate 3D Magazine & Detached Empty Magazine Transforms
    if (magNode) {
      magNode.visible = out.magAttachedVisible;
      magNode.position.set(
        magRestPos.x + out.magLocalOffset.x,
        magRestPos.y + out.magLocalOffset.y,
        magRestPos.z + out.magLocalOffset.z
      );
      magNode.rotation.set(
        magRestEuler.x + out.magLocalEuler.x,
        magRestEuler.y + out.magLocalEuler.y,
        magRestEuler.z + out.magLocalEuler.z
      );
    }

    if (droppedMagNode) {
      droppedMagNode.visible = out.droppedMagVisible;
      if (out.droppedMagVisible) {
        droppedMagNode.position.set(
          magRestPos.x + out.droppedMagLocalOffset.x,
          magRestPos.y + out.droppedMagLocalOffset.y,
          magRestPos.z + out.droppedMagLocalOffset.z
        );
        droppedMagNode.rotation.copy(out.droppedMagLocalEuler);
      }
    }

    // 2. Transient 12-Gauge Shotgun Shell Transform
    const shellObj = this.animController.magazineController.transientShellObject;
    shellObj.visible = out.shellVisible;
    if (out.shellVisible) {
      shellObj.position.copy(out.shellLocalPos);
      shellObj.rotation.copy(out.shellLocalEuler);
    }

    // 3. Bolt / Slide / Break-Action Barrel Articulation
    if (boltNode) {
      boltNode.position.set(boltRestPos.x, boltRestPos.y, boltRestPos.z + out.boltOffsetZ);
      boltNode.rotation.set(out.boltRotX, 0, out.boltRotZ);
    }
    if (triggerNode) {
      triggerNode.rotation.x = out.triggerRotX;
    }

    // 4. Articulated First-Person Human Left & Right Hands
    if (leftArm) {
      leftArm.position.copy(out.leftHandPos);
      leftArm.rotation.copy(out.leftHandRot);
    }
    if (rightArm) {
      rightArm.position.copy(out.rightHandPos);
      rightArm.rotation.copy(out.rightHandRot);
    }

    // 5. Mask 3D Weapon Tube cleanly when Full-Screen Magnified Optical Scope Engages
    const isMagnifiedTubeScope =
      config.id === 'awm_sniper' ||
      config.id === 'svd_marksman' ||
      config.id === 'rpg7_launcher' ||
      config.id === 'carl_gustaf_at' ||
      config.id === 'stinger_manpads';
    g.visible = !(isMagnifiedTubeScope && out.adsBlend > 0.55);

    g.position.copy(out.weaponPosition);
    g.rotation.copy(out.weaponRotation);

    if (this.activeInstance.muzzleNode) {
      this.muzzleFlashGroup.position
        .copy(this.activeInstance.muzzleNode.position)
        .applyQuaternion(g.quaternion)
        .add(g.position);
      this.muzzleFlashGroup.quaternion.copy(g.quaternion);
    }

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      const ratio = this.muzzleFlashTimer / 0.085;
      this.muzzleMaterial.uniforms.uIntensity.value = Math.min(1, ratio * 1.4);
      this.muzzleLight.intensity *= Math.exp(-dt * 22);
      if (this.muzzleFlashTimer <= 0) {
        this.muzzlePlanesGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
  }
}
