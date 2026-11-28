import * as THREE from 'three';
import type { AssetRegistry } from './AssetRegistry';
import type { TacticalMapDefinition } from '../map/MapTypes';
import type { QualityProfile } from '../core/QualityManager';
import {
  attachWindBannerWave,
  createAtmosphericSkyDome,
  createJungleRiverMaterial,
  createSunShaftMaterial,
  createVolumetricSmokeMaterial,
  createWindVegetationMaterial,
} from './Shaders';
import { ObjectPool } from '../core/ObjectPool';
import {
  BATTLE_CRATERS,
  buildCompiledTerrain,
  LANDMARKS,
  RIVER_WATER_Y,
  sampleMainRoadZ,
  sampleRiverCenterX,
  sampleTerrainHeight,
} from '../map/TerrainHeightfield';

interface ActiveShell {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
}

interface ActiveTracer {
  line: THREE.Line;
  age: number;
  maxAge: number;
}

interface ActiveDebris {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
}

interface ActiveRocketSmoke {
  mesh: THREE.Mesh;
  age: number;
}

interface ActiveFireball {
  group: THREE.Group;
  core: THREE.Mesh;
  shell: THREE.Mesh;
  shockRing: THREE.Mesh;
  age: number;
  maxAge: number;
  scaleMult: number;
}

interface SavedPropVisualState {
  posY: number;
  rotX: number;
  rotZ: number;
  origMaterials: Array<{
    mesh: THREE.Mesh;
    material: THREE.Material | THREE.Material[];
  }>;
}

export interface RangeTargetVisual {
  readonly id: string;
  readonly group: THREE.Group;
  readonly basePos: THREE.Vector3;
  readonly strafeSpan: number;
  readonly speed: number;
  hitTilt: number;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class MapRenderer {
  public readonly root = new THREE.Group();
  private readonly propVisuals = new Map<string, THREE.Object3D>();
  private readonly propSavedStates = new Map<string, SavedPropVisualState>();
  private readonly wreckFires: Array<{
    group: THREE.Group;
    smokePlane: THREE.Mesh;
    flameMesh: THREE.Mesh;
    light: THREE.PointLight;
    phase: number;
  }> = [];
  private readonly smokePlanes: THREE.Mesh[] = [];
  private readonly smokeMaterial = createVolumetricSmokeMaterial();
  private readonly riverMaterial = createJungleRiverMaterial();
  private readonly sunShaftMaterial = createSunShaftMaterial();
  private readonly windTimeUniform = { value: 0 };
  private skyDome: THREE.Mesh | null = null;
  private foliageGroup: THREE.Group | null = null;

  private readonly decalMeshes: THREE.Mesh[] = [];
  private decalCursor = 0;
  private concreteDecalMat!: THREE.MeshBasicMaterial;
  private metalDecalMat!: THREE.MeshBasicMaterial;
  private readonly craterMeshes: THREE.Mesh[] = [];
  private craterCursor = 0;
  private readonly rocketSmokePool: ObjectPool<ActiveRocketSmoke>;
  private readonly fireballPool: ObjectPool<ActiveFireball>;

  private readonly shellPool: ObjectPool<ActiveShell>;
  private readonly tracerPool: ObjectPool<ActiveTracer>;
  private readonly debrisPool: ObjectPool<ActiveDebris>;
  public readonly rangeTargets: RangeTargetVisual[] = [];
  public readonly zoneRings = new Map<string, THREE.Mesh>();
  public readonly flagMeshes = new Map<'TATMADAW' | 'EAO', THREE.Group>();
  private dustMotes: THREE.Points | null = null;

  private sunLight!: THREE.DirectionalLight;
  private explosionFlash!: THREE.PointLight;
  private explosionFlashAge = 99;

  public constructor(
    private readonly assets: AssetRegistry,
    private quality: QualityProfile
  ) {
    const shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.024, 8);
    shellGeo.rotateX(Math.PI * 0.5);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xd4a64a,
      metalness: 0.92,
      roughness: 0.22,
    });

    this.shellPool = new ObjectPool<ActiveShell>(
      40,
      () => {
        const mesh = new THREE.Mesh(shellGeo, shellMat);
        mesh.visible = false;
        this.root.add(mesh);
        return {
          mesh,
          vel: new THREE.Vector3(),
          rotVel: new THREE.Vector3(),
          age: 0,
        };
      },
      (item) => {
        item.mesh.visible = false;
      }
    );

    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xffe096,
      transparent: true,
      opacity: 0.85,
    });
    this.tracerPool = new ObjectPool<ActiveTracer>(
      28,
      () => {
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(),
          new THREE.Vector3(0, 0, -1),
        ]);
        const line = new THREE.Line(geo, tracerMat.clone());
        line.visible = false;
        line.frustumCulled = false;
        this.root.add(line);
        return { line, age: 0, maxAge: 0.065 };
      },
      (item) => {
        item.line.visible = false;
      }
    );

    const debrisGeo = new THREE.BoxGeometry(0.18, 0.12, 0.24);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0x5c4c34,
      roughness: 0.85,
      metalness: 0.15,
    });
    this.debrisPool = new ObjectPool<ActiveDebris>(
      56,
      () => {
        const mesh = new THREE.Mesh(debrisGeo, debrisMat);
        mesh.visible = false;
        this.root.add(mesh);
        return { mesh, vel: new THREE.Vector3(), rotVel: new THREE.Vector3(), age: 0 };
      },
      (item) => {
        item.mesh.visible = false;
      }
    );

    const puffGeo = new THREE.SphereGeometry(0.28, 8, 8);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xd6cfc2,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.rocketSmokePool = new ObjectPool<ActiveRocketSmoke>(
      72,
      () => {
        const mesh = new THREE.Mesh(puffGeo, puffMat.clone());
        mesh.visible = false;
        this.root.add(mesh);
        return { mesh, age: 0 };
      },
      (item) => {
        item.mesh.visible = false;
      }
    );

    const fbCoreGeo = new THREE.SphereGeometry(0.68, 14, 14);
    const fbShellGeo = new THREE.SphereGeometry(1.18, 16, 16);
    const fbRingGeo = new THREE.RingGeometry(0.75, 1.18, 32);
    fbRingGeo.rotateX(-Math.PI * 0.5);

    this.fireballPool = new ObjectPool<ActiveFireball>(
      12,
      () => {
        const group = new THREE.Group();
        const core = new THREE.Mesh(
          fbCoreGeo,
          new THREE.MeshBasicMaterial({
            color: 0xfff5c0,
            transparent: true,
            opacity: 0.96,
            depthWrite: false,
          })
        );
        const shell = new THREE.Mesh(
          fbShellGeo,
          new THREE.MeshBasicMaterial({
            color: 0xff5a14,
            transparent: true,
            opacity: 0.84,
            depthWrite: false,
          })
        );
        const shockRing = new THREE.Mesh(
          fbRingGeo,
          new THREE.MeshBasicMaterial({
            color: 0xffb03a,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.82,
            depthWrite: false,
          })
        );
        shockRing.position.y = 0.08;
        group.add(core, shell, shockRing);
        group.visible = false;
        this.root.add(group);
        return { group, core, shell, shockRing, age: 0, maxAge: 0.56, scaleMult: 1.0 };
      },
      (item) => {
        item.group.visible = false;
      }
    );
  }

  public buildMap(scene: THREE.Scene, mapDef: TacticalMapDefinition): void {
    scene.add(this.root);

    // 1. Natural Myanmar Highland Sky Dome & Humid Rainforest Atmospheric Fog
    this.skyDome = createAtmosphericSkyDome();
    this.root.add(this.skyDome);
    scene.background = new THREE.Color(0x6d8e9c);
    scene.fog = new THREE.FogExp2(0x9fb8aa, 0.0042);

    // 2. Physically-Accurate Tropical Sunlight + Emerald Canopy Sky/Ground Bounce
    const hemi = new THREE.HemisphereLight(0xcde4f5, 0x2d3f24, 1.18);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 3.25);
    this.sunLight.position.set(82, 96, -74);
    this.sunLight.castShadow = this.quality.shadowsEnabled;
    this.sunLight.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 310;
    const d = 112;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.root.add(this.sunLight, this.sunLight.target);

    this.explosionFlash = new THREE.PointLight(0xff6b1a, 0, 28, 1.4);
    this.root.add(this.explosionFlash);

    // 3. Continuous 360m x 360m Vertex-Splatted + Normal-Mapped Rainforest Terrain
    const compiledTerrain = buildCompiledTerrain();
    const terrainMat = this.assets.createTiledMaterial('forest_floor', 1, 1);
    terrainMat.vertexColors = true;
    terrainMat.roughness = 0.92;
    terrainMat.metalness = 0.02;
    const terrainMesh = new THREE.Mesh(compiledTerrain.geometry, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    terrainMesh.matrixAutoUpdate = false;
    terrainMesh.updateMatrix();
    this.root.add(terrainMesh);

    // 4. Flowing Reflective Jungle River Ribbon + Cascading North Waterfall + Mist
    this.buildRiverAndWaterfall();

    // 5. Volumetric Canopy God-Rays / Sun-Shafts Slanting into Clearings & River Valley
    this.buildCanopySunShafts();

    // 6. Floating Sunlit Rainforest Pollen, Mist Spores & Fireflies
    const moteCount = 460;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 210;
      motePositions[i * 3 + 1] = 0.8 + Math.random() * 11.5;
      motePositions[i * 3 + 2] = (Math.random() - 0.5) * 210;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xeff7c8,
      size: 0.11,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.dustMotes = new THREE.Points(moteGeo, moteMat);
    this.root.add(this.dustMotes);

    // 7. Static Architectural PBR Blocks (Bridge Ramps, Barracks, Ancient Ruins, Watchtower Stairs)
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x88c4dc,
      transparent: true,
      opacity: 0.32,
      roughness: 0.08,
      metalness: 0.25,
    });
    const puddleMat = new THREE.MeshStandardMaterial({
      color: 0x263a2e,
      roughness: 0.06,
      metalness: 0.82,
    });

    for (const blk of mapDef.blocks) {
      const [sx, sy, sz] = blk.size;
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      let mat: THREE.Material;
      if (blk.surface === 'glass') {
        mat = glassMat;
      } else if (blk.surface === 'water') {
        mat = puddleMat;
      } else {
        const repU = Math.max(1, Math.round(Math.max(sx, sz) / 3.2));
        const repV = Math.max(1, Math.round(Math.max(sy, Math.min(sx, sz)) / 3.2));
        mat = this.assets.createTiledMaterial(blk.surface, repU, repV, blk.tintHex);
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(blk.pos[0], blk.pos[1], blk.pos[2]);
      if (blk.rotY) mesh.rotation.y = blk.rotY;
      mesh.castShadow = blk.castShadow !== false && blk.surface !== 'glass';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.root.add(mesh);
    }

    // 8. High-Detail 3D GLB Buildings, Bridges, Vehicles & Props with 2-Level LOD
    const proxyMat = new THREE.MeshStandardMaterial({
      color: 0x384234,
      roughness: 0.82,
      metalness: 0.2,
    });
    for (const prop of mapDef.props) {
      const lod = new THREE.LOD();
      const hiDetail = this.assets.cloneModel(prop.modelPath);
      lod.addLevel(hiDetail, 0);

      const [hx, hy, hz] = prop.colliderHalfExtents;
      const lowGeo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
      const lowMesh = new THREE.Mesh(lowGeo, proxyMat);
      lowMesh.position.set(
        prop.colliderCenterOffset[0],
        prop.colliderCenterOffset[1],
        prop.colliderCenterOffset[2]
      );
      lowMesh.castShadow = false;
      lowMesh.receiveShadow = true;
      lod.addLevel(lowMesh, this.quality.lodFarMeters);

      lod.position.set(prop.pos[0], prop.pos[1], prop.pos[2]);
      lod.rotation.y = prop.rotY;
      this.root.add(lod);
      this.propVisuals.set(prop.id, lod);

      const origMaterials: SavedPropVisualState['origMaterials'] = [];
      lod.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (
            child.material instanceof THREE.MeshStandardMaterial &&
            child.material.name.includes('FlagBanner')
          ) {
            attachWindBannerWave(child.material, this.windTimeUniform);
          }
          origMaterials.push({ mesh: child, material: child.material });
        }
      });
      this.propSavedStates.set(prop.id, {
        posY: prop.pos[1],
        rotX: 0,
        rotZ: 0,
        origMaterials,
      });
    }

    // 9. GPU InstancedMesh Dense Tropical Rainforest Ecosystem (Trees, Bamboo, Giant Ferns, Taro, Bushes, Logs, Rocks)
    this.rebuildInstancedRainforestFoliage();

    // 10. Volumetric River Mist & Campfire/Battle Smoke Billboards
    const smokeGeo = new THREE.PlaneGeometry(11.0, 6.5);
    const northWaterfallX = sampleRiverCenterX(-122);
    const smokeSpots: readonly [number, number, number][] = [
      [northWaterfallX, 2.2, -120],
      [northWaterfallX + 4, 1.8, -114],
      [sampleRiverCenterX(0), 1.4, 0],
      [LANDMARKS.MILITARY_CAMP_CENTER[0] - 8, 2.8, LANDMARKS.MILITARY_CAMP_CENTER[1] + 2],
      [LANDMARKS.VILLAGE_CENTER[0] + 5, 2.6, LANDMARKS.VILLAGE_CENTER[1] - 4],
      [-18, 2.5, 25], // Ambush road Warzone smoke haze
      [sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z) + 9, 2.1, LANDMARKS.SOUTH_BRIDGE_Z - 3],
      [sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z) - 9, 2.1, LANDMARKS.NORTH_BRIDGE_Z + 3],
      [LANDMARKS.RUINS_CENTER[0] + 4, 2.4, LANDMARKS.RUINS_CENTER[1] + 2],
    ];
    for (const [x, y, z] of smokeSpots) {
      const plane = new THREE.Mesh(smokeGeo, this.smokeMaterial);
      plane.position.set(x, y, z);
      this.root.add(plane);
      this.smokePlanes.push(plane);
    }

    // 11. Domination Tactical Capture Rings & CTF Flag Stands
    for (const zDef of mapDef.dominationZones) {
      const ringGeo = new THREE.RingGeometry(zDef.radius - 0.24, zDef.radius, 40);
      ringGeo.rotateX(-Math.PI * 0.5);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xe69d24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.68,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(zDef.pos[0], zDef.pos[1] + 0.08, zDef.pos[2]);
      ring.visible = false;
      this.root.add(ring);
      this.zoneRings.set(zDef.id, ring);
    }

    for (const team of ['TATMADAW', 'EAO'] as const) {
      const pos = mapDef.flagBases[team];
      const fg = new THREE.Group();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 3.8, 10),
        new THREE.MeshStandardMaterial({ color: 0xb0bac4, metalness: 0.85, roughness: 0.25 })
      );
      pole.position.y = 1.9;
      const flagTex = this.assets.getFlagTexture(team);
      const bannerMat = new THREE.MeshStandardMaterial({
        ...(flagTex ? { map: flagTex } : {}),
        color: flagTex ? 0xffffff : team === 'TATMADAW' ? 0x4d7c46 : 0xc24136,
        roughness: 0.62,
        side: THREE.DoubleSide,
      });
      attachWindBannerWave(bannerMat, this.windTimeUniform);
      const bannerGeo = new THREE.PlaneGeometry(1.35, 0.88, 12, 6);
      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.position.set(0.7, 3.32, 0);
      fg.add(pole, banner);
      fg.position.set(pos[0], pos[1], pos[2]);
      fg.visible = false;
      this.root.add(fg);
      this.flagMeshes.set(team, fg);
    }

    // 12. Live-Fire Range Full-3D Rigged Human Tactical Target Soldiers!
    const targetRoles = ['RIFLEMAN', 'HEAVY', 'SQUAD_LEADER', 'SUPPORT'] as const;
    mapDef.rangeTargets.forEach((rt, idx) => {
      const tg = new THREE.Group();
      const basePlate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.48, 0.08, 16),
        new THREE.MeshStandardMaterial({ color: 0x333a42, metalness: 0.82, roughness: 0.35 })
      );
      basePlate.position.y = 0.04;

      const soldierTarget = this.assets.cloneSoldierRoleModel(
        idx % 2 === 0 ? 'TATMADAW' : 'EAO',
        targetRoles[idx % targetRoles.length]
      );
      // Face South (+Z) squarely toward the shooter on the firing line
      soldierTarget.rotation.y = Math.PI;
      soldierTarget.position.y = 0.08;

      tg.add(basePlate, soldierTarget);
      tg.position.set(rt.basePos[0], rt.basePos[1], rt.basePos[2]);
      this.root.add(tg);
      this.rangeTargets.push({
        id: rt.id,
        group: tg,
        basePos: new THREE.Vector3(rt.basePos[0], rt.basePos[1], rt.basePos[2]),
        strafeSpan: rt.strafeSpan,
        speed: rt.speed,
        hitTilt: 0,
      });
    });

    // 13. Pre-allocate Realistic RGBA Bullet Hole & Explosion Scorch Crater Decals
    const decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
    this.concreteDecalMat = new THREE.MeshBasicMaterial({
      map: this.assets.getDecalTexture('concrete'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.metalDecalMat = new THREE.MeshBasicMaterial({
      map: this.assets.getDecalTexture('metal'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    for (let i = 0; i < this.quality.maxDecals; i++) {
      const dMesh = new THREE.Mesh(decalGeo, this.concreteDecalMat);
      dMesh.visible = false;
      this.root.add(dMesh);
      this.decalMeshes.push(dMesh);
    }

    const craterGeo = new THREE.PlaneGeometry(2.8, 2.8);
    const craterMat = new THREE.MeshBasicMaterial({
      map: this.assets.getDecalTexture('crater'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    for (let i = 0; i < 24; i++) {
      const cMesh = new THREE.Mesh(craterGeo, craterMat);
      cMesh.visible = false;
      this.root.add(cMesh);
      this.craterMeshes.push(cMesh);
    }
    // Pre-stamp permanent war-ground artillery blast craters across No-Man's-Land!
    for (const [cx, cz, rad] of BATTLE_CRATERS) {
      const preCrater = new THREE.Mesh(
        new THREE.PlaneGeometry(rad * 1.85, rad * 1.85),
        craterMat
      );
      preCrater.rotation.x = -Math.PI * 0.5;
      preCrater.rotation.z = (cx * 0.7 + cz * 0.3) % (Math.PI * 2);
      preCrater.position.set(cx, sampleTerrainHeight(cx, cz) + 0.07, cz);
      this.root.add(preCrater);
    }
  }

  private buildRiverAndWaterfall(): void {
    const segs = 130;
    const zStart = -126;
    const zEnd = 176;
    const halfWidth = 8.8;

    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = zStart + t * (zEnd - zStart);
      const cx = sampleRiverCenterX(z);
      const baseV = i * 2;

      positions[baseV * 3] = cx - halfWidth;
      positions[baseV * 3 + 1] = RIVER_WATER_Y;
      positions[baseV * 3 + 2] = z;
      uvs[baseV * 2] = 0;
      uvs[baseV * 2 + 1] = t * 28;

      positions[(baseV + 1) * 3] = cx + halfWidth;
      positions[(baseV + 1) * 3 + 1] = RIVER_WATER_Y;
      positions[(baseV + 1) * 3 + 2] = z;
      uvs[(baseV + 1) * 2] = 1;
      uvs[(baseV + 1) * 2 + 1] = t * 28;

      if (i < segs) {
        const a = baseV;
        const b = baseV + 1;
        const c = baseV + 2;
        const d = baseV + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    const riverGeo = new THREE.BufferGeometry();
    riverGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    riverGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    riverGeo.setIndex(indices);
    riverGeo.computeVertexNormals();

    const riverMesh = new THREE.Mesh(riverGeo, this.riverMaterial);
    riverMesh.receiveShadow = true;
    this.root.add(riverMesh);

    // North Gorge Waterfall Curtain (cascading down from +11.8m shelf into river plunge pool)
    const wfX = sampleRiverCenterX(-126);
    const wfGeo = new THREE.PlaneGeometry(11.5, 13.0, 8, 12);
    const wfMesh = new THREE.Mesh(wfGeo, this.riverMaterial);
    wfMesh.position.set(wfX, 5.8, -126.5);
    wfMesh.rotation.x = -0.18;
    this.root.add(wfMesh);
  }

  private buildCanopySunShafts(): void {
    const shaftGeo = new THREE.PlaneGeometry(7.5, 28.0);
    const shaftLocations: ReadonlyArray<readonly [number, number, number]> = [
      [sampleRiverCenterX(-18), 11.5, -18],
      [sampleRiverCenterX(14) - 6, 11.0, 14],
      [-28, 12.0, -8],
      [18, 12.5, 22],
      [LANDMARKS.RUINS_CENTER[0], 13.0, LANDMARKS.RUINS_CENTER[1] - 4],
      [-42, 13.5, -42],
      [38, 13.0, -54],
    ];
    for (const [sx, sy, sz] of shaftLocations) {
      for (const rotY of [0.35, -0.85]) {
        const beam = new THREE.Mesh(shaftGeo, this.sunShaftMaterial);
        beam.position.set(sx, sy, sz);
        beam.rotation.set(0.24, rotY, -0.32);
        this.root.add(beam);
      }
    }
  }

  private rebuildInstancedRainforestFoliage(): void {
    if (this.foliageGroup) {
      this.root.remove(this.foliageGroup);
      this.foliageGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    const group = new THREE.Group();
    this.foliageGroup = group;
    this.root.add(group);

    const density = this.quality.vegetationDensityMultiplier;
    const rand = seededRand(20261128);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const isClearForForest = (x: number, z: number, minRiverDist = 11.0): boolean => {
      if (Math.abs(x - sampleRiverCenterX(z)) < minRiverDist) return false;
      if (Math.abs(z - sampleMainRoadZ(x)) < 5.6) return false;
      if (Math.hypot(x - LANDMARKS.VILLAGE_CENTER[0], z - LANDMARKS.VILLAGE_CENTER[1]) < 27) {
        return false;
      }
      if (
        Math.hypot(x - LANDMARKS.MILITARY_CAMP_CENTER[0], z - LANDMARKS.MILITARY_CAMP_CENTER[1]) <
        30
      ) {
        return false;
      }
      if (Math.hypot(x - LANDMARKS.RUINS_CENTER[0], z - LANDMARKS.RUINS_CENTER[1]) < 16) {
        return false;
      }
      if (Math.hypot(x - LANDMARKS.RANGE_CENTER[0], z - LANDMARKS.RANGE_CENTER[1]) < 21) {
        return false;
      }
      return true;
    };

    // 1 & 2. Realistic Buttress-Rooted Multi-Limb Dipterocarp Trunks + Multi-Clustered Layered Canopy Crowns
    const treeCount = Math.round(420 * density);
    const trunkGeo = buildDipterocarpTreeTrunkGeometry();
    const trunkMat = this.assets.createTiledMaterial('timber', 1, 5, 0x625543);
    trunkMat.roughness = 0.94;

    const crownGeo = buildLayeredRainforestCrownGeometry();
    const crownMat = createWindVegetationMaterial(0xffffff, 0.74, 0.042, this.windTimeUniform);
    crownMat.vertexColors = true;

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    trunkInst.castShadow = this.quality.shadowsEnabled;
    trunkInst.receiveShadow = true;
    crownInst.castShadow = this.quality.shadowsEnabled;
    crownInst.receiveShadow = true;

    let placedTrees = 0;
    let guard = 0;
    while (placedTrees < treeCount && guard < treeCount * 8) {
      guard++;
      const x = (rand() - 0.5) * 336;
      const z = (rand() - 0.5) * 336;
      if (!isClearForForest(x, z, 11.5)) continue;
      const y = sampleTerrainHeight(x, z);
      const scaleH = 0.85 + rand() * 0.72;
      const scaleW = 0.88 + rand() * 0.58;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set((rand() - 0.5) * 0.07, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
      dummy.scale.set(scaleW, scaleH, scaleW);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(placedTrees, dummy.matrix);
      crownInst.setMatrixAt(placedTrees, dummy.matrix);
      color.setHSL(0.27 + (rand() - 0.5) * 0.05, 0.56 + rand() * 0.18, 0.34 + rand() * 0.14);
      crownInst.setColorAt(placedTrees, color);
      placedTrees++;
    }
    trunkInst.count = placedTrees;
    crownInst.count = placedTrees;
    group.add(trunkInst, crownInst);

    // 2B. Battle-Scarred Shattered & Charred War-Ground Tree Snags in Shell-Torn Zones
    const snagGeo = buildShatteredWarTreeGeometry();
    const snagMat = this.assets.createTiledMaterial('timber', 1, 3, 0x2c251f);
    snagMat.roughness = 0.96;
    const snagSpots: ReadonlyArray<readonly [number, number]> = [
      [-26, 22], [-12, 33], [11, 22], [21, 15], [29, -11], [23, -24],
      [-21, -29], [9, -41], [14, 41], [36, 47], [-34, 9], [39, 9],
      [-16, -9], [15, -3], [-29, -42], [28, 29],
    ];
    const snagInst = new THREE.InstancedMesh(snagGeo, snagMat, snagSpots.length);
    snagInst.castShadow = this.quality.shadowsEnabled;
    snagInst.receiveShadow = true;
    snagSpots.forEach(([sx, sz], idx) => {
      const sy = sampleTerrainHeight(sx, sz);
      dummy.position.set(sx, sy - 0.12, sz);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      const sc = 0.85 + rand() * 0.45;
      dummy.scale.set(sc, sc * (0.8 + rand() * 0.45), sc);
      dummy.updateMatrix();
      snagInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(snagInst);

    // 3. Tall Tropical Bamboo Culm Clusters (Highlands & River Bends)
    const bambooCount = Math.round(360 * density);
    const bambooGeo = new THREE.CylinderGeometry(0.055, 0.075, 7.6, 6);
    bambooGeo.translate(0, 3.8, 0);
    const bambooMat = createWindVegetationMaterial(0x5c8a36, 0.54, 0.055, this.windTimeUniform);
    const bambooInst = new THREE.InstancedMesh(bambooGeo, bambooMat, bambooCount);
    bambooInst.castShadow = false;
    bambooInst.receiveShadow = true;

    let placedBamboo = 0;
    guard = 0;
    while (placedBamboo < bambooCount && guard < bambooCount * 10) {
      guard++;
      // Bias toward Northern Bamboo Highlands & river valley slopes
      const x = (rand() - 0.5) * 310;
      const z = -150 + rand() * 240;
      if (!isClearForForest(x, z, 9.8)) continue;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      const s = 0.75 + rand() * 0.65;
      dummy.scale.set(1, s, 1);
      dummy.updateMatrix();
      bambooInst.setMatrixAt(placedBamboo, dummy.matrix);
      color.setHSL(0.24 + rand() * 0.05, 0.55, 0.32 + rand() * 0.12);
      bambooInst.setColorAt(placedBamboo, color);
      placedBamboo++;
    }
    bambooInst.count = placedBamboo;
    group.add(bambooInst);

    // 4. Giant Jungle Fan-Ferns (Arching Crossed Frond Rosettes — Reference Image 2!)
    const fernCount = Math.round(540 * density);
    const fernGeo = buildCrossedFoliageRosetteGeometry(2.1, 1.45, 3);
    const fernMat = createWindVegetationMaterial(0x4b8f29, 0.62, 0.085, this.windTimeUniform);
    const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
    fernInst.receiveShadow = true;

    let placedFerns = 0;
    guard = 0;
    while (placedFerns < fernCount && guard < fernCount * 8) {
      guard++;
      const x = (rand() - 0.5) * 300;
      const z = (rand() - 0.5) * 300;
      if (!isClearForForest(x, z, 7.2)) continue;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y - 0.05, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = 0.72 + rand() * 0.75;
      dummy.scale.set(s, s * (0.85 + rand() * 0.35), s);
      dummy.updateMatrix();
      fernInst.setMatrixAt(placedFerns, dummy.matrix);
      color.setHSL(0.26 + (rand() - 0.5) * 0.04, 0.64, 0.28 + rand() * 0.14);
      fernInst.setColorAt(placedFerns, color);
      placedFerns++;
    }
    fernInst.count = placedFerns;
    group.add(fernInst);

    // 5. Broad-Leaf Elephant-Ear Taro Plants along Humid Riverbanks & Forest Floor (Reference Image 2!)
    const taroCount = Math.round(420 * density);
    const taroGeo = buildTaroClumpGeometry();
    const taroMat = createWindVegetationMaterial(0x3b7a24, 0.44, 0.075, this.windTimeUniform);
    const taroInst = new THREE.InstancedMesh(taroGeo, taroMat, taroCount);
    taroInst.receiveShadow = true;

    let placedTaro = 0;
    guard = 0;
    while (placedTaro < taroCount && guard < taroCount * 10) {
      guard++;
      // Concentrate near moist riverbanks & forest floor
      const nearRiver = rand() < 0.55;
      const z = (rand() - 0.5) * 300;
      const x = nearRiver
        ? sampleRiverCenterX(z) + (rand() < 0.5 ? -1 : 1) * (6.8 + rand() * 14.0)
        : (rand() - 0.5) * 290;
      if (!isClearForForest(x, z, 6.4)) continue;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = 0.75 + rand() * 0.68;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      taroInst.setMatrixAt(placedTaro, dummy.matrix);
      color.setHSL(0.28 + (rand() - 0.5) * 0.04, 0.62, 0.25 + rand() * 0.12);
      taroInst.setColorAt(placedTaro, color);
      placedTaro++;
    }
    taroInst.count = placedTaro;
    group.add(taroInst);

    // 6. Dense Forest Undergrowth Bushes & Tall Jungle Grass Tufts
    const grassCount = Math.round(720 * density);
    const grassGeo = buildCrossedFoliageRosetteGeometry(1.15, 0.78, 2);
    const grassMat = createWindVegetationMaterial(0x3f6e26, 0.74, 0.095, this.windTimeUniform);
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
    grassInst.receiveShadow = true;

    let placedGrass = 0;
    guard = 0;
    while (placedGrass < grassCount && guard < grassCount * 6) {
      guard++;
      const x = (rand() - 0.5) * 310;
      const z = (rand() - 0.5) * 310;
      if (Math.abs(x - sampleRiverCenterX(z)) < 6.0) continue;
      if (Math.abs(z - sampleMainRoadZ(x)) < 3.4) continue;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = 0.7 + rand() * 0.75;
      dummy.scale.set(s, s * (0.7 + rand() * 0.5), s);
      dummy.updateMatrix();
      grassInst.setMatrixAt(placedGrass, dummy.matrix);
      color.setHSL(0.25 + (rand() - 0.5) * 0.06, 0.55, 0.26 + rand() * 0.14);
      grassInst.setColorAt(placedGrass, color);
      placedGrass++;
    }
    grassInst.count = placedGrass;
    group.add(grassInst);

    // 7. Moss-Covered Fallen Logs & Wet Riverbank Boulders
    const rockCount = Math.round(220 * density);
    const rockGeo = new THREE.DodecahedronGeometry(0.85, 1);
    rockGeo.scale(1.3, 0.72, 1.05);
    const rockMat = this.assets.createTiledMaterial('forest_floor', 2, 2, 0x6f7d62);
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockInst.castShadow = this.quality.shadowsEnabled;
    rockInst.receiveShadow = true;

    for (let i = 0; i < rockCount; i++) {
      const nearBank = i % 2 === 0;
      const z = (rand() - 0.5) * 300;
      const x = nearBank
        ? sampleRiverCenterX(z) + (rand() < 0.5 ? -1 : 1) * (5.2 + rand() * 6.5)
        : (rand() - 0.5) * 290;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y + 0.12, z);
      dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
      if (!nearBank && i % 4 === 1) {
        // Elongated mossy fallen rainforest log!
        dummy.scale.set(3.2 + rand() * 1.6, 0.42, 0.45);
      } else {
        const rs = 0.55 + rand() * 0.95;
        dummy.scale.set(rs * 1.2, rs * 0.75, rs);
      }
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
    }
    group.add(rockInst);
  }

  public applyQuality(profile: QualityProfile): void {
    const prevDensity = this.quality.vegetationDensityMultiplier;
    this.quality = profile;
    if (this.sunLight) {
      this.sunLight.castShadow = profile.shadowsEnabled;
      this.sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    if (Math.abs(prevDensity - profile.vegetationDensityMultiplier) > 0.05 && this.foliageGroup) {
      this.rebuildInstancedRainforestFoliage();
    }
  }

  public spawnBulletDecal(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surfaceType: 'concrete' | 'metal' | 'dirt' = 'concrete'
  ): void {
    if (this.decalMeshes.length === 0) return;
    const mesh = this.decalMeshes[this.decalCursor % this.decalMeshes.length];
    this.decalCursor++;
    mesh.material = surfaceType === 'metal' ? this.metalDecalMat : this.concreteDecalMat;
    mesh.position.copy(point).addScaledVector(normal, 0.008);
    const target = point.clone().add(normal);
    mesh.lookAt(target);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    const s = 0.82 + Math.random() * 0.42;
    mesh.scale.set(s, s, 1);
    mesh.visible = true;

    for (let i = 0; i < 2; i++) {
      const chip = this.debrisPool.acquire();
      chip.mesh.scale.setScalar(0.18);
      chip.mesh.position.copy(point).addScaledVector(normal, 0.04);
      chip.vel
        .copy(normal)
        .multiplyScalar(2.4 + Math.random() * 2.2)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 2.5,
            1.2 + Math.random() * 2.0,
            (Math.random() - 0.5) * 2.5
          )
        );
      chip.rotVel.set(Math.random() * 16, Math.random() * 16, Math.random() * 16);
      chip.age = 1.6;
      chip.mesh.visible = true;
    }
  }

  public spawnBlastCraterAndExplosion(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    scaleMult = 1.0
  ): void {
    if (this.craterMeshes.length > 0) {
      const crater = this.craterMeshes[this.craterCursor % this.craterMeshes.length];
      this.craterCursor++;
      crater.position.copy(point).addScaledVector(normal, 0.02);
      crater.lookAt(point.clone().add(normal));
      crater.rotateZ(Math.random() * Math.PI * 2);
      crater.scale.setScalar(scaleMult);
      crater.visible = true;
    }

    // Expanding HDR Shockwave Fireball Sphere + Ground Blast Ring!
    const fb = this.fireballPool.acquire();
    fb.group.position.copy(point).addScaledVector(normal, 0.35);
    fb.age = 0;
    fb.maxAge = 0.58 * Math.max(0.85, scaleMult);
    fb.scaleMult = scaleMult;
    fb.core.scale.setScalar(0.35);
    fb.shell.scale.setScalar(0.42);
    fb.shockRing.scale.setScalar(0.45);
    (fb.core.material as THREE.MeshBasicMaterial).opacity = 0.96;
    (fb.shell.material as THREE.MeshBasicMaterial).opacity = 0.84;
    (fb.shockRing.material as THREE.MeshBasicMaterial).opacity = 0.82;
    fb.group.visible = true;

    const debrisCount = Math.round(18 * scaleMult);
    for (let i = 0; i < debrisCount; i++) {
      const chunk = this.debrisPool.acquire();
      chunk.mesh.scale.setScalar((0.85 + Math.random() * 0.65) * Math.min(1.4, scaleMult));
      chunk.mesh.position.copy(point).addScaledVector(normal, 0.25);
      chunk.vel.set(
        (Math.random() - 0.5) * 18 * scaleMult,
        4.5 + Math.random() * 11 * scaleMult,
        (Math.random() - 0.5) * 18 * scaleMult
      );
      chunk.rotVel.set(Math.random() * 14, Math.random() * 14, Math.random() * 14);
      chunk.age = 0;
      chunk.mesh.visible = true;
    }

    for (let i = 0; i < 8; i++) {
      this.spawnRocketSmokePuff(
        point.clone().add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 2.6 * scaleMult,
            0.4 + Math.random() * 2.2 * scaleMult,
            (Math.random() - 0.5) * 2.6 * scaleMult
          )
        ),
        2.8 * scaleMult
      );
    }

    this.explosionFlash.position.copy(point).addScaledVector(normal, 1.2);
    this.explosionFlash.intensity = 68 * scaleMult;
    this.explosionFlashAge = 0;
  }

  public createCombatDroneVisual(): {
    group: THREE.Group;
    rotors: THREE.Object3D[];
    attachedBomb: THREE.Object3D | null;
  } {
    const group = this.assets.cloneModel('/assets/models/combat_drone.glb');
    const rotors: THREE.Object3D[] = [];
    for (const rName of ['RotorFL', 'RotorFR', 'RotorRL', 'RotorRR']) {
      const rNode = group.getObjectByName(rName);
      if (rNode) rotors.push(rNode);
    }
    const attachedBomb = group.getObjectByName('AttachedBomb') ?? null;
    this.root.add(group);
    return { group, rotors, attachedBomb };
  }

  public createDroneBombVisual(): THREE.Group {
    const g = this.assets.cloneModel('/assets/models/drone_bomb.glb');
    this.root.add(g);
    return g;
  }

  public removeSceneGroup(group: THREE.Group): void {
    this.root.remove(group);
  }

  public createRocketProjectileGroup(isGrenade = false): THREE.Group {
    const g = this.assets.cloneModel(
      isGrenade ? '/assets/models/m79_grenade.glb' : '/assets/models/pg7_rocket.glb'
    );
    if (!isGrenade) {
      const light = new THREE.PointLight(0xff7b1c, 6.5, 12, 1.8);
      light.position.set(0, 0, 0.45);
      g.add(light);
    }
    this.root.add(g);
    return g;
  }

  public removeRocketProjectileGroup(group: THREE.Group): void {
    this.root.remove(group);
  }

  public spawnRocketSmokePuff(pos: THREE.Vector3, initialScale = 0.65): void {
    const puff = this.rocketSmokePool.acquire();
    puff.mesh.position.copy(pos);
    puff.mesh.scale.setScalar(initialScale);
    puff.age = 0;
    const mat = puff.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.52;
    puff.mesh.visible = true;
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const t = this.tracerPool.acquire();
    const posAttr = t.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, start.x, start.y, start.z);
    posAttr.setXYZ(1, end.x, end.y, end.z);
    posAttr.needsUpdate = true;
    t.age = 0;
    t.line.visible = true;
  }

  public spawnShellCasing(origin: THREE.Vector3, rightDir: THREE.Vector3, upDir: THREE.Vector3): void {
    if (this.shellPool.activeItems.size >= this.quality.maxShellCasings) return;
    const shell = this.shellPool.acquire();
    shell.mesh.position.copy(origin);
    shell.vel
      .copy(rightDir)
      .multiplyScalar(2.1 + Math.random() * 1.1)
      .addScaledVector(upDir, 1.5 + Math.random() * 0.8);
    shell.rotVel.set(Math.random() * 18, Math.random() * 18, Math.random() * 18);
    shell.age = 0;
    shell.mesh.visible = true;
  }

  public destroyPropVisual(
    propId: string,
    worldPos: THREE.Vector3,
    isExplosive: boolean,
    modelPath = ''
  ): void {
    const obj = this.propVisuals.get(propId);
    const isVehicle =
      modelPath.includes('apc_vehicle') || modelPath.includes('military_truck');

    if (obj) {
      if (isVehicle) {
        // Transform APC or Military Truck into a charred, tilted, burning & smoking vehicle wreck!
        const saved = this.propSavedStates.get(propId);
        const charredMat = new THREE.MeshStandardMaterial({
          color: 0x1b1918,
          roughness: 0.94,
          metalness: 0.28,
          emissive: 0x2b0b02,
          emissiveIntensity: 0.65,
        });
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.material = charredMat;
          }
        });
        obj.position.y = (saved ? saved.posY : worldPos.y) - 0.18;
        obj.rotation.x = -0.07;
        obj.rotation.z = 0.17;

        const fireGroup = new THREE.Group();
        fireGroup.position.set(worldPos.x, worldPos.y + 1.35, worldPos.z);

        const flameMesh = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.68, 1),
          new THREE.MeshBasicMaterial({
            color: 0xff6818,
            transparent: true,
            opacity: 0.86,
            depthWrite: false,
          })
        );
        const smokePlane = new THREE.Mesh(
          new THREE.PlaneGeometry(5.5, 6.2),
          this.smokeMaterial
        );
        smokePlane.position.y = 2.4;

        const light = new THREE.PointLight(0xff5e14, 5.5, 12, 1.6);
        light.position.y = 0.65;
        fireGroup.add(flameMesh, smokePlane, light);
        this.root.add(fireGroup);
        this.wreckFires.push({
          group: fireGroup,
          smokePlane,
          flameMesh,
          light,
          phase: Math.random() * Math.PI * 2,
        });
      } else {
        obj.visible = false;
      }
    }

    if (isExplosive) {
      this.spawnBlastCraterAndExplosion(
        worldPos,
        new THREE.Vector3(0, 1, 0),
        isVehicle ? 1.42 : 1.12
      );
    } else {
      for (let i = 0; i < 10; i++) {
        const chunk = this.debrisPool.acquire();
        chunk.mesh.position.copy(worldPos).add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 0.8,
            0.35 + Math.random() * 0.55,
            (Math.random() - 0.5) * 0.8
          )
        );
        chunk.vel.set(
          (Math.random() - 0.5) * 8.5,
          2.8 + Math.random() * 4.5,
          (Math.random() - 0.5) * 8.5
        );
        chunk.rotVel.set(Math.random() * 12, Math.random() * 12, Math.random() * 12);
        chunk.age = 0;
        chunk.mesh.visible = true;
      }
    }
  }

  public resetProps(): void {
    for (const wf of this.wreckFires) {
      this.root.remove(wf.group);
    }
    this.wreckFires.length = 0;

    for (const [id, obj] of this.propVisuals.entries()) {
      obj.visible = true;
      const saved = this.propSavedStates.get(id);
      if (saved) {
        obj.position.y = saved.posY;
        obj.rotation.x = saved.rotX;
        obj.rotation.z = saved.rotZ;
        for (const entry of saved.origMaterials) {
          entry.mesh.material = entry.material;
        }
      }
    }
  }

  public update(dt: number, elapsedSec: number, camera: THREE.Camera): void {
    if (this.smokeMaterial.uniforms.uTime) {
      this.smokeMaterial.uniforms.uTime.value = elapsedSec;
    }
    if (this.riverMaterial.uniforms.uTime) {
      this.riverMaterial.uniforms.uTime.value = elapsedSec;
    }
    if (this.sunShaftMaterial.uniforms.uTime) {
      this.sunShaftMaterial.uniforms.uTime.value = elapsedSec;
    }
    this.windTimeUniform.value = elapsedSec;

    if (this.skyDome) {
      this.skyDome.position.set(camera.position.x, 0, camera.position.z);
    }

    for (const p of this.smokePlanes) {
      p.quaternion.copy(camera.quaternion);
    }
    if (this.dustMotes) {
      this.dustMotes.rotation.y = elapsedSec * 0.014;
      this.dustMotes.position.y = Math.sin(elapsedSec * 0.45) * 0.25;
    }

    // Center shadow frustum near player for crisp close-up foliage/soldier shadows
    if (this.sunLight && this.quality.shadowsEnabled) {
      const snap = 4.0;
      const cx = Math.round(camera.position.x / snap) * snap;
      const cz = Math.round(camera.position.z / snap) * snap;
      this.sunLight.position.set(cx + 82, 96, cz - 74);
      this.sunLight.target.position.set(cx, 0, cz);
      this.sunLight.target.updateMatrixWorld();
    }

    for (const rt of this.rangeTargets) {
      if (rt.strafeSpan > 0) {
        rt.group.position.x = rt.basePos.x + Math.sin(elapsedSec * rt.speed) * rt.strafeSpan;
      }
      rt.hitTilt = THREE.MathUtils.damp(rt.hitTilt, 0, 6.5, dt);
      rt.group.rotation.x = rt.hitTilt;
    }

    if (this.explosionFlashAge < 1.0) {
      this.explosionFlashAge += dt;
      this.explosionFlash.intensity = Math.max(0, 42 * Math.exp(-this.explosionFlashAge * 9.0));
    }

    const toReleaseShells: ActiveShell[] = [];
    for (const s of this.shellPool.activeItems) {
      s.age += dt;
      if (s.age > 2.2) {
        toReleaseShells.push(s);
        continue;
      }
      s.vel.y -= 18.0 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      const floorY = sampleTerrainHeight(s.mesh.position.x, s.mesh.position.z) + 0.02;
      if (s.mesh.position.y < floorY) {
        s.mesh.position.y = floorY;
        s.vel.y = Math.abs(s.vel.y) * 0.35;
        s.vel.x *= 0.65;
        s.vel.z *= 0.65;
      }
    }
    for (const s of toReleaseShells) this.shellPool.release(s);

    const toReleaseTracers: ActiveTracer[] = [];
    for (const t of this.tracerPool.activeItems) {
      t.age += dt;
      if (t.age >= t.maxAge) {
        toReleaseTracers.push(t);
      } else {
        const mat = t.line.material as THREE.LineBasicMaterial;
        mat.opacity = 0.85 * (1 - t.age / t.maxAge);
      }
    }
    for (const t of toReleaseTracers) this.tracerPool.release(t);

    const toReleaseDebris: ActiveDebris[] = [];
    for (const d of this.debrisPool.activeItems) {
      d.age += dt;
      if (d.age > 2.6) {
        toReleaseDebris.push(d);
        continue;
      }
      d.vel.y -= 19.6 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      const floorY = sampleTerrainHeight(d.mesh.position.x, d.mesh.position.z) + 0.06;
      if (d.mesh.position.y < floorY) {
        d.mesh.position.y = floorY;
        d.vel.y = Math.abs(d.vel.y) * 0.28;
        d.vel.x *= 0.72;
        d.vel.z *= 0.72;
      }
    }
    for (const d of toReleaseDebris) {
      d.mesh.scale.setScalar(1);
      this.debrisPool.release(d);
    }

    const toReleaseSmoke: ActiveRocketSmoke[] = [];
    for (const p of this.rocketSmokePool.activeItems) {
      p.age += dt;
      if (p.age > 0.95) {
        toReleaseSmoke.push(p);
        continue;
      }
      p.mesh.position.y += 0.85 * dt;
      p.mesh.scale.addScalar(dt * 1.9);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.52 * (1 - p.age / 0.95);
    }
    for (const p of toReleaseSmoke) this.rocketSmokePool.release(p);

    const toReleaseFireballs: ActiveFireball[] = [];
    for (const fb of this.fireballPool.activeItems) {
      fb.age += dt;
      if (fb.age >= fb.maxAge) {
        toReleaseFireballs.push(fb);
        continue;
      }
      const t = fb.age / fb.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 3);
      fb.core.scale.setScalar((0.4 + easeOut * 2.8) * fb.scaleMult);
      fb.shell.scale.setScalar((0.45 + easeOut * 4.2) * fb.scaleMult);
      fb.shockRing.scale.setScalar((0.5 + easeOut * 7.8) * fb.scaleMult);
      (fb.core.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.96 * (1 - t * 1.35));
      (fb.shell.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.84 * (1 - t));
      (fb.shockRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.82 * (1 - t));
    }
    for (const fb of toReleaseFireballs) this.fireballPool.release(fb);

    for (const wf of this.wreckFires) {
      wf.smokePlane.quaternion.copy(camera.quaternion);
      const flicker = Math.sin(elapsedSec * 17.0 + wf.phase) * 0.22 + Math.cos(elapsedSec * 29.0) * 0.14;
      wf.flameMesh.scale.set(1 + flicker * 0.35, 1.15 + flicker * 0.55, 1 + flicker * 0.35);
      wf.flameMesh.rotation.y = elapsedSec * 2.4;
      wf.light.intensity = 5.2 + flicker * 3.5;
    }
  }
}

/**
 * Builds a multi-blade radial arching fern / grass rosette BufferGeometry for single-draw-call InstancedMesh.
 */
function buildCrossedFoliageRosetteGeometry(
  spreadRadius: number,
  height: number,
  bladePairs: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const totalBlades = bladePairs * 2;
  for (let b = 0; b < totalBlades; b++) {
    const ang = (b / totalBlades) * Math.PI * 2 + (b % 2) * 0.22;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const baseIdx = positions.length / 3;

    // 3-segment arching frond from center root outward & upward
    const w0 = spreadRadius * 0.14;
    const w1 = spreadRadius * 0.24;
    const rMid = spreadRadius * 0.52;
    const rTip = spreadRadius;

    const pts: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [-sinA * w0, 0.0, cosA * w0, 0, 0],
      [sinA * w0, 0.0, -cosA * w0, 1, 0],
      [cosA * rMid - sinA * w1, height * 0.78, sinA * rMid + cosA * w1, 0, 0.55],
      [cosA * rMid + sinA * w1, height * 0.78, sinA * rMid - cosA * w1, 1, 0.55],
      [cosA * rTip, height * 0.52, sinA * rTip, 0.5, 1],
    ];

    for (const [px, py, pz, u, v] of pts) {
      positions.push(px, py, pz);
      normals.push(cosA * 0.25, 0.94, sinA * 0.25);
      uvs.push(u, v);
    }

    indices.push(
      baseIdx,
      baseIdx + 1,
      baseIdx + 2,
      baseIdx + 1,
      baseIdx + 3,
      baseIdx + 2,
      baseIdx + 2,
      baseIdx + 3,
      baseIdx + 4
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a 4-leaf broad tropical Elephant-Ear Taro clump geometry.
 */
function buildTaroClumpGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.35;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const h = 0.85 + (i % 2) * 0.25;
    const r = 0.58;
    const w = 0.38;
    const base = positions.length / 3;

    // Broad tilted heart-shaped leaf pad + stem
    const cx = ca * r;
    const cz = sa * r;
    positions.push(
      cx - sa * w, h + 0.08, cz + ca * w,
      cx + sa * w, h + 0.08, cz - ca * w,
      cx + ca * 0.48 - sa * w * 0.65, h - 0.14, cz + sa * 0.48 + ca * w * 0.65,
      cx + ca * 0.48 + sa * w * 0.65, h - 0.14, cz + sa * 0.48 - ca * w * 0.65,
      0, 0, 0,
      ca * 0.05, 0, sa * 0.05
    );
    for (let k = 0; k < 6; k++) {
      normals.push(ca * 0.2, 0.96, sa * 0.2);
      uvs.push(k % 2, k / 5);
    }
    indices.push(
      base, base + 1, base + 2,
      base + 1, base + 3, base + 2,
      base + 4, base + 5, base,
      base + 5, base + 1, base
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Merges an array of indexed/non-indexed BufferGeometries into a single BufferGeometry for zero-overhead GPU Instancing.
 */
function mergePartGeometries(
  parts: ReadonlyArray<{ geo: THREE.BufferGeometry; color?: readonly [number, number, number] }>,
  withColors = false
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (const { geo, color } of parts) {
    const posAttr = geo.getAttribute('position');
    const normAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const baseVertex = positions.length / 3;

    for (let i = 0; i < posAttr.count; i++) {
      positions.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
      normals.push(
        normAttr ? normAttr.getX(i) : 0,
        normAttr ? normAttr.getY(i) : 1,
        normAttr ? normAttr.getZ(i) : 0
      );
      uvs.push(uvAttr ? uvAttr.getX(i) : 0, uvAttr ? uvAttr.getY(i) : 0);
      if (withColors) {
        const c = color ?? [1, 1, 1];
        colors.push(c[0], c[1], c[2]);
      }
    }

    const idx = geo.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices.push(baseVertex + idx.getX(i));
      }
    } else {
      for (let i = 0; i < posAttr.count; i++) {
        indices.push(baseVertex + i);
      }
    }
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (withColors) {
    merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  merged.setIndex(indices);
  return merged;
}

/**
 * Builds an organic Dipterocarp rainforest tree trunk with 4 flared buttress roots + 4 forked upper canopy limbs.
 */
function buildDipterocarpTreeTrunkGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry }> = [];

  const lowerBole = new THREE.CylinderGeometry(0.28, 0.46, 5.2, 9);
  lowerBole.translate(0, 2.6, 0);
  parts.push({ geo: lowerBole });

  const upperBole = new THREE.CylinderGeometry(0.16, 0.28, 4.6, 8);
  upperBole.rotateZ(0.035);
  upperBole.translate(0.08, 7.3, 0);
  parts.push({ geo: upperBole });

  // 4 Flared Tropical Buttress Roots
  for (let r = 0; r < 4; r++) {
    const ang = (r / 4) * Math.PI * 2 + 0.38;
    const fin = new THREE.BoxGeometry(0.14, 1.65, 0.92);
    fin.rotateX(-0.36);
    fin.rotateY(-ang + Math.PI * 0.5);
    fin.translate(Math.cos(ang) * 0.48, 0.68, Math.sin(ang) * 0.48);
    parts.push({ geo: fin });
  }

  // 4 Spreading Upper Canopy Limbs
  const branches: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-1.05, 8.25, 0.65, 0.46, -0.58],
    [1.15, 8.45, -0.58, -0.44, 0.62],
    [-0.58, 8.85, -1.02, -0.56, -0.34],
    [0.64, 8.65, 1.04, 0.54, 0.38],
  ];
  for (const [bx, by, bz, rx, rz] of branches) {
    const limb = new THREE.CylinderGeometry(0.075, 0.15, 2.8, 6);
    limb.rotateX(rx);
    limb.rotateZ(rz);
    limb.translate(bx, by, bz);
    parts.push({ geo: limb });
  }

  return mergePartGeometries(parts, false);
}

/**
 * Builds a multi-clustered 7-lobe layered rainforest canopy crown with natural underside AO & sunlit top tinting.
 */
function buildLayeredRainforestCrownGeometry(): THREE.BufferGeometry {
  const lobes: ReadonlyArray<{
    pos: readonly [number, number, number];
    scale: readonly [number, number, number];
    shade: readonly [number, number, number];
  }> = [
    // Shaded lower sub-crowns resting on lateral boughs
    { pos: [-1.95, 8.65, 1.15], scale: [2.25, 1.15, 2.15], shade: [0.62, 0.68, 0.58] },
    { pos: [2.05, 8.85, -1.05], scale: [2.3, 1.18, 2.2], shade: [0.65, 0.7, 0.6] },
    { pos: [-1.05, 9.15, -1.85], scale: [2.15, 1.12, 2.05], shade: [0.72, 0.76, 0.66] },
    { pos: [1.15, 9.05, 1.85], scale: [2.1, 1.15, 2.05], shade: [0.74, 0.78, 0.68] },
    // Mid umbrella layer
    { pos: [0.0, 9.65, 0.0], scale: [3.35, 1.35, 3.25], shade: [0.85, 0.9, 0.8] },
    // Sunlit emergent upper crown domes
    { pos: [-0.85, 10.65, 0.45], scale: [2.15, 1.18, 2.05], shade: [1.04, 1.08, 0.92] },
    { pos: [0.75, 10.95, -0.35], scale: [2.35, 1.25, 2.25], shade: [1.12, 1.16, 0.96] },
  ];

  const parts = lobes.map((lobe) => {
    const g = new THREE.IcosahedronGeometry(1.0, 1);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ruffle = 1.0 + 0.14 * Math.sin(vx * 4.3 + vy * 3.7) * Math.cos(vz * 4.1);
      pos.setXYZ(i, vx * lobe.scale[0] * ruffle, vy * lobe.scale[1] * ruffle, vz * lobe.scale[2] * ruffle);
    }
    g.computeVertexNormals();
    g.translate(lobe.pos[0], lobe.pos[1], lobe.pos[2]);
    return { geo: g, color: lobe.shade };
  });

  return mergePartGeometries(parts, true);
}

/**
 * Builds a shell-shattered, splintered war-ground tree trunk snag for No-Man's-Land & artillery craters.
 */
function buildShatteredWarTreeGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry }> = [];
  const stump = new THREE.CylinderGeometry(0.2, 0.38, 3.8, 8);
  stump.translate(0, 1.9, 0);
  parts.push({ geo: stump });

  for (let s = 0; s < 4; s++) {
    const ang = (s / 4) * Math.PI * 2 + 0.3;
    const shard = new THREE.ConeGeometry(0.09, 1.25 + (s % 2) * 0.45, 5);
    shard.translate(Math.cos(ang) * 0.11, 4.15 + (s % 2) * 0.18, Math.sin(ang) * 0.11);
    parts.push({ geo: shard });
  }
  const brokenLimb = new THREE.CylinderGeometry(0.05, 0.12, 1.5, 6);
  brokenLimb.rotateZ(0.85);
  brokenLimb.translate(-0.55, 2.95, 0.1);
  parts.push({ geo: brokenLimb });

  return mergePartGeometries(parts, false);
}
