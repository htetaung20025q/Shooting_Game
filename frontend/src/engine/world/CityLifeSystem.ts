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
    civilianCount = 38,
    carCount = 14,
    motorcycleCount = 18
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

    // Shared Civilian Geometries & Myanmar Attire Palette
    const headGeo = trackGeo(new THREE.SphereGeometry(0.145, 8, 8));
    const hairGeo = trackGeo(new THREE.SphereGeometry(0.152, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58));
    const torsoGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.52, 0.22));
    const longyiGeo = trackGeo(new THREE.CylinderGeometry(0.17, 0.20, 0.72, 8));
    const legGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.52, 0.12));
    const armGeo = trackGeo(new THREE.BoxGeometry(0.10, 0.44, 0.10));
    const umbrellaCanopyGeo = trackGeo(new THREE.ConeGeometry(0.55, 0.24, 8));
    const umbrellaPoleGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.92, 6));

    const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc9966b, roughness: 0.82 }));
    const hairMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.9 }));
    const shirtMats = [0xf2efe9, 0x9ec5d6, 0xe8d49a, 0xd8a8b2, 0xa8cbb0, 0xe3b888].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85 }))
    );
    const longyiMats = [0x6e2629, 0x1f3a52, 0x2c4a34, 0x5c3e26, 0x3a2d4c, 0x7a4b24].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.88 }))
    );
    const umbrellaMats = [0xc93b3b, 0x2e6b9e, 0xd9a12b, 0x3b8a57].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.75, side: THREE.DoubleSide }))
    );

    // 1. Spawn Local Myanmar Civilians (ဒေသခံပြည်သူများ)
    for (let i = 0; i < civilianCount; i++) {
      const path = roadPaths[i % roadPaths.length];
      const distAlong = rand() * path.totalLen;
      const dir: 1 | -1 = rand() < 0.5 ? 1 : -1;
      const sideOffset = (rand() < 0.5 ? 1 : -1) * (path.isArterial ? 4.4 : 2.6);
      const pose = samplePathPose(path, distAlong, dir, sideOffset);
      const y = sampleBagoEastWalkableHeight(pose.x, pose.z) + 0.08;

      const root = new THREE.Group();
      const shirtMat = shirtMats[i % shirtMats.length];
      const longyiMat = longyiMats[(i * 3 + 1) % longyiMats.length];

      const leftLeg = new THREE.Mesh(legGeo, longyiMat);
      leftLeg.position.set(-0.08, 0.28, 0);
      const rightLeg = new THREE.Mesh(legGeo, longyiMat);
      rightLeg.position.set(0.08, 0.28, 0);

      const longyi = new THREE.Mesh(longyiGeo, longyiMat);
      longyi.position.y = 0.54;

      const torso = new THREE.Mesh(torsoGeo, shirtMat);
      torso.position.y = 1.12;
      torso.castShadow = i < 16;

      const leftArm = new THREE.Mesh(armGeo, shirtMat);
      leftArm.position.set(-0.25, 1.08, 0);
      const rightArm = new THREE.Mesh(armGeo, shirtMat);
      rightArm.position.set(0.25, 1.08, 0);

      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.54;
      const hair = new THREE.Mesh(hairGeo, hairMat);
      hair.position.y = 1.56;

      root.add(leftLeg, rightLeg, longyi, torso, leftArm, rightArm, head, hair);

      // ~28% carry Myanmar tropical sun umbrella
      if (i % 4 === 0) {
        const pole = new THREE.Mesh(umbrellaPoleGeo, hairMat);
        pole.position.set(0.24, 1.56, -0.06);
        const canopy = new THREE.Mesh(umbrellaCanopyGeo, umbrellaMats[i % umbrellaMats.length]);
        canopy.position.set(0.24, 2.02, -0.06);
        root.add(pole, canopy);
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

    // 2. Spawn Civilian Cars on real Eastern Bago OSM roads
    const vehicleRoads = roadPaths.filter((p) => p.totalLen >= 75);
    const carPool = vehicleRoads.length > 0 ? vehicleRoads : roadPaths;
    for (let i = 0; i < carCount; i++) {
      const path = carPool[i % carPool.length];
      const distAlong = rand() * path.totalLen;
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = path.isArterial ? 2.2 : 1.4;
      const pose = samplePathPose(path, distAlong, dir, laneOffset);
      const y = sampleBagoEastWalkableHeight(pose.x, pose.z) + 0.14;

      const root = new THREE.Group();
      const paintMat = carPaintMats[i % carPaintMats.length];

      const body = new THREE.Mesh(carBodyGeo, paintMat);
      body.position.y = 0.66;
      body.castShadow = i < 8;
      body.receiveShadow = true;

      const cabin = new THREE.Mesh(carCabinGeo, glassMat);
      cabin.position.set(0, 1.24, 0.12);
      const roof = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.46, 0.09, 1.85)),
        paintMat
      );
      roof.position.set(0, 1.55, 0.12);

      // Front headlights (-Z is forward in our yaw convention Math.atan2(-dx, -dz))
      const hlL = new THREE.Mesh(headlightGeo, headLightMat);
      hlL.position.set(-0.62, 0.72, -2.06);
      const hlR = new THREE.Mesh(headlightGeo, headLightMat);
      hlR.position.set(0.62, 0.72, -2.06);
      const tlL = new THREE.Mesh(headlightGeo, tailLightMat);
      tlL.position.set(-0.62, 0.72, 2.06);
      const tlR = new THREE.Mesh(headlightGeo, tailLightMat);
      tlR.position.set(0.62, 0.72, 2.06);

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
        root.add(w);
        wheels.push(w);
      }

      root.add(body, cabin, roof, hlL, hlR, tlL, tlR);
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

    // Shared Motorcycle Geometries & Materials
    const motoWheelGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.11, 10));
    motoWheelGeo.rotateZ(Math.PI * 0.5);
    const motoFrameGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.44, 1.38));
    const motoHandleGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.06, 0.08));
    const helmetGeo = trackGeo(new THREE.SphereGeometry(0.165, 8, 8));
    const motoPaintMats = [0xb82924, 0x1d4d82, 0x222629, 0x2d6b44, 0xd99b1e].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.4, metalness: 0.48 }))
    );
    const helmetMats = [0x222428, 0xd8322c, 0x2a5ea8, 0xedeae4].map((hex) =>
      trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.2 }))
    );

    // 3. Spawn Civilian Motorcycles (Myanmar Motorbikes + Helmeted Riders)
    for (let i = 0; i < motorcycleCount; i++) {
      const path = carPool[(i * 2 + 1) % carPool.length];
      const distAlong = rand() * path.totalLen;
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = path.isArterial ? 3.2 : 1.85;
      const pose = samplePathPose(path, distAlong, dir, laneOffset);
      const y = sampleBagoEastWalkableHeight(pose.x, pose.z) + 0.14;

      const root = new THREE.Group();
      const mPaint = motoPaintMats[i % motoPaintMats.length];

      const wFront = new THREE.Mesh(motoWheelGeo, tireMat);
      wFront.position.set(0, 0.28, -0.62);
      const wRear = new THREE.Mesh(motoWheelGeo, tireMat);
      wRear.position.set(0, 0.28, 0.62);
      const frame = new THREE.Mesh(motoFrameGeo, mPaint);
      frame.position.set(0, 0.56, 0);
      const handle = new THREE.Mesh(motoHandleGeo, tireMat);
      handle.position.set(0, 0.96, -0.44);
      const lamp = new THREE.Mesh(headlightGeo, headLightMat);
      lamp.scale.set(0.65, 0.85, 0.9);
      lamp.position.set(0, 0.88, -0.64);

      // Seated Myanmar rider wearing shirt + longyi + helmet
      const riderTorso = new THREE.Mesh(torsoGeo, shirtMats[(i + 2) % shirtMats.length]);
      riderTorso.position.set(0, 1.12, 0.14);
      riderTorso.rotation.x = -0.22;
      const riderLegs = new THREE.Mesh(longyiGeo, longyiMats[i % longyiMats.length]);
      riderLegs.scale.set(1.05, 0.65, 1.05);
      riderLegs.position.set(0, 0.74, 0.16);
      const riderHelmet = new THREE.Mesh(helmetGeo, helmetMats[i % helmetMats.length]);
      riderHelmet.position.set(0, 1.52, 0.06);

      root.add(wFront, wRear, frame, handle, lamp, riderTorso, riderLegs, riderHelmet);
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
        cruiseSpeed: 8.2 + rand() * 4.2,
        currentSpeed: 8.2,
        x: pose.x,
        y,
        z: pose.z,
        yaw: pose.yaw,
      });
    }

    // 4. GPU-Instanced Myanmar Tropical City Trees (Rain Trees & Palms) + Arterial Streetlamps
    // Adds rich street-level urban life & silhouette depth in only 4 draw calls total!
    const treePositions: Array<{ x: number; y: number; z: number; scale: number; yaw: number; tintIdx: number }> = [];
    const lampPositions: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const waterY = bundle.heightfield.waterSurfaceY;
    const minTreeSpacingSq = 13.5 * 13.5;

    for (const path of roadPaths) {
      const stepM = path.isArterial ? 24 : 36;
      const vergeOff = path.isArterial ? 7.6 : 4.8;
      for (let d = 14; d < path.totalLen - 12 && treePositions.length < 360; d += stepM) {
        const side: 1 | -1 = rand() < 0.5 ? 1 : -1;
        const pose = samplePathPose(path, d, 1, side * vergeOff);
        if (Math.abs(pose.x) > 860 || Math.abs(pose.z) > 680) continue;
        if (isInsideMilitaryBase(pose.x, pose.z)) continue;
        const ty = sampleBagoEastWalkableHeight(pose.x, pose.z);
        if (ty < waterY + 0.6) continue;
        let tooClose = false;
        for (let k = Math.max(0, treePositions.length - 40); k < treePositions.length; k++) {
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
          scale: 0.85 + rand() * 0.55,
          yaw: rand() * Math.PI * 2,
          tintIdx: Math.floor(rand() * 3),
        });
      }

      if (path.isArterial) {
        for (let d = 18; d < path.totalLen - 14 && lampPositions.length < 140; d += 34) {
          const pose = samplePathPose(path, d, 1, 6.2);
          if (Math.abs(pose.x) > 840 || Math.abs(pose.z) > 660) continue;
          if (isInsideMilitaryBase(pose.x, pose.z)) continue;
          const ly = sampleBagoEastWalkableHeight(pose.x, pose.z);
          if (ly < waterY + 0.7) continue;
          lampPositions.push({ x: pose.x, y: ly, z: pose.z, yaw: pose.yaw });
        }
      }
    }

    if (treePositions.length > 0) {
      const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 4.2, 6));
      trunkGeo.translate(0, 2.1, 0);
      const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4f3a27, roughness: 0.94 }));
      const canopyGeo = trackGeo(new THREE.DodecahedronGeometry(2.6, 1));
      canopyGeo.scale(1.25, 0.78, 1.25);
      canopyGeo.translate(0, 5.2, 0);
      const canopyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }));

      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
      const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length);
      trunkInst.castShadow = false;
      trunkInst.receiveShadow = true;
      canopyInst.castShadow = true;
      canopyInst.receiveShadow = true;

      const dummy = new THREE.Object3D();
      const leafPalette = [
        new THREE.Color(0x2e5b27),
        new THREE.Color(0x3a6c2d),
        new THREE.Color(0x264e24),
      ];
      for (let i = 0; i < treePositions.length; i++) {
        const tp = treePositions[i];
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.rotation.set(0, tp.yaw, 0);
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        canopyInst.setMatrixAt(i, dummy.matrix);
        canopyInst.setColorAt(i, leafPalette[tp.tintIdx]);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      canopyInst.instanceMatrix.needsUpdate = true;
      if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
      this.root.add(trunkInst, canopyInst);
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
  }
}
