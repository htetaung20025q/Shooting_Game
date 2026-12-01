import {
  buildHighlandVillageBlueprint,
  buildTeamBattleSpawns,
} from '../../../../shared/mapLayout';
import {
  getMapBoundsHalf,
  HIGHLAND_VILLAGE_BRIDGE_ZS,
  sampleHighlandRiverCenterX,
  sampleHighlandVillageTerrainHeight,
} from '../../../../shared/terrainMath';
import type { TacticalMapDefinition } from './MapTypes';

/**
 * Shan Highland Village & Brick Bazaar (640m x 640m) Map Builder:
 * Multi-cluster rural stilt village, central market plaza, elevated monastery courtyard,
 * terraced rice paddies, and timber bridges mirrored 1:1 with `shared/mapLayout.ts`.
 */
export function buildHighlandVillageMapDefinition(): TacticalMapDefinition {
  const bp = buildHighlandVillageBlueprint();
  const blocks = bp.blocks.map((b) => ({
    id: b.id,
    pos: b.pos,
    size: b.size,
    rotY: b.rotY,
    surface: b.surface,
    tintHex: b.tintHex,
    castShadow: b.castShadow,
    invisible: b.invisible,
  }));
  const props = bp.props.map((p) => ({
    id: p.id,
    modelPath: p.modelPath,
    pos: p.pos,
    rotY: p.rotY,
    colliderHalfExtents: p.colliderHalfExtents,
    colliderCenterOffset: p.colliderCenterOffset,
    destructible: p.destructible,
  }));

  const wp = (x: number, z: number): readonly [number, number, number] => [
    x,
    sampleHighlandVillageTerrainHeight(x, z),
    z,
  ];

  const nbX = sampleHighlandRiverCenterX(HIGHLAND_VILLAGE_BRIDGE_ZS[0]);
  const sbX = sampleHighlandRiverCenterX(HIGHLAND_VILLAGE_BRIDGE_ZS[1]);

  return {
    id: 'highland_village',
    name: 'HIGHLAND VILLAGE // SHAN BAZAAR & HAMLETS (640M)',
    boundsHalfExtent: getMapBoundsHalf('highland_village'),
    blocks,
    props,
    spawns: buildTeamBattleSpawns('highland_village'),
    coverNodes: [
      { id: 'hv_cov_1', pos: wp(6, -18), crouchCover: true },
      { id: 'hv_cov_2', pos: wp(38, -18), crouchCover: true },
      { id: 'hv_cov_3', pos: wp(-86, -68), crouchCover: true },
      { id: 'hv_cov_4', pos: wp(86, 68), crouchCover: true },
      { id: 'hv_cov_5', pos: wp(-110, -94), crouchCover: false },
      { id: 'hv_cov_6', pos: wp(105, 96), crouchCover: false },
      { id: 'hv_cov_7', pos: wp(120, -64), crouchCover: false },
      { id: 'hv_cov_8', pos: wp(-116, 98), crouchCover: false },
      { id: 'hv_cov_9', pos: wp(nbX - 16, HIGHLAND_VILLAGE_BRIDGE_ZS[0]), crouchCover: true },
      { id: 'hv_cov_10', pos: wp(sbX + 16, HIGHLAND_VILLAGE_BRIDGE_ZS[1]), crouchCover: true },
    ],
    patrolRoutes: [
      {
        id: 'hv_patrol_north_bridge',
        waypoints: [
          wp(-108, -88),
          [nbX, 1.65, HIGHLAND_VILLAGE_BRIDGE_ZS[0]],
          wp(22, -18),
          wp(116, -68),
        ],
      },
      {
        id: 'hv_patrol_south_bridge',
        waypoints: [
          wp(-110, 96),
          [sbX, 1.65, HIGHLAND_VILLAGE_BRIDGE_ZS[1]],
          wp(104, 96),
          wp(24, -14),
        ],
      },
      {
        id: 'hv_patrol_east_ridge',
        waypoints: [wp(118, -74), wp(86, 20), wp(104, 104), wp(128, -56)],
      },
      {
        id: 'hv_patrol_west_hamlet',
        waypoints: [wp(-112, -104), wp(-82, -24), wp(-116, 98), wp(-68, 56)],
      },
    ],
    dominationZones: [
      { id: 'zone_a', label: 'A • NORTH STILT HAMLET', pos: wp(-104, -88), radius: 14 },
      { id: 'zone_b', label: 'B • CENTRAL BRICK BAZAAR', pos: wp(22, -18), radius: 14 },
      { id: 'zone_c', label: 'C • SOUTH WATERFRONT VILLAGE', pos: wp(102, 92), radius: 14 },
    ],
    flagBases: {
      TATMADAW: wp(-94, -84),
      EAO: wp(96, 86),
    },
    rangeTargets: [],
  };
}
