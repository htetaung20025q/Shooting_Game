import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildDuelSpawns, buildMapServerColliders } from '../../../../shared/mapLayout';
import { MULTIPLAYER_MAP_SPECS } from '../../../../shared/multiplayerTypes';
import {
  getMapBoundsHalf,
  HIGHLAND_VILLAGE_BRIDGE_ZS,
  sampleHighlandRiverCenterX,
  sampleMapRegionName,
  sampleMapWalkableHeight,
} from '../../../../shared/terrainMath';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { buildCityDistrictMapDefinition } from '../map/CityDistrictMap';
import { buildHighlandVillageMapDefinition } from '../map/HighlandVillageMap';
import { buildCompiledMapTerrain, sampleMapTriangleWalkableHeight } from '../map/TerrainHeightfield';
import { createClientKinematicReplayStep } from '../net/ReconciliationBuffer';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';

describe('Phase 12: Expanded 640m City District & Highland Village 1v1/5v5 Arenas', () => {
  it('builds 640m City District & Highland Village maps with 1:1 colliders, bridges & expanded 1v1 spawns', async () => {
    await PhysicsWorld.ensureInitialized();

    for (const mapId of ['city_district', 'highland_village'] as const) {
      const def =
        mapId === 'city_district'
          ? buildCityDistrictMapDefinition()
          : buildHighlandVillageMapDefinition();
      expect(def.boundsHalfExtent).toBe(300);
      expect(getMapBoundsHalf(mapId)).toBe(300);
      expect(MULTIPLAYER_MAP_SPECS[mapId].sizeMeters).toBe(640);

      const terrain = buildCompiledMapTerrain(mapId);
      expect(terrain.trimeshVertices.length).toBe(161 * 161 * 3);

      const serverCols = buildMapServerColliders(mapId);
      expect(serverCols.length).toBeGreaterThanOrEqual(35);

      const duelSpawns = buildDuelSpawns(mapId);
      const tSpawn = duelSpawns.find((s) => s.team === 'TATMADAW')!;
      const eSpawn = duelSpawns.find((s) => s.team === 'EAO')!;
      const duelDistance = Math.hypot(tSpawn.pos[0] - eSpawn.pos[0], tSpawn.pos[2] - eSpawn.pos[2]);
      expect(duelDistance).toBeGreaterThan(120);

      // Verify Rapier physics & Three.js MapRenderer build cleanly without throwing
      const physics = new PhysicsWorld();
      expect(() => physics.buildFromMap(def, terrain)).not.toThrow();

      const mockAssets = new AssetRegistry();
      mockAssets.cloneModel = () => new THREE.Group();
      const scene = new THREE.Scene();
      const renderer = new MapRenderer(mockAssets, QUALITY_PROFILES.LOW);
      expect(() => renderer.buildMap(scene, def, terrain)).not.toThrow();
    }

    // Bridge deck & neighborhood naming spot checks
    expect(sampleMapWalkableHeight('city_district', 0, 0)).toBeGreaterThan(1.4);
    expect(sampleMapRegionName('city_district', 0, -110)).toBe('MUNICIPAL TOWER PLAZA');
    expect(sampleMapRegionName('city_district', -195, 36)).toBe('WEST TIMBER SUBURB');

    const hvBridgeX = sampleHighlandRiverCenterX(HIGHLAND_VILLAGE_BRIDGE_ZS[0]);
    expect(sampleMapWalkableHeight('highland_village', hvBridgeX, HIGHLAND_VILLAGE_BRIDGE_ZS[0])).toBeGreaterThan(
      1.5
    );
    expect(sampleMapTriangleWalkableHeight('highland_village', 22, -18)).toBeGreaterThan(1.2);
    expect(sampleMapRegionName('highland_village', 128, -72)).toBe('MONASTERY BRICK COURTYARD');
  });

  it('allows client kinematic replay beyond Sector Zero 162m cap up to 300m on City District', () => {
    const replay = createClientKinematicReplayStep(
      0,
      0,
      0,
      ['ma1_carbine', 'usp45_pistol', 'rpg7_launcher'],
      'city_district'
    );
    const out = replay(220, 2.0, 220, {
      seq: 1,
      dt: 1 / 30,
      forward: true,
      backward: false,
      left: false,
      right: false,
      analogX: 0,
      analogZ: 0,
      sprint: true,
      crouch: false,
      jump: false,
      ads: false,
      yaw: 0,
      pitch: 0,
      weaponSlot: 0,
    });
    expect(out.x).toBeGreaterThan(180);
    expect(out.z).toBeGreaterThan(180);
  });
});
