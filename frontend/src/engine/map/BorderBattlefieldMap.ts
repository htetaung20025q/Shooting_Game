import {
  buildBorderBattlefieldBlueprint,
  buildDuelSpawns,
  buildTeamBattleSpawns,
} from '../../../../shared/mapLayout';
import {
  getMapBoundsHalf,
  getMapBoundsHalfX,
  getMapBoundsHalfZ,
  sampleBorderBattlefieldTerrainHeight,
  sampleBorderBattlefieldWalkableHeight,
} from '../../../../shared/terrainMath';
import type { TacticalMapDefinition } from './MapTypes';

/**
 * 720m x 540m Border Battlefield Map Builder:
 * Built 1:1 from shared `buildBorderBattlefieldBlueprint()` so Three.js/Rapier client
 * meshes, excavated trenches, dugouts, and Colyseus authoritative simulation match identically.
 */
export function buildBorderBattlefieldMapDefinition(forDuel1v1 = true): TacticalMapDefinition {
  const bp = buildBorderBattlefieldBlueprint();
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
    sampleBorderBattlefieldWalkableHeight(x, z),
    z,
  ];
  const tp = (x: number, z: number): readonly [number, number, number] => [
    x,
    sampleBorderBattlefieldTerrainHeight(x, z),
    z,
  ];

  return {
    id: 'border_battlefield',
    name: 'BORDER BATTLEFIELD // HIGHWAY & TRENCHES (720M x 540M)',
    boundsHalfExtent: getMapBoundsHalf('border_battlefield'),
    boundsHalfX: getMapBoundsHalfX('border_battlefield'),
    boundsHalfZ: getMapBoundsHalfZ('border_battlefield'),
    blocks,
    props,
    spawns: forDuel1v1
      ? buildDuelSpawns('border_battlefield')
      : buildTeamBattleSpawns('border_battlefield'),
    coverNodes: [
      { id: 'bb_cov_ckpt_w', pos: wp(-44, -71), crouchCover: true },
      { id: 'bb_cov_ckpt_e', pos: wp(-12, -71), crouchCover: true },
      { id: 'bb_cov_tr_w', pos: wp(-36, 8), crouchCover: true },
      { id: 'bb_cov_tr_e', pos: wp(36, 8), crouchCover: true },
      { id: 'bb_cov_tr_n', pos: wp(0, -20), crouchCover: true },
      { id: 'bb_cov_tr_s', pos: wp(0, 32), crouchCover: true },
      { id: 'bb_cov_hwy_w', pos: wp(-168, -42), crouchCover: false },
      { id: 'bb_cov_hwy_e', pos: wp(84, -67), crouchCover: false },
      { id: 'bb_cov_forest_s', pos: wp(-24, 98), crouchCover: true },
      { id: 'bb_cov_forest_se', pos: wp(82, 112), crouchCover: true },
      { id: 'bb_cov_weigh', pos: wp(148, -60), crouchCover: false },
    ],
    patrolRoutes: [
      {
        id: 'bb_patrol_highway',
        waypoints: [wp(-168, -42), wp(-28, -82), wp(84, -67), wp(148, -52)],
      },
      {
        id: 'bb_patrol_trenches',
        waypoints: [wp(-36, -20), wp(0, 8), wp(36, 32), wp(-36, 32)],
      },
      {
        id: 'bb_patrol_south_forest',
        waypoints: [tp(-124, 98), tp(-24, 94), tp(82, 102), tp(186, 78)],
      },
    ],
    dominationZones: [
      { id: 'zone_a', label: 'A • BORDER CHECKPOINT', pos: wp(-28, -82), radius: 15 },
      { id: 'zone_b', label: 'B • CONTESTED TRENCH NEXUS', pos: wp(0, 8), radius: 16 },
      { id: 'zone_c', label: 'C • HIGHWAY WEIGH STATION', pos: wp(145, -52), radius: 15 },
    ],
    flagBases: {
      TATMADAW: wp(-245, 24),
      EAO: wp(245, 12),
    },
    rangeTargets: [],
  };
}
