import type { PropPlacement, StaticBoxBlock, TacticalMapDefinition } from '../map/MapTypes';
import {
  bridgeLocalToWorld,
  OPEN_WORLD_BRIDGES,
  sampleOpenWorldTerrainHeight,
} from './OpenWorldHeightfield';
import { OPEN_WORLD_HALF } from './WorldManager';

/**
 * Builds the 1080m x 1080m 7-Region Interconnected Open-World Map Definition:
 *   A. MILITARY CAMP (Barracks, Motor Pool, Watchtowers, Training Yard)
 *   B. HIGHWAY (Paved Highway 8 Intersections, Checkpoints, Guardrails)
 *   C. RIVER (Heavy Steel-Timber Gorge Bridges & Sandbag Overlooks)
 *   D. VILLAGE (Stilt Homes, Rice Paddies, Community Wells, Dirt Lanes)
 *   E. FOREST (Logging Outpost, Timber Cabins, Forest Stream Crossing)
 *   F. BORDER (Frontier Gorge Checkpoint, Watchtower, Barbed Wire)
 *   G. MOUNTAIN (Highland Radar Battery, Cliff Bunkers, Ammo Depot)
 */
export function buildOpenWorldMapDefinition(): TacticalMapDefinition {
  const blocks: StaticBoxBlock[] = [];
  const props: PropPlacement[] = [];
  let blkSeq = 0;
  let propSeq = 0;

  const addBlock = (
    pos: readonly [number, number, number],
    size: readonly [number, number, number],
    surface: StaticBoxBlock['surface'],
    tintHex?: number,
    rotY = 0,
    invisible = false
  ): void => {
    blocks.push({
      id: `ow_blk_${++blkSeq}`,
      pos,
      size,
      surface,
      tintHex,
      rotY,
      castShadow: surface !== 'water' && !invisible,
      invisible,
    });
  };

  const addPropOnGround = (
    modelPath: string,
    x: number,
    z: number,
    rotY: number,
    colliderHalfExtents: readonly [number, number, number],
    colliderCenterOffset: readonly [number, number, number],
    yOffset = 0,
    destructible?: PropPlacement['destructible']
  ): void => {
    const gy = sampleOpenWorldTerrainHeight(x, z) + yOffset;
    props.push({
      id: `ow_prop_${++propSeq}`,
      modelPath,
      pos: [x, gy, z],
      rotY,
      colliderHalfExtents,
      colliderCenterOffset,
      destructible,
    });
  };

  const apcDestructible = { hp: 165, explosive: true, explosionRadius: 11.5, explosionDamage: 165 } as const;
  const truckDestructible = { hp: 135, explosive: true, explosionRadius: 10.5, explosionDamage: 155 } as const;
  const barrelDestructible = { hp: 45, explosive: true, explosionRadius: 7.5, explosionDamage: 120 } as const;
  const bunkerDestructible = { hp: 145, explosive: false } as const;

  // =========================================================================
  // 1. RIVER CROSSING BRIDGES (Main Highway Bridge + Forest & Border Bridges)
  // =========================================================================
  for (const br of OPEN_WORLD_BRIDGES) {
    // Structural multi-span heavy timber & steel deck + properly rotated side guardrails
    addBlock([br.x, br.deckY - 0.16, br.z], [br.halfLength * 2, 0.34, br.halfWidth * 2], 'timber', 0x6b5139, br.rotY);
    for (const sideSign of [-1, 1] as const) {
      const [rx, rz] = bridgeLocalToWorld(0, sideSign * (br.halfWidth - 0.22), br);
      addBlock([rx, br.deckY + 0.54, rz], [br.halfLength * 2, 1.05, 0.28], 'concrete', 0x767a7e, br.rotY);
    }
    // Concrete bridge piers, wing-wall abutments & flush road approach aprons
    for (const endSign of [-1, 1] as const) {
      const [px, pz] = bridgeLocalToWorld(endSign * (br.halfLength - 1.5), 0, br);
      addBlock([px, br.deckY - 2.6, pz], [2.2, 5.1, br.halfWidth * 2.15], 'concrete', 0x626568, br.rotY);

      const [ax, az] = bridgeLocalToWorld(endSign * (br.halfLength + 1.45), 0, br);
      addBlock([ax, br.deckY - 0.21, az], [3.1, 0.36, br.halfWidth * 2], 'concrete', 0x5d6166, br.rotY);

      const [bx, bz] = bridgeLocalToWorld(
        endSign * (br.halfLength + 6.5),
        endSign * (br.halfWidth + 3.2),
        br
      );
      addPropOnGround(
        '/assets/models/sandbag_bunker.glb',
        bx,
        bz,
        br.rotY - endSign * 1.57,
        [0.48, 0.56, 1.45],
        [0, 0.56, 0],
        0,
        bunkerDestructible
      );
    }
  }
  addPropOnGround('/assets/models/watchtower.glb', -54, 24, 0.3, [1.9, 0.2, 1.9], [0, 4.15, 0]);

  // =========================================================================
  // 2. MILITARY CAMP REGION (FOB Pyidaung around [+310, -180])
  // =========================================================================
  const campX = 310;
  const campZ = -180;
  const cY = sampleOpenWorldTerrainHeight(campX, campZ);
  // Wide Motor Pool Asphalt Apron, Helipad H-Pad, Command Barracks & Perimeter Blast Walls
  addBlock([campX - 18, cY + 0.06, campZ + 8], [44, 0.14, 30], 'asphalt', 0x3b4046);
  addBlock([campX + 24, cY + 0.08, campZ - 26], [14, 0.14, 14], 'concrete', 0x6a6e6a); // Helipad apron
  addBlock([campX + 24, cY + 0.16, campZ - 26], [5.2, 0.04, 0.7], 'concrete', 0xd6b038); // Helipad H cross
  addBlock([campX + 21.5, cY + 0.16, campZ - 26], [0.7, 0.04, 6.0], 'concrete', 0xd6b038);
  addBlock([campX + 26.5, cY + 0.16, campZ - 26], [0.7, 0.04, 6.0], 'concrete', 0xd6b038);

  // Twin Concrete Command & Garrison Barracks (kept East/North of convoy lane [340, -152 -> -210])
  addBlock([campX + 8, cY + 1.8, campZ - 6], [16, 3.6, 9], 'concrete', 0x8e897f);
  addBlock([campX + 8, cY + 3.72, campZ - 6], [17.2, 0.34, 10.2], 'corrugated', 0x455346);
  addBlock([campX + 8, cY + 1.65, campZ - 26], [15, 3.3, 8], 'brick', 0x7b5645);
  addBlock([campX + 8, cY + 3.45, campZ - 26], [16, 0.32, 9], 'corrugated', 0x4f5652);

  // Perimeter Concrete Compound Walls (East of [340,-210], North, and partial West; leaving [340,-152->-210] & [275,-155] open!)
  addBlock([campX + 46, cY + 1.4, campZ - 4], [1.1, 2.8, 56], 'concrete', 0x76746e);
  addBlock([campX + 12, cY + 1.4, campZ - 38], [52, 2.8, 1.1], 'concrete', 0x76746e);
  // Tall Radio / Comms Mast inside HQ
  addBlock([campX + 20, cY + 5.5, campZ - 14], [0.45, 11.0, 0.45], 'gunmetal', 0x4d545c);
  addBlock([campX + 20, cY + 10.6, campZ - 14], [2.4, 0.14, 0.14], 'gunmetal', 0x6a727a);

  // 4 Corner Guard Watchtowers, Tents, Motor Pool Vehicles & Fuel/Supply Depots
  addPropOnGround('/assets/models/watchtower.glb', campX - 32, campZ - 32, 0.5, [1.9, 0.2, 1.9], [0, 4.15, 0]);
  addPropOnGround('/assets/models/watchtower.glb', campX + 40, campZ - 32, -0.8, [1.9, 0.2, 1.9], [0, 4.15, 0]);
  addPropOnGround('/assets/models/watchtower.glb', campX + 40, campZ + 22, -2.4, [1.9, 0.2, 1.9], [0, 4.15, 0]);
  addPropOnGround('/assets/models/watchtower.glb', campX - 18, campZ - 4, 2.2, [1.9, 0.2, 1.9], [0, 4.15, 0]);
  addPropOnGround('/assets/models/military_tent.glb', campX - 8, campZ - 26, 0.0, [2.6, 1.5, 3.6], [0, 1.5, 0]);
  addPropOnGround('/assets/models/military_tent.glb', campX - 20, campZ - 26, 0.0, [2.6, 1.5, 3.6], [0, 1.5, 0]);
  addPropOnGround('/assets/models/shipping_container.glb', campX + 12, campZ + 12, 1.57, [1.22, 1.3, 3.02], [0, 1.3, 0]);
  addPropOnGround('/assets/models/apc_vehicle.glb', campX - 18, campZ + 12, 0.85, [1.35, 1.18, 3.25], [0, 1.18, 0], 0, apcDestructible);
  addPropOnGround('/assets/models/military_truck.glb', campX - 30, campZ + 2, 0.85, [1.28, 1.45, 3.15], [0, 1.45, 0], 0, truckDestructible);
  addPropOnGround('/assets/models/explosive_barrel.glb', campX + 18, campZ + 12, 0.0, [0.32, 0.48, 0.32], [0, 0.48, 0], 0, barrelDestructible);
  addPropOnGround('/assets/models/destructible_crate.glb', campX + 19.5, campZ + 12, 0.4, [0.5, 0.46, 0.5], [0, 0.46, 0]);
  addPropOnGround('/assets/models/flagpole_myanmar.glb', campX + 2, campZ - 14, 0.0, [0.35, 3.4, 0.35], [0, 3.4, 0]);

  // =========================================================================
  // 3. HIGHWAY REGION (Route 8 Interchange, Toll Gantry & Logistics Plaza around [+112, +52])
  //    (Leaves staging pad [148, 86] -> [250, -70] 100% clear for 4-truck convoys!)
  // =========================================================================
  const hwyX = 112;
  const hwyZ = 52;
  const hY = sampleOpenWorldTerrainHeight(hwyX, hwyZ);
  // Broad Paved Highway Logistics Plaza along East-West Route 8 Arm
  addBlock([hwyX, hY + 0.06, hwyZ], [52, 0.14, 24], 'asphalt', 0x393d43);
  // Concrete Toll & Checkpoint Booth flanking North shoulder (well clear of carriageway)
  addBlock([hwyX + 4, hY + 1.5, hwyZ - 14], [5.5, 3.0, 5.0], 'concrete', 0x868178);
  addBlock([hwyX + 4, hY + 3.15, hwyZ - 14], [6.6, 0.28, 6.2], 'corrugated', 0x3f5440);
  // Overhead Steel Highway Toll / Route 8 Gantry Sign Arch spanning wide across road (z = 38 .. 66)
  addBlock([hwyX - 2, hY + 2.8, hwyZ - 13], [0.85, 5.6, 0.85], 'gunmetal', 0x5c636a);
  addBlock([hwyX - 2, hY + 2.8, hwyZ + 13], [0.85, 5.6, 0.85], 'gunmetal', 0x5c636a);
  addBlock([hwyX - 2, hY + 5.5, hwyZ], [0.75, 0.85, 27.5], 'gunmetal', 0x4c545a);
  addBlock([hwyX - 2, hY + 5.6, hwyZ], [0.22, 1.45, 9.5], 'corrugated', 0x1d5b34); // Green Highway Route 8 signboard
  // Roadside Highway Streetlamp Poles lining the shoulders outside driving corridors
  for (const [lx, lz] of [
    [94, 41], [126, 41], [72, 39], [94, 65], [124, 65], [72, 62],
  ] as const) {
    const ly = sampleOpenWorldTerrainHeight(lx, lz);
    addBlock([lx, ly + 3.2, lz], [0.22, 6.4, 0.22], 'gunmetal', 0x626a70);
    addBlock([lx, ly + 6.4, lz], [0.32, 0.16, 1.4], 'gunmetal', 0x9aa2a8);
  }
  addPropOnGround('/assets/models/jersey_barrier.glb', hwyX - 10, hwyZ - 11, 0.0, [1.4, 0.54, 0.34], [0, 0.54, 0]);
  addPropOnGround('/assets/models/jersey_barrier.glb', hwyX + 10, hwyZ + 11, 0.0, [1.4, 0.54, 0.34], [0, 0.54, 0]);
  addPropOnGround('/assets/models/sandbag_bunker.glb', hwyX - 16, hwyZ + 12, 0.4, [0.48, 0.56, 1.45], [0, 0.56, 0], 0, bunkerDestructible);
  addPropOnGround('/assets/models/shipping_container.glb', hwyX - 14, hwyZ - 18, 0.0, [1.22, 1.3, 3.02], [0, 1.3, 0]);
  addPropOnGround('/assets/models/shipping_container.glb', hwyX + 16, hwyZ - 18, 1.57, [1.22, 1.3, 3.02], [0, 1.3, 0]);
  addPropOnGround('/assets/models/explosive_barrel.glb', hwyX + 11, hwyZ - 14, 0.0, [0.32, 0.48, 0.32], [0, 0.48, 0], 0, barrelDestructible);

  // =========================================================================
  // 4. VILLAGE REGION (Thazin Rural Stilt Village & Stepped Rice Paddies around [-310, +240])
  // =========================================================================
  const vilX = -310;
  const vilZ = 240;
  const vY = sampleOpenWorldTerrainHeight(vilX, vilZ);
  // Central Laterite Village Plaza & Rural Dirt Lanes
  addBlock([vilX, vY + 0.04, vilZ], [26, 0.1, 24], 'laterite', 0x7e5a3b);
  for (const [hx, hz, rot] of [
    [vilX - 18, vilZ - 15, 0.12],
    [vilX + 15, vilZ - 16, -0.22],
    [vilX - 21, vilZ + 12, 0.25],
    [vilX + 16, vilZ + 14, -0.15],
    [vilX - 4, vilZ + 25, 1.52],
    [vilX + 4, vilZ - 26, -1.48],
    [vilX + 28, vilZ - 3, 1.35],
    [vilX - 32, vilZ - 2, 1.65],
    [vilX - 42, vilZ + 16, 0.42],
  ] as const) {
    addPropOnGround('/assets/models/stilt_house.glb', hx, hz, rot, [3.1, 1.45, 2.6], [0, 2.85, 0]);
  }
  addPropOnGround('/assets/models/stone_well.glb', vilX - 2, vilZ + 2, 0.4, [0.95, 1.1, 0.95], [0, 1.1, 0]);
  addPropOnGround('/assets/models/destructible_crate.glb', vilX + 6, vilZ + 3, 0.2, [0.5, 0.46, 0.5], [0, 0.46, 0]);
  addPropOnGround('/assets/models/destructible_crate.glb', vilX + 7.4, vilZ + 3.8, -0.3, [0.5, 0.46, 0.5], [0, 0.46, 0]);
  // 4 Terraced Flooded Rice Paddy Fields with Raised Mud Bund Dikes
  for (const [px, pz, pw, pd] of [
    [vilX - 46, vilZ - 26, 22, 16],
    [vilX - 46, vilZ - 46, 20, 15],
    [vilX + 38, vilZ + 28, 22, 16],
    [vilX + 12, vilZ + 44, 24, 15],
  ] as const) {
    const py = sampleOpenWorldTerrainHeight(px, pz);
    addBlock([px, py + 0.14, pz], [pw, 0.3, pd], 'laterite', 0x6b5038);
    addBlock([px, py + 0.08, pz], [pw - 2.4, 0.06, pd - 2.4], 'water');
  }

  // =========================================================================
  // 5. FOREST REGION (Logging Camp & Dipterocarp Timber Outpost around [-280, -180])
  // =========================================================================
  const forX = -280;
  const forZ = -180;
  const fY = sampleOpenWorldTerrainHeight(forX, forZ);
  addPropOnGround('/assets/models/stilt_house.glb', forX - 15, forZ - 12, 0.45, [3.1, 1.45, 2.6], [0, 2.85, 0]);
  addPropOnGround('/assets/models/military_tent.glb', forX + 13, forZ + 6, 1.2, [2.6, 1.5, 3.6], [0, 1.5, 0]);
  addPropOnGround('/assets/models/sandbag_bunker.glb', forX + 18, forZ - 9, 1.57, [0.48, 0.56, 1.45], [0, 0.56, 0], 0, bunkerDestructible);
  // Stacked Felled Teak Timber Log Piles (Signature Logging Reserve Feature)
  addBlock([forX - 8, fY + 0.42, forZ + 14], [5.4, 0.85, 2.2], 'timber', 0x5c4228, 0.25);
  addBlock([forX - 8, fY + 1.05, forZ + 14], [4.8, 0.52, 1.3], 'timber', 0x6a4d2f, 0.25);
  addPropOnGround('/assets/models/destructible_crate.glb', forX + 6, forZ - 6, 0.3, [0.5, 0.46, 0.5], [0, 0.46, 0]);
  addPropOnGround('/assets/models/flagpole_eao.glb', forX, forZ + 4, 0.0, [0.35, 3.4, 0.35], [0, 3.4, 0]);

  // =========================================================================
  // 6. BORDER REGION (Dawnas Frontier Gate, Barbed Wire & Canyon Post around [-290, -370])
  // =========================================================================
  const borX = -290;
  const borZ = -370;
  const bY = sampleOpenWorldTerrainHeight(borX, borZ);
  // Frontier Border Crossing Gate Archway & Customs Shelter (clear over pass road)
  addBlock([borX - 7.5, bY + 2.3, borZ - 3], [1.1, 4.6, 1.1], 'concrete', 0x736f67);
  addBlock([borX + 7.5, bY + 2.3, borZ + 3], [1.1, 4.6, 1.1], 'concrete', 0x736f67);
  addBlock([borX, bY + 4.5, borZ], [18.5, 0.9, 2.2], 'corrugated', 0x454f44, -0.38);
  addBlock([borX + 11, bY + 1.4, borZ - 8], [4.4, 2.8, 4.2], 'concrete', 0x7f7a70);
  addPropOnGround('/assets/models/watchtower.glb', borX - 17, borZ - 13, 0.2, [1.9, 0.2, 1.9], [0, 4.15, 0]);
  addPropOnGround('/assets/models/stilt_house.glb', borX + 18, borZ + 12, -0.35, [3.1, 1.45, 2.6], [0, 2.85, 0]);
  addPropOnGround('/assets/models/jersey_barrier.glb', borX - 5, borZ + 15, 0.2, [1.4, 0.54, 0.34], [0, 0.54, 0]);
  addPropOnGround('/assets/models/barbed_wire.glb', borX + 9, borZ - 17, 0.1, [1.6, 0.5, 0.6], [0, 0.5, 0]);
  addPropOnGround('/assets/models/barbed_wire.glb', borX - 12, borZ + 18, -0.2, [1.6, 0.5, 0.6], [0, 0.5, 0]);
  addPropOnGround('/assets/models/sandbag_bunker.glb', borX - 11, borZ + 6, 0.0, [1.45, 0.56, 0.48], [0, 0.56, 0], 0, bunkerDestructible);

  // =========================================================================
  // 7. MOUNTAIN REGION (Highland Crest Radar Tower, Summit Bunker & Cliff Battery around [+280, -380])
  // =========================================================================
  const mntX = 280;
  const mntZ = -380;
  const mY = sampleOpenWorldTerrainHeight(mntX, mntZ);
  // Concrete Summit Battery Pad + Fortified Radar Command Bunker + Tall Steel Radar Lattice & Dish
  addBlock([mntX, mY + 0.08, mntZ], [26, 0.16, 22], 'concrete', 0x626564);
  addBlock([mntX, mY + 1.65, mntZ - 9], [13, 3.2, 8.5], 'concrete', 0x77756f);
  addBlock([mntX, mY + 3.4, mntZ - 9], [13.8, 0.3, 9.2], 'corrugated', 0x4b514e);
  addBlock([mntX + 4.5, mY + 6.8, mntZ - 9], [1.3, 7.2, 1.3], 'gunmetal', 0x4b5258); // Tall radar lattice mast
  addBlock([mntX + 4.5, mY + 10.6, mntZ - 8.2], [3.6, 2.2, 0.55], 'corrugated', 0x9ca4aa, 0.45); // Radar dish reflector
  addPropOnGround('/assets/models/watchtower.glb', mntX - 15, mntZ + 9, 0.5, [1.9, 0.2, 1.9], [0, 4.15, 0]);
  addPropOnGround('/assets/models/shipping_container.glb', mntX + 15, mntZ + 7, 0.4, [1.22, 1.3, 3.02], [0, 1.3, 0]);
  addPropOnGround('/assets/models/sandbag_bunker.glb', mntX - 8, mntZ + 12, 0.2, [1.45, 0.56, 0.48], [0, 0.56, 0], 0, bunkerDestructible);
  addPropOnGround('/assets/models/explosive_barrel.glb', mntX + 8, mntZ + 12, 0.0, [0.32, 0.48, 0.32], [0, 0.48, 0], 0, barrelDestructible);

  return {
    id: 'bago_open_world',
    name: 'BAGO HIGHLANDS & FRONTIER THEATER (7 REGIONS)',
    boundsHalfExtent: OPEN_WORLD_HALF,
    blocks,
    props,
    spawns: [
      { team: 'TATMADAW', pos: [310, sampleOpenWorldTerrainHeight(310, -180), -180], yaw: 0.85 },
      { team: 'EAO', pos: [-280, sampleOpenWorldTerrainHeight(-280, -180), -180], yaw: -1.4 },
    ],
    coverNodes: [],
    patrolRoutes: [],
    dominationZones: [],
    flagBases: {
      TATMADAW: [310, sampleOpenWorldTerrainHeight(310, -180), -180],
      EAO: [-280, sampleOpenWorldTerrainHeight(-280, -180), -180],
    },
    rangeTargets: [],
  };
}
