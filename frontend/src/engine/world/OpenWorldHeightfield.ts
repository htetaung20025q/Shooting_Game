import * as THREE from 'three';
import {
  clampNumber,
  fbm2D,
  lerpNumber,
  RIVER_WATER_Y,
  smoothstep,
} from '../../../../shared/terrainMath';
import type { CompiledTerrainData } from '../map/TerrainHeightfield';
import type { VehicleSurfaceKind } from '../vehicle/VehiclePhysics';
import {
  OPEN_WORLD_HALF,
  OPEN_WORLD_RIVER_POLYLINE,
  OPEN_WORLD_ROADS,
  OPEN_WORLD_SIZE,
} from './WorldManager';

export const OPEN_WORLD_SEGMENTS = 180; // 6m grid cell resolution across 1080m x 1080m

export interface OpenWorldBridgeSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly rotY: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly deckY: number;
}

export const OPEN_WORLD_BRIDGES: readonly OpenWorldBridgeSpec[] = [
  {
    id: 'ow_bridge_highway_river',
    x: -30,
    z: 40,
    rotY: 0.14,
    halfLength: 22.0,
    halfWidth: 6.0,
    deckY: 2.05,
  },
  {
    id: 'ow_bridge_forest_stream',
    x: -161,
    z: -148,
    rotY: -0.58,
    halfLength: 18.0,
    halfWidth: 4.5,
    deckY: 2.35,
  },
  {
    id: 'ow_bridge_border_canyon',
    x: -243,
    z: -348,
    rotY: -0.22,
    halfLength: 17.5,
    halfWidth: 4.5,
    deckY: 3.15,
  },
];

/**
 * Transforms a world-space (x, z) point into a bridge's local horizontal coordinates
 * matching Three.js Object3D.rotation.y = br.rotY (inverse rotation by -br.rotY around +Y).
 */
export function worldToBridgeLocal(
  x: number,
  z: number,
  br: Pick<OpenWorldBridgeSpec, 'x' | 'z' | 'rotY'>
): { readonly lx: number; readonly lz: number } {
  const dx = x - br.x;
  const dz = z - br.z;
  const cosR = Math.cos(br.rotY);
  const sinR = Math.sin(br.rotY);
  return {
    lx: dx * cosR - dz * sinR,
    lz: dx * sinR + dz * cosR,
  };
}

/**
 * Transforms a bridge-local (lx, lz) offset into world-space (x, z)
 * matching Three.js Object3D.rotation.y = br.rotY.
 */
export function bridgeLocalToWorld(
  lx: number,
  lz: number,
  br: Pick<OpenWorldBridgeSpec, 'x' | 'z' | 'rotY'>
): readonly [number, number] {
  const cosR = Math.cos(br.rotY);
  const sinR = Math.sin(br.rotY);
  return [br.x + lx * cosR + lz * sinR, br.z - lx * sinR + lz * cosR];
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return wx * wx + wz * wz;
  const t = clampNumber((wx * vx + wz * vz) / lenSq, 0, 1);
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

/**
 * Samples the winding open-world river centerline X(z) flowing Border -> River -> South Delta.
 */
export function sampleOpenWorldRiverCenterX(z: number): number {
  const pts = OPEN_WORLD_RIVER_POLYLINE;
  if (z <= pts[0][1]) return pts[0][0];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (z >= z0 && z <= z1) {
      const t = (z - z0) / Math.max(1e-4, z1 - z0);
      const meander = Math.sin(z * 0.018) * 14.0;
      return lerpNumber(x0, x1, t) + meander * Math.sin(t * Math.PI);
    }
  }
  return pts[pts.length - 1][0];
}

export interface OpenWorldRoadSample {
  readonly dist: number;
  readonly halfWidth: number;
  readonly surface: 'ASPHALT' | 'DIRT';
}

export function sampleOpenWorldRoadInfo(x: number, z: number): OpenWorldRoadSample {
  let bestDist = Infinity;
  let bestWidth = 5.5;
  let bestSurface: 'ASPHALT' | 'DIRT' = 'DIRT';

  for (const road of OPEN_WORLD_ROADS) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const [ax, az] = road.points[i];
      const [bx, bz] = road.points[i + 1];
      const dSq = pointToSegmentDistSq(x, z, ax, az, bx, bz);
      const d = Math.sqrt(dSq);
      const normalized = d - road.widthMeters * 0.5;
      if (normalized < bestDist - bestWidth) {
        bestDist = d;
        bestWidth = road.widthMeters * 0.5;
        bestSurface = road.surface;
      }
    }
  }

  return { dist: bestDist, halfWidth: bestWidth, surface: bestSurface };
}

export function classifyOpenWorldSurface(x: number, z: number): VehicleSurfaceKind {
  for (const br of OPEN_WORLD_BRIDGES) {
    const { lx, lz } = worldToBridgeLocal(x, z, br);
    if (Math.abs(lx) <= br.halfLength + 3.0 && Math.abs(lz) <= br.halfWidth + 0.5) {
      return 'ROAD';
    }
  }
  const h = sampleOpenWorldTerrainHeight(x, z);
  if (h < RIVER_WATER_Y + 0.25) {
    return 'SHALLOW_WATER';
  }
  const road = sampleOpenWorldRoadInfo(x, z);
  if (road.dist <= road.halfWidth + 1.2) {
    return 'ROAD';
  }
  return 'OFFROAD';
}

/**
 * Continuous 1080m x 1080m 7-Region Southeast Asian Heightfield.
 * Deterministic elevation across Forest, Highway, Border, River, Village, Mountain, and Military Camp.
 */
export function sampleOpenWorldTerrainHeight(x: number, z: number): number {
  const macro = (fbm2D(x * 0.0042 + 4.3, z * 0.0042 - 2.9, 4) - 0.45) * 14.0;
  const micro = (fbm2D(x * 0.032 - 6.1, z * 0.032 + 3.7, 3) - 0.5) * 1.3;
  let h = 2.0 + macro + micro;

  // Regional elevation signatures
  // A. Mountain Crest Peak (+28m NE Highland Range around [280, -380])
  const mountDist = Math.hypot(x - 280, z + 380);
  h += (1 - smoothstep(32, 230, mountDist)) * 24.5;

  // B. Border Ridge Canyon & Frontier Uplands around [-290, -370]
  const borderDist = Math.hypot(x + 290, z + 370);
  h += (1 - smoothstep(28, 210, borderDist)) * 12.0;

  // C. Rolling Forest Timber Hills around [-280, -180]
  const forestDist = Math.hypot(x + 280, z + 180);
  h += (1 - smoothstep(45, 210, forestDist)) * 5.2;

  // D. Level out Military Camp Plateau ([310, -180] => +3.5m)
  const campDist = Math.hypot(x - 310, z + 180);
  const campBlend = 1 - smoothstep(42, 95, campDist);
  h = lerpNumber(h, 3.5 + micro * 0.1, campBlend);

  // E. Level out Highway Logistics Corridor ([135, 58] => +1.8m wide cleared tarmac plain)
  const hwyDist = Math.hypot(x - 135, z - 58);
  const hwyBlend = 1 - smoothstep(64, 132, hwyDist);
  h = lerpNumber(h, 1.8 + micro * 0.08, hwyBlend);

  // F. Level out Rural Stilt Village & Rice Paddy Basin ([-310, 240] => +1.1m)
  const vilDist = Math.hypot(x + 310, z - 240);
  const vilBlend = 1 - smoothstep(46, 108, vilDist);
  h = lerpNumber(h, 1.1 + micro * 0.1, vilBlend);

  // G. Outer World Natural Ridge Boundary (> 470m from origin rises gently to confine vehicles)
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rimBlend = smoothstep(468, 536, edgeDist);
  h += rimBlend * (22.0 + fbm2D(x * 0.025 + 15, z * 0.025 + 11, 3) * 8.0);

  // Smoothly grade roads for clean Ford Raptor driving across flats & mountain switchbacks
  const road = sampleOpenWorldRoadInfo(x, z);
  const riverDist = Math.abs(x - sampleOpenWorldRiverCenterX(z));
  if (road.dist < road.halfWidth + 7.5 && riverDist > 16.0) {
    const roadFlat = 1 - smoothstep(road.halfWidth, road.halfWidth + 7.5, road.dist);
    let localSmooth =
      2.0 +
      (fbm2D(x * 0.0042 + 4.3, z * 0.0042 - 2.9, 2) - 0.45) * 14.0 +
      (1 - smoothstep(32, 230, mountDist)) * 22.0 +
      (1 - smoothstep(28, 210, borderDist)) * 10.5;
    localSmooth = lerpNumber(localSmooth, 3.5, campBlend);
    localSmooth = lerpNumber(localSmooth, 1.8, hwyBlend);
    localSmooth = lerpNumber(localSmooth, 1.1, vilBlend);
    h = lerpNumber(h, Math.max(1.05, localSmooth * 0.96), roadFlat * 0.85);
  }

  // Carve River Gorge Channel below RIVER_WATER_Y (-0.82m)
  const halfChannel = 15.5;
  const bankFactor = 1 - smoothstep(halfChannel - 5.5, halfChannel + 9.0, riverDist);
  h = lerpNumber(h, -2.55 + Math.sin(x * 0.3 + z * 0.2) * 0.14, bankFactor);

  // Bridge Span Under-Deck Clearance & Flush Approach Embankment Grading
  for (const br of OPEN_WORLD_BRIDGES) {
    const { lx, lz } = worldToBridgeLocal(x, z, br);
    const absLx = Math.abs(lx);
    const absLz = Math.abs(lz);
    if (absLx > br.halfLength + 20.0 || absLz > br.halfWidth + 8.0) continue;

    // Wide lateral shoulder envelope so 6m coarse terrain triangles bordering the bridge stay flush
    const latWeight = 1 - smoothstep(br.halfWidth + 1.5, br.halfWidth + 7.5, absLz);

    if (absLx <= br.halfLength - 5.5) {
      // Keep terrain recessed strictly below bridge deck & girders over riverbanks
      const deckClearMax = br.deckY - 1.25;
      const clampedH = Math.min(h, deckClearMax);
      h = lerpNumber(h, clampedH, latWeight);
    } else if (absLx < br.halfLength) {
      // Smooth abutment taper beneath bridge ends: always strictly below deckY (never clips wood planks)
      const tAbut = smoothstep(br.halfLength - 5.5, br.halfLength, absLx);
      const abutmentTarget = lerpNumber(br.deckY - 1.25, br.deckY - 0.06, tAbut);
      const bankH = Math.max(h, -1.2);
      const graded = lerpNumber(Math.min(bankH, abutmentTarget), abutmentTarget, tAbut * 0.9);
      h = lerpNumber(h, Math.min(graded, br.deckY - 0.06), latWeight);
    } else {
      // Approach embankment matches asphalt ribbon height (terrain + 0.14) flush to bridge deckY
      const approachWeight =
        (1 - smoothstep(br.halfLength + 2.5, br.halfLength + 20.0, absLx)) * latWeight;
      h = lerpNumber(h, br.deckY - 0.14, approachWeight);
    }
  }

  return h;
}

function sampleBridgeDeckSurfaceHeight(x: number, z: number): number | null {
  for (const br of OPEN_WORLD_BRIDGES) {
    const { lx, lz } = worldToBridgeLocal(x, z, br);
    const absLx = Math.abs(lx);
    const absLz = Math.abs(lz);
    if (absLx <= br.halfLength && absLz <= br.halfWidth) {
      return br.deckY;
    }
    // Smooth 3.2m bridge approach apron ramp connecting deck seamlessly onto graded highway embankment
    if (absLx <= br.halfLength + 3.2 && absLz <= br.halfWidth + 0.35) {
      const rampT = smoothstep(br.halfLength, br.halfLength + 3.2, absLx);
      return lerpNumber(br.deckY, br.deckY - 0.06, rampT);
    }
  }
  return null;
}

export function sampleOpenWorldWalkableHeight(x: number, z: number): number {
  const ground = sampleOpenWorldTerrainHeight(x, z);
  const bridgeH = sampleBridgeDeckSurfaceHeight(x, z);
  if (bridgeH !== null) {
    return Math.max(ground, bridgeH);
  }
  return ground;
}

let cachedOpenWorldHeightGrid: Float32Array | null = null;

function ensureOpenWorldHeightGrid(): Float32Array {
  if (cachedOpenWorldHeightGrid) return cachedOpenWorldHeightGrid;
  const vertsPerRow = OPEN_WORLD_SEGMENTS + 1;
  const grid = new Float32Array(vertsPerRow * vertsPerRow);
  for (let iz = 0; iz < vertsPerRow; iz++) {
    const wz = -OPEN_WORLD_HALF + (iz / OPEN_WORLD_SEGMENTS) * OPEN_WORLD_SIZE;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const wx = -OPEN_WORLD_HALF + (ix / OPEN_WORLD_SEGMENTS) * OPEN_WORLD_SIZE;
      grid[iz * vertsPerRow + ix] = sampleOpenWorldTerrainHeight(wx, wz);
    }
  }
  cachedOpenWorldHeightGrid = grid;
  return grid;
}

/**
 * Samples the exact barycentric triangle height of the compiled 180x180 open-world mesh
 * (matching Three.js geometry and Rapier trimesh winding (a, c, b) / (b, c, d)) plus bridges.
 */
export function sampleOpenWorldTriangleWalkableHeight(x: number, z: number): number {
  const bridgeH = sampleBridgeDeckSurfaceHeight(x, z);
  if (bridgeH !== null) {
    return bridgeH;
  }

  const grid = ensureOpenWorldHeightGrid();
  const vertsPerRow = OPEN_WORLD_SEGMENTS + 1;
  const gx = clampNumber(((x + OPEN_WORLD_HALF) / OPEN_WORLD_SIZE) * OPEN_WORLD_SEGMENTS, 0, OPEN_WORLD_SEGMENTS - 1e-4);
  const gz = clampNumber(((z + OPEN_WORLD_HALF) / OPEN_WORLD_SIZE) * OPEN_WORLD_SEGMENTS, 0, OPEN_WORLD_SEGMENTS - 1e-4);
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;

  const idxA = iz * vertsPerRow + ix;
  const hA = grid[idxA];
  const hB = grid[idxA + 1];
  const hC = grid[idxA + vertsPerRow];
  const hD = grid[idxA + vertsPerRow + 1];

  // Triangle 1: (a, c, b) where u + v <= 1; Triangle 2: (b, c, d) where u + v > 1
  if (u + v <= 1) {
    return hA + u * (hB - hA) + v * (hC - hA);
  }
  return hD + (1 - u) * (hC - hD) + (1 - v) * (hB - hD);
}

/**
 * Generates vertex-splatted Open-World Terrain Mesh (1080m x 1080m) & Rapier3D Trimesh.
 */
export function buildOpenWorldCompiledTerrain(): CompiledTerrainData {
  const vertsPerRow = OPEN_WORLD_SEGMENTS + 1;
  const vertexCount = vertsPerRow * vertsPerRow;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);
  const heights = new Float32Array(vertexCount);

  for (let iz = 0; iz < vertsPerRow; iz++) {
    const tz = iz / OPEN_WORLD_SEGMENTS;
    const wz = -OPEN_WORLD_HALF + tz * OPEN_WORLD_SIZE;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const tx = ix / OPEN_WORLD_SEGMENTS;
      const wx = -OPEN_WORLD_HALF + tx * OPEN_WORLD_SIZE;
      const idx = iz * vertsPerRow + ix;
      const wy = sampleOpenWorldTerrainHeight(wx, wz);
      heights[idx] = wy;

      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      uvs[idx * 2] = tx * 140;
      uvs[idx * 2 + 1] = tz * 140;
    }
  }

  const cellStep = OPEN_WORLD_SIZE / OPEN_WORLD_SEGMENTS;
  for (let iz = 0; iz < vertsPerRow; iz++) {
    const wz = -OPEN_WORLD_HALF + (iz / OPEN_WORLD_SEGMENTS) * OPEN_WORLD_SIZE;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const wx = -OPEN_WORLD_HALF + (ix / OPEN_WORLD_SEGMENTS) * OPEN_WORLD_SIZE;
      const idx = iz * vertsPerRow + ix;
      const wy = heights[idx];

      const hL = heights[iz * vertsPerRow + Math.max(0, ix - 1)];
      const hR = heights[iz * vertsPerRow + Math.min(OPEN_WORLD_SEGMENTS, ix + 1)];
      const hD = heights[Math.max(0, iz - 1) * vertsPerRow + ix];
      const hU = heights[Math.min(OPEN_WORLD_SEGMENTS, iz + 1) * vertsPerRow + ix];
      const slope = Math.hypot((hR - hL) / (2 * cellStep), (hU - hD) / (2 * cellStep));
      const laplacian = (hL + hR + hD + hU) * 0.25 - wy;
      const ao = clampNumber(1.0 - Math.max(0, laplacian * 0.45), 0.62, 1.04);

      const n = fbm2D(wx * 0.05 + 3.2, wz * 0.05 - 1.8, 3);
      // Base tropical olive/mossy turf
      let r = lerpNumber(0.28, 0.42, n);
      let g = lerpNumber(0.45, 0.59, n);
      let b = lerpNumber(0.21, 0.3, n);

      // Forest Deep Humus Canopy Floor ([-280, -180])
      const forestW = 1 - smoothstep(40, 185, Math.hypot(wx + 280, wz + 180));
      r = lerpNumber(r, 0.21, forestW * 0.62);
      g = lerpNumber(g, 0.36, forestW * 0.62);
      b = lerpNumber(b, 0.17, forestW * 0.62);

      // Highway Logistics Corridor Sun-Baked Dry Shoulder Gravel ([135, 58])
      const hwyW = 1 - smoothstep(48, 138, Math.hypot(wx - 135, wz - 58));
      r = lerpNumber(r, 0.44, hwyW * 0.58);
      g = lerpNumber(g, 0.4, hwyW * 0.58);
      b = lerpNumber(b, 0.31, hwyW * 0.58);

      // Military Camp Compacted Dusty Laterite Compound Ground ([310, -180])
      const campW = 1 - smoothstep(46, 105, Math.hypot(wx - 310, wz + 180));
      r = lerpNumber(r, 0.46, campW * 0.64);
      g = lerpNumber(g, 0.38, campW * 0.64);
      b = lerpNumber(b, 0.28, campW * 0.64);

      // Village Sunlit Agricultural Paddies & Ochre Soil ([-310, 240])
      const vilW = 1 - smoothstep(40, 165, Math.hypot(wx + 310, wz - 240));
      r = lerpNumber(r, 0.48, vilW * 0.5);
      g = lerpNumber(g, 0.54, vilW * 0.5);
      b = lerpNumber(b, 0.25, vilW * 0.5);

      // Steep Mountain Limestone & Slate Cliff Rock
      const rockW = smoothstep(0.3, 0.65, slope) * 0.8 + smoothstep(10.0, 24.0, wy) * 0.52;
      const clampedRock = clampNumber(rockW, 0, 0.9);
      r = lerpNumber(r, 0.48, clampedRock);
      g = lerpNumber(g, 0.47, clampedRock);
      b = lerpNumber(b, 0.44, clampedRock);

      // Roads: Paved Dark Asphalt Highway vs Ochre Laterite Trails
      const road = sampleOpenWorldRoadInfo(wx, wz);
      const riverDist = Math.abs(wx - sampleOpenWorldRiverCenterX(wz));
      if (riverDist > 14.5) {
        const roadWeight = 1 - smoothstep(road.halfWidth - 1.2, road.halfWidth + 2.8, road.dist);
        if (road.surface === 'ASPHALT') {
          r = lerpNumber(r, 0.24, roadWeight * 0.92);
          g = lerpNumber(g, 0.26, roadWeight * 0.92);
          b = lerpNumber(b, 0.28, roadWeight * 0.92);
        } else {
          r = lerpNumber(r, 0.59, roadWeight * 0.85);
          g = lerpNumber(g, 0.41, roadWeight * 0.85);
          b = lerpNumber(b, 0.27, roadWeight * 0.85);
        }
      }

      // Riverbank Sand & Silt
      if (wy < RIVER_WATER_Y + 1.0) {
        const bankW = 1 - smoothstep(RIVER_WATER_Y - 0.3, RIVER_WATER_Y + 1.0, wy);
        r = lerpNumber(r, 0.39, bankW * 0.82);
        g = lerpNumber(g, 0.34, bankW * 0.82);
        b = lerpNumber(b, 0.25, bankW * 0.82);
      }

      colors[idx * 3] = clampNumber(r * ao, 0, 1);
      colors[idx * 3 + 1] = clampNumber(g * ao, 0, 1);
      colors[idx * 3 + 2] = clampNumber(b * ao, 0, 1);
    }
  }

  const indices = new Uint32Array(OPEN_WORLD_SEGMENTS * OPEN_WORLD_SEGMENTS * 6);
  let ptr = 0;
  for (let iz = 0; iz < OPEN_WORLD_SEGMENTS; iz++) {
    for (let ix = 0; ix < OPEN_WORLD_SEGMENTS; ix++) {
      const a = iz * vertsPerRow + ix;
      const b = a + 1;
      const c = a + vertsPerRow;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  return {
    geometry,
    trimeshVertices: positions,
    trimeshIndices: indices,
  };
}
