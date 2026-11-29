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
    rotY = 0,
    invisible = false
  ): void => {
    blocks.push({
      id: `blk_${++blkSeq}`,
      pos,
      size,
      surface,
      tintHex,
      rotY,
      castShadow: surface !== 'water' && !invisible,
      invisible,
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
    // High-detail sculpted East-West teak truss & suspension wooden_bridge.glb
    props.push({
      id: `prop_${++propSeq}`,
      modelPath: '/assets/models/wooden_bridge.glb',
      pos: [bx, 0.52, bridgeZ],
      rotY: 0,
      colliderHalfExtents: [8.6, 0.22, 2.2],
      colliderCenterOffset: [0, 0.0, 0],
    });
    // Invisible precision physics colliders matching sculpted approach ramps & open timber guardrails
    addBlock([bx - 9.8, 0.36, bridgeZ], [3.2, 0.34, 4.2], 'timber', 0x6b5038, 0, true);
    addBlock([bx + 9.8, 0.36, bridgeZ], [3.2, 0.34, 4.2], 'timber', 0x6b5038, 0, true);
    addBlock([bx, 1.08, bridgeZ - 2.08], [17.2, 0.72, 0.16], 'timber', 0x5c432d, 0, true);
    addBlock([bx, 1.08, bridgeZ + 2.08], [17.2, 0.72, 0.16], 'timber', 0x5c432d, 0, true);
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
  // Open Rustic Teak Post-and-Rail Village Perimeter Fences (replaces flat dark plank walls)
  const addPostRailFence = (x0: number, z0: number, x1: number, z1: number, spans: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const rotY = -Math.atan2(dz, dx);
    const midX = (x0 + x1) * 0.5;
    const midZ = (z0 + z1) * 0.5;
    const fy = sampleTerrainHeight(midX, midZ);
    // Upper & lower horizontal split-teak rails
    addBlock([midX, fy + 0.94, midZ], [len, 0.1, 0.09], 'timber', 0x6f543b, rotY);
    addBlock([midX, fy + 0.48, midZ], [len, 0.09, 0.08], 'timber', 0x624932, rotY);
    // Upright spaced fence posts
    for (let i = 0; i <= spans; i++) {
      const t = i / spans;
      const px = x0 + dx * t;
      const pz = z0 + dz * t;
      const py = sampleTerrainHeight(px, pz);
      addBlock([px, py + 0.58, pz], [0.16, 1.18, 0.16], 'timber', 0x563f2a, rotY);
    }
  };
  addPostRailFence(vx - 24, vz - 13, vx - 24, vz + 5, 6);
  addPostRailFence(vx - 24, vz + 10, vx - 24, vz + 22, 4);
  addPostRailFence(vx - 21, vz + 26, vx - 3, vz + 26, 6);
  addPostRailFence(vx + 6, vz - 24, vx + 22, vz - 24, 5);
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
      [1.5, 0.22, 0.48],
      'timber',
      0x684e36
    );
  }
  // Watchtower Brustwehr / Framed Sniper Parapet Cover (lower chest wall + top timber rail & corner posts)
  addBlock([twX - 1.85, twBaseY + 4.58, twZ], [0.16, 0.62, 3.65], 'timber', 0x5c442f);
  addBlock([twX + 1.85, twBaseY + 4.58, twZ], [0.16, 0.62, 3.65], 'timber', 0x5c442f);
  addBlock([twX, twBaseY + 4.58, twZ - 1.85], [3.65, 0.62, 0.16], 'timber', 0x5c442f);
  addBlock([twX - 1.85, twBaseY + 5.18, twZ], [0.12, 0.1, 3.75], 'timber', 0x72563d);
  addBlock([twX + 1.85, twBaseY + 5.18, twZ], [0.12, 0.1, 3.75], 'timber', 0x72563d);
  addBlock([twX, twBaseY + 5.18, twZ - 1.85], [3.75, 0.1, 0.12], 'timber', 0x72563d);

  // Command Barracks Building (Architectural Enterable Concrete, Masonry & Corrugated Steel Military HQ)
  const bZ = cz + 15;
  // Raised reinforced concrete foundation slab + front entrance steps
  addBlock([cx, cFloor + 0.18, bZ], [16.6, 0.36, 9.6], 'concrete', 0x827d75);
  addBlock([cx, cFloor + 0.09, bZ - 5.1], [4.4, 0.18, 0.85], 'concrete', 0x77736b);

  // Rear Concrete/Masonry Wall + Concrete Dado & Upper Cladding
  addBlock([cx, cFloor + 2.02, bZ + 4.35], [16.0, 3.35, 0.42], 'concrete', 0x9b968a);
  addBlock([cx, cFloor + 0.82, bZ + 4.46], [16.1, 0.96, 0.24], 'brick', 0x6c594c);

  // Side Walls with Framed Recessed Windows + Concrete Sills & Rain-Hood Sunshades
  for (const sideSign of [-1, 1]) {
    const wx = cx + sideSign * 7.82;
    addBlock([wx, cFloor + 1.05, bZ], [0.42, 1.42, 8.6], 'concrete', 0x9b968a);
    addBlock([wx, cFloor + 3.22, bZ], [0.42, 0.95, 8.6], 'concrete', 0x9b968a);
    // Window piers flanking two glazed bays
    addBlock([wx, cFloor + 2.25, bZ - 3.35], [0.44, 1.08, 1.9], 'concrete', 0x938e83);
    addBlock([wx, cFloor + 2.25, bZ], [0.44, 1.08, 1.8], 'concrete', 0x938e83);
    addBlock([wx, cFloor + 2.25, bZ + 3.35], [0.44, 1.08, 1.9], 'concrete', 0x938e83);
    // Glazed windows + concrete sills + overhanging corrugated sunshades
    for (const wz of [bZ - 1.65, bZ + 1.65]) {
      addBlock([wx, cFloor + 2.25, wz], [0.12, 1.02, 1.5], 'glass');
      addBlock([wx + sideSign * 0.16, cFloor + 1.72, wz], [0.34, 0.12, 1.66], 'concrete', 0x76726a);
      addBlock([wx + sideSign * 0.34, cFloor + 2.86, wz], [0.68, 0.1, 1.78], 'corrugated', 0x5c625e);
    }
  }

  // Front Facade Walls (with 3.6m central HQ doorway + twin framed front windows & sunshades)
  for (const sideSign of [-1, 1]) {
    const fx = cx + sideSign * 4.95;
    addBlock([fx, cFloor + 1.05, bZ - 4.35], [6.1, 1.42, 0.42], 'concrete', 0x9b968a);
    addBlock([fx, cFloor + 3.22, bZ - 4.35], [6.1, 0.95, 0.42], 'concrete', 0x9b968a);
    addBlock([cx + sideSign * 7.15, cFloor + 2.25, bZ - 4.35], [1.7, 1.08, 0.44], 'concrete', 0x938e83);
    addBlock([cx + sideSign * 2.75, cFloor + 2.25, bZ - 4.35], [1.7, 1.08, 0.44], 'concrete', 0x938e83);
    // Front glazed window + sill + sunshade
    addBlock([fx, cFloor + 2.25, bZ - 4.35], [2.7, 1.02, 0.12], 'glass');
    addBlock([fx, cFloor + 1.72, bZ - 4.52], [2.88, 0.12, 0.34], 'concrete', 0x76726a);
    addBlock([fx, cFloor + 2.86, bZ - 4.7], [3.0, 0.1, 0.68], 'corrugated', 0x5c625e);
  }
  // Doorway header transom + concrete frame + projecting steel porch awning & support posts
  addBlock([cx, cFloor + 3.32, bZ - 4.35], [3.8, 0.78, 0.44], 'concrete', 0x8d887d);
  addBlock([cx, cFloor + 2.94, bZ - 5.25], [4.6, 0.14, 1.95], 'corrugated', 0x4c5450);
  addBlock([cx - 2.05, cFloor + 1.62, bZ - 6.02], [0.18, 2.6, 0.18], 'corrugated', 0x434946);
  addBlock([cx + 2.05, cFloor + 1.62, bZ - 6.02], [0.18, 2.6, 0.18], 'corrugated', 0x434946);

  // Structural Concrete Corner & Bay Pilasters (breaks up flat box silhouette!)
  for (const px of [cx - 7.95, cx - 2.0, cx + 2.0, cx + 7.95]) {
    addBlock([px, cFloor + 2.02, bZ - 4.46], [0.46, 3.42, 0.46], 'concrete', 0x76726a);
    addBlock([px, cFloor + 2.02, bZ + 4.46], [0.46, 3.42, 0.46], 'concrete', 0x76726a);
  }
  // Overhanging Multi-Tier Corrugated Zinc Roof + Eaves Fascia + Roof Comms Mast
  addBlock([cx, cFloor + 3.82, bZ], [17.4, 0.24, 10.6], 'corrugated', 0x555c58);
  addBlock([cx, cFloor + 4.16, bZ], [16.4, 0.44, 6.2], 'corrugated', 0x4b524e);
  addBlock([cx, cFloor + 4.5, bZ], [16.8, 0.24, 2.2], 'corrugated', 0x434a46);
  // Roof VHF Tactical Communications Mast
  addBlock([cx + 5.6, cFloor + 5.8, bZ - 2.4], [0.14, 3.2, 0.14], 'corrugated', 0x3a403d);
  addBlock([cx + 5.6, cFloor + 6.9, bZ - 2.4], [1.4, 0.08, 0.08], 'corrugated', 0x4a524e);
  addBlock([cx + 5.6, cFloor + 6.4, bZ - 2.4], [0.08, 0.08, 1.4], 'corrugated', 0x4a524e);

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
  // 4. Ancient Mossy Brick Jungle Temple Ruins (Central-South Clearing X: +24, Z: +46)
  // ==========================================================================
  const [rx, rz] = LANDMARKS.RUINS_CENTER;
  const rFloor = sampleTerrainHeight(rx, rz);
  // Stepped weathered stone temple platform
  addBlock([rx, rFloor + 0.16, rz], [18.8, 0.32, 18.8], 'concrete', 0x5c5b52);
  addBlock([rx, rFloor + 0.36, rz], [15.6, 0.16, 15.6], 'concrete', 0x66645a);
  // Eroded brick perimeter sanctuary walls + corner pilasters
  addBlock([rx - 8.6, rFloor + 1.6, rz - 4.0], [0.78, 3.2, 8.8], 'brick', 0x745848);
  addBlock([rx + 8.6, rFloor + 1.3, rz + 3.5], [0.78, 2.6, 9.6], 'brick', 0x745848);
  addBlock([rx - 3.0, rFloor + 1.9, rz - 8.6], [9.4, 3.8, 0.78], 'brick', 0x6e5344);
  addBlock([rx + 3.5, rFloor + 0.9, rz + 8.6], [8.4, 1.8, 0.78], 'brick', 0x6e5344);
  // Temple colonnade brick pillars with stepped bases, capitals & broken stone architrave lintel
  const ruinPillars: ReadonlyArray<readonly [number, number, number]> = [
    [rx - 8.6, rz - 8.6, 4.4],
    [rx - 8.6, rz + 0.6, 3.6],
    [rx + 2.0, rz - 8.6, 4.1],
    [rx + 8.6, rz - 1.6, 3.4],
    [rx + 8.6, rz + 8.6, 2.8],
    [rx - 3.8, rz + 8.6, 3.2],
  ];
  for (const [px, pz, ph] of ruinPillars) {
    addBlock([px, rFloor + 0.55, pz], [1.28, 0.42, 1.28], 'concrete', 0x626056);
    addBlock([px, rFloor + ph * 0.5, pz], [0.96, ph, 0.96], 'brick', 0x7a5c4b);
    addBlock([px, rFloor + ph + 0.14, pz], [1.26, 0.28, 1.26], 'concrete', 0x68655c);
  }
  // Stone architrave beam spanning North colonnade
  addBlock([rx - 3.3, rFloor + 4.35, rz - 8.6], [11.4, 0.46, 1.15], 'concrete', 0x69675d);
  // Central stepped shrine pedestal & carved monolith altar
  addBlock([rx, rFloor + 0.62, rz], [4.4, 0.44, 2.4], 'concrete', 0x5d5c53);
  addBlock([rx, rFloor + 1.22, rz], [3.0, 0.84, 1.3], 'brick', 0x735747);
  addBlock([rx, rFloor + 1.78, rz], [2.2, 0.34, 1.1], 'concrete', 0x6a685e);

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
      // Myanmar Army (TATMADAW) Dedicated East Camp Respawn Base (6 safe rally points facing West)
      {
        team: 'TATMADAW',
        pos: [cx - 8, sampleTerrainHeight(cx - 8, cz - 8) + 0.2, cz - 8],
        yaw: Math.PI * 0.5,
      },
      {
        team: 'TATMADAW',
        pos: [cx + 4, sampleTerrainHeight(cx + 4, cz - 6) + 0.2, cz - 6],
        yaw: Math.PI * 0.5,
      },
      {
        team: 'TATMADAW',
        pos: [cx - 6, sampleTerrainHeight(cx - 6, cz + 6) + 0.2, cz + 6],
        yaw: Math.PI * 0.52,
      },
      {
        team: 'TATMADAW',
        pos: [cx + 10, sampleTerrainHeight(cx + 10, cz + 2) + 0.2, cz + 2],
        yaw: Math.PI * 0.5,
      },
      {
        team: 'TATMADAW',
        pos: [cx + 2, sampleTerrainHeight(cx + 2, cz - 18) + 0.2, cz - 18],
        yaw: Math.PI * 0.48,
      },
      {
        team: 'TATMADAW',
        pos: [cx - 12, sampleTerrainHeight(cx - 12, cz + 14) + 0.2, cz + 14],
        yaw: Math.PI * 0.54,
      },
      // EAO Forces Dedicated West Teak Village Respawn Base (6 safe rally points facing East)
      {
        team: 'EAO',
        pos: [vx + 6, sampleTerrainHeight(vx + 6, vz + 4) + 0.2, vz + 4],
        yaw: -Math.PI * 0.5,
      },
      {
        team: 'EAO',
        pos: [vx - 4, sampleTerrainHeight(vx - 4, vz - 6) + 0.2, vz - 6],
        yaw: -Math.PI * 0.5,
      },
      {
        team: 'EAO',
        pos: [vx - 8, sampleTerrainHeight(vx - 8, vz + 10) + 0.2, vz + 10],
        yaw: -Math.PI * 0.52,
      },
      {
        team: 'EAO',
        pos: [vx + 10, sampleTerrainHeight(vx + 10, vz - 8) + 0.2, vz - 8],
        yaw: -Math.PI * 0.48,
      },
      {
        team: 'EAO',
        pos: [vx - 12, sampleTerrainHeight(vx - 12, vz + 2) + 0.2, vz + 2],
        yaw: -Math.PI * 0.5,
      },
      {
        team: 'EAO',
        pos: [vx + 4, sampleTerrainHeight(vx + 4, vz + 16) + 0.2, vz + 16],
        yaw: -Math.PI * 0.54,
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
