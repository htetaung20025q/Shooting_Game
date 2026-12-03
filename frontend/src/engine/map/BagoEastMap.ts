import {
  BAGO_EAST_BASES,
  buildBagoEastMilitaryBlueprint,
  buildDuelSpawns,
  buildTeamBattleSpawns,
  getBagoEastServerBundle,
} from '../../../../shared/mapLayout';
import {
  getMapBoundsHalf,
  getMapBoundsHalfX,
  getMapBoundsHalfZ,
  sampleBagoEastWalkableHeight,
} from '../../../../shared/terrainMath';
import type { TacticalMapDefinition } from './MapTypes';

/**
 * Manifest-backed TacticalMapDefinition adapter for Eastern Bago Medium City Section (`bago_east`).
 * Real GIS city geometry (DEM terrain, Bago River, graded roads, bridges, LOD0/1/2 buildings, landmarks)
 * streams dynamically from `/assets/maps/bago_east/v1/manifest.json`, while the Large Walled Myanmar Army
 * Compound (-250, -260) and Compact EAO Forward Outpost (-80, +20, ~328m away) are built 1:1 from
 * `buildBagoEastMilitaryBlueprint()` for exact client/server collision parity.
 */
export function buildBagoEastMapDefinition(forDuel1v1 = true): TacticalMapDefinition {
  const bundle = getBagoEastServerBundle();
  const bp = buildBagoEastMilitaryBlueprint();
  const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
  const eo = BAGO_EAST_BASES.EAO_OUTPOST;

  const wp = (x: number, z: number): readonly [number, number, number] => [
    x,
    sampleBagoEastWalkableHeight(x, z),
    z,
  ];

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

  // Mid-corridor tactical capture zones linking off-road Tatmadaw Compound (290,-370) <-> EAO Outpost (570,-130)
  const midX = Math.round((tc.centerX + eo.centerX) * 0.5);
  const midZ = Math.round((tc.centerZ + eo.centerZ) * 0.5);
  const zones = [
    {
      id: 'zone_a',
      label: 'A • TATMADAW MAIN GATE AVENUE',
      pos: wp(tc.centerX + 26, tc.centerZ + 56),
      radius: 18,
    },
    {
      id: 'zone_b',
      label: 'B • CENTRAL EASTERN BAGO JUNCTION',
      pos: wp(midX, midZ),
      radius: 20,
    },
    {
      id: 'zone_c',
      label: 'C • EAO FORWARD OUTPOST APPROACH',
      pos: wp(eo.centerX - 32, eo.centerZ - 34),
      radius: 18,
    },
  ] as const;

  const coverNodes = [
    { id: 'bago_cov_gate_w', pos: wp(tc.centerX - 13, tc.centerZ + 44), crouchCover: true },
    { id: 'bago_cov_gate_e', pos: wp(tc.centerX + 13, tc.centerZ + 44), crouchCover: true },
    { id: 'bago_cov_mid_1', pos: wp(tc.centerX + 75, tc.centerZ + 70), crouchCover: true },
    { id: 'bago_cov_mid_2', pos: wp(midX, midZ), crouchCover: false },
    { id: 'bago_cov_mid_3', pos: wp(eo.centerX - 68, eo.centerZ - 64), crouchCover: true },
    { id: 'bago_cov_eao_n', pos: wp(eo.centerX - 10, eo.centerZ - 18), crouchCover: true },
    { id: 'bago_cov_eao_e', pos: wp(eo.centerX + 18, eo.centerZ - 10), crouchCover: true },
  ];

  const patrolRoutes = [
    {
      id: 'bago_east_main_corridor',
      waypoints: [
        wp(tc.centerX, tc.centerZ + 48),
        wp(tc.centerX + 80, tc.centerZ + 72),
        wp(midX, midZ),
        wp(eo.centerX - 75, eo.centerZ - 62),
        wp(eo.centerX - 16, eo.centerZ - 18),
      ],
    },
    {
      id: 'bago_east_west_flank',
      waypoints: [
        wp(tc.centerX - 24, tc.centerZ + 52),
        wp(tc.centerX + 40, tc.centerZ + 120),
        wp(midX - 45, midZ + 45),
        wp(eo.centerX - 28, eo.centerZ + 6),
      ],
    },
    {
      id: 'bago_east_east_flank',
      waypoints: [
        wp(tc.centerX + 60, tc.centerZ + 18),
        wp(midX + 48, midZ - 48),
        wp(eo.centerX - 20, eo.centerZ - 70),
        wp(eo.centerX + 16, eo.centerZ - 18),
      ],
    },
  ];

  // Keep bundle reference live so map metadata stays consistent
  void bundle;

  return {
    id: 'bago_east',
    name: 'EASTERN BAGO CITY // SHWEMAWDAW — BAGO RIVER',
    boundsHalfExtent: getMapBoundsHalf('bago_east'),
    boundsHalfX: getMapBoundsHalfX('bago_east'),
    boundsHalfZ: getMapBoundsHalfZ('bago_east'),
    blocks,
    props,
    spawns: forDuel1v1 ? buildDuelSpawns('bago_east') : buildTeamBattleSpawns('bago_east'),
    coverNodes,
    patrolRoutes,
    dominationZones: zones,
    flagBases: {
      TATMADAW: wp(tc.centerX, tc.centerZ + 10),
      EAO: wp(eo.centerX, eo.centerZ),
    },
    rangeTargets: [],
  };
}
