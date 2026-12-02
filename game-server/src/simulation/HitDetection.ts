import type { ColliderBoxSpec } from '../../../shared/mapLayout.js';
import { sampleMapTerrainHeight } from '../../../shared/terrainMath.js';
import {
  SIMULATION_CONSTANTS,
  type HitboxZone,
  type MultiplayerMapId,
  type PlayerStance,
} from '../../../shared/multiplayerTypes.js';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TargetPlayerSnapshot {
  readonly playerId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly stance: PlayerStance;
}

export interface PlayerRayHitResult {
  readonly playerId: string;
  readonly distance: number;
  readonly zone: HitboxZone;
  readonly point: Vec3;
}

/**
 * Computes unit look direction matching Three.js camera Euler('YXZ') order (pitch=x, yaw=y).
 */
export function forwardVectorFromAngles(yaw: number, pitch: number): Vec3 {
  const cosP = Math.cos(pitch);
  return {
    x: -cosP * Math.sin(yaw),
    y: Math.sin(pitch),
    z: -cosP * Math.cos(yaw),
  };
}

function intersectRayObb(
  origin: Vec3,
  dir: Vec3,
  box: ColliderBoxSpec,
  maxDist: number
): number | null {
  const relX = origin.x - box.pos[0];
  const relY = origin.y - box.pos[1];
  const relZ = origin.z - box.pos[2];

  const cos = Math.cos(box.rotY);
  const sin = Math.sin(box.rotY);

  const localOx = relX * cos - relZ * sin;
  const localOy = relY;
  const localOz = relX * sin + relZ * cos;

  const localDx = dir.x * cos - dir.z * sin;
  const localDy = dir.y;
  const localDz = dir.x * sin + dir.z * cos;

  let tMin = 0;
  let tMax = maxDist;

  const axes: ReadonlyArray<readonly [number, number, number]> = [
    [localOx, localDx, box.halfExtents[0]],
    [localOy, localDy, box.halfExtents[1]],
    [localOz, localDz, box.halfExtents[2]],
  ];

  for (const [o, d, h] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < -h || o > h) return null;
      continue;
    }
    let t1 = (-h - o) / d;
    let t2 = (h - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin > 0 && tMin <= maxDist ? tMin : null;
}

function intersectRaySphere(
  origin: Vec3,
  dir: Vec3,
  center: Vec3,
  radius: number,
  maxDist: number
): number | null {
  const ocX = origin.x - center.x;
  const ocY = origin.y - center.y;
  const ocZ = origin.z - center.z;
  const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t = -b - sqrtD;
  if (t > 0.02 && t <= maxDist) return t;
  const tFar = -b + sqrtD;
  return tFar > 0.02 && tFar <= maxDist ? tFar : null;
}

function intersectRayVerticalCylinder(
  origin: Vec3,
  dir: Vec3,
  baseCenter: Vec3,
  height: number,
  radius: number,
  maxDist: number
): number | null {
  const dx = origin.x - baseCenter.x;
  const dz = origin.z - baseCenter.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-8) {
    if (dx * dx + dz * dz > radius * radius) return null;
    if (dir.y > 0) {
      const t = (baseCenter.y - origin.y) / dir.y;
      return t > 0 && t <= maxDist ? t : null;
    }
    if (dir.y < 0) {
      const t = (baseCenter.y + height - origin.y) / dir.y;
      return t > 0 && t <= maxDist ? t : null;
    }
    return null;
  }

  const b = 2 * (dx * dir.x + dz * dir.z);
  const c = dx * dx + dz * dz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);

  for (const t of [t1, t2]) {
    if (t > 0.02 && t <= maxDist) {
      const hitY = origin.y + dir.y * t;
      if (hitY >= baseCenter.y && hitY <= baseCenter.y + height) {
        return t;
      }
    }
  }
  return null;
}

/**
 * Authoritative World Occlusion + Lag-Compensated 3-Zone Articulated Soldier Hitbox Raycaster.
 */
export class HitDetectionSystem {
  public castWorldRayDistance(
    origin: Vec3,
    dir: Vec3,
    colliders: readonly ColliderBoxSpec[],
    maxDist: number,
    mapId: MultiplayerMapId = 'sector_zero'
  ): number {
    let closest = maxDist;

    for (const box of colliders) {
      const t = intersectRayObb(origin, dir, box, closest);
      if (t !== null && t < closest) {
        closest = t;
      }
    }

    // Coarse-to-fine heightfield terrain ray march (1.0m steps, refined 0.2m)
    const step = 1.0;
    let prevT = 0;
    for (let t = step; t <= closest; t += step) {
      const px = origin.x + dir.x * t;
      const py = origin.y + dir.y * t;
      const pz = origin.z + dir.z * t;
      const terrainY = sampleMapTerrainHeight(mapId, px, pz);
      if (py <= terrainY) {
        let fineT = prevT;
        for (let ft = prevT + 0.2; ft <= t; ft += 0.2) {
          const fx = origin.x + dir.x * ft;
          const fy = origin.y + dir.y * ft;
          const fz = origin.z + dir.z * ft;
          if (fy <= sampleMapTerrainHeight(mapId, fx, fz)) {
            fineT = ft;
            break;
          }
        }
        return Math.min(closest, fineT);
      }
      prevT = t;
    }

    return closest;
  }

  public raycastPlayers(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    targets: readonly TargetPlayerSnapshot[]
  ): PlayerRayHitResult | null {
    let best: PlayerRayHitResult | null = null;

    for (const target of targets) {
      const limit = best ? best.distance : maxDist;
      const crouchScale =
        target.stance === 'PRONE' ? 0.36 : target.stance === 'CROUCH' ? 0.68 : 1.0;

      // Exact proportions matching OperatorRigVisual (1.81m standing)
      const headRadius = 0.21;
      const headCenterY =
        target.stance === 'PRONE' ? target.y + 0.44 : target.y + 1.66 * crouchScale;
      const headT = intersectRaySphere(
        origin,
        dir,
        { x: target.x, y: headCenterY, z: target.z },
        headRadius,
        limit
      );
      if (headT !== null) {
        best = {
          playerId: target.playerId,
          distance: headT,
          zone: 'HEAD',
          point: {
            x: origin.x + dir.x * headT,
            y: origin.y + dir.y * headT,
            z: origin.z + dir.z * headT,
          },
        };
        continue;
      }

      const torsoBaseY = target.y + 0.88 * crouchScale;
      const torsoHeight = 0.64 * crouchScale;
      const torsoT = intersectRayVerticalCylinder(
        origin,
        dir,
        { x: target.x, y: torsoBaseY, z: target.z },
        torsoHeight,
        0.34,
        limit
      );
      if (torsoT !== null) {
        best = {
          playerId: target.playerId,
          distance: torsoT,
          zone: 'TORSO',
          point: {
            x: origin.x + dir.x * torsoT,
            y: origin.y + dir.y * torsoT,
            z: origin.z + dir.z * torsoT,
          },
        };
        continue;
      }

      const limbHeight = 0.88 * crouchScale;
      const limbT = intersectRayVerticalCylinder(
        origin,
        dir,
        { x: target.x, y: target.y, z: target.z },
        limbHeight,
        SIMULATION_CONSTANTS.PLAYER_CAPSULE_RADIUS,
        limit
      );
      if (limbT !== null) {
        best = {
          playerId: target.playerId,
          distance: limbT,
          zone: 'LIMB',
          point: {
            x: origin.x + dir.x * limbT,
            y: origin.y + dir.y * limbT,
            z: origin.z + dir.z * limbT,
          },
        };
      }
    }

    return best;
  }

  public getPlayerEyeOrigin(x: number, y: number, z: number, stance: PlayerStance): Vec3 {
    const eyeHeight =
      stance === 'PRONE'
        ? SIMULATION_CONSTANTS.PLAYER_PRONE_EYE_HEIGHT
        : stance === 'CROUCH'
          ? SIMULATION_CONSTANTS.PLAYER_CROUCH_EYE_HEIGHT
          : SIMULATION_CONSTANTS.PLAYER_STAND_EYE_HEIGHT;
    return { x, y: y + eyeHeight, z };
  }
}
