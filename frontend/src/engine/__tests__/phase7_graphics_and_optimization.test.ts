import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { TERRAIN_HALF } from '../map/TerrainHeightfield';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';
import { buildOpenWorldCompiledTerrain, OPEN_WORLD_BRIDGES } from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';
import { WORLD_REGIONS } from '../world/RegionManager';
import { OPEN_WORLD_HALF, OPEN_WORLD_ROADS } from '../world/WorldManager';

describe('Phase 7: Graphics Scalability, LOD, Frustum Culling & Optimization', () => {
  it('enforces low-end compatibility and monotonic quality scaling across LOW/MEDIUM/HIGH/ULTRA', () => {
    const { LOW, MEDIUM, HIGH, ULTRA } = QUALITY_PROFILES;

    expect(LOW.dprMax).toBe(1.0);
    expect(LOW.shadowsEnabled).toBe(false);
    expect(LOW.postProcessing).toBe(false);

    expect(LOW.lodFarMeters).toBeLessThan(MEDIUM.lodFarMeters);
    expect(MEDIUM.lodFarMeters).toBeLessThan(HIGH.lodFarMeters);
    expect(HIGH.lodFarMeters).toBeLessThan(ULTRA.lodFarMeters);

    expect(LOW.vegetationDensityMultiplier).toBeLessThan(MEDIUM.vegetationDensityMultiplier);
    expect(MEDIUM.vegetationDensityMultiplier).toBeLessThan(HIGH.vegetationDensityMultiplier);
    expect(HIGH.vegetationDensityMultiplier).toBeLessThan(ULTRA.vegetationDensityMultiplier);

    expect(LOW.shadowMapSize).toBeLessThanOrEqual(MEDIUM.shadowMapSize);
    expect(MEDIUM.shadowMapSize).toBeLessThanOrEqual(HIGH.shadowMapSize);
    expect(HIGH.shadowMapSize).toBeLessThanOrEqual(ULTRA.shadowMapSize);
  });

  it('builds GPU-instanced foliage with computed boundingSpheres, frustum culling, and LOD props', () => {
    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();

    const mapDef = buildOpenWorldMapDefinition();
    const compiledTerrain = buildOpenWorldCompiledTerrain();
    const scene = new THREE.Scene();

    const renderer = new MapRenderer(mockAssets, QUALITY_PROFILES.MEDIUM);
    renderer.buildMap(scene, mapDef, compiledTerrain);

    const diag = renderer.getRenderDiagnostics();
    expect(diag.isOpenWorldMap).toBe(true);
    expect(diag.instancedMeshesCount).toBeGreaterThanOrEqual(5);
    expect(diag.totalInstancesRendered).toBeGreaterThan(0);
    expect(diag.lodCount).toBeGreaterThan(0);
    expect(diag.lodFarMeters).toBe(QUALITY_PROFILES.MEDIUM.lodFarMeters);

    let verifiedInstanced = 0;
    let verifiedLods = 0;
    renderer.root.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        verifiedInstanced++;
        expect(obj.frustumCulled).toBe(true);
        expect(obj.boundingSphere).not.toBeNull();
        expect(Number.isFinite(obj.boundingSphere?.radius ?? 0)).toBe(true);
        expect(obj.boundingSphere?.radius ?? 0).toBeGreaterThan(0);
      }
      if (obj instanceof THREE.LOD && obj.levels.length >= 2) {
        verifiedLods++;
        expect(obj.levels[1].distance).toBe(QUALITY_PROFILES.MEDIUM.lodFarMeters);
      }
    });

    expect(verifiedInstanced).toBe(diag.instancedMeshesCount);
    expect(verifiedLods).toBeGreaterThan(0);
  });

  it('dynamically updates LOD distances, shadow frustums, and foliage density on quality change', () => {
    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();

    const mapDef = buildOpenWorldMapDefinition();
    const compiledTerrain = buildOpenWorldCompiledTerrain();
    const scene = new THREE.Scene();

    const renderer = new MapRenderer(mockAssets, QUALITY_PROFILES.LOW);
    renderer.buildMap(scene, mapDef, compiledTerrain);

    const lowDiag = renderer.getRenderDiagnostics();
    expect(lowDiag.shadowsEnabled).toBe(false);
    expect(lowDiag.lodFarMeters).toBe(QUALITY_PROFILES.LOW.lodFarMeters);

    let sunLight: THREE.DirectionalLight | null = null;
    renderer.root.traverse((obj) => {
      if (obj instanceof THREE.DirectionalLight) {
        sunLight = obj;
      }
    });
    expect(sunLight).not.toBeNull();

    renderer.applyQuality(QUALITY_PROFILES.MEDIUM);
    const medDiag = renderer.getRenderDiagnostics();
    expect(medDiag.shadowsEnabled).toBe(true);
    expect(medDiag.lodFarMeters).toBe(QUALITY_PROFILES.MEDIUM.lodFarMeters);
    expect(sunLight!.shadow.camera.right).toBe(62);

    renderer.applyQuality(QUALITY_PROFILES.ULTRA);
    const ultraDiag = renderer.getRenderDiagnostics();
    expect(ultraDiag.shadowsEnabled).toBe(true);
    expect(ultraDiag.shadowMapSize).toBe(QUALITY_PROFILES.ULTRA.shadowMapSize);
    expect(ultraDiag.lodFarMeters).toBe(QUALITY_PROFILES.ULTRA.lodFarMeters);
    expect(ultraDiag.totalInstancesRendered).toBeGreaterThan(lowDiag.totalInstancesRendered);
    expect(sunLight!.shadow.camera.right).toBe(78);

    renderer.root.traverse((obj) => {
      if (obj instanceof THREE.LOD && obj.levels.length >= 2) {
        expect(obj.levels[1].distance).toBe(QUALITY_PROFILES.ULTRA.lodFarMeters);
      }
    });

    renderer.applyQuality(QUALITY_PROFILES.LOW);
    expect(sunLight!.castShadow).toBe(false);
    expect(sunLight!.shadow.camera.right).toBe(48);
  });

  it('keeps open-world tactical map regions, roads, and bridges inside the 1080m map bounds', () => {
    expect(OPEN_WORLD_HALF).toBeGreaterThan(TERRAIN_HALF);
    expect(OPEN_WORLD_HALF).toBe(540);

    for (const region of WORLD_REGIONS) {
      expect(Math.abs(region.center[0])).toBeLessThanOrEqual(OPEN_WORLD_HALF);
      expect(Math.abs(region.center[1])).toBeLessThanOrEqual(OPEN_WORLD_HALF);
    }

    for (const road of OPEN_WORLD_ROADS) {
      for (const [x, z] of road.points) {
        expect(Math.abs(x)).toBeLessThanOrEqual(OPEN_WORLD_HALF);
        expect(Math.abs(z)).toBeLessThanOrEqual(OPEN_WORLD_HALF);
      }
    }

    for (const bridge of OPEN_WORLD_BRIDGES) {
      expect(Math.abs(bridge.x)).toBeLessThanOrEqual(OPEN_WORLD_HALF);
      expect(Math.abs(bridge.z)).toBeLessThanOrEqual(OPEN_WORLD_HALF);
    }
  });
});
