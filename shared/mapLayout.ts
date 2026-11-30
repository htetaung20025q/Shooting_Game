import {
  LANDMARKS,
  sampleRiverCenterX,
  sampleTerrainHeight,
  sampleWalkableSurfaceHeight,
} from './terrainMath.js';
import type { TeamSide } from './multiplayerTypes.js';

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

export function buildTeamBattleSpawns(): readonly MultiplayerSpawnSpec[] {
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

export function buildDuelSpawns(): readonly MultiplayerSpawnSpec[] {
  const sBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
  const bz = LANDMARKS.SOUTH_BRIDGE_Z;
  return [
    {
      team: 'TATMADAW',
      pos: [sBridgeX + 11.5, sampleWalkableSurfaceHeight(sBridgeX + 11.5, bz) + 0.12, bz],
      yaw: Math.PI * 0.5,
    },
    {
      team: 'EAO',
      pos: [sBridgeX - 11.5, sampleWalkableSurfaceHeight(sBridgeX - 11.5, bz) + 0.12, bz],
      yaw: -Math.PI * 0.5,
    },
    {
      team: 'TATMADAW',
      pos: [sBridgeX + 13.5, sampleWalkableSurfaceHeight(sBridgeX + 13.5, bz - 0.5) + 0.12, bz - 0.5],
      yaw: Math.PI * 0.5,
    },
    {
      team: 'EAO',
      pos: [sBridgeX - 13.5, sampleWalkableSurfaceHeight(sBridgeX - 13.5, bz + 0.5) + 0.12, bz + 0.5],
      yaw: -Math.PI * 0.5,
    },
  ];
}
