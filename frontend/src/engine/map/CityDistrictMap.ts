import {
  buildCityDistrictBlueprint,
  buildTeamBattleSpawns,
} from '../../../../shared/mapLayout';
import { getMapBoundsHalf, sampleCityDistrictTerrainHeight } from '../../../../shared/terrainMath';
import type { TacticalMapDefinition } from './MapTypes';

/**
 * Yangon Urban District (640m x 640m) Map Builder:
 * Built 1:1 from shared `buildCityDistrictBlueprint()` so client Three.js/Rapier meshes
 * and Colyseus server physics/hit-detection match down to every concrete wall and roof step.
 */
export function buildCityDistrictMapDefinition(): TacticalMapDefinition {
  const bp = buildCityDistrictBlueprint();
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
    sampleCityDistrictTerrainHeight(x, z),
    z,
  ];

  return {
    id: 'city_district',
    name: 'CITY DISTRICT // YANGON URBAN SECTOR (640M)',
    boundsHalfExtent: getMapBoundsHalf('city_district'),
    blocks,
    props,
    spawns: buildTeamBattleSpawns('city_district'),
    coverNodes: [
      { id: 'city_cov_1', pos: wp(-58, -22), crouchCover: true },
      { id: 'city_cov_2', pos: wp(58, -22), crouchCover: true },
      { id: 'city_cov_3', pos: wp(-58, 22), crouchCover: true },
      { id: 'city_cov_4', pos: wp(58, 22), crouchCover: true },
      { id: 'city_cov_5', pos: wp(0, -58), crouchCover: true },
      { id: 'city_cov_6', pos: wp(0, 58), crouchCover: true },
      { id: 'city_cov_7', pos: wp(-90, -34), crouchCover: false },
      { id: 'city_cov_8', pos: wp(90, 34), crouchCover: false },
      { id: 'city_cov_9', pos: wp(-16, -68), crouchCover: false },
      { id: 'city_cov_10', pos: wp(16, 68), crouchCover: false },
      { id: 'city_cov_11', pos: wp(-182, 0), crouchCover: true },
      { id: 'city_cov_12', pos: wp(182, 0), crouchCover: true },
    ],
    patrolRoutes: [
      {
        id: 'city_patrol_west_ave',
        waypoints: [wp(-72, -92), wp(-72, 0), wp(-72, 92), wp(-48, 32)],
      },
      {
        id: 'city_patrol_east_ave',
        waypoints: [wp(72, -92), wp(72, 0), wp(72, 92), wp(48, -32)],
      },
      {
        id: 'city_patrol_center_plaza',
        waypoints: [wp(0, -108), wp(0, 0), wp(0, 108), wp(-24, 34)],
      },
      {
        id: 'city_patrol_suburbs',
        waypoints: [wp(-182, -32), wp(-182, 32), wp(182, 32), wp(182, -32)],
      },
    ],
    dominationZones: [
      { id: 'zone_a', label: 'A • MUNICIPAL PLAZA', pos: wp(0, -52), radius: 13 },
      { id: 'zone_b', label: 'B • CENTRAL CANAL BRIDGE', pos: [0, 1.56, 0], radius: 13 },
      { id: 'zone_c', label: 'C • UNION BAZAAR SQUARE', pos: wp(0, 52), radius: 13 },
    ],
    flagBases: {
      TATMADAW: wp(0, -102),
      EAO: wp(0, 102),
    },
    rangeTargets: [],
  };
}
