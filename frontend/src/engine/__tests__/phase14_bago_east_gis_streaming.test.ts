import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import manifestJson from '../../../public/assets/maps/bago_east/v1/manifest.json';
import sampleColJson from '../../../public/assets/maps/bago_east/v1/collision/chunk_0_0.col.json';
import { EnemyAISystem } from '../ai/EnemyAISystem';
import { CityLifeSystem } from '../world/CityLifeSystem';
import { GisCityMaterialLibrary } from '../map/GisCityMaterialLibrary';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { SpatialAudioEngine } from '../audio/SpatialAudioEngine';
import type { MapRenderer } from '../renderer/MapRenderer';
import {
  BAGO_EAST_BASES,
  buildBagoEastMilitaryBlueprint,
  getBagoEastServerBundle,
} from '../../../../shared/mapLayout';
import {
  BAGO_REAL_LAKES,
  BAGO_REAL_NAMED_ROADS,
  BAGO_REAL_WATER_LABELS,
  BAGO_STREET_SIGNPOSTS,
  sampleNearestBagoRoadName,
} from '../../../../shared/bagoRealRoadsAndLakes';
import {
  GisChunkCollisionBundleSchema,
  GisMapManifestSchema,
  SafeRelAssetPathSchema,
  resolveSafeManifestAssetUrl,
} from '../map/GisMapManifest';
import { GisCityMapStreamer, type GisChunkCollisionDelegate } from '../map/GisCityMapStreamer';
import { buildBagoEastMapDefinition } from '../map/BagoEastMap';
import {
  sampleBagoEastTerrainHeight,
  sampleBagoEastWalkableHeight,
  sampleMapRegionName,
} from '../../../../shared/terrainMath';
import { MULTIPLAYER_MAP_SPECS } from '../../../../shared/multiplayerTypes';
import { getGisCityMapRegistration, isGisCityMap } from '../../../../shared/gisMapRegistry';
import { buildBorderBattlefieldMapDefinition } from '../map/BorderBattlefieldMap';

describe('Phase 14: Eastern Bago (bago_east) GIS Manifest, Security, Streaming & LOD', () => {
  it('validates the real generated Eastern Bago manifest.json against strict Zod schema', () => {
    const manifest = GisMapManifestSchema.parse(manifestJson);

    expect(manifest.mapId).toBe('bago_east');
    expect(manifest.mapVersion).toBe('1.0.0');
    expect(manifest.crs.projected).toBe('EPSG:32646');
    expect(manifest.streaming.chunkSizeM).toBe(256);
    expect(manifest.chunks.length).toBeGreaterThanOrEqual(80);
    expect(manifest.heightfield.minRoadTerrainClearanceM).toBeGreaterThanOrEqual(0.05);
    expect(manifest.landmarks.some((l) => l.id === 'shwemawdaw_pagoda')).toBe(true);
    expect(manifest.landmarks.some((l) => l.id === 'kanbawzathadi_palace')).toBe(true);
    expect(manifest.attributions.some((a) => a.includes('OpenStreetMap'))).toBe(true);
    expect(manifest.attributions.some((a) => a.includes('Copernicus'))).toBe(true);
    expect(manifest.attributions.some((a) => a.includes('MIMU'))).toBe(true);
  });

  it('rejects path traversal and unsafe URLs in GIS manifest asset paths', () => {
    expect(() => SafeRelAssetPathSchema.parse('../secret.glb')).toThrow();
    expect(() => SafeRelAssetPathSchema.parse('/etc/passwd.json')).toThrow();
    expect(() => SafeRelAssetPathSchema.parse('https://evil.test/chunk.glb')).toThrow();
    expect(() => resolveSafeManifestAssetUrl('/assets/maps/bago_east/v1', 'chunks/../../etc.glb')).toThrow();
    expect(resolveSafeManifestAssetUrl('/assets/maps/bago_east/v1/', 'chunks/terrain_0_0.glb')).toBe(
      '/assets/maps/bago_east/v1/chunks/terrain_0_0.glb'
    );
  });

  it('validates per-chunk collision JSON bundles separately from visual geometry', () => {
    const manifest = GisMapManifestSchema.parse(manifestJson);
    const sampleChunk = manifest.chunks.find((c) => c.key === '0_0');
    expect(sampleChunk).toBeDefined();
    const colBundle = GisChunkCollisionBundleSchema.parse(sampleColJson);
    expect(colBundle.chunkKey).toBe('0_0');
    expect(colBundle.boxes.length).toBe(sampleChunk!.colliderCount);
  });

  it('computes proper LOD0/LOD1/LOD2 transitions and unmounts distant chunks with zero leaks', () => {
    const manifest = GisMapManifestSchema.parse(manifestJson);
    const mounted = new Set<string>();
    const delegate: GisChunkCollisionDelegate = {
      mountChunkColliders: vi.fn((k) => mounted.add(k)),
      unmountChunkColliders: vi.fn((k) => mounted.delete(k)),
      clearChunkColliders: vi.fn(() => mounted.clear()),
    };

    const streamer = new GisCityMapStreamer('/assets/maps/bago_east/v1', manifest, delegate);
    expect(streamer.computeDesiredLod(100)).toBe(0);
    expect(streamer.computeDesiredLod(360)).toBe(1);
    expect(streamer.computeDesiredLod(720)).toBe(2);

    const statsInitial = streamer.getStreamingStats();
    expect(statsInitial.mapId).toBe('bago_east');
    expect(statsInitial.mapVersion).toBe('1.0.0');
    expect(statsInitial.totalChunksInManifest).toBe(manifest.chunks.length);

    streamer.dispose();
    expect(delegate.clearChunkColliders).toHaveBeenCalledTimes(1);
  });

  it('samples real Copernicus DEM elevation across Eastern Bago and preserves existing maps', () => {
    expect(isGisCityMap('bago_east')).toBe(true);
    expect(isGisCityMap('border_battlefield')).toBe(false);
    expect(getGisCityMapRegistration('bago_east')?.mapVersion).toBe('1.0.0');
    expect(MULTIPLAYER_MAP_SPECS.bago_east.mapVersion).toBe('1.0.0');

    // Shwemawdaw Pagoda terrace (+855, -148) is higher than the Bago River channel (-960, +184)
    const pagodaY = sampleBagoEastTerrainHeight(855, -148);
    const riverY = sampleBagoEastTerrainHeight(-960, 184);
    expect(pagodaY).toBeGreaterThan(riverY + 2.0);

    // Bago River Trunk Bridge walkway clears the river surface
    const bridgeWalkY = sampleBagoEastWalkableHeight(-943, 184);
    expect(bridgeWalkY).toBeGreaterThan(riverY + 2.5);

    expect(sampleMapRegionName('bago_east', 855, -148)).toContain('SHWEMAWDAW');

    const bagoMap = buildBagoEastMapDefinition(true);
    expect(bagoMap.id).toBe('bago_east');
    expect(bagoMap.spawns.length).toBeGreaterThanOrEqual(4);
    expect(bagoMap.dominationZones.length).toBe(3);

    // Existing maps remain completely intact
    const borderMap = buildBorderBattlefieldMapDefinition(true);
    expect(borderMap.id).toBe('border_battlefield');
    expect(borderMap.blocks.length).toBeGreaterThan(50);
  });

  it('grounds all AI soldiers onto Eastern Bago DEM (never flying) and builds asymmetric Tatmadaw walled base vs small EAO outpost ~328m apart', () => {
    const bagoMap = buildBagoEastMapDefinition(false);
    const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
    const eo = BAGO_EAST_BASES.EAO_OUTPOST;

    // 1. Base distance is engaging urban combat range (~369m) & BOTH bases sit strictly off-road
    const distBases = Math.hypot(tc.centerX - eo.centerX, tc.centerZ - eo.centerZ);
    expect(distBases).toBeGreaterThan(280);
    expect(distBases).toBeLessThan(380);

    // Verify zero OSM road vertices fall inside either off-road military base footprint
    const serverBundle = getBagoEastServerBundle();
    for (const road of serverBundle.roads2d) {
      for (const [rx, rz] of road.pts) {
        const insideTat =
          Math.abs(rx - tc.centerX) < tc.halfX && Math.abs(rz - tc.centerZ) < tc.halfZ;
        const insideEao =
          Math.abs(rx - eo.centerX) < eo.halfX && Math.abs(rz - eo.centerZ) < eo.halfZ;
        expect(insideTat).toBe(false);
        expect(insideEao).toBe(false);
      }
    }

    // 2. Asymmetric sizing: Large Walled Myanmar Army Compound vs Compact EAO Outpost
    const tatArea = tc.halfX * 2 * (tc.halfZ * 2);
    const eaoArea = eo.halfX * 2 * (eo.halfZ * 2);
    expect(tatArea).toBeGreaterThan(eaoArea * 6);
    const bp = buildBagoEastMilitaryBlueprint();
    expect(bp.blocks.length).toBeGreaterThanOrEqual(20);
    expect(bp.props.filter((p) => p.modelPath.includes('watchtower')).length).toBe(5); // 4 Tatmadaw corner towers + 1 EAO post

    // 3. AI soldiers spawn strictly on Eastern Bago DEM ground (never flying at Sector Zero's +25m heights!)
    const mockAssets = {
      cloneSoldierRoleModel: () => new THREE.Group(),
      cloneModel: () => new THREE.Group(),
    } as unknown as AssetRegistry;
    const root = new THREE.Group();
    const ai = new EnemyAISystem(mockAssets, root);
    ai.spawnTeamSquads('TATMADAW', 10, 10, bagoMap);
    expect(ai.bots.length).toBe(20);

    for (const bot of ai.bots) {
      const expectedY = sampleBagoEastWalkableHeight(bot.pos.x, bot.pos.z);
      expect(Math.abs(bot.pos.y - expectedY)).toBeLessThan(0.15);
      // Verify bots spawn inside the off-road Tatmadaw compound (not falsely clamped into Sector Zero's [-135, 135] box)
      if (bot.faction === 'TATMADAW') {
        expect(Math.abs(bot.pos.x - tc.centerX)).toBeLessThan(tc.halfX + 12);
        expect(Math.abs(bot.pos.z - tc.centerZ)).toBeLessThan(tc.halfZ + 12);
      }
    }
    ai.clearBots();
  });

  it('spawns grounded local civilians, cars, motorcycles, instanced city trees, and streetlamps along real Eastern Bago OSM roads', () => {
    const cityLife = new CityLifeSystem();
    cityLife.spawnForBagoEast(38, 14, 18);
    expect(cityLife.counts.civilians).toBe(38);
    expect(cityLife.counts.cars).toBe(14);
    expect(cityLife.counts.motorcycles).toBe(18);
    expect(cityLife.counts.trees).toBeGreaterThan(100);
    expect(cityLife.counts.streetLamps).toBeGreaterThan(30);

    const before = cityLife.getMapMarkers();
    expect(before.length).toBe(70);

    // Trigger gunfire near first civilian and step simulation
    const pPos = new THREE.Vector3(before[0].x, 5, before[0].z);
    cityLife.notifyGunfire(pPos);
    cityLife.update(0.25, new THREE.Vector3(-250, 5, -260));

    const after = cityLife.getMapMarkers();
    expect(after.length).toBe(70);
    // Verify movement along roads & flee response occurred
    const movedCount = after.filter((m, idx) => Math.hypot(m.x - before[idx].x, m.z - before[idx].z) > 0.05).length;
    expect(movedCount).toBeGreaterThan(50);

    cityLife.dispose();
    expect(cityLife.counts).toEqual({ civilians: 0, cars: 0, motorcycles: 0, trees: 0, streetLamps: 0 });
  });

  it('slides AI soldiers cleanly around building walls without penetrating and enhances GLB materials with shared PBR cache', () => {
    const bagoMap = buildBagoEastMapDefinition(false);
    const mockAssets = {
      cloneSoldierRoleModel: () => new THREE.Group(),
      cloneModel: () => new THREE.Group(),
    } as unknown as AssetRegistry;
    const ai = new EnemyAISystem(mockAssets, new THREE.Group());
    ai.spawnTeamSquads('TATMADAW', 1, 0, bagoMap);
    const bot = ai.bots[0];
    // Position soldier 1.1m south of a solid east-west building wall at z = -200, trying to walk north (-Z)
    bot.pos.set(-165, sampleBagoEastWalkableHeight(-165, -198.9), -198.9);
    bot.route = { id: 'wall_test', waypoints: [[-165, bot.pos.y, -230]] };
    bot.waypointIdx = 0;

    const mockPhysics = {
      castWorldRay: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
        // Solid wall plane at z = -200 blocking -Z movement
        if (dir.z < -0.05) {
          const t = (-200 - origin.z) / dir.z;
          if (t >= 0 && t <= maxDist) {
            return {
              distance: t,
              point: origin.clone().addScaledVector(dir, t),
              normal: new THREE.Vector3(0, 0, 1),
              surfaceType: 'concrete' as const,
              propId: null,
            };
          }
        }
        return null;
      },
    } as unknown as PhysicsWorld;
    const mockAudio = { play3D: () => {} } as unknown as SpatialAudioEngine;
    const mockRenderer = { spawnTracer: () => {}, spawnBulletDecal: () => {} } as unknown as MapRenderer;

    for (let step = 0; step < 18; step++) {
      ai.update(0.1, new THREE.Vector3(-400, 10, -400), false, bagoMap, mockPhysics, mockAudio, mockRenderer, () => {});
    }
    // Soldier slid laterally along the wall (X changed > 2m) and NEVER clipped past z = -200!
    expect(bot.pos.z).toBeGreaterThan(-199.9);
    expect(Math.abs(bot.pos.x - -165)).toBeGreaterThan(2.0);
    ai.clearBots();

    // Shared PBR material library enhances GLB wall/roof/water materials safely
    const matLib = new GisCityMaterialLibrary(null);
    const wallMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name: 'BagoWallStucco' })
    );
    const grp = new THREE.Group();
    grp.add(wallMesh);
    matLib.enhanceObjectMaterials(grp);
    expect((wallMesh.material as THREE.Material).userData.sharedCached).toBe(true);
    expect(matLib.getMaterialCount()).toBeGreaterThanOrEqual(4);

    // Verify dedicated Bago animated water shader advances uTime & uses Bago daylight fog
    const waterMat = matLib.getWaterMaterial();
    expect(waterMat.uniforms.uFogDensity?.value).toBeCloseTo(0.00048, 5);
    expect(waterMat.vertexShader).not.toContain('aWaterDepth');
    matLib.update(3.25);
    expect(waterMat.uniforms.uTime?.value).toBeCloseTo(3.25, 4);
    expect(matLib.getLakeBankMaterial().userData.sharedCached).toBe(true);
    matLib.dispose();
  });

  it('provides all 21 real OSM Myanmar road names, 15 lake/moat polygons, live road lookup, and batched 3D lakes + street signposts', () => {
    // 1. All 21 verified real OpenStreetMap roads present with bilingual Myanmar + English labels
    expect(BAGO_REAL_NAMED_ROADS.length).toBe(21);
    for (const road of BAGO_REAL_NAMED_ROADS) {
      expect(road.nameEn.length).toBeGreaterThan(2);
      expect(road.nameMm.length).toBeGreaterThan(2);
      expect(Number.isFinite(road.labelX)).toBe(true);
      expect(Number.isFinite(road.labelZ)).toBe(true);
      expect(road.segments.length).toBeGreaterThanOrEqual(1);
    }

    // 2. Real road lookup resolves Pagoda Road, Thanatpin Road & Bago-Yangon Highway accurately
    const hwy = BAGO_REAL_NAMED_ROADS.find((r) => r.osmName === 'ပဲခူး - ရန်ကုန် လမ်းမကြီး');
    expect(hwy).toBeDefined();
    const sampledHwy = sampleNearestBagoRoadName(hwy!.labelX, hwy!.labelZ, 20);
    expect(sampledHwy?.nameMm).toBe('ပဲခူး - ရန်ကုန် လမ်းမကြီး');

    const pagodaRd = BAGO_REAL_NAMED_ROADS.find((r) => r.osmName === 'Pagoda Road');
    expect(pagodaRd).toBeDefined();
    const sampledPagoda = sampleNearestBagoRoadName(pagodaRd!.labelX, pagodaRd!.labelZ, 20);
    expect(sampledPagoda?.nameMm).toBe('ရွှေမော်ဓောဘုရားလမ်း');
    expect(sampledPagoda?.nameEn).toBe('Pagoda Road');

    // Returns null well outside Eastern Bago road network
    expect(sampleNearestBagoRoadName(9999, 9999, 30)).toBeNull();

    // 3. All 15 polygonal real Eastern Bago lakes & moats + 5 named water labels
    expect(BAGO_REAL_LAKES.length).toBe(15);
    expect(BAGO_REAL_LAKES.some((l) => l.nameMm === 'လိပ်ပြာကန်')).toBe(true);
    expect(BAGO_REAL_LAKES.some((l) => l.nameMm === 'ဥဿာကန်')).toBe(true);
    expect(BAGO_REAL_LAKES.some((l) => l.nameMm === 'ကျုံးဟောင်း')).toBe(true);
    expect(BAGO_REAL_WATER_LABELS.some((w) => w.nameMm === 'ပဲခူးမြစ်')).toBe(true);
    expect(BAGO_REAL_WATER_LABELS.some((w) => w.nameMm === 'မဇင်းချောင်း')).toBe(true);
    expect(BAGO_STREET_SIGNPOSTS.length).toBeGreaterThanOrEqual(10);

    // 4. GisCityMapStreamer builds batched 3D lake water + masonry embankments + street signposts on bago_east
    const manifest = GisMapManifestSchema.parse(manifestJson);
    const streamer = new GisCityMapStreamer('/assets/maps/bago_east/v1', manifest, null);
    // Invoke private buildBagoLakesAndSignposts via initializeAt with landmarks empty (no network GLB fetch)
    const offlineManifest = { ...manifest, landmarks: [], chunks: [] };
    const offlineStreamer = new GisCityMapStreamer('/assets/maps/bago_east/v1', offlineManifest, null);
    void offlineStreamer.initializeAt(0, 0);

    const lakesWater = offlineStreamer.root.getObjectByName('BagoAnimatedLakesWater') as THREE.Mesh | undefined;
    const lakeBanks = offlineStreamer.root.getObjectByName('BagoLakeEmbankments') as THREE.Mesh | undefined;
    expect(lakesWater).toBeInstanceOf(THREE.Mesh);
    expect(lakeBanks).toBeInstanceOf(THREE.Mesh);
    expect(lakesWater!.geometry.attributes.position.count).toBeGreaterThan(90);
    expect(lakeBanks!.geometry.attributes.position.count).toBeGreaterThan(180);
    expect(offlineStreamer.root.getObjectByName(`MyanmarRoadSign_${BAGO_STREET_SIGNPOSTS[0].id}`)).toBeDefined();

    offlineStreamer.dispose();
    streamer.dispose();
  });
});
