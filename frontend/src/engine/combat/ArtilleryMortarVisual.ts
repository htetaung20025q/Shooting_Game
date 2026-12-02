import * as THREE from 'three';

export interface MortarPrepareCallbacks {
  readonly onBaseplateSlam?: (worldPos: THREE.Vector3) => void;
  readonly onBarrelLock?: (worldPos: THREE.Vector3) => void;
  readonly onPrepareComplete?: (worldPos: THREE.Vector3) => void;
  readonly onMuzzleSmoke?: (worldPos: THREE.Vector3) => void;
}

interface RisingLaunchShell {
  readonly group: THREE.Group;
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  age: number;
  smokeTimer: number;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) * (1 - c) * (1 - c);
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) * 0.5;
}

/**
 * 3D Heavy 120mm Artillery Mortar Cannon with realistic 3-stage deploy/prepare animation:
 *  - Stage 1 (0–35%): Steel baseplate drops & slams onto walkable ground; bipod legs unfold outward
 *  - Stage 2 (35–72%): Rifled 120mm barrel elevates from folded 14 deg carry angle to ~62 deg firing angle
 *  - Stage 3 (72–100%): Optical collimator sight aligns & ready indicator locks on
 *  - Firing sequence: Animated 120mm finned HE shell drops down the bore -> barrel recoils (-0.28m)
 *    with muzzle fireball, upward smoke plume, and a rising 120mm shell streaking skyward out of the tube!
 */
export class ArtilleryMortarVisual {
  public static readonly PREPARE_DURATION_SEC = 1.4;

  public readonly root = new THREE.Group();
  private readonly rigPivot = new THREE.Group();
  private readonly baseplateGroup = new THREE.Group();
  private readonly bipodLeftLeg = new THREE.Group();
  private readonly bipodRightLeg = new THREE.Group();
  private readonly barrelPivot = new THREE.Group();
  private readonly barrelRecoilGroup = new THREE.Group();
  private readonly sightGroup = new THREE.Group();
  private readonly dropShellGroup = new THREE.Group();
  private readonly muzzleFlashMesh: THREE.Mesh;
  private readonly muzzleFlashMat: THREE.MeshBasicMaterial;
  private readonly muzzleAnchor = new THREE.Object3D();
  private readonly readyLightMat: THREE.MeshBasicMaterial;

  private readonly risingShells: RisingLaunchShell[] = [];
  private readonly tmpMuzzlePos = new THREE.Vector3();
  private readonly tmpMuzzleDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  private deployed = false;
  private prepareElapsedSec = 0;
  private slamCueFired = false;
  private lockCueFired = false;
  private completeCueFired = false;

  private currentYaw = 0;
  private currentElevationRad = 0.24;
  private recoilOffset = 0;
  private muzzleFlashTimer = 0;
  private shellDropTimer = 0; // >0 while 120mm shell slides down the muzzle bore before blast

  public constructor(private readonly sceneRoot: THREE.Group) {
    this.root.name = 'Artillery_120mm_Mortar';
    this.root.visible = false;

    const steelDarkMat = new THREE.MeshStandardMaterial({
      color: 0x2f3530,
      roughness: 0.52,
      metalness: 0.78,
    });
    const olivePaintMat = new THREE.MeshStandardMaterial({
      color: 0x45523b,
      roughness: 0.68,
      metalness: 0.32,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb99445,
      roughness: 0.35,
      metalness: 0.85,
    });
    const shellBodyMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d2c,
      roughness: 0.55,
      metalness: 0.38,
    });

    // 1. Heavy Ribbed Circular Steel Baseplate
    const plateDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.11, 16), steelDarkMat);
    plateDisc.position.y = 0.055;
    plateDisc.castShadow = true;
    plateDisc.receiveShadow = true;
    const socketHub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.16, 12), olivePaintMat);
    socketHub.position.y = 0.13;
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.08), steelDarkMat);
      rib.position.y = 0.11;
      rib.rotation.y = (i * Math.PI) / 4;
      this.baseplateGroup.add(rib);
    }
    this.baseplateGroup.add(plateDisc, socketHub);
    this.rigPivot.add(this.baseplateGroup);

    // 2. Articulated Bipod Support Assembly (unfolds during Stage 1)
    const buildBipodLeg = (side: -1 | 1): THREE.Group => {
      const legPivot = new THREE.Group();
      legPivot.position.set(0, 0.88, -0.52);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.08, 10), olivePaintMat);
      strut.position.set(side * 0.28, -0.46, 0);
      strut.rotation.z = side * 0.32;
      strut.castShadow = true;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.2), steelDarkMat);
      foot.position.set(side * 0.45, -0.92, 0);
      legPivot.add(strut, foot);
      return legPivot;
    };
    this.bipodLeftLeg = buildBipodLeg(-1);
    this.bipodRightLeg = buildBipodLeg(1);
    const traverseBar = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.42, 10), steelDarkMat);
    traverseBar.rotation.z = Math.PI * 0.5;
    traverseBar.position.set(0, 0.92, -0.52);
    this.rigPivot.add(this.bipodLeftLeg, this.bipodRightLeg, traverseBar);

    // 3. Rifled 120mm Steel Mortar Barrel (pivots upward from baseplate socket during Stage 2)
    this.barrelPivot.position.set(0, 0.16, 0);

    const mainTube = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.105, 1.88, 16), steelDarkMat);
    mainTube.position.y = 0.96;
    mainTube.castShadow = true;
    this.barrelRecoilGroup.add(mainTube);

    // Cooling fins & shock absorber collar along mid-barrel
    for (let i = 0; i < 6; i++) {
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.114, 0.03, 14), olivePaintMat);
      fin.position.y = 0.42 + i * 0.095;
      this.barrelRecoilGroup.add(fin);
    }
    const breechCap = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), steelDarkMat);
    breechCap.position.y = 0.04;
    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 16), brassMat);
    muzzleRing.rotation.x = Math.PI * 0.5;
    muzzleRing.position.y = 1.9;
    this.barrelRecoilGroup.add(breechCap, muzzleRing);

    // Optical Collimator Sight & Status LED (Stage 3 align)
    const sightArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.04), olivePaintMat);
    sightArm.position.set(-0.14, 1.38, 0);
    const sightOptic = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.18, 10), steelDarkMat);
    sightOptic.rotation.x = Math.PI * 0.5;
    sightOptic.position.set(-0.24, 1.42, 0);
    this.readyLightMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const readyLed = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), this.readyLightMat);
    readyLed.position.set(-0.24, 1.48, 0.04);
    this.sightGroup.add(sightArm, sightOptic, readyLed);
    this.barrelRecoilGroup.add(this.sightGroup);

    // Muzzle Anchor & Upward Fireball Flash Cone
    this.muzzleAnchor.position.set(0, 1.96, 0);
    this.barrelRecoilGroup.add(this.muzzleAnchor);

    this.muzzleFlashMat = new THREE.MeshBasicMaterial({
      color: 0xff9a2e,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 1.15, 10, 1, true),
      this.muzzleFlashMat
    );
    this.muzzleFlashMesh.position.set(0, 2.48, 0);
    this.muzzleFlashMesh.visible = false;
    this.barrelRecoilGroup.add(this.muzzleFlashMesh);

    // Animated 120mm HE Finned Mortar Shell (drops into muzzle bore on each round!)
    const shellOgive = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.44, 12), shellBodyMat);
    const shellNose = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.16, 12), brassMat);
    shellNose.position.y = 0.3;
    const shellBand = new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.05, 12), brassMat);
    shellBand.position.y = 0.12;
    const shellFins = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.12, 6), steelDarkMat);
    shellFins.position.y = -0.26;
    this.dropShellGroup.add(shellOgive, shellNose, shellBand, shellFins);
    this.dropShellGroup.position.set(0, 2.45, 0);
    this.dropShellGroup.visible = false;
    this.barrelRecoilGroup.add(this.dropShellGroup);

    this.barrelPivot.add(this.barrelRecoilGroup);
    this.rigPivot.add(this.barrelPivot);
    this.root.add(this.rigPivot);
    this.sceneRoot.add(this.root);
  }

  public get isPrepared(): boolean {
    return this.deployed && this.prepareElapsedSec >= ArtilleryMortarVisual.PREPARE_DURATION_SEC;
  }

  public get prepareProgressPct(): number {
    if (!this.deployed) return 0;
    return Math.min(
      100,
      Math.round((this.prepareElapsedSec / ArtilleryMortarVisual.PREPARE_DURATION_SEC) * 100)
    );
  }

  public beginPrepare(
    playerFeetPos: THREE.Vector3,
    playerYaw: number,
    sampleGroundY: (x: number, z: number) => number
  ): void {
    this.deployed = true;
    this.prepareElapsedSec = 0;
    this.slamCueFired = false;
    this.lockCueFired = false;
    this.completeCueFired = false;
    this.recoilOffset = 0;
    this.muzzleFlashTimer = 0;
    this.shellDropTimer = 0;
    this.dropShellGroup.visible = false;
    this.muzzleFlashMesh.visible = false;
    this.readyLightMat.color.setHex(0xf59e0b);

    // Place 120mm mortar 2.15m directly ahead of player, grounded on walkable terrain
    const fwdX = -Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    const mx = playerFeetPos.x + fwdX * 2.15;
    const mz = playerFeetPos.z + fwdZ * 2.15;
    const my = sampleGroundY(mx, mz);

    this.root.position.set(mx, my, mz);
    this.currentYaw = playerYaw;
    this.rigPivot.rotation.y = this.currentYaw;
    this.root.visible = true;
    this.applyPreparePose(0);
  }

  public stow(): void {
    this.deployed = false;
    this.prepareElapsedSec = 0;
    this.shellDropTimer = 0;
    this.muzzleFlashTimer = 0;
    this.dropShellGroup.visible = false;
    this.muzzleFlashMesh.visible = false;
    this.root.visible = false;
  }

  public reset(): void {
    this.stow();
    for (const r of this.risingShells) {
      this.sceneRoot.remove(r.group);
    }
    this.risingShells.length = 0;
  }

  /**
   * Triggers the animated 120mm shell-drop into the muzzle bore followed by heavy barrel recoil,
   * upward muzzle fireball, smoke plume, and a visible rising 120mm shell rocketing skyward!
   */
  public triggerRoundFire(onMuzzleSmoke?: (worldPos: THREE.Vector3) => void): void {
    if (!this.deployed) return;
    this.shellDropTimer = 0.22;
    this.dropShellGroup.visible = true;
    this.dropShellGroup.position.set(0, 2.52, 0);

    // Immediate mechanical kick + muzzle blast + launch shell soaring out of the 120mm barrel
    this.recoilOffset = -0.28;
    this.muzzleFlashTimer = 0.16;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMat.opacity = 0.92;

    this.root.updateMatrixWorld(true);
    this.muzzleAnchor.getWorldPosition(this.tmpMuzzlePos);
    this.barrelRecoilGroup.getWorldQuaternion(this.tmpQuat);
    this.tmpMuzzleDir.set(0, 1, 0).applyQuaternion(this.tmpQuat).normalize();

    if (onMuzzleSmoke) {
      for (let i = 0; i < 3; i++) {
        onMuzzleSmoke(
          this.tmpMuzzlePos
            .clone()
            .addScaledVector(this.tmpMuzzleDir, 0.25 + i * 0.45)
        );
      }
    }

    // Spawn rising 120mm shell streaking up into the sky out of the barrel
    const shellGrp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.56, 8), mat);
    shellGrp.add(core);
    shellGrp.position.copy(this.tmpMuzzlePos);
    shellGrp.lookAt(this.tmpMuzzlePos.clone().add(this.tmpMuzzleDir));
    this.sceneRoot.add(shellGrp);

    this.risingShells.push({
      group: shellGrp,
      pos: this.tmpMuzzlePos.clone(),
      vel: this.tmpMuzzleDir.clone().multiplyScalar(92),
      age: 0,
      smokeTimer: 0,
    });
  }

  public update(params: {
    readonly dt: number;
    readonly playerFeetPos: THREE.Vector3;
    readonly playerYaw: number;
    readonly targetXZ: readonly [number, number] | null;
    readonly sampleGroundY: (x: number, z: number) => number;
    readonly callbacks?: MortarPrepareCallbacks;
  }): void {
    const dt = Math.max(0, Math.min(0.1, params.dt));

    // Always step rising skyward launch shells even if player already stowed slot 4
    for (let i = this.risingShells.length - 1; i >= 0; i--) {
      const rs = this.risingShells[i];
      rs.age += dt;
      rs.pos.addScaledVector(rs.vel, dt);
      rs.group.position.copy(rs.pos);
      rs.smokeTimer += dt;
      if (rs.smokeTimer >= 0.025) {
        rs.smokeTimer = 0;
        params.callbacks?.onMuzzleSmoke?.(rs.pos.clone());
      }
      if (rs.age >= 1.55) {
        this.sceneRoot.remove(rs.group);
        this.risingShells.splice(i, 1);
      }
    }

    if (!this.deployed) return;

    // If player walks >4.8m away from the mortar while keeping [4] equipped, smoothly relocate ahead
    const distFromPlayer = Math.hypot(
      this.root.position.x - params.playerFeetPos.x,
      this.root.position.z - params.playerFeetPos.z
    );
    if (distFromPlayer > 4.8) {
      const fwdX = -Math.sin(params.playerYaw);
      const fwdZ = -Math.cos(params.playerYaw);
      const nx = params.playerFeetPos.x + fwdX * 2.15;
      const nz = params.playerFeetPos.z + fwdZ * 2.15;
      this.root.position.set(nx, params.sampleGroundY(nx, nz), nz);
    }

    // Advance 3-stage mortar prepare animation
    if (this.prepareElapsedSec < ArtilleryMortarVisual.PREPARE_DURATION_SEC) {
      this.prepareElapsedSec = Math.min(
        ArtilleryMortarVisual.PREPARE_DURATION_SEC,
        this.prepareElapsedSec + dt
      );
      const norm = this.prepareElapsedSec / ArtilleryMortarVisual.PREPARE_DURATION_SEC;
      this.applyPreparePose(norm);

      if (!this.slamCueFired && norm >= 0.28) {
        this.slamCueFired = true;
        params.callbacks?.onBaseplateSlam?.(this.root.position.clone());
        params.callbacks?.onMuzzleSmoke?.(this.root.position.clone().add(new THREE.Vector3(0, 0.2, 0)));
      }
      if (!this.lockCueFired && norm >= 0.68) {
        this.lockCueFired = true;
        params.callbacks?.onBarrelLock?.(this.root.position.clone());
      }
      if (!this.completeCueFired && norm >= 1.0) {
        this.completeCueFired = true;
        this.readyLightMat.color.setHex(0x22c55e);
        params.callbacks?.onPrepareComplete?.(this.root.position.clone());
      }
    } else {
      // Prepared: smoothly traverse azimuth & elevation toward pinned map target or player aim
      let desiredYaw = params.playerYaw;
      let desiredElev = 0.44; // ~65 deg above horizontal (rotation.x = -0.44 tilts forward toward -Z)
      if (params.targetXZ) {
        const dx = params.targetXZ[0] - this.root.position.x;
        const dz = params.targetXZ[1] - this.root.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 4) {
          desiredYaw = Math.atan2(-dx, -dz);
          // Steeper elevation for short range, flatter for long range
          desiredElev = THREE.MathUtils.clamp(0.24 + (dist / 650) * 0.34, 0.24, 0.58);
        }
      }
      this.currentYaw = lerpAngle(this.currentYaw, desiredYaw, Math.min(1, dt * 6.5));
      this.currentElevationRad = THREE.MathUtils.lerp(
        this.currentElevationRad,
        desiredElev,
        Math.min(1, dt * 5.0)
      );
      this.rigPivot.rotation.y = this.currentYaw;
      this.barrelPivot.rotation.x = -this.currentElevationRad;
    }

    // Animate 120mm shell sliding down muzzle bore
    if (this.shellDropTimer > 0) {
      this.shellDropTimer = Math.max(0, this.shellDropTimer - dt);
      const p = 1 - this.shellDropTimer / 0.22;
      this.dropShellGroup.position.set(0, THREE.MathUtils.lerp(2.55, 1.55, p), 0);
      if (this.shellDropTimer === 0) {
        this.dropShellGroup.visible = false;
      }
    }

    // Spring-damper barrel recoil recovery
    this.recoilOffset = THREE.MathUtils.damp(this.recoilOffset, 0, 11, dt);
    this.barrelRecoilGroup.position.y = this.recoilOffset;

    // Fade upward muzzle fireball
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      const frac = this.muzzleFlashTimer / 0.16;
      this.muzzleFlashMat.opacity = frac * 0.92;
      this.muzzleFlashMesh.scale.set(0.85 + (1 - frac) * 0.55, 0.9 + (1 - frac) * 0.65, 0.85 + (1 - frac) * 0.55);
      if (this.muzzleFlashTimer === 0) {
        this.muzzleFlashMesh.visible = false;
      }
    }
  }

  private applyPreparePose(norm: number): void {
    // Stage 1 (0 -> 0.35): Baseplate drops from 0.65m down to 0, bipod legs unfold outward
    const s1 = easeOutCubic(norm / 0.35);
    this.baseplateGroup.position.y = (1 - s1) * 0.65;
    this.bipodLeftLeg.rotation.z = (1 - s1) * 0.48;
    this.bipodRightLeg.rotation.z = -(1 - s1) * 0.48;
    this.bipodLeftLeg.scale.y = 0.45 + s1 * 0.55;
    this.bipodRightLeg.scale.y = 0.45 + s1 * 0.55;

    // Stage 2 (0.35 -> 0.72): 120mm barrel swings up from folded carry (-1.32 rad) to firing (-0.44 rad)
    const s2 = easeInOutQuad((norm - 0.35) / 0.37);
    this.currentElevationRad = THREE.MathUtils.lerp(1.32, 0.44, s2);
    this.barrelPivot.rotation.x = -this.currentElevationRad;

    // Stage 3 (0.72 -> 1.0): Optical sight flips up cleanly into position
    const s3 = easeOutCubic((norm - 0.72) / 0.28);
    this.sightGroup.scale.setScalar(0.35 + s3 * 0.65);
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
