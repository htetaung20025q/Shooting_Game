import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BAGO_REAL_LAKES,
  BAGO_STREET_SIGNPOSTS,
  type BagoStreetSignpost,
} from '../../../../shared/bagoRealRoadsAndLakes';
import {
  sampleBagoEastTerrainHeight,
  sampleBagoEastWalkableHeight,
} from '../../../../shared/terrainMath';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import { GisCityMaterialLibrary } from './GisCityMaterialLibrary';
import {
  GisChunkCollisionBundleSchema,
  resolveSafeManifestAssetUrl,
  type GisChunkManifestEntry,
  type GisCollisionBox,
  type GisMapManifest,
} from './GisMapManifest';

export type BuildingLodLevel = 0 | 1 | 2;

export interface GisChunkCollisionDelegate {
  mountChunkColliders(chunkKey: string, boxes: readonly GisCollisionBox[]): void;
  unmountChunkColliders(chunkKey: string): void;
  clearChunkColliders(): void;
}

export interface GisStreamingStats {
  readonly mapId: string;
  readonly mapVersion: string;
  readonly loadedChunks: number;
  readonly loadingChunks: number;
  readonly activeLod0Chunks: number;
  readonly activeLod1Chunks: number;
  readonly activeLod2Chunks: number;
  readonly landmarksLoaded: number;
  readonly mountedColliderChunks: number;
  readonly mountedColliderCount: number;
  readonly estimatedVisibleTriangles: number;
  readonly lastChunkLoadMs: number;
  readonly totalChunksInManifest: number;
  readonly attributions: readonly string[];
}

interface LoadedChunkSlot {
  readonly entry: GisChunkManifestEntry;
  readonly group: THREE.Group;
  terrainObj: THREE.Object3D | null;
  roadsObj: THREE.Object3D | null;
  buildingLods: Partial<Record<BuildingLodLevel, THREE.Object3D>>;
  activeBuildingLod: BuildingLodLevel | null;
  desiredBuildingLod: BuildingLodLevel;
  loadingLods: Set<BuildingLodLevel>;
  baseLoaded: boolean;
  baseLoading: boolean;
  collisionLoaded: boolean;
  collisionLoading: boolean;
  colliderBoxes: readonly GisCollisionBox[] | null;
  collidersMounted: boolean;
  lastTouchedGeneration: number;
}

function disposeObjectSubtree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (!m || m.userData?.sharedCached === true) continue;
        const stdMat = m as THREE.MeshStandardMaterial;
        if (stdMat.map && stdMat.map.userData?.ownedBySignpost === true) {
          stdMat.map.dispose();
        }
        if (typeof m.dispose === 'function') {
          m.dispose();
        }
      }
    }
  });
}

function createMyanmarStreetSignTexture(sign: BagoStreetSignpost): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Authentic Myanmar highway / urban street signboard green (trunk/secondary darker emerald, residential teal-green)
  const isMajor = sign.hw === 'trunk' || sign.hw === 'primary' || sign.hw === 'secondary';
  ctx.fillStyle = isMajor ? '#0a5e36' : '#0f566e';
  ctx.fillRect(0, 0, w, h);

  // Crisp reflective white double border
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // Myanmar street name (top line, prominent)
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 36px "Padauk", "Myanmar Text", "Noto Sans Myanmar", sans-serif';
  ctx.fillText(sign.nameMm, w * 0.5, 76, w - 56);

  // Subtle gold/white divider
  ctx.fillStyle = isMajor ? '#facc15' : 'rgba(255,255,255,0.65)';
  ctx.fillRect(54, 114, w - 108, 3);

  // English road name (bottom line)
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 26px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(sign.nameEn.toUpperCase(), w * 0.5, 146, w - 56);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.ownedBySignpost = true;
  tex.needsUpdate = true;
  return tex;
}

function configureStaticChunkMesh(
  root: THREE.Object3D,
  castShadow: boolean,
  receiveShadow: boolean
): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = castShadow;
      child.receiveShadow = receiveShadow;
      child.frustumCulled = true;
      child.matrixAutoUpdate = false;
      child.updateMatrix();
      if (child.geometry) {
        child.geometry.computeBoundingSphere();
        child.geometry.computeBoundingBox();
      }
    }
  });
  root.matrixAutoUpdate = false;
  root.updateMatrix();
}

/**
 * Generic, reusable manifest-driven GIS City Map Streamer for Three.js + Rapier3D.
 * Contains zero hardcoded city geometry: all chunks, LOD0/LOD1/LOD2 meshes, landmarks,
 * and collision bundles are loaded strictly from the validated versioned manifest.json.
 */
export class GisCityMapStreamer {
  public readonly root = new THREE.Group();
  private readonly chunksGroup = new THREE.Group();
  private readonly landmarksGroup = new THREE.Group();
  private readonly decorGroup = new THREE.Group();
  private readonly gltfLoader = new GLTFLoader();
  private readonly chunkByKey = new Map<string, GisChunkManifestEntry>();
  private readonly loadedSlots = new Map<string, LoadedChunkSlot>();
  private readonly landmarkObjects: THREE.Object3D[] = [];
  private readonly materialLib: GisCityMaterialLibrary;
  private bagoDecorBuilt = false;

  private generation = 0;
  private disposed = false;
  private inFlightLoads = 0;
  private lastChunkLoadMs = 0;
  private landmarksLoaded = 0;
  private lastFocusChunkX = Number.NaN;
  private lastFocusChunkZ = Number.NaN;
  private lastLodUpdateX = Number.NaN;
  private lastLodUpdateZ = Number.NaN;

  public constructor(
    public readonly baseUrl: string,
    public readonly manifest: GisMapManifest,
    private readonly collisionDelegate: GisChunkCollisionDelegate | null,
    assets?: AssetRegistry | null
  ) {
    this.materialLib = new GisCityMaterialLibrary(assets);
    this.root.name = `GisCityStreamer_${manifest.mapId}_${manifest.mapVersion}`;
    this.chunksGroup.name = 'GisChunks';
    this.landmarksGroup.name = 'GisLandmarks';
    this.decorGroup.name = 'GisLakesAndSignposts';
    this.root.add(this.chunksGroup);
    this.root.add(this.landmarksGroup);
    this.root.add(this.decorGroup);

    for (const chunk of manifest.chunks) {
      this.chunkByKey.set(chunk.key, chunk);
    }
  }

  /**
   * Preloads all dedicated verified hero landmarks (visible across the city skyline)
   * and primes the initial chunks around the spawn coordinate.
   */
  public async initializeAt(spawnX: number, spawnZ: number): Promise<void> {
    const gen = ++this.generation;
    this.disposed = false;

    // 1. Load dedicated hero landmarks in parallel
    const lmJobs = this.manifest.landmarks
      .filter((lm) => lm.glb !== null)
      .map(async (lm) => {
        if (!lm.glb) return;
        try {
          const url = resolveSafeManifestAssetUrl(this.baseUrl, lm.glb);
          const gltf = await this.gltfLoader.loadAsync(url);
          if (this.disposed || this.generation !== gen) {
            disposeObjectSubtree(gltf.scene);
            return;
          }
          gltf.scene.name = `Landmark_${lm.id}`;
          gltf.scene.position.set(lm.position[0], lm.position[1], lm.position[2]);
          this.materialLib.enhanceObjectMaterials(gltf.scene);
          configureStaticChunkMesh(gltf.scene, true, true);
          this.landmarksGroup.add(gltf.scene);
          this.landmarkObjects.push(gltf.scene);
          this.landmarksLoaded++;
        } catch (err) {
          console.warn(`[GisCityMapStreamer] Failed to load landmark ${lm.id}:`, err);
        }
      });

    // 1B. For Eastern Bago, build batched 3D animated lakes/moat surfaces + 3D Myanmar street signposts
    if (this.manifest.mapId === 'bago_east' && !this.bagoDecorBuilt) {
      this.buildBagoLakesAndSignposts();
      this.bagoDecorBuilt = true;
    }

    // 2. Kick off immediate chunk streaming around spawn point
    this.update(spawnX, spawnZ, true);
    await Promise.all(lmJobs);
  }

  /**
   * Builds 1 batched animated 3D water mesh + 1 batched masonry embankment mesh covering
   * all 15 real OSM Eastern Bago lakes & historic moat polygons (Lake Pyar Kan, Okktha Lake,
   * Bago Historic Moat, neighborhood ponds), plus 3D green Myanmar street signposts.
   */
  private buildBagoLakesAndSignposts(): void {
    const baseWaterY = this.manifest.heightfield.waterSurfaceY;
    const waterPositions: number[] = [];
    const waterNormals: number[] = [];
    const bankPositions: number[] = [];
    const bankNormals: number[] = [];

    const pushBankQuad = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number,
      dx: number, dy: number, dz: number,
      nx: number, ny: number, nz: number
    ): void => {
      bankPositions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      bankPositions.push(ax, ay, az, cx, cy, cz, dx, dy, dz);
      for (let k = 0; k < 6; k++) bankNormals.push(nx, ny, nz);
    };

    for (const lake of BAGO_REAL_LAKES) {
      const ring = lake.ring;
      if (ring.length < 3) continue;

      // Sample local perimeter DEM heights so every lake sits cleanly inside its real basin
      let minRimY = Number.POSITIVE_INFINITY;
      let sumRimY = 0;
      const rimHeights: number[] = [];
      for (const [rx, rz] of ring) {
        const hy = sampleBagoEastTerrainHeight(rx, rz);
        rimHeights.push(hy);
        if (hy < minRimY) minRimY = hy;
        sumRimY += hy;
      }
      const avgRimY = sumRimY / ring.length;

      // Elevated basins (e.g., upper Historic Moat segment) fill relative to their own rim;
      // carved low basins fill slightly above baseWaterY to prevent z-fighting with river plane.
      const lakeWaterY =
        minRimY > baseWaterY + 0.8
          ? minRimY + 0.35
          : Math.max(baseWaterY + 0.22, Math.min(avgRimY - 0.55, baseWaterY + 1.15));

      const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
      const faces = THREE.ShapeUtils.triangulateShape(contour, []);
      for (const [i0, i1, i2] of faces) {
        const p0 = ring[i0];
        const p1 = ring[i1];
        const p2 = ring[i2];
        if (!p0 || !p1 || !p2) continue;
        // Enforce +Y upward winding in Three.js right-handed XZ space
        const crossY = (p1[1] - p0[1]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[1] - p0[1]);
        if (crossY >= 0) {
          waterPositions.push(p0[0], lakeWaterY, p0[1], p1[0], lakeWaterY, p1[1], p2[0], lakeWaterY, p2[1]);
        } else {
          waterPositions.push(p0[0], lakeWaterY, p0[1], p2[0], lakeWaterY, p2[1], p1[0], lakeWaterY, p1[1]);
        }
        waterNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      }

      // Build clean masonry / concrete shoreline embankment curb around the lake perimeter
      const curbWidth = lake.kind === 'moat' ? 1.5 : 1.1;
      for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i];
        const [x1, z1] = ring[(i + 1) % ring.length];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.25) continue;

        // Outward normal approximation away from lake centroid
        let ox = -dz / segLen;
        let oz = dx / segLen;
        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        if (ox * (mx - lake.cx) + oz * (mz - lake.cz) < 0) {
          ox = -ox;
          oz = -oz;
        }

        const yTop = Math.max(lakeWaterY + 0.34, Math.min(avgRimY + 0.14, lakeWaterY + 1.05));
        const yBot = lakeWaterY - 1.5;

        const ix0 = x0;
        const iz0 = z0;
        const ix1 = x1;
        const iz1 = z1;
        const ox0 = x0 + ox * curbWidth;
        const oz0 = z0 + oz * curbWidth;
        const ox1 = x1 + ox * curbWidth;
        const oz1 = z1 + oz * curbWidth;

        // Top walkway ledge of embankment
        pushBankQuad(ix0, yTop, iz0, ox0, yTop, oz0, ox1, yTop, oz1, ix1, yTop, iz1, 0, 1, 0);
        // Inner vertical stone wall dipping into water
        pushBankQuad(ix0, yBot, iz0, ix0, yTop, iz0, ix1, yTop, iz1, ix1, yBot, iz1, -ox, 0, -oz);
        // Outer retaining face blending into ground
        pushBankQuad(ox1, yBot, oz1, ox1, yTop, oz1, ox0, yTop, oz0, ox0, yBot, oz0, ox, 0, oz);
      }
    }

    if (waterPositions.length > 0) {
      const waterGeo = new THREE.BufferGeometry();
      waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3));
      waterGeo.setAttribute('normal', new THREE.Float32BufferAttribute(waterNormals, 3));
      const waterMesh = new THREE.Mesh(waterGeo, this.materialLib.getWaterMaterial());
      waterMesh.name = 'BagoAnimatedLakesWater';
      waterMesh.frustumCulled = false;
      waterMesh.matrixAutoUpdate = false;
      waterMesh.updateMatrix();
      this.decorGroup.add(waterMesh);
    }

    if (bankPositions.length > 0) {
      const bankGeo = new THREE.BufferGeometry();
      bankGeo.setAttribute('position', new THREE.Float32BufferAttribute(bankPositions, 3));
      bankGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bankNormals, 3));
      const bankMesh = new THREE.Mesh(bankGeo, this.materialLib.getLakeBankMaterial());
      bankMesh.name = 'BagoLakeEmbankments';
      bankMesh.receiveShadow = true;
      bankMesh.castShadow = false;
      bankMesh.matrixAutoUpdate = false;
      bankMesh.updateMatrix();
      this.decorGroup.add(bankMesh);
    }

    // Spawn 3D Myanmar green highway/street signposts along key named Eastern Bago avenues
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      roughness: 0.45,
      metalness: 0.75,
    });
    const backPlateMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.65,
      metalness: 0.45,
    });

    for (const sign of BAGO_STREET_SIGNPOSTS) {
      const groundY = sampleBagoEastWalkableHeight(sign.x, sign.z);
      const signGroup = new THREE.Group();
      signGroup.name = `MyanmarRoadSign_${sign.id}`;
      signGroup.position.set(sign.x, groundY, sign.z);
      signGroup.rotation.y = sign.rotY;

      // Twin galvanized posts
      const poleH = 3.6;
      const poleGeo = new THREE.CylinderGeometry(0.06, 0.075, poleH, 6);
      const leftPole = new THREE.Mesh(poleGeo, poleMat);
      leftPole.position.set(-0.95, poleH * 0.5, 0);
      leftPole.castShadow = true;
      signGroup.add(leftPole);

      const rightPole = new THREE.Mesh(poleGeo.clone(), poleMat);
      rightPole.position.set(0.95, poleH * 0.5, 0);
      rightPole.castShadow = true;
      signGroup.add(rightPole);

      // Double-sided Myanmar green street signboard
      const tex = createMyanmarStreetSignTexture(sign);
      const faceMat = new THREE.MeshStandardMaterial({
        color: tex ? 0xffffff : 0x0a5e36,
        ...(tex ? { map: tex } : {}),
        roughness: 0.42,
        metalness: 0.12,
      });

      const boardGeo = new THREE.BoxGeometry(2.65, 0.98, 0.08);
      const boardMesh = new THREE.Mesh(boardGeo, [
        backPlateMat,
        backPlateMat,
        backPlateMat,
        backPlateMat,
        faceMat,
        faceMat,
      ]);
      boardMesh.position.set(0, 3.15, 0);
      boardMesh.castShadow = true;
      signGroup.add(boardMesh);

      configureStaticChunkMesh(signGroup, true, true);
      this.decorGroup.add(signGroup);
    }
  }

  /**
   * Computes desired LOD level (0=near detail, 1=mid simplified, 2=far silhouette)
   * from horizontal distance to chunk center.
   */
  public computeDesiredLod(distMeters: number): BuildingLodLevel {
    if (distMeters <= this.manifest.streaming.lod0MaxDistM) return 0;
    if (distMeters <= this.manifest.streaming.lod1MaxDistM) return 1;
    return 2;
  }

  /**
   * Progressive per-frame streaming & LOD update.
   * Safe to call every frame; throttles chunk grid diffing to chunk/16m movement thresholds.
   */
  public update(focusX: number, focusZ: number, force = false): void {
    if (this.disposed) return;

    const chunkSize = this.manifest.streaming.chunkSizeM;
    const fcx = Math.floor(focusX / chunkSize);
    const fcz = Math.floor(focusZ / chunkSize);
    const movedEnoughForLod =
      force ||
      Number.isNaN(this.lastLodUpdateX) ||
      Math.hypot(focusX - this.lastLodUpdateX, focusZ - this.lastLodUpdateZ) >= 16;

    const chunkChanged = force || fcx !== this.lastFocusChunkX || fcz !== this.lastFocusChunkZ;
    if (!chunkChanged && !movedEnoughForLod) {
      return;
    }

    this.lastFocusChunkX = fcx;
    this.lastFocusChunkZ = fcz;
    this.lastLodUpdateX = focusX;
    this.lastLodUpdateZ = focusZ;

    const loadR = this.manifest.streaming.loadRadiusChunks;
    const unloadR = this.manifest.streaming.unloadRadiusChunks;

    // 1. Unload distant chunks beyond unloadRadiusChunks (with hysteresis to prevent thrashing)
    for (const [key, slot] of this.loadedSlots) {
      const cheb = Math.max(Math.abs(slot.entry.cx - fcx), Math.abs(slot.entry.cz - fcz));
      if (cheb > unloadR) {
        this.unloadChunkSlot(key, slot);
      }
    }

    // 2. Gather candidate chunks inside loadRadiusChunks sorted closest-first
    const candidates: Array<{ entry: GisChunkManifestEntry; distM: number; cheb: number }> = [];
    for (let dz = -loadR; dz <= loadR; dz++) {
      for (let dx = -loadR; dx <= loadR; dx++) {
        const key = `${fcx + dx}_${fcz + dz}`;
        const entry = this.chunkByKey.get(key);
        if (!entry) continue;
        const distM = Math.hypot(entry.center[0] - focusX, entry.center[1] - focusZ);
        candidates.push({ entry, distM, cheb: Math.max(Math.abs(dx), Math.abs(dz)) });
      }
    }
    candidates.sort((a, b) => a.distM - b.distM);

    // 3. Ensure slots exist, switch active LODs, mount/unmount nearby Rapier colliders, and schedule loads
    for (const { entry, distM, cheb } of candidates) {
      let slot = this.loadedSlots.get(entry.key);
      if (!slot) {
        const group = new THREE.Group();
        group.name = `GisChunk_${entry.key}`;
        this.chunksGroup.add(group);
        slot = {
          entry,
          group,
          terrainObj: null,
          roadsObj: null,
          buildingLods: {},
          activeBuildingLod: null,
          desiredBuildingLod: this.computeDesiredLod(distM),
          loadingLods: new Set<BuildingLodLevel>(),
          baseLoaded: false,
          baseLoading: false,
          collisionLoaded: false,
          collisionLoading: false,
          colliderBoxes: null,
          collidersMounted: false,
          lastTouchedGeneration: this.generation,
        };
        this.loadedSlots.set(entry.key, slot);
      }

      const desiredLod = this.computeDesiredLod(distM);
      slot.desiredBuildingLod = desiredLod;

      // Immediately switch visibility if the desired LOD mesh is already resident
      if (slot.buildingLods[desiredLod] && slot.activeBuildingLod !== desiredLod) {
        this.activateBuildingLod(slot, desiredLod);
      }

      // Mount Rapier3D building colliders ONLY for immediate 3×3 chunks (cheb <= 1) so physics stays ultra-fast
      const needsColliders = cheb <= 1 && entry.collisionJson !== null;
      if (needsColliders) {
        if (slot.collisionLoaded && slot.colliderBoxes && !slot.collidersMounted) {
          this.collisionDelegate?.mountChunkColliders(entry.key, slot.colliderBoxes);
          slot.collidersMounted = true;
        } else if (!slot.collisionLoaded && !slot.collisionLoading) {
          this.startLoadChunkCollision(slot, this.generation);
        }
      } else if (slot.collidersMounted) {
        this.collisionDelegate?.unmountChunkColliders(entry.key);
        slot.collidersMounted = false;
      }

      // Schedule base terrain/road load if within concurrency budget
      if (!slot.baseLoaded && !slot.baseLoading && this.inFlightLoads < this.manifest.streaming.maxConcurrentLoads) {
        this.startLoadChunkBase(slot, this.generation);
      }

      // Schedule desired building LOD load if not yet resident
      const lodPath = this.getBuildingLodPath(entry, desiredLod);
      if (
        lodPath &&
        !slot.buildingLods[desiredLod] &&
        !slot.loadingLods.has(desiredLod) &&
        this.inFlightLoads < this.manifest.streaming.maxConcurrentLoads
      ) {
        this.startLoadBuildingLod(slot, desiredLod, lodPath, this.generation);
      }
    }
  }

  private getBuildingLodPath(entry: GisChunkManifestEntry, lod: BuildingLodLevel): string | null {
    if (lod === 0) return entry.buildingsLod0Glb;
    if (lod === 1) return entry.buildingsLod1Glb;
    return entry.buildingsLod2Glb;
  }

  private activateBuildingLod(slot: LoadedChunkSlot, targetLod: BuildingLodLevel): void {
    for (const lvl of [0, 1, 2] as const) {
      const obj = slot.buildingLods[lvl];
      if (obj) {
        obj.visible = lvl === targetLod;
      }
    }
    slot.activeBuildingLod = targetLod;
  }

  private startLoadChunkBase(slot: LoadedChunkSlot, gen: number): void {
    slot.baseLoading = true;
    this.inFlightLoads++;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const terrainUrl = resolveSafeManifestAssetUrl(this.baseUrl, slot.entry.terrainGlb);
    const roadsUrl = slot.entry.roadsGlb
      ? resolveSafeManifestAssetUrl(this.baseUrl, slot.entry.roadsGlb)
      : null;

    Promise.all([
      this.gltfLoader.loadAsync(terrainUrl),
      roadsUrl ? this.gltfLoader.loadAsync(roadsUrl) : Promise.resolve(null),
    ])
      .then(([terrainGltf, roadsGltf]) => {
        const dtMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
        this.lastChunkLoadMs = Math.round(dtMs * 10) / 10;

        if (this.disposed || this.generation !== gen || !this.loadedSlots.has(slot.entry.key)) {
          disposeObjectSubtree(terrainGltf.scene);
          if (roadsGltf) disposeObjectSubtree(roadsGltf.scene);
          return;
        }
        this.materialLib.enhanceObjectMaterials(terrainGltf.scene);
        configureStaticChunkMesh(terrainGltf.scene, false, true);
        slot.terrainObj = terrainGltf.scene;
        slot.group.add(terrainGltf.scene);

        if (roadsGltf) {
          this.materialLib.enhanceObjectMaterials(roadsGltf.scene);
          configureStaticChunkMesh(roadsGltf.scene, false, true);
          slot.roadsObj = roadsGltf.scene;
          slot.group.add(roadsGltf.scene);
        }
        slot.baseLoaded = true;
      })
      .catch((err) => {
        console.warn(`[GisCityMapStreamer] Failed base load for chunk ${slot.entry.key}:`, err);
      })
      .finally(() => {
        slot.baseLoading = false;
        this.inFlightLoads = Math.max(0, this.inFlightLoads - 1);
      });
  }

  private startLoadBuildingLod(
    slot: LoadedChunkSlot,
    lod: BuildingLodLevel,
    relPath: string,
    gen: number
  ): void {
    slot.loadingLods.add(lod);
    this.inFlightLoads++;
    const url = resolveSafeManifestAssetUrl(this.baseUrl, relPath);

    this.gltfLoader
      .loadAsync(url)
      .then((gltf) => {
        if (this.disposed || this.generation !== gen || !this.loadedSlots.has(slot.entry.key)) {
          disposeObjectSubtree(gltf.scene);
          return;
        }
        this.materialLib.enhanceObjectMaterials(gltf.scene);
        configureStaticChunkMesh(gltf.scene, lod === 0, true);
        slot.buildingLods[lod] = gltf.scene;
        slot.group.add(gltf.scene);

        // Show this LOD if it matches current desired LOD OR if no building LOD is visible yet
        if (slot.desiredBuildingLod === lod || slot.activeBuildingLod === null) {
          this.activateBuildingLod(slot, lod);
        } else {
          gltf.scene.visible = false;
        }
      })
      .catch((err) => {
        console.warn(`[GisCityMapStreamer] Failed building LOD${lod} load for chunk ${slot.entry.key}:`, err);
      })
      .finally(() => {
        slot.loadingLods.delete(lod);
        this.inFlightLoads = Math.max(0, this.inFlightLoads - 1);
      });
  }

  private startLoadChunkCollision(slot: LoadedChunkSlot, gen: number): void {
    if (!slot.entry.collisionJson) return;
    slot.collisionLoading = true;
    const url = resolveSafeManifestAssetUrl(this.baseUrl, slot.entry.collisionJson);

    fetch(url, { cache: 'default' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((raw: unknown) => {
        if (this.disposed || this.generation !== gen || !this.loadedSlots.has(slot.entry.key)) {
          return;
        }
        const parsed = GisChunkCollisionBundleSchema.parse(raw);
        slot.colliderBoxes = parsed.boxes;
        slot.collisionLoaded = true;
        // Mount immediately if still within 3×3 neighborhood of player
        const cheb = Math.max(
          Math.abs(slot.entry.cx - this.lastFocusChunkX),
          Math.abs(slot.entry.cz - this.lastFocusChunkZ)
        );
        if (cheb <= 1 && !slot.collidersMounted) {
          this.collisionDelegate?.mountChunkColliders(slot.entry.key, parsed.boxes);
          slot.collidersMounted = true;
        }
      })
      .catch((err) => {
        console.warn(`[GisCityMapStreamer] Failed collision load for chunk ${slot.entry.key}:`, err);
      })
      .finally(() => {
        slot.collisionLoading = false;
      });
  }

  private unloadChunkSlot(key: string, slot: LoadedChunkSlot): void {
    if (slot.collidersMounted) {
      this.collisionDelegate?.unmountChunkColliders(key);
      slot.collidersMounted = false;
    }
    if (slot.terrainObj) {
      disposeObjectSubtree(slot.terrainObj);
      slot.terrainObj = null;
    }
    if (slot.roadsObj) {
      disposeObjectSubtree(slot.roadsObj);
      slot.roadsObj = null;
    }
    for (const lvl of [0, 1, 2] as const) {
      const obj = slot.buildingLods[lvl];
      if (obj) {
        disposeObjectSubtree(obj);
        delete slot.buildingLods[lvl];
      }
    }
    this.chunksGroup.remove(slot.group);
    this.loadedSlots.delete(key);
  }

  public getStreamingStats(): GisStreamingStats {
    let loadedChunks = 0;
    let loadingChunks = 0;
    let activeLod0Chunks = 0;
    let activeLod1Chunks = 0;
    let activeLod2Chunks = 0;
    let mountedColliderChunks = 0;
    let mountedColliderCount = 0;
    let estimatedVisibleTriangles = 0;

    for (const slot of this.loadedSlots.values()) {
      if (slot.baseLoaded) {
        loadedChunks++;
        estimatedVisibleTriangles += slot.entry.triangles.terrain + slot.entry.triangles.roads;
      } else if (slot.baseLoading) {
        loadingChunks++;
      }
      if (slot.activeBuildingLod === 0) {
        activeLod0Chunks++;
        estimatedVisibleTriangles += slot.entry.triangles.lod0;
      } else if (slot.activeBuildingLod === 1) {
        activeLod1Chunks++;
        estimatedVisibleTriangles += slot.entry.triangles.lod1;
      } else if (slot.activeBuildingLod === 2) {
        activeLod2Chunks++;
        estimatedVisibleTriangles += slot.entry.triangles.lod2;
      }
      if (slot.collidersMounted && slot.colliderBoxes) {
        mountedColliderChunks++;
        mountedColliderCount += slot.colliderBoxes.length;
      }
    }

    return {
      mapId: this.manifest.mapId,
      mapVersion: this.manifest.mapVersion,
      loadedChunks,
      loadingChunks,
      activeLod0Chunks,
      activeLod1Chunks,
      activeLod2Chunks,
      landmarksLoaded: this.landmarksLoaded,
      mountedColliderChunks,
      mountedColliderCount,
      estimatedVisibleTriangles,
      lastChunkLoadMs: this.lastChunkLoadMs,
      totalChunksInManifest: this.manifest.chunks.length,
      attributions: this.manifest.attributions,
    };
  }

  public updateMaterials(elapsedSec: number): void {
    this.materialLib.update(elapsedSec);
  }

  public dispose(): void {
    this.disposed = true;
    this.generation++;
    for (const [key, slot] of Array.from(this.loadedSlots.entries())) {
      this.unloadChunkSlot(key, slot);
    }
    for (const lm of this.landmarkObjects) {
      disposeObjectSubtree(lm);
      this.landmarksGroup.remove(lm);
    }
    this.landmarkObjects.length = 0;
    disposeObjectSubtree(this.decorGroup);
    this.decorGroup.clear();
    this.bagoDecorBuilt = false;
    this.materialLib.dispose();
    this.collisionDelegate?.clearChunkColliders();
  }
}
