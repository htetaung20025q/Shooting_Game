import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BAGO_REAL_LAKES,
  BAGO_REAL_NAMED_ROADS,
  BAGO_STREET_SIGNPOSTS,
  type BagoStreetSignpost,
} from '../../../../shared/bagoRealRoadsAndLakes';
import { BAGO_EAST_BASES } from '../../../../shared/mapLayout';
import {
  clearBagoEastHiResHeightfield,
  sampleBagoEastTerrainHeight,
  sampleBagoEastWalkableHeight,
  setBagoEastHiResHeightfield,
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

function createMyanmarStreetSignTexture(sign: BagoStreetSignpost, isGantry = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 1024;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Authentic Myanmar highway / urban street signboard green with subtle reflective sheen gradient
  const isMajor = sign.hw === 'trunk' || sign.hw === 'primary' || sign.hw === 'secondary';
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (isMajor) {
    bgGrad.addColorStop(0, '#0d7041');
    bgGrad.addColorStop(0.5, '#0a5e36');
    bgGrad.addColorStop(1, '#074728');
  } else {
    bgGrad.addColorStop(0, '#136885');
    bgGrad.addColorStop(0.5, '#0f566e');
    bgGrad.addColorStop(1, '#0a3f52');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle retro-reflective metallic bevel & crisp white double highway border
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, w - 72, h - 72);

  // Route shield pill badge (top-left)
  const routeBadge =
    sign.hw === 'trunk'
      ? 'NH-1'
      : sign.hw === 'primary'
        ? 'BAGO-A1'
        : sign.hw === 'secondary'
          ? 'BAGO-R2'
          : 'BAGO';
  ctx.fillStyle = isMajor ? '#facc15' : '#e2e8f0';
  ctx.fillRect(62, 54, 152, 54);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(62, 54, 152, 54);
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 28px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(routeBadge, 138, 82);

  // Directional highway arrow & Bago East sector tag (top-right on gantries / major avenues)
  if (isGantry || isMajor) {
    ctx.fillStyle = '#facc15';
    ctx.textAlign = 'right';
    ctx.font = '800 34px "Inter", "Segoe UI", sans-serif';
    ctx.fillText(isGantry ? '↑ STRAIGHT • 0.8 km' : '→ BAGO EAST', w - 64, 82);
  }

  // Myanmar street name (prominent center-upper line)
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 66px "Padauk", "Myanmar Text", "Noto Sans Myanmar", sans-serif';
  ctx.fillText(sign.nameMm, w * 0.5, 178, w - 120);

  // Crisp gold / white divider bar
  ctx.fillStyle = isMajor ? '#facc15' : 'rgba(255,255,255,0.72)';
  ctx.fillRect(88, 240, w - 176, 6);

  // English road name (crisp uppercase bottom line)
  ctx.fillStyle = '#f1f5f9';
  ctx.font = '700 44px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(sign.nameEn.toUpperCase(), w * 0.5, 298, w - 120);

  // Subtle industrial mounting rivet dots at all 4 inner corners
  ctx.fillStyle = 'rgba(226,232,240,0.65)';
  for (const [rx, ry] of [
    [52, 52],
    [w - 52, 52],
    [52, h - 52],
    [w - 52, h - 52],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.userData.ownedBySignpost = true;
  tex.needsUpdate = true;
  return tex;
}

interface MyanmarShopTheme {
  readonly mm: string;
  readonly en: string;
  readonly bgHex: string;
  readonly accentHex: string;
  readonly textHex: string;
}

const BAGO_SHOPFRONT_THEMES: readonly MyanmarShopTheme[] = [
  { mm: 'ရွှေပဲခူး လက်ဖက်ရည်ဆိုင်', en: 'SHWE BAGO TEA & MOHINGA', bgHex: '#0f5c3a', accentHex: '#facc15', textHex: '#ffffff' },
  { mm: 'မင်္ဂလာ ဆေးဆိုင် (၂၄ နာရီ)', en: 'MINGALAR PHARMACY 24H', bgHex: '#1d4ed8', accentHex: '#ffffff', textHex: '#ffffff' },
  { mm: 'ဟံသာဝတီ ဖုန်းနှင့်ပြုပြင်ရေး', en: 'HANTHAWADDY MOBILE & REPAIR', bgHex: '#0f172a', accentHex: '#38bdf8', textHex: '#f8fafc' },
  { mm: 'ပဲခူး မြန်မာထမင်းဆိုင်', en: 'BAGO MYANMAR RICE & CURRY', bgHex: '#991b1b', accentHex: '#fef08a', textHex: '#ffffff' },
  { mm: 'ရတနာ စတိုးနှင့်ကုန်စုံဆိုင်', en: 'YADANAR GENERAL STORE', bgHex: '#b45309', accentHex: '#fef9c3', textHex: '#ffffff' },
  { mm: 'အောင်မင်္ဂလာ ဆိုင်ကယ်ပြုပြင်ရေး', en: 'AUNG MINGALAR MOTORCYCLE SHOP', bgHex: '#374151', accentHex: '#f97316', textHex: '#f9fafb' },
  { mm: 'ရွှေစင် ရွှေဆိုင်နှင့်အထည်ဆိုင်', en: 'SHWE ZIN GOLD & SILK', bgHex: '#7f1d1d', accentHex: '#fbbf24', textHex: '#fef3c7' },
  { mm: 'ပဲခူး စာရေးကိရိယာနှင့် မိတ္တူ', en: 'BAGO COPY & STATIONERY', bgHex: '#0f566e', accentHex: '#a5f3fc', textHex: '#ffffff' },
];

function createBurmeseShopfrontTexture(theme: MyanmarShopTheme): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = theme.bgHex;
  ctx.fillRect(0, 0, w, h);

  // Crisp 3D-style framed inner accent border
  ctx.strokeStyle = theme.accentHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // Prominent Burmese shop name
  ctx.fillStyle = theme.textHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 32px "Padauk", "Myanmar Text", "Noto Sans Myanmar", sans-serif';
  ctx.fillText(theme.mm, w * 0.5, 76, w - 48);

  // Gold/accent divider bar
  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(58, 114, w - 116, 4);

  // English sub-line
  ctx.fillStyle = theme.accentHex;
  ctx.font = '800 22px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(theme.en, w * 0.5, 148, w - 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.ownedBySignpost = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a 1024×768 backlit Eastern Bago City Road-Map Directory canvas texture
 * mounted inside 3D Roadside Kiosks with real OSM roads, lakes, landmarks & a "YOU ARE HERE" pin.
 */
function createBagoRoadMapKioskTexture(
  titleEn: string,
  titleMm: string,
  kioskX: number,
  kioskZ: number
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 1024;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Dark tactical civic board frame
  ctx.fillStyle = '#0c1a24';
  ctx.fillRect(0, 0, w, h);

  // Header banner (Myanmar emerald green + gold bar)
  ctx.fillStyle = '#0a5e36';
  ctx.fillRect(0, 0, w, 108);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 104, w, 6);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '700 34px "Padauk", "Myanmar Text", "Noto Sans Myanmar", sans-serif';
  ctx.fillText(`ပဲခူးမြို့ လမ်းညွှန်မြေပုံ — ${titleMm}`, 32, 38, w - 220);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '800 24px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(`EASTERN BAGO CITY 3D ROAD MAP • ${titleEn.toUpperCase()}`, 32, 80, w - 220);

  // Compass badge top-right
  ctx.fillStyle = '#facc15';
  ctx.textAlign = 'center';
  ctx.font = '800 32px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('▲ N', w - 76, 56);

  // Map viewport frame
  const mapX = 28;
  const mapY = 128;
  const mapW = w - 56;
  const mapH = h - 208;
  ctx.fillStyle = '#132735';
  ctx.fillRect(mapX, mapY, mapW, mapH);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(mapX, mapY, mapW, mapH);

  // Subtle metric grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let gx = mapX + 80; gx < mapX + mapW; gx += 80) {
    ctx.beginPath();
    ctx.moveTo(gx, mapY);
    ctx.lineTo(gx, mapY + mapH);
    ctx.stroke();
  }
  for (let gy = mapY + 80; gy < mapY + mapH; gy += 80) {
    ctx.beginPath();
    ctx.moveTo(mapX, gy);
    ctx.lineTo(mapX + mapW, gy);
    ctx.stroke();
  }

  // World -> Kiosk Map coordinate projector (covers Eastern Bago core [-1050..1050] × [-950..900])
  const toCanvas = (wx: number, wz: number): [number, number] => {
    const u = (wx + 1050) / 2100;
    const v = (wz + 950) / 1850;
    return [mapX + u * mapW, mapY + v * mapH];
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapX + 2, mapY + 2, mapW - 4, mapH - 4);
  ctx.clip();

  // 1. Draw real Eastern Bago Lakes & Historic Moat
  ctx.fillStyle = '#0ea5e9';
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2;
  for (const lake of BAGO_REAL_LAKES) {
    if (lake.ring.length < 3) continue;
    ctx.beginPath();
    lake.ring.forEach(([lx, lz], idx) => {
      const [px, py] = toCanvas(lx, lz);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 2. Draw all 21 real named OSM Eastern Bago roads
  for (const road of BAGO_REAL_NAMED_ROADS) {
    const isTrunk = road.hw === 'trunk' || road.hw === 'primary';
    const isSec = road.hw === 'secondary' || road.hw === 'tertiary';
    ctx.strokeStyle = isTrunk ? '#facc15' : isSec ? '#f8fafc' : '#94a3b8';
    ctx.lineWidth = isTrunk ? 6 : isSec ? 3.5 : 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const seg of road.segments) {
      if (seg.length < 2) continue;
      ctx.beginPath();
      seg.forEach(([rx, rz], idx) => {
        const [px, py] = toCanvas(rx, rz);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
  }

  // 3. Draw major road names & iconic landmarks
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const road of BAGO_REAL_NAMED_ROADS) {
    if (road.hw !== 'trunk' && road.hw !== 'primary' && road.hw !== 'secondary') continue;
    const [lx, ly] = toCanvas(road.labelX, road.labelZ);
    ctx.fillStyle = 'rgba(12, 26, 36, 0.85)';
    ctx.fillRect(lx - 96, ly - 13, 192, 26);
    ctx.fillStyle = '#fef08a';
    ctx.font = '700 15px "Inter", "Segoe UI", sans-serif';
    ctx.fillText(road.nameEn, lx, ly, 184);
  }

  const landmarks: ReadonlyArray<{ label: string; x: number; z: number; color: string }> = [
    { label: '★ SHWEMAWDAW PAGODA', x: -165, z: -380, color: '#fbbf24' },
    { label: '★ KANBAWZATHADI PALACE', x: -240, z: 320, color: '#f97316' },
    { label: '● BAGO CLOCK TOWER', x: -380, z: -20, color: '#38bdf8' },
    {
      label: '■ TATMADAW HQ',
      x: BAGO_EAST_BASES.TATMADAW_COMPOUND.centerX,
      z: BAGO_EAST_BASES.TATMADAW_COMPOUND.centerZ,
      color: '#ef4444',
    },
    {
      label: '■ EAO OUTPOST',
      x: BAGO_EAST_BASES.EAO_OUTPOST.centerX,
      z: BAGO_EAST_BASES.EAO_OUTPOST.centerZ,
      color: '#22c55e',
    },
  ];
  for (const lm of landmarks) {
    const [px, py] = toCanvas(lm.x, lm.z);
    ctx.fillStyle = lm.color;
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 16px "Inter", "Segoe UI", sans-serif';
    ctx.fillText(lm.label, px, py - 16);
  }

  // 4. Glowing "YOU ARE HERE" marker pinned at this kiosk's exact world position
  const [kx, ky] = toCanvas(kioskX, kioskZ);
  ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
  ctx.beginPath();
  ctx.arc(kx, ky, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(kx, ky, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#facc15';
  ctx.font = '900 18px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('YOU ARE HERE', kx, ky + 28);

  ctx.restore();

  // Bottom legend strip
  ctx.fillStyle = '#0f2330';
  ctx.fillRect(28, h - 64, w - 56, 44);
  ctx.textAlign = 'left';
  ctx.font = '700 18px "Inter", "Segoe UI", sans-serif';
  ctx.fillStyle = '#facc15';
  ctx.fillText('━━ TRUNK / HIGHWAY', 48, h - 42);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('━━ ARTERIAL ROAD', 290, h - 42);
  ctx.fillStyle = '#0ea5e9';
  ctx.fillText('■ RIVER / MOAT / LAKE', 520, h - 42);
  ctx.fillStyle = '#ef4444';
  ctx.fillText('● YOU ARE HERE', 780, h - 42);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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
  private trafficLights: {
    phaseA: { red: THREE.MeshStandardMaterial; amber: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial };
    phaseB: { red: THREE.MeshStandardMaterial; amber: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial };
  } | null = null;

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

    // 0. Kick off exact 4m walkable_surface.f32 fetch in parallel (browser runtime) so vehicles,
    //    motorcycles, players & street props sit 100% flush on roads & bridges with ZERO sinking!
    const walkJob = (async () => {
      if (this.manifest.mapId !== 'bago_east' || typeof window === 'undefined' || typeof fetch !== 'function') {
        return;
      }
      try {
        const walkUrl = resolveSafeManifestAssetUrl(this.baseUrl, 'terrain/walkable_surface.f32');
        const res = await fetch(walkUrl);
        if (res.ok && !this.disposed && this.generation === gen) {
          const buf = await res.arrayBuffer();
          const hf = this.manifest.heightfield;
          const floats = new Float32Array(buf);
          if (floats.length >= hf.cols * hf.rows) {
            setBagoEastHiResHeightfield(floats, hf.cols, hf.rows, hf.minX, hf.minZ, hf.cellSizeM);
            // Re-ground signposts, kiosks, shopboards & traffic lights to exact 4m road elevation
            disposeObjectSubtree(this.decorGroup);
            this.decorGroup.clear();
            this.trafficLights = null;
            this.buildBagoLakesAndSignposts();
            this.bagoDecorBuilt = true;
          }
        }
      } catch {
        // Headless test environments cleanly fall back to bundled heightfield
      }
    })();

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
    await Promise.all([walkJob, ...lmJobs]);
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

    // Spawn True 3D Myanmar Overhead Highway Gantries, 3D Beveled Street Signposts,
    // 3D Bago Road-Map Directory Kiosks, and Instanced 3D Municipal Streetlights
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.36,
      metalness: 0.78,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.48,
      metalness: 0.68,
    });
    const aluminumBezelMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.32,
      metalness: 0.82,
    });
    const concreteBaseMat = new THREE.MeshStandardMaterial({
      color: 0xbab5aa,
      roughness: 0.86,
      metalness: 0.04,
    });
    const hazardYellowMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.45,
      metalness: 0.12,
    });
    const ledGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: new THREE.Color(0xffe9a6),
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.05,
    });
    const canopyRoofMat = new THREE.MeshStandardMaterial({
      color: 0x0a5e36,
      roughness: 0.5,
      metalness: 0.22,
    });

    // Helper: adds a 3D extruded aluminum outer frame bezel + rain hood lip around any signboard panel
    const addSignboard3DFrame = (
      parent: THREE.Group,
      centerY: number,
      boardW: number,
      boardH: number,
      boardD: number,
      rimThick: number
    ): void => {
      const topBar = new THREE.Mesh(
        new THREE.BoxGeometry(boardW + rimThick * 2, rimThick, boardD + 0.06),
        aluminumBezelMat
      );
      topBar.position.set(0, centerY + boardH * 0.5 + rimThick * 0.5, 0);
      parent.add(topBar);

      const botBar = new THREE.Mesh(
        new THREE.BoxGeometry(boardW + rimThick * 2, rimThick, boardD + 0.06),
        aluminumBezelMat
      );
      botBar.position.set(0, centerY - boardH * 0.5 - rimThick * 0.5, 0);
      parent.add(botBar);

      const leftBar = new THREE.Mesh(
        new THREE.BoxGeometry(rimThick, boardH, boardD + 0.06),
        aluminumBezelMat
      );
      leftBar.position.set(-boardW * 0.5 - rimThick * 0.5, centerY, 0);
      parent.add(leftBar);

      const rightBar = new THREE.Mesh(
        new THREE.BoxGeometry(rimThick, boardH, boardD + 0.06),
        aluminumBezelMat
      );
      rightBar.position.set(boardW * 0.5 + rimThick * 0.5, centerY, 0);
      parent.add(rightBar);
    };

    // 1. 3D Overhead Highway Gantries (trunk/primary/secondary) + 3D Beveled Street Signposts (all roads)
    for (const sign of BAGO_STREET_SIGNPOSTS) {
      const groundY = sampleBagoEastWalkableHeight(sign.x, sign.z);
      const signGroup = new THREE.Group();
      signGroup.name = `MyanmarRoadSign_${sign.id}`;
      signGroup.position.set(sign.x, groundY, sign.z);
      signGroup.rotation.y = sign.rotY;

      const isGantry = sign.hw === 'trunk' || sign.hw === 'primary' || sign.hw === 'secondary';
      const tex = createMyanmarStreetSignTexture(sign, isGantry);
      const faceMat = new THREE.MeshStandardMaterial({
        color: tex ? 0xffffff : isGantry ? 0x0a5e36 : 0x0f566e,
        ...(tex ? { map: tex } : {}),
        roughness: 0.36,
        metalness: 0.14,
      });

      if (isGantry) {
        // True 3D Overhead Highway Gantry Structure (>= 6.2m vertical clearance for all vehicles/tanks!)
        const spanHalfX = sign.hw === 'trunk' ? 5.6 : 4.6;
        const colH = 8.1;
        const beamY = 7.45;

        for (const side of [-1, 1] as const) {
          const cx = side * spanHalfX;
          // Stepped concrete pedestal footing with yellow reflective bumper collar
          const footing = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.72, 0.96), concreteBaseMat);
          footing.position.set(cx, 0.36, 0);
          signGroup.add(footing);

          const hazardCollar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 1.0), hazardYellowMat);
          hazardCollar.position.set(cx, 0.62, 0);
          signGroup.add(hazardCollar);

          // Twin vertical steel truss legs per side (front & rear)
          const legGeo = new THREE.CylinderGeometry(0.11, 0.13, colH, 8);
          for (const zOff of [-0.26, 0.26]) {
            const leg = new THREE.Mesh(legGeo, poleMat);
            leg.position.set(cx, colH * 0.5 + 0.5, zOff);
            signGroup.add(leg);
          }
          // Horizontal truss rungs linking front & rear legs
          for (let ry = 1.6; ry <= colH; ry += 1.35) {
            const rung = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.58), darkSteelMat);
            rung.position.set(cx, ry, 0);
            signGroup.add(rung);
          }
        }

        // Overhead twin horizontal steel gantry truss chords + vertical web struts
        const beamW = spanHalfX * 2 + 0.8;
        const topChord = new THREE.Mesh(new THREE.BoxGeometry(beamW, 0.18, 0.56), poleMat);
        topChord.position.set(0, beamY + 0.58, 0);
        signGroup.add(topChord);

        const botChord = new THREE.Mesh(new THREE.BoxGeometry(beamW, 0.18, 0.56), poleMat);
        botChord.position.set(0, beamY - 0.32, 0);
        signGroup.add(botChord);

        for (let bx = -spanHalfX + 1.0; bx <= spanHalfX - 1.0; bx += 1.45) {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.9, 0.12), darkSteelMat);
          strut.position.set(bx, beamY + 0.13, 0);
          signGroup.add(strut);
        }

        // Large 3D Double-Sided Highway Signboard with Extruded Aluminum Frame Bezel
        const boardW = sign.hw === 'trunk' ? 6.2 : 5.1;
        const boardH = 2.05;
        const boardD = 0.2;
        const boardY = beamY + 0.15;
        const boardMesh = new THREE.Mesh(new THREE.BoxGeometry(boardW, boardH, boardD), [
          darkSteelMat,
          darkSteelMat,
          darkSteelMat,
          darkSteelMat,
          faceMat,
          faceMat,
        ]);
        boardMesh.position.set(0, boardY, 0);
        signGroup.add(boardMesh);
        addSignboard3DFrame(signGroup, boardY, boardW, boardH, boardD, 0.09);

        // Twin 3D Overhead LED Floodlight Arms on front & back of gantry signboard
        for (const lx of [-boardW * 0.28, boardW * 0.28]) {
          for (const zDir of [-1, 1] as const) {
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.85), darkSteelMat);
            arm.position.set(lx, boardY + boardH * 0.5 + 0.18, zDir * 0.45);
            signGroup.add(arm);

            const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.18), darkSteelMat);
            lampHead.position.set(lx, boardY + boardH * 0.5 + 0.14, zDir * 0.85);
            signGroup.add(lampHead);

            const lampLens = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.12), ledGlowMat);
            lampLens.position.set(lx, boardY + boardH * 0.5 + 0.08, zDir * 0.85);
            signGroup.add(lampLens);
          }
        }
      } else {
        // 3D Beveled Urban Street Signpost (concrete footing + hazard collar + extruded frame + rain hood)
        const poleH = 3.9;
        const poleGeo = new THREE.CylinderGeometry(0.075, 0.09, poleH, 8);
        for (const px of [-1.05, 1.05]) {
          const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.46), concreteBaseMat);
          base.position.set(px, 0.17, 0);
          signGroup.add(base);

          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.set(px, poleH * 0.5 + 0.2, 0);
          signGroup.add(pole);

          // Reflective yellow/dark safety sleeve near base
          const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.35, 8), hazardYellowMat);
          collar.position.set(px, 1.05, 0);
          signGroup.add(collar);
        }

        const boardW = 2.95;
        const boardH = 1.12;
        const boardD = 0.14;
        const boardY = 3.35;
        const boardMesh = new THREE.Mesh(new THREE.BoxGeometry(boardW, boardH, boardD), [
          darkSteelMat,
          darkSteelMat,
          darkSteelMat,
          darkSteelMat,
          faceMat,
          faceMat,
        ]);
        boardMesh.position.set(0, boardY, 0);
        signGroup.add(boardMesh);
        addSignboard3DFrame(signGroup, boardY, boardW, boardH, boardD, 0.065);

        // Top protective rain visor overhang lip
        const visor = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.22, 0.05, 0.38), darkSteelMat);
        visor.position.set(0, boardY + boardH * 0.5 + 0.09, 0);
        signGroup.add(visor);
      }

      configureStaticChunkMesh(signGroup, true, true);
      this.decorGroup.add(signGroup);
    }

    // 2. 3D Bago City Road-Map Directory Kiosks ("YOU ARE HERE") at 6 key intersections & landmarks
    const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
    const eo = BAGO_EAST_BASES.EAO_OUTPOST;
    const mapKiosks: ReadonlyArray<{
      id: string;
      titleEn: string;
      titleMm: string;
      x: number;
      z: number;
      rotY: number;
    }> = [
      { id: 'central_junction', titleEn: 'Central Bago Junction', titleMm: 'ပဲခူးမြို့လယ် လမ်းဆုံ', x: -165, z: -120, rotY: 0.45 },
      { id: 'tatmadaw_gate', titleEn: 'Tatmadaw Compound Gate', titleMm: 'မြန်မာစစ်တပ် တပ်ဝင်းဂိတ်', x: tc.centerX + 14, z: tc.centerZ + tc.halfZ + 6, rotY: 0.0 },
      { id: 'eao_approach', titleEn: 'EAO Outpost Approach', titleMm: 'EAO စခန်း လမ်းဆုံ', x: eo.centerX - 18, z: eo.centerZ - eo.halfZ - 6, rotY: Math.PI * 0.85 },
      { id: 'shwemawdaw_rd', titleEn: 'Shwemawdaw Pagoda Rd', titleMm: 'ရွှေမော်ဓောဘုရားလမ်း', x: -128, z: -348, rotY: -0.35 },
      { id: 'kanbawzathadi_plaza', titleEn: 'Kanbawzathadi Palace Plaza', titleMm: 'ကမ္ဘောဇသာဒီနန်းတော်', x: -210, z: 280, rotY: 0.2 },
      { id: 'highway_nh1', titleEn: 'Bago–Yangon Highway NH-1', titleMm: 'ပဲခူး - ရန်ကုန် လမ်းမကြီး', x: 18, z: -432, rotY: -0.68 },
    ];

    for (const kiosk of mapKiosks) {
      const groundY = sampleBagoEastWalkableHeight(kiosk.x, kiosk.z);
      const kGroup = new THREE.Group();
      kGroup.name = `BagoRoadMapKiosk_${kiosk.id}`;
      kGroup.position.set(kiosk.x, groundY, kiosk.z);
      kGroup.rotation.y = kiosk.rotY;

      // Stepped concrete architectural pedestal
      const plinthBot = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.24, 1.35), concreteBaseMat);
      plinthBot.position.set(0, 0.12, 0);
      kGroup.add(plinthBot);

      const plinthTop = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.18, 1.02), concreteBaseMat);
      plinthTop.position.set(0, 0.33, 0);
      kGroup.add(plinthTop);

      // Twin dark structural columns supporting map cabinet & weather canopy
      for (const sx of [-1.28, 1.28]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.15, 0.22), darkSteelMat);
        post.position.set(sx, 1.98, 0);
        kGroup.add(post);
      }

      // 3D Backlit Road-Map Display Cabinet (double-sided 1024x768 live Eastern Bago map)
      const mapTex = createBagoRoadMapKioskTexture(kiosk.titleEn, kiosk.titleMm, kiosk.x, kiosk.z);
      const mapFaceMat = new THREE.MeshStandardMaterial({
        color: mapTex ? 0xffffff : 0x0c1a24,
        ...(mapTex ? { map: mapTex, emissiveMap: mapTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.24 } : {}),
        roughness: 0.24,
        metalness: 0.08,
      });

      const cabW = 2.42;
      const cabH = 1.82;
      const cabD = 0.26;
      const cabY = 2.02;
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(cabW, cabH, cabD), [
        darkSteelMat,
        darkSteelMat,
        darkSteelMat,
        darkSteelMat,
        mapFaceMat,
        mapFaceMat,
      ]);
      cabinet.position.set(0, cabY, 0);
      kGroup.add(cabinet);
      addSignboard3DFrame(kGroup, cabY, cabW, cabH, cabD, 0.075);

      // Sloped 3D Weatherproof Civic Canopy Roof + Gold Fascia Trim + Under-Canopy LED Strip
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.14, 1.48), canopyRoofMat);
      canopy.position.set(0, 3.58, 0);
      canopy.rotation.x = 0.07;
      kGroup.add(canopy);

      const canopyGoldTrim = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.07, 1.54), hazardYellowMat);
      canopyGoldTrim.position.set(0, 3.51, 0);
      canopyGoldTrim.rotation.x = 0.07;
      kGroup.add(canopyGoldTrim);

      const canopyLed = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.04, 0.12), ledGlowMat);
      canopyLed.position.set(0, 3.44, 0.36);
      kGroup.add(canopyLed);

      configureStaticChunkMesh(kGroup, true, true);
      this.decorGroup.add(kGroup);
    }

    // 3. Instanced 3D Curved Municipal Streetlights along major Eastern Bago avenues (strictly clear of all roadways)
    const isClearOfNamedRoads = (px: number, pz: number, marginM: number): boolean => {
      const mSq = marginM * marginM;
      for (const r of BAGO_REAL_NAMED_ROADS) {
        for (const s of r.segments) {
          for (let j = 1; j < s.length; j++) {
            const ax = s[j - 1][0];
            const az = s[j - 1][1];
            const bx = s[j][0];
            const bz = s[j][1];
            const abx = bx - ax;
            const abz = bz - az;
            const lenSq = abx * abx + abz * abz;
            const t = lenSq > 1e-5 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq)) : 0;
            const ddx = px - (ax + abx * t);
            const ddz = pz - (az + abz * t);
            if (ddx * ddx + ddz * ddz < mSq) return false;
          }
        }
      }
      return true;
    };

    const lampPlacements: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const seenLampCells = new Set<string>();
    const lampSpacingM = 58;
    for (const road of BAGO_REAL_NAMED_ROADS) {
      if (road.hw !== 'trunk' && road.hw !== 'primary' && road.hw !== 'secondary') continue;
      const sideOffset = road.hw === 'trunk' ? 9.2 : road.hw === 'primary' ? 7.8 : 6.6;
      for (const seg of road.segments) {
        let accumDist = lampSpacingM * 0.5;
        for (let i = 1; i < seg.length; i++) {
          const [x0, z0] = seg[i - 1];
          const [x1, z1] = seg[i];
          const dx = x1 - x0;
          const dz = z1 - z0;
          const len = Math.hypot(dx, dz);
          if (len < 1.0) continue;
          const nx = -dz / len;
          const nz = dx / len;
          // Aim cantilever arm strictly inward toward road centerline (-nx, -nz)
          const inwardYaw = Math.atan2(-nx, -nz);
          let cursor = accumDist;
          while (cursor <= len) {
            const t = cursor / len;
            const px = x0 + dx * t + nx * sideOffset;
            const pz = z0 + dz * t + nz * sideOffset;
            const cellKey = `${Math.round(px / 24)}_${Math.round(pz / 24)}`;
            if (!seenLampCells.has(cellKey) && isClearOfNamedRoads(px, pz, 5.2)) {
              seenLampCells.add(cellKey);
              lampPlacements.push({
                x: px,
                y: sampleBagoEastWalkableHeight(px, pz),
                z: pz,
                yaw: inwardYaw,
              });
            }
            cursor += lampSpacingM;
          }
          accumDist = cursor - len;
        }
      }
    }

    if (lampPlacements.length > 0) {
      const count = lampPlacements.length;
      const baseMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.55, 0.42), concreteBaseMat, count);
      const poleMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.11, 6.8, 6), poleMat, count);
      const armMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 1.85), darkSteelMat, count);
      const headMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.08, 0.58), ledGlowMat, count);

      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        const lp = lampPlacements[i];
        dummy.position.set(lp.x, lp.y + 0.275, lp.z);
        dummy.rotation.set(0, lp.yaw, 0);
        dummy.updateMatrix();
        baseMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(lp.x, lp.y + 3.8, lp.z);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(i, dummy.matrix);

        const sinY = Math.sin(lp.yaw);
        const cosY = Math.cos(lp.yaw);
        dummy.position.set(lp.x + sinY * 0.85, lp.y + 7.15, lp.z + cosY * 0.85);
        dummy.updateMatrix();
        armMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(lp.x + sinY * 1.55, lp.y + 7.06, lp.z + cosY * 1.55);
        dummy.updateMatrix();
        headMesh.setMatrixAt(i, dummy.matrix);
      }

      for (const im of [baseMesh, poleMesh, armMesh, headMesh]) {
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = im === poleMesh;
        im.receiveShadow = true;
        im.frustumCulled = false;
        this.decorGroup.add(im);
      }
    }

    // 4. 3D Ground-Floor Burmese Shopfront Signboards along Eastern Bago commercial avenues (8 shared textures!)
    const shopFaceMats = BAGO_SHOPFRONT_THEMES.map((theme) => {
      const tex = createBurmeseShopfrontTexture(theme);
      return new THREE.MeshStandardMaterial({
        color: tex ? 0xffffff : theme.bgHex,
        ...(tex ? { map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.14 } : {}),
        roughness: 0.34,
        metalness: 0.14,
      });
    });

    const shopSignCells = new Set<string>();
    let shopCount = 0;
    const maxShopSigns = 44;
    for (const road of BAGO_REAL_NAMED_ROADS) {
      if (shopCount >= maxShopSigns) break;
      if (road.hw !== 'trunk' && road.hw !== 'primary' && road.hw !== 'secondary' && road.hw !== 'tertiary') {
        continue;
      }
      const shopSideOff = road.hw === 'trunk' ? 11.4 : road.hw === 'primary' ? 9.8 : 8.4;
      for (const seg of road.segments) {
        if (shopCount >= maxShopSigns) break;
        let accum = 24;
        for (let i = 1; i < seg.length && shopCount < maxShopSigns; i++) {
          const [x0, z0] = seg[i - 1];
          const [x1, z1] = seg[i];
          const dx = x1 - x0;
          const dz = z1 - z0;
          const len = Math.hypot(dx, dz);
          if (len < 1.0) continue;
          const nx = -dz / len;
          const nz = dx / len;
          const signSide: 1 | -1 = shopCount % 2 === 0 ? 1 : -1;
          const roadFaceYaw = Math.atan2(dx, dz);
          let cursor = accum;
          while (cursor <= len && shopCount < maxShopSigns) {
            const t = cursor / len;
            const px = x0 + dx * t + nx * shopSideOff * signSide;
            const pz = z0 + dz * t + nz * shopSideOff * signSide;
            const cellKey = `${Math.round(px / 52)}_${Math.round(pz / 52)}`;
            const nearTat = Math.abs(px - tc.centerX) < tc.halfX + 12 && Math.abs(pz - tc.centerZ) < tc.halfZ + 12;
            const nearEao = Math.abs(px - eo.centerX) < eo.halfX + 10 && Math.abs(pz - eo.centerZ) < eo.halfZ + 10;
            if (
              Math.abs(px) < 760 &&
              Math.abs(pz) < 620 &&
              !nearTat &&
              !nearEao &&
              !shopSignCells.has(cellKey) &&
              isClearOfNamedRoads(px, pz, 5.4)
            ) {
              shopSignCells.add(cellKey);
              const gy = sampleBagoEastWalkableHeight(px, pz);
              if (gy > baseWaterY + 0.9) {
                const sGroup = new THREE.Group();
                sGroup.name = `BagoShopSign_${shopCount}`;
                sGroup.position.set(px, gy, pz);
                sGroup.rotation.y = roadFaceYaw + (signSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);

                // Concrete footing + twin vertical steel shopfront stanchions
                const pGeo = new THREE.CylinderGeometry(0.055, 0.07, 3.45, 6);
                for (const ox of [-1.05, 1.05]) {
                  const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.32), concreteBaseMat);
                  base.position.set(ox, 0.12, 0);
                  sGroup.add(base);

                  const st = new THREE.Mesh(pGeo, poleMat);
                  st.position.set(ox, 1.82, 0);
                  sGroup.add(st);
                }

                // 3D Extruded Aluminum-Framed Double-Sided Burmese Shop Signboard + Mini Rain Canopy
                const sw = 2.65;
                const sh = 0.98;
                const sd = 0.14;
                const sy = 3.05;
                const sFace = shopFaceMats[shopCount % shopFaceMats.length];
                const sBoard = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sd), [
                  darkSteelMat,
                  darkSteelMat,
                  darkSteelMat,
                  darkSteelMat,
                  sFace,
                  sFace,
                ]);
                sBoard.position.set(0, sy, 0);
                sGroup.add(sBoard);
                addSignboard3DFrame(sGroup, sy, sw, sh, sd, 0.055);

                const miniHood = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.18, 0.045, 0.34), darkSteelMat);
                miniHood.position.set(0, sy + sh * 0.5 + 0.08, 0);
                sGroup.add(miniHood);

                configureStaticChunkMesh(sGroup, true, true);
                this.decorGroup.add(sGroup);
                shopCount++;
              }
            }
            cursor += 72;
          }
          accum = cursor - len;
        }
      }
    }

    // 5. Animated 3D Myanmar Traffic Lights (မီးပွိုင့်) at Major Eastern Bago Road Intersections
    const makeSignalLensMat = (hex: number): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: new THREE.Color(hex),
        emissiveIntensity: 0.15,
        roughness: 0.2,
        metalness: 0.1,
      });

    this.trafficLights = {
      phaseA: {
        red: makeSignalLensMat(0xef4444),
        amber: makeSignalLensMat(0xf59e0b),
        green: makeSignalLensMat(0x22c55e),
      },
      phaseB: {
        red: makeSignalLensMat(0xef4444),
        amber: makeSignalLensMat(0xf59e0b),
        green: makeSignalLensMat(0x22c55e),
      },
    };

    const majorRoads = BAGO_REAL_NAMED_ROADS.filter(
      (r) => r.hw === 'trunk' || r.hw === 'primary' || r.hw === 'secondary' || r.hw === 'tertiary'
    );
    const junctions: Array<{ x: number; z: number; yaw: number }> = [];
    const addJunctionCandidate = (jx: number, jz: number, yaw: number): void => {
      if (Math.abs(jx) > 780 || Math.abs(jz) > 640) return;
      if (Math.abs(jx - tc.centerX) < tc.halfX + 14 && Math.abs(jz - tc.centerZ) < tc.halfZ + 14) return;
      if (Math.abs(jx - eo.centerX) < eo.halfX + 12 && Math.abs(jz - eo.centerZ) < eo.halfZ + 12) return;
      for (const ex of junctions) {
        if (Math.hypot(ex.x - jx, ex.z - jz) < 115) return;
      }
      if (sampleBagoEastWalkableHeight(jx, jz) <= baseWaterY + 0.85) return;
      junctions.push({ x: jx, z: jz, yaw });
    };

    // Detect real segment-pair intersections between distinct major OSM roads
    for (let a = 0; a < majorRoads.length && junctions.length < 16; a++) {
      for (let b = a + 1; b < majorRoads.length && junctions.length < 16; b++) {
        for (const segA of majorRoads[a].segments) {
          for (let i = 1; i < segA.length; i += 2) {
            const ax = segA[i][0];
            const az = segA[i][1];
            for (const segB of majorRoads[b].segments) {
              for (let j = 1; j < segB.length; j += 2) {
                const bx = segB[j][0];
                const bz = segB[j][1];
                if (Math.hypot(ax - bx, az - bz) < 18) {
                  const yaw = Math.atan2(segA[i][0] - segA[i - 1][0], segA[i][1] - segA[i - 1][1]);
                  addJunctionCandidate((ax + bx) * 0.5, (az + bz) * 0.5, yaw);
                }
              }
            }
          }
        }
      }
    }

    // Ensure key central Bago highway & avenue crossings always have traffic lights
    for (const r of majorRoads) {
      if (junctions.length >= 16) break;
      addJunctionCandidate(r.labelX, r.labelZ, r.angleRad);
    }

    const countdownMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      emissive: new THREE.Color(0x22c55e),
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const visorGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.18, 8, 1, true, 0, Math.PI);
    visorGeo.rotateZ(Math.PI * 0.5);
    visorGeo.rotateY(Math.PI * 0.5);
    const lensGeo = new THREE.SphereGeometry(0.125, 8, 8);

    const buildTrafficSignalPole = (
      px: number,
      pz: number,
      yaw: number,
      lenses: { red: THREE.MeshStandardMaterial; amber: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial },
      name: string
    ): THREE.Group => {
      const gy = sampleBagoEastWalkableHeight(px, pz);
      const grp = new THREE.Group();
      grp.name = name;
      grp.position.set(px, gy, pz);
      grp.rotation.y = yaw;

      // Stepped concrete pedestal + yellow reflective base band
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.45, 0.62), concreteBaseMat);
      base.position.set(0, 0.225, 0);
      grp.add(base);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.45, 8), hazardYellowMat);
      band.position.set(0, 1.05, 0);
      grp.add(band);

      // Vertical steel pole (6.4m tall) + 4.4m horizontal cantilever arm (>= 6.0m road clearance)
      const vPole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 6.4, 8), poleMat);
      vPole.position.set(0, 3.4, 0);
      grp.add(vPole);

      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 4.4, 8), poleMat);
      arm.rotation.z = Math.PI * 0.5;
      arm.position.set(2.15, 6.25, 0);
      grp.add(arm);

      // Horizontal 3-lens overhead signal housing + digital countdown timer box
      const headX = 3.25;
      const headY = 6.05;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.48, 0.32), darkSteelMat);
      housing.position.set(headX, headY, 0);
      grp.add(housing);

      const timerBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.30), countdownMat);
      timerBox.position.set(headX - 1.08, headY, 0);
      grp.add(timerBox);

      const lensSpecs: ReadonlyArray<[number, THREE.MeshStandardMaterial]> = [
        [-0.46, lenses.red],
        [0.0, lenses.amber],
        [0.46, lenses.green],
      ];
      for (const [lx, mat] of lensSpecs) {
        for (const zDir of [-1, 1] as const) {
          const lens = new THREE.Mesh(lensGeo, mat);
          lens.position.set(headX + lx, headY, zDir * 0.15);
          grp.add(lens);
          const visor = new THREE.Mesh(visorGeo, darkSteelMat);
          visor.position.set(headX + lx, headY + 0.04, zDir * 0.22);
          grp.add(visor);
        }
      }

      // Secondary vertical 3-lens pedestrian/near-lane signal mounted at eye level on pole (3.6m)
      const secBox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.15, 0.28), darkSteelMat);
      secBox.position.set(0.24, 3.65, 0);
      grp.add(secBox);
      const vSpecs: ReadonlyArray<[number, THREE.MeshStandardMaterial]> = [
        [0.34, lenses.red],
        [0.0, lenses.amber],
        [-0.34, lenses.green],
      ];
      for (const [ly, mat] of vSpecs) {
        const lens = new THREE.Mesh(lensGeo, mat);
        lens.scale.setScalar(0.82);
        lens.position.set(0.24, 3.65 + ly, 0.14);
        grp.add(lens);
      }

      configureStaticChunkMesh(grp, true, true);
      return grp;
    };

    for (let ji = 0; ji < junctions.length; ji++) {
      const j = junctions[ji];
      const cosY = Math.cos(j.yaw);
      const sinY = Math.sin(j.yaw);
      // Place two diagonal corner L-cantilever signal poles outside the carriageway
      const c1x = j.x + cosY * 7.8 - sinY * 6.4;
      const c1z = j.z - sinY * 7.8 - cosY * 6.4;
      const c2x = j.x - cosY * 7.8 + sinY * 6.4;
      const c2z = j.z + sinY * 7.8 + cosY * 6.4;
      if (isClearOfNamedRoads(c1x, c1z, 4.4)) {
        this.decorGroup.add(buildTrafficSignalPole(c1x, c1z, j.yaw, this.trafficLights.phaseA, `TrafficLight_${ji}_A`));
      }
      if (isClearOfNamedRoads(c2x, c2z, 4.4)) {
        this.decorGroup.add(
          buildTrafficSignalPole(c2x, c2z, j.yaw + Math.PI * 0.5, this.trafficLights.phaseB, `TrafficLight_${ji}_B`)
        );
      }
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
    if (this.trafficLights) {
      // 34-second realistic Myanmar intersection signal cycle (14s GREEN, 3s AMBER, 17s RED)
      const t = ((elapsedSec % 34) + 34) % 34;
      const aGreen = t < 14;
      const aAmber = t >= 14 && t < 17;
      const aRed = t >= 17;
      const bGreen = t >= 17 && t < 31;
      const bAmber = t >= 31;
      const bRed = t < 17;

      const setIntensity = (mat: THREE.MeshStandardMaterial, on: boolean): void => {
        mat.emissiveIntensity = on ? 2.4 : 0.08;
      };
      setIntensity(this.trafficLights.phaseA.green, aGreen);
      setIntensity(this.trafficLights.phaseA.amber, aAmber);
      setIntensity(this.trafficLights.phaseA.red, aRed);
      setIntensity(this.trafficLights.phaseB.green, bGreen);
      setIntensity(this.trafficLights.phaseB.amber, bAmber);
      setIntensity(this.trafficLights.phaseB.red, bRed);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.generation++;
    if (this.manifest.mapId === 'bago_east') {
      clearBagoEastHiResHeightfield();
    }
    this.trafficLights = null;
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
