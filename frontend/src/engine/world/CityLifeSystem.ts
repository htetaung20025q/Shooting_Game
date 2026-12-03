import * as THREE from 'three';
import { BAGO_EAST_BASES, getBagoEastServerBundle } from '../../../../shared/mapLayout';
import { sampleBagoEastWalkableHeight } from '../../../../shared/terrainMath';

export interface CityLifeMapMarker {
  readonly x: number;
  readonly z: number;
  readonly kind: 'CIVILIAN' | 'CAR' | 'MOTORCYCLE';
}

interface RoadPath {
  readonly pts: ReadonlyArray<readonly [number, number]>;
  readonly segLens: readonly number[];
  readonly totalLen: number;
  readonly isArterial: boolean;
}

interface CivilianWalker {
  readonly root: THREE.Group;
  readonly leftLeg: THREE.Mesh;
  readonly rightLeg: THREE.Mesh;
  readonly leftArm: THREE.Mesh;
  readonly rightArm: THREE.Mesh;
  readonly path: RoadPath;
  distAlong: number;
  dir: 1 | -1;
  readonly sideOffset: number;
  readonly walkSpeed: number;
  phase: number;
  fleeTimer: number;
  fleeDirX: number;
  fleeDirZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface CivilianVehicleAgent {
  readonly kind: 'CAR' | 'MOTORCYCLE';
  readonly root: THREE.Group;
  readonly wheels: readonly THREE.Mesh[];
  readonly path: RoadPath;
  distAlong: number;
  dir: 1 | -1;
  readonly laneOffset: number;
  readonly cruiseSpeed: number;
  currentSpeed: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isInsideMilitaryBase(x: number, z: number): boolean {
  const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
  if (
    Math.abs(x - tc.centerX) < tc.halfX + 8 &&
    Math.abs(z - tc.centerZ) < tc.halfZ + 8
  ) {
    return true;
  }
  const eo = BAGO_EAST_BASES.EAO_OUTPOST;
  if (
    Math.abs(x - eo.centerX) < eo.halfX + 6 &&
    Math.abs(z - eo.centerZ) < eo.halfZ + 6
  ) {
    return true;
  }
  return false;
}

function samplePathPose(
  path: RoadPath,
  distAlong: number,
  dir: 1 | -1,
  lateralOffset: number
): { x: number; z: number; yaw: number } {
  const clamped = Math.max(0, Math.min(path.totalLen, distAlong));
  let acc = 0;
  let segIdx = 0;
  for (let i = 0; i < path.segLens.length; i++) {
    if (acc + path.segLens[i] >= clamped || i === path.segLens.length - 1) {
      segIdx = i;
      break;
    }
    acc += path.segLens[i];
  }
  const segLen = Math.max(0.001, path.segLens[segIdx]);
  const t = Math.max(0, Math.min(1, (clamped - acc) / segLen));
  const p0 = path.pts[segIdx];
  const p1 = path.pts[segIdx + 1];
  const dx = (p1[0] - p0[0]) * dir;
  const dz = (p1[1] - p0[1]) * dir;
  const len = Math.max(0.001, Math.hypot(dx, dz));
  // Right-hand side perpendicular in XZ plane
  const rx = -dz / len;
  const rz = dx / len;
  const x = p0[0] + (p1[0] - p0[0]) * t + rx * lateralOffset;
  const z = p0[1] + (p1[1] - p0[1]) * t + rz * lateralOffset;
  const yaw = Math.atan2(-dx, -dz);
  return { x, z, yaw };
}

/**
 * Ambient Living-City System for real-world GIS urban maps (`bago_east`).
 * Spawns local Myanmar civilians (`ဒေသခံပြည်သူများ`), civilian cars, and civilian motorcycles
 * strictly along real OSM road polylines and grounded to the Copernicus DEM walkable heightfield.
 */
export class CityLifeSystem {
  public readonly root = new THREE.Group();
  private readonly civilians: CivilianWalker[] = [];
  private readonly vehicles: CivilianVehicleAgent[] = [];
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private active = false;

  public constructor() {
    this.root.name = 'CityLifeSystem_BagoEast';
  }

  public get counts(): {
    readonly civilians: number;
    readonly cars: number;
    readonly motorcycles: number;
    readonly trees: number;
    readonly streetLamps: number;
  } {
    let cars = 0;
    let motorcycles = 0;
    for (const v of this.vehicles) {
      if (v.kind === 'CAR') cars++;
      else motorcycles++;
    }
    return {
      civilians: this.civilians.length,
      cars,
      motorcycles,
      trees: this.treeCount,
      streetLamps: this.streetLampCount,
    };
  }

  private treeCount = 0;
  private streetLampCount = 0;

  public spawnForBagoEast(
    civilianCount = 96,
    carCount = 28,
    motorcycleCount = 54
  ): void {
    this.dispose();
    const bundle = getBagoEastServerBundle();
    const rand = seededRandom(20261202);

    // Filter real OSM roads inside the active urban core, excluding roads cutting straight through bases
    const roadPaths: RoadPath[] = [];
    for (const r of bundle.roads2d) {
      if (r.pts.length < 2) continue;
      const segLens: number[] = [];
      let totalLen = 0;
      let insideCore = false;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const len = Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
        segLens.push(len);
        totalLen += len;
        if (Math.abs(r.pts[i][0]) < 780 && Math.abs(r.pts[i][1]) < 620) {
          insideCore = true;
        }
      }
      if (!insideCore || totalLen < 45) continue;
      const mid = r.pts[Math.floor(r.pts.length * 0.5)];
      if (isInsideMilitaryBase(mid[0], mid[1])) continue;
      const isArterial =
        r.hw === 'trunk' || r.hw === 'primary' || r.hw === 'secondary' || r.hw === 'tertiary';
      roadPaths.push({ pts: r.pts, segLens, totalLen, isArterial });
    }

    if (roadPaths.length === 0) return;

    // Sort longest & arterial roads first for rich traffic corridors near central Bago & Clock Tower
    roadPaths.sort((a, b) => (b.isArterial ? 200 : 0) + b.totalLen - ((a.isArterial ? 200 : 0) + a.totalLen));

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedGeos.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.ownedMats.push(m);
      return m;
    };

    // Shared Civilian Geometries & Myanmar Attire Palette (realistic multi-part figures)
    const headGeo = trackGeo(new THREE.SphereGeometry(0.142, 10, 8));
    const neckGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 0.10, 6));
    const hairGeo = trackGeo(new THREE.SphereGeometry(0.150, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.58));
    const hairBunGeo = trackGeo(new THREE.SphereGeometry(0.068, 6, 6));
    const torsoGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.50, 0.21));
    const longyiGeo = trackGeo(new THREE.CylinderGeometry(0.165, 0.21, 0.74, 10));
    const legGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.50, 0.11));
    const shoeGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.07, 0.20));
    const armGeo = trackGeo(new THREE.BoxGeometry(0.092, 0.44, 0.092));
    const bagGeo = trackGeo(new THREE.BoxGeometry(0.10, 0.28, 0.24));
    const bambooHatGeo = trackGeo(new THREE.ConeGeometry(0.32, 0.14, 10));
    const umbrellaCanopyGeo = trackGeo(new THREE.ConeGeometry(0.58, 0.24, 10));
    const umbrellaPoleGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.94, 6));

    const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc9966b, roughness: 0.80 }));
    const hairMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x181614, roughness: 0.88 }));
    const bambooMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc9a86a, roughness: 0.86, side: THREE.DoubleSide }));
    const shoeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x26292d, roughness: 0.88 }));
    const bagMats = [0x8b4513, 0x1e3a5f, 0x991b1b, 0x3f6212].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.82 }))
    );
    const shirtMats = [0xf2efe9, 0x9ec5d6, 0xe8d49a, 0xd8a8b2, 0xa8cbb0, 0xe3b888, 0xc4b5fd, 0xfca5a5].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.84 }))
    );
    const longyiMats = [0x6e2629, 0x1f3a52, 0x2c4a34, 0x5c3e26, 0x3a2d4c, 0x7a4b24, 0x164e63, 0x7c2d12].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.88 }))
    );
    const umbrellaMats = [0xc93b3b, 0x2e6b9e, 0xd9a12b, 0x3b8a57, 0x8b3a8b].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72, side: THREE.DoubleSide }))
    );

    // 1. Spawn Abundant Realistic Local Myanmar Civilians (ဒေသခံပြည်သူများ)
    for (let i = 0; i < civilianCount; i++) {
      const path = roadPaths[i % roadPaths.length];
      const distAlong = rand() * path.totalLen;
      const dir: 1 | -1 = rand() < 0.5 ? 1 : -1;
      const sideOffset = (rand() < 0.5 ? 1 : -1) * (path.isArterial ? 4.8 + rand() * 0.9 : 3.0 + rand() * 0.6);
      const pose = samplePathPose(path, distAlong, dir, sideOffset);
      const y = sampleBagoEastWalkableHeight(pose.x, pose.z) + 0.04;

      const root = new THREE.Group();
      const shirtMat = shirtMats[i % shirtMats.length];
      const longyiMat = longyiMats[(i * 3 + 1) % longyiMats.length];

      const leftLeg = new THREE.Mesh(legGeo, longyiMat);
      leftLeg.position.set(-0.08, 0.27, 0);
      const leftShoe = new THREE.Mesh(shoeGeo, shoeMat);
      leftShoe.position.set(0, -0.22, -0.03);
      leftLeg.add(leftShoe);

      const rightLeg = new THREE.Mesh(legGeo, longyiMat);
      rightLeg.position.set(0.08, 0.27, 0);
      const rightShoe = new THREE.Mesh(shoeGeo, shoeMat);
      rightShoe.position.set(0, -0.22, -0.03);
      rightLeg.add(rightShoe);

      const longyi = new THREE.Mesh(longyiGeo, longyiMat);
      longyi.position.y = 0.55;

      const torso = new THREE.Mesh(torsoGeo, shirtMat);
      torso.position.y = 1.12;
      torso.castShadow = i < 24;

      const neck = new THREE.Mesh(neckGeo, skinMat);
      neck.position.y = 1.40;

      const leftArm = new THREE.Mesh(armGeo, shirtMat);
      leftArm.position.set(-0.245, 1.08, 0);
      const rightArm = new THREE.Mesh(armGeo, shirtMat);
      rightArm.position.set(0.245, 1.08, 0);

      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.54;
      const hair = new THREE.Mesh(hairGeo, hairMat);
      hair.position.y = 1.56;

      root.add(leftLeg, rightLeg, longyi, torso, neck, leftArm, rightArm, head, hair);

      // Authentic Myanmar details: hair bun (female htamein), conical bamboo hat (ခမောက်), sun umbrella, or market bag
      if (i % 2 === 1) {
        const bun = new THREE.Mesh(hairBunGeo, hairMat);
        bun.position.set(0, 1.56, 0.14);
        root.add(bun);
      }
      if (i % 5 === 0) {
        const hat = new THREE.Mesh(bambooHatGeo, bambooMat);
        hat.position.set(0, 1.67, 0);
        root.add(hat);
      } else if (i % 4 === 1) {
        const pole = new THREE.Mesh(umbrellaPoleGeo, hairMat);
        pole.position.set(0.25, 1.58, -0.06);
        const canopy = new THREE.Mesh(umbrellaCanopyGeo, umbrellaMats[i % umbrellaMats.length]);
        canopy.position.set(0.25, 2.04, -0.06);
        root.add(pole, canopy);
      }
      if (i % 3 === 0) {
        const bag = new THREE.Mesh(bagGeo, bagMats[i % bagMats.length]);
        bag.position.set(-0.24, 0.92, 0.04);
        root.add(bag);
      }

      root.position.set(pose.x, y, pose.z);
      root.rotation.y = pose.yaw;
      this.root.add(root);

      this.civilians.push({
        root,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        path,
        distAlong,
        dir,
        sideOffset,
        walkSpeed: 1.25 + rand() * 0.65,
        phase: rand() * Math.PI * 2,
        fleeTimer: 0,
        fleeDirX: 0,
        fleeDirZ: 1,
        x: pose.x,
        y,
        z: pose.z,
        yaw: pose.yaw,
      });
    }

    // Shared Vehicle Geometries & Materials
    const carBodyGeo = trackGeo(new THREE.BoxGeometry(1.76, 0.68, 4.15));
    const carCabinGeo = trackGeo(new THREE.BoxGeometry(1.52, 0.58, 2.05));
    const carWheelGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10));
    carWheelGeo.rotateZ(Math.PI * 0.5);
    const headlightGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.14, 0.08));

    const tireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.9 }));
    const glassMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1c2b36, roughness: 0.18, metalness: 0.55 })
    );
    const headLightMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff3cc,
        emissive: 0xffdd99,
        emissiveIntensity: 0.65,
        roughness: 0.3,
      })
    );
    const tailLightMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xcc2222,
        emissive: 0xaa1111,
        emissiveIntensity: 0.55,
        roughness: 0.4,
      })
    );
    const carPaintMats = [
      0xebecee, // White Toyota sedan/Probox
      0xb9c0c7, // Silver
      0xc4342d, // Myanmar taxi red
      0x2f5578, // Metallic blue
      0x3a3f45, // Charcoal
      0xd8c9a8, // Champagne beige
    ].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.36, metalness: 0.42 }))
    );

    // 2. Spawn Realistic Myanmar Civilian Vehicles (Sedans, White HiAce Vans & Blue Light Trucks)
    const bumperGeo = trackGeo(new THREE.BoxGeometry(1.78, 0.22, 0.16));
    const rimGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.26, 8));
    rimGeo.rotateZ(Math.PI * 0.5);
    const chromeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.25, metalness: 0.85 }));
    const bumperMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.72, metalness: 0.2 }));
    const vanBodyGeo = trackGeo(new THREE.BoxGeometry(1.84, 1.24, 4.45));
    const vanGlassGeo = trackGeo(new THREE.BoxGeometry(1.88, 0.56, 3.65));
    const sedanRoofGeo = trackGeo(new THREE.BoxGeometry(1.46, 0.09, 1.85));
    const mirrorGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.10, 0.12));

    const vehicleRoads = roadPaths.filter((p) => p.totalLen >= 75);
    const carPool = vehicleRoads.length > 0 ? vehicleRoads : roadPaths;
    for (let i = 0; i < carCount; i++) {
      const path = carPool[i % carPool.length];
      const distAlong = rand() * path.totalLen;
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = path.isArterial ? 2.25 : 1.45;
      const pose = samplePathPose(path, distAlong, dir, laneOffset);
      const y = sampleBagoEastWalkableHeight(pose.x, pose.z) + 0.04;

      const root = new THREE.Group();
      const isVan = i % 3 === 1;
      const paintMat = carPaintMats[i % carPaintMats.length];

      if (isVan) {
        // Myanmar HiAce Van / Light Commercial Mini-Bus
        const vanBody = new THREE.Mesh(vanBodyGeo, paintMat);
        vanBody.position.y = 1.02;
        vanBody.castShadow = i < 12;
        vanBody.receiveShadow = true;
        const vanGlass = new THREE.Mesh(vanGlassGeo, glassMat);
        vanGlass.position.set(0, 1.28, -0.18);
        root.add(vanBody, vanGlass);
      } else {
        // Myanmar Sedan / Taxi / Probox
        const body = new THREE.Mesh(carBodyGeo, paintMat);
        body.position.y = 0.66;
        body.castShadow = i < 12;
        body.receiveShadow = true;
        const cabin = new THREE.Mesh(carCabinGeo, glassMat);
        cabin.position.set(0, 1.24, 0.12);
        const roof = new THREE.Mesh(sedanRoofGeo, paintMat);
        roof.position.set(0, 1.55, 0.12);
        root.add(body, cabin, roof);
      }

      // Bumpers, side mirrors, headlights & taillights
      const fBump = new THREE.Mesh(bumperGeo, bumperMat);
      fBump.position.set(0, 0.42, isVan ? -2.24 : -2.10);
      const rBump = new THREE.Mesh(bumperGeo, bumperMat);
      rBump.position.set(0, 0.42, isVan ? 2.24 : 2.10);
      const mirL = new THREE.Mesh(mirrorGeo, bumperMat);
      mirL.position.set(-0.96, 1.12, -0.78);
      const mirR = new THREE.Mesh(mirrorGeo, bumperMat);
      mirR.position.set(0.96, 1.12, -0.78);

      const zEnd = isVan ? 2.22 : 2.06;
      const hlL = new THREE.Mesh(headlightGeo, headLightMat);
      hlL.position.set(-0.62, 0.72, -zEnd);
      const hlR = new THREE.Mesh(headlightGeo, headLightMat);
      hlR.position.set(0.62, 0.72, -zEnd);
      const tlL = new THREE.Mesh(headlightGeo, tailLightMat);
      tlL.position.set(-0.62, 0.72, zEnd);
      const tlR = new THREE.Mesh(headlightGeo, tailLightMat);
      tlR.position.set(0.62, 0.72, zEnd);

      const wheelOffsets: ReadonlyArray<readonly [number, number, number]> = [
        [-0.86, 0.34, -1.26],
        [0.86, 0.34, -1.26],
        [-0.86, 0.34, 1.26],
        [0.86, 0.34, 1.26],
      ];
      const wheels: THREE.Mesh[] = [];
      for (const [wx, wy, wz] of wheelOffsets) {
        const w = new THREE.Mesh(carWheelGeo, tireMat);
        w.position.set(wx, wy, wz);
        const rim = new THREE.Mesh(rimGeo, chromeMat);
        w.add(rim);
        root.add(w);
        wheels.push(w);
      }

      root.add(fBump, rBump, mirL, mirR, hlL, hlR, tlL, tlR);
      root.position.set(pose.x, y, pose.z);
      root.rotation.y = pose.yaw;
      this.root.add(root);

      this.vehicles.push({
        kind: 'CAR',
        root,
        wheels,
        path,
        distAlong,
        dir,
        laneOffset,
        cruiseSpeed: 6.5 + rand() * 3.8,
        currentSpeed: 6.5,
        x: pose.x,
        y,
        z: pose.z,
        yaw: pose.yaw,
      });
    }

    // Shared Realistic Myanmar Motorcycle (Honda Wave / Click / Kenbo 125 Style) Geometries & Materials
    const motoWheelGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.11, 12));
    motoWheelGeo.rotateZ(Math.PI * 0.5);
    const motoRimGeo = trackGeo(new THREE.CylinderGeometry(0.17, 0.17, 0.125, 8));
    motoRimGeo.rotateZ(Math.PI * 0.5);
    const motoFrameGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.30, 1.18));
    const motoShieldGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.52, 0.16));
    const motoForkGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.68, 6));
    const motoFenderGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.07, 0.42));
    const motoSeatGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.12, 0.68));
    const motoExhaustGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.68, 6));
    motoExhaustGeo.rotateX(Math.PI * 0.5);
    const motoHandleGeo = trackGeo(new THREE.BoxGeometry(0.72, 0.05, 0.06));
    const motoMirrorStemGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.20, 4));
    const motoMirrorHeadGeo = trackGeo(new THREE.BoxGeometry(0.10, 0.06, 0.03));
    const helmetGeo = trackGeo(new THREE.SphereGeometry(0.165, 10, 8));
    const visorGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.09, 0.10));
    const seatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.85 }));
    const motoPaintMats = [0xb82924, 0x1d4d82, 0x222629, 0x2d6b44, 0xd99b1e, 0xe2e8f0, 0x7c2d12].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.34, metalness: 0.52 }))
    );
    const helmetMats = [0x1f2328, 0xd8322c, 0x2a5ea8, 0xedeae4, 0xeab308, 0x15803d].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.28, metalness: 0.22 }))
    );

    // 3. Spawn Abundant Realistic Myanmar Motorcycles (Honda Wave / Click + Riders & Pillion Passengers)
    for (let i = 0; i < motorcycleCount; i++) {
      const path = carPool[(i * 2 + 1) % carPool.length];
      const distAlong = rand() * path.totalLen;
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = path.isArterial ? 3.25 : 1.9;
      const pose = samplePathPose(path, distAlong, dir, laneOffset);
      const y = sampleBagoEastWalkableHeight(pose.x, pose.z) + 0.04;

      const root = new THREE.Group();
      const mPaint = motoPaintMats[i % motoPaintMats.length];

      // Front & rear spoked alloy-rim wheels
      const wFront = new THREE.Mesh(motoWheelGeo, tireMat);
      wFront.position.set(0, 0.28, -0.64);
      wFront.add(new THREE.Mesh(motoRimGeo, chromeMat));
      const wRear = new THREE.Mesh(motoWheelGeo, tireMat);
      wRear.position.set(0, 0.28, 0.64);
      wRear.add(new THREE.Mesh(motoRimGeo, chromeMat));

      // Chassis body, leg-shield front fairing, front mudguard, chrome fork tubes, saddle & exhaust pipe
      const frame = new THREE.Mesh(motoFrameGeo, mPaint);
      frame.position.set(0, 0.52, 0.06);
      const shield = new THREE.Mesh(motoShieldGeo, mPaint);
      shield.position.set(0, 0.66, -0.42);
      shield.rotation.x = 0.26;
      const fender = new THREE.Mesh(motoFenderGeo, mPaint);
      fender.position.set(0, 0.54, -0.62);
      const forkL = new THREE.Mesh(motoForkGeo, chromeMat);
      forkL.position.set(-0.09, 0.60, -0.54);
      forkL.rotation.x = 0.28;
      const forkR = new THREE.Mesh(motoForkGeo, chromeMat);
      forkR.position.set(0.09, 0.60, -0.54);
      forkR.rotation.x = 0.28;
      const saddle = new THREE.Mesh(motoSeatGeo, seatMat);
      saddle.position.set(0, 0.72, 0.20);
      const exhaust = new THREE.Mesh(motoExhaustGeo, chromeMat);
      exhaust.position.set(0.18, 0.36, 0.42);
      exhaust.rotation.x = -0.14;

      // Handlebars + twin stalk mirrors + LED headlight & red taillight
      const handle = new THREE.Mesh(motoHandleGeo, seatMat);
      handle.position.set(0, 0.98, -0.44);
      for (const mx of [-0.26, 0.26]) {
        const stem = new THREE.Mesh(motoMirrorStemGeo, chromeMat);
        stem.position.set(mx, 1.08, -0.44);
        const mHead = new THREE.Mesh(motoMirrorHeadGeo, seatMat);
        mHead.position.set(mx, 1.18, -0.44);
        root.add(stem, mHead);
      }
      const lamp = new THREE.Mesh(headlightGeo, headLightMat);
      lamp.scale.set(0.75, 0.9, 0.9);
      lamp.position.set(0, 0.90, -0.56);
      const tail = new THREE.Mesh(headlightGeo, tailLightMat);
      tail.scale.set(0.65, 0.7, 0.7);
      tail.position.set(0, 0.68, 0.72);

      // Realistic seated Myanmar rider (leaning forward, hands gripping handlebars, visor helmet)
      const riderShirt = shirtMats[(i + 2) % shirtMats.length];
      const riderTorso = new THREE.Mesh(torsoGeo, riderShirt);
      riderTorso.position.set(0, 1.12, 0.08);
      riderTorso.rotation.x = -0.24;
      const riderArmL = new THREE.Mesh(armGeo, riderShirt);
      riderArmL.position.set(-0.24, 1.06, -0.18);
      riderArmL.rotation.x = Math.PI * 0.36;
      const riderArmR = new THREE.Mesh(armGeo, riderShirt);
      riderArmR.position.set(0.24, 1.06, -0.18);
      riderArmR.rotation.x = Math.PI * 0.36;
      const riderLegs = new THREE.Mesh(longyiGeo, longyiMats[i % longyiMats.length]);
      riderLegs.scale.set(1.05, 0.62, 1.05);
      riderLegs.position.set(0, 0.74, 0.08);
      const riderHelmet = new THREE.Mesh(helmetGeo, helmetMats[i % helmetMats.length]);
      riderHelmet.position.set(0, 1.52, -0.02);
      const riderVisor = new THREE.Mesh(visorGeo, glassMat);
      riderVisor.position.set(0, 1.51, -0.14);

      root.add(
        wFront, wRear, frame, shield, fender, forkL, forkR, saddle, exhaust,
        handle, lamp, tail, riderTorso, riderArmL, riderArmR, riderLegs, riderHelmet, riderVisor
      );

      // ~40% of Eastern Bago motorcycles carry a realistic pillion passenger!
      if (i % 5 < 2) {
        const pShirt = shirtMats[(i + 5) % shirtMats.length];
        const pTorso = new THREE.Mesh(torsoGeo, pShirt);
        pTorso.scale.set(0.92, 0.92, 0.92);
        pTorso.position.set(0, 1.14, 0.44);
        pTorso.rotation.x = -0.10;
        const pLegs = new THREE.Mesh(longyiGeo, longyiMats[(i + 3) % longyiMats.length]);
        pLegs.scale.set(0.98, 0.62, 0.98);
        pLegs.position.set(0, 0.76, 0.44);
        const pHelmet = new THREE.Mesh(helmetGeo, helmetMats[(i + 2) % helmetMats.length]);
        pHelmet.position.set(0, 1.52, 0.42);
        root.add(pTorso, pLegs, pHelmet);
      }

      root.position.set(pose.x, y, pose.z);
      root.rotation.y = pose.yaw;
      this.root.add(root);

      this.vehicles.push({
        kind: 'MOTORCYCLE',
        root,
        wheels: [wFront, wRear],
        path,
        distAlong,
        dir,
        laneOffset,
        cruiseSpeed: 8.2 + rand() * 4.4,
        currentSpeed: 8.2,
        x: pose.x,
        y,
        z: pose.z,
        yaw: pose.yaw,
      });
    }

    // 4. GPU-Instanced Myanmar Tropical City Trees (Rain Trees & Palms) + Arterial Streetlamps
    // Strictly enforces global clearance from EVERY road carriageway/sidewalk AND building footprint
    // so ZERO trees or poles ever spawn on roads, intersections, or dual carriageways.
    const treePositions: Array<{ x: number; y: number; z: number; scale: number; yaw: number; tintIdx: number }> = [];
    const lampPositions: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const waterY = bundle.heightfield.waterSurfaceY;
    const minTreeSpacingSq = 15.0 * 15.0;

    // Precompute bounding-box-accelerated clearance check against ALL roads in bundle.roads2d
    const allRoadBounds = bundle.roads2d.map((r) => {
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minZ = Number.POSITIVE_INFINITY;
      let maxZ = Number.NEGATIVE_INFINITY;
      for (const [rx, rz] of r.pts) {
        if (rx < minX) minX = rx;
        if (rx > maxX) maxX = rx;
        if (rz < minZ) minZ = rz;
        if (rz > maxZ) maxZ = rz;
      }
      const hw = r.hw;
      const halfW =
        hw === 'trunk' || hw === 'trunk_link'
          ? 7.5
          : hw === 'primary' || hw === 'primary_link'
            ? 6.5
            : hw === 'secondary' || hw === 'secondary_link'
              ? 5.5
              : hw === 'tertiary'
                ? 4.6
                : 3.6;
      return { pts: r.pts, minX, maxX, minZ, maxZ, halfW };
    });

    const isClearOfAllRoads = (x: number, z: number, extraMarginM: number): boolean => {
      for (let i = 0; i < allRoadBounds.length; i++) {
        const rb = allRoadBounds[i];
        const clearance = rb.halfW + extraMarginM;
        if (
          x < rb.minX - clearance ||
          x > rb.maxX + clearance ||
          z < rb.minZ - clearance ||
          z > rb.maxZ + clearance
        ) {
          continue;
        }
        const clearanceSq = clearance * clearance;
        const pts = rb.pts;
        for (let k = 1; k < pts.length; k++) {
          const ax = pts[k - 1][0];
          const az = pts[k - 1][1];
          const bx = pts[k][0];
          const bz = pts[k][1];
          const abx = bx - ax;
          const abz = bz - az;
          const abLenSq = abx * abx + abz * abz;
          let t = 0;
          if (abLenSq > 1e-5) {
            t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / abLenSq));
          }
          const dx = x - (ax + abx * t);
          const dz = z - (az + abz * t);
          if (dx * dx + dz * dz < clearanceSq) {
            return false;
          }
        }
      }
      return true;
    };

    const isClearOfBuildings = (x: number, z: number, padM: number): boolean => {
      const colliders = bundle.serverColliders ?? [];
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        const r = Math.max(c.halfExtents[0], c.halfExtents[2]) + padM;
        if (Math.abs(x - c.pos[0]) < r && Math.abs(z - c.pos[2]) < r) {
          return false;
        }
      }
      return true;
    };

    for (const path of roadPaths) {
      const stepM = path.isArterial ? 26 : 38;
      // Place trees strictly beyond roadway + curb + sidewalk verge
      const vergeOff = path.isArterial ? 11.5 : 8.2;
      for (let d = 16; d < path.totalLen - 14 && treePositions.length < 340; d += stepM) {
        const side: 1 | -1 = rand() < 0.5 ? 1 : -1;
        const pose = samplePathPose(path, d, 1, side * vergeOff);
        if (Math.abs(pose.x) > 860 || Math.abs(pose.z) > 680) continue;
        if (isInsideMilitaryBase(pose.x, pose.z)) continue;
        if (!isClearOfAllRoads(pose.x, pose.z, 3.8)) continue;
        if (!isClearOfBuildings(pose.x, pose.z, 2.2)) continue;
        const ty = sampleBagoEastWalkableHeight(pose.x, pose.z);
        if (ty < waterY + 0.85) continue;
        let tooClose = false;
        for (let k = Math.max(0, treePositions.length - 48); k < treePositions.length; k++) {
          const dx = treePositions[k].x - pose.x;
          const dz = treePositions[k].z - pose.z;
          if (dx * dx + dz * dz < minTreeSpacingSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        treePositions.push({
          x: pose.x,
          y: ty - 0.15,
          z: pose.z,
          scale: 0.85 + rand() * 0.52,
          yaw: rand() * Math.PI * 2,
          tintIdx: Math.floor(rand() * 3),
        });
      }

      if (path.isArterial) {
        for (let d = 20; d < path.totalLen - 16 && lampPositions.length < 140; d += 38) {
          const pose = samplePathPose(path, d, 1, 8.8);
          if (Math.abs(pose.x) > 840 || Math.abs(pose.z) > 660) continue;
          if (isInsideMilitaryBase(pose.x, pose.z)) continue;
          if (!isClearOfAllRoads(pose.x, pose.z, 1.8)) continue;
          if (!isClearOfBuildings(pose.x, pose.z, 1.0)) continue;
          const ly = sampleBagoEastWalkableHeight(pose.x, pose.z);
          if (ly < waterY + 0.8) continue;
          lampPositions.push({ x: pose.x, y: ly, z: pose.z, yaw: pose.yaw });
        }
      }
    }

    if (treePositions.length > 0) {
      // Merge helper producing clean non-indexed position+normal+uv BufferGeometry (zero attribute mismatch)
      const mergeParts = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
        let totalVerts = 0;
        const normalized = parts.map((raw) => {
          const g = raw.index ? raw.toNonIndexed() : raw;
          if (!g.getAttribute('normal')) g.computeVertexNormals();
          totalVerts += g.getAttribute('position').count;
          if (g !== raw) raw.dispose();
          return g;
        });
        const posArr = new Float32Array(totalVerts * 3);
        const normArr = new Float32Array(totalVerts * 3);
        const uvArr = new Float32Array(totalVerts * 2);
        let vOff = 0;
        for (const g of normalized) {
          const p = g.getAttribute('position');
          const n = g.getAttribute('normal');
          const u = g.getAttribute('uv');
          for (let k = 0; k < p.count; k++) {
            const i3 = (vOff + k) * 3;
            const i2 = (vOff + k) * 2;
            posArr[i3] = p.getX(k);
            posArr[i3 + 1] = p.getY(k);
            posArr[i3 + 2] = p.getZ(k);
            normArr[i3] = n.getX(k);
            normArr[i3 + 1] = n.getY(k);
            normArr[i3 + 2] = n.getZ(k);
            if (u) {
              uvArr[i2] = u.getX(k);
              uvArr[i2 + 1] = u.getY(k);
            }
          }
          vOff += p.count;
          g.dispose();
        }
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
        out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
        out.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
        out.computeBoundingSphere();
        return out;
      };

      // Procedural organic leaf-cluster & grooved bark micro-textures (cached once, disposed cleanly)
      const createFoliageLeafTexture = (): THREE.CanvasTexture | null => {
        if (typeof document === 'undefined') return null;
        const s = 256;
        const c = document.createElement('canvas');
        c.width = s;
        c.height = s;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#a8c298';
        ctx.fillRect(0, 0, s, s);
        const lRand = seededRandom(99123);
        for (let i = 0; i < 650; i++) {
          const lx = lRand() * s;
          const ly = lRand() * s;
          const rx = 5 + lRand() * 11;
          const ry = 3 + lRand() * 6;
          const ang = lRand() * Math.PI;
          const bright = Math.floor(140 + lRand() * 105);
          ctx.fillStyle = `rgb(${Math.floor(bright * 0.78)},${bright},${Math.floor(bright * 0.68)})`;
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(ang);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        this.ownedTextures.push(tex);
        return tex;
      };

      const createBarkTexture = (): THREE.CanvasTexture | null => {
        if (typeof document === 'undefined') return null;
        const s = 128;
        const c = document.createElement('canvas');
        c.width = s;
        c.height = s;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#5c4632';
        ctx.fillRect(0, 0, s, s);
        const bRand = seededRandom(4421);
        for (let x = 0; x < s; x += 4) {
          const v = Math.floor(55 + bRand() * 48);
          ctx.fillStyle = `rgb(${v + 24},${v + 8},${v - 8})`;
          ctx.fillRect(x, 0, 3, s);
        }
        for (let y = 0; y < s; y += 16) {
          ctx.fillStyle = 'rgba(28, 18, 10, 0.32)';
          ctx.fillRect(0, y, s, 3);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2, 4);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        this.ownedTextures.push(tex);
        return tex;
      };

      // 4A. Myanmar Rain Tree (ကုက္ကိုပင်): Buttress roots + forked 4-limb trunk + 8 sculpted irregular leaf clusters
      const rainTrunkParts: THREE.BufferGeometry[] = [];
      const mainStem = new THREE.CylinderGeometry(0.22, 0.42, 3.9, 7);
      mainStem.translate(0, 1.95, 0);
      rainTrunkParts.push(mainStem);
      for (let r = 0; r < 4; r++) {
        const ang = (r / 4) * Math.PI * 2 + 0.35;
        const root = new THREE.CylinderGeometry(0.08, 0.22, 1.35, 5);
        root.rotateZ(0.45);
        root.rotateY(ang);
        root.translate(Math.cos(ang) * 0.28, 0.48, Math.sin(ang) * 0.28);
        rainTrunkParts.push(root);
      }
      const limbSpecs: ReadonlyArray<readonly [number, number, number]> = [
        [0.0, 0.58, 2.3],
        [1.55, 0.52, 2.1],
        [3.15, 0.62, 2.4],
        [4.7, 0.5, 2.0],
      ];
      for (const [ang, tilt, len] of limbSpecs) {
        const limb = new THREE.CylinderGeometry(0.09, 0.17, len, 6);
        limb.translate(0, len * 0.5, 0);
        limb.rotateZ(tilt);
        limb.rotateY(ang);
        limb.translate(0, 3.35, 0);
        rainTrunkParts.push(limb);
      }
      const rainTrunkGeo = trackGeo(mergeParts(rainTrunkParts));

      const rainCrownParts: THREE.BufferGeometry[] = [];
      const clusterSpecs: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
        [0.0, 6.2, 0.0, 2.35, 1.25, 2.35],
        [1.95, 5.45, 0.35, 1.85, 1.05, 1.75],
        [-1.85, 5.35, -0.45, 1.95, 1.08, 1.85],
        [0.45, 5.5, 1.85, 1.8, 1.02, 1.85],
        [-0.55, 5.4, -1.85, 1.75, 1.0, 1.8],
        [1.45, 4.95, -1.35, 1.45, 0.85, 1.45],
        [-1.4, 5.0, 1.35, 1.5, 0.88, 1.45],
        [0.2, 6.75, -0.15, 1.45, 0.78, 1.45],
      ];
      const dispRand = seededRandom(7731);
      for (const [cx, cy, cz, sx, sy, sz] of clusterSpecs) {
        const cl = new THREE.IcosahedronGeometry(1.0, 1);
        const pos = cl.getAttribute('position');
        for (let vi = 0; vi < pos.count; vi++) {
          const jitter = 0.84 + dispRand() * 0.32;
          pos.setXYZ(
            vi,
            pos.getX(vi) * sx * jitter + cx,
            pos.getY(vi) * sy * jitter + cy,
            pos.getZ(vi) * sz * jitter + cz
          );
        }
        cl.computeVertexNormals();
        rainCrownParts.push(cl);
      }
      const rainCrownGeo = trackGeo(mergeParts(rainCrownParts));

      // 4B. Myanmar Tropical Coconut Palm (အုန်းပင်): 7-segment gently curved trunk + 10 arching 3D feathered fronds
      const palmTrunkParts: THREE.BufferGeometry[] = [];
      const segs = 7;
      for (let s = 0; s < segs; s++) {
        const y0 = s * 1.15;
        const curveX = Math.sin((s / segs) * 1.15) * 0.65;
        const rBot = 0.25 - s * 0.018;
        const rTop = 0.23 - s * 0.018;
        const seg = new THREE.CylinderGeometry(rTop, rBot, 1.22, 6);
        seg.rotateZ(-0.08 * (1 - s / segs));
        seg.translate(curveX, y0 + 0.58, 0);
        palmTrunkParts.push(seg);
      }
      const palmTopX = Math.sin(1.15) * 0.65;
      const palmTopY = segs * 1.15;
      for (let cn = 0; cn < 4; cn++) {
        const a = (cn / 4) * Math.PI * 2;
        const nut = new THREE.IcosahedronGeometry(0.18, 0);
        nut.translate(palmTopX + Math.cos(a) * 0.24, palmTopY - 0.12, Math.sin(a) * 0.24);
        palmTrunkParts.push(nut);
      }
      const palmTrunkGeo = trackGeo(mergeParts(palmTrunkParts));

      const palmCrownParts: THREE.BufferGeometry[] = [];
      for (let f = 0; f < 10; f++) {
        const yaw = (f / 10) * Math.PI * 2 + (f % 2 === 0 ? 0.08 : -0.08);
        const tierLift = f % 2 === 0 ? 0.34 : -0.08;
        // Inner rising frond half + outer drooping feathered frond tip
        const innerBlade = new THREE.BoxGeometry(0.62, 0.06, 1.85);
        innerBlade.translate(0, 0, 0.92);
        innerBlade.rotateX(-0.32 - tierLift);
        innerBlade.rotateY(yaw);
        innerBlade.translate(palmTopX, palmTopY + 0.15, 0);
        palmCrownParts.push(innerBlade);

        const outerBlade = new THREE.BoxGeometry(0.46, 0.05, 1.75);
        outerBlade.translate(0, 0, 0.85);
        outerBlade.rotateX(0.48 - tierLift * 0.5);
        outerBlade.rotateY(yaw);
        outerBlade.translate(
          palmTopX + Math.sin(yaw) * 1.65,
          palmTopY + 0.58 + tierLift * 0.8,
          Math.cos(yaw) * 1.65
        );
        palmCrownParts.push(outerBlade);
      }
      const palmCrownGeo = trackGeo(mergeParts(palmCrownParts));

      const leafTex = createFoliageLeafTexture();
      const barkTex = createBarkTexture();
      const trunkMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: barkTex ? 0xd8c8b6 : 0x523c28,
          ...(barkTex ? { map: barkTex, bumpMap: barkTex, bumpScale: 0.16 } : {}),
          roughness: 0.94,
        })
      );
      const rainCrownMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          ...(leafTex ? { map: leafTex, bumpMap: leafTex, bumpScale: 0.22 } : {}),
          roughness: 0.84,
        })
      );
      const palmCrownMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          ...(leafTex ? { map: leafTex } : {}),
          roughness: 0.78,
          side: THREE.DoubleSide,
        })
      );

      // Split deterministically: ~70% Rain Trees (ကုက္ကိုပင်) + ~30% Coconut Palms (အုန်းပင်)
      const rainList: typeof treePositions = [];
      const palmList: typeof treePositions = [];
      for (let i = 0; i < treePositions.length; i++) {
        if (i % 10 < 3) palmList.push(treePositions[i]);
        else rainList.push(treePositions[i]);
      }

      const dummy = new THREE.Object3D();
      const rainPalette = [
        new THREE.Color(0x2d5e26),
        new THREE.Color(0x3a6f2e),
        new THREE.Color(0x254f23),
      ];
      const palmPalette = [
        new THREE.Color(0x3f782b),
        new THREE.Color(0x4b8732),
        new THREE.Color(0x336924),
      ];

      if (rainList.length > 0) {
        const rTrunkInst = new THREE.InstancedMesh(rainTrunkGeo, trunkMat, rainList.length);
        const rCrownInst = new THREE.InstancedMesh(rainCrownGeo, rainCrownMat, rainList.length);
        rTrunkInst.castShadow = true;
        rTrunkInst.receiveShadow = true;
        rCrownInst.castShadow = true;
        rCrownInst.receiveShadow = true;
        for (let i = 0; i < rainList.length; i++) {
          const tp = rainList[i];
          dummy.position.set(tp.x, tp.y, tp.z);
          dummy.rotation.set(0, tp.yaw, 0);
          dummy.scale.setScalar(tp.scale);
          dummy.updateMatrix();
          rTrunkInst.setMatrixAt(i, dummy.matrix);
          rCrownInst.setMatrixAt(i, dummy.matrix);
          rCrownInst.setColorAt(i, rainPalette[tp.tintIdx]);
        }
        rTrunkInst.instanceMatrix.needsUpdate = true;
        rCrownInst.instanceMatrix.needsUpdate = true;
        if (rCrownInst.instanceColor) rCrownInst.instanceColor.needsUpdate = true;
        this.root.add(rTrunkInst, rCrownInst);
      }

      if (palmList.length > 0) {
        const pTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, palmList.length);
        const pCrownInst = new THREE.InstancedMesh(palmCrownGeo, palmCrownMat, palmList.length);
        pTrunkInst.castShadow = true;
        pTrunkInst.receiveShadow = true;
        pCrownInst.castShadow = true;
        pCrownInst.receiveShadow = true;
        for (let i = 0; i < palmList.length; i++) {
          const tp = palmList[i];
          dummy.position.set(tp.x, tp.y, tp.z);
          dummy.rotation.set(0, tp.yaw, 0);
          dummy.scale.setScalar(tp.scale * 0.95);
          dummy.updateMatrix();
          pTrunkInst.setMatrixAt(i, dummy.matrix);
          pCrownInst.setMatrixAt(i, dummy.matrix);
          pCrownInst.setColorAt(i, palmPalette[tp.tintIdx]);
        }
        pTrunkInst.instanceMatrix.needsUpdate = true;
        pCrownInst.instanceMatrix.needsUpdate = true;
        if (pCrownInst.instanceColor) pCrownInst.instanceColor.needsUpdate = true;
        this.root.add(pTrunkInst, pCrownInst);
      }

      this.treeCount = treePositions.length;
    }

    if (lampPositions.length > 0) {
      const poleGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.11, 6.2, 6));
      poleGeo.translate(0, 3.1, 0);
      const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b5258, metalness: 0.65, roughness: 0.45 }));
      const bulbGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.16, 0.28));
      bulbGeo.translate(-0.35, 6.1, 0);
      const bulbMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xfff0c2,
          emissive: 0xffd27a,
          emissiveIntensity: 0.75,
          roughness: 0.3,
        })
      );
      const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
      const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < lampPositions.length; i++) {
        const lp = lampPositions[i];
        dummy.position.set(lp.x, lp.y, lp.z);
        dummy.rotation.set(0, lp.yaw, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);
        bulbInst.setMatrixAt(i, dummy.matrix);
      }
      poleInst.instanceMatrix.needsUpdate = true;
      bulbInst.instanceMatrix.needsUpdate = true;
      this.root.add(poleInst, bulbInst);
      this.streetLampCount = lampPositions.length;
    }

    this.active = true;
  }

  public notifyGunfire(origin: THREE.Vector3): void {
    if (!this.active) return;
    const panicRadSq = 48 * 48;
    for (const civ of this.civilians) {
      const dx = civ.x - origin.x;
      const dz = civ.z - origin.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < panicRadSq) {
        const len = Math.max(0.01, Math.sqrt(dSq));
        civ.fleeDirX = dx / len;
        civ.fleeDirZ = dz / len;
        civ.fleeTimer = 6.5;
      }
    }
  }

  public update(dt: number, playerPos: THREE.Vector3): void {
    if (!this.active || dt <= 0) return;
    const clampedDt = Math.min(dt, 0.1);

    // 1. Update Local Civilians
    for (const civ of this.civilians) {
      const distToPlayerSq =
        (civ.x - playerPos.x) * (civ.x - playerPos.x) +
        (civ.z - playerPos.z) * (civ.z - playerPos.z);

      if (civ.fleeTimer > 0) {
        civ.fleeTimer = Math.max(0, civ.fleeTimer - clampedDt);
        const fleeSpeed = 3.8;
        const nx = THREE.MathUtils.clamp(civ.x + civ.fleeDirX * fleeSpeed * clampedDt, -980, 980);
        const nz = THREE.MathUtils.clamp(civ.z + civ.fleeDirZ * fleeSpeed * clampedDt, -740, 740);
        if (!isInsideMilitaryBase(nx, nz)) {
          civ.x = nx;
          civ.z = nz;
        }
        civ.yaw = Math.atan2(-civ.fleeDirX, -civ.fleeDirZ);
        civ.phase += clampedDt * 13.0;
      } else {
        civ.distAlong += civ.dir * civ.walkSpeed * clampedDt;
        if (civ.distAlong >= civ.path.totalLen) {
          civ.distAlong = civ.path.totalLen;
          civ.dir = -1;
        } else if (civ.distAlong <= 0) {
          civ.distAlong = 0;
          civ.dir = 1;
        }
        const pose = samplePathPose(civ.path, civ.distAlong, civ.dir, civ.sideOffset);
        civ.x = pose.x;
        civ.z = pose.z;
        civ.yaw = pose.yaw;
        civ.phase += clampedDt * 5.8;
      }

      civ.y = sampleBagoEastWalkableHeight(civ.x, civ.z) + 0.08;
      civ.root.position.set(civ.x, civ.y, civ.z);
      civ.root.rotation.y = civ.yaw;

      // Throttle limb animation beyond 160m for CPU efficiency
      if (distToPlayerSq < 160 * 160) {
        const swing = Math.sin(civ.phase) * (civ.fleeTimer > 0 ? 0.65 : 0.36);
        civ.leftLeg.rotation.x = swing;
        civ.rightLeg.rotation.x = -swing;
        civ.leftArm.rotation.x = -swing * 0.8;
        civ.rightArm.rotation.x = swing * 0.8;
      }
    }

    // 2. Update Civilian Cars & Motorcycles along real Eastern Bago roads
    for (const veh of this.vehicles) {
      const distPlayer = Math.hypot(veh.x - playerPos.x, veh.z - playerPos.z);
      const targetSpeed = distPlayer < 9.5 ? 0 : distPlayer < 18 ? veh.cruiseSpeed * 0.4 : veh.cruiseSpeed;
      veh.currentSpeed = THREE.MathUtils.damp(veh.currentSpeed, targetSpeed, 5.0, clampedDt);

      veh.distAlong += veh.dir * veh.currentSpeed * clampedDt;
      if (veh.distAlong >= veh.path.totalLen) {
        veh.distAlong = veh.path.totalLen;
        veh.dir = -1;
      } else if (veh.distAlong <= 0) {
        veh.distAlong = 0;
        veh.dir = 1;
      }

      const pose = samplePathPose(veh.path, veh.distAlong, veh.dir, veh.laneOffset);
      veh.x = pose.x;
      veh.z = pose.z;
      veh.yaw = pose.yaw;
      veh.y = sampleBagoEastWalkableHeight(veh.x, veh.z) + 0.14;

      veh.root.position.set(veh.x, veh.y, veh.z);
      veh.root.rotation.y = veh.yaw;

      if (distPlayer < 220 && veh.currentSpeed > 0.1) {
        const wheelSpin = (veh.currentSpeed * clampedDt) / (veh.kind === 'CAR' ? 0.34 : 0.28);
        for (const w of veh.wheels) {
          w.rotation.x -= wheelSpin;
        }
      }
    }
  }

  public getMapMarkers(): readonly CityLifeMapMarker[] {
    if (!this.active) return [];
    const out: CityLifeMapMarker[] = [];
    for (const civ of this.civilians) {
      out.push({ x: civ.x, z: civ.z, kind: 'CIVILIAN' });
    }
    for (const v of this.vehicles) {
      out.push({ x: v.x, z: v.z, kind: v.kind });
    }
    return out;
  }

  public dispose(): void {
    this.active = false;
    this.treeCount = 0;
    this.streetLampCount = 0;
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.civilians.length = 0;
    this.vehicles.length = 0;
    for (const g of this.ownedGeos) {
      g.dispose();
    }
    this.ownedGeos.length = 0;
    for (const m of this.ownedMats) {
      m.dispose();
    }
    this.ownedMats.length = 0;
    for (const t of this.ownedTextures) {
      t.dispose();
    }
    this.ownedTextures.length = 0;
  }
}
