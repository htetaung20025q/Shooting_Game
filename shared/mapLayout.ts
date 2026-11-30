import { LANDMARKS, sampleRiverCenterX, sampleTerrainHeight } from './terrainMath.js';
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
 * Deterministic oriented-box world colliders extracted from SectorZeroMap (Bago Yoma Forest Valley)
 * for server-authoritative movement clamping and hitscan occlusion checks.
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

  // Two walkable wooden bridges & side railings (ramps handled smoothly via sampleWalkableSurfaceHeight)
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

  // Rural Myanmar Stilt Village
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

  // Fortified Military Camp HQ Barracks & Structures
  const [cx, cz] = LANDMARKS.MILITARY_CAMP_CENTER;
  const cFloor = sampleTerrainHeight(cx, cz);
  const bZ = cz + 15;
  pushBox([cx, cFloor + 0.18, bZ], [16.6, 0.36, 9.6], 'concrete');
  pushBox([cx, cFloor + 2.02, bZ + 4.35], [16.0, 3.35, 0.42], 'concrete');
  for (const sideSign of [-1, 1]) {
    const wx = cx + sideSign * 7.82;
    pushBox([wx, cFloor + 1.05, bZ], [0.42, 1.42, 8.6], 'concrete');
    pushBox([wx, cFloor + 3.22, bZ], [0.42, 0.95, 8.6], 'concrete');
    const fx = cx + sideSign * 4.95;
    pushBox([fx, cFloor + 1.05, bZ - 4.35], [6.1, 1.42, 0.42], 'concrete');
    pushBox([fx, cFloor + 3.22, bZ - 4.35], [6.1, 0.95, 0.42], 'concrete');
  }
  pushBox([cx, cFloor + 3.82, bZ], [17.4, 0.24, 10.6], 'metal');

  // Non-destructible heavy cover: Watchtower, Vehicles & Shipping Containers (blocking LOS & movement)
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
  pushPropCollider(cx - 2, cz + 1, -0.45, [1.35, 1.18, 3.25], [0, 1.18, 0], 'metal');
  pushPropCollider(cx - 18, cz - 2, 0.32, [1.28, 1.45, 3.15], [0, 1.45, 0], 'metal');
  pushPropCollider(cx + 3, cz - 22, -1.25, [1.28, 1.45, 3.15], [0, 1.45, 0], 'metal');
  pushPropCollider(cx + 19, cz - 7, 0.15, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  pushPropCollider(cx - 21, cz - 14, -0.2, [1.22, 1.3, 3.02], [0, 1.3, 0], 'metal');
  pushPropCollider(-18, 25, 1.32, [1.35, 1.18, 3.25], [0, 1.18, 0], 'metal');

  // Ancient Mossy Brick Jungle Temple Ruins
  const [rx, rz] = LANDMARKS.RUINS_CENTER;
  const rFloor = sampleTerrainHeight(rx, rz);
  pushBox([rx, rFloor + 0.16, rz], [18.8, 0.32, 18.8], 'concrete');
  pushBox([rx - 8.6, rFloor + 1.6, rz - 4.0], [0.78, 3.2, 8.8], 'concrete');
  pushBox([rx + 8.6, rFloor + 1.3, rz + 3.5], [0.78, 2.6, 9.6], 'concrete');
  pushBox([rx - 3.0, rFloor + 1.9, rz - 8.6], [9.4, 3.8, 0.78], 'concrete');
  pushBox([rx + 3.5, rFloor + 0.9, rz + 8.6], [8.4, 1.8, 0.78], 'concrete');
  pushBox([rx, rFloor + 1.22, rz], [3.0, 0.84, 1.3], 'concrete');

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
      pos: [sBridgeX + 7.5, 0.75, bz],
      yaw: Math.PI * 0.5,
    },
    {
      team: 'EAO',
      pos: [sBridgeX - 7.5, 0.75, bz],
      yaw: -Math.PI * 0.5,
    },
    {
      team: 'TATMADAW',
      pos: [sBridgeX + 5.5, 0.75, bz - 0.4],
      yaw: Math.PI * 0.5,
    },
    {
      team: 'EAO',
      pos: [sBridgeX - 5.5, 0.75, bz + 0.4],
      yaw: -Math.PI * 0.5,
    },
  ];
}
