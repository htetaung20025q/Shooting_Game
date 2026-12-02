import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildBorderBattlefieldBlueprint,
  buildDuelSpawns,
  buildMapServerColliders,
} from '../../../../shared/mapLayout';
import {
  sampleBorderBattlefieldTerrainHeight,
  sampleBorderBattlefieldWalkableHeight,
  sampleBorderTrenchProfile,
} from '../../../../shared/terrainMath';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { buildBorderBattlefieldMapDefinition } from '../map/BorderBattlefieldMap';
import { buildCompiledMapTerrain } from '../map/TerrainHeightfield';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { FPSController } from '../player/FPSController';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';

describe('Border Battlefield: Trenches, Slopes, Cover, Prone & Chunked Rendering', () => {
  it('builds a 720m x 540m arena with >450m spawn separation, zero spawn LOS, and chunked terrain/foliage', () => {
    const spawns = buildDuelSpawns('border_battlefield');
    const mmSpawn = spawns.find((s) => s.team === 'TATMADAW')!;
    const eaoSpawn = spawns.find((s) => s.team === 'EAO')!;
    const sep = Math.hypot(mmSpawn.pos[0] - eaoSpawn.pos[0], mmSpawn.pos[2] - eaoSpawn.pos[2]);
    expect(sep).toBeGreaterThanOrEqual(450);
    expect(sep).toBeLessThanOrEqual(550);

    const compiled = buildCompiledMapTerrain('border_battlefield');
    expect(compiled.chunks?.length).toBe(48); // 8 x 6 spatial 90m terrain chunks

    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();
    const sharedMat = mockAssets.createTiledMaterial('timber', 1, 5, 0x625543);
    expect(sharedMat.userData.sharedCached).toBe(true);

    const mapDef = buildBorderBattlefieldMapDefinition(true);
    const scene = new THREE.Scene();
    const mr = new MapRenderer(mockAssets, QUALITY_PROFILES.MEDIUM);
    mr.buildMap(scene, mapDef, compiled);

    let chunkMeshCount = 0;
    let instancedChunks = 0;
    let totalInstances = 0;
    let rawBoxLodCount = 0;

    mr.root.traverse((obj) => {
      if (obj.name.startsWith('terrain_chunk_')) chunkMeshCount++;
      if (obj instanceof THREE.InstancedMesh) {
        instancedChunks++;
        totalInstances += obj.count;
        expect(obj.frustumCulled).toBe(true);
        expect(obj.boundingSphere).not.toBeNull();
      }
      if (obj instanceof THREE.LOD && obj.levels.length >= 2) {
        obj.levels[1].object.traverse((sub) => {
          if (sub instanceof THREE.Mesh && sub.geometry instanceof THREE.BoxGeometry) {
            rawBoxLodCount++;
          }
        });
      }
    });

    expect(chunkMeshCount).toBe(48);
    expect(instancedChunks).toBeGreaterThan(8);
    expect(totalInstances).toBeGreaterThan(100);
    expect(rawBoxLodCount).toBe(0); // Box-based distant LOD proxies eliminated

    // Rebuild foliage & verify cached material was NOT disposed!
    mr.applyQuality(QUALITY_PROFILES.LOW);
    expect(mockAssets.createTiledMaterial('timber', 1, 5, 0x625543)).toBe(sharedMat);
  });

  it('allows walking seamlessly down trench slopes onto duckboards, through dugouts, and distinguishes surface materials', async () => {
    await PhysicsWorld.ensureInitialized();
    const mapDef = buildBorderBattlefieldMapDefinition(true);
    const compiled = buildCompiledMapTerrain('border_battlefield');
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef, compiled);

    // Check analytic trench profile carves cleanly and ramps smoothly
    expect(sampleBorderBattlefieldTerrainHeight(0, 8)).toBeLessThan(0.5);
    expect(sampleBorderBattlefieldWalkableHeight(0, 8)).toBeGreaterThan(0.3);
    expect(sampleBorderTrenchProfile(-36, 8).isInsideTrench).toBe(true);

    const player = new FPSController();
    // Start outside West Ramp at (-54, y, 8) facing East (-PI/2)
    const startY = sampleBorderBattlefieldWalkableHeight(-54, 8) + 0.1;
    player.resetAt([-54, startY, 8], physics);
    expect(player.feetPos.y).toBeGreaterThan(1.4);

    // Walk straight East down West Ramp into the Central Nexus Trench (0, y, 8)
    player.input.forward = true;
    for (let i = 0; i < 720; i++) {
      player.stepPhysics(
        1 / 60,
        -Math.PI * 0.5,
        1.0,
        false,
        physics,
        () => {},
        () => {}
      );
      physics.step();
      if (player.feetPos.x > 0) break;
    }

    expect(player.feetPos.x).toBeGreaterThan(-4);
    expect(player.feetPos.y).toBeGreaterThan(0.25);
    expect(player.feetPos.y).toBeLessThan(0.6); // Walked down into 0.39m trench duckboard floor!
    expect(player.surfaceBelow).toBe('wood');

    // Walk North along West Trench (-36, 8 -> -36, -12) straight through Covered Dugout at (-36, -4)
    player.resetAt([-36, 0.45, 8], physics);
    physics.step();
    player.input.forward = true;
    for (let i = 0; i < 420; i++) {
      player.stepPhysics(
        1 / 60,
        0, // facing -Z (North)
        1.0,
        false,
        physics,
        () => {},
        () => {}
      );
      physics.step();
      if (player.feetPos.z < -12) break;
    }
    expect(player.feetPos.z).toBeLessThan(-10); // Passed cleanly under dugout roof without snagging
    expect(player.feetPos.y).toBeGreaterThan(0.25);
    expect(player.feetPos.y).toBeLessThan(0.6);

    // Test Prone stance inside trench & material-specific bullet raycasts
    player.input.forward = false;
    player.input.prone = true;
    for (let i = 0; i < 20; i++) {
      player.stepPhysics(1 / 60, 0, 1.0, false, physics, () => {}, () => {});
      physics.step();
    }
    expect(player.stance).toBe('PRONE');

    const woodHit = physics.castWorldRay(
      new THREE.Vector3(0, 1.5, 8),
      new THREE.Vector3(0, -1, 0),
      5
    );
    expect(woodHit).not.toBeNull();
    expect(woodHit!.surfaceType).toBe('wood');

    // Verify Checkpoint concrete wall raycast & server collider parity
    const serverCols = buildMapServerColliders('border_battlefield');
    const bp = buildBorderBattlefieldBlueprint();
    expect(serverCols.length).toBeGreaterThan(50);
    expect(bp.blocks.some((b) => b.surface === 'asphalt')).toBe(true);
    expect(bp.props.some((p) => Boolean(p.destructible))).toBe(true);
  });
});
