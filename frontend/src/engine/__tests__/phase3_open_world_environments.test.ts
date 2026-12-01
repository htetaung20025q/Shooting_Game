import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { WorldTimeOfDay } from '../../contracts/game.contracts';
import { RIVER_WATER_Y } from '../../../../shared/terrainMath';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';
import { EnvironmentManager } from '../world/EnvironmentManager';
import {
  bridgeLocalToWorld,
  buildOpenWorldCompiledTerrain,
  classifyOpenWorldSurface,
  OPEN_WORLD_BRIDGES,
  OPEN_WORLD_SEGMENTS,
  sampleOpenWorldRiverCenterX,
  sampleOpenWorldRoadInfo,
  sampleOpenWorldTerrainHeight,
  sampleOpenWorldTriangleWalkableHeight,
  sampleOpenWorldWalkableHeight,
  worldToBridgeLocal,
} from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';
import { RegionManager, WORLD_REGIONS } from '../world/RegionManager';
import { OPEN_WORLD_HALF, OPEN_WORLD_ROADS } from '../world/WorldManager';
import { computeYawFromDirection } from '../vehicle/VehiclePhysics';
import { VehicleManager } from '../vehicle/VehicleManager';

const TIME_PRESETS: readonly WorldTimeOfDay[] = ['DAWN', 'DAY', 'DUSK', 'NIGHT'];

describe('Phase 3: Open-World 1080m Terrain, Bridges, Physics & Multi-Region Environments', () => {
  it('builds a valid 1080m x 1080m compiled terrain heightfield with distinct region elevations and bridges', () => {
    const compiled = buildOpenWorldCompiledTerrain();
    const expectedVerts = (OPEN_WORLD_SEGMENTS + 1) * (OPEN_WORLD_SEGMENTS + 1);
    expect(compiled.trimeshVertices.length).toBe(expectedVerts * 3);
    expect(compiled.trimeshIndices.length).toBe(OPEN_WORLD_SEGMENTS * OPEN_WORLD_SEGMENTS * 6);

    // Verify all vertices have finite heights
    for (let i = 1; i < compiled.trimeshVertices.length; i += 3) {
      expect(Number.isFinite(compiled.trimeshVertices[i])).toBe(true);
    }

    // Distinct geographic elevation checks:
    const campY = sampleOpenWorldTerrainHeight(310, -180);
    const villageY = sampleOpenWorldTerrainHeight(-310, 240);
    const mountainY = sampleOpenWorldTerrainHeight(280, -380);
    const borderY = sampleOpenWorldTerrainHeight(-290, -370);
    const riverMidX = sampleOpenWorldRiverCenterX(40);
    const riverBedY = sampleOpenWorldTerrainHeight(riverMidX, 40);

    expect(campY).toBeGreaterThan(2.5);
    expect(campY).toBeLessThan(4.8);
    expect(villageY).toBeGreaterThan(0.2);
    expect(villageY).toBeLessThan(2.5);
    expect(mountainY).toBeGreaterThan(15.0);
    expect(borderY).toBeGreaterThan(7.0);
    expect(riverBedY).toBeLessThan(RIVER_WATER_Y - 0.8);

    // Every bridge deck spans cleanly above RIVER_WATER_Y
    for (const br of OPEN_WORLD_BRIDGES) {
      const deckY = sampleOpenWorldWalkableHeight(br.x, br.z);
      expect(deckY).toBeGreaterThan(RIVER_WATER_Y + 1.5);
      expect(deckY).toBeCloseTo(br.deckY, 2);
    }

    // Road, Bridge deck & Open-River surface classification
    const hwyRoad = sampleOpenWorldRoadInfo(145, 55);
    expect(hwyRoad.dist).toBeLessThan(hwyRoad.halfWidth);
    expect(classifyOpenWorldSurface(145, 55)).toBe('ROAD');
    expect(classifyOpenWorldSurface(OPEN_WORLD_BRIDGES[0].x, OPEN_WORLD_BRIDGES[0].z)).toBe('ROAD');
    const riverChannelX = sampleOpenWorldRiverCenterX(120);
    expect(classifyOpenWorldSurface(riverChannelX, 120)).toBe('SHALLOW_WATER');
    expect(classifyOpenWorldSurface(OPEN_WORLD_ROADS[0].points[0][0], OPEN_WORLD_ROADS[0].points[0][1])).toBe(
      'ROAD'
    );
  });

  it('places architectural blocks & props across all 7 regions within 540m half-extent and builds Rapier physics cleanly', async () => {
    const mapDef = buildOpenWorldMapDefinition();
    expect(mapDef.boundsHalfExtent).toBe(OPEN_WORLD_HALF);
    expect(mapDef.blocks.length).toBeGreaterThanOrEqual(20);
    expect(mapDef.props.length).toBeGreaterThanOrEqual(30);

    // Ensure every region has at least one static prop or architectural structure inside its radius
    const regionsCovered = new Set<string>();
    const allCoords = [
      ...mapDef.blocks.map((b) => [b.pos[0], b.pos[2]] as const),
      ...mapDef.props.map((p) => [p.pos[0], p.pos[2]] as const),
    ];
    for (const def of WORLD_REGIONS) {
      const [cx, cz] = def.center;
      const hasAsset = allCoords.some(([x, z]) => Math.hypot(x - cx, z - cz) <= def.radiusMeters);
      if (hasAsset) regionsCovered.add(def.id);
    }
    expect(regionsCovered.size).toBe(7);

    await PhysicsWorld.ensureInitialized();
    const physics = new PhysicsWorld();
    const compiledTerrain = buildOpenWorldCompiledTerrain();
    expect(() => physics.buildFromMap(mapDef, compiledTerrain)).not.toThrow();

    // Test walking physics step on Military Camp plateau (verifies dynamic open-world border clamp > 162m)
    physics.setPlayerPosition(310, 4.0, -180);
    physics.step();
    const stepResult = physics.moveCharacter({ x: 0, y: -0.6, z: 0.4 }, false);
    expect(Number.isFinite(stepResult.feetPos.y)).toBe(true);
    expect(stepResult.feetPos.x).toBeCloseTo(310, 1);
  });

  it('renders open-world river, GPU-instanced multi-region foliage, and updates EnvironmentManager across DAWN/DAY/DUSK/NIGHT', () => {
    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();

    const mapDef = buildOpenWorldMapDefinition();
    const compiledTerrain = buildOpenWorldCompiledTerrain();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(82, 16 / 9, 0.1, 1400);
    camera.position.set(310, 8, -180);

    const renderer = new MapRenderer(mockAssets, QUALITY_PROFILES.LOW);
    renderer.buildMap(scene, mapDef, compiledTerrain);
    expect(scene.children).toContain(renderer.root);
    expect(scene.fog).toBeInstanceOf(THREE.FogExp2);

    const regions = new RegionManager();
    const envManager = new EnvironmentManager(regions);

    for (const def of WORLD_REGIONS) {
      for (const tod of TIME_PRESETS) {
        const activeRegion = renderer.applyEnvironment(
          0.5,
          def.center[0],
          def.center[1],
          tod,
          envManager
        );
        expect(activeRegion).toBe(def.id);
      }
    }

    // Quality downgrade/upgrade rebuilds open-world instanced foliage without throwing
    expect(() => renderer.applyQuality(QUALITY_PROFILES.HIGH)).not.toThrow();
    expect(() => renderer.update(0.016, 1.2, camera)).not.toThrow();
  });

  it('aligns rotated bridges, clears under-deck terrain, and supports smooth multi-vehicle Raptor bridge crossings', () => {
    const mapDef = buildOpenWorldMapDefinition();

    // 1. Verify rotated local-world math, under-deck terrain clearance & flush approaches on all 3 bridges
    for (const br of OPEN_WORLD_BRIDGES) {
      for (const lx of [-br.halfLength + 1, 0, br.halfLength - 1]) {
        for (const lz of [-br.halfWidth + 0.6, 0, br.halfWidth - 0.6]) {
          const [wx, wz] = bridgeLocalToWorld(lx, lz, br);
          const roundTrip = worldToBridgeLocal(wx, wz, br);
          expect(roundTrip.lx).toBeCloseTo(lx, 4);
          expect(roundTrip.lz).toBeCloseTo(lz, 4);

          const rawGround = sampleOpenWorldTerrainHeight(wx, wz);
          expect(rawGround).toBeLessThanOrEqual(br.deckY - 0.04);
          expect(sampleOpenWorldTriangleWalkableHeight(wx, wz)).toBeCloseTo(br.deckY, 2);
          expect(classifyOpenWorldSurface(wx, wz)).toBe('ROAD');
        }
      }
      // Approach embankments transition smoothly to br.deckY without vertical cliff drops
      for (const endSign of [-1, 1] as const) {
        const [ax, az] = bridgeLocalToWorld(endSign * (br.halfLength + 1.5), 0, br);
        const hApproach = sampleOpenWorldTriangleWalkableHeight(ax, az);
        expect(Math.abs(hApproach - br.deckY)).toBeLessThan(0.12);
      }
    }

    // 2. Verify a 2-vehicle Ford Raptor convoy crosses ow_bridge_highway_river without nosediving or overlapping
    const br = OPEN_WORLD_BRIDGES[0];
    const sceneRoot = new THREE.Group();
    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();
    const vm = new VehicleManager(mockAssets, sceneRoot);

    const [startX, startZ] = bridgeLocalToWorld(-br.halfLength - 6, 0, br);
    const [endX, endZ] = bridgeLocalToWorld(br.halfLength + 6, 0, br);
    const [escortX, escortZ] = bridgeLocalToWorld(-br.halfLength - 18, 0, br);
    const bridgeYaw = computeYawFromDirection(endX - startX, endZ - startZ);

    const lead = vm.spawnVehicle({
      id: 'bridge_test_lead',
      typeId: 'ford_raptor',
      faction: 'TATMADAW',
      convoyRole: 'PLAYER_LEAD',
      convoyOrderIndex: 0,
      pos: [startX, sampleOpenWorldTriangleWalkableHeight(startX, startZ), startZ],
      yaw: bridgeYaw,
    });
    const escort = vm.spawnVehicle({
      id: 'bridge_test_escort',
      typeId: 'ford_raptor',
      faction: 'TATMADAW',
      convoyRole: 'AI_ESCORT',
      convoyOrderIndex: 1,
      pos: [escortX, sampleOpenWorldTriangleWalkableHeight(escortX, escortZ), escortZ],
      yaw: bridgeYaw,
    });
    vm.mountPlayer(lead.id);

    for (let i = 0; i < 180; i++) {
      // Drive forward for 120 steps (~2.0s), then brake abruptly near exit to verify escort spacing
      const throttle = i < 120 ? 0.9 : 0;
      const handbrake = i >= 120;
      vm.step(
        1 / 60,
        { throttle, steer: 0, handbrake },
        sampleOpenWorldTriangleWalkableHeight,
        classifyOpenWorldSurface,
        mapDef,
        520
      );
      expect(Math.abs(lead.physics.pitchRad)).toBeLessThan(0.14);
      expect(lead.physics.pos.y).toBeGreaterThanOrEqual(br.deckY - 0.14);
      expect(Math.abs(escort.physics.pitchRad)).toBeLessThan(0.14);
      expect(escort.physics.pos.y).toBeGreaterThanOrEqual(br.deckY - 0.14);
      const hullDist = lead.physics.pos.distanceTo(escort.physics.pos);
      expect(hullDist).toBeGreaterThan(lead.physics.config.hullHalfExtents[2] * 1.9);
    }

    // Confirm lead vehicle actually traversed past center of bridge onto the eastern half
    const endLocal = worldToBridgeLocal(lead.physics.pos.x, lead.physics.pos.z, br);
    expect(endLocal.lx).toBeGreaterThan(4.0);
  });
});
