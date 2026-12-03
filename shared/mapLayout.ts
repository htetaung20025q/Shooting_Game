import {
  BORDER_HIGHWAY_POINTS,
  CITY_DISTRICT_BRIDGES,
  HIGHLAND_VILLAGE_BRIDGE_ZS,
  LANDMARKS,
  sampleBagoEastWalkableHeight,
  sampleBorderBattlefieldTerrainHeight,
  sampleBorderBattlefieldWalkableHeight,
  sampleCityDistrictTerrainHeight,
  sampleCityDistrictWalkableHeight,
  sampleHighlandRiverCenterX,
  sampleHighlandVillageTerrainHeight,
  sampleHighlandVillageWalkableHeight,
  sampleRiverCenterX,
  sampleTerrainHeight,
  sampleWalkableSurfaceHeight,
} from './terrainMath.js';
import type { MultiplayerMapId, SharedVehicleTypeId, TeamSide } from './multiplayerTypes.js';
import type { GisServerMapBundle } from './gisMapRegistry.js';
import { BAGO_EAST_V1_SERVER_BUNDLE } from './generated/bagoEastServerData.js';

export function getBagoEastServerBundle(): GisServerMapBundle {
  return BAGO_EAST_V1_SERVER_BUNDLE;
}

/**
 * Verified zero-OSM-road, zero-building, zero-water flat off-road military parcels inside Eastern Bago (`bago_east`):
 *  - Large Walled Myanmar Army Military Compound (104m x 78m): center (290, -370) — 0.49m terrain slope, 6.9m off road edge
 *  - Small Compact EAO Forward Outpost (34m x 26m): center (570, -130) — 0.30m terrain slope, 15.4m off road edge
 * Distance between bases: ~368.8m across Eastern Bago avenues (100% off-road dedicated areas).
 */
export const BAGO_EAST_BASES = {
  TATMADAW_COMPOUND: {
    centerX: 290,
    centerZ: -370,
    halfX: 52, // 104m wide walled compound
    halfZ: 39, // 78m deep walled compound
    gateHalfWidth: 8.5, // 17m wide fortified main gate for trucks & armor
  },
  EAO_OUTPOST: {
    centerX: 570,
    centerZ: -130,
    halfX: 17, // 34m compact guerrilla outpost
    halfZ: 13, // 26m deep
  },
} as const;

let cachedBagoEastMilitaryBlueprint: SharedArenaBlueprint | null = null;

/**
 * Shared 1:1 blueprint for Eastern Bago's asymmetric bases:
 *  1) Large fortified walled Myanmar Army compound (perimeter walls, gatehouse arch, 4 watchtowers,
 *     HQ hall, 2 long barracks, parade courtyard, helipad, bunkers & motor pool)
 *  2) Compact small-scale EAO forward outpost (low sandbag/timber barricades, 2 tents, 1 watch-post)
 */
export function buildBagoEastMilitaryBlueprint(): SharedArenaBlueprint {
  if (cachedBagoEastMilitaryBlueprint) return cachedBagoEastMilitaryBlueprint;

  const blocks: BlueprintBoxSpec[] = [];
  const props: BlueprintPropSpec[] = [];
  let seq = 0;

  const yG = (x: number, z: number): number => sampleBagoEastWalkableHeight(x, z);

  const pushBox = (
    x: number,
    yCenter: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    surface: BlueprintSurface,
    serverSurfaceType: ServerSurfaceType,
    rotY = 0,
    tintHex?: number
  ): void => {
    blocks.push({
      id: `bago_mil_blk_${++seq}`,
      pos: [x, yCenter, z],
      size: [sx, sy, sz],
      rotY,
      surface,
      serverSurfaceType,
      ...(tintHex !== undefined ? { tintHex } : {}),
    });
  };

  const pushProp = (
    modelPath: string,
    x: number,
    z: number,
    rotY: number,
    colliderHalfExtents: readonly [number, number, number],
    colliderCenterOffset: readonly [number, number, number],
    serverSurfaceType: ServerSurfaceType,
    destructible?: BlueprintPropSpec['destructible']
  ): void => {
    props.push({
      id: `bago_mil_prop_${++seq}`,
      modelPath,
      pos: [x, yG(x, z), z],
      rotY,
      colliderHalfExtents,
      colliderCenterOffset,
      serverSurfaceType,
      ...(destructible ? { destructible } : {}),
    });
  };

  // ============================================================================
  // 1. LARGE WALLED MYANMAR ARMY COMPOUND (104m x 78m @ -250, -260)
  // ============================================================================
  const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
  const cx = tc.centerX;
  const cz = tc.centerZ;
  const hx = tc.halfX;
  const hz = tc.halfZ;
  const wallH = 3.4;
  const wallT = 0.65;
  const baseY = yG(cx, cz);

  // Flat concrete parade/courtyard pad & motor pool apron
  pushBox(cx, baseY - 0.14, cz, hx * 2 - 2.0, 0.32, hz * 2 - 2.0, 'concrete', 'concrete', 0, 0x9b968a);

  // North Perimeter Wall (segmented to hug gentle DEM slope cleanly)
  for (let s = 0; s < 4; s++) {
    const segLen = (hx * 2) / 4;
    const wx = cx - hx + segLen * (s + 0.5);
    const wy = yG(wx, cz - hz);
    pushBox(wx, wy + wallH * 0.5, cz - hz, segLen + 0.2, wallH, wallT, 'brick', 'concrete', 0, 0x9b8e78);
    // Concrete coping & top security rail
    pushBox(wx, wy + wallH + 0.18, cz - hz, segLen + 0.2, 0.24, wallT + 0.2, 'concrete', 'concrete', 0, 0x6f6c64);
  }

  // West Perimeter Wall (continuous 78m)
  for (let s = 0; s < 3; s++) {
    const segLen = (hz * 2) / 3;
    const wz = cz - hz + segLen * (s + 0.5);
    const wy = yG(cx - hx, wz);
    pushBox(cx - hx, wy + wallH * 0.5, wz, wallT, wallH, segLen + 0.2, 'brick', 'concrete', 0, 0x9b8e78);
    pushBox(cx - hx, wy + wallH + 0.18, wz, wallT + 0.2, 0.24, segLen + 0.2, 'concrete', 'concrete', 0, 0x6f6c64);
  }

  // East Perimeter Wall (with 12m side tactical exit gate for vehicles/infantry)
  const eastTopLen = 33;
  const eastBotLen = 33;
  const eastTopZ = cz - hz + eastTopLen * 0.5;
  const eastBotZ = cz + hz - eastBotLen * 0.5;
  pushBox(cx + hx, yG(cx + hx, eastTopZ) + wallH * 0.5, eastTopZ, wallT, wallH, eastTopLen, 'brick', 'concrete', 0, 0x9b8e78);
  pushBox(cx + hx, yG(cx + hx, eastBotZ) + wallH * 0.5, eastBotZ, wallT, wallH, eastBotLen, 'brick', 'concrete', 0, 0x9b8e78);

  // South Perimeter Wall with Wide 17m Fortified Main Gatehouse facing Central Eastern Bago
  const southSegLen = hx - tc.gateHalfWidth; // 43.5m each side
  const southLeftX = cx - hx + southSegLen * 0.5;
  const southRightX = cx + hx - southSegLen * 0.5;
  const southZ = cz + hz;
  pushBox(southLeftX, yG(southLeftX, southZ) + wallH * 0.5, southZ, southSegLen, wallH, wallT, 'brick', 'concrete', 0, 0x9b8e78);
  pushBox(southRightX, yG(southRightX, southZ) + wallH * 0.5, southZ, southSegLen, wallH, wallT, 'brick', 'concrete', 0, 0x9b8e78);

  // Fortified Main Gate Pillars, Overhead Gate Archway (5.8m clearance) & Twin Sentry Booths
  const gateY = yG(cx, southZ);
  pushBox(cx - tc.gateHalfWidth - 0.8, gateY + 3.2, southZ, 1.8, 6.4, 1.8, 'concrete', 'concrete', 0, 0x4c5a3f);
  pushBox(cx + tc.gateHalfWidth + 0.8, gateY + 3.2, southZ, 1.8, 6.4, 1.8, 'concrete', 'concrete', 0, 0x4c5a3f);
  pushBox(cx, gateY + 6.1, southZ, tc.gateHalfWidth * 2 + 3.4, 1.25, 1.5, 'concrete', 'concrete', 0, 0x3b4a32);
  // Twin sentry guardhouses flanking the main gate
  pushBox(cx - tc.gateHalfWidth - 3.6, gateY + 1.65, southZ - 2.6, 3.8, 3.3, 3.6, 'concrete', 'concrete', 0, 0x8d8876);
  pushBox(cx + tc.gateHalfWidth + 3.6, gateY + 1.65, southZ - 2.6, 3.8, 3.3, 3.6, 'concrete', 'concrete', 0, 0x8d8876);

  // 4 Corner Perimeter Watchtowers
  pushProp('/assets/models/watchtower.glb', cx - hx + 4.5, cz - hz + 4.5, Math.PI * 0.25, [1.8, 3.2, 1.8], [0, 3.2, 0], 'wood');
  pushProp('/assets/models/watchtower.glb', cx + hx - 4.5, cz - hz + 4.5, -Math.PI * 0.25, [1.8, 3.2, 1.8], [0, 3.2, 0], 'wood');
  pushProp('/assets/models/watchtower.glb', cx - hx + 4.5, cz + hz - 4.5, Math.PI * 0.75, [1.8, 3.2, 1.8], [0, 3.2, 0], 'wood');
  pushProp('/assets/models/watchtower.glb', cx + hx - 4.5, cz + hz - 4.5, -Math.PI * 0.75, [1.8, 3.2, 1.8], [0, 3.2, 0], 'wood');

  // Battalion Command HQ Building (North-Center inside compound, 26m x 12m x 7.4m)
  const hqX = cx;
  const hqZ = cz - 23;
  const hqY = yG(hqX, hqZ);
  pushBox(hqX, hqY + 3.5, hqZ, 26.0, 7.0, 12.0, 'concrete', 'concrete', 0, 0xc7bea4);
  pushBox(hqX, hqY + 7.4, hqZ, 27.2, 0.9, 13.2, 'corrugated', 'metal', 0, 0x3b5241);

  // Two Long Infantry Barracks (West Wing & East Wing)
  const barW_X = cx - 34;
  const barW_Z = cz - 4;
  const barW_Y = yG(barW_X, barW_Z);
  pushBox(barW_X, barW_Y + 2.3, barW_Z, 11.0, 4.6, 28.0, 'concrete', 'concrete', 0, 0xbdb49a);
  pushBox(barW_X, barW_Y + 4.9, barW_Z, 12.0, 0.65, 29.0, 'corrugated', 'metal', 0, 0x5c362a);

  const barE_X = cx + 34;
  const barE_Z = cz - 14;
  const barE_Y = yG(barE_X, barE_Z);
  pushBox(barE_X, barE_Y + 2.3, barE_Z, 11.0, 4.6, 24.0, 'concrete', 'concrete', 0, 0xbdb49a);
  pushBox(barE_X, barE_Y + 4.9, barE_Z, 12.0, 0.65, 25.0, 'corrugated', 'metal', 0, 0x5c362a);

  // Concrete Helipad Apron (SW interior quadrant)
  const heliX = cx - 32;
  const heliZ = cz + 22;
  pushBox(heliX, yG(heliX, heliZ) + 0.08, heliZ, 18.0, 0.22, 18.0, 'asphalt', 'concrete', 0, 0x3a3e40);

  // Compound Props: Flagpole, Military Tents, Shipping Containers, Sandbag Bunkers & Jersey Barriers
  pushProp('/assets/models/flagpole_myanmar.glb', cx, cz - 6, 0, [0.4, 3.5, 0.4], [0, 3.5, 0], 'metal');
  pushProp('/assets/models/military_tent.glb', cx + 22, cz + 18, 0, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  pushProp('/assets/models/military_tent.glb', cx + 32, cz + 18, 0, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  pushProp('/assets/models/shipping_container.glb', cx - 18, cz - 26, Math.PI * 0.5, [1.25, 1.32, 3.05], [0, 1.32, 0], 'metal');
  pushProp('/assets/models/shipping_container.glb', cx + 20, cz - 26, Math.PI * 0.5, [1.25, 1.32, 3.05], [0, 1.32, 0], 'metal');
  pushProp('/assets/models/sandbag_bunker.glb', cx - 13, southZ + 4.5, 0, [2.1, 0.75, 1.05], [0, 0.75, 0], 'dirt');
  pushProp('/assets/models/sandbag_bunker.glb', cx + 13, southZ + 4.5, 0, [2.1, 0.75, 1.05], [0, 0.75, 0], 'dirt');
  pushProp('/assets/models/jersey_barrier.glb', cx - 9.5, southZ + 6.5, 0.25, [1.5, 0.55, 0.42], [0, 0.55, 0], 'concrete');
  pushProp('/assets/models/jersey_barrier.glb', cx + 9.5, southZ + 6.5, -0.25, [1.5, 0.55, 0.42], [0, 0.55, 0], 'concrete');

  // ============================================================================
  // 2. SMALL COMPACT EAO FORWARD OUTPOST (34m x 26m @ -80, +20 — 328m away!)
  // ============================================================================
  const eo = BAGO_EAST_BASES.EAO_OUTPOST;
  const ex = eo.centerX;
  const ez = eo.centerZ;
  const ehx = eo.halfX;
  const ehz = eo.halfZ;
  const barH = 1.25; // Low agile sandbag/timber cover wall (modest small guerrilla outpost)

  // Low segmented perimeter timber/sandbag barricades with open tactical flanks
  pushBox(ex - 9, yG(ex - 9, ez - ehz) + barH * 0.5, ez - ehz, 12.0, barH, 0.55, 'timber', 'wood', 0, 0x6f593f);
  pushBox(ex + 9, yG(ex + 9, ez - ehz) + barH * 0.5, ez - ehz, 12.0, barH, 0.55, 'timber', 'wood', 0, 0x6f593f);
  pushBox(ex - ehx, yG(ex - ehx, ez) + barH * 0.5, ez, 0.55, barH, 16.0, 'timber', 'wood', 0, 0x6f593f);
  pushBox(ex + ehx, yG(ex + ehx, ez) + barH * 0.5, ez, 0.55, barH, 16.0, 'timber', 'wood', 0, 0x6f593f);
  pushBox(ex, yG(ex, ez + ehz) + barH * 0.5, ez + ehz, 22.0, barH, 0.55, 'timber', 'wood', 0, 0x6f593f);

  // Small EAO Camp Props: 2 Field Tents, 1 Timber Lookout Post, Sandbag Bunker, Crates & EAO Flag
  pushProp('/assets/models/flagpole_eao.glb', ex, ez, 0, [0.4, 3.5, 0.4], [0, 3.5, 0], 'metal');
  pushProp('/assets/models/military_tent.glb', ex - 8.5, ez + 5.5, 0.15, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  pushProp('/assets/models/military_tent.glb', ex + 8.5, ez + 5.5, -0.15, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  pushProp('/assets/models/watchtower.glb', ex + 11.5, ez - 7.5, -Math.PI * 0.75, [1.8, 3.2, 1.8], [0, 3.2, 0], 'wood');
  pushProp('/assets/models/sandbag_bunker.glb', ex - 5.5, ez - 9.5, Math.PI, [2.1, 0.75, 1.05], [0, 0.75, 0], 'dirt');
  pushProp('/assets/models/destructible_crate.glb', ex - 2.5, ez + 6.5, 0.3, [0.75, 0.65, 0.75], [0, 0.65, 0], 'wood', { hp: 85, explosive: false });
  pushProp('/assets/models/destructible_crate.glb', ex + 3.0, ez + 6.0, -0.2, [0.75, 0.65, 0.75], [0, 0.65, 0], 'wood', { hp: 85, explosive: false });

  cachedBagoEastMilitaryBlueprint = { blocks, props };
  return cachedBagoEastMilitaryBlueprint;
}

export type ServerSurfaceType = 'concrete' | 'metal' | 'dirt' | 'wood';

export type BlueprintSurface =
  | 'concrete'
  | 'brick'
  | 'corrugated'
  | 'timber'
  | 'asphalt'
  | 'laterite'
  | 'gunmetal'
  | 'forest_floor'
  | 'glass'
  | 'water';

export interface BlueprintBoxSpec {
  readonly id: string;
  readonly pos: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly rotY: number;
  readonly surface: BlueprintSurface;
  readonly serverSurfaceType: ServerSurfaceType;
  readonly tintHex?: number;
  readonly castShadow?: boolean;
  readonly invisible?: boolean;
}

export interface BlueprintPropSpec {
  readonly id: string;
  readonly modelPath: string;
  readonly pos: readonly [number, number, number];
  readonly rotY: number;
  readonly colliderHalfExtents: readonly [number, number, number];
  readonly colliderCenterOffset: readonly [number, number, number];
  readonly serverSurfaceType: ServerSurfaceType;
  readonly destructible?: {
    readonly hp: number;
    readonly explosive: boolean;
    readonly explosionRadius?: number;
    readonly explosionDamage?: number;
  };
}

export interface SharedArenaBlueprint {
  readonly blocks: readonly BlueprintBoxSpec[];
  readonly props: readonly BlueprintPropSpec[];
}

export interface ColliderBoxSpec {
  readonly id: string;
  readonly pos: readonly [number, number, number];
  readonly halfExtents: readonly [number, number, number];
  readonly rotY: number;
  readonly surfaceType: ServerSurfaceType;
}

export interface MultiplayerSpawnSpec {
  readonly team: TeamSide;
  readonly pos: readonly [number, number, number];
  readonly yaw: number;
}

/**
 * Full 1:1 deterministic oriented-box world colliders matching SectorZeroMap (Bago Yoma Mission Battlefield)
 * for server-authoritative movement clamping, cover occlusion, and zero client-server collision desync.
 */
export function buildSectorZeroServerColliders(): readonly ColliderBoxSpec[] {
  const colliders: ColliderBoxSpec[] = [];
  let seq = 0;

  const pushBox = (
    pos: readonly [number, number, number],
    size: readonly [number, number, number],
    surfaceType: 'concrete' | 'metal' | 'dirt',
    rotY = 0
  ): void => {
    colliders.push({
      id: `srv_blk_${++seq}`,
      pos,
      halfExtents: [size[0] * 0.5, size[1] * 0.5, size[2] * 0.5],
      rotY,
      surfaceType,
    });
  };

  const pushPropCollider = (
    x: number,
    z: number,
    rotY: number,
    halfExtents: readonly [number, number, number],
    centerOffset: readonly [number, number, number],
    surfaceType: 'concrete' | 'metal' | 'dirt'
  ): void => {
    const gy = sampleTerrainHeight(x, z);
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const ox = centerOffset[0] * cos + centerOffset[2] * sin;
    const oz = -centerOffset[0] * sin + centerOffset[2] * cos;
    colliders.push({
      id: `srv_prop_${++seq}`,
      pos: [x + ox, gy + centerOffset[1], z + oz],
      halfExtents,
      rotY,
      surfaceType,
    });
  };

  // ==========================================================================
  // 1. Two Walkable Wooden River Bridges & Guardrails
  // ==========================================================================
  const sBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
  const nBridgeX = sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z);

  for (const bridgeZ of [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]) {
    const bx = sampleRiverCenterX(bridgeZ);
    colliders.push({
      id: `srv_bridge_${bridgeZ}`,
      pos: [bx, 0.52, bridgeZ],
      halfExtents: [8.6, 0.22, 2.2],
      rotY: 0,
      surfaceType: 'dirt',
    });
    pushBox([bx, 1.08, bridgeZ - 2.08], [17.2, 0.72, 0.16], 'dirt');
    pushBox([bx, 1.08, bridgeZ + 2.08], [17.2, 0.72, 0.16], 'dirt');
  }

  // ==========================================================================
  // 2. Rural Myanmar Teak-Stilt Village (West Valley)
  // ==========================================================================
  const [vx, vz] = LANDMARKS.VILLAGE_CENTER;
  const stiltHouseSpots: ReadonlyArray<readonly [number, number, number]> = [
    [vx - 12, vz - 11, 0.08],
    [vx + 11, vz - 12, -0.14],
    [vx - 14, vz + 8, 0.22],
    [vx + 12, vz + 9, -0.08],
    [vx - 2, vz + 19, 1.56],
    [vx - 3, vz - 21, -1.52],
  ];
  for (const [hx, hz, rot] of stiltHouseSpots) {
    pushPropCollider(hx, hz, rot, [3.1, 1.45, 2.6], [0, 2.85, 0], 'dirt');
  }
  pushPropCollider(vx - 1, vz - 1, 0.4, [0.95, 1.1, 0.95], [0, 1.1, 0], 'concrete');

  // Village Perimeter Post-and-Rail Fences
  const addFenceCollider = (x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const rotY = -Math.atan2(dz, dx);
    const midX = (x0 + x1) * 0.5;
    const midZ = (z0 + z1) * 0.5;
    const fy = sampleTerrainHeight(midX, midZ);
    pushBox([midX, fy + 0.58, midZ], [len, 1.16, 0.18], 'dirt', rotY);
  };
  addFenceCollider(vx - 24, vz - 13, vx - 24, vz + 5);
  addFenceCollider(vx - 24, vz + 10, vx - 24, vz + 22);
  addFenceCollider(vx - 21, vz + 26, vx - 3, vz + 26);
  addFenceCollider(vx + 6, vz - 24, vx + 22, vz - 24);

  // ==========================================================================
  // 3. Fortified Military Forward Camp (East Clearing)
  // ==========================================================================
  const [cx, cz] = LANDMARKS.MILITARY_CAMP_CENTER;
  const cFloor = sampleTerrainHeight(cx, cz);

  // 4 Olive Military Canvas Tents
  pushPropCollider(cx - 10, cz - 11, 0.05, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  pushPropCollider(cx + 8, cz - 11, -0.04, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  pushPropCollider(cx + 14, cz + 4, 1.57, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  pushPropCollider(cx + 14, cz + 14, 1.57, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');

  // Walkable Sniper Watchtower Deck + 11 Stepped Ramp Stairs + Sniper Parapet Cover
  const twX = cx - 14;
  const twZ = cz + 11;
  const twBaseY = sampleTerrainHeight(twX, twZ);
  colliders.push({
    id: 'srv_watchtower_deck',
    pos: [twX, twBaseY + 4.15, twZ],
    halfExtents: [1.9, 0.2, 1.9],
    rotY: 0,
    surfaceType: 'dirt',
  });
  for (let s = 0; s < 11; s++) {
    const stepH = 0.38 * (s + 1);
    pushBox([twX, twBaseY + stepH - 0.16, twZ + 4.8 - s * 0.42], [1.5, 0.22, 0.48], 'dirt');
  }
  pushBox([twX - 1.85, twBaseY + 4.58, twZ], [0.16, 0.62, 3.65], 'dirt');
  pushBox([twX + 1.85, twBaseY + 4.58, twZ], [0.16, 0.62, 3.65], 'dirt');
  pushBox([twX, twBaseY + 4.58, twZ - 1.85], [3.65, 0.62, 0.16], 'dirt');

  // Command Barracks Building (Enterable Concrete & Corrugated Steel HQ)
  const bZ = cz + 15;
  pushBox([cx, cFloor + 0.18, bZ], [16.6, 0.36, 9.6], 'concrete');
  pushBox([cx, cFloor + 2.02, bZ + 4.35], [16.0, 3.35, 0.42], 'concrete');
  for (const sideSign of [-1, 1]) {
    const wx = cx + sideSign * 7.82;
    pushBox([wx, cFloor + 1.05, bZ], [0.42, 1.42, 8.6], 'concrete');
    pushBox([wx, cFloor + 3.22, bZ], [0.42, 0.95, 8.6], 'concrete');
    pushBox([wx, cFloor + 2.25, bZ - 3.35], [0.44, 1.08, 1.9], 'concrete');
    pushBox([wx, cFloor + 2.25, bZ], [0.44, 1.08, 1.8], 'concrete');
    pushBox([wx, cFloor + 2.25, bZ + 3.35], [0.44, 1.08, 1.9], 'concrete');
    const fx = cx + sideSign * 4.95;
    pushBox([fx, cFloor + 1.05, bZ - 4.35], [6.1, 1.42, 0.42], 'concrete');
    pushBox([fx, cFloor + 3.22, bZ - 4.35], [6.1, 0.95, 0.42], 'concrete');
    pushBox([cx + sideSign * 7.15, cFloor + 2.25, bZ - 4.35], [1.7, 1.08, 0.44], 'concrete');
    pushBox([cx + sideSign * 2.75, cFloor + 2.25, bZ - 4.35], [1.7, 1.08, 0.44], 'concrete');
  }
  pushBox([cx, cFloor + 3.32, bZ - 4.35], [3.8, 0.78, 0.44], 'concrete');
  pushBox([cx, cFloor + 3.82, bZ], [17.4, 0.24, 10.6], 'metal');

  // Motor Pool Vehicles & Shipping Containers
  pushPropCollider(cx - 2, cz + 1, -0.45, [1.35, 1.18, 3.25], [0, 1.18, 0], 'metal');
  pushPropCollider(cx - 18, cz - 2, 0.32, [1.28, 1.45, 3.15], [0, 1.45, 0], 'metal');
  pushPropCollider(cx + 3, cz - 22, -1.25, [1.28, 1.45, 3.15], [0, 1.45, 0], 'metal');
  pushPropCollider(cx + 19, cz - 7, 0.15, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  pushPropCollider(cx - 21, cz - 14, -0.2, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  pushPropCollider(-18, 25, 1.32, [1.35, 1.18, 3.25], [0, 1.18, 0], 'metal');

  // ==========================================================================
  // 4. Ancient Mossy Brick Jungle Temple Ruins (Central-South Clearing)
  // ==========================================================================
  const [rx, rz] = LANDMARKS.RUINS_CENTER;
  const rFloor = sampleTerrainHeight(rx, rz);
  pushBox([rx, rFloor + 0.16, rz], [18.8, 0.32, 18.8], 'concrete');
  pushBox([rx, rFloor + 0.36, rz], [15.6, 0.16, 15.6], 'concrete');
  pushBox([rx - 8.6, rFloor + 1.6, rz - 4.0], [0.78, 3.2, 8.8], 'concrete');
  pushBox([rx + 8.6, rFloor + 1.3, rz + 3.5], [0.78, 2.6, 9.6], 'concrete');
  pushBox([rx - 3.0, rFloor + 1.9, rz - 8.6], [9.4, 3.8, 0.78], 'concrete');
  pushBox([rx + 3.5, rFloor + 0.9, rz + 8.6], [8.4, 1.8, 0.78], 'concrete');
  const ruinPillars: ReadonlyArray<readonly [number, number, number]> = [
    [rx - 8.6, rz - 8.6, 4.4],
    [rx - 8.6, rz + 0.6, 3.6],
    [rx + 2.0, rz - 8.6, 4.1],
    [rx + 8.6, rz - 1.6, 3.4],
    [rx + 8.6, rz + 8.6, 2.8],
    [rx - 3.8, rz + 8.6, 3.2],
  ];
  for (const [px, pz, ph] of ruinPillars) {
    pushBox([px, rFloor + ph * 0.5, pz], [0.96, ph, 0.96], 'concrete');
  }
  pushBox([rx - 3.3, rFloor + 4.35, rz - 8.6], [11.4, 0.46, 1.15], 'concrete');
  pushBox([rx, rFloor + 1.22, rz], [3.0, 0.84, 1.3], 'concrete');

  // ==========================================================================
  // 5. Sandbag Machine-Gun Bunkers, Barbed Wire & Earthwork Trench Berms
  // ==========================================================================
  const bunkerPlacements: ReadonlyArray<readonly [number, number, number]> = [
    [nBridgeX - 13, LANDMARKS.NORTH_BRIDGE_Z - 3, 1.57],
    [nBridgeX + 13, LANDMARKS.NORTH_BRIDGE_Z + 3, -1.57],
    [sBridgeX - 13, LANDMARKS.SOUTH_BRIDGE_Z + 3, 1.45],
    [sBridgeX + 13, LANDMARKS.SOUTH_BRIDGE_Z - 3, -1.45],
    [cx - 23, cz + 2, 1.57],
    [vx + 21, vz + 3, -1.57],
    [64, -84, 0.45],
    [-68, -86, -0.4],
    [rx - 2, rz + 12, 0.0],
  ];
  for (const [bx, bz, brot] of bunkerPlacements) {
    const swapAxes = Math.abs(Math.sin(brot)) > 0.7;
    pushPropCollider(
      bx,
      bz,
      brot,
      swapAxes ? [0.48, 0.56, 1.45] : [1.45, 0.56, 0.48],
      [0, 0.56, 0],
      'dirt'
    );
  }

  const barbedWirePlacements: ReadonlyArray<readonly [number, number, number]> = [
    [sBridgeX - 15.5, LANDMARKS.SOUTH_BRIDGE_Z - 5.5, 1.48],
    [sBridgeX + 15.5, LANDMARKS.SOUTH_BRIDGE_Z + 5.5, -1.48],
    [nBridgeX - 15.5, LANDMARKS.NORTH_BRIDGE_Z + 5.2, 1.52],
    [nBridgeX + 15.5, LANDMARKS.NORTH_BRIDGE_Z - 5.2, -1.52],
    [cx - 25.5, cz - 5.5, 1.57],
    [cx - 25.5, cz + 9.5, 1.57],
    [vx + 23.5, vz - 4.5, 1.57],
    [-22.5, 19.5, 0.32],
    [rx - 6.5, rz + 13.5, 0.12],
  ];
  for (const [wx, wz, wrot] of barbedWirePlacements) {
    const swapWire = Math.abs(Math.sin(wrot)) > 0.7;
    pushPropCollider(
      wx,
      wz,
      wrot,
      swapWire ? [0.52, 0.55, 1.75] : [1.75, 0.55, 0.52],
      [0, 0.55, 0],
      'dirt'
    );
  }

  const trenchBerms: ReadonlyArray<readonly [number, number, number]> = [
    [sBridgeX - 18.5, LANDMARKS.SOUTH_BRIDGE_Z + 8.5, 0.28],
    [sBridgeX + 18.5, LANDMARKS.SOUTH_BRIDGE_Z - 8.5, -0.28],
    [-12.0, 18.5, 0.45],
    [29.0, -4.0, -0.38],
  ];
  for (const [tx, tz, trot] of trenchBerms) {
    const ty = sampleTerrainHeight(tx, tz);
    pushBox([tx, ty + 0.42, tz], [5.4, 0.88, 1.15], 'dirt', trot);
  }

  // Hero Collider Trees, Palms, Supply Crates & Explosive Barrels
  const heroTrees: ReadonlyArray<readonly [number, number, number]> = [
    [-26, 8, 0.4],
    [-28, -18, 1.6],
    [18, -12, 2.3],
    [24, 16, 0.9],
    [-8, 52, 1.8],
    [42, 32, 2.7],
    [-64, 42, 0.5],
    [76, 22, 1.2],
    [-34, -56, 2.0],
    [32, -62, 0.7],
    [-72, -16, 1.4],
    [82, -48, 2.5],
  ];
  for (const [tx, tz, trot] of heroTrees) {
    pushPropCollider(tx, tz, trot, [0.48, 2.4, 0.48], [0, 2.4, 0], 'dirt');
  }

  const heroPalms: ReadonlyArray<readonly [number, number, number]> = [
    [vx + 6, vz + 2, 0.5],
    [vx - 19, vz - 2, 1.9],
    [sampleRiverCenterX(10) - 11, 10, 1.1],
    [sampleRiverCenterX(-12) + 11, -12, 2.4],
    [rx + 12, rz - 8, 0.8],
    [cx - 8, cz + 22, 2.9],
  ];
  for (const [px, pz, prot] of heroPalms) {
    pushPropCollider(px, pz, prot, [0.32, 2.5, 0.32], [0, 2.5, 0], 'dirt');
  }

  const crateCoords: ReadonlyArray<readonly [number, number]> = [
    [vx + 4, vz - 5],
    [vx - 6, vz + 6],
    [cx - 4, cz - 5],
    [cx + 5, cz + 5],
    [rx - 4, rz + 3],
    [sBridgeX - 11, LANDMARKS.SOUTH_BRIDGE_Z - 2],
    [62, -82],
  ];
  for (const [kx, kz] of crateCoords) {
    pushPropCollider(kx, kz, 0.35, [0.5, 0.45, 0.5], [0, 0.45, 0], 'dirt');
  }

  const barrelCoords: ReadonlyArray<readonly [number, number]> = [
    [cx - 7, cz + 3],
    [cx + 11, cz - 3],
    [vx + 15, vz - 3],
    [rx + 5, rz - 4],
    [-15, 22],
    [nBridgeX + 11, LANDMARKS.NORTH_BRIDGE_Z - 2],
  ];
  for (const [ex, ez] of barrelCoords) {
    pushPropCollider(ex, ez, 0, [0.31, 0.47, 0.31], [0, 0.47, 0], 'metal');
  }

  // ==========================================================================
  // 6. Jungle Live-Fire Shooting Range (NW Terrace)
  // ==========================================================================
  const [rgX, rgZ] = LANDMARKS.RANGE_CENTER;
  const rgY = sampleTerrainHeight(rgX, rgZ);
  pushBox([rgX, rgY + 0.55, rgZ + 12], [12.0, 1.05, 0.8], 'dirt');
  pushBox([rgX, rgY + 2.2, rgZ - 22], [16.0, 4.4, 1.2], 'dirt');

  return colliders;
}

function toServerSurface(surface: BlueprintSurface): ServerSurfaceType {
  if (surface === 'timber') return 'wood';
  if (surface === 'gunmetal' || surface === 'corrugated') return 'metal';
  if (surface === 'laterite' || surface === 'forest_floor') return 'dirt';
  return 'concrete';
}

export function buildCityDistrictBlueprint(): SharedArenaBlueprint {
  const blocks: BlueprintBoxSpec[] = [];
  const props: BlueprintPropSpec[] = [];
  let blkSeq = 0;
  let propSeq = 0;

  const addBlock = (
    pos: readonly [number, number, number],
    size: readonly [number, number, number],
    surface: BlueprintSurface,
    tintHex?: number,
    rotY = 0,
    invisible = false
  ): void => {
    blocks.push({
      id: `city_blk_${++blkSeq}`,
      pos,
      size,
      rotY,
      surface,
      serverSurfaceType: toServerSurface(surface),
      tintHex,
      castShadow: surface !== 'water' && surface !== 'glass' && !invisible,
      invisible,
    });
  };

  const addPropOnGround = (
    modelPath: string,
    x: number,
    z: number,
    rotY: number,
    colliderHalfExtents: readonly [number, number, number],
    colliderCenterOffset: readonly [number, number, number],
    serverSurfaceType: 'concrete' | 'metal' | 'dirt',
    destructible?: BlueprintPropSpec['destructible']
  ): void => {
    const gy = sampleCityDistrictTerrainHeight(x, z);
    props.push({
      id: `city_prop_${++propSeq}`,
      modelPath,
      pos: [x, gy, z],
      rotY,
      colliderHalfExtents,
      colliderCenterOffset,
      serverSurfaceType,
      destructible,
    });
  };

  const barrierHit = { hp: 140, explosive: false } as const;
  const barrelHit = { hp: 45, explosive: true, explosionRadius: 7.5, explosionDamage: 115 } as const;
  const truckHit = { hp: 145, explosive: true, explosionRadius: 10.5, explosionDamage: 150 } as const;
  const apcHit = { hp: 175, explosive: true, explosionRadius: 11.5, explosionDamage: 165 } as const;

  // 1. Paved Asphalt City Avenues, Plaza & Central Esplanade
  const baseY = 1.2;
  addBlock([0, baseY + 0.04, -92], [356, 0.1, 15.0], 'asphalt', 0x35393f); // North Avenue
  addBlock([0, baseY + 0.04, 92], [356, 0.1, 15.0], 'asphalt', 0x35393f);  // South Avenue
  addBlock([-72, baseY + 0.04, 0], [16.5, 0.1, 290], 'asphalt', 0x35393f); // West Canal Boulevard
  addBlock([72, baseY + 0.04, 0], [16.5, 0.1, 290], 'asphalt', 0x35393f);  // East Canal Boulevard
  addBlock([0, baseY + 0.05, -42], [44, 0.12, 30], 'concrete', 0x73767b);  // North Civic Esplanade
  addBlock([0, baseY + 0.05, 42], [44, 0.12, 30], 'concrete', 0x73767b);   // South Union Plaza
  // North & South Forward Helipad Concrete Slabs (z = -224 & +224)
  addBlock([-72, baseY + 0.06, -224], [26, 0.14, 26], 'concrete', 0x4b5058);
  addBlock([72, baseY + 0.06, 224], [26, 0.14, 26], 'concrete', 0x4b5058);
  addBlock([-72, baseY + 0.14, -224], [9, 0.03, 1.8], 'concrete', 0xe2b72f);
  addBlock([72, baseY + 0.14, 224], [9, 0.03, 1.8], 'concrete', 0xe2b72f);
  // Yellow centerline street dashes along North/South avenues (flat surface accents)
  for (let x = -150; x <= 150; x += 18) {
    addBlock([x, baseY + 0.105, -92], [8.5, 0.02, 0.24], 'concrete', 0xd8a82e);
    addBlock([x, baseY + 0.105, 92], [8.5, 0.02, 0.24], 'concrete', 0xd8a82e);
  }

  // 2. Urban Canal Seawalls & 3 Canal Crossing Bridges (West Vehicular, Center Foot, East Vehicular)
  for (const segX of [-185, -110, -36, 36, 110, 185]) {
    const spanW = segX === -36 || segX === 36 ? 50 : 62;
    addBlock([segX, 0.2, -11.4], [spanW, 2.3, 0.6], 'concrete', 0x62666b);
    addBlock([segX, 0.2, 11.4], [spanW, 2.3, 0.6], 'concrete', 0x62666b);
  }
  for (const br of CITY_DISTRICT_BRIDGES) {
    addBlock([br.x, br.deckY - 0.18, br.z], [br.halfWidth * 2, 0.36, br.halfLength * 2], 'concrete', 0x75797e);
    addBlock([br.x - br.halfWidth + 0.24, br.deckY + 0.56, br.z], [0.32, 1.05, br.halfLength * 2], 'concrete', 0x8a8e94);
    addBlock([br.x + br.halfWidth - 0.24, br.deckY + 0.56, br.z], [0.32, 1.05, br.halfLength * 2], 'concrete', 0x8a8e94);
    addBlock([br.x, br.deckY - 0.24, -br.halfLength - 2.4], [br.halfWidth * 2, 0.34, 5.2], 'concrete', 0x666a70);
    addBlock([br.x, br.deckY - 0.24, br.z + br.halfLength + 2.4], [br.halfWidth * 2, 0.34, 5.2], 'concrete', 0x666a70);
  }

  // 3. Enterable North Municipal Tower HQ ([0, -124]) & Walkable Sniper Roof Terrace + Stairs
  addBlock([0, baseY + 0.16, -124], [22, 0.32, 16], 'concrete', 0x7a7e82);
  addBlock([0, baseY + 1.9, -131.5], [22, 3.6, 0.55], 'concrete', 0x8d8b84); // Back wall
  addBlock([-10.7, baseY + 1.9, -124], [0.55, 3.6, 15.0], 'concrete', 0x8d8b84); // West wall
  addBlock([10.7, baseY + 1.9, -124], [0.55, 3.6, 15.0], 'concrete', 0x8d8b84); // East wall
  // Front concrete colonnade pillars (leaving wide 6m entrances)
  addBlock([-6.8, baseY + 1.9, -116.3], [2.4, 3.6, 0.6], 'concrete', 0x99958d);
  addBlock([6.8, baseY + 1.9, -116.3], [2.4, 3.6, 0.6], 'concrete', 0x99958d);
  // Roof deck at y = baseY + 3.7 (accessible via exterior east stair flights)
  addBlock([0, baseY + 3.68, -124], [23.2, 0.36, 17.2], 'concrete', 0x5c6268);
  addBlock([-5.5, baseY + 4.35, -115.6], [10.0, 1.0, 0.32], 'concrete', 0x6f7378);
  addBlock([5.5, baseY + 4.35, -115.6], [10.0, 1.0, 0.32], 'concrete', 0x6f7378);
  addBlock([0, baseY + 4.35, -132.4], [23.2, 1.0, 0.32], 'concrete', 0x6f7378);
  // Second-story penthouse core on roof
  addBlock([0, baseY + 5.5, -126], [10.5, 3.3, 7.2], 'brick', 0x7b5848);
  addBlock([0, baseY + 7.28, -126], [11.6, 0.28, 8.2], 'corrugated', 0x455348);
  for (let s = 0; s < 10; s++) {
    const sy = baseY + 0.36 * (s + 1);
    addBlock([12.2, sy - 0.16, -117 - s * 0.88], [1.9, 0.24, 0.92], 'concrete', 0x6a6e74);
  }

  // 4. South Union Bazaar Pavilion ([0, +124]) & Walkable Overlook Terrace + Stairs
  addBlock([0, baseY + 0.16, 124], [22, 0.32, 16], 'concrete', 0x7a7e82);
  addBlock([0, baseY + 1.9, 131.5], [22, 3.6, 0.55], 'brick', 0x835946);
  addBlock([-10.7, baseY + 1.9, 124], [0.55, 3.6, 15.0], 'brick', 0x835946);
  addBlock([10.7, baseY + 1.9, 124], [0.55, 3.6, 15.0], 'brick', 0x835946);
  addBlock([-6.8, baseY + 1.9, 116.3], [2.4, 3.6, 0.6], 'concrete', 0x99958d);
  addBlock([6.8, baseY + 1.9, 116.3], [2.4, 3.6, 0.6], 'concrete', 0x99958d);
  addBlock([0, baseY + 3.68, 124], [23.2, 0.36, 17.2], 'concrete', 0x5c6268);
  addBlock([-5.5, baseY + 4.35, 115.6], [10.0, 1.0, 0.32], 'concrete', 0x6f7378);
  addBlock([5.5, baseY + 4.35, 115.6], [10.0, 1.0, 0.32], 'concrete', 0x6f7378);
  addBlock([0, baseY + 5.3, 126], [10.0, 2.9, 6.8], 'concrete', 0x88847b);
  addBlock([0, baseY + 6.9, 126], [11.0, 0.28, 7.8], 'corrugated', 0x3b4d5a);
  for (let s = 0; s < 10; s++) {
    const sy = baseY + 0.36 * (s + 1);
    addBlock([-12.2, sy - 0.16, 117 + s * 0.88], [1.9, 0.24, 0.92], 'concrete', 0x6a6e74);
  }

  // 5. Downtown Multi-Story Urban Shophouses, Office Blocks & Shopfront Arcades (Solid Buildings)
  const cityBuildings: ReadonlyArray<readonly [number, number, number, number, number, BlueprintSurface, number, number]> = [
    // [x, z, w, h, d, wallSurface, wallTint, roofTint]
    [-34, -48, 16, 7.6, 14, 'concrete', 0x928e86, 0x455148],
    [34, -48, 16, 8.8, 14, 'brick', 0x885c49, 0x3e4d59],
    [-112, -52, 22, 6.8, 18, 'concrete', 0x85898d, 0x4b5349],
    [114, -52, 20, 9.2, 16, 'concrete', 0x99958b, 0x565a5e],
    [-118, -132, 20, 8.2, 16, 'brick', 0x7e5442, 0x424b44],
    [118, -132, 22, 7.2, 18, 'concrete', 0x8c8a82, 0x4b585f],
    [-34, 48, 16, 8.4, 14, 'brick', 0x8b604a, 0x465249],
    [34, 48, 16, 7.2, 14, 'concrete', 0x969289, 0x52565a],
    [-114, 52, 20, 6.4, 18, 'concrete', 0x7d8186, 0x495348],
    [116, 52, 20, 8.8, 16, 'brick', 0x865947, 0x3f4c58],
    [-118, 134, 22, 7.4, 16, 'concrete', 0x8e8980, 0x475148],
    [118, 134, 20, 8.0, 16, 'concrete', 0x84878c, 0x4e5459],
  ];
  for (const [bx, bz, bw, bh, bd, surf, wallTint, roofTint] of cityBuildings) {
    addBlock([bx, baseY + bh * 0.5, bz], [bw, bh, bd], surf, wallTint);
    addBlock([bx, baseY + bh + 0.18, bz], [bw + 1.2, 0.36, bd + 1.2], 'corrugated', roofTint);
    // Street-level market awning overhang + glass shopfront facade strip
    const awningZ = bz > 0 ? bz - bd * 0.5 - 1.1 : bz + bd * 0.5 + 1.1;
    addBlock([bx, baseY + 2.75, awningZ], [bw * 0.84, 0.14, 2.2], 'corrugated', roofTint);
    addBlock([bx, baseY + bh * 0.58, bz + (bz > 0 ? -bd * 0.51 : bd * 0.51)], [bw * 0.66, 1.4, 0.1], 'glass');
  }

  // 6. Central Boulevard Checkpoints, Streetlamps, Market Kiosks & Concrete Cover Walls
  for (const [lx, lz] of [
    [-61, -60], [-61, 60], [61, -60], [61, 60],
    [-108, -82], [108, -82], [-108, 82], [108, 82],
  ] as const) {
    addBlock([lx, baseY + 3.2, lz], [0.22, 6.4, 0.22], 'gunmetal', 0x5c646a);
    addBlock([lx, baseY + 6.4, lz], [0.35, 0.18, 1.3], 'gunmetal', 0x9aa3a9);
  }
  for (const [kx, kz] of [
    [-22, -26], [22, -26], [-22, 26], [22, 26],
    [-46, -80], [46, -80], [-46, 80], [46, 80],
  ] as const) {
    addBlock([kx, baseY + 1.15, kz], [4.4, 2.3, 3.2], 'corrugated', 0x4b5c4f);
    addBlock([kx, baseY + 2.42, kz], [5.2, 0.24, 3.8], 'corrugated', 0x6d503a);
  }

  // 7. Outer West & East Suburb Villages (Rural Stilt Houses & Teak Fences Around City Flanks)
  for (const [hx, hz, rot] of [
    [-186, -42, 0.14], [-212, -28, -0.2], [-188, 36, 0.18], [-214, 52, -0.15],
    [186, -40, -0.14], [214, -24, 0.22], [188, 38, -0.18], [216, 54, 0.16],
  ] as const) {
    addPropOnGround('/assets/models/stilt_house.glb', hx, hz, rot, [3.1, 1.45, 2.6], [0, 2.85, 0], 'dirt');
  }
  addPropOnGround('/assets/models/stone_well.glb', -198, 4, 0.3, [0.95, 1.1, 0.95], [0, 1.1, 0], 'concrete');
  addPropOnGround('/assets/models/stone_well.glb', 198, 4, -0.3, [0.95, 1.1, 0.95], [0, 1.1, 0], 'concrete');

  // 8. Military Tactical Vehicles, Shipping Containers, Jersey Barriers, Bunkers & Watchtowers
  for (const [sx, sz, rot] of [
    [-92, -32, 0.0], [-92, 32, 1.57], [92, -32, 1.57], [92, 32, 0.0],
    [-144, 68, 0.35], [-152, 74, 0.35], [144, -68, 1.57],
  ] as const) {
    addPropOnGround('/assets/models/shipping_container.glb', sx, sz, rot, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  }
  addPropOnGround('/assets/models/ford_raptor.glb', -68, -56, 0.22, [1.14, 0.98, 2.86], [0, 0.98, 0], 'metal', truckHit);
  addPropOnGround('/assets/models/ford_raptor.glb', 68, 56, 3.32, [1.14, 0.98, 2.86], [0, 0.98, 0], 'metal', truckHit);
  addPropOnGround('/assets/models/apc_vehicle.glb', -14, -68, 1.45, [1.35, 1.18, 3.25], [0, 1.18, 0], 'metal', apcHit);
  addPropOnGround('/assets/models/military_truck.glb', 18, 68, -1.52, [1.28, 1.45, 3.15], [0, 1.45, 0], 'metal', truckHit);
  addPropOnGround('/assets/models/watchtower.glb', -48, -22, 0.0, [1.9, 0.2, 1.9], [0, 4.15, 0], 'dirt');
  addPropOnGround('/assets/models/watchtower.glb', 48, 22, 3.14, [1.9, 0.2, 1.9], [0, 4.15, 0], 'dirt');

  for (const [jx, jz, rot] of [
    [-76, -24, 0.0], [-68, -24, 0.0], [68, 24, 0.0], [76, 24, 0.0],
    [-12, -16, 0.2], [12, 16, 0.2], [-34, -90, 1.57], [34, 90, 1.57],
  ] as const) {
    addPropOnGround('/assets/models/jersey_barrier.glb', jx, jz, rot, [1.4, 0.54, 0.34], [0, 0.54, 0], 'concrete');
  }
  for (const [bx, bz, rot] of [
    [-58, -19, 0.1], [58, -19, -0.1], [-58, 19, 3.04], [58, 19, -3.04],
    [0, -56, 0.0], [0, 56, 3.14],
  ] as const) {
    addPropOnGround('/assets/models/sandbag_bunker.glb', bx, bz, rot, [1.45, 0.56, 0.48], [0, 0.56, 0], 'dirt', barrierHit);
  }
  for (const [ex, ez] of [
    [-26, -38], [26, 38], [-86, -42], [86, 42], [-132, 58], [132, -58],
  ] as const) {
    addPropOnGround('/assets/models/explosive_barrel.glb', ex, ez, 0, [0.32, 0.48, 0.32], [0, 0.48, 0], 'metal', barrelHit);
  }

  return { blocks, props };
}

export function buildHighlandVillageBlueprint(): SharedArenaBlueprint {
  const blocks: BlueprintBoxSpec[] = [];
  const props: BlueprintPropSpec[] = [];
  let blkSeq = 0;
  let propSeq = 0;

  const addBlock = (
    pos: readonly [number, number, number],
    size: readonly [number, number, number],
    surface: BlueprintSurface,
    tintHex?: number,
    rotY = 0,
    invisible = false
  ): void => {
    blocks.push({
      id: `hv_blk_${++blkSeq}`,
      pos,
      size,
      rotY,
      surface,
      serverSurfaceType: toServerSurface(surface),
      tintHex,
      castShadow: surface !== 'water' && surface !== 'glass' && !invisible,
      invisible,
    });
  };

  const addPropOnGround = (
    modelPath: string,
    x: number,
    z: number,
    rotY: number,
    colliderHalfExtents: readonly [number, number, number],
    colliderCenterOffset: readonly [number, number, number],
    serverSurfaceType: 'concrete' | 'metal' | 'dirt',
    destructible?: BlueprintPropSpec['destructible']
  ): void => {
    const gy = sampleHighlandVillageTerrainHeight(x, z);
    props.push({
      id: `hv_prop_${++propSeq}`,
      modelPath,
      pos: [x, gy, z],
      rotY,
      colliderHalfExtents,
      colliderCenterOffset,
      serverSurfaceType,
      destructible,
    });
  };

  const barrierHit = { hp: 140, explosive: false } as const;
  const barrelHit = { hp: 45, explosive: true, explosionRadius: 7.5, explosionDamage: 115 } as const;
  const crateHit = { hp: 55, explosive: false } as const;
  const truckHit = { hp: 145, explosive: true, explosionRadius: 10.5, explosionDamage: 150 } as const;

  // 1. Two Wide Teak-Timber Village River Bridges (North & South Crossings)
  for (const bz of HIGHLAND_VILLAGE_BRIDGE_ZS) {
    const bx = sampleHighlandRiverCenterX(bz);
    addBlock([bx, 1.48, bz], [22.4, 0.34, 6.2], 'timber', 0x6b5038);
    addBlock([bx, 2.15, bz - 2.95], [22.4, 1.0, 0.24], 'timber', 0x573f2a);
    addBlock([bx, 2.15, bz + 2.95], [22.4, 1.0, 0.24], 'timber', 0x573f2a);
    // Approach earth-timber threshold ramps
    addBlock([bx - 12.6, 1.38, bz], [3.2, 0.34, 6.0], 'laterite', 0x6e5136);
    addBlock([bx + 12.6, 1.38, bz], [3.2, 0.34, 6.0], 'laterite', 0x6e5136);
  }

  // 2. North Stilt Hamlet ([-110, -95]): Rural Teak Village Cluster + Fences + Wells
  for (const [hx, hz, rot] of [
    [-126, -110, 0.14], [-96, -112, -0.18], [-128, -80, 0.22], [-94, -78, -0.12],
    [-110, -124, 1.54], [-110, -64, -1.52], [-146, -94, 1.42],
  ] as const) {
    addPropOnGround('/assets/models/stilt_house.glb', hx, hz, rot, [3.1, 1.45, 2.6], [0, 2.85, 0], 'dirt');
  }
  addPropOnGround('/assets/models/stone_well.glb', -110, -94, 0.4, [0.95, 1.1, 0.95], [0, 1.1, 0], 'concrete');
  addPropOnGround('/assets/models/watchtower.glb', -76, -84, -0.7, [1.9, 0.2, 1.9], [0, 4.15, 0], 'dirt');

  // 3. Central Brick Bazaar & Tea-House Market Plaza ([+22, -18])
  const bazY = sampleHighlandVillageTerrainHeight(22, -18);
  addBlock([22, bazY + 0.06, -18], [34, 0.12, 28], 'laterite', 0x7c5a3c);
  for (const [sx, sz, rot] of [
    [12, -28, 0.0], [32, -28, 0.0], [12, -8, 0.0], [32, -8, 0.0],
  ] as const) {
    addBlock([sx, bazY + 1.4, sz], [6.2, 2.8, 4.2], 'brick', 0x865947, rot);
    addBlock([sx, bazY + 2.94, sz], [7.2, 0.26, 5.2], 'corrugated', 0x455346, rot);
  }
  addPropOnGround('/assets/models/military_truck.glb', 22, -18, 0.65, [1.28, 1.45, 3.15], [0, 1.45, 0], 'metal', truckHit);
  addPropOnGround('/assets/models/sandbag_bunker.glb', 6, -18, 1.57, [1.45, 0.56, 0.48], [0, 0.56, 0], 'dirt', barrierHit);
  addPropOnGround('/assets/models/sandbag_bunker.glb', 38, -18, -1.57, [1.45, 0.56, 0.48], [0, 0.56, 0], 'dirt', barrierHit);

  // 4. Elevated Monastery & Brick Courtyard Terrace ([+128, -72])
  const monY = sampleHighlandVillageTerrainHeight(128, -72);
  addBlock([128, monY + 0.14, -72], [28, 0.28, 24], 'concrete', 0x7c766c);
  addBlock([128, monY + 1.9, -83.5], [26, 3.5, 0.7], 'brick', 0x89533e);
  addBlock([128, monY + 1.9, -60.5], [10, 3.5, 0.7], 'brick', 0x89533e);
  addBlock([141.5, monY + 1.9, -72], [0.7, 3.5, 22], 'brick', 0x89533e);
  addBlock([128, monY + 2.4, -72], [8.5, 4.6, 8.5], 'brick', 0x956149); // Central Brick Sanctuary Hall
  addBlock([128, monY + 4.9, -72], [10.0, 0.45, 10.0], 'corrugated', 0x8b6e35);
  addPropOnGround('/assets/models/watchtower.glb', 112, -56, 0.9, [1.9, 0.2, 1.9], [0, 4.15, 0], 'dirt');

  // 5. South-East Waterfront Village & Terraced Flooded Rice Paddies ([+105, +95] & [+98, +155])
  for (const [hx, hz, rot] of [
    [90, 80, -0.14], [120, 82, 0.22], [92, 110, 0.16], [122, 112, -0.2],
    [72, 96, 1.48], [138, 96, -1.54],
  ] as const) {
    addPropOnGround('/assets/models/stilt_house.glb', hx, hz, rot, [3.1, 1.45, 2.6], [0, 2.85, 0], 'dirt');
  }
  addPropOnGround('/assets/models/stone_well.glb', 105, 96, 0.1, [0.95, 1.1, 0.95], [0, 1.1, 0], 'concrete');
  for (const [px, pz, pw, pd] of [
    [82, 146, 24, 16], [112, 146, 24, 16], [96, 168, 28, 16],
  ] as const) {
    const py = sampleHighlandVillageTerrainHeight(px, pz);
    addBlock([px, py + 0.12, pz], [pw, 0.28, pd], 'laterite', 0x6a4f38);
    addBlock([px, py + 0.06, pz], [pw - 2.4, 0.06, pd - 2.4], 'water');
  }

  // 6. South-West Farm & Timber Outpost ([-118, +105])
  const frmY = sampleHighlandVillageTerrainHeight(-118, 105);
  for (const [hx, hz, rot] of [
    [-132, 92, 0.25], [-102, 90, -0.18], [-128, 122, 0.12], [-96, 120, -0.28],
  ] as const) {
    addPropOnGround('/assets/models/stilt_house.glb', hx, hz, rot, [3.1, 1.45, 2.6], [0, 2.85, 0], 'dirt');
  }
  addBlock([-118, frmY + 0.45, 106], [6.0, 0.9, 2.4], 'timber', 0x5c4228, 0.2);
  addBlock([-118, frmY + 1.1, 106], [5.2, 0.5, 1.4], 'timber', 0x6c4e30, 0.2);
  addPropOnGround('/assets/models/watchtower.glb', -82, 84, -2.2, [1.9, 0.2, 1.9], [0, 4.15, 0], 'dirt');
  addPropOnGround('/assets/models/ford_raptor.glb', -64, 62, 1.15, [1.14, 0.98, 2.86], [0, 0.98, 0], 'metal', truckHit);

  // Crates, Barrels & Trail Sandbag Positions across village approaches
  for (const [cx, cz] of [
    [-86, -68], [86, -68], [-86, 68], [86, 68],
    [16, -24], [28, -12], [-106, -98], [108, 92],
  ] as const) {
    addPropOnGround('/assets/models/destructible_crate.glb', cx, cz, 0.35, [0.5, 0.46, 0.5], [0, 0.46, 0], 'dirt', crateHit);
  }
  for (const [ex, ez] of [
    [18, -32], [26, -6], [-94, -84], [116, -58], [-104, 102], [96, 104],
  ] as const) {
    addPropOnGround('/assets/models/explosive_barrel.glb', ex, ez, 0, [0.32, 0.48, 0.32], [0, 0.48, 0], 'metal', barrelHit);
  }

  return { blocks, props };
}

export function buildBorderBattlefieldBlueprint(): SharedArenaBlueprint {
  const blocks: BlueprintBoxSpec[] = [];
  const props: BlueprintPropSpec[] = [];
  let blkSeq = 0;
  let propSeq = 0;

  const addBlock = (
    pos: readonly [number, number, number],
    size: readonly [number, number, number],
    surface: BlueprintSurface,
    tintHex?: number,
    rotY = 0,
    invisible = false
  ): void => {
    blocks.push({
      id: `border_blk_${++blkSeq}`,
      pos,
      size,
      rotY,
      surface,
      serverSurfaceType: toServerSurface(surface),
      tintHex,
      castShadow: surface !== 'water' && surface !== 'glass' && !invisible,
      invisible,
    });
  };

  const addPropOnGround = (
    modelPath: string,
    x: number,
    z: number,
    rotY: number,
    colliderHalfExtents: readonly [number, number, number],
    colliderCenterOffset: readonly [number, number, number],
    serverSurfaceType: ServerSurfaceType,
    destructible?: BlueprintPropSpec['destructible']
  ): void => {
    const gy = sampleBorderBattlefieldTerrainHeight(x, z);
    props.push({
      id: `border_prop_${++propSeq}`,
      modelPath,
      pos: [x, gy, z],
      rotY,
      colliderHalfExtents,
      colliderCenterOffset,
      serverSurfaceType,
      destructible,
    });
  };

  const barrierHit = { hp: 145, explosive: false } as const;
  const crateHit = { hp: 85, explosive: false } as const;
  const barrelHit = { hp: 48, explosive: true, explosionRadius: 7.5, explosionDamage: 115 } as const;
  const truckHit = { hp: 165, explosive: true, explosionRadius: 10.5, explosionDamage: 150 } as const;

  // ============================================================================
  // ZONE B: Continuous 720m Border Highway Corridor + Roadside Weigh Station
  // ============================================================================
  for (let i = 0; i < BORDER_HIGHWAY_POINTS.length - 1; i++) {
    const [ax, az] = BORDER_HIGHWAY_POINTS[i];
    const [bx, bz] = BORDER_HIGHWAY_POINTS[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) + 2.5;
    const rotY = -Math.atan2(dz, dx);
    const midX = (ax + bx) * 0.5;
    const midZ = (az + bz) * 0.5;
    const midY = 1.56;
    // Paved 2-lane asphalt slab flush on graded roadbed
    addBlock([midX, midY, midZ], [len, 0.1, 10.6], 'asphalt', 0x2f3338, rotY, false);
    // Dashed centerline markings
    const steps = Math.max(2, Math.floor(len / 14));
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const sx = ax + dx * t;
      const sz = az + dz * t;
      addBlock([sx, midY + 0.055, sz], [5.8, 0.02, 0.22], 'concrete', 0xd8a82e, rotY, false);
    }
  }

  // Highway K-Rail Guard Barriers & Damaged Convoy Wrecks (Cover along road)
  addPropOnGround('/assets/models/military_truck.glb', -168, -42, 0.42, [1.28, 1.45, 3.15], [0, 1.45, 0], 'metal', truckHit);
  addPropOnGround('/assets/models/ford_raptor.glb', -96, -66, -0.35, [1.14, 0.98, 2.86], [0, 0.98, 0], 'metal', truckHit);
  addPropOnGround('/assets/models/apc_vehicle.glb', 84, -67, 1.24, [1.35, 1.18, 3.25], [0, 1.18, 0], 'metal', truckHit);
  addPropOnGround('/assets/models/ford_raptor.glb', 196, -37, -1.9, [1.14, 0.98, 2.86], [0, 0.98, 0], 'metal', truckHit);

  for (const [bx, bz, rot] of [
    [-198, -22, 0.22], [-152, -46, 0.35], [-114, -61, 0.28],
    [16, -79, -0.05], [64, -74, -0.18], [116, -59, -0.22], [182, -41, -0.24],
  ] as const) {
    addPropOnGround('/assets/models/jersey_barrier.glb', bx, bz, rot, [0.35, 0.54, 1.45], [0, 0.54, 0], 'concrete', barrierHit);
  }

  // East Highway Weigh Station & Abandoned Roadside Building ([+145, -52], plateau y = 1.6m)
  const wsY = 1.6;
  addBlock([148, wsY + 0.14, -64], [12.8, 0.28, 8.8], 'concrete', 0x6f7377); // Weigh floor
  addBlock([148, wsY + 1.9, -68.2], [12.4, 3.2, 0.38], 'brick', 0x7b5643); // North back wall
  addBlock([142.0, wsY + 1.9, -64], [0.38, 3.2, 8.2], 'brick', 0x7b5643); // West wall
  addBlock([154.0, wsY + 1.9, -64], [0.38, 3.2, 8.2], 'brick', 0x7b5643); // East wall
  addBlock([144.4, wsY + 1.9, -59.8], [4.6, 3.2, 0.38], 'brick', 0x7b5643); // South front left wall
  addBlock([151.6, wsY + 1.9, -59.8], [4.6, 3.2, 0.38], 'brick', 0x7b5643); // South front right wall (center door open!)
  addBlock([148, wsY + 3.62, -64], [13.4, 0.22, 9.6], 'corrugated', 0x4c5856); // Roof
  addPropOnGround('/assets/models/shipping_container.glb', 132, -44, 0.12, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  addPropOnGround('/assets/models/shipping_container.glb', 162, -44, -0.24, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  addPropOnGround('/assets/models/explosive_barrel.glb', 136, -60, 0, [0.32, 0.48, 0.32], [0, 0.48, 0], 'metal', barrelHit);

  // ============================================================================
  // ZONE A: Border Checkpoint ([-28, -82], plateau y = 1.55m)
  // ============================================================================
  const cpX = -28;
  const cpZ = -82;
  const cpY = 1.55;
  // Concrete customs apron slab
  addBlock([cpX, cpY + 0.08, cpZ], [48, 0.16, 22], 'concrete', 0x62676d);
  // Enterable Border Customs Gatehouse (North of lane at z = -94)
  addBlock([cpX, cpY + 0.2, cpZ - 12], [14.6, 0.4, 7.6], 'concrete', 0x6c7175);
  addBlock([cpX, cpY + 2.0, cpZ - 15.6], [14.2, 3.3, 0.38], 'concrete', 0x7c8184); // Back wall
  addBlock([cpX - 6.9, cpY + 2.0, cpZ - 12], [0.38, 3.3, 7.0], 'concrete', 0x7c8184); // West wall
  addBlock([cpX + 6.9, cpY + 2.0, cpZ - 12], [0.38, 3.3, 7.0], 'concrete', 0x7c8184); // East wall
  // South front wall with open doorway + window openings
  addBlock([cpX - 4.4, cpY + 1.0, cpZ - 8.4], [5.2, 1.3, 0.36], 'concrete', 0x787d81);
  addBlock([cpX + 4.4, cpY + 1.0, cpZ - 8.4], [5.2, 1.3, 0.36], 'concrete', 0x787d81);
  addBlock([cpX - 4.4, cpY + 3.15, cpZ - 8.4], [5.2, 1.0, 0.36], 'concrete', 0x787d81);
  addBlock([cpX + 4.4, cpY + 3.15, cpZ - 8.4], [5.2, 1.0, 0.36], 'concrete', 0x787d81);
  addBlock([cpX, cpY + 3.8, cpZ - 12], [15.4, 0.24, 8.4], 'corrugated', 0x44515a);

  // Two Inspection Booths straddling highway lanes + striped boom gate beams
  for (const boothX of [cpX - 7, cpX + 7]) {
    addBlock([boothX, cpY + 1.45, cpZ - 2.6], [3.6, 2.7, 0.28], 'concrete', 0x868a8d);
    addBlock([boothX, cpY + 1.45, cpZ + 2.6], [3.6, 2.7, 0.28], 'concrete', 0x868a8d);
    addBlock([boothX, cpY + 2.95, cpZ], [4.2, 0.22, 6.2], 'corrugated', 0x3b4954);
  }
  addBlock([cpX - 15, cpY + 1.25, cpZ + 1.4], [5.5, 0.14, 0.14], 'gunmetal', 0xd64830, 0.08);
  addBlock([cpX + 15, cpY + 1.25, cpZ - 1.4], [5.5, 0.14, 0.14], 'gunmetal', 0xd64830, -0.08);

  // Checkpoint Chicanes, Watchtower, Shipping Containers & Sandbag Pillboxes
  addPropOnGround('/assets/models/watchtower.glb', cpX + 19, cpZ - 10, Math.PI, [1.9, 0.2, 1.9], [0, 4.15, 0], 'wood');
  addPropOnGround('/assets/models/shipping_container.glb', cpX - 24, cpZ - 9, 0.08, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  addPropOnGround('/assets/models/shipping_container.glb', cpX + 26, cpZ + 7, 1.54, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  addPropOnGround('/assets/models/jersey_barrier.glb', cpX - 18, cpZ - 3.5, 0.25, [0.35, 0.54, 1.45], [0, 0.54, 0], 'concrete', barrierHit);
  addPropOnGround('/assets/models/jersey_barrier.glb', cpX - 14, cpZ + 3.8, -0.25, [0.35, 0.54, 1.45], [0, 0.54, 0], 'concrete', barrierHit);
  addPropOnGround('/assets/models/jersey_barrier.glb', cpX + 16, cpZ - 3.6, -0.2, [0.35, 0.54, 1.45], [0, 0.54, 0], 'concrete', barrierHit);
  addPropOnGround('/assets/models/sandbag_bunker.glb', cpX - 15, cpZ + 11, 0, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', cpX + 13, cpZ + 11, 0, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/destructible_crate.glb', cpX - 3, cpZ + 8, 0.3, [0.5, 0.46, 0.5], [0, 0.46, 0], 'wood', crateHit);
  addPropOnGround('/assets/models/explosive_barrel.glb', cpX + 10, cpZ - 6, 0, [0.32, 0.48, 0.32], [0, 0.48, 0], 'metal', barrelHit);

  // ============================================================================
  // ZONE C: Forest Flanks Trail Structures & Hard Cover
  // ============================================================================
  // South Forest Outpost Cabin ([-24, +104]) & Bunker ([+82, +112])
  const scY = sampleBorderBattlefieldTerrainHeight(-24, 104);
  addBlock([-24, scY + 0.16, 104], [8.8, 0.32, 7.2], 'timber', 0x5c4228);
  addBlock([-24, scY + 1.65, 107.4], [8.6, 2.7, 0.34], 'timber', 0x6a4d30);
  addBlock([-28.1, scY + 1.65, 104], [0.34, 2.7, 6.8], 'timber', 0x6a4d30);
  addBlock([-19.9, scY + 1.65, 104], [0.34, 2.7, 6.8], 'timber', 0x6a4d30);
  addBlock([-24, scY + 3.12, 104], [9.4, 0.22, 7.8], 'corrugated', 0x455346);
  addPropOnGround('/assets/models/sandbag_bunker.glb', -124, 98, 1.2, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', 82, 112, -0.4, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', -26, -148, Math.PI, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', 88, -138, 2.8, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/destructible_crate.glb', -20, 99, 0.2, [0.5, 0.46, 0.5], [0, 0.46, 0], 'wood', crateHit);

  // ============================================================================
  // ZONE D: Contested Trench Area (Walkable Excavated Network around [0, +8])
  //   - Ground plateau = 1.80m; Excavated trench floor = 0.30m; Duckboard top = 0.39m
  //   - Covered Dugouts sit with roof bottom = 2.68m (2.29m clear interior headroom!)
  // ============================================================================
  // 1. Walkable Timber Duckboard Trench Floors (flush on trench bed at y = 0.34m)
  addBlock([0, 0.34, -20], [75.0, 0.1, 2.4], 'timber', 0x6c5136); // North trench line
  addBlock([0, 0.34, 32], [75.0, 0.1, 2.4], 'timber', 0x6c5136);  // South trench line
  addBlock([0, 0.34, 8], [75.0, 0.1, 2.6], 'timber', 0x6c5136);   // Mid East-West trench line
  addBlock([-36, 0.34, 6], [2.4, 0.1, 52.0], 'timber', 0x6c5136); // West trench line
  addBlock([36, 0.34, 6], [2.4, 0.1, 52.0], 'timber', 0x6c5136);  // East trench line
  addBlock([0, 0.34, 6], [2.6, 0.1, 52.0], 'timber', 0x6c5136);   // Center North-South trench line
  addBlock([0, 0.34, 8], [11.6, 0.1, 9.6], 'timber', 0x74583c);   // Central Nexus Strongpoint Floor

  // 2. Sloped Entry/Exit Ramp Duckboards (smooth 5° transitions from ground 1.80m -> trench 0.39m)
  // West ramp x: -52 -> -36 at z = +8 (step down heading East)
  addBlock([-44, 1.07, 8], [16.4, 0.1, 2.6], 'timber', 0x664b32, 0);
  addBlock([-44, 0.78, 8], [15.5, 0.12, 2.5], 'laterite', 0x5c4734, 0, true); // invisible angled guide unneeded if flat pitch applied via steps
  // Rebuild ramps as crisp 8-step micro-ramps (< 0.18m per step -> well inside Rapier/server 0.46m autostep!)
  blocks.pop();
  blocks.pop();
  for (let s = 0; s < 8; s++) {
    const t = (s + 0.5) / 8;
    const stepY = 1.72 - t * 1.38; // 1.63m down to 0.42m cleanly
    const xW = -52 + t * 16;
    const xE = 52 - t * 16;
    const zN = -34 + t * 14;
    const zS = 46 - t * 14;
    addBlock([xW, stepY, 8], [2.25, 0.14, 2.7], 'timber', 0x6a4f34);
    addBlock([xE, stepY, 8], [2.25, 0.14, 2.7], 'timber', 0x6a4f34);
    addBlock([0, stepY, zN], [2.7, 0.14, 2.05], 'timber', 0x6a4f34);
    addBlock([0, stepY, zS], [2.7, 0.14, 2.05], 'timber', 0x6a4f34);
  }

  // 3. Wooden Trench Revetment Wall Shoring Panels (never crossing intersections at x=-36,0,36 or z=-20,8,32)
  const addRevetmentX = (x0: number, x1: number, zCenter: number, sideSign: -1 | 1): void => {
    const len = x1 - x0;
    addBlock([(x0 + x1) * 0.5, 1.05, zCenter + sideSign * 2.02], [len, 1.48, 0.18], 'timber', 0x563f2a);
  };
  const addRevetmentZ = (z0: number, z1: number, xCenter: number, sideSign: -1 | 1): void => {
    const len = z1 - z0;
    addBlock([xCenter + sideSign * 2.02, 1.05, (z0 + z1) * 0.5], [0.18, 1.48, len], 'timber', 0x563f2a);
  };
  // North trench walls (z = -20) leaving x=0 ramp & intersections clear
  addRevetmentX(-33.5, -3.0, -20, -1);
  addRevetmentX(3.0, 33.5, -20, -1);
  addRevetmentX(-33.5, -3.0, -20, 1);
  addRevetmentX(3.0, 33.5, -20, 1);
  // South trench walls (z = +32) leaving x=0 ramp & intersections clear
  addRevetmentX(-33.5, -3.0, 32, -1);
  addRevetmentX(3.0, 33.5, 32, -1);
  addRevetmentX(-33.5, -3.0, 32, 1);
  addRevetmentX(3.0, 33.5, 32, 1);
  // Mid EW trench walls (z = +8) outside Nexus pit (x in [-6.5..+6.5])
  addRevetmentX(-33.5, -7.2, 8, -1);
  addRevetmentX(-33.5, -7.2, 8, 1);
  addRevetmentX(7.2, 33.5, 8, -1);
  addRevetmentX(7.2, 33.5, 8, 1);
  // West trench walls (x = -36) leaving z=+8 West ramp clear
  addRevetmentZ(-17.5, 5.2, -36, -1);
  addRevetmentZ(10.8, 29.5, -36, -1);
  addRevetmentZ(-17.5, 5.2, -36, 1);
  addRevetmentZ(10.8, 29.5, -36, 1);
  // East trench walls (x = +36) leaving z=+8 East ramp clear
  addRevetmentZ(-17.5, 5.2, 36, -1);
  addRevetmentZ(10.8, 29.5, 36, -1);
  addRevetmentZ(-17.5, 5.2, 36, 1);
  addRevetmentZ(10.8, 29.5, 36, 1);
  // Center NS walls (x = 0) outside Nexus pit (z in [+2.5..+13.5])
  addRevetmentZ(-17.5, 2.0, 0, -1);
  addRevetmentZ(-17.5, 2.0, 0, 1);
  addRevetmentZ(14.0, 29.5, 0, -1);
  addRevetmentZ(14.0, 29.5, 0, 1);

  // 4. Reinforced Covered Trench Dugouts (2.30m interior clearance above 0.39m duckboards!)
  const addDugoutAlongX = (cx: number, cz: number): void => {
    // Timber support posts flush against trench walls (+-1.92m) leaving 3.6m clear walking corridor
    for (const px of [cx - 2.6, cx, cx + 2.6]) {
      addBlock([px, 1.52, cz - 1.92], [0.24, 2.32, 0.24], 'timber', 0x4b3522);
      addBlock([px, 1.52, cz + 1.92], [0.24, 2.32, 0.24], 'timber', 0x4b3522);
    }
    // Roof ceiling deck: bottom at 2.68m (zero head snagging when standing!), corrugated + sandbag top
    addBlock([cx, 2.78, cz], [6.2, 0.2, 4.6], 'timber', 0x5b422b);
    addBlock([cx, 2.94, cz], [6.0, 0.14, 4.4], 'corrugated', 0x3f4742);
    addBlock([cx, 3.12, cz], [5.4, 0.26, 3.8], 'laterite', 0x867452);
  };
  const addDugoutAlongZ = (cx: number, cz: number): void => {
    for (const pz of [cz - 2.6, cz, cz + 2.6]) {
      addBlock([cx - 1.92, 1.52, pz], [0.24, 2.32, 0.24], 'timber', 0x4b3522);
      addBlock([cx + 1.92, 1.52, pz], [0.24, 2.32, 0.24], 'timber', 0x4b3522);
    }
    addBlock([cx, 2.78, cz], [4.6, 0.2, 6.2], 'timber', 0x5b422b);
    addBlock([cx, 2.94, cz], [4.4, 0.14, 6.0], 'corrugated', 0x3f4742);
    addBlock([cx, 3.12, cz], [3.8, 0.26, 5.4], 'laterite', 0x867452);
  };
  addDugoutAlongX(-20, -20);
  addDugoutAlongX(20, 32);
  addDugoutAlongZ(-36, -4);
  addDugoutAlongZ(36, 20);

  // 5. Trench Rim Sandbag & Concrete Parapet Cover Positions + Tactical Crates
  for (const [sx, sz, rot] of [
    [-40, -12, Math.PI * 0.5], [-40, 22, Math.PI * 0.5],
    [40, -12, Math.PI * 0.5], [40, 22, Math.PI * 0.5],
    [-14, -24, 0], [14, -24, 0],
    [-14, 36, Math.PI], [14, 36, Math.PI],
  ] as const) {
    addPropOnGround('/assets/models/sandbag_bunker.glb', sx, sz, rot, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  }
  addPropOnGround('/assets/models/destructible_crate.glb', -4.2, 5.4, 0.4, [0.5, 0.46, 0.5], [0, 0.46, 0], 'wood', crateHit);
  addPropOnGround('/assets/models/destructible_crate.glb', 4.2, 10.6, -0.3, [0.5, 0.46, 0.5], [0, 0.46, 0], 'wood', crateHit);

  // ============================================================================
  // ZONE E: Separated Opposing Spawn Compounds (~496m Apart, Zero Direct LOS!)
  // ============================================================================
  // 1. TATMADAW Forward Operating Base (West Compound at [-245, +24], pad y = 1.8m)
  const wbx = -245;
  const wbz = 24;
  const wbY = 1.8;
  addBlock([wbx, wbY + 0.08, wbz], [38, 0.16, 34], 'concrete', 0x5c625b);
  addBlock([wbx - 19.2, wbY + 1.5, wbz], [0.65, 3.0, 34], 'concrete', 0x6d726b); // Back West wall
  addBlock([wbx, wbY + 1.5, wbz - 17.2], [14, 3.0, 0.65], 'concrete', 0x6d726b); // North-West wall
  addBlock([wbx + 12, wbY + 1.5, wbz - 17.2], [10, 3.0, 0.65], 'concrete', 0x6d726b); // North gate opening toward highway
  addBlock([wbx - 2, wbY + 1.5, wbz + 17.2], [32, 3.0, 0.65], 'concrete', 0x6d726b); // South compound wall
  addBlock([wbx + 19.2, wbY + 1.4, wbz - 10], [0.65, 2.8, 12], 'concrete', 0x6d726b); // East front N-wing
  addBlock([wbx + 19.2, wbY + 1.4, wbz + 10], [0.65, 2.8, 12], 'concrete', 0x6d726b); // East front S-wing (10m center exit!)
  // LOS-blocking defilade blast baffle wall in front of FOB East gate (prevents spawn-to-spawn sniping)
  addBlock([wbx + 32, wbY + 1.65, wbz], [1.1, 3.3, 14.5], 'concrete', 0x727770);
  // Enterable FOB Command Shed + Watchtower + Tents
  addBlock([wbx - 9, wbY + 1.85, wbz - 4], [10, 3.4, 0.36], 'brick', 0x6a6e66);
  addBlock([wbx - 9, wbY + 1.85, wbz + 4], [10, 3.4, 0.36], 'brick', 0x6a6e66);
  addBlock([wbx - 14, wbY + 1.85, wbz], [0.36, 3.4, 8], 'brick', 0x6a6e66);
  addBlock([wbx - 9, wbY + 3.65, wbz], [10.8, 0.22, 8.8], 'corrugated', 0x3b483f);
  addPropOnGround('/assets/models/watchtower.glb', wbx + 14, wbz + 12, -Math.PI * 0.5, [1.9, 0.2, 1.9], [0, 4.15, 0], 'wood');
  addPropOnGround('/assets/models/military_tent.glb', wbx - 6, wbz + 11, 0, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', wbx + 23, wbz - 8, -Math.PI * 0.5, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', wbx + 23, wbz + 8, -Math.PI * 0.5, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');

  // 2. EAO Frontier Stronghold (East Compound at [+245, +12], pad y = 1.85m)
  const ebx = 245;
  const ebz = 12;
  const ebY = 1.85;
  addBlock([ebx, ebY + 0.08, ebz], [38, 0.16, 34], 'concrete', 0x625d56);
  addBlock([ebx + 19.2, ebY + 1.5, ebz], [0.65, 3.0, 34], 'concrete', 0x706b64); // Back East wall
  addBlock([ebx, ebY + 1.5, ebz - 17.2], [14, 3.0, 0.65], 'concrete', 0x706b64); // North-East wall (leaves West gate to highway)
  addBlock([ebx - 12, ebY + 1.5, ebz - 17.2], [10, 3.0, 0.65], 'concrete', 0x706b64);
  addBlock([ebx + 2, ebY + 1.5, ebz + 17.2], [32, 3.0, 0.65], 'concrete', 0x706b64); // South wall
  addBlock([ebx - 19.2, ebY + 1.4, ebz - 10], [0.65, 2.8, 12], 'concrete', 0x706b64); // West front N-wing
  addBlock([ebx - 19.2, ebY + 1.4, ebz + 10], [0.65, 2.8, 12], 'concrete', 0x706b64); // West front S-wing
  // LOS-blocking defilade baffle wall outside EAO West gate
  addBlock([ebx - 32, ebY + 1.65, ebz], [1.1, 3.3, 14.5], 'concrete', 0x736d65);
  addBlock([ebx + 9, ebY + 1.85, ebz - 4], [10, 3.4, 0.36], 'brick', 0x7a5745);
  addBlock([ebx + 9, ebY + 1.85, ebz + 4], [10, 3.4, 0.36], 'brick', 0x7a5745);
  addBlock([ebx + 14, ebY + 1.85, ebz], [0.36, 3.4, 8], 'brick', 0x7a5745);
  addBlock([ebx + 9, ebY + 3.65, ebz], [10.8, 0.22, 8.8], 'corrugated', 0x4e4238);
  addPropOnGround('/assets/models/watchtower.glb', ebx - 14, ebz + 12, Math.PI * 0.5, [1.9, 0.2, 1.9], [0, 4.15, 0], 'wood');
  addPropOnGround('/assets/models/military_tent.glb', ebx + 6, ebz + 11, 0, [2.6, 1.5, 3.6], [0, 1.5, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', ebx - 23, ebz - 8, Math.PI * 0.5, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');
  addPropOnGround('/assets/models/sandbag_bunker.glb', ebx - 23, ebz + 8, Math.PI * 0.5, [1.35, 0.85, 0.72], [0, 0.85, 0], 'dirt');

  return { blocks, props };
}

export function buildMapServerColliders(mapId: MultiplayerMapId = 'sector_zero'): readonly ColliderBoxSpec[] {
  if (mapId === 'bago_east') {
    const bp = buildBagoEastMilitaryBlueprint();
    const milColliders: ColliderBoxSpec[] = [];
    for (const blk of bp.blocks) {
      if (blk.surface === 'water' || blk.surface === 'glass') continue;
      // Skip thin flat ground pads (<= 0.35m height) so soldiers walk smoothly over parade yard
      if (blk.size[1] <= 0.35) continue;
      milColliders.push({
        id: blk.id,
        pos: blk.pos,
        halfExtents: [blk.size[0] * 0.5, blk.size[1] * 0.5, blk.size[2] * 0.5],
        rotY: blk.rotY,
        surfaceType: blk.serverSurfaceType,
      });
    }
    for (const prop of bp.props) {
      const cos = Math.cos(prop.rotY);
      const sin = Math.sin(prop.rotY);
      const ox = prop.colliderCenterOffset[0] * cos + prop.colliderCenterOffset[2] * sin;
      const oz = -prop.colliderCenterOffset[0] * sin + prop.colliderCenterOffset[2] * cos;
      milColliders.push({
        id: prop.id,
        pos: [prop.pos[0] + ox, prop.pos[1] + prop.colliderCenterOffset[1], prop.pos[2] + oz],
        halfExtents: prop.colliderHalfExtents,
        rotY: prop.rotY,
        surfaceType: prop.serverSurfaceType,
      });
    }
    return [...BAGO_EAST_V1_SERVER_BUNDLE.serverColliders, ...milColliders];
  }
  if (mapId === 'sector_zero') {
    return buildSectorZeroServerColliders();
  }
  const bp =
    mapId === 'border_battlefield'
      ? buildBorderBattlefieldBlueprint()
      : mapId === 'city_district'
        ? buildCityDistrictBlueprint()
        : buildHighlandVillageBlueprint();
  const out: ColliderBoxSpec[] = [];
  for (const blk of bp.blocks) {
    if (blk.surface === 'water' || blk.surface === 'glass') continue;
    out.push({
      id: blk.id,
      pos: blk.pos,
      halfExtents: [blk.size[0] * 0.5, blk.size[1] * 0.5, blk.size[2] * 0.5],
      rotY: blk.rotY,
      surfaceType: blk.serverSurfaceType,
    });
  }
  for (const prop of bp.props) {
    const cos = Math.cos(prop.rotY);
    const sin = Math.sin(prop.rotY);
    const ox = prop.colliderCenterOffset[0] * cos + prop.colliderCenterOffset[2] * sin;
    const oz = -prop.colliderCenterOffset[0] * sin + prop.colliderCenterOffset[2] * cos;
    out.push({
      id: prop.id,
      pos: [prop.pos[0] + ox, prop.pos[1] + prop.colliderCenterOffset[1], prop.pos[2] + oz],
      halfExtents: prop.colliderHalfExtents,
      rotY: prop.rotY,
      surfaceType: prop.serverSurfaceType,
    });
  }
  return out;
}

export function buildTeamBattleSpawns(
  mapId: MultiplayerMapId = 'sector_zero'
): readonly MultiplayerSpawnSpec[] {
  if (mapId === 'bago_east') {
    const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
    const eo = BAGO_EAST_BASES.EAO_OUTPOST;
    const yG = (x: number, z: number) => sampleBagoEastWalkableHeight(x, z) + 0.22;
    return [
      // Myanmar Army spawns inside the Large Walled Compound parade courtyard facing SE main gate
      { team: 'TATMADAW', pos: [tc.centerX - 8, yG(tc.centerX - 8, tc.centerZ + 4), tc.centerZ + 4], yaw: -Math.PI * 0.8 },
      { team: 'TATMADAW', pos: [tc.centerX, yG(tc.centerX, tc.centerZ + 6), tc.centerZ + 6], yaw: -Math.PI * 0.8 },
      { team: 'TATMADAW', pos: [tc.centerX + 8, yG(tc.centerX + 8, tc.centerZ + 4), tc.centerZ + 4], yaw: -Math.PI * 0.8 },
      { team: 'TATMADAW', pos: [tc.centerX - 12, yG(tc.centerX - 12, tc.centerZ + 12), tc.centerZ + 12], yaw: -Math.PI * 0.8 },
      { team: 'TATMADAW', pos: [tc.centerX + 12, yG(tc.centerX + 12, tc.centerZ + 12), tc.centerZ + 12], yaw: -Math.PI * 0.8 },
      { team: 'TATMADAW', pos: [tc.centerX, yG(tc.centerX, tc.centerZ + 16), tc.centerZ + 16], yaw: -Math.PI * 0.8 },

      // EAO spawns inside & around the Compact Forward Outpost (~328m away) facing NW
      { team: 'EAO', pos: [eo.centerX - 4, yG(eo.centerX - 4, eo.centerZ - 4), eo.centerZ - 4], yaw: 0.45 },
      { team: 'EAO', pos: [eo.centerX + 4, yG(eo.centerX + 4, eo.centerZ - 4), eo.centerZ - 4], yaw: 0.45 },
      { team: 'EAO', pos: [eo.centerX - 6, yG(eo.centerX - 6, eo.centerZ + 2), eo.centerZ + 2], yaw: 0.45 },
      { team: 'EAO', pos: [eo.centerX + 6, yG(eo.centerX + 6, eo.centerZ + 2), eo.centerZ + 2], yaw: 0.45 },
      { team: 'EAO', pos: [eo.centerX, yG(eo.centerX, eo.centerZ - 7), eo.centerZ - 7], yaw: 0.45 },
      { team: 'EAO', pos: [eo.centerX, yG(eo.centerX, eo.centerZ + 4), eo.centerZ + 4], yaw: 0.45 },
    ];
  }
  if (mapId === 'border_battlefield') {
    const yB = (x: number, z: number) => sampleBorderBattlefieldWalkableHeight(x, z) + 0.2;
    return [
      { team: 'TATMADAW', pos: [-248, yB(-248, 24), 24], yaw: -Math.PI * 0.5 },
      { team: 'TATMADAW', pos: [-246, yB(-246, 16), 16], yaw: -Math.PI * 0.5 },
      { team: 'TATMADAW', pos: [-246, yB(-246, 32), 32], yaw: -Math.PI * 0.5 },
      { team: 'TATMADAW', pos: [-238, yB(-238, 18), 18], yaw: -Math.PI * 0.5 },
      { team: 'TATMADAW', pos: [-238, yB(-238, 30), 30], yaw: -Math.PI * 0.5 },
      { team: 'TATMADAW', pos: [-252, yB(-252, 24), 24], yaw: -Math.PI * 0.5 },

      { team: 'EAO', pos: [248, yB(248, 12), 12], yaw: Math.PI * 0.5 },
      { team: 'EAO', pos: [246, yB(246, 4), 4], yaw: Math.PI * 0.5 },
      { team: 'EAO', pos: [246, yB(246, 20), 20], yaw: Math.PI * 0.5 },
      { team: 'EAO', pos: [238, yB(238, 6), 6], yaw: Math.PI * 0.5 },
      { team: 'EAO', pos: [238, yB(238, 18), 18], yaw: Math.PI * 0.5 },
      { team: 'EAO', pos: [252, yB(252, 12), 12], yaw: Math.PI * 0.5 },
    ];
  }

  if (mapId === 'city_district') {
    const yW = (x: number, z: number) => sampleCityDistrictWalkableHeight(x, z) + 0.2;
    return [
      { team: 'TATMADAW', pos: [-56, yW(-56, -214), -214], yaw: Math.PI },
      { team: 'TATMADAW', pos: [-14, yW(-14, -220), -220], yaw: Math.PI },
      { team: 'TATMADAW', pos: [28, yW(28, -216), -216], yaw: Math.PI },
      { team: 'TATMADAW', pos: [-96, yW(-96, -210), -210], yaw: Math.PI },
      { team: 'TATMADAW', pos: [74, yW(74, -214), -214], yaw: Math.PI },
      { team: 'TATMADAW', pos: [-34, yW(-34, -238), -238], yaw: Math.PI },

      { team: 'EAO', pos: [-56, yW(-56, 214), 214], yaw: 0 },
      { team: 'EAO', pos: [14, yW(14, 220), 220], yaw: 0 },
      { team: 'EAO', pos: [56, yW(56, 214), 214], yaw: 0 },
      { team: 'EAO', pos: [-74, yW(-74, 214), 214], yaw: 0 },
      { team: 'EAO', pos: [96, yW(96, 210), 210], yaw: 0 },
      { team: 'EAO', pos: [34, yW(34, 238), 238], yaw: 0 },
    ];
  }

  if (mapId === 'highland_village') {
    const yV = (x: number, z: number) => sampleHighlandVillageWalkableHeight(x, z) + 0.2;
    return [
      { team: 'TATMADAW', pos: [-156, yV(-156, -186), -186], yaw: -Math.PI * 0.78 },
      { team: 'TATMADAW', pos: [-118, yV(-118, -204), -204], yaw: -Math.PI * 0.85 },
      { team: 'TATMADAW', pos: [-78, yV(-78, -212), -212], yaw: Math.PI * 0.92 },
      { team: 'TATMADAW', pos: [42, yV(42, -202), -202], yaw: Math.PI * 0.88 },
      { team: 'TATMADAW', pos: [96, yV(96, -188), -188], yaw: Math.PI * 0.82 },
      { team: 'TATMADAW', pos: [-38, yV(-38, -224), -224], yaw: Math.PI },

      { team: 'EAO', pos: [156, yV(156, 186), 186], yaw: 0.22 },
      { team: 'EAO', pos: [118, yV(118, 204), 204], yaw: 0.15 },
      { team: 'EAO', pos: [78, yV(78, 212), 212], yaw: 0.08 },
      { team: 'EAO', pos: [-42, yV(-42, 202), 202], yaw: -0.14 },
      { team: 'EAO', pos: [-96, yV(-96, 188), 188], yaw: -0.22 },
      { team: 'EAO', pos: [38, yV(38, 224), 224], yaw: 0 },
    ];
  }

  const [cx, cz] = LANDMARKS.MILITARY_CAMP_CENTER;
  const [vx, vz] = LANDMARKS.VILLAGE_CENTER;

  return [
    { team: 'TATMADAW', pos: [cx - 8, sampleTerrainHeight(cx - 8, cz - 8) + 0.2, cz - 8], yaw: Math.PI * 0.5 },
    { team: 'TATMADAW', pos: [cx + 4, sampleTerrainHeight(cx + 4, cz - 6) + 0.2, cz - 6], yaw: Math.PI * 0.5 },
    { team: 'TATMADAW', pos: [cx - 6, sampleTerrainHeight(cx - 6, cz + 6) + 0.2, cz + 6], yaw: Math.PI * 0.52 },
    { team: 'TATMADAW', pos: [cx + 10, sampleTerrainHeight(cx + 10, cz + 2) + 0.2, cz + 2], yaw: Math.PI * 0.5 },
    { team: 'TATMADAW', pos: [cx + 2, sampleTerrainHeight(cx + 2, cz - 18) + 0.2, cz - 18], yaw: Math.PI * 0.48 },
    { team: 'TATMADAW', pos: [cx - 12, sampleTerrainHeight(cx - 12, cz + 14) + 0.2, cz + 14], yaw: Math.PI * 0.54 },

    { team: 'EAO', pos: [vx + 6, sampleTerrainHeight(vx + 6, vz + 4) + 0.2, vz + 4], yaw: -Math.PI * 0.5 },
    { team: 'EAO', pos: [vx - 4, sampleTerrainHeight(vx - 4, vz - 6) + 0.2, vz - 6], yaw: -Math.PI * 0.5 },
    { team: 'EAO', pos: [vx - 8, sampleTerrainHeight(vx - 8, vz + 10) + 0.2, vz + 10], yaw: -Math.PI * 0.52 },
    { team: 'EAO', pos: [vx + 10, sampleTerrainHeight(vx + 10, vz - 8) + 0.2, vz - 8], yaw: -Math.PI * 0.48 },
    { team: 'EAO', pos: [vx - 12, sampleTerrainHeight(vx - 12, vz + 2) + 0.2, vz + 2], yaw: -Math.PI * 0.5 },
    { team: 'EAO', pos: [vx + 4, sampleTerrainHeight(vx + 4, vz + 16) + 0.2, vz + 16], yaw: -Math.PI * 0.54 },
  ];
}

export interface MultiplayerVehicleSpawnSpec {
  readonly vehicleId: string;
  readonly typeId: SharedVehicleTypeId;
  readonly team: TeamSide;
  readonly pos: readonly [number, number, number];
  readonly yaw: number;
}

export function buildMultiplayerVehicleSpawns(
  mapId: MultiplayerMapId = 'sector_zero'
): readonly MultiplayerVehicleSpawnSpec[] {
  if (mapId === 'bago_east') {
    const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
    const eo = BAGO_EAST_BASES.EAO_OUTPOST;
    const yG = (x: number, z: number) => sampleBagoEastWalkableHeight(x, z) + 0.15;
    return [
      // Myanmar Army Heavy Compound Motor Pool (2 Trucks, Tank, Raptor, Helicopter)
      { vehicleId: 'veh_mm_truck', typeId: 'military_truck', team: 'TATMADAW', pos: [tc.centerX + 18, yG(tc.centerX + 18, tc.centerZ + 4), tc.centerZ + 4], yaw: Math.PI },
      { vehicleId: 'veh_mm_tank', typeId: 'tank', team: 'TATMADAW', pos: [tc.centerX - 14, yG(tc.centerX - 14, tc.centerZ + 22), tc.centerZ + 22], yaw: Math.PI },
      { vehicleId: 'veh_mm_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [tc.centerX + 12, yG(tc.centerX + 12, tc.centerZ + 24), tc.centerZ + 24], yaw: Math.PI },
      { vehicleId: 'veh_mm_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [tc.centerX - 32, yG(tc.centerX - 32, tc.centerZ + 22), tc.centerZ + 22], yaw: Math.PI },
      // Small EAO Outpost Light Mobility (1 Ford Raptor pickup + 1 light troop truck)
      { vehicleId: 'veh_eao_car', typeId: 'ford_raptor', team: 'EAO', pos: [eo.centerX - 14, yG(eo.centerX - 14, eo.centerZ - 16), eo.centerZ - 16], yaw: 0.45 },
      { vehicleId: 'veh_eao_truck', typeId: 'military_truck', team: 'EAO', pos: [eo.centerX + 16, yG(eo.centerX + 16, eo.centerZ - 14), eo.centerZ - 14], yaw: 0.45 },
    ];
  }
  if (mapId === 'border_battlefield') {
    const yB = (x: number, z: number) => sampleBorderBattlefieldWalkableHeight(x, z);
    return [
      { vehicleId: 'veh_mm_truck', typeId: 'military_truck', team: 'TATMADAW', pos: [-236, yB(-236, -6), -6], yaw: -Math.PI * 0.42 },
      { vehicleId: 'veh_mm_tank', typeId: 'tank', team: 'TATMADAW', pos: [-214, yB(-214, 10), 10], yaw: -Math.PI * 0.5 },
      { vehicleId: 'veh_mm_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [-226, yB(-226, 44), 44], yaw: -Math.PI * 0.62 },
      { vehicleId: 'veh_mm_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [-268, yB(-268, 52), 52], yaw: -Math.PI * 0.5 },

      { vehicleId: 'veh_eao_car', typeId: 'ford_raptor', team: 'EAO', pos: [226, yB(226, 36), 36], yaw: Math.PI * 0.62 },
      { vehicleId: 'veh_eao_tank', typeId: 'tank', team: 'EAO', pos: [214, yB(214, -4), -4], yaw: Math.PI * 0.5 },
      { vehicleId: 'veh_eao_truck', typeId: 'military_truck', team: 'EAO', pos: [236, yB(236, -24), -24], yaw: Math.PI * 0.42 },
      { vehicleId: 'veh_eao_heli', typeId: 'helicopter', team: 'EAO', pos: [268, yB(268, 42), 42], yaw: Math.PI * 0.5 },
    ];
  }

  if (mapId === 'city_district') {
    const yC = (x: number, z: number) => sampleCityDistrictWalkableHeight(x, z);
    return [
      { vehicleId: 'veh_mm_truck', typeId: 'military_truck', team: 'TATMADAW', pos: [-38, yC(-38, -206), -206], yaw: Math.PI },
      { vehicleId: 'veh_mm_tank', typeId: 'tank', team: 'TATMADAW', pos: [-4, yC(-4, -206), -206], yaw: Math.PI },
      { vehicleId: 'veh_mm_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [38, yC(38, -206), -206], yaw: Math.PI },
      { vehicleId: 'veh_mm_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [-72, yC(-72, -224), -224], yaw: Math.PI },

      { vehicleId: 'veh_eao_car', typeId: 'ford_raptor', team: 'EAO', pos: [-38, yC(-38, 206), 206], yaw: 0 },
      { vehicleId: 'veh_eao_tank', typeId: 'tank', team: 'EAO', pos: [4, yC(4, 206), 206], yaw: 0 },
      { vehicleId: 'veh_eao_truck', typeId: 'military_truck', team: 'EAO', pos: [38, yC(38, 206), 206], yaw: 0 },
      { vehicleId: 'veh_eao_heli', typeId: 'helicopter', team: 'EAO', pos: [72, yC(72, 224), 224], yaw: 0 },
    ];
  }

  if (mapId === 'highland_village') {
    const yH = (x: number, z: number) => sampleHighlandVillageWalkableHeight(x, z);
    return [
      { vehicleId: 'veh_mm_truck', typeId: 'military_truck', team: 'TATMADAW', pos: [-104, yH(-104, -196), -196], yaw: Math.PI * 0.85 },
      { vehicleId: 'veh_mm_tank', typeId: 'tank', team: 'TATMADAW', pos: [-48, yH(-48, -206), -206], yaw: Math.PI },
      { vehicleId: 'veh_mm_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [28, yH(28, -196), -196], yaw: -Math.PI * 0.85 },
      { vehicleId: 'veh_mm_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [-146, yH(-146, -212), -212], yaw: Math.PI * 0.78 },

      { vehicleId: 'veh_eao_car', typeId: 'ford_raptor', team: 'EAO', pos: [-28, yH(-28, 196), 196], yaw: Math.PI * 0.15 },
      { vehicleId: 'veh_eao_tank', typeId: 'tank', team: 'EAO', pos: [48, yH(48, 206), 206], yaw: 0 },
      { vehicleId: 'veh_eao_truck', typeId: 'military_truck', team: 'EAO', pos: [104, yH(104, 196), 196], yaw: -Math.PI * 0.15 },
      { vehicleId: 'veh_eao_heli', typeId: 'helicopter', team: 'EAO', pos: [146, yH(146, 212), 212], yaw: -Math.PI * 0.22 },
    ];
  }

  // Sector Zero: opposite NE and SW forward camps & helipads (~225m separation)
  return [
    { vehicleId: 'veh_mm_truck', typeId: 'military_truck', team: 'TATMADAW', pos: [76, sampleTerrainHeight(76, -54), -54], yaw: Math.PI * 0.7 },
    { vehicleId: 'veh_mm_tank', typeId: 'tank', team: 'TATMADAW', pos: [66, sampleTerrainHeight(66, -38), -38], yaw: Math.PI * 0.65 },
    { vehicleId: 'veh_mm_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [88, sampleTerrainHeight(88, -44), -44], yaw: Math.PI * 0.68 },
    { vehicleId: 'veh_mm_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [98, sampleTerrainHeight(98, -74), -74], yaw: Math.PI * 0.72 },

    { vehicleId: 'veh_eao_car', typeId: 'ford_raptor', team: 'EAO', pos: [-76, sampleTerrainHeight(-76, 54), 54], yaw: -Math.PI * 0.3 },
    { vehicleId: 'veh_eao_tank', typeId: 'tank', team: 'EAO', pos: [-66, sampleTerrainHeight(-66, 38), 38], yaw: -Math.PI * 0.35 },
    { vehicleId: 'veh_eao_truck', typeId: 'military_truck', team: 'EAO', pos: [-88, sampleTerrainHeight(-88, 44), 44], yaw: -Math.PI * 0.32 },
    { vehicleId: 'veh_eao_heli', typeId: 'helicopter', team: 'EAO', pos: [-98, sampleTerrainHeight(-98, 74), 74], yaw: -Math.PI * 0.28 },
  ];
}

/**
 * Zombie Outbreak Convoy Motor Pool:
 * Spawns 3× 6×6 Military Troop Carrier Trucks (24 seats total) + Ford Raptor + 105mm Tank + Helicopter
 * neatly staged at the allied survivor base so players can load up to 24 allied soldiers and roll out!
 */
export function buildZombieConvoyVehicleSpawns(
  mapId: MultiplayerMapId = 'city_district'
): readonly MultiplayerVehicleSpawnSpec[] {
  if (mapId === 'bago_east') {
    const tb = BAGO_EAST_V1_SERVER_BUNDLE.tacticalPoints.tatmadawBase;
    const yG = (x: number, z: number) => sampleBagoEastWalkableHeight(x, z) + 0.15;
    return [
      { vehicleId: 'veh_zom_truck_1', typeId: 'military_truck', team: 'TATMADAW', pos: [tb[0] + 8, yG(tb[0] + 8, tb[2] - 8), tb[2] - 8], yaw: -Math.PI * 0.5 },
      { vehicleId: 'veh_zom_truck_2', typeId: 'military_truck', team: 'TATMADAW', pos: [tb[0] + 8, yG(tb[0] + 8, tb[2] + 6), tb[2] + 6], yaw: -Math.PI * 0.5 },
      { vehicleId: 'veh_zom_truck_3', typeId: 'military_truck', team: 'TATMADAW', pos: [tb[0] + 20, yG(tb[0] + 20, tb[2]), tb[2]], yaw: -Math.PI * 0.5 },
      { vehicleId: 'veh_zom_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [tb[0] - 10, yG(tb[0] - 10, tb[2] + 8), tb[2] + 8], yaw: -Math.PI * 0.5 },
    ];
  }
  if (mapId === 'city_district') {
    const yC = (x: number, z: number) => sampleCityDistrictWalkableHeight(x, z);
    return [
      { vehicleId: 'veh_zom_truck_1', typeId: 'military_truck', team: 'TATMADAW', pos: [-40, yC(-40, -196), -196], yaw: Math.PI },
      { vehicleId: 'veh_zom_truck_2', typeId: 'military_truck', team: 'TATMADAW', pos: [-24, yC(-24, -196), -196], yaw: Math.PI },
      { vehicleId: 'veh_zom_truck_3', typeId: 'military_truck', team: 'TATMADAW', pos: [-8, yC(-8, -196), -196], yaw: Math.PI },
      { vehicleId: 'veh_zom_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [16, yC(16, -200), -200], yaw: Math.PI },
      { vehicleId: 'veh_zom_tank', typeId: 'tank', team: 'TATMADAW', pos: [34, yC(34, -202), -202], yaw: Math.PI },
      { vehicleId: 'veh_zom_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [-72, yC(-72, -220), -220], yaw: Math.PI },
    ];
  }

  if (mapId === 'highland_village') {
    const yH = (x: number, z: number) => sampleHighlandVillageWalkableHeight(x, z);
    return [
      { vehicleId: 'veh_zom_truck_1', typeId: 'military_truck', team: 'TATMADAW', pos: [-96, yH(-96, -194), -194], yaw: Math.PI * 0.9 },
      { vehicleId: 'veh_zom_truck_2', typeId: 'military_truck', team: 'TATMADAW', pos: [-78, yH(-78, -198), -198], yaw: Math.PI * 0.94 },
      { vehicleId: 'veh_zom_truck_3', typeId: 'military_truck', team: 'TATMADAW', pos: [-60, yH(-60, -200), -200], yaw: Math.PI },
      { vehicleId: 'veh_zom_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [-38, yH(-38, -200), -200], yaw: Math.PI },
      { vehicleId: 'veh_zom_tank', typeId: 'tank', team: 'TATMADAW', pos: [-16, yH(-16, -202), -202], yaw: Math.PI },
      { vehicleId: 'veh_zom_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [-138, yH(-138, -210), -210], yaw: Math.PI * 0.8 },
    ];
  }

  if (mapId === 'border_battlefield') {
    const yB = (x: number, z: number) => sampleBorderBattlefieldWalkableHeight(x, z);
    return [
      { vehicleId: 'veh_zom_truck_1', typeId: 'military_truck', team: 'TATMADAW', pos: [-234, yB(-234, -4), -4], yaw: -Math.PI * 0.48 },
      { vehicleId: 'veh_zom_truck_2', typeId: 'military_truck', team: 'TATMADAW', pos: [-234, yB(-234, 14), 14], yaw: -Math.PI * 0.5 },
      { vehicleId: 'veh_zom_truck_3', typeId: 'military_truck', team: 'TATMADAW', pos: [-234, yB(-234, 32), 32], yaw: -Math.PI * 0.52 },
      { vehicleId: 'veh_zom_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [-216, yB(-216, 42), 42], yaw: -Math.PI * 0.55 },
      { vehicleId: 'veh_zom_tank', typeId: 'tank', team: 'TATMADAW', pos: [-212, yB(-212, 6), 6], yaw: -Math.PI * 0.5 },
      { vehicleId: 'veh_zom_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [-268, yB(-268, 52), 52], yaw: -Math.PI * 0.5 },
    ];
  }

  return [
    { vehicleId: 'veh_zom_truck_1', typeId: 'military_truck', team: 'TATMADAW', pos: [74, sampleTerrainHeight(74, -56), -56], yaw: Math.PI * 0.7 },
    { vehicleId: 'veh_zom_truck_2', typeId: 'military_truck', team: 'TATMADAW', pos: [88, sampleTerrainHeight(88, -48), -48], yaw: Math.PI * 0.7 },
    { vehicleId: 'veh_zom_truck_3', typeId: 'military_truck', team: 'TATMADAW', pos: [60, sampleTerrainHeight(60, -64), -64], yaw: Math.PI * 0.7 },
    { vehicleId: 'veh_zom_car', typeId: 'ford_raptor', team: 'TATMADAW', pos: [82, sampleTerrainHeight(82, -34), -34], yaw: Math.PI * 0.65 },
    { vehicleId: 'veh_zom_tank', typeId: 'tank', team: 'TATMADAW', pos: [64, sampleTerrainHeight(64, -38), -38], yaw: Math.PI * 0.65 },
    { vehicleId: 'veh_zom_heli', typeId: 'helicopter', team: 'TATMADAW', pos: [98, sampleTerrainHeight(98, -74), -74], yaw: Math.PI * 0.72 },
  ];
}

export function buildDuelSpawns(
  mapId: MultiplayerMapId = 'sector_zero'
): readonly MultiplayerSpawnSpec[] {
  if (mapId === 'bago_east') {
    const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
    const eo = BAGO_EAST_BASES.EAO_OUTPOST;
    const yG = (x: number, z: number) => sampleBagoEastWalkableHeight(x, z) + 0.22;
    return [
      { team: 'TATMADAW', pos: [tc.centerX, yG(tc.centerX, tc.centerZ + 14), tc.centerZ + 14], yaw: -Math.PI * 0.8 },
      { team: 'EAO', pos: [eo.centerX, yG(eo.centerX, eo.centerZ - 4), eo.centerZ - 4], yaw: 0.45 },
      { team: 'TATMADAW', pos: [tc.centerX - 8, yG(tc.centerX - 8, tc.centerZ + 12), tc.centerZ + 12], yaw: -Math.PI * 0.8 },
      { team: 'EAO', pos: [eo.centerX + 5, yG(eo.centerX + 5, eo.centerZ - 4), eo.centerZ - 4], yaw: 0.45 },
    ];
  }
  if (mapId === 'border_battlefield') {
    const yB = (x: number, z: number) => sampleBorderBattlefieldWalkableHeight(x, z) + 0.16;
    return [
      { team: 'TATMADAW', pos: [-248, yB(-248, 24), 24], yaw: -Math.PI * 0.5 },
      { team: 'EAO', pos: [248, yB(248, 12), 12], yaw: Math.PI * 0.5 },
      { team: 'TATMADAW', pos: [-246, yB(-246, 16), 16], yaw: -Math.PI * 0.5 },
      { team: 'EAO', pos: [246, yB(246, 4), 4], yaw: Math.PI * 0.5 },
    ];
  }

  if (mapId === 'city_district') {
    const yC = (x: number, z: number) => sampleCityDistrictWalkableHeight(x, z) + 0.16;
    return [
      { team: 'TATMADAW', pos: [-56, yC(-56, -214), -214], yaw: Math.PI },
      { team: 'EAO', pos: [56, yC(56, 214), 214], yaw: 0 },
      { team: 'TATMADAW', pos: [56, yC(56, -214), -214], yaw: Math.PI },
      { team: 'EAO', pos: [-56, yC(-56, 214), 214], yaw: 0 },
    ];
  }

  if (mapId === 'highland_village') {
    const yH = (x: number, z: number) => sampleHighlandVillageWalkableHeight(x, z) + 0.16;
    return [
      { team: 'TATMADAW', pos: [-118, yH(-118, -204), -204], yaw: -Math.PI * 0.85 },
      { team: 'EAO', pos: [118, yH(118, 204), 204], yaw: 0.15 },
      { team: 'TATMADAW', pos: [96, yH(96, -188), -188], yaw: Math.PI * 0.82 },
      { team: 'EAO', pos: [-96, yH(-96, 188), 188], yaw: -0.22 },
    ];
  }

  const sBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
  const bz = LANDMARKS.SOUTH_BRIDGE_Z;
  return [
    {
      team: 'TATMADAW',
      pos: [sBridgeX + 18, sampleWalkableSurfaceHeight(sBridgeX + 18, bz) + 0.12, bz],
      yaw: Math.PI * 0.5,
    },
    {
      team: 'EAO',
      pos: [sBridgeX - 18, sampleWalkableSurfaceHeight(sBridgeX - 18, bz) + 0.12, bz],
      yaw: -Math.PI * 0.5,
    },
    {
      team: 'TATMADAW',
      pos: [sBridgeX + 20, sampleWalkableSurfaceHeight(sBridgeX + 20, bz - 0.5) + 0.12, bz - 0.5],
      yaw: Math.PI * 0.5,
    },
    {
      team: 'EAO',
      pos: [sBridgeX - 20, sampleWalkableSurfaceHeight(sBridgeX - 20, bz + 0.5) + 0.12, bz + 0.5],
      yaw: -Math.PI * 0.5,
    },
  ];
}
