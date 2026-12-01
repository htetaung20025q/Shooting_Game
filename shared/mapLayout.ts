import {
  CITY_DISTRICT_BRIDGES,
  HIGHLAND_VILLAGE_BRIDGE_ZS,
  LANDMARKS,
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
  readonly serverSurfaceType: 'concrete' | 'metal' | 'dirt';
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
  readonly serverSurfaceType: 'concrete' | 'metal' | 'dirt';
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
  readonly surfaceType: 'concrete' | 'metal' | 'dirt';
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

function toServerSurface(surface: BlueprintSurface): 'concrete' | 'metal' | 'dirt' {
  if (surface === 'gunmetal' || surface === 'corrugated') return 'metal';
  if (surface === 'laterite' || surface === 'forest_floor' || surface === 'timber') return 'dirt';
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

export function buildMapServerColliders(mapId: MultiplayerMapId = 'sector_zero'): readonly ColliderBoxSpec[] {
  if (mapId === 'sector_zero') {
    return buildSectorZeroServerColliders();
  }
  const bp = mapId === 'city_district' ? buildCityDistrictBlueprint() : buildHighlandVillageBlueprint();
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

export function buildDuelSpawns(
  mapId: MultiplayerMapId = 'sector_zero'
): readonly MultiplayerSpawnSpec[] {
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
