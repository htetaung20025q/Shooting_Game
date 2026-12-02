import * as THREE from 'three';
import type { MultiplayerMapId } from '../../../../shared/multiplayerTypes';
import {
  BATTLE_CRATERS,
  fbm2D,
  getMapSegments,
  getMapSize,
  getMapSizeX,
  getMapSizeZ,
  isCityAsphaltRoad,
  LANDMARKS,
  RIVER_WATER_Y,
  sampleBorderHighwayDistance,
  sampleBorderTrailDistance,
  sampleBorderTrenchProfile,
  sampleHighlandRiverCenterX,
  sampleMainRoadZ,
  sampleMapTerrainHeight,
  sampleMapWalkableHeight,
  sampleRegionName,
  sampleRiverCenterX,
  sampleTerrainHeight,
  sampleWalkableSurfaceHeight,
  smoothstep,
  TERRAIN_HALF,
  TERRAIN_SEGMENTS,
  TERRAIN_SIZE,
} from '../../../../shared/terrainMath';

export {
  BATTLE_CRATERS,
  LANDMARKS,
  RIVER_WATER_Y,
  sampleMainRoadZ,
  sampleRegionName,
  sampleRiverCenterX,
  sampleTerrainHeight,
  sampleWalkableSurfaceHeight,
  TERRAIN_HALF,
  TERRAIN_SEGMENTS,
  TERRAIN_SIZE,
};

export interface CompiledTerrainChunk {
  readonly id: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly geometry: THREE.BufferGeometry;
}

export interface CompiledTerrainData {
  readonly geometry: THREE.BufferGeometry;
  readonly trimeshVertices: Float32Array;
  readonly trimeshIndices: Uint32Array;
  readonly chunks?: readonly CompiledTerrainChunk[];
}

let cachedSectorZeroGrid: Float32Array | null = null;

function ensureSectorZeroGrid(): Float32Array {
  if (cachedSectorZeroGrid) return cachedSectorZeroGrid;
  const vertsPerRow = TERRAIN_SEGMENTS + 1;
  const grid = new Float32Array(vertsPerRow * vertsPerRow);
  for (let iz = 0; iz < vertsPerRow; iz++) {
    const wz = -TERRAIN_HALF + (iz / TERRAIN_SEGMENTS) * TERRAIN_SIZE;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const wx = -TERRAIN_HALF + (ix / TERRAIN_SEGMENTS) * TERRAIN_SIZE;
      grid[iz * vertsPerRow + ix] = sampleTerrainHeight(wx, wz);
    }
  }
  cachedSectorZeroGrid = grid;
  return grid;
}

/**
 * Samples the exact barycentric triangle height of Sector Zero's compiled terrain mesh,
 * falling back to bridge deck surfaces via `sampleWalkableSurfaceHeight` when higher.
 */
export function sampleSectorZeroTriangleWalkableHeight(x: number, z: number): number {
  const grid = ensureSectorZeroGrid();
  const vertsPerRow = TERRAIN_SEGMENTS + 1;
  const gx = THREE.MathUtils.clamp(
    ((x + TERRAIN_HALF) / TERRAIN_SIZE) * TERRAIN_SEGMENTS,
    0,
    TERRAIN_SEGMENTS - 1e-4
  );
  const gz = THREE.MathUtils.clamp(
    ((z + TERRAIN_HALF) / TERRAIN_SIZE) * TERRAIN_SEGMENTS,
    0,
    TERRAIN_SEGMENTS - 1e-4
  );
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;

  const idxA = iz * vertsPerRow + ix;
  const hA = grid[idxA];
  const hB = grid[idxA + 1];
  const hC = grid[idxA + vertsPerRow];
  const hD = grid[idxA + vertsPerRow + 1];

  const triHeight =
    u + v <= 1 ? hA + u * (hB - hA) + v * (hC - hA) : hD + (1 - u) * (hC - hD) + (1 - v) * (hB - hD);
  const walkable = sampleWalkableSurfaceHeight(x, z);
  const analytic = sampleTerrainHeight(x, z);
  // If standing on a raised wooden bridge or obstacle deck, keep the deck surface
  if (walkable > analytic + 0.05) {
    return Math.max(triHeight, walkable);
  }
  return triHeight;
}

/**
 * Generates vertex-splatted + cavity-AO shaded Three.js Terrain Geometry and exact Rapier3D Trimesh arrays.
 */
export function buildCompiledTerrain(): CompiledTerrainData {
  const vertsPerRow = TERRAIN_SEGMENTS + 1;
  const vertexCount = vertsPerRow * vertsPerRow;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);
  const heights = new Float32Array(vertexCount);

  for (let iz = 0; iz < vertsPerRow; iz++) {
    const tz = iz / TERRAIN_SEGMENTS;
    const wz = -TERRAIN_HALF + tz * TERRAIN_SIZE;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const tx = ix / TERRAIN_SEGMENTS;
      const wx = -TERRAIN_HALF + tx * TERRAIN_SIZE;
      const idx = iz * vertsPerRow + ix;
      const wy = sampleTerrainHeight(wx, wz);
      heights[idx] = wy;

      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      uvs[idx * 2] = tx * 56;
      uvs[idx * 2 + 1] = tz * 56;
    }
  }

  // Compute vertex colors (biome splatting: mossy rainforest floor, muddy riverbank, laterite road, cliff stone) + cavity AO
  const cellStep = TERRAIN_SIZE / TERRAIN_SEGMENTS;
  for (let iz = 0; iz < vertsPerRow; iz++) {
    const wz = -TERRAIN_HALF + (iz / TERRAIN_SEGMENTS) * TERRAIN_SIZE;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const wx = -TERRAIN_HALF + (ix / TERRAIN_SEGMENTS) * TERRAIN_SIZE;
      const idx = iz * vertsPerRow + ix;
      const wy = heights[idx];

      const hL = heights[iz * vertsPerRow + Math.max(0, ix - 1)];
      const hR = heights[iz * vertsPerRow + Math.min(TERRAIN_SEGMENTS, ix + 1)];
      const hD = heights[Math.max(0, iz - 1) * vertsPerRow + ix];
      const hU = heights[Math.min(TERRAIN_SEGMENTS, iz + 1) * vertsPerRow + ix];
      const slope = Math.hypot((hR - hL) / (2 * cellStep), (hU - hD) / (2 * cellStep));
      const laplacian = (hL + hR + hD + hU) * 0.25 - wy;
      // Cavity ambient occlusion darkens gullies, riverbeds & crevices naturally
      const ao = THREE.MathUtils.clamp(1.0 - Math.max(0, laplacian * 0.55), 0.58, 1.06);

      const patchNoise = fbm2D(wx * 0.08 + 4.1, wz * 0.08 - 2.3, 3);
      // Base lush mossy dipterocarp forest floor
      let r = THREE.MathUtils.lerp(0.28, 0.44, patchNoise);
      let g = THREE.MathUtils.lerp(0.46, 0.62, patchNoise);
      let b = THREE.MathUtils.lerp(0.22, 0.31, patchNoise);

      // Laterite trail / village / camp packed red-ochre earth
      const roadDist = Math.abs(wz - sampleMainRoadZ(wx));
      const vilDist = Math.hypot(wx - LANDMARKS.VILLAGE_CENTER[0], wz - LANDMARKS.VILLAGE_CENTER[1]);
      const cmpDist = Math.hypot(
        wx - LANDMARKS.MILITARY_CAMP_CENTER[0],
        wz - LANDMARKS.MILITARY_CAMP_CENTER[1]
      );
      const dirtWeight = Math.max(
        1 - smoothstep(2.2, 5.2, roadDist),
        (1 - smoothstep(10, 26, vilDist)) * 0.78,
        (1 - smoothstep(12, 28, cmpDist)) * 0.82
      );
      r = THREE.MathUtils.lerp(r, 0.62, dirtWeight);
      g = THREE.MathUtils.lerp(g, 0.43, dirtWeight);
      b = THREE.MathUtils.lerp(b, 0.29, dirtWeight);

      // Muddy heavy-vehicle convoy tire ruts along the main road
      const rutDualTrack = Math.exp(-Math.pow((roadDist - 1.25) / 0.52, 2)) * (1 - smoothstep(3.2, 4.5, roadDist));
      r = THREE.MathUtils.lerp(r, 0.29, rutDualTrack * 0.75);
      g = THREE.MathUtils.lerp(g, 0.21, rutDualTrack * 0.75);
      b = THREE.MathUtils.lerp(b, 0.14, rutDualTrack * 0.75);

      // War-Ground Churned Combat Mud & Scorched Artillery Ash/Charcoal Splatting
      const southBrgDist = Math.hypot(wx - sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z), wz - LANDMARKS.SOUTH_BRIDGE_Z);
      const northBrgDist = Math.hypot(wx - sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z), wz - LANDMARKS.NORTH_BRIDGE_Z);
      const warCorridorMud = Math.max(
        (1 - smoothstep(9, 26, southBrgDist)) * 0.68,
        (1 - smoothstep(9, 24, northBrgDist)) * 0.62
      ) * fbm2D(wx * 0.16 + 7.2, wz * 0.16 - 3.9, 3);
      r = THREE.MathUtils.lerp(r, 0.31, warCorridorMud);
      g = THREE.MathUtils.lerp(g, 0.24, warCorridorMud);
      b = THREE.MathUtils.lerp(b, 0.17, warCorridorMud);

      for (const [cx, cz, rad] of BATTLE_CRATERS) {
        const cd = Math.hypot(wx - cx, wz - cz);
        if (cd < rad * 1.55) {
          const scorch = 1 - smoothstep(rad * 0.2, rad * 1.5, cd);
          const ashCore = 1 - smoothstep(0, rad * 0.7, cd);
          r = THREE.MathUtils.lerp(r, 0.18, scorch * 0.85);
          g = THREE.MathUtils.lerp(g, 0.15, scorch * 0.85);
          b = THREE.MathUtils.lerp(b, 0.13, scorch * 0.85);
          r = THREE.MathUtils.lerp(r, 0.09, ashCore * 0.7);
          g = THREE.MathUtils.lerp(g, 0.08, ashCore * 0.7);
          b = THREE.MathUtils.lerp(b, 0.07, ashCore * 0.7);
        }
      }

      // Wet muddy riverbank slope & submerged silt riverbed (height-anchored to RIVER_WATER_Y)
      const distBank = Math.abs(wx - sampleRiverCenterX(wz));
      const riverWeight =
        (1 - smoothstep(4.8, 11.4, distBank)) *
        (1 - smoothstep(RIVER_WATER_Y + 0.15, RIVER_WATER_Y + 1.05, wy));
      r = THREE.MathUtils.lerp(r, 0.30, riverWeight);
      g = THREE.MathUtils.lerp(g, 0.25, riverWeight);
      b = THREE.MathUtils.lerp(b, 0.18, riverWeight);

      // Steep mountain rock faces
      const rockWeight = smoothstep(0.48, 0.92, slope);
      r = THREE.MathUtils.lerp(r, 0.44, rockWeight);
      g = THREE.MathUtils.lerp(g, 0.45, rockWeight);
      b = THREE.MathUtils.lerp(b, 0.42, rockWeight);

      colors[idx * 3] = r * ao;
      colors[idx * 3 + 1] = g * ao;
      colors[idx * 3 + 2] = b * ao;
    }
  }

  const quadCount = TERRAIN_SEGMENTS * TERRAIN_SEGMENTS;
  const indices = new Uint32Array(quadCount * 6);
  let ptr = 0;
  for (let iz = 0; iz < TERRAIN_SEGMENTS; iz++) {
    for (let ix = 0; ix < TERRAIN_SEGMENTS; ix++) {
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

interface ArenaGridDims {
  readonly sizeX: number;
  readonly sizeZ: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly segX: number;
  readonly segZ: number;
  readonly chunksX: number;
  readonly chunksZ: number;
}

function getArenaGridDims(mapId: MultiplayerMapId): ArenaGridDims {
  if (mapId === 'bago_east') {
    return {
      sizeX: getMapSizeX(mapId),
      sizeZ: getMapSizeZ(mapId),
      halfX: getMapSizeX(mapId) * 0.5,
      halfZ: getMapSizeZ(mapId) * 0.5,
      segX: 192,
      segZ: 148,
      chunksX: 1,
      chunksZ: 1,
    };
  }
  if (mapId === 'border_battlefield') {
    return {
      sizeX: getMapSizeX(mapId),
      sizeZ: getMapSizeZ(mapId),
      halfX: getMapSizeX(mapId) * 0.5,
      halfZ: getMapSizeZ(mapId) * 0.5,
      segX: 360, // 2.0m cell spacing across 720m
      segZ: 270, // 2.0m cell spacing across 540m
      chunksX: 8, // 8 x 45 quads = 90m chunks
      chunksZ: 6, // 6 x 45 quads = 90m chunks
    };
  }
  const size = getMapSize(mapId);
  const seg = getMapSegments(mapId);
  const chunks = mapId === 'city_district' || mapId === 'highland_village' ? 4 : 1;
  return {
    sizeX: size,
    sizeZ: size,
    halfX: size * 0.5,
    halfZ: size * 0.5,
    segX: seg,
    segZ: seg,
    chunksX: chunks,
    chunksZ: chunks,
  };
}

const cachedMultiMapGrids = new Map<MultiplayerMapId, Float32Array>();

function ensureArenaHeightGrid(mapId: MultiplayerMapId): Float32Array {
  const existing = cachedMultiMapGrids.get(mapId);
  if (existing) return existing;
  const dims = getArenaGridDims(mapId);
  const vertsPerRow = dims.segX + 1;
  const vertsPerCol = dims.segZ + 1;
  const grid = new Float32Array(vertsPerRow * vertsPerCol);
  for (let iz = 0; iz < vertsPerCol; iz++) {
    const wz = -dims.halfZ + (iz / dims.segZ) * dims.sizeZ;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const wx = -dims.halfX + (ix / dims.segX) * dims.sizeX;
      grid[iz * vertsPerRow + ix] = sampleMapTerrainHeight(mapId, wx, wz);
    }
  }
  cachedMultiMapGrids.set(mapId, grid);
  return grid;
}

/**
 * Exact triangle-interpolated height lookup matching `buildCompiledMapTerrain(mapId)`
 * plus raised bridge decks, duckboards, and approach ramps.
 */
export function sampleMapTriangleWalkableHeight(
  mapId: MultiplayerMapId,
  x: number,
  z: number
): number {
  if (mapId === 'sector_zero') {
    return sampleSectorZeroTriangleWalkableHeight(x, z);
  }
  const dims = getArenaGridDims(mapId);
  const grid = ensureArenaHeightGrid(mapId);
  const vertsPerRow = dims.segX + 1;
  const gx = THREE.MathUtils.clamp(((x + dims.halfX) / dims.sizeX) * dims.segX, 0, dims.segX - 1e-4);
  const gz = THREE.MathUtils.clamp(((z + dims.halfZ) / dims.sizeZ) * dims.segZ, 0, dims.segZ - 1e-4);
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;

  const idxA = iz * vertsPerRow + ix;
  const hA = grid[idxA];
  const hB = grid[idxA + 1];
  const hC = grid[idxA + vertsPerRow];
  const hD = grid[idxA + vertsPerRow + 1];

  const triHeight =
    u + v <= 1 ? hA + u * (hB - hA) + v * (hC - hA) : hD + (1 - u) * (hC - hD) + (1 - v) * (hB - hD);
  const walkable = sampleMapWalkableHeight(mapId, x, z);
  const analytic = sampleMapTerrainHeight(mapId, x, z);
  if (walkable > analytic + 0.05) {
    return Math.max(triHeight, walkable);
  }
  return triHeight;
}

function sliceTerrainIntoChunks(
  fullGeo: THREE.BufferGeometry,
  dims: ArenaGridDims
): readonly CompiledTerrainChunk[] {
  if (dims.chunksX <= 1 && dims.chunksZ <= 1) return [];
  const fullPos = fullGeo.getAttribute('position') as THREE.BufferAttribute;
  const fullNorm = fullGeo.getAttribute('normal') as THREE.BufferAttribute;
  const fullUv = fullGeo.getAttribute('uv') as THREE.BufferAttribute;
  const fullCol = fullGeo.getAttribute('color') as THREE.BufferAttribute;

  const vertsPerRow = dims.segX + 1;
  const chunkSegX = Math.floor(dims.segX / dims.chunksX);
  const chunkSegZ = Math.floor(dims.segZ / dims.chunksZ);
  const chunks: CompiledTerrainChunk[] = [];

  for (let cz = 0; cz < dims.chunksZ; cz++) {
    const startZ = cz * chunkSegZ;
    const endZ = cz === dims.chunksZ - 1 ? dims.segZ : (cz + 1) * chunkSegZ;
    const segZCount = endZ - startZ;
    const rows = segZCount + 1;

    for (let cx = 0; cx < dims.chunksX; cx++) {
      const startX = cx * chunkSegX;
      const endX = cx === dims.chunksX - 1 ? dims.segX : (cx + 1) * chunkSegX;
      const segXCount = endX - startX;
      const cols = segXCount + 1;

      const vCount = cols * rows;
      const pos = new Float32Array(vCount * 3);
      const norm = new Float32Array(vCount * 3);
      const uv = new Float32Array(vCount * 2);
      const col = new Float32Array(vCount * 3);

      let outIdx = 0;
      for (let lz = 0; lz < rows; lz++) {
        const gz = startZ + lz;
        for (let lx = 0; lx < cols; lx++) {
          const gx = startX + lx;
          const srcIdx = gz * vertsPerRow + gx;
          pos[outIdx * 3] = fullPos.getX(srcIdx);
          pos[outIdx * 3 + 1] = fullPos.getY(srcIdx);
          pos[outIdx * 3 + 2] = fullPos.getZ(srcIdx);
          norm[outIdx * 3] = fullNorm.getX(srcIdx);
          norm[outIdx * 3 + 1] = fullNorm.getY(srcIdx);
          norm[outIdx * 3 + 2] = fullNorm.getZ(srcIdx);
          uv[outIdx * 2] = fullUv.getX(srcIdx);
          uv[outIdx * 2 + 1] = fullUv.getY(srcIdx);
          col[outIdx * 3] = fullCol.getX(srcIdx);
          col[outIdx * 3 + 1] = fullCol.getY(srcIdx);
          col[outIdx * 3 + 2] = fullCol.getZ(srcIdx);
          outIdx++;
        }
      }

      const indices = new Uint32Array(segXCount * segZCount * 6);
      let ptr = 0;
      for (let lz = 0; lz < segZCount; lz++) {
        for (let lx = 0; lx < segXCount; lx++) {
          const a = lz * cols + lx;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          indices[ptr++] = a;
          indices[ptr++] = c;
          indices[ptr++] = b;
          indices[ptr++] = b;
          indices[ptr++] = c;
          indices[ptr++] = d;
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(new THREE.BufferAttribute(indices, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const centerX = -dims.halfX + ((startX + endX) * 0.5 / dims.segX) * dims.sizeX;
      const centerZ = -dims.halfZ + ((startZ + endZ) * 0.5 / dims.segZ) * dims.sizeZ;
      chunks.push({
        id: `terrain_chunk_${cx}_${cz}`,
        centerX,
        centerZ,
        geometry: geo,
      });
    }
  }

  return chunks;
}

/**
 * Generates vertex-splatted + cavity-AO 3D terrain (with chunked render geometry) & Rapier trimesh for any arena map.
 */
export function buildCompiledMapTerrain(mapId: MultiplayerMapId): CompiledTerrainData {
  if (mapId === 'sector_zero') {
    return buildCompiledTerrain();
  }

  const dims = getArenaGridDims(mapId);
  const vertsPerRow = dims.segX + 1;
  const vertsPerCol = dims.segZ + 1;
  const vertexCount = vertsPerRow * vertsPerCol;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);
  const heights = new Float32Array(vertexCount);

  for (let iz = 0; iz < vertsPerCol; iz++) {
    const tz = iz / dims.segZ;
    const wz = -dims.halfZ + tz * dims.sizeZ;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const tx = ix / dims.segX;
      const wx = -dims.halfX + tx * dims.sizeX;
      const idx = iz * vertsPerRow + ix;
      const wy = sampleMapTerrainHeight(mapId, wx, wz);
      heights[idx] = wy;

      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      uvs[idx * 2] = (wx + dims.halfX) / 7.5;
      uvs[idx * 2 + 1] = (wz + dims.halfZ) / 7.5;
    }
  }

  const cellStepX = dims.sizeX / dims.segX;
  const cellStepZ = dims.sizeZ / dims.segZ;
  for (let iz = 0; iz < vertsPerCol; iz++) {
    const wz = -dims.halfZ + (iz / dims.segZ) * dims.sizeZ;
    for (let ix = 0; ix < vertsPerRow; ix++) {
      const wx = -dims.halfX + (ix / dims.segX) * dims.sizeX;
      const idx = iz * vertsPerRow + ix;
      const wy = heights[idx];

      const hL = heights[iz * vertsPerRow + Math.max(0, ix - 1)];
      const hR = heights[iz * vertsPerRow + Math.min(dims.segX, ix + 1)];
      const hD = heights[Math.max(0, iz - 1) * vertsPerRow + ix];
      const hU = heights[Math.min(dims.segZ, iz + 1) * vertsPerRow + ix];
      const slope = Math.hypot((hR - hL) / (2 * cellStepX), (hU - hD) / (2 * cellStepZ));
      const laplacian = (hL + hR + hD + hU) * 0.25 - wy;
      const ao = THREE.MathUtils.clamp(1.0 - Math.max(0, laplacian * 0.45), 0.6, 1.05);

      const n = fbm2D(wx * 0.06 + 2.7, wz * 0.06 - 4.1, 3);
      let r = THREE.MathUtils.lerp(0.28, 0.42, n);
      let g = THREE.MathUtils.lerp(0.45, 0.59, n);
      let b = THREE.MathUtils.lerp(0.21, 0.3, n);

      if (mapId === 'border_battlefield') {
        const hwy = sampleBorderHighwayDistance(wx, wz);
        if (hwy.dist < hwy.halfWidth + 4.8) {
          const gravelW = 1 - smoothstep(hwy.halfWidth - 0.5, hwy.halfWidth + 4.8, hwy.dist);
          r = THREE.MathUtils.lerp(r, 0.44, gravelW * 0.85);
          g = THREE.MathUtils.lerp(g, 0.38, gravelW * 0.85);
          b = THREE.MathUtils.lerp(b, 0.31, gravelW * 0.85);
        }
        const trailDist = sampleBorderTrailDistance(wx, wz);
        if (trailDist < 3.6) {
          const tW = 1 - smoothstep(1.1, 3.6, trailDist);
          r = THREE.MathUtils.lerp(r, 0.52, tW * 0.72);
          g = THREE.MathUtils.lerp(g, 0.38, tW * 0.72);
          b = THREE.MathUtils.lerp(b, 0.25, tW * 0.72);
        }
        const trench = sampleBorderTrenchProfile(wx, wz);
        if (trench.cutDepth > 0.15) {
          const cutW = THREE.MathUtils.clamp(trench.cutDepth / 1.4, 0, 1);
          r = THREE.MathUtils.lerp(r, 0.33, cutW * 0.9);
          g = THREE.MathUtils.lerp(g, 0.25, cutW * 0.9);
          b = THREE.MathUtils.lerp(b, 0.17, cutW * 0.9);
        } else if (trench.parapetLift > 0.04) {
          const bermW = THREE.MathUtils.clamp(trench.parapetLift / 0.32, 0, 1);
          r = THREE.MathUtils.lerp(r, 0.54, bermW * 0.78);
          g = THREE.MathUtils.lerp(g, 0.43, bermW * 0.78);
          b = THREE.MathUtils.lerp(b, 0.29, bermW * 0.78);
        }
      } else if (mapId === 'city_district') {
        const urbanCore = 1 - smoothstep(140, 210, Math.max(Math.abs(wx), Math.abs(wz)));
        if (isCityAsphaltRoad(wx, wz) && Math.abs(wz) > 12) {
          r = 0.24;
          g = 0.26;
          b = 0.29;
        } else if (urbanCore > 0.2) {
          r = THREE.MathUtils.lerp(r, 0.43, urbanCore * 0.85);
          g = THREE.MathUtils.lerp(g, 0.44, urbanCore * 0.85);
          b = THREE.MathUtils.lerp(b, 0.43, urbanCore * 0.85);
        }
        if (Math.abs(wz) < 12.5 && Math.abs(wx) < 285) {
          r = 0.28;
          g = 0.25;
          b = 0.21;
        }
      } else {
        // Highland village dirt lanes, bazaar square, rice paddies & monastery stone
        const trailXDist = Math.abs(wz - Math.sin(wx * 0.015) * 28);
        const villageZone = Math.max(
          1 - smoothstep(16, 46, Math.hypot(wx + 110, wz + 95)),
          1 - smoothstep(18, 44, Math.hypot(wx - 22, wz + 18)),
          1 - smoothstep(16, 44, Math.hypot(wx - 105, wz - 95)),
          1 - smoothstep(16, 44, Math.hypot(wx + 118, wz - 105)),
          1 - smoothstep(5, 11, trailXDist)
        );
        r = THREE.MathUtils.lerp(r, 0.58, villageZone * 0.78);
        g = THREE.MathUtils.lerp(g, 0.41, villageZone * 0.78);
        b = THREE.MathUtils.lerp(b, 0.27, villageZone * 0.78);

        const paddyW = 1 - smoothstep(26, 52, Math.hypot(wx - 98, wz - 155));
        r = THREE.MathUtils.lerp(r, 0.34, paddyW * 0.6);
        g = THREE.MathUtils.lerp(g, 0.49, paddyW * 0.6);
        b = THREE.MathUtils.lerp(b, 0.22, paddyW * 0.6);

        if (wy < RIVER_WATER_Y + 0.8) {
          const bankW = 1 - smoothstep(RIVER_WATER_Y - 0.3, RIVER_WATER_Y + 0.8, wy);
          r = THREE.MathUtils.lerp(r, 0.39, bankW * 0.8);
          g = THREE.MathUtils.lerp(g, 0.33, bankW * 0.8);
          b = THREE.MathUtils.lerp(b, 0.23, bankW * 0.8);
        }
        const riverNear = Math.abs(wx - sampleHighlandRiverCenterX(wz));
        if (riverNear < 7.5 && wy < 0.2) {
          r *= 0.86;
          g *= 0.88;
        }
      }

      const rockWeight = smoothstep(0.42, 0.84, slope);
      r = THREE.MathUtils.lerp(r, 0.45, rockWeight);
      g = THREE.MathUtils.lerp(g, 0.46, rockWeight);
      b = THREE.MathUtils.lerp(b, 0.43, rockWeight);

      colors[idx * 3] = THREE.MathUtils.clamp(r * ao, 0, 1);
      colors[idx * 3 + 1] = THREE.MathUtils.clamp(g * ao, 0, 1);
      colors[idx * 3 + 2] = THREE.MathUtils.clamp(b * ao, 0, 1);
    }
  }

  const quadCount = dims.segX * dims.segZ;
  const indices = new Uint32Array(quadCount * 6);
  let ptr = 0;
  for (let iz = 0; iz < dims.segZ; iz++) {
    for (let ix = 0; ix < dims.segX; ix++) {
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

  const chunks = sliceTerrainIntoChunks(geometry, dims);

  return {
    geometry,
    trimeshVertices: positions,
    trimeshIndices: indices,
    ...(chunks.length > 0 ? { chunks } : {}),
  };
}
