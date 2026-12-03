import { MULTIPLAYER_MAP_SPECS, type MultiplayerMapId } from './multiplayerTypes.js';
import { BAGO_EAST_V1_SERVER_BUNDLE } from './generated/bagoEastServerData.js';

export const TERRAIN_SIZE = 360;
export const TERRAIN_HALF = TERRAIN_SIZE * 0.5;
export const TERRAIN_SEGMENTS = 160;
export const RIVER_WATER_Y = -0.82;

export const LANDMARKS = {
  VILLAGE_CENTER: [-48, 18] as const,
  MILITARY_CAMP_CENTER: [54, -18] as const,
  RUINS_CENTER: [24, 46] as const,
  RANGE_CENTER: [-62, -56] as const,
  NORTH_BRIDGE_Z: -34,
  SOUTH_BRIDGE_Z: 28,
} as const;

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

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerpNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clampNumber((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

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

export function fbm2D(x: number, z: number, octaves = 4): number {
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
  return 28.0 - 0.0085 * (x - southBridgeX) * (x - southBridgeX) - 0.29 * (x - southBridgeX);
}

/**
 * Deterministic continuous terrain elevation Y(x, z) across [-180..+180] meters.
 * Shared verbatim between Three.js/Rapier client and Node.js authoritative simulation server.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  const macroHills = (fbm2D(x * 0.011 + 11.3, z * 0.011 - 7.1, 4) - 0.42) * 11.5;
  const microUndulation = (fbm2D(x * 0.048 - 3.2, z * 0.048 + 5.7, 3) - 0.5) * 1.45;
  let h = 1.15 + macroHills + microUndulation;

  const nwHillDist = Math.hypot(x + 74, z + 94);
  h += (1 - smoothstep(10, 56, nwHillDist)) * 10.5;

  const neRidgeDist = Math.hypot(x - 68, z + 92);
  h += (1 - smoothstep(12, 58, neRidgeDist)) * 12.0;

  const seHillDist = Math.hypot(x - 82, z - 82);
  h += (1 - smoothstep(12, 54, seHillDist)) * 9.5;

  const waterfallShelf = 1 - smoothstep(-148, -118, z);
  h += waterfallShelf * 11.5;

  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rimBlend = smoothstep(132, 178, edgeDist);
  const rimCrags = fbm2D(x * 0.035 + 21, z * 0.035 + 19, 3) * 8.5;
  h += rimBlend * (17.5 + rimCrags);

  const villageDist = Math.hypot(x - LANDMARKS.VILLAGE_CENTER[0], z - LANDMARKS.VILLAGE_CENTER[1]);
  const villageBlend = 1 - smoothstep(19, 34, villageDist);
  h = lerpNumber(h, 0.92 + microUndulation * 0.14, villageBlend);

  const campDist = Math.hypot(
    x - LANDMARKS.MILITARY_CAMP_CENTER[0],
    z - LANDMARKS.MILITARY_CAMP_CENTER[1]
  );
  const campBlend = 1 - smoothstep(21, 36, campDist);
  h = lerpNumber(h, 1.32 + microUndulation * 0.12, campBlend);

  const ruinsDist = Math.hypot(x - LANDMARKS.RUINS_CENTER[0], z - LANDMARKS.RUINS_CENTER[1]);
  const ruinsBlend = 1 - smoothstep(13, 25, ruinsDist);
  h = lerpNumber(h, 1.65 + microUndulation * 0.15, ruinsBlend);

  const rangeDist = Math.hypot(x - LANDMARKS.RANGE_CENTER[0], z - LANDMARKS.RANGE_CENTER[1]);
  const rangeBlend = 1 - smoothstep(16, 28, rangeDist);
  h = lerpNumber(h, 1.15, rangeBlend);

  const roadDist = Math.abs(z - sampleMainRoadZ(x));
  const riverDist = Math.abs(x - sampleRiverCenterX(z));
  if (riverDist > 9.5) {
    const roadFlatten = (1 - smoothstep(2.8, 7.5, roadDist)) * smoothstep(9.5, 16.0, riverDist);
    h = lerpNumber(h, Math.max(0.65, h * 0.55 + 0.45), roadFlatten * 0.75);
  }

  if (z > -126) {
    const bankCorridor = 1 - smoothstep(10.0, 20.0, riverDist);
    const minBankY = 0.24 + microUndulation * 0.18;
    if (h < minBankY) {
      h = lerpNumber(h, minBankY, bankCorridor);
    }
    const channelProfile = 1 - smoothstep(4.2, 10.4, riverDist);
    const bankRipple = (fbm2D(x * 0.12, z * 0.12, 2) - 0.5) * 0.14;
    const bedDepth = -2.25 + bankRipple;
    h = lerpNumber(h, bedDepth, channelProfile);
  }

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

export function sampleWalkableSurfaceHeight(x: number, z: number): number {
  const terrainY = sampleTerrainHeight(x, z);
  for (const bz of [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]) {
    const bx = sampleRiverCenterX(bz);
    const dx = Math.abs(x - bx);
    if (Math.abs(z - bz) <= 2.3) {
      if (dx <= 8.4) {
        return Math.max(terrainY, 0.72);
      }
      if (dx <= 12.4) {
        // Linear approach ramp blending seamlessly from river bank terrain up to bridge deck (0.72m)
        const rampT = 1 - (dx - 8.4) / 4.0;
        const rampY = lerpNumber(terrainY, 0.72, rampT);
        return Math.max(terrainY, rampY);
      }
    }
  }
  return terrainY;
}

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

// ============================================================================
// MULTI-ARENA 640m x 640m TERRAIN & WATERWAY FUNCTIONS (CITY DISTRICT & HIGHLAND VILLAGE)
// ============================================================================

export const CITY_DISTRICT_BRIDGES = [
  { id: 'city_bridge_west', x: -72, z: 0, halfWidth: 9.0, halfLength: 14.5, deckY: 1.48 },
  { id: 'city_bridge_center', x: 0, z: 0, halfWidth: 3.4, halfLength: 14.5, deckY: 1.56 },
  { id: 'city_bridge_east', x: 72, z: 0, halfWidth: 9.0, halfLength: 14.5, deckY: 1.48 },
] as const;

export const HIGHLAND_VILLAGE_BRIDGE_ZS = [-68, 68] as const;

export function sampleHighlandRiverCenterX(z: number): number {
  return -10.0 + Math.sin(z * 0.017) * 26.0;
}

export function isCityAsphaltRoad(x: number, z: number): boolean {
  const absX = Math.abs(x);
  const absZ = Math.abs(z);
  if (absX > 228 || absZ > 228) return false;
  // North & South Avenue Boulevards, East/West Collector Streets, and Central Esplanade
  if (absZ >= 85 && absZ <= 99) return true;
  if (absX >= 64 && absX <= 80) return true;
  if (absX <= 8 && absZ >= 14 && absZ <= 140) return true;
  if (absX <= 22 && absZ >= 24 && absZ <= 42) return true;
  return false;
}

export function sampleCityDistrictTerrainHeight(x: number, z: number): number {
  const absX = Math.abs(x);
  const absZ = Math.abs(z);
  const micro = (fbm2D(x * 0.045 + 1.9, z * 0.045 - 3.4, 3) - 0.5) * 0.55;
  let h = 1.2 + micro * 0.25;

  // Flat urban asphalt/plaza basin inside |x|,|z| <= 170, gently undulating suburban hills outside
  const cityMask = 1 - smoothstep(145, 225, Math.max(absX, absZ));
  const suburbUndulation = (fbm2D(x * 0.008 - 4.2, z * 0.008 + 7.1, 4) - 0.45) * 7.2;
  h = lerpNumber(1.2 + suburbUndulation + micro, 1.2 + micro * 0.04, cityMask);

  // Outer perimeter forested ridge (255..320m) enclosing 640m map naturally
  const edgeDist = Math.max(absX, absZ);
  const rimBlend = smoothstep(255, 318, edgeDist);
  h += rimBlend * (14.5 + fbm2D(x * 0.03 + 9.2, z * 0.03 + 5.7, 3) * 5.0);

  // East-West Urban Canal along z in [-11.5 .. +11.5]
  if (absX < 285) {
    const canalDist = absZ;
    const canalCarve = 1 - smoothstep(7.2, 12.2, canalDist);
    h = lerpNumber(h, -2.35 + Math.sin(x * 0.22) * 0.08, canalCarve);
  }

  return h;
}

export function sampleCityDistrictWalkableHeight(x: number, z: number): number {
  const ground = sampleCityDistrictTerrainHeight(x, z);
  for (const br of CITY_DISTRICT_BRIDGES) {
    const dx = Math.abs(x - br.x);
    const dz = Math.abs(z - br.z);
    if (dx <= br.halfWidth) {
      if (dz <= br.halfLength) {
        return Math.max(ground, br.deckY);
      }
      if (dz <= br.halfLength + 5.5) {
        const rampT = 1 - (dz - br.halfLength) / 5.5;
        return Math.max(ground, lerpNumber(ground, br.deckY, rampT));
      }
    }
  }
  return ground;
}

export function sampleHighlandVillageTerrainHeight(x: number, z: number): number {
  const macro = (fbm2D(x * 0.0065 - 6.3, z * 0.0065 + 4.8, 4) - 0.44) * 11.0;
  const micro = (fbm2D(x * 0.038 + 2.4, z * 0.038 - 1.9, 3) - 0.5) * 1.1;
  let h = 1.45 + macro + micro;

  // Flatten distinct village compounds smoothly
  const zones: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-110, -95, 30, 52, 1.55], // North Stilt Hamlet
    [22, -18, 28, 48, 1.45],   // Central Brick Bazaar Square
    [128, -72, 26, 46, 2.35],  // East Pagoda / Monastery Terrace (elevated!)
    [105, 95, 30, 52, 1.35],   // South-East Waterfront Village
    [-118, 105, 28, 50, 1.5],  // South-West Timber & Farm Compound
    [98, 155, 32, 54, 1.15],   // Terraced Rice Paddies Basin
  ];
  for (const [zx, zz, rInner, rOuter, targetY] of zones) {
    const w = 1 - smoothstep(rInner, rOuter, Math.hypot(x - zx, z - zz));
    h = lerpNumber(h, targetY + micro * 0.14, w);
  }

  // Rolling highland boundary ridge (248..318m)
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rimBlend = smoothstep(248, 318, edgeDist);
  h += rimBlend * (16.5 + fbm2D(x * 0.028 + 14.1, z * 0.028 + 8.3, 3) * 6.5);

  // Winding River Valley Channel down center
  const riverDist = Math.abs(x - sampleHighlandRiverCenterX(z));
  const bankFactor = 1 - smoothstep(5.5, 13.5, riverDist);
  h = lerpNumber(h, -2.25 + (fbm2D(x * 0.1, z * 0.1, 2) - 0.5) * 0.16, bankFactor);

  return h;
}

export function sampleHighlandVillageWalkableHeight(x: number, z: number): number {
  const ground = sampleHighlandVillageTerrainHeight(x, z);
  for (const bz of HIGHLAND_VILLAGE_BRIDGE_ZS) {
    const bx = sampleHighlandRiverCenterX(bz);
    const dx = Math.abs(x - bx);
    if (Math.abs(z - bz) <= 3.1) {
      if (dx <= 11.2) {
        return Math.max(ground, 1.65);
      }
      if (dx <= 16.2) {
        const rampT = 1 - (dx - 11.2) / 5.0;
        return Math.max(ground, lerpNumber(ground, 1.65, rampT));
      }
    }
  }
  return ground;
}

// ============================================================================
// BORDER BATTLEFIELD (720m x 540m) TERRAIN, HIGHWAY, CHECKPOINT & EXCAVATED TRENCHES
// ============================================================================

export const BORDER_HIGHWAY_POINTS: ReadonlyArray<readonly [number, number]> = [
  [-356, 20],
  [-245, -8],
  [-130, -56],
  [-28, -82],
  [48, -76],
  [145, -52],
  [245, -24],
  [356, -12],
];

export const BORDER_FOREST_TRAILS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [-232, 46],
    [-124, 98],
    [-24, 94],
    [82, 102],
    [186, 78],
    [238, 30],
  ],
  [
    [-196, -86],
    [-112, -142],
    [-26, -148],
    [88, -138],
    [192, -92],
  ],
  [
    [-28, -82],
    [-14, -44],
    [0, -24],
  ],
];

export interface TrenchSegmentSpec {
  readonly id: string;
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly halfWidth: number;
  readonly startDepthScale: number;
  readonly endDepthScale: number;
}

export const BORDER_TRENCH_SEGMENTS: ReadonlyArray<TrenchSegmentSpec> = [
  // Sloped West Entrance Ramp (-52 -> -36 at Z = +8)
  { id: 'ramp_w', ax: -52, az: 8, bx: -36, bz: 8, halfWidth: 2.0, startDepthScale: 0, endDepthScale: 1 },
  // Sloped East Entrance Ramp (+36 -> +52 at Z = +8)
  { id: 'ramp_e', ax: 36, az: 8, bx: 52, bz: 8, halfWidth: 2.0, startDepthScale: 1, endDepthScale: 0 },
  // Sloped North Entrance Ramp (Z = -34 -> -20 at X = 0)
  { id: 'ramp_n', ax: 0, az: -34, bx: 0, bz: -20, halfWidth: 2.0, startDepthScale: 0, endDepthScale: 1 },
  // Sloped South Entrance Ramp (Z = +32 -> +46 at X = 0)
  { id: 'ramp_s', ax: 0, az: 32, bx: 0, bz: 46, halfWidth: 2.0, startDepthScale: 1, endDepthScale: 0 },

  // West Zig-Zag Communication & Firing Line
  { id: 'trench_w_n', ax: -36, az: 8, bx: -36, bz: -20, halfWidth: 1.9, startDepthScale: 1, endDepthScale: 1 },
  { id: 'trench_w_top', ax: -36, az: -20, bx: 36, bz: -20, halfWidth: 1.9, startDepthScale: 1, endDepthScale: 1 },
  { id: 'trench_w_s', ax: -36, az: 8, bx: -36, bz: 32, halfWidth: 1.9, startDepthScale: 1, endDepthScale: 1 },
  { id: 'trench_bot', ax: -36, az: 32, bx: 36, bz: 32, halfWidth: 1.9, startDepthScale: 1, endDepthScale: 1 },

  // East Zig-Zag Communication & Firing Line
  { id: 'trench_e_n', ax: 36, az: 8, bx: 36, bz: -20, halfWidth: 1.9, startDepthScale: 1, endDepthScale: 1 },
  { id: 'trench_e_s', ax: 36, az: 8, bx: 36, bz: 32, halfWidth: 1.9, startDepthScale: 1, endDepthScale: 1 },

  // Inner Cross-Trench Connecting West/East Flanks Through Central Nexus (0, +8)
  { id: 'trench_mid_ew', ax: -36, az: 8, bx: 36, bz: 8, halfWidth: 2.05, startDepthScale: 1, endDepthScale: 1 },
  { id: 'trench_mid_ns', ax: 0, az: -20, bx: 0, bz: 32, halfWidth: 2.05, startDepthScale: 1, endDepthScale: 1 },
];

function pointToSegmentClosest(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { readonly dist: number; readonly t: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return { dist: Math.hypot(wx, wz), t: 0 };
  const t = clampNumber((wx * vx + wz * vz) / lenSq, 0, 1);
  return { dist: Math.hypot(px - (ax + vx * t), pz - (az + vz * t)), t };
}

export function sampleBorderHighwayDistance(x: number, z: number): {
  readonly dist: number;
  readonly halfWidth: number;
} {
  let bestDist = Infinity;
  for (let i = 0; i < BORDER_HIGHWAY_POINTS.length - 1; i++) {
    const [ax, az] = BORDER_HIGHWAY_POINTS[i];
    const [bx, bz] = BORDER_HIGHWAY_POINTS[i + 1];
    const res = pointToSegmentClosest(x, z, ax, az, bx, bz);
    if (res.dist < bestDist) bestDist = res.dist;
  }
  return { dist: bestDist, halfWidth: 5.4 };
}

export function sampleBorderTrailDistance(x: number, z: number): number {
  let bestDist = Infinity;
  for (const trail of BORDER_FOREST_TRAILS) {
    for (let i = 0; i < trail.length - 1; i++) {
      const [ax, az] = trail[i];
      const [bx, bz] = trail[i + 1];
      const res = pointToSegmentClosest(x, z, ax, az, bx, bz);
      if (res.dist < bestDist) bestDist = res.dist;
    }
  }
  return bestDist;
}

/**
 * Computes continuous analytic excavation depth & parapet berm offset for Zone D (Contested Trenches).
 * Returns `{ trenchCutFactor: [0..1], parapetLiftMeters: [0..0.38] }`.
 */
export function sampleBorderTrenchProfile(x: number, z: number): {
  readonly cutDepth: number;
  readonly parapetLift: number;
  readonly isInsideTrench: boolean;
} {
  if (Math.abs(x) > 58 || z < -40 || z > 52) {
    return { cutDepth: 0, parapetLift: 0, isInsideTrench: false };
  }

  let bestCut = 0;
  let bestParapet = 0;

  // Central Sector Nexus Pit around (0, +8)
  const nexusDx = Math.abs(x);
  const nexusDz = Math.abs(z - 8);
  const nexusBoxDist = Math.max(nexusDx - 6.2, nexusDz - 5.2, 0);
  if (nexusBoxDist < 2.2) {
    const pitCut = (1 - smoothstep(0.0, 1.35, nexusBoxDist)) * 1.5;
    if (pitCut > bestCut) bestCut = pitCut;
  }

  for (const seg of BORDER_TRENCH_SEGMENTS) {
    const { dist, t } = pointToSegmentClosest(x, z, seg.ax, seg.az, seg.bx, seg.bz);
    const depthScale = lerpNumber(seg.startDepthScale, seg.endDepthScale, t);
    if (depthScale <= 0.01) continue;

    // Flat floor inside [-halfWidth * 0.85 .. +halfWidth * 0.85], steep earth walls out to halfWidth + 1.05m
    const innerEdge = seg.halfWidth * 0.82;
    const outerEdge = seg.halfWidth + 1.05;
    if (dist < outerEdge) {
      const cut = (1 - smoothstep(innerEdge, outerEdge, dist)) * 1.5 * depthScale;
      if (cut > bestCut) bestCut = cut;
    }

    // Heaped earth parapet berm along trench lips (peaks at ~halfWidth + 1.45m)
    const rimDist = Math.abs(dist - (seg.halfWidth + 1.45));
    if (rimDist < 1.25 && depthScale > 0.72) {
      const lift = (1 - smoothstep(0.0, 1.25, rimDist)) * 0.34 * depthScale;
      if (lift > bestParapet) bestParapet = lift;
    }
  }

  // Parapet must not raise inside the trench floor itself
  const effectiveParapet = bestCut > 0.25 ? 0 : bestParapet;
  return {
    cutDepth: bestCut,
    parapetLift: effectiveParapet,
    isInsideTrench: bestCut > 1.05,
  };
}

/**
 * Deterministic 720m x 540m Border Battlefield heightfield (shared 1:1 between Three.js, Rapier & Colyseus).
 */
export function sampleBorderBattlefieldTerrainHeight(x: number, z: number): number {
  const absX = Math.abs(x);
  const absZ = Math.abs(z);

  const macro = (fbm2D(x * 0.007 + 5.1, z * 0.007 - 3.9, 4) - 0.44) * 11.5;
  const micro = (fbm2D(x * 0.042 - 1.7, z * 0.042 + 6.3, 3) - 0.5) * 0.9;
  let h = 1.65 + macro + micro;

  // Forested Flanking Hills (North Z < -118, South Z > +64) & Sightline-Blocking Central Overlooks
  const northRidge = (1 - smoothstep(32, 95, Math.hypot(x + 95, z + 155))) * 7.8;
  const northEastHill = (1 - smoothstep(28, 86, Math.hypot(x - 108, z + 148))) * 8.4;
  const southForestHill = (1 - smoothstep(34, 96, Math.hypot(x - 8, z - 142))) * 6.8;
  const westShoulder = (1 - smoothstep(18, 52, Math.hypot(x + 125, z + 14))) * 4.4;
  const eastShoulder = (1 - smoothstep(18, 52, Math.hypot(x - 125, z + 14))) * 4.4;
  h += northRidge + northEastHill + southForestHill + westShoulder + eastShoulder;

  // Natural Border Mountain Perimeter (enclosing 720m x 540m arena without box walls)
  const rimX = smoothstep(318, 358, absX);
  const rimZ = smoothstep(228, 268, absZ);
  const rim = Math.max(rimX, rimZ);
  if (rim > 0) {
    h += rim * (18.5 + fbm2D(x * 0.028 + 19.2, z * 0.028 + 11.7, 3) * 7.0);
  }

  // Smooth Compound Grading: West Base (-245, +24), East Base (+245, +12), Border Checkpoint (-28, -82), Weigh Station (+145, -52)
  const westBaseW = 1 - smoothstep(28, 54, Math.hypot(x + 245, z - 24));
  h = lerpNumber(h, 1.8 + micro * 0.08, westBaseW);

  const eastBaseW = 1 - smoothstep(28, 54, Math.hypot(x - 245, z - 12));
  h = lerpNumber(h, 1.85 + micro * 0.08, eastBaseW);

  const checkpointW = 1 - smoothstep(24, 46, Math.hypot(x + 28, z + 82));
  h = lerpNumber(h, 1.55 + micro * 0.05, checkpointW);

  const weighStationW = 1 - smoothstep(18, 38, Math.hypot(x - 145, z + 52));
  h = lerpNumber(h, 1.6 + micro * 0.06, weighStationW);

  // Continuous Paved Highway Grade (gentle crowned roadbed)
  const hwy = sampleBorderHighwayDistance(x, z);
  if (hwy.dist < hwy.halfWidth + 5.5) {
    const roadW = 1 - smoothstep(hwy.halfWidth - 0.5, hwy.halfWidth + 5.5, hwy.dist);
    const roadCrown = 1.55 + 0.08 * (1 - clampNumber(hwy.dist / hwy.halfWidth, 0, 1));
    h = lerpNumber(h, roadCrown, roadW * 0.92);
  }

  // Forest Trails (gently smoothed footpath beds)
  const trailDist = sampleBorderTrailDistance(x, z);
  if (trailDist < 4.5) {
    const trailW = 1 - smoothstep(1.8, 4.5, trailDist);
    h = lerpNumber(h, Math.max(1.2, h * 0.85 + 0.25), trailW * 0.55);
  }

  // Zone D: Central Contested Trench Plateau (graded to 1.80m) + Excavated 1.5m Deep Trenches!
  const trenchPlateauW = 1 - smoothstep(46, 68, Math.hypot(x, z - 8));
  h = lerpNumber(h, 1.8 + micro * 0.08, trenchPlateauW);

  const trench = sampleBorderTrenchProfile(x, z);
  h = h - trench.cutDepth + trench.parapetLift;

  return h;
}

export function sampleBorderBattlefieldWalkableHeight(x: number, z: number): number {
  const terrainY = sampleBorderBattlefieldTerrainHeight(x, z);
  // Central Trench Duckboard Floor keeps minimum clean 0.36m timber walking plane inside trench channels
  const trench = sampleBorderTrenchProfile(x, z);
  if (trench.cutDepth > 1.15) {
    return Math.max(terrainY, 0.36);
  }
  return terrainY;
}

export function getMapSize(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.sizeMeters ?? TERRAIN_SIZE;
}

export function getMapSizeX(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.sizeMetersX ?? getMapSize(mapId);
}

export function getMapSizeZ(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.sizeMetersZ ?? getMapSize(mapId);
}

export function getMapSegments(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.segments ?? TERRAIN_SEGMENTS;
}

export function getMapBoundsHalf(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.boundsHalfExtent ?? 162;
}

export function getMapBoundsHalfX(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.boundsHalfX ?? getMapBoundsHalf(mapId);
}

export function getMapBoundsHalfZ(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.boundsHalfZ ?? getMapBoundsHalf(mapId);
}

interface HiResBagoHeightfield {
  readonly heights: Float32Array;
  readonly cols: number;
  readonly rows: number;
  readonly minX: number;
  readonly minZ: number;
  readonly cellSizeM: number;
}

let bagoEastHiResWalkable: HiResBagoHeightfield | null = null;

/**
 * Registers the exact 4m-resolution `terrain/walkable_surface.f32` grid (including exact road & bridge
 * deck elevations) in the browser client so vehicles, players, and traffic sit 100% flush on asphalt.
 */
export function setBagoEastHiResHeightfield(
  heights: Float32Array,
  cols: number,
  rows: number,
  minX: number,
  minZ: number,
  cellSizeM: number
): void {
  if (heights.length < cols * rows || cols < 2 || rows < 2 || cellSizeM <= 0) return;
  bagoEastHiResWalkable = { heights, cols, rows, minX, minZ, cellSizeM };
}

export function clearBagoEastHiResHeightfield(): void {
  bagoEastHiResWalkable = null;
}

export function sampleBagoEastTerrainHeight(x: number, z: number): number {
  if (bagoEastHiResWalkable) {
    const hi = bagoEastHiResWalkable;
    const fx = clampNumber((x - hi.minX) / hi.cellSizeM, 0, hi.cols - 1.0001);
    const fz = clampNumber((z - hi.minZ) / hi.cellSizeM, 0, hi.rows - 1.0001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const row0 = iz * hi.cols + ix;
    const row1 = (iz + 1) * hi.cols + ix;
    const h00 = hi.heights[row0] ?? 0;
    const h10 = hi.heights[row0 + 1] ?? h00;
    const h01 = hi.heights[row1] ?? h00;
    const h11 = hi.heights[row1 + 1] ?? h00;
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  const hf = BAGO_EAST_V1_SERVER_BUNDLE.heightfield;
  const fx = clampNumber((x - hf.minX) / hf.cellSizeM, 0, hf.cols - 1.0001);
  const fz = clampNumber((z - hf.minZ) / hf.cellSizeM, 0, hf.rows - 1.0001);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const row0 = iz * hf.cols + ix;
  const row1 = (iz + 1) * hf.cols + ix;
  const h00 = (hf.heightsCm[row0] ?? 0) * 0.01;
  const h10 = (hf.heightsCm[row0 + 1] ?? hf.heightsCm[row0] ?? 0) * 0.01;
  const h01 = (hf.heightsCm[row1] ?? hf.heightsCm[row0] ?? 0) * 0.01;
  const h11 = (hf.heightsCm[row1 + 1] ?? hf.heightsCm[row0] ?? 0) * 0.01;
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}

export function sampleBagoEastWalkableHeight(x: number, z: number): number {
  const h = sampleBagoEastTerrainHeight(x, z);
  const waterY = BAGO_EAST_V1_SERVER_BUNDLE.heightfield.waterSurfaceY;
  // Keep Bago River Trunk Bridge corridor walkable at deck elevation when crossing water
  if (x >= -1040 && x <= -840 && Math.abs(z - 184) <= 14) {
    return Math.max(h, waterY + 2.95);
  }
  return Math.max(h, waterY - 0.15);
}

export function sampleMapTerrainHeight(mapId: MultiplayerMapId, x: number, z: number): number {
  if (mapId === 'bago_east') return sampleBagoEastTerrainHeight(x, z);
  if (mapId === 'border_battlefield') return sampleBorderBattlefieldTerrainHeight(x, z);
  if (mapId === 'city_district') return sampleCityDistrictTerrainHeight(x, z);
  if (mapId === 'highland_village') return sampleHighlandVillageTerrainHeight(x, z);
  return sampleTerrainHeight(x, z);
}

export function sampleMapWalkableHeight(mapId: MultiplayerMapId, x: number, z: number): number {
  if (mapId === 'bago_east') return sampleBagoEastWalkableHeight(x, z);
  if (mapId === 'border_battlefield') return sampleBorderBattlefieldWalkableHeight(x, z);
  if (mapId === 'city_district') return sampleCityDistrictWalkableHeight(x, z);
  if (mapId === 'highland_village') return sampleHighlandVillageWalkableHeight(x, z);
  return sampleWalkableSurfaceHeight(x, z);
}

export function sampleMapRegionName(mapId: MultiplayerMapId, x: number, z: number): string {
  if (mapId === 'bago_east') {
    for (const lm of BAGO_EAST_V1_SERVER_BUNDLE.landmarks) {
      if (Math.hypot(x - lm.pos[0], z - lm.pos[2]) < 110) {
        return lm.name.toUpperCase();
      }
    }
    if (x < -860) return 'BAGO RIVER WATERFRONT';
    if (z < -340) return 'BAGO HISTORIC MOAT QUARTER';
    if (z > 340) return 'LAKE PYAR KAN & PALACE QUARTER';
    if (x > 460) return 'SHWEMAWDAW PAGODA PRECINCT';
    return 'EASTERN BAGO URBAN CORE';
  }
  if (mapId === 'border_battlefield') {
    if (Math.hypot(x + 28, z + 82) < 42) return 'BORDER CHECKPOINT';
    if (Math.hypot(x, z - 8) < 56) {
      return sampleBorderTrenchProfile(x, z).isInsideTrench
        ? 'CONTESTED TRENCHES (IN TRENCH)'
        : 'CONTESTED TRENCH SECTOR';
    }
    if (Math.hypot(x + 245, z - 24) < 44) return 'TATMADAW BORDER FOB';
    if (Math.hypot(x - 245, z - 12) < 44) return 'EAO FRONTIER OUTPOST';
    if (Math.hypot(x - 145, z + 52) < 34) return 'HIGHWAY WEIGH STATION';
    const hwy = sampleBorderHighwayDistance(x, z);
    if (hwy.dist < hwy.halfWidth + 4.0) return 'BORDER HIGHWAY CORRIDOR';
    if (z > 62) return 'SOUTH FOREST FLANK';
    if (z < -105) return 'NORTH FOREST RIDGE';
    return 'BORDER NEUTRAL ZONE';
  }
  if (mapId === 'city_district') {
    if (Math.abs(z) < 15) {
      for (const br of CITY_DISTRICT_BRIDGES) {
        if (Math.abs(x - br.x) <= br.halfWidth + 3) return 'CANAL BRIDGE CROSSING';
      }
      return 'CENTRAL URBAN CANAL';
    }
    if (Math.abs(x) > 155) return x < 0 ? 'WEST TIMBER SUBURB' : 'EAST GARDEN VILLAGE';
    if (z < -70) return Math.abs(x) < 42 ? 'MUNICIPAL TOWER PLAZA' : 'NORTH DOWNTOWN BLOCKS';
    if (z > 70) return Math.abs(x) < 42 ? 'UNION BAZAAR PAVILION' : 'SOUTH FREIGHT & SHOPHOUSES';
    return 'DOWNTOWN URBAN BOULEVARD';
  }
  if (mapId === 'highland_village') {
    if (Math.abs(x - sampleHighlandRiverCenterX(z)) < 14) {
      for (const bz of HIGHLAND_VILLAGE_BRIDGE_ZS) {
        if (Math.abs(z - bz) < 10) return 'BAMBOO VILLAGE BRIDGE';
      }
      return 'HIGHLAND TRIBUTARY STREAM';
    }
    if (Math.hypot(x - 128, z + 72) < 42) return 'MONASTERY BRICK COURTYARD';
    if (Math.hypot(x - 22, z + 18) < 40) return 'CENTRAL BRICK BAZAAR';
    if (Math.hypot(x + 110, z + 95) < 46) return 'NORTH STILT HAMLET';
    if (Math.hypot(x - 105, z - 95) < 48) return 'SOUTH WATERFRONT VILLAGE';
    if (Math.hypot(x + 118, z - 105) < 46) return 'FARM & TIMBER COMPOUND';
    if (Math.hypot(x - 98, z - 155) < 48) return 'TERRACED RICE PADDIES';
    return 'SHAN HIGHLAND MEADOWS';
  }
  return sampleRegionName(x, z);
}
