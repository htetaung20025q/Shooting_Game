import * as THREE from 'three';

export const TERRAIN_SIZE = 360;
export const TERRAIN_HALF = TERRAIN_SIZE * 0.5;
export const TERRAIN_SEGMENTS = 160;
export const RIVER_WATER_Y = -0.82;

// Key Landmark Coordinates across the 360m x 360m Myanmar Rainforest Valley
export const LANDMARKS = {
  VILLAGE_CENTER: [-48, 18] as const,
  MILITARY_CAMP_CENTER: [54, -18] as const,
  RUINS_CENTER: [24, 46] as const,
  RANGE_CENTER: [-62, -56] as const,
  NORTH_BRIDGE_Z: -34,
  SOUTH_BRIDGE_Z: 28,
} as const;

// War-Torn Artillery & Mortar Shell Craters [x, z, radiusMeters, depthMeters] across No-Man's-Land & Bridgeheads
export const BATTLE_CRATERS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-24, 24, 3.8, 0.52],
  [-14, 31, 3.2, 0.44],
  [9, 25, 3.6, 0.48],
  [18, 19, 3.1, 0.42],
  [31, -8, 4.0, 0.55],
  [26, -22, 3.4, 0.46],
  [-19, -31, 3.5, 0.46],
  [7, -38, 3.3, 0.44],
  [16, 39, 3.6, 0.48],
  [33, 49, 3.2, 0.42],
  [-32, 12, 3.0, 0.4],
  [41, 6, 3.5, 0.46],
];

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Winding Jungle River centerline X(z) flowing from NE Waterfall Gorge (-Z) to SW Delta (+Z).
 */
export function sampleRiverCenterX(z: number): number {
  return -4.0 + Math.sin(z * 0.024) * 20.0 - z * 0.11;
}

/**
 * Dirt tactical road centerline Z(x) linking West Rural Stilt Village -> South River Bridge -> East Military Camp.
 */
export function sampleMainRoadZ(x: number): number {
  const southBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
  // Smooth spline passing near (-48, 18), (southBridgeX, 28), and (54, -18)
  return 28.0 - 0.0085 * (x - southBridgeX) * (x - southBridgeX) - 0.29 * (x - southBridgeX);
}

/**
 * Deterministic continuous terrain elevation Y(x, z) across [-180..+180] meters.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  // 1. Base multi-scale Myanmar highland / valley undulations
  const macroHills = (fbm2D(x * 0.011 + 11.3, z * 0.011 - 7.1, 4) - 0.42) * 11.5;
  const microUndulation = (fbm2D(x * 0.048 - 3.2, z * 0.048 + 5.7, 3) - 0.5) * 1.45;
  let h = 1.15 + macroHills + microUndulation;

  // 2. Northern Bamboo Highland Ridge & Eastern Sniper Overlook Hills (+6m to +15m)
  const nwHillDist = Math.hypot(x + 74, z + 94);
  h += (1 - smoothstep(10, 56, nwHillDist)) * 10.5;

  const neRidgeDist = Math.hypot(x - 68, z + 92);
  h += (1 - smoothstep(12, 58, neRidgeDist)) * 12.0;

  const seHillDist = Math.hypot(x - 82, z - 82);
  h += (1 - smoothstep(12, 54, seHillDist)) * 9.5;

  // North Waterfall Cliff Shelf (z < -126)
  const waterfallShelf = 1 - smoothstep(-148, -118, z);
  h += waterfallShelf * 11.5;

  // 3. Natural Mountain Amphitheater Perimeter (replaces artificial brick walls!)
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rimBlend = smoothstep(132, 178, edgeDist);
  const rimCrags = fbm2D(x * 0.035 + 21, z * 0.035 + 19, 3) * 8.5;
  h += rimBlend * (17.5 + rimCrags);

  // 4. Flat Graded Settlement Plateaus so Buildings/Vehicles Sit Flush on Ground
  const villageDist = Math.hypot(x - LANDMARKS.VILLAGE_CENTER[0], z - LANDMARKS.VILLAGE_CENTER[1]);
  const villageBlend = 1 - smoothstep(19, 34, villageDist);
  h = THREE.MathUtils.lerp(h, 0.92 + microUndulation * 0.14, villageBlend);

  const campDist = Math.hypot(
    x - LANDMARKS.MILITARY_CAMP_CENTER[0],
    z - LANDMARKS.MILITARY_CAMP_CENTER[1]
  );
  const campBlend = 1 - smoothstep(21, 36, campDist);
  h = THREE.MathUtils.lerp(h, 1.32 + microUndulation * 0.12, campBlend);

  const ruinsDist = Math.hypot(x - LANDMARKS.RUINS_CENTER[0], z - LANDMARKS.RUINS_CENTER[1]);
  const ruinsBlend = 1 - smoothstep(13, 25, ruinsDist);
  h = THREE.MathUtils.lerp(h, 1.65 + microUndulation * 0.15, ruinsBlend);

  const rangeDist = Math.hypot(x - LANDMARKS.RANGE_CENTER[0], z - LANDMARKS.RANGE_CENTER[1]);
  const rangeBlend = 1 - smoothstep(16, 28, rangeDist);
  h = THREE.MathUtils.lerp(h, 1.15, rangeBlend);

  // 5. Gently grade main laterite dirt road outside river channel
  const roadDist = Math.abs(z - sampleMainRoadZ(x));
  const riverDist = Math.abs(x - sampleRiverCenterX(z));
  if (riverDist > 9.5) {
    const roadFlatten = (1 - smoothstep(2.8, 7.5, roadDist)) * smoothstep(9.5, 16.0, riverDist);
    h = THREE.MathUtils.lerp(h, Math.max(0.65, h * 0.55 + 0.45), roadFlatten * 0.75);
  }

  // 6. Carve Recessed Winding Jungle River Channel & Distinct Sloped Earthen Banks (NE Waterfall to SW Delta)
  if (z > -126) {
    // Keep surrounding grassy riverbanks cleanly above water level so water NEVER spills up onto dry ground
    const bankCorridor = 1 - smoothstep(10.0, 20.0, riverDist);
    const minBankY = 0.24 + microUndulation * 0.18;
    if (h < minBankY) {
      h = THREE.MathUtils.lerp(h, minBankY, bankCorridor);
    }
    // Crisp recessed river channel descending ~1.1m below the grassy bank down to -2.25m riverbed
    const channelProfile = 1 - smoothstep(4.2, 10.4, riverDist);
    const bankRipple = (fbm2D(x * 0.12, z * 0.12, 2) - 0.5) * 0.14;
    const bedDepth = -2.25 + bankRipple;
    h = THREE.MathUtils.lerp(h, bedDepth, channelProfile);
  }

  // 7. War-Torn Artillery Shell Craters (raised earthen blast lip + concave impact bowl)
  for (const [cx, cz, rad, depth] of BATTLE_CRATERS) {
    const d = Math.hypot(x - cx, z - cz);
    if (d < rad * 1.45) {
      const bowl = 1 - smoothstep(0, rad * 0.88, d);
      const rim = Math.exp(-Math.pow((d - rad * 0.96) / (rad * 0.28), 2)) * (depth * 0.34);
      h += rim - bowl * depth;
    }
  }

  return h;
}

/**
 * Returns walkable deck height including wooden river bridges so AI & spawns cross cleanly.
 */
export function sampleWalkableSurfaceHeight(x: number, z: number): number {
  const terrainY = sampleTerrainHeight(x, z);
  for (const bz of [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]) {
    const bx = sampleRiverCenterX(bz);
    if (Math.abs(x - bx) <= 8.2 && Math.abs(z - bz) <= 2.3) {
      return Math.max(terrainY, 0.72);
    }
  }
  return terrainY;
}

/**
 * Identifies the tactical battlefield region at (x, z) for the HUD & callouts.
 */
export function sampleRegionName(x: number, z: number): string {
  if (z < -112 && Math.abs(x - sampleRiverCenterX(z)) < 28) return 'NORTH WATERFALL GORGE';
  if (Math.abs(x - sampleRiverCenterX(z)) < 13.5) {
    if (Math.abs(z - LANDMARKS.NORTH_BRIDGE_Z) < 10 || Math.abs(z - LANDMARKS.SOUTH_BRIDGE_Z) < 10) {
      return 'TEAK RIVER CROSSING';
    }
    return 'IRRAWADDY JUNGLE RIVER';
  }
  if (Math.hypot(x - LANDMARKS.VILLAGE_CENTER[0], z - LANDMARKS.VILLAGE_CENTER[1]) < 32) {
    return 'RURAL TEAK VILLAGE';
  }
  if (
    Math.hypot(x - LANDMARKS.MILITARY_CAMP_CENTER[0], z - LANDMARKS.MILITARY_CAMP_CENTER[1]) < 34
  ) {
    return 'FORWARD MILITARY CAMP';
  }
  if (Math.hypot(x - LANDMARKS.RUINS_CENTER[0], z - LANDMARKS.RUINS_CENTER[1]) < 24) {
    return 'ANCIENT JUNGLE RUINS';
  }
  if (Math.hypot(x - LANDMARKS.RANGE_CENTER[0], z - LANDMARKS.RANGE_CENTER[1]) < 24) {
    return 'JUNGLE FIRING RANGE';
  }
  if (z < -70) return 'BAMBOO HIGHLAND RIDGE';
  return 'DIPTEROCARP RAINFOREST';
}

export interface CompiledTerrainData {
  readonly geometry: THREE.BufferGeometry;
  readonly trimeshVertices: Float32Array;
  readonly trimeshIndices: Uint32Array;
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
