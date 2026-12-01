import * as THREE from 'three';
import type { TacticalMapDefinition } from '../map/MapTypes';

export type SquadFormationType = 'WEDGE' | 'COLUMN' | 'LINE';

export interface NavBridgeNode {
  readonly x: number;
  readonly z: number;
  readonly halfWidth?: number;
}

export interface NavNeighborAgent {
  readonly id: string;
  readonly pos: THREE.Vector3;
}

const WEDGE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2.8, 2.4],
  [2.8, 2.4],
  [0.0, 4.2],
  [-5.2, 4.6],
  [5.2, 4.6],
  [-2.8, 6.8],
  [2.8, 6.8],
  [-5.8, 7.2],
  [5.8, 7.2],
  [0.0, 9.0],
];

const COLUMN_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.0, 2.5],
  [0.6, 5.0],
  [-0.6, 7.5],
  [0.4, 10.0],
  [-0.4, 12.5],
  [0.5, 15.0],
];

const LINE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-3.0, 1.2],
  [3.0, 1.2],
  [-6.0, 1.8],
  [6.0, 1.8],
  [-9.0, 2.4],
  [9.0, 2.4],
];

/**
 * Terrain-Aware Tactical Squad Pathfinding, Bridge Routing, Formation Layout,
 * and Local Obstacle/Agent Collision Avoidance.
 */
export class SquadNavigation {
  public computeFormationTarget(
    leaderPos: THREE.Vector3,
    leaderYaw: number,
    slotIndex: number,
    formation: SquadFormationType = 'WEDGE'
  ): readonly [number, number] {
    const table =
      formation === 'COLUMN'
        ? COLUMN_OFFSETS
        : formation === 'LINE'
          ? LINE_OFFSETS
          : WEDGE_OFFSETS;
    const [offRight, offBack] = table[slotIndex % table.length];
    const cosY = Math.cos(leaderYaw);
    const sinY = Math.sin(leaderYaw);
    const tx = leaderPos.x + offRight * cosY + offBack * sinY;
    const tz = leaderPos.z - offRight * sinY + offBack * cosY;
    return [tx, tz];
  }

  /**
   * Routes squadmates cleanly across the nearest river bridge when `from` and `goal`
   * lie on opposite sides of the winding river channel.
   */
  public resolveRiverBridgeWaypoint(
    fromX: number,
    fromZ: number,
    goalX: number,
    goalZ: number,
    bridges: ReadonlyArray<NavBridgeNode>,
    sampleRiverCenterX: (z: number) => number
  ): readonly [number, number] {
    if (bridges.length === 0) return [goalX, goalZ];
    const fromSide = fromX - sampleRiverCenterX(fromZ);
    const goalSide = goalX - sampleRiverCenterX(goalZ);
    if (fromSide * goalSide >= -2.5) {
      return [goalX, goalZ];
    }

    // Pick bridge minimizing total travel distance from agent -> bridge -> goal
    let bestBridge = bridges[0];
    let bestScore = Infinity;
    for (const br of bridges) {
      const score =
        Math.hypot(br.x - fromX, br.z - fromZ) + Math.hypot(goalX - br.x, goalZ - br.z);
      if (score < bestScore) {
        bestScore = score;
        bestBridge = br;
      }
    }

    const distToBridge = Math.hypot(bestBridge.x - fromX, bestBridge.z - fromZ);
    if (distToBridge > 4.2) {
      return [bestBridge.x, bestBridge.z];
    }
    return [goalX, goalZ];
  }

  /**
   * Steers an agent along `(desiredDirX, desiredDirZ)` while applying smooth tangential
   * obstacle avoidance around buildings/props and separation from squadmates.
   */
  public computeAvoidanceSteering(
    x: number,
    z: number,
    desiredDirX: number,
    desiredDirZ: number,
    mapDef: TacticalMapDefinition,
    neighbors: ReadonlyArray<NavNeighborAgent>,
    selfId: string,
    agentRadius = 0.65
  ): readonly [number, number] {
    let steerX = desiredDirX;
    let steerZ = desiredDirZ;

    // 1. Repulsion & tangent deflection around vertical walls & structural blocks (skip flat road/floor slabs!)
    for (const blk of mapDef.blocks) {
      if (blk.surface === 'water' || blk.invisible || blk.size[1] <= 0.45) continue;
      const hx = blk.size[0] * 0.5 + agentRadius + 0.45;
      const hz = blk.size[2] * 0.5 + agentRadius + 0.45;
      const dx = x - blk.pos[0];
      const dz = z - blk.pos[2];
      if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
        const penX = hx - Math.abs(dx);
        const penZ = hz - Math.abs(dz);
        if (penX < penZ) {
          steerX += (dx >= 0 ? 1 : -1) * 1.45;
          steerZ += Math.sign(desiredDirZ || 1) * 0.55;
        } else {
          steerZ += (dz >= 0 ? 1 : -1) * 1.45;
          steerX += Math.sign(desiredDirX || 1) * 0.55;
        }
      }
    }

    for (const prop of mapDef.props) {
      if (prop.modelPath.includes('bridge') || prop.modelPath.includes('wire')) continue;
      const pr = Math.max(prop.colliderHalfExtents[0], prop.colliderHalfExtents[2]) + agentRadius + 0.35;
      const dx = x - prop.pos[0];
      const dz = z - prop.pos[2];
      const dist = Math.hypot(dx, dz);
      if (dist < pr && dist > 1e-4) {
        const strength = ((pr - dist) / pr) * 1.65;
        const nx = dx / dist;
        const nz = dz / dist;
        // Blend outward normal + tangential slide around circular obstacle
        const tangentSign = nx * desiredDirZ - nz * desiredDirX >= 0 ? 1 : -1;
        steerX += nx * strength - nz * tangentSign * 0.65;
        steerZ += nz * strength + nx * tangentSign * 0.65;
      }
    }

    // 2. Agent-to-agent personal-space separation so squadmates never stack onto one point
    const sepRadius = 1.65;
    for (const nb of neighbors) {
      if (nb.id === selfId) continue;
      const dx = x - nb.pos.x;
      const dz = z - nb.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < sepRadius && d > 1e-4) {
        const weight = ((sepRadius - d) / sepRadius) * 1.15;
        steerX += (dx / d) * weight;
        steerZ += (dz / d) * weight;
      }
    }

    const mag = Math.hypot(steerX, steerZ);
    if (mag < 1e-4) return [desiredDirX, desiredDirZ];
    return [steerX / mag, steerZ / mag];
  }
}
