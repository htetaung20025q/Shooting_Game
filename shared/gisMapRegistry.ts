import type { MultiplayerMapId } from './multiplayerTypes.js';

export interface GisCityMapRegistration {
  readonly mapId: MultiplayerMapId;
  readonly mapVersion: string;
  readonly manifestBaseUrl: string;
  readonly displayName: string;
  readonly displayNameMy: string;
  readonly attributions: readonly string[];
}

export interface GisServerColliderSpec {
  readonly id: string;
  readonly pos: readonly [number, number, number];
  readonly halfExtents: readonly [number, number, number];
  readonly rotY: number;
  readonly surfaceType: 'concrete' | 'metal' | 'dirt' | 'wood';
}

export interface GisServerMapBundle {
  readonly mapId: string;
  readonly mapVersion: string;
  readonly originWgs84: { readonly lon: number; readonly lat: number };
  readonly playableBounds: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
    readonly halfX: number;
    readonly halfZ: number;
  };
  readonly heightfield: {
    readonly cols: number;
    readonly rows: number;
    readonly cellSizeM: number;
    readonly minX: number;
    readonly minZ: number;
    readonly waterSurfaceY: number;
    readonly heightsCm: readonly number[];
  };
  readonly tacticalPoints: {
    readonly tatmadawBase: readonly [number, number, number];
    readonly eaoBase: readonly [number, number, number];
    readonly zones: ReadonlyArray<{
      readonly id: string;
      readonly label: string;
      readonly pos: readonly [number, number, number];
      readonly radius: number;
    }>;
  };
  readonly landmarks: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly nameMy: string;
    readonly category: string;
    readonly pos: readonly [number, number, number];
    readonly heightM: number;
  }>;
  readonly roads2d: ReadonlyArray<{
    readonly hw: string;
    readonly bridge: boolean;
    readonly pts: ReadonlyArray<readonly [number, number]>;
  }>;
  readonly water2d: ReadonlyArray<{
    readonly type: 'poly' | 'line';
    readonly name: string;
    readonly width?: number;
    readonly pts: ReadonlyArray<readonly [number, number]>;
  }>;
  readonly serverColliders: readonly GisServerColliderSpec[];
  readonly attributions: readonly string[];
}

/**
 * Reusable registry of manifest-driven real-world GIS city map sections.
 * To add the next Bago city section (e.g., `bago_west`), register its versioned
 * manifest path here without modifying the core Three.js renderer.
 */
export const GIS_CITY_MAP_REGISTRY: Readonly<Partial<Record<MultiplayerMapId, GisCityMapRegistration>>> = {
  bago_east: {
    mapId: 'bago_east',
    mapVersion: '1.0.0',
    manifestBaseUrl: '/assets/maps/bago_east/v1',
    displayName: 'EASTERN BAGO CITY (SHWEMAWDAW — BAGO RIVER)',
    displayNameMy: 'ပဲခူးမြို့ အရှေ့ပိုင်း (ရွှေမော်ဓော — ပဲခူးမြစ်)',
    attributions: [
      '© OpenStreetMap contributors (ODbL 1.0)',
      'Copernicus DEM GLO-30 © DLR e.V. & Airbus Defence and Space (ESA / EU)',
      'Geographic reference: Myanmar Information Management Unit (MIMU)',
    ],
  },
};

export function isGisCityMap(mapId: string): mapId is MultiplayerMapId {
  return Object.prototype.hasOwnProperty.call(GIS_CITY_MAP_REGISTRY, mapId);
}

export function getGisCityMapRegistration(mapId: MultiplayerMapId): GisCityMapRegistration | null {
  return GIS_CITY_MAP_REGISTRY[mapId] ?? null;
}

export function getMapVersionForId(mapId: MultiplayerMapId): string {
  return GIS_CITY_MAP_REGISTRY[mapId]?.mapVersion ?? '1.0.0';
}
