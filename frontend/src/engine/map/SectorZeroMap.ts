import type { TacticalMapDefinition, StaticBoxBlock, PropPlacement } from './MapTypes';
import {
  LANDMARKS,
  sampleRiverCenterX,
  sampleTerrainHeight,
  sampleWalkableSurfaceHeight,
} from './TerrainHeightfield';

/**
 * Large-Scale Open-World-Style Myanmar Forest Battlefield (360m x 360m):
 * "BAGO YOMA // RAINFOREST VALLEY"
 *
 * Interconnected Combat Zones (Zero artificial perimeter walls — natural mountain ridge boundary):
 *  A. Dense Dipterocarp Tropical Rainforest & Bamboo Highland Groves
 *  B. Northern & Eastern Mountain Overlook Ridges (+10m to +18m Sniper High Ground)
 *  C. Rural Myanmar Teak-Stilt Village (West Valley: 6 stilt houses, bamboo fences, stone well, farms)
 *  D. Winding Reflective Jungle River, Muddy Banks, North Waterfall & Two Walkable Wooden Bridges
 *  E. Fortified Military Forward Camp (East Clearing: olive tents, barracks, walkable watchtower, APC/Trucks)
 *  F. Ancient Moss-Covered Brick Ruins & Live-Fire Jungle Range
 */
export function buildSectorZeroMapDefinition(): TacticalMapDefinition {
  const blocks: StaticBoxBlock[] = [];
  const props: PropPlacement[] = [];
  let blkSeq = 0;

  const addBlock = (
    pos: readonly [number, number, number],
    size: readonly [number, number, number],
    surface: StaticBoxBlock['surface'],
    tintHex?: number,
    rotY = 0
  ): void => {
    blocks.push({
      id: `blk_${++blkSeq}`,
      pos,
      size,
      surface,
      tintHex,
      rotY,
      castShadow: surface !== 'water',
    });
  };

  let propSeq = 0;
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
    const groundY = sampleTerrainHeight(x, z) + yOffset;
    props.push({
      id: `prop_${++propSeq}`,
      modelPath,
      pos: [x, groundY, z],
      rotY,
      colliderHalfExtents,
      colliderCenterOffset,
      destructible,
    });
  };

  // ==========================================================================
  // 1. Two Walkable Wooden River Bridges (North Tactical Crossing & South Village Bridge)
  // ==========================================================================
  for (const bridgeZ of [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]) {
    const bx = sampleRiverCenterX(bridgeZ);
    // Visual high-detail wooden_bridge.glb
    props.push({
      id: `prop_${++propSeq}`,
      modelPath: '/assets/models/wooden_bridge.glb',
      pos: [bx, 0.52, bridgeZ],
      rotY: 0,
      colliderHalfExtents: [8.2, 0.22, 2.2],
      colliderCenterOffset: [0, 0.0, 0],
    });
    // Smooth approach ramps on West and East riverbanks so soldiers sprint onto bridge seamlessly
    addBlock([bx - 9.4, 0.35, bridgeZ], [3.6, 0.35, 4.2], 'timber', 0x6b5038);
    addBlock([bx + 9.4, 0.35, bridgeZ], [3.6, 0.35, 4.2], 'timber', 0x6b5038);
    // Low side timber guardrails
    addBlock([bx, 1.15, bridgeZ - 2.15], [15.5, 0.85, 0.18], 'timber', 0x5c432d);
    addBlock([bx, 1.15, bridgeZ + 2.15], [15.5, 0.85, 0.18], 'timber', 0x5c432d);
  }

  // ==========================================================================
  // 2. Rural Myanmar Teak-Stilt Village (West Valley around X: -48, Z: +18)
  // ==========================================================================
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
    // Elevated cabin collider (yOffset +2.55m leaves 1.5m walkable crawl/crouch cover under teak stilts!)
    addPropOnGround(
      '/assets/models/stilt_house.glb',
      hx,
      hz,
      rot,
      [3.1, 1.45, 2.6],
      [0, 2.85, 0]
    );
  }

  // Central Village Stone Well, Teak Fences & Terraced Rice/Vegetable Plots
  addPropOnGround('/assets/models/stone_well.glb', vx - 1, vz - 1, 0.4, [0.95, 1.1, 0.95], [0, 1.1, 0]);

  const vFloor = sampleTerrainHeight(vx, vz);
  addBlock([vx - 24, vFloor + 0.55, vz - 4], [0.25, 1.1, 18.0], 'timber', 0x6e533b);
  addBlock([vx - 24, vFloor + 0.55, vz + 16], [0.25, 1.1, 12.0], 'timber', 0x6e533b);
  addBlock([vx - 12, vFloor + 0.55, vz + 26], [18.0, 1.1, 0.25], 'timber', 0x6e533b);
  addBlock([vx + 14, vFloor + 0.55, vz - 24], [16.0, 1.1, 0.25], 'timber', 0x6e533b);
  // Irrigated village farm plot bunds
  addBlock([vx - 26, vFloor + 0.18, vz - 22], [12.0, 0.36, 10.0], 'laterite', 0x6c5139);
  addBlock([vx - 26, vFloor + 0.06, vz - 22], [10.8, 0.04, 8.8], 'water');

  // ==========================================================================
  // 3. Fortified Military Forward Camp (East Clearing around X: +54, Z: -18)
  // ==========================================================================
  const [cx, cz] = LANDMARKS.MILITARY_CAMP_CENTER;
  const cFloor = sampleTerrainHeight(cx, cz);

  // 4 Olive Military Canvas Tents (destructible by Heavy Launchers & Drone Bombs)
  const tentDestructible = { hp: 95, explosive: false } as const;
  addPropOnGround('/assets/models/military_tent.glb', cx - 10, cz - 11, 0.05, [2.6, 1.5, 3.6], [0, 1.5, 0], 0, tentDestructible);
  addPropOnGround('/assets/models/military_tent.glb', cx + 8, cz - 11, -0.04, [2.6, 1.5, 3.6], [0, 1.5, 0], 0, tentDestructible);
  addPropOnGround('/assets/models/military_tent.glb', cx + 14, cz + 4, 1.57, [2.6, 1.5, 3.6], [0, 1.5, 0], 0, tentDestructible);
  addPropOnGround('/assets/models/military_tent.glb', cx + 14, cz + 14, 1.57, [2.6, 1.5, 3.6], [0, 1.5, 0], 0, tentDestructible);

  // Walkable Timber Sniper Watchtower + Stepped Ramp up to +4.2m Overwatch Platform!
  const twX = cx - 14;
  const twZ = cz + 11;
  const twBaseY = sampleTerrainHeight(twX, twZ);
  props.push({
    id: `prop_${++propSeq}`,
    modelPath: '/assets/models/watchtower.glb',
    pos: [twX, twBaseY, twZ],
    rotY: 0,
    colliderHalfExtents: [1.9, 0.2, 1.9],
    colliderCenterOffset: [0, 4.15, 0],
  });
  for (let s = 0; s < 11; s++) {
    const stepH = 0.38 * (s + 1);
    addBlock(
      [twX, twBaseY + stepH - 0.16, twZ + 4.8 - s * 0.42],
      [1.5, 0.32, 0.52],
      'timber',
      0x684e36
    );
  }
  // Watchtower Brustwehr / Sniper Parapet Cover
  addBlock([twX - 1.85, twBaseY + 4.75, twZ], [0.18, 0.95, 3.7], 'timber', 0x5c442f);
  addBlock([twX + 1.85, twBaseY + 4.75, twZ], [0.18, 0.95, 3.7], 'timber', 0x5c442f);
  addBlock([twX, twBaseY + 4.75, twZ - 1.85], [3.7, 0.95, 0.18], 'timber', 0x5c442f);

  // Command Barracks Building (Enterable Concrete & Corrugated Zinc Structure)
  addBlock([cx, cFloor + 0.12, cz + 15], [16.0, 0.24, 9.0], 'concrete', 0x7d7870);
  addBlock([cx, cFloor + 1.85, cz + 19.3], [16.0, 3.5, 0.4], 'timber');
  addBlock([cx - 7.8, cFloor + 1.85, cz + 15], [0.4, 3.5, 8.6], 'timber');
  addBlock([cx + 7.8, cFloor + 1.85, cz + 15], [0.4, 3.5, 8.6], 'timber');
  addBlock([cx - 5.0, cFloor + 1.85, cz + 10.7], [6.0, 3.5, 0.4], 'timber');
  addBlock([cx + 5.0, cFloor + 1.85, cz + 10.7], [6.0, 3.5, 0.4], 'timber');
  addBlock([cx, cFloor + 3.7, cz + 15], [16.8, 0.3, 9.8], 'corrugated');

  // Camp Motor Pool & Defensive Perimeter (Heavy Launchers & Drone Bombs blow up APCs, Trucks & Containers!)
  const apcDestructible = { hp: 155, explosive: true, explosionRadius: 11.5, explosionDamage: 165 } as const;
  const truckDestructible = { hp: 130, explosive: true, explosionRadius: 10.5, explosionDamage: 155 } as const;
  const containerDestructible = { hp: 200, explosive: true, explosionRadius: 9.0, explosionDamage: 135 } as const;
  addPropOnGround('/assets/models/apc_vehicle.glb', cx - 2, cz + 1, -0.45, [1.35, 1.18, 3.25], [0, 1.18, 0], 0, apcDestructible);
  addPropOnGround('/assets/models/military_truck.glb', cx - 18, cz - 2, 0.32, [1.28, 1.45, 3.15], [0, 1.45, 0], 0, truckDestructible);
  addPropOnGround('/assets/models/military_truck.glb', cx + 3, cz - 22, -1.25, [1.28, 1.45, 3.15], [0, 1.45, 0], 0, truckDestructible);
  addPropOnGround('/assets/models/shipping_container.glb', cx + 19, cz - 7, 0.15, [1.22, 1.3, 3.02], [0, 1.3, 0], 0, containerDestructible);
  addPropOnGround('/assets/models/shipping_container.glb', cx - 21, cz - 14, -0.2, [1.22, 1.3, 3.02], [0, 1.3, 0], 0, containerDestructible);

  // ==========================================================================
  // 4. Ancient Mossy Brick Jungle Ruins (Central-South Clearing X: +24, Z: +46)
  // ==========================================================================
  const [rx, rz] = LANDMARKS.RUINS_CENTER;
  const rFloor = sampleTerrainHeight(rx, rz);
  addBlock([rx, rFloor + 0.15, rz], [18.0, 0.3, 18.0], 'concrete', 0x626058);
  addBlock([rx - 8.6, rFloor + 1.6, rz - 4.0], [0.75, 3.2, 9.0], 'brick', 0x745848);
  addBlock([rx + 8.6, rFloor + 1.3, rz + 3.5], [0.75, 2.6, 10.0], 'brick', 0x745848);
  addBlock([rx - 3.0, rFloor + 1.9, rz - 8.6], [9.5, 3.8, 0.75], 'brick', 0x6e5344);
  addBlock([rx + 3.5, rFloor + 0.9, rz + 8.6], [8.5, 1.8, 0.75], 'brick', 0x6e5344);
  addBlock([rx, rFloor + 0.75, rz], [3.4, 1.5, 1.2], 'concrete', 0x5c5b53);

  // ==========================================================================
  // 5. Sandbag Machine-Gun Bunkers, Road Convoy & Highland Sniper Outposts
  // ==========================================================================
  const bunkerPlacements: ReadonlyArray<readonly [number, number, number]> = [
    [sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z) - 13, LANDMARKS.NORTH_BRIDGE_Z - 3, 1.57],
    [sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z) + 13, LANDMARKS.NORTH_BRIDGE_Z + 3, -1.57],
    [sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z) - 13, LANDMARKS.SOUTH_BRIDGE_Z + 3, 1.45],
    [sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z) + 13, LANDMARKS.SOUTH_BRIDGE_Z - 3, -1.45],
    [cx - 23, cz + 2, 1.57],
    [vx + 21, vz + 3, -1.57],
    [64, -84, 0.45],  // NE Highland Sniper Overlook
    [-68, -86, -0.4], // NW Bamboo Ridge Outpost
    [rx - 2, rz + 12, 0.0],
  ];
  for (const [bx, bz, brot] of bunkerPlacements) {
    const swapAxes = Math.abs(Math.sin(brot)) > 0.7;
    addPropOnGround(
      '/assets/models/sandbag_bunker.glb',
      bx,
      bz,
      brot,
      swapAxes ? [0.48, 0.56, 1.45] : [1.45, 0.56, 0.48],
      [0, 0.56, 0],
      0,
      { hp: 135, explosive: false }
    );
  }

  // Ambush APC on main jungle road (explodes violently when hit by Heavy Launchers / Drone Bombs!)
  addPropOnGround('/assets/models/apc_vehicle.glb', -18, 25, 1.32, [1.35, 1.18, 3.25], [0, 1.18, 0], 0, apcDestructible);

  // ==========================================================================
  // 5B. Faction Command Flagpoles (Myanmar Army Flagpoles & EAO Resistance Flagpoles)
  //     + War-Ground Barbed-Wire Obstacles & Dug-In Earthwork Trench Berms
  // ==========================================================================
  const sBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
  const nBridgeX = sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z);

  // Myanmar Army (TATMADAW) Waving National Flagpoles at Camp HQ, Barracks & East Bridgeheads
  const myanmarFlagpoleSpots: ReadonlyArray<readonly [number, number, number]> = [
    [cx, cz + 7.5, 0.15],
    [cx - 19, cz + 6.5, 0.35],
    [sBridgeX + 16.5, LANDMARKS.SOUTH_BRIDGE_Z - 5.5, 0.2],
    [nBridgeX + 16.0, LANDMARKS.NORTH_BRIDGE_Z + 5.5, -0.15],
  ];
  for (const [fx, fz, frot] of myanmarFlagpoleSpots) {
    addPropOnGround('/assets/models/flagpole_myanmar.glb', fx, fz, frot, [0.35, 3.4, 0.35], [0, 3.4, 0]);
  }

  // EAO Forces Waving Flagpoles at Rural Teak Village HQ & West Bridgeheads
  const eaoFlagpoleSpots: ReadonlyArray<readonly [number, number, number]> = [
    [vx + 3.5, vz - 3.5, -0.2],
    [vx + 18.5, vz + 6.5, -0.1],
    [sBridgeX - 16.5, LANDMARKS.SOUTH_BRIDGE_Z + 5.5, -0.25],
    [nBridgeX - 16.0, LANDMARKS.NORTH_BRIDGE_Z - 5.5, 0.2],
  ];
  for (const [fx, fz, frot] of eaoFlagpoleSpots) {
    addPropOnGround('/assets/models/flagpole_eao.glb', fx, fz, frot, [0.35, 3.4, 0.35], [0, 3.4, 0]);
  }

  // War-Ground Concertina Barbed-Wire Entanglements & Dug-In Earthwork Trench Berms
  const barbedWirePlacements: ReadonlyArray<readonly [number, number, number]> = [
    [sBridgeX - 15.5, LANDMARKS.SOUTH_BRIDGE_Z - 5.5, 1.48],
    [sBridgeX + 15.5, LANDMARKS.SOUTH_BRIDGE_Z + 5.5, -1.48],
    [nBridgeX - 15.5, LANDMARKS.NORTH_BRIDGE_Z + 5.2, 1.52],
    [nBridgeX + 15.5, LANDMARKS.NORTH_BRIDGE_Z - 5.2, -1.52],
    [cx - 25.5, cz - 5.5, 1.57],
    [cx - 25.5, cz + 9.5, 1.57],
    [vx + 23.5, vz - 4.5, 1.57],
    [-22.5, 19.5, 0.32],
    [rx - 6.5, rz + 13.5, 0.12],
  ];
  for (const [wx, wz, wrot] of barbedWirePlacements) {
    const swapWire = Math.abs(Math.sin(wrot)) > 0.7;
    addPropOnGround(
      '/assets/models/barbed_wire.glb',
      wx,
      wz,
      wrot,
      swapWire ? [0.52, 0.55, 1.75] : [1.75, 0.55, 0.52],
      [0, 0.55, 0],
      0,
      { hp: 85, explosive: false }
    );
  }

  // Earthwork Firing Trench Parapets / Mud Berms across No-Man's-Land
  const trenchBerms: ReadonlyArray<readonly [number, number, number]> = [
    [sBridgeX - 18.5, LANDMARKS.SOUTH_BRIDGE_Z + 8.5, 0.28],
    [sBridgeX + 18.5, LANDMARKS.SOUTH_BRIDGE_Z - 8.5, -0.28],
    [-12.0, 18.5, 0.45],
    [29.0, -4.0, -0.38],
  ];
  for (const [tx, tz, trot] of trenchBerms) {
    const ty = sampleTerrainHeight(tx, tz);
    addBlock([tx, ty + 0.42, tz], [5.4, 0.88, 1.15], 'laterite', 0x4b3828, trot);
  }

  // Hero Collider Trees near key tactical firefights (thousands more rendered via GPU InstancedMesh!)
  const heroTrees: ReadonlyArray<readonly [number, number, number]> = [
    [-26, 8, 0.4],
    [-28, -18, 1.6],
    [18, -12, 2.3],
    [24, 16, 0.9],
    [-8, 52, 1.8],
    [42, 32, 2.7],
    [-64, 42, 0.5],
    [76, 22, 1.2],
    [-34, -56, 2.0],
    [32, -62, 0.7],
    [-72, -16, 1.4],
    [82, -48, 2.5],
  ];
  for (const [tx, tz, trot] of heroTrees) {
    addPropOnGround('/assets/models/jungle_tree.glb', tx, tz, trot, [0.48, 2.4, 0.48], [0, 2.4, 0]);
  }

  const heroPalms: ReadonlyArray<readonly [number, number, number]> = [
    [vx + 6, vz + 2, 0.5],
    [vx - 19, vz - 2, 1.9],
    [sampleRiverCenterX(10) - 11, 10, 1.1],
    [sampleRiverCenterX(-12) + 11, -12, 2.4],
    [rx + 12, rz - 8, 0.8],
    [cx - 8, cz + 22, 2.9],
  ];
  for (const [px, pz, prot] of heroPalms) {
    addPropOnGround('/assets/models/tropical_palm.glb', px, pz, prot, [0.32, 2.5, 0.32], [0, 2.5, 0]);
  }

  // Destructible Supply Crates & Explosive Fuel Barrels across Village, Camp, Bridges & Ruins
  const crateCoords: ReadonlyArray<readonly [number, number]> = [
    [vx + 4, vz - 5],
    [vx - 6, vz + 6],
    [cx - 4, cz - 5],
    [cx + 5, cz + 5],
    [rx - 4, rz + 3],
    [sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z) - 11, LANDMARKS.SOUTH_BRIDGE_Z - 2],
    [62, -82],
  ];
  for (const [kx, kz] of crateCoords) {
    addPropOnGround(
      '/assets/models/destructible_crate.glb',
      kx,
      kz,
      0.35,
      [0.5, 0.45, 0.5],
      [0, 0.45, 0],
      0,
      { hp: 65, explosive: false }
    );
  }

  const barrelCoords: ReadonlyArray<readonly [number, number]> = [
    [cx - 7, cz + 3],
    [cx + 11, cz - 3],
    [vx + 15, vz - 3],
    [rx + 5, rz - 4],
    [-15, 22],
    [sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z) + 11, LANDMARKS.NORTH_BRIDGE_Z - 2],
  ];
  for (const [ex, ez] of barrelCoords) {
    addPropOnGround(
      '/assets/models/explosive_barrel.glb',
      ex,
      ez,
      0,
      [0.31, 0.47, 0.31],
      [0, 0.47, 0],
      0,
      { hp: 45, explosive: true, explosionRadius: 8.0, explosionDamage: 130 }
    );
  }

  // ==========================================================================
  // 6. Jungle Live-Fire Shooting Range (NW Terrace around X: -62, Z: -56)
  // ==========================================================================
  const [rgX, rgZ] = LANDMARKS.RANGE_CENTER;
  const rgY = sampleTerrainHeight(rgX, rgZ);
  addBlock([rgX, rgY + 0.55, rgZ + 12], [12.0, 1.05, 0.8], 'timber', 0x6c5139);
  addBlock([rgX, rgY + 2.2, rgZ - 22], [16.0, 4.4, 1.2], 'laterite', 0x5c4433);

  const wp = (x: number, z: number): readonly [number, number, number] => [
    x,
    sampleWalkableSurfaceHeight(x, z),
    z,
  ];

  const southBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
  const northBridgeX = sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z);

  return {
    id: 'sector_zero',
    name: 'BAGO YOMA // MYANMAR FOREST VALLEY',
    boundsHalfExtent: 162,
    blocks,
    props,
    spawns: [
      // Myanmar Army (TATMADAW) forward staging east of River Bridge & Military Camp
      {
        team: 'TATMADAW',
        pos: [southBridgeX + 24, sampleTerrainHeight(southBridgeX + 24, 24) + 0.2, 24],
        yaw: Math.PI * 0.5,
      },
      {
        team: 'TATMADAW',
        pos: [cx - 12, sampleTerrainHeight(cx - 12, cz + 6) + 0.2, cz + 6],
        yaw: Math.PI * 0.55,
      },
      {
        team: 'TATMADAW',
        pos: [cx + 4, sampleTerrainHeight(cx + 4, cz - 6) + 0.2, cz - 6],
        yaw: Math.PI * 0.5,
      },
      // EAO Forces forward staging at Teak Village East Edge overlooking River Bridge
      {
        team: 'EAO',
        pos: [vx + 18, sampleTerrainHeight(vx + 18, vz + 6) + 0.2, vz + 6],
        yaw: -Math.PI * 0.5,
      },
      {
        team: 'EAO',
        pos: [vx + 4, sampleTerrainHeight(vx + 4, vz - 4) + 0.2, vz - 4],
        yaw: -Math.PI * 0.5,
      },
      {
        team: 'EAO',
        pos: [vx - 6, sampleTerrainHeight(vx - 6, vz + 10) + 0.2, vz + 10],
        yaw: -Math.PI * 0.52,
      },
      // Free-For-All Perimeter Forest Spawns
      { team: 'FFA', pos: [rx, sampleTerrainHeight(rx, rz + 10) + 0.2, rz + 10], yaw: 0 },
      { team: 'FFA', pos: [58, sampleTerrainHeight(58, -76) + 0.2, -76], yaw: 0.4 },
      { team: 'FFA', pos: [-60, sampleTerrainHeight(-60, -78) + 0.2, -78], yaw: -0.4 },
      { team: 'FFA', pos: [-22, sampleTerrainHeight(-22, 68) + 0.2, 68], yaw: 0 },
    ],
    coverNodes: [
      { id: 'cov_vil_1', pos: wp(vx + 19, vz + 3), crouchCover: true },
      { id: 'cov_vil_2', pos: wp(vx + 8, vz - 9), crouchCover: false },
      { id: 'cov_vil_3', pos: wp(vx - 10, vz + 6), crouchCover: false },
      { id: 'cov_brg_s1', pos: wp(southBridgeX - 13, LANDMARKS.SOUTH_BRIDGE_Z + 3), crouchCover: true },
      { id: 'cov_brg_s2', pos: wp(southBridgeX + 13, LANDMARKS.SOUTH_BRIDGE_Z - 3), crouchCover: true },
      { id: 'cov_brg_n1', pos: wp(northBridgeX - 13, LANDMARKS.NORTH_BRIDGE_Z - 3), crouchCover: true },
      { id: 'cov_brg_n2', pos: wp(northBridgeX + 13, LANDMARKS.NORTH_BRIDGE_Z + 3), crouchCover: true },
      { id: 'cov_cmp_1', pos: wp(cx - 22, cz + 2), crouchCover: true },
      { id: 'cov_cmp_2', pos: wp(cx - 6, cz + 1), crouchCover: false },
      { id: 'cov_ruin_1', pos: wp(rx - 2, rz + 11), crouchCover: true },
      { id: 'cov_ruin_2', pos: wp(rx + 6, rz + 2), crouchCover: false },
    ],
    patrolRoutes: [
      {
        id: 'route_south_bridge_assault',
        waypoints: [
          wp(vx + 16, vz + 4),
          wp(southBridgeX - 10, LANDMARKS.SOUTH_BRIDGE_Z),
          wp(southBridgeX + 12, LANDMARKS.SOUTH_BRIDGE_Z - 2),
          wp(cx - 20, cz + 4),
          wp(southBridgeX, LANDMARKS.SOUTH_BRIDGE_Z),
        ],
      },
      {
        id: 'route_north_bridge_flank',
        waypoints: [
          wp(-38, -26),
          wp(northBridgeX - 10, LANDMARKS.NORTH_BRIDGE_Z),
          wp(northBridgeX + 12, LANDMARKS.NORTH_BRIDGE_Z),
          wp(cx - 18, cz - 14),
          wp(northBridgeX, LANDMARKS.NORTH_BRIDGE_Z),
        ],
      },
      {
        id: 'route_ruins_and_valley',
        waypoints: [
          wp(cx - 12, cz + 18),
          wp(rx + 8, rz - 4),
          wp(rx - 6, rz + 4),
          wp(southBridgeX + 10, LANDMARKS.SOUTH_BRIDGE_Z + 6),
        ],
      },
      {
        id: 'route_village_perimeter',
        waypoints: [
          wp(vx - 6, vz - 14),
          wp(vx + 16, vz - 8),
          wp(southBridgeX - 12, LANDMARKS.SOUTH_BRIDGE_Z - 2),
          wp(vx + 10, vz + 14),
        ],
      },
    ],
    dominationZones: [
      {
        id: 'DOM_A',
        label: 'TEAK VILLAGE [A]',
        pos: [vx + 4, sampleTerrainHeight(vx + 4, vz), vz],
        radius: 6.5,
      },
      {
        id: 'DOM_B',
        label: 'RIVER BRIDGE [B]',
        pos: [southBridgeX, 0.72, LANDMARKS.SOUTH_BRIDGE_Z],
        radius: 5.8,
      },
      {
        id: 'DOM_C',
        label: 'MILITARY CAMP [C]',
        pos: [cx - 6, sampleTerrainHeight(cx - 6, cz - 2), cz - 2],
        radius: 6.5,
      },
    ],
    flagBases: {
      TATMADAW: [cx + 2, sampleTerrainHeight(cx + 2, cz), cz],
      EAO: [vx - 2, sampleTerrainHeight(vx - 2, vz), vz],
    },
    rangeTargets: [
      { id: 'tgt_12m', basePos: [rgX - 4.5, rgY, rgZ + 1], strafeSpan: 0.0, speed: 0.0 },
      { id: 'tgt_20m', basePos: [rgX, rgY, rgZ - 6], strafeSpan: 3.8, speed: 1.8 },
      { id: 'tgt_28m', basePos: [rgX + 4.0, rgY, rgZ - 13], strafeSpan: 3.2, speed: 2.4 },
      { id: 'tgt_35m', basePos: [rgX - 2.0, rgY, rgZ - 18], strafeSpan: 4.5, speed: 3.0 },
    ],
  };
}
