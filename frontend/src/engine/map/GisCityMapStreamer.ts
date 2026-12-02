import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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
        if (typeof m.dispose === 'function') {
          m.dispose();
        }
      }
    }
  });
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
  private readonly gltfLoader = new GLTFLoader();
  private readonly chunkByKey = new Map<string, GisChunkManifestEntry>();
  private readonly loadedSlots = new Map<string, LoadedChunkSlot>();
  private readonly landmarkObjects: THREE.Object3D[] = [];
  private readonly materialLib: GisCityMaterialLibrary;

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
    this.root.add(this.chunksGroup);
    this.root.add(this.landmarksGroup);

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

    // 2. Kick off immediate chunk streaming around spawn point
    this.update(spawnX, spawnZ, true);
    await Promise.all(lmJobs);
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
    this.materialLib.dispose();
    this.collisionDelegate?.clearChunkColliders();
  }
}
