import type { PbrSurfaceName } from '../renderer/AssetRegistry';
import type { TeamId } from '../../contracts/game.contracts';

export interface StaticBoxBlock {
  readonly id: string;
  readonly pos: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly rotY?: number;
  readonly surface: PbrSurfaceName | 'glass' | 'water';
  readonly tintHex?: number;
  readonly castShadow?: boolean;
  readonly invisible?: boolean;
}

export interface PropPlacement {
  readonly id: string;
  readonly modelPath: string;
  readonly pos: readonly [number, number, number];
  readonly rotY: number;
  readonly colliderHalfExtents: readonly [number, number, number];
  readonly colliderCenterOffset: readonly [number, number, number];
  readonly destructible?: {
    readonly hp: number;
    readonly explosive: boolean;
    readonly explosionRadius?: number;
    readonly explosionDamage?: number;
  };
}

export interface SpawnPoint {
  readonly team: TeamId;
  readonly pos: readonly [number, number, number];
  readonly yaw: number;
}

export interface TacticalCoverNode {
  readonly id: string;
  readonly pos: readonly [number, number, number];
  readonly crouchCover: boolean;
}

export interface PatrolRoute {
  readonly id: string;
  readonly waypoints: readonly (readonly [number, number, number])[];
}

export interface CaptureZoneDef {
  readonly id: string;
  readonly label: string;
  readonly pos: readonly [number, number, number];
  readonly radius: number;
}

export interface RangeTargetDef {
  readonly id: string;
  readonly basePos: readonly [number, number, number];
  readonly strafeSpan: number;
  readonly speed: number;
}

export interface TacticalMapDefinition {
  readonly id: string;
  readonly name: string;
  readonly boundsHalfExtent: number;
  readonly boundsHalfX?: number;
  readonly boundsHalfZ?: number;
  readonly blocks: readonly StaticBoxBlock[];
  readonly props: readonly PropPlacement[];
  readonly spawns: readonly SpawnPoint[];
  readonly coverNodes: readonly TacticalCoverNode[];
  readonly patrolRoutes: readonly PatrolRoute[];
  readonly dominationZones: readonly CaptureZoneDef[];
  readonly flagBases: {
    readonly TATMADAW: readonly [number, number, number];
    readonly EAO: readonly [number, number, number];
  };
  readonly rangeTargets: readonly RangeTargetDef[];
}
