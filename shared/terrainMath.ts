import { MULTIPLAYER_MAP_SPECS, type MultiplayerMapId } from './multiplayerTypes.js';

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

export function getMapSize(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.sizeMeters ?? TERRAIN_SIZE;
}

export function getMapSegments(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.segments ?? TERRAIN_SEGMENTS;
}

export function getMapBoundsHalf(mapId: MultiplayerMapId): number {
  return MULTIPLAYER_MAP_SPECS[mapId]?.boundsHalfExtent ?? 162;
}

export function sampleMapTerrainHeight(mapId: MultiplayerMapId, x: number, z: number): number {
  if (mapId === 'city_district') return sampleCityDistrictTerrainHeight(x, z);
  if (mapId === 'highland_village') return sampleHighlandVillageTerrainHeight(x, z);
  return sampleTerrainHeight(x, z);
}

export function sampleMapWalkableHeight(mapId: MultiplayerMapId, x: number, z: number): number {
  if (mapId === 'city_district') return sampleCityDistrictWalkableHeight(x, z);
  if (mapId === 'highland_village') return sampleHighlandVillageWalkableHeight(x, z);
  return sampleWalkableSurfaceHeight(x, z);
}

export function sampleMapRegionName(mapId: MultiplayerMapId, x: number, z: number): string {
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
