import * as THREE from 'three';
import type { AssetRegistry } from './AssetRegistry';
import type { RegionId, WorldTimeOfDay } from '../../contracts/game.contracts';
import type { PropPlacement, StaticBoxBlock, TacticalMapDefinition } from '../map/MapTypes';
import type { QualityProfile } from '../core/QualityManager';
import type { EnvironmentManager } from '../world/EnvironmentManager';
import {
  buildOpenWorldCompiledTerrain,
  OPEN_WORLD_BRIDGES,
  OPEN_WORLD_SEGMENTS,
  sampleOpenWorldRiverCenterX,
  sampleOpenWorldRoadInfo,
  sampleOpenWorldTerrainHeight,
  worldToBridgeLocal,
} from '../world/OpenWorldHeightfield';
import { OPEN_WORLD_HALF, OPEN_WORLD_ROADS, OPEN_WORLD_SIZE } from '../world/WorldManager';
import {
  attachWindBannerWave,
  createAtmosphericSkyDome,
  createCanopyFoliageMaterial,
  createJungleRiverMaterial,
  createLushGrassMaterial,
  createSunShaftMaterial,
  createVolumetricSmokeMaterial,
  createWaterfallMaterial,
  createWindVegetationMaterial,
  enhanceRealisticTerrainMaterial,
} from './Shaders';
import { ObjectPool } from '../core/ObjectPool';
import {
  BATTLE_CRATERS,
  buildCompiledMapTerrain,
  buildCompiledTerrain,
  type CompiledTerrainData,
  LANDMARKS,
  RIVER_WATER_Y,
  sampleMainRoadZ,
  sampleRiverCenterX,
  sampleTerrainHeight,
  TERRAIN_HALF,
  TERRAIN_SEGMENTS,
  TERRAIN_SIZE,
} from '../map/TerrainHeightfield';
import type { MultiplayerMapId } from '../../../../shared/multiplayerTypes';
import { isGisCityMap } from '../../../../shared/gisMapRegistry';
import type { GisCityMapStreamer, GisStreamingStats } from '../map/GisCityMapStreamer';
import {
  getMapSegments,
  getMapSize,
  isCityAsphaltRoad,
  sampleBorderBattlefieldTerrainHeight,
  sampleBorderHighwayDistance,
  sampleBorderTrenchProfile,
  sampleCityDistrictTerrainHeight,
  sampleHighlandRiverCenterX,
  sampleHighlandVillageTerrainHeight,
} from '../../../../shared/terrainMath';

interface ActiveShell {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
}

interface ActiveTracer {
  line: THREE.Line;
  age: number;
  maxAge: number;
}

interface ActiveDebris {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
}

interface ActiveRocketSmoke {
  mesh: THREE.Mesh;
  age: number;
}

interface ActiveFireball {
  group: THREE.Group;
  core: THREE.Mesh;
  shell: THREE.Mesh;
  shockRing: THREE.Mesh;
  age: number;
  maxAge: number;
  scaleMult: number;
}

interface SavedPropVisualState {
  posY: number;
  rotX: number;
  rotZ: number;
  origMaterials: Array<{
    mesh: THREE.Mesh;
    material: THREE.Material | THREE.Material[];
  }>;
}

export interface RangeTargetVisual {
  readonly id: string;
  readonly group: THREE.Group;
  readonly basePos: THREE.Vector3;
  readonly strafeSpan: number;
  readonly speed: number;
  hitTilt: number;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class MapRenderer {
  public readonly root = new THREE.Group();
  private readonly propVisuals = new Map<string, THREE.Object3D>();
  private readonly propSavedStates = new Map<string, SavedPropVisualState>();
  private readonly wreckFires: Array<{
    group: THREE.Group;
    smokePlane: THREE.Mesh;
    flameMesh: THREE.Mesh;
    phase: number;
  }> = [];
  private readonly smokePlanes: THREE.Mesh[] = [];
  private readonly smokeMaterial = createVolumetricSmokeMaterial();
  private readonly riverMaterial = createJungleRiverMaterial();
  private readonly waterfallMaterial = createWaterfallMaterial();
  private readonly sunShaftMaterial = createSunShaftMaterial();
  private readonly windTimeUniform = { value: 0 };
  private skyDome: THREE.Mesh | null = null;
  private foliageGroup: THREE.Group | null = null;
  private foliageCullChunks: THREE.InstancedMesh[] = [];

  private readonly decalMeshes: THREE.Mesh[] = [];
  private decalCursor = 0;
  private concreteDecalMat!: THREE.MeshBasicMaterial;
  private metalDecalMat!: THREE.MeshBasicMaterial;
  private readonly craterMeshes: THREE.Mesh[] = [];
  private craterCursor = 0;
  private readonly rocketSmokePool: ObjectPool<ActiveRocketSmoke>;
  private readonly fireballPool: ObjectPool<ActiveFireball>;

  private readonly shellPool: ObjectPool<ActiveShell>;
  private readonly tracerPool: ObjectPool<ActiveTracer>;
  private readonly debrisPool: ObjectPool<ActiveDebris>;
  public readonly rangeTargets: RangeTargetVisual[] = [];
  public readonly zoneRings = new Map<string, THREE.Mesh>();
  public readonly flagMeshes = new Map<'TATMADAW' | 'EAO', THREE.Group>();
  private dustMotes: THREE.Points | null = null;
  private sunShaftGroup: THREE.Group | null = null;
  private readonly terrainFastModeUniform = { value: 0.0 };
  private rainLines: THREE.LineSegments | null = null;
  private readonly rainUniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uRainAlpha: { value: 0.0 },
  };
  private weatherRainEnabled = true;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private activeScene: THREE.Scene | null = null;
  private isOpenWorldMap = false;
  private activeMapId: string = 'sector_zero';
  private gisCityStreamer: GisCityMapStreamer | null = null;
  private explosionFlash!: THREE.PointLight;
  private rocketLight!: THREE.PointLight;
  private explosionFlashAge = 99;

  public constructor(
    private readonly assets: AssetRegistry,
    private quality: QualityProfile
  ) {
    const shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.024, 8);
    shellGeo.rotateX(Math.PI * 0.5);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xd4a64a,
      metalness: 0.92,
      roughness: 0.22,
    });

    this.shellPool = new ObjectPool<ActiveShell>(
      40,
      () => {
        const mesh = new THREE.Mesh(shellGeo, shellMat);
        mesh.visible = false;
        this.root.add(mesh);
        return {
          mesh,
          vel: new THREE.Vector3(),
          rotVel: new THREE.Vector3(),
          age: 0,
        };
      },
      (item) => {
        item.mesh.visible = false;
      }
    );

    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xffe096,
      transparent: true,
      opacity: 0.85,
    });
    this.tracerPool = new ObjectPool<ActiveTracer>(
      28,
      () => {
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(),
          new THREE.Vector3(0, 0, -1),
        ]);
        const line = new THREE.Line(geo, tracerMat.clone());
        line.visible = false;
        line.frustumCulled = false;
        this.root.add(line);
        return { line, age: 0, maxAge: 0.065 };
      },
      (item) => {
        item.line.visible = false;
      }
    );

    const debrisGeo = new THREE.BoxGeometry(0.18, 0.12, 0.24);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0x5c4c34,
      roughness: 0.85,
      metalness: 0.15,
    });
    this.debrisPool = new ObjectPool<ActiveDebris>(
      56,
      () => {
        const mesh = new THREE.Mesh(debrisGeo, debrisMat);
        mesh.visible = false;
        this.root.add(mesh);
        return { mesh, vel: new THREE.Vector3(), rotVel: new THREE.Vector3(), age: 0 };
      },
      (item) => {
        item.mesh.visible = false;
      }
    );

    const puffGeo = new THREE.SphereGeometry(0.28, 8, 8);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xd6cfc2,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.rocketSmokePool = new ObjectPool<ActiveRocketSmoke>(
      72,
      () => {
        const mesh = new THREE.Mesh(puffGeo, puffMat.clone());
        mesh.visible = false;
        this.root.add(mesh);
        return { mesh, age: 0 };
      },
      (item) => {
        item.mesh.visible = false;
      }
    );

    const fbCoreGeo = new THREE.SphereGeometry(0.68, 14, 14);
    const fbShellGeo = new THREE.SphereGeometry(1.18, 16, 16);
    const fbRingGeo = new THREE.RingGeometry(0.75, 1.18, 32);
    fbRingGeo.rotateX(-Math.PI * 0.5);

    this.fireballPool = new ObjectPool<ActiveFireball>(
      12,
      () => {
        const group = new THREE.Group();
        const core = new THREE.Mesh(
          fbCoreGeo,
          new THREE.MeshBasicMaterial({
            color: 0xfff5c0,
            transparent: true,
            opacity: 0.96,
            depthWrite: false,
          })
        );
        const shell = new THREE.Mesh(
          fbShellGeo,
          new THREE.MeshBasicMaterial({
            color: 0xff5a14,
            transparent: true,
            opacity: 0.84,
            depthWrite: false,
          })
        );
        const shockRing = new THREE.Mesh(
          fbRingGeo,
          new THREE.MeshBasicMaterial({
            color: 0xffb03a,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.82,
            depthWrite: false,
          })
        );
        shockRing.position.y = 0.08;
        group.add(core, shell, shockRing);
        group.visible = false;
        this.root.add(group);
        return { group, core, shell, shockRing, age: 0, maxAge: 0.56, scaleMult: 1.0 };
      },
      (item) => {
        item.group.visible = false;
      }
    );
  }

  public buildMap(
    scene: THREE.Scene,
    mapDef: TacticalMapDefinition,
    sharedTerrain?: CompiledTerrainData
  ): void {
    this.activeScene = scene;
    this.activeMapId = mapDef.id;
    this.isOpenWorldMap = mapDef.id === 'bago_open_world';
    const isGisCity = isGisCityMap(mapDef.id);
    const isLargeArena = mapDef.boundsHalfExtent > 250;
    scene.add(this.root);

    // 1. Natural Myanmar Highland Sky Dome & Humid Rainforest Atmospheric Fog
    this.skyDome = createAtmosphericSkyDome(
      isGisCity ? 1680 : this.isOpenWorldMap ? 960 : isLargeArena ? 760 : 520
    );
    this.root.add(this.skyDome);
    scene.background = new THREE.Color(isGisCity ? 0x8fb3c9 : 0x6d8e9c);
    scene.fog = new THREE.FogExp2(
      isGisCity ? 0xc2d5df : 0x9fb8aa,
      isGisCity ? 0.00048 : this.isOpenWorldMap ? 0.0018 : isLargeArena ? 0.0024 : 0.0042
    );

    // 2. Physically-Accurate Tropical Sunlight + Emerald Canopy Sky/Ground Bounce
    this.hemiLight = new THREE.HemisphereLight(
      isGisCity ? 0xd4e8f7 : 0xc4dce8,
      isGisCity ? 0x4b4636 : 0x2a3b22,
      this.quality.fastShaders ? 1.38 : isGisCity ? 1.18 : 1.06
    );
    this.root.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(isGisCity ? 0xffe4b8 : 0xffeed0, isGisCity ? 3.1 : 2.85);
    this.sunLight.position.set(82, 96, -74);
    this.sunLight.castShadow = this.quality.shadowsEnabled;
    this.sunLight.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 78;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.024;
    this.root.add(this.sunLight, this.sunLight.target);

    // Subtle sky-tinted ambient bounce fill softens flat shadow undersides without extra directional passes
    const ambientBounce = new THREE.AmbientLight(0xaec4d4, 0.24);
    this.root.add(ambientBounce);

    this.explosionFlash = new THREE.PointLight(0xff6b1a, 0, 28, 1.4);
    this.rocketLight = new THREE.PointLight(0xff7b1c, 0, 14, 1.8);
    this.root.add(this.explosionFlash, this.rocketLight);

    // 3. Continuous Multi-Biome World-Space PBR Terrain (skipped for manifest-streamed GIS cities whose chunks provide DEM terrain + water)
    const compiledTerrain =
      sharedTerrain ??
      (this.isOpenWorldMap
        ? buildOpenWorldCompiledTerrain()
        : mapDef.id === 'border_battlefield' ||
            mapDef.id === 'city_district' ||
            mapDef.id === 'highland_village' ||
            isGisCity
          ? buildCompiledMapTerrain(mapDef.id as MultiplayerMapId)
          : buildCompiledTerrain());
    if (!isGisCity) {
      const terrainMat = this.assets.createTiledMaterial('forest_floor', 1, 1).clone();
      terrainMat.vertexColors = true;
      terrainMat.roughness = 0.9;
      terrainMat.metalness = 0.02;
      terrainMat.normalScale.set(1.45, 1.45);
      this.terrainFastModeUniform.value = this.quality.fastShaders ? 1.0 : 0.0;
      enhanceRealisticTerrainMaterial(terrainMat, RIVER_WATER_Y, this.terrainFastModeUniform);
      if (compiledTerrain.chunks && compiledTerrain.chunks.length > 0) {
        for (const chunk of compiledTerrain.chunks) {
          const chunkMesh = new THREE.Mesh(chunk.geometry, terrainMat);
          chunkMesh.name = chunk.id;
          chunkMesh.receiveShadow = true;
          chunkMesh.castShadow = false;
          chunkMesh.frustumCulled = true;
          chunkMesh.matrixAutoUpdate = false;
          chunkMesh.updateMatrix();
          this.root.add(chunkMesh);
        }
      } else {
        const terrainMesh = new THREE.Mesh(compiledTerrain.geometry, terrainMat);
        terrainMesh.receiveShadow = true;
        terrainMesh.castShadow = false;
        terrainMesh.matrixAutoUpdate = false;
        terrainMesh.updateMatrix();
        this.root.add(terrainMesh);
      }
    }

    // 4. Flowing Reflective Waterways (Open-World River, City Canal, Highland Stream, or Sector Zero River)
    if (this.isOpenWorldMap) {
      this.buildOpenWorldRiver(compiledTerrain);
      this.buildOpenWorldAsphaltHighways();
    } else if (mapDef.id === 'city_district') {
      this.buildCityCanalWater(compiledTerrain);
    } else if (mapDef.id === 'highland_village') {
      this.buildHighlandRiver(compiledTerrain);
    } else if (mapDef.id === 'sector_zero') {
      this.buildRiverAndWaterfall(compiledTerrain);
    }

    // 5. Volumetric Canopy God-Rays / Sun-Shafts Slanting into Clearings & River Valley
    this.buildCanopySunShafts();

    // 6. Floating Sunlit Rainforest Pollen, Mist Spores & Fireflies
    const moteCount = 460;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 210;
      motePositions[i * 3 + 1] = 0.8 + Math.random() * 11.5;
      motePositions[i * 3 + 2] = (Math.random() - 0.5) * 210;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xeff7c8,
      size: 0.11,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.dustMotes = new THREE.Points(moteGeo, moteMat);
    this.dustMotes.visible = !this.quality.fastShaders;
    this.root.add(this.dustMotes);

    // 6B. Single-Draw-Call GPU Tropical Monsoon Rain Streaks (active in wet jungle/river/border biomes)
    this.buildMonsoonRainSystem();

    // 7. Static Architectural PBR Blocks (Bridge Ramps, Barracks, Ancient Ruins, Watchtower Stairs)
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x88c4dc,
      transparent: true,
      opacity: 0.32,
      roughness: 0.08,
      metalness: 0.25,
    });
    const puddleMat = new THREE.MeshStandardMaterial({
      color: 0x263a2e,
      roughness: 0.06,
      metalness: 0.82,
    });

    // Batch static architectural PBR blocks by (surface, tintHex, castShadow) into merged draw calls!
    // Cuts ~130 separate mesh draw calls down to ~10 batched GPU calls!
    const blockBatches = new Map<
      string,
      {
        surface: StaticBoxBlock['surface'];
        tintHex: number | undefined;
        castShadow: boolean;
        parts: Array<{ geo: THREE.BufferGeometry }>;
      }
    >();

    for (const blk of mapDef.blocks) {
      if (blk.invisible) continue;
      const [sx, sy, sz] = blk.size;
      const castShadow = blk.castShadow !== false && blk.surface !== 'glass';
      const batchKey = `${blk.surface}:${blk.tintHex ?? 'none'}:${castShadow ? 1 : 0}`;
      let batch = blockBatches.get(batchKey);
      if (!batch) {
        batch = { surface: blk.surface, tintHex: blk.tintHex, castShadow, parts: [] };
        blockBatches.set(batchKey, batch);
      }

      const geo = new THREE.BoxGeometry(sx, sy, sz);
      // Scale UVs proportionally to real-world meters so merged blocks keep crisp uniform texture tiling!
      const uvAttr = geo.getAttribute('uv');
      const normAttr = geo.getAttribute('normal');
      for (let i = 0; i < uvAttr.count; i++) {
        const nx = Math.abs(normAttr.getX(i));
        const ny = Math.abs(normAttr.getY(i));
        const uScale = nx > 0.5 ? sz / 3.2 : sx / 3.2;
        const vScale = ny > 0.5 ? sz / 3.2 : sy / 3.2;
        uvAttr.setXY(i, uvAttr.getX(i) * uScale, uvAttr.getY(i) * vScale);
      }
      if (blk.rotY) geo.rotateY(blk.rotY);
      geo.translate(blk.pos[0], blk.pos[1], blk.pos[2]);
      batch.parts.push({ geo });
    }

    for (const batch of blockBatches.values()) {
      let mat: THREE.Material;
      if (batch.surface === 'glass') {
        mat = glassMat;
      } else if (batch.surface === 'water') {
        mat = puddleMat;
      } else {
        mat = this.assets.createTiledMaterial(batch.surface, 1, 1, batch.tintHex);
      }
      const mergedGeo = mergePartGeometries(batch.parts, false);
      const mesh = new THREE.Mesh(mergedGeo, mat);
      mesh.castShadow = batch.castShadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.root.add(mesh);
    }

    // 8. High-Detail 3D GLB Buildings, Bridges, Vehicles & Props with Shaped Silhouette LODs & Clutter Culling
    for (const prop of mapDef.props) {
      const lod = new THREE.LOD();
      const hiDetail = this.assets.cloneModel(prop.modelPath);
      applyPropArchitecturalVariation(hiDetail, prop.id, prop.modelPath);
      lod.addLevel(hiDetail, 0);

      // Keep iconic hero bridges always rendered at full architectural detail; give other props a shaped LOD1 silhouette
      if (!prop.modelPath.includes('wooden_bridge')) {
        const lowGroup = buildPropSilhouetteLod(prop);
        lod.addLevel(lowGroup, this.quality.lodFarMeters);
        const isSmallClutter =
          prop.modelPath.includes('barrel') ||
          prop.modelPath.includes('crate') ||
          prop.modelPath.includes('sandbag') ||
          prop.modelPath.includes('barrier') ||
          prop.modelPath.includes('wire') ||
          prop.modelPath.includes('well');
        if (isSmallClutter) {
          const culledEmpty = new THREE.Group();
          lod.addLevel(
            culledEmpty,
            this.quality.fastShaders
              ? this.quality.lodFarMeters * 2.2
              : this.quality.lodFarMeters * 3.5
          );
        }
      }

      lod.position.set(prop.pos[0], prop.pos[1], prop.pos[2]);
      lod.rotation.y = prop.rotY;
      this.root.add(lod);
      this.propVisuals.set(prop.id, lod);

      const origMaterials: SavedPropVisualState['origMaterials'] = [];
      lod.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (
            child.material instanceof THREE.MeshStandardMaterial &&
            child.material.name.includes('FlagBanner')
          ) {
            attachWindBannerWave(child.material, this.windTimeUniform);
          }
          origMaterials.push({ mesh: child, material: child.material });
        }
      });
      this.propSavedStates.set(prop.id, {
        posY: prop.pos[1],
        rotX: 0,
        rotZ: 0,
        origMaterials,
      });
    }

    // 9. GPU InstancedMesh Dense Tropical Ecosystem (per map biome; skipped on real-world GIS city maps)
    if (isGisCity) {
      // Real GIS city chunks & landmarks are streamed via attachGisCityStreamer()
    } else if (this.isOpenWorldMap) {
      this.rebuildOpenWorldInstancedFoliage();
    } else if (
      this.activeMapId === 'border_battlefield' ||
      this.activeMapId === 'city_district' ||
      this.activeMapId === 'highland_village'
    ) {
      this.rebuildMultiArenaFoliage(this.activeMapId);
    } else {
      this.rebuildInstancedRainforestFoliage();
    }

    // 10. Volumetric River Mist & Campfire/Battle Smoke Billboards (Sector Zero signature atmosphere)
    if (this.activeMapId === 'sector_zero') {
      const smokeGeo = new THREE.PlaneGeometry(11.0, 6.5);
      const northWaterfallX = sampleRiverCenterX(-122);
      const smokeSpots: readonly [number, number, number][] = [
        [northWaterfallX, 2.2, -120],
        [northWaterfallX + 4, 1.8, -114],
        [sampleRiverCenterX(0), 1.4, 0],
        [LANDMARKS.MILITARY_CAMP_CENTER[0] - 8, 2.8, LANDMARKS.MILITARY_CAMP_CENTER[1] + 2],
        [LANDMARKS.VILLAGE_CENTER[0] + 5, 2.6, LANDMARKS.VILLAGE_CENTER[1] - 4],
        [-18, 2.5, 25], // Ambush road Warzone smoke haze
        [sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z) + 9, 2.1, LANDMARKS.SOUTH_BRIDGE_Z - 3],
        [sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z) - 9, 2.1, LANDMARKS.NORTH_BRIDGE_Z + 3],
        [LANDMARKS.RUINS_CENTER[0] + 4, 2.4, LANDMARKS.RUINS_CENTER[1] + 2],
      ];
      for (const [x, y, z] of smokeSpots) {
        const plane = new THREE.Mesh(smokeGeo, this.smokeMaterial);
        plane.position.set(x, y, z);
        this.root.add(plane);
        this.smokePlanes.push(plane);
      }
    }

    // 11. Domination Tactical Capture Rings & CTF Flag Stands
    for (const zDef of mapDef.dominationZones) {
      const ringGeo = new THREE.RingGeometry(zDef.radius - 0.24, zDef.radius, 40);
      ringGeo.rotateX(-Math.PI * 0.5);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xe69d24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.68,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(zDef.pos[0], zDef.pos[1] + 0.08, zDef.pos[2]);
      ring.visible = false;
      this.root.add(ring);
      this.zoneRings.set(zDef.id, ring);
    }

    // Dedicated Faction TDM Respawn Base Perimeter Rings (East Camp = TATMADAW, West Village = EAO)
    for (const team of ['TATMADAW', 'EAO'] as const) {
      const basePos = mapDef.flagBases[team];
      const spawnRingGeo = new THREE.RingGeometry(7.2, 7.6, 48);
      spawnRingGeo.rotateX(-Math.PI * 0.5);
      const spawnRingMat = new THREE.MeshBasicMaterial({
        color: team === 'TATMADAW' ? 0x65a34e : 0xe05246,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.58,
      });
      const spawnRing = new THREE.Mesh(spawnRingGeo, spawnRingMat);
      spawnRing.position.set(basePos[0], basePos[1] + 0.1, basePos[2]);
      spawnRing.visible = false;
      this.root.add(spawnRing);
      this.zoneRings.set(`RESPAWN_${team}`, spawnRing);
    }

    for (const team of ['TATMADAW', 'EAO'] as const) {
      const pos = mapDef.flagBases[team];
      const fg = new THREE.Group();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 3.8, 10),
        new THREE.MeshStandardMaterial({ color: 0xb0bac4, metalness: 0.85, roughness: 0.25 })
      );
      pole.position.y = 1.9;
      const flagTex = this.assets.getFlagTexture(team);
      const bannerMat = new THREE.MeshStandardMaterial({
        ...(flagTex ? { map: flagTex } : {}),
        color: flagTex ? 0xffffff : team === 'TATMADAW' ? 0x4d7c46 : 0xc24136,
        roughness: 0.62,
        side: THREE.DoubleSide,
      });
      attachWindBannerWave(bannerMat, this.windTimeUniform);
      const bannerGeo = new THREE.PlaneGeometry(1.35, 0.88, 12, 6);
      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.position.set(0.7, 3.32, 0);
      fg.add(pole, banner);
      fg.position.set(pos[0], pos[1], pos[2]);
      fg.visible = false;
      this.root.add(fg);
      this.flagMeshes.set(team, fg);
    }

    // 12. Live-Fire Range Full-3D Rigged Human Tactical Target Soldiers!
    const targetRoles = ['RIFLEMAN', 'HEAVY', 'SQUAD_LEADER', 'SUPPORT'] as const;
    mapDef.rangeTargets.forEach((rt, idx) => {
      const tg = new THREE.Group();
      const basePlate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.48, 0.08, 16),
        new THREE.MeshStandardMaterial({ color: 0x333a42, metalness: 0.82, roughness: 0.35 })
      );
      basePlate.position.y = 0.04;

      const soldierTarget = this.assets.cloneSoldierRoleModel(
        idx % 2 === 0 ? 'TATMADAW' : 'EAO',
        targetRoles[idx % targetRoles.length]
      );
      // Face South (+Z) squarely toward the shooter on the firing line
      soldierTarget.rotation.y = Math.PI;
      soldierTarget.position.y = 0.08;

      tg.add(basePlate, soldierTarget);
      tg.position.set(rt.basePos[0], rt.basePos[1], rt.basePos[2]);
      this.root.add(tg);
      this.rangeTargets.push({
        id: rt.id,
        group: tg,
        basePos: new THREE.Vector3(rt.basePos[0], rt.basePos[1], rt.basePos[2]),
        strafeSpan: rt.strafeSpan,
        speed: rt.speed,
        hitTilt: 0,
      });
    });

    // 13. Pre-allocate Realistic RGBA Bullet Hole & Explosion Scorch Crater Decals
    const decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
    this.concreteDecalMat = new THREE.MeshBasicMaterial({
      map: this.assets.getDecalTexture('concrete'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.metalDecalMat = new THREE.MeshBasicMaterial({
      map: this.assets.getDecalTexture('metal'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    for (let i = 0; i < this.quality.maxDecals; i++) {
      const dMesh = new THREE.Mesh(decalGeo, this.concreteDecalMat);
      dMesh.visible = false;
      this.root.add(dMesh);
      this.decalMeshes.push(dMesh);
    }

    const craterGeo = new THREE.PlaneGeometry(2.8, 2.8);
    const craterMat = new THREE.MeshBasicMaterial({
      map: this.assets.getDecalTexture('crater'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    for (let i = 0; i < 24; i++) {
      const cMesh = new THREE.Mesh(craterGeo, craterMat);
      cMesh.visible = false;
      this.root.add(cMesh);
      this.craterMeshes.push(cMesh);
    }
    // Pre-stamp permanent war-ground artillery blast craters across Sector Zero No-Man's-Land
    if (this.activeMapId === 'sector_zero') {
      for (const [cx, cz, rad] of BATTLE_CRATERS) {
        const preCrater = new THREE.Mesh(
          new THREE.PlaneGeometry(rad * 1.85, rad * 1.85),
          craterMat
        );
        preCrater.rotation.x = -Math.PI * 0.5;
        preCrater.rotation.z = (cx * 0.7 + cz * 0.3) % (Math.PI * 2);
        preCrater.position.set(cx, sampleTerrainHeight(cx, cz) + 0.07, cz);
        this.root.add(preCrater);
      }
    }
  }

  private buildCityCanalWater(compiledTerrain: CompiledTerrainData): void {
    const segsX = 140;
    const widthCols = 14;
    const xStart = -280;
    const xEnd = 280;
    const halfWidth = 11.4;
    const size = getMapSize('city_district');
    const half = size * 0.5;
    const segments = getMapSegments('city_district');
    const terrainVerts = compiledTerrain.trimeshVertices;
    const tVertsPerRow = segments + 1;

    const sampleMeshY = (wx: number, wz: number): number => {
      const gx = THREE.MathUtils.clamp(((wx + half) / size) * segments, 0, segments - 0.0001);
      const gz = THREE.MathUtils.clamp(((wz + half) / size) * segments, 0, segments - 0.0001);
      const ix = Math.floor(gx);
      const iz = Math.floor(gz);
      const fx = gx - ix;
      const fz = gz - iz;
      const hA = terrainVerts[(iz * tVertsPerRow + ix) * 3 + 1];
      const hB = terrainVerts[(iz * tVertsPerRow + ix + 1) * 3 + 1];
      const hC = terrainVerts[((iz + 1) * tVertsPerRow + ix) * 3 + 1];
      const hD = terrainVerts[((iz + 1) * tVertsPerRow + ix + 1) * 3 + 1];
      return fx + fz <= 1
        ? hA + fx * (hB - hA) + fz * (hC - hA)
        : hD + (1 - fx) * (hC - hD) + (1 - fz) * (hB - hD);
    };

    const vertsPerRow = widthCols + 1;
    const positions = new Float32Array((segsX + 1) * vertsPerRow * 3);
    const uvs = new Float32Array((segsX + 1) * vertsPerRow * 2);
    const depths = new Float32Array((segsX + 1) * vertsPerRow);
    const indices: number[] = [];

    for (let i = 0; i <= segsX; i++) {
      const t = i / segsX;
      const wx = xStart + t * (xEnd - xStart);
      const baseV = i * vertsPerRow;
      for (let c = 0; c <= widthCols; c++) {
        const u = c / widthCols;
        const vIdx = baseV + c;
        const wz = (u * 2 - 1) * halfWidth;
        const bankY = Math.max(sampleMeshY(wx, wz), sampleCityDistrictTerrainHeight(wx, wz));
        positions[vIdx * 3] = wx;
        positions[vIdx * 3 + 1] = RIVER_WATER_Y;
        positions[vIdx * 3 + 2] = wz;
        uvs[vIdx * 2] = u;
        uvs[vIdx * 2 + 1] = t * 56;
        depths[vIdx] = RIVER_WATER_Y - bankY;
      }
      if (i < segsX) {
        for (let c = 0; c < widthCols; c++) {
          const a = baseV + c;
          const b = a + 1;
          const cIdx = a + vertsPerRow;
          const d = cIdx + 1;
          indices.push(a, b, cIdx, b, d, cIdx);
        }
      }
    }

    const canalGeo = new THREE.BufferGeometry();
    canalGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    canalGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    canalGeo.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));
    canalGeo.setIndex(indices);
    canalGeo.computeVertexNormals();

    const canalMesh = new THREE.Mesh(canalGeo, this.riverMaterial);
    canalMesh.receiveShadow = true;
    canalMesh.renderOrder = 2;
    canalMesh.matrixAutoUpdate = false;
    canalMesh.updateMatrix();
    this.root.add(canalMesh);
  }

  private buildHighlandRiver(compiledTerrain: CompiledTerrainData): void {
    const segs = 180;
    const widthCols = 16;
    const zStart = -310;
    const zEnd = 310;
    const halfWidth = 12.8;
    const size = getMapSize('highland_village');
    const half = size * 0.5;
    const segments = getMapSegments('highland_village');
    const terrainVerts = compiledTerrain.trimeshVertices;
    const tVertsPerRow = segments + 1;

    const sampleMeshY = (wx: number, wz: number): number => {
      const gx = THREE.MathUtils.clamp(((wx + half) / size) * segments, 0, segments - 0.0001);
      const gz = THREE.MathUtils.clamp(((wz + half) / size) * segments, 0, segments - 0.0001);
      const ix = Math.floor(gx);
      const iz = Math.floor(gz);
      const fx = gx - ix;
      const fz = gz - iz;
      const hA = terrainVerts[(iz * tVertsPerRow + ix) * 3 + 1];
      const hB = terrainVerts[(iz * tVertsPerRow + ix + 1) * 3 + 1];
      const hC = terrainVerts[((iz + 1) * tVertsPerRow + ix) * 3 + 1];
      const hD = terrainVerts[((iz + 1) * tVertsPerRow + ix + 1) * 3 + 1];
      return fx + fz <= 1
        ? hA + fx * (hB - hA) + fz * (hC - hA)
        : hD + (1 - fx) * (hC - hD) + (1 - fz) * (hB - hD);
    };

    const vertsPerRow = widthCols + 1;
    const positions = new Float32Array((segs + 1) * vertsPerRow * 3);
    const uvs = new Float32Array((segs + 1) * vertsPerRow * 2);
    const depths = new Float32Array((segs + 1) * vertsPerRow);
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = zStart + t * (zEnd - zStart);
      const cx = sampleHighlandRiverCenterX(z);
      const baseV = i * vertsPerRow;
      for (let c = 0; c <= widthCols; c++) {
        const u = c / widthCols;
        const vIdx = baseV + c;
        const wx = cx + (u * 2 - 1) * halfWidth;
        const bankY = Math.max(sampleMeshY(wx, z), sampleHighlandVillageTerrainHeight(wx, z));
        positions[vIdx * 3] = wx;
        positions[vIdx * 3 + 1] = RIVER_WATER_Y;
        positions[vIdx * 3 + 2] = z;
        uvs[vIdx * 2] = u;
        uvs[vIdx * 2 + 1] = t * 56;
        depths[vIdx] = RIVER_WATER_Y - bankY;
      }
      if (i < segs) {
        for (let c = 0; c < widthCols; c++) {
          const a = baseV + c;
          const b = a + 1;
          const cIdx = a + vertsPerRow;
          const d = cIdx + 1;
          indices.push(a, cIdx, b, b, cIdx, d);
        }
      }
    }

    const riverGeo = new THREE.BufferGeometry();
    riverGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    riverGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    riverGeo.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));
    riverGeo.setIndex(indices);
    riverGeo.computeVertexNormals();

    const riverMesh = new THREE.Mesh(riverGeo, this.riverMaterial);
    riverMesh.receiveShadow = true;
    riverMesh.renderOrder = 2;
    riverMesh.matrixAutoUpdate = false;
    riverMesh.updateMatrix();
    this.root.add(riverMesh);
  }

  private buildRiverAndWaterfall(compiledTerrain: CompiledTerrainData): void {
    const segs = 180;
    const widthCols = 24; // Fine lateral resolution so aWaterDepth hugs every carved terrain triangle seamlessly
    const zStart = -126;
    const zEnd = 176;
    const halfWidth = 10.6;

    // Sample the EXACT rendered terrain triangle elevation so water never overhangs coarse terrain triangles
    const terrainVerts = compiledTerrain.trimeshVertices;
    const tVertsPerRow = TERRAIN_SEGMENTS + 1;
    const sampleCompiledMeshY = (wx: number, wz: number): number => {
      const gx = THREE.MathUtils.clamp(
        ((wx + TERRAIN_HALF) / TERRAIN_SIZE) * TERRAIN_SEGMENTS,
        0,
        TERRAIN_SEGMENTS - 0.0001
      );
      const gz = THREE.MathUtils.clamp(
        ((wz + TERRAIN_HALF) / TERRAIN_SIZE) * TERRAIN_SEGMENTS,
        0,
        TERRAIN_SEGMENTS - 0.0001
      );
      const ix = Math.floor(gx);
      const iz = Math.floor(gz);
      const fx = gx - ix;
      const fz = gz - iz;
      const hA = terrainVerts[(iz * tVertsPerRow + ix) * 3 + 1];
      const hB = terrainVerts[(iz * tVertsPerRow + ix + 1) * 3 + 1];
      const hC = terrainVerts[((iz + 1) * tVertsPerRow + ix) * 3 + 1];
      const hD = terrainVerts[((iz + 1) * tVertsPerRow + ix + 1) * 3 + 1];
      // Exact barycentric height matching TerrainHeightfield's (a,c,b) & (b,c,d) triangle split
      if (fx + fz <= 1.0) {
        return hA + fx * (hB - hA) + fz * (hC - hA);
      }
      return hD + (1 - fx) * (hC - hD) + (1 - fz) * (hB - hD);
    };

    const vertsPerRow = widthCols + 1;
    const positions = new Float32Array((segs + 1) * vertsPerRow * 3);
    const uvs = new Float32Array((segs + 1) * vertsPerRow * 2);
    const depths = new Float32Array((segs + 1) * vertsPerRow);
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = zStart + t * (zEnd - zStart);
      const cx = sampleRiverCenterX(z);
      const baseV = i * vertsPerRow;

      for (let c = 0; c <= widthCols; c++) {
        const u = c / widthCols;
        const vIdx = baseV + c;
        const wx = cx + (u * 2 - 1) * halfWidth;
        const meshY = sampleCompiledMeshY(wx, z);
        const analyticY = sampleTerrainHeight(wx, z);
        // Use the higher of rendered mesh & analytical height so water stays strictly recessed below dry banks
        const bankY = Math.max(meshY, analyticY);
        positions[vIdx * 3] = wx;
        positions[vIdx * 3 + 1] = RIVER_WATER_Y;
        positions[vIdx * 3 + 2] = z;
        uvs[vIdx * 2] = u;
        uvs[vIdx * 2 + 1] = t * 32;
        depths[vIdx] = RIVER_WATER_Y - bankY;
      }

      if (i < segs) {
        for (let c = 0; c < widthCols; c++) {
          const a = baseV + c;
          const b = a + 1;
          const cIdx = a + vertsPerRow;
          const d = cIdx + 1;
          indices.push(a, cIdx, b, b, cIdx, d);
        }
      }
    }

    const riverGeo = new THREE.BufferGeometry();
    riverGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    riverGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    riverGeo.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));
    riverGeo.setIndex(indices);
    riverGeo.computeVertexNormals();

    const riverMesh = new THREE.Mesh(riverGeo, this.riverMaterial);
    riverMesh.receiveShadow = true;
    riverMesh.renderOrder = 2;
    riverMesh.matrixAutoUpdate = false;
    riverMesh.updateMatrix();
    this.root.add(riverMesh);

    // North Gorge Waterfall Curtain (cascading down from +11.8m shelf into recessed river plunge pool)
    const wfX = sampleRiverCenterX(-126);
    const wfGeo = new THREE.PlaneGeometry(12.2, 14.0, 12, 14);
    const wfMesh = new THREE.Mesh(wfGeo, this.waterfallMaterial);
    wfMesh.position.set(wfX, 5.45, -126.4);
    wfMesh.rotation.x = -0.18;
    wfMesh.matrixAutoUpdate = false;
    wfMesh.updateMatrix();
    this.root.add(wfMesh);
  }

  private buildOpenWorldRiver(compiledTerrain: CompiledTerrainData): void {
    const segs = 220;
    const widthCols = 20;
    const zStart = -515;
    const zEnd = 520;
    const halfWidth = 17.5;

    const terrainVerts = compiledTerrain.trimeshVertices;
    const tVertsPerRow = OPEN_WORLD_SEGMENTS + 1;
    const sampleCompiledMeshY = (wx: number, wz: number): number => {
      const gx = THREE.MathUtils.clamp(
        ((wx + OPEN_WORLD_HALF) / OPEN_WORLD_SIZE) * OPEN_WORLD_SEGMENTS,
        0,
        OPEN_WORLD_SEGMENTS - 0.0001
      );
      const gz = THREE.MathUtils.clamp(
        ((wz + OPEN_WORLD_HALF) / OPEN_WORLD_SIZE) * OPEN_WORLD_SEGMENTS,
        0,
        OPEN_WORLD_SEGMENTS - 0.0001
      );
      const ix = Math.floor(gx);
      const iz = Math.floor(gz);
      const fx = gx - ix;
      const fz = gz - iz;
      const hA = terrainVerts[(iz * tVertsPerRow + ix) * 3 + 1];
      const hB = terrainVerts[(iz * tVertsPerRow + ix + 1) * 3 + 1];
      const hC = terrainVerts[((iz + 1) * tVertsPerRow + ix) * 3 + 1];
      const hD = terrainVerts[((iz + 1) * tVertsPerRow + ix + 1) * 3 + 1];
      if (fx + fz <= 1.0) {
        return hA + fx * (hB - hA) + fz * (hC - hA);
      }
      return hD + (1 - fx) * (hC - hD) + (1 - fz) * (hB - hD);
    };

    const vertsPerRow = widthCols + 1;
    const positions = new Float32Array((segs + 1) * vertsPerRow * 3);
    const uvs = new Float32Array((segs + 1) * vertsPerRow * 2);
    const depths = new Float32Array((segs + 1) * vertsPerRow);
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = zStart + t * (zEnd - zStart);
      const cx = sampleOpenWorldRiverCenterX(z);
      const baseV = i * vertsPerRow;

      for (let c = 0; c <= widthCols; c++) {
        const u = c / widthCols;
        const vIdx = baseV + c;
        const wx = cx + (u * 2 - 1) * halfWidth;
        const bankY = Math.max(sampleCompiledMeshY(wx, z), sampleOpenWorldTerrainHeight(wx, z));
        positions[vIdx * 3] = wx;
        positions[vIdx * 3 + 1] = RIVER_WATER_Y;
        positions[vIdx * 3 + 2] = z;
        uvs[vIdx * 2] = u;
        uvs[vIdx * 2 + 1] = t * 92;
        depths[vIdx] = RIVER_WATER_Y - bankY;
      }

      if (i < segs) {
        for (let c = 0; c < widthCols; c++) {
          const a = baseV + c;
          const b = a + 1;
          const cIdx = a + vertsPerRow;
          const d = cIdx + 1;
          indices.push(a, cIdx, b, b, cIdx, d);
        }
      }
    }

    const riverGeo = new THREE.BufferGeometry();
    riverGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    riverGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    riverGeo.setAttribute('aWaterDepth', new THREE.BufferAttribute(depths, 1));
    riverGeo.setIndex(indices);
    riverGeo.computeVertexNormals();

    const riverMesh = new THREE.Mesh(riverGeo, this.riverMaterial);
    riverMesh.receiveShadow = true;
    riverMesh.renderOrder = 2;
    riverMesh.matrixAutoUpdate = false;
    riverMesh.updateMatrix();
    this.root.add(riverMesh);
  }

  /**
   * Builds crisp terrain-hugging Paved Asphalt Highway carriageways with dashed yellow centerlines,
   * white shoulder stripes, and roadside steel W-beam guardrails across ASPHALT routes.
   */
  private buildOpenWorldAsphaltHighways(): void {
    const asphaltParts: Array<{ geo: THREE.BufferGeometry }> = [];
    const yellowLineParts: Array<{ geo: THREE.BufferGeometry }> = [];
    const whiteLineParts: Array<{ geo: THREE.BufferGeometry }> = [];
    const railParts: Array<{ geo: THREE.BufferGeometry }> = [];

    const makeRibbon = (
      pts: ReadonlyArray<{ x: number; z: number; nx: number; nz: number }>,
      offsetLeft: number,
      offsetRight: number,
      yLift: number,
      uvScaleU = 1,
      uvScaleV = 0.25
    ): THREE.BufferGeometry | null => {
      if (pts.length < 2) return null;
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const offsetMid = (offsetLeft + offsetRight) * 0.5;
      let dist = 0;

      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (i > 0) {
          dist += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
        }
        const lx = p.x + p.nx * offsetLeft;
        const lz = p.z + p.nz * offsetLeft;
        const mx = p.x + p.nx * offsetMid;
        const mz = p.z + p.nz * offsetMid;
        const rx = p.x + p.nx * offsetRight;
        const rz = p.z + p.nz * offsetRight;

        const yl = sampleOpenWorldTerrainHeight(lx, lz) + yLift;
        const ym = sampleOpenWorldTerrainHeight(mx, mz) + yLift + 0.012;
        const yr = sampleOpenWorldTerrainHeight(rx, rz) + yLift;

        positions.push(lx, yl, lz, mx, ym, mz, rx, yr, rz);
        normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
        uvs.push(0, dist * uvScaleV, 0.5 * uvScaleU, dist * uvScaleV, uvScaleU, dist * uvScaleV);
        if (i > 0) {
          const b = (i - 1) * 3;
          // Upward (+Y) winding for [left, mid, right] -> [nextLeft, nextMid, nextRight]
          indices.push(b, b + 1, b + 3, b + 1, b + 4, b + 3);
          indices.push(b + 1, b + 2, b + 4, b + 2, b + 5, b + 4);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };

    const isNearHubPlaza = (x: number, z: number): boolean =>
      Math.hypot(x - 310, z + 180) < 38 ||
      Math.hypot(x - 145, z - 55) < 32 ||
      Math.hypot(x + 310, z - 240) < 36 ||
      Math.hypot(x - 280, z + 380) < 30;

    for (const road of OPEN_WORLD_ROADS) {
      if (road.surface !== 'ASPHALT') continue;
      const halfW = road.widthMeters * 0.5;
      const curvePts = road.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
      const curve = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal', 0.45);
      const totalLen = curve.getLength();
      const stepCount = Math.max(24, Math.ceil(totalLen / 3.0));

      let activeRun: Array<{ x: number; z: number; nx: number; nz: number }> = [];
      const flushRun = (): void => {
        if (activeRun.length < 2) {
          activeRun = [];
          return;
        }
        const deck = makeRibbon(activeRun, -halfW, halfW, 0.14, 2.0, 0.14);
        if (deck) asphaltParts.push({ geo: deck });

        const edgeL = makeRibbon(activeRun, -halfW + 0.35, -halfW + 0.58, 0.175, 1, 0.25);
        const edgeR = makeRibbon(activeRun, halfW - 0.58, halfW - 0.35, 0.175, 1, 0.25);
        if (edgeL) whiteLineParts.push({ geo: edgeL });
        if (edgeR) whiteLineParts.push({ geo: edgeR });

        // Dashed double yellow highway centerlines (2 segments on, 2 off)
        for (let i = 0; i + 2 < activeRun.length; i += 4) {
          const dashSlice = activeRun.slice(i, i + 3);
          const dl = makeRibbon(dashSlice, -0.22, -0.07, 0.18, 1, 0.25);
          const dr = makeRibbon(dashSlice, 0.07, 0.22, 0.18, 1, 0.25);
          if (dl) yellowLineParts.push({ geo: dl });
          if (dr) yellowLineParts.push({ geo: dr });
        }

        // Steel highway guardrails outside road shoulders away from plazas/intersections
        for (let i = 2; i + 2 < activeRun.length; i += 3) {
          const p = activeRun[i];
          const pNext = activeRun[i + 1];
          if (isNearHubPlaza(p.x, p.z)) continue;
          const segLen = Math.hypot(pNext.x - p.x, pNext.z - p.z);
          const yaw = Math.atan2(pNext.x - p.x, pNext.z - p.z);
          for (const side of [-1, 1] as const) {
            const gx = (p.x + pNext.x) * 0.5 + p.nx * side * (halfW + 0.85);
            const gz = (p.z + pNext.z) * 0.5 + p.nz * side * (halfW + 0.85);
            if (Math.abs(gx - sampleOpenWorldRiverCenterX(gz)) < 21.0) continue;
            // Skip guardrails across bridge mouths & West Forest branch T-junction
            if (Math.hypot(gx + 64, gz - 46) < 11.5) continue;
            let nearBridgeApproach = false;
            for (const br of OPEN_WORLD_BRIDGES) {
              const { lx, lz } = worldToBridgeLocal(gx, gz, br);
              if (Math.abs(lx) < br.halfLength + 6.5 && Math.abs(lz) < br.halfWidth + 3.5) {
                nearBridgeApproach = true;
                break;
              }
            }
            if (nearBridgeApproach) continue;
            const gy = sampleOpenWorldTerrainHeight(gx, gz);
            const rail = new THREE.BoxGeometry(0.14, 0.24, segLen + 0.2);
            rail.rotateY(yaw);
            rail.translate(gx, gy + 0.64, gz);
            railParts.push({ geo: rail });
            if (i % 6 === 2) {
              const post = new THREE.BoxGeometry(0.12, 0.84, 0.12);
              post.translate(gx, gy + 0.36, gz);
              railParts.push({ geo: post });
            }
          }
        }
        activeRun = [];
      };

      for (let i = 0; i <= stepCount; i++) {
        const u = i / stepCount;
        const pt = curve.getPoint(u);
        const tan = curve.getTangent(u);
        let onBridgeSpan = false;
        for (const br of OPEN_WORLD_BRIDGES) {
          const { lx, lz } = worldToBridgeLocal(pt.x, pt.z, br);
          if (Math.abs(lx) < br.halfLength + 2.2 && Math.abs(lz) < br.halfWidth + 1.2) {
            onBridgeSpan = true;
            break;
          }
        }
        const riverDist = Math.abs(pt.x - sampleOpenWorldRiverCenterX(pt.z));
        if (onBridgeSpan || riverDist < 14.5) {
          flushRun();
          continue;
        }
        const lenXZ = Math.max(1e-4, Math.hypot(tan.x, tan.z));
        const nx = -tan.z / lenXZ;
        const nz = tan.x / lenXZ;
        activeRun.push({ x: pt.x, z: pt.z, nx, nz });
      }
      flushRun();
    }

    if (asphaltParts.length > 0) {
      const asphaltMat = this.assets.createTiledMaterial('asphalt', 1, 1, 0x3f4348).clone();
      asphaltMat.roughness = 0.72;
      asphaltMat.polygonOffset = true;
      asphaltMat.polygonOffsetFactor = -2;
      asphaltMat.polygonOffsetUnits = -2;
      const mesh = new THREE.Mesh(mergePartGeometries(asphaltParts, false), asphaltMat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.root.add(mesh);
    }

    if (yellowLineParts.length > 0) {
      const yellowMat = new THREE.MeshStandardMaterial({
        color: 0xdba924,
        roughness: 0.72,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const yMesh = new THREE.Mesh(mergePartGeometries(yellowLineParts, false), yellowMat);
      yMesh.receiveShadow = true;
      yMesh.matrixAutoUpdate = false;
      yMesh.updateMatrix();
      this.root.add(yMesh);
    }

    if (whiteLineParts.length > 0) {
      const whiteMat = new THREE.MeshStandardMaterial({
        color: 0xd6dbd6,
        roughness: 0.76,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const wMesh = new THREE.Mesh(mergePartGeometries(whiteLineParts, false), whiteMat);
      wMesh.receiveShadow = true;
      wMesh.matrixAutoUpdate = false;
      wMesh.updateMatrix();
      this.root.add(wMesh);
    }

    if (railParts.length > 0) {
      const railMat = this.assets.createTiledMaterial('gunmetal', 1, 1, 0x7c8389);
      const rMesh = new THREE.Mesh(mergePartGeometries(railParts, false), railMat);
      rMesh.castShadow = this.quality.shadowsEnabled;
      rMesh.receiveShadow = true;
      rMesh.matrixAutoUpdate = false;
      rMesh.updateMatrix();
      this.root.add(rMesh);
    }
  }

  private buildCanopySunShafts(): void {
    const group = new THREE.Group();
    group.visible = !this.quality.fastShaders;
    const shaftGeo = new THREE.PlaneGeometry(7.5, 28.0);
    const shaftLocations: ReadonlyArray<readonly [number, number, number]> = [
      [sampleRiverCenterX(-18), 11.5, -18],
      [sampleRiverCenterX(14) - 6, 11.0, 14],
      [-28, 12.0, -8],
      [18, 12.5, 22],
      [LANDMARKS.RUINS_CENTER[0], 13.0, LANDMARKS.RUINS_CENTER[1] - 4],
      [-42, 13.5, -42],
      [38, 13.0, -54],
    ];
    for (const [sx, sy, sz] of shaftLocations) {
      for (const rotY of [0.35, -0.85]) {
        const beam = new THREE.Mesh(shaftGeo, this.sunShaftMaterial);
        beam.position.set(sx, sy, sz);
        beam.rotation.set(0.24, rotY, -0.32);
        group.add(beam);
      }
    }
    this.sunShaftGroup = group;
    this.root.add(group);
  }

  private disposeFoliageGroup(): void {
    this.foliageCullChunks = [];
    if (!this.foliageGroup) return;
    this.root.remove(this.foliageGroup);
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    this.foliageGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        if (!disposedGeos.has(o.geometry)) {
          disposedGeos.add(o.geometry);
          o.geometry.dispose();
        }
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (disposedMats.has(m)) continue;
          disposedMats.add(m);
          // Never dispose shared cached materials/textures owned by AssetRegistry!
          if (m.userData?.sharedCached === true) continue;
          if (m instanceof THREE.MeshStandardMaterial) {
            m.map?.dispose();
            m.normalMap?.dispose();
            m.roughnessMap?.dispose();
            m.aoMap?.dispose();
          }
          m.dispose();
        }
      }
    });
    this.foliageGroup = null;
  }

  /**
   * Splits an instanced vegetation layer into spatial grid chunks so frustum culling
   * and distance culling never draw or skip an entire map in one monolithic batch.
   */
  private appendChunkedInstancedLayer(
    parent: THREE.Group,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    matrices: readonly THREE.Matrix4[],
    colors: readonly THREE.Color[] | null,
    chunkSizeMeters: number,
    maxCullDistMeters: number,
    options: { castShadow?: boolean; receiveShadow?: boolean } = {}
  ): void {
    if (matrices.length === 0) return;
    const buckets = new Map<
      string,
      { cxSum: number; czSum: number; items: number[] }
    >();
    for (let i = 0; i < matrices.length; i++) {
      const m = matrices[i].elements;
      const px = m[12];
      const pz = m[14];
      const gx = Math.floor(px / chunkSizeMeters);
      const gz = Math.floor(pz / chunkSizeMeters);
      const key = `${gx}:${gz}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { cxSum: 0, czSum: 0, items: [] };
        buckets.set(key, bucket);
      }
      bucket.cxSum += px;
      bucket.czSum += pz;
      bucket.items.push(i);
    }

    const cullDistSq = maxCullDistMeters * maxCullDistMeters;
    const castShadow = options.castShadow === true;
    const receiveShadow = options.receiveShadow !== false;

    for (const bucket of buckets.values()) {
      const inst = new THREE.InstancedMesh(geometry, material, bucket.items.length);
      inst.castShadow = castShadow;
      inst.userData.castsShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      inst.matrixAutoUpdate = false;
      inst.frustumCulled = true;

      for (let k = 0; k < bucket.items.length; k++) {
        const idx = bucket.items[k];
        inst.setMatrixAt(k, matrices[idx]);
        if (colors) {
          inst.setColorAt(k, colors[idx]);
        }
      }
      inst.count = bucket.items.length;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.updateMatrix();
      inst.computeBoundingSphere();
      inst.userData.maxCullDistSq = cullDistSq;
      inst.userData.chunkCenterX = bucket.cxSum / bucket.items.length;
      inst.userData.chunkCenterZ = bucket.czSum / bucket.items.length;
      parent.add(inst);
      this.foliageCullChunks.push(inst);
    }
  }

  private rebuildInstancedRainforestFoliage(): void {
    this.disposeFoliageGroup();
    const group = new THREE.Group();
    this.foliageGroup = group;
    this.root.add(group);

    const density = this.quality.vegetationDensityMultiplier;
    const rand = seededRand(20261128);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const southBrgXForClear = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
    const campaignSpawnClearSpots: ReadonlyArray<readonly [number, number]> = [
      [southBrgXForClear - 18, LANDMARKS.SOUTH_BRIDGE_Z - 14],
      [southBrgXForClear - 12, LANDMARKS.SOUTH_BRIDGE_Z + 4],
      [4, 6],
      [LANDMARKS.VILLAGE_CENTER[0] - 18, LANDMARKS.VILLAGE_CENTER[1] - 42],
      [-34, 36],
      [LANDMARKS.RUINS_CENTER[0], LANDMARKS.RUINS_CENTER[1] + 2],
    ];

    const isClearForForest = (x: number, z: number, minRiverDist = 11.0): boolean => {
      if (Math.abs(x - sampleRiverCenterX(z)) < minRiverDist) return false;
      if (Math.abs(z - sampleMainRoadZ(x)) < 5.6) return false;
      for (const [sx, sz] of campaignSpawnClearSpots) {
        if (Math.hypot(x - sx, z - sz) < 7.5) return false;
      }
      if (Math.hypot(x - LANDMARKS.VILLAGE_CENTER[0], z - LANDMARKS.VILLAGE_CENTER[1]) < 27) {
        return false;
      }
      if (
        Math.hypot(x - LANDMARKS.MILITARY_CAMP_CENTER[0], z - LANDMARKS.MILITARY_CAMP_CENTER[1]) <
        30
      ) {
        return false;
      }
      if (Math.hypot(x - LANDMARKS.RUINS_CENTER[0], z - LANDMARKS.RUINS_CENTER[1]) < 16) {
        return false;
      }
      if (Math.hypot(x - LANDMARKS.RANGE_CENTER[0], z - LANDMARKS.RANGE_CENTER[1]) < 21) {
        return false;
      }
      return true;
    };

    // 1 & 2. Realistic Buttress-Rooted Multi-Limb Dipterocarp Trunks + Multi-Clustered Layered Canopy Crowns
    const treeCount = Math.round(420 * density);
    const trunkGeo = buildDipterocarpTreeTrunkGeometry();
    const trunkMat = this.assets.createTiledMaterial('timber', 1, 5, 0x625543);
    trunkMat.roughness = 0.94;

    const crownGeo = buildLayeredRainforestCrownGeometry();
    const crownMat = createCanopyFoliageMaterial(0.042, this.windTimeUniform);

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    trunkInst.castShadow = this.quality.shadowsEnabled;
    trunkInst.userData.castsShadow = true;
    trunkInst.receiveShadow = true;
    crownInst.castShadow = false;
    crownInst.receiveShadow = true;

    let placedTrees = 0;
    let guard = 0;
    while (placedTrees < treeCount && guard < treeCount * 8) {
      guard++;
      const x = (rand() - 0.5) * 336;
      const z = (rand() - 0.5) * 336;
      if (!isClearForForest(x, z, 11.5)) continue;
      const y = sampleTerrainHeight(x, z);
      const scaleH = 0.85 + rand() * 0.72;
      const scaleW = 0.88 + rand() * 0.58;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set((rand() - 0.5) * 0.07, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
      dummy.scale.set(scaleW, scaleH, scaleW);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(placedTrees, dummy.matrix);
      crownInst.setMatrixAt(placedTrees, dummy.matrix);
      color.setHSL(0.27 + (rand() - 0.5) * 0.05, 0.56 + rand() * 0.18, 0.34 + rand() * 0.14);
      crownInst.setColorAt(placedTrees, color);
      placedTrees++;
    }
    trunkInst.count = placedTrees;
    crownInst.count = placedTrees;
    group.add(trunkInst, crownInst);

    // 2B. Battle-Scarred Shattered & Charred War-Ground Tree Snags in Shell-Torn Zones
    const snagGeo = buildShatteredWarTreeGeometry();
    const snagMat = this.assets.createTiledMaterial('timber', 1, 3, 0x2c251f);
    snagMat.roughness = 0.96;
    const snagSpots: ReadonlyArray<readonly [number, number]> = [
      [-26, 22], [-12, 33], [11, 22], [21, 15], [29, -11], [23, -24],
      [-21, -29], [9, -41], [14, 41], [36, 47], [-34, 9], [39, 9],
      [-16, -9], [15, -3], [-29, -42], [28, 29],
    ];
    const snagInst = new THREE.InstancedMesh(snagGeo, snagMat, snagSpots.length);
    snagInst.castShadow = this.quality.shadowsEnabled;
    snagInst.userData.castsShadow = true;
    snagInst.receiveShadow = true;
    snagSpots.forEach(([sx, sz], idx) => {
      const sy = sampleTerrainHeight(sx, sz);
      dummy.position.set(sx, sy - 0.12, sz);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      const sc = 0.85 + rand() * 0.45;
      dummy.scale.set(sc, sc * (0.8 + rand() * 0.45), sc);
      dummy.updateMatrix();
      snagInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(snagInst);

    // 3. Tall Tropical Bamboo Culm Clusters with Feathery Leaf Sprays (Highlands & River Bends)
    const bambooCount = Math.round(360 * density);
    const bambooGeo = buildBambooCulmWithLeavesGeometry();
    const bambooMat = createWindVegetationMaterial(0xffffff, 0.62, 0.055, this.windTimeUniform);
    bambooMat.vertexColors = true;
    const bambooInst = new THREE.InstancedMesh(bambooGeo, bambooMat, bambooCount);
    bambooInst.castShadow = false;
    bambooInst.receiveShadow = true;

    let placedBamboo = 0;
    guard = 0;
    while (placedBamboo < bambooCount && guard < bambooCount * 10) {
      guard++;
      // Bias toward Northern Bamboo Highlands & river valley slopes
      const x = (rand() - 0.5) * 310;
      const z = -150 + rand() * 240;
      if (!isClearForForest(x, z, 9.8)) continue;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
      const s = 0.75 + rand() * 0.65;
      dummy.scale.set(1, s, 1);
      dummy.updateMatrix();
      bambooInst.setMatrixAt(placedBamboo, dummy.matrix);
      color.setHSL(0.24 + rand() * 0.05, 0.55, 0.32 + rand() * 0.12);
      bambooInst.setColorAt(placedBamboo, color);
      placedBamboo++;
    }
    bambooInst.count = placedBamboo;
    group.add(bambooInst);

    // 4. Graceful Multi-Frond Tropical Forest Ferns (smooth 5-segment arching fronds, ZERO blocky origami!)
    const fernCount = Math.round(520 * density);
    const fernGeo = buildRealisticFernGeometry(1.15, 0.56, 10);
    const fernMat = createLushGrassMaterial(0xffffff, 0.68, 0.09, this.windTimeUniform);
    const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
    fernInst.castShadow = false;
    fernInst.receiveShadow = true;
    fernInst.matrixAutoUpdate = false;

    let placedFerns = 0;
    guard = 0;
    while (placedFerns < fernCount && guard < fernCount * 8) {
      guard++;
      const x = (rand() - 0.5) * 300;
      const z = (rand() - 0.5) * 300;
      if (!isClearForForest(x, z, 7.6)) continue;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y - 0.05, z);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      const s = 0.68 + rand() * 0.45;
      dummy.scale.set(s, s * (0.82 + rand() * 0.28), s);
      dummy.updateMatrix();
      fernInst.setMatrixAt(placedFerns, dummy.matrix);
      color.setHSL(0.25 + (rand() - 0.5) * 0.04, 0.42 + rand() * 0.14, 0.30 + rand() * 0.12);
      fernInst.setColorAt(placedFerns, color);
      placedFerns++;
    }
    fernInst.count = placedFerns;
    fernInst.instanceMatrix.needsUpdate = true;
    if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
    fernInst.updateMatrix();
    group.add(fernInst);

    // 5. Lush Low-Profile Tropical Forest Shrubs (soft overlapping organic grass/fern clusters — NO origami triangles!)
    const shrubCount = Math.round(460 * density);
    const shrubGeo = buildLushGrassClumpGeometry(16, 0.82, 0.72, 0.036);
    const shrubMat = createLushGrassMaterial(0xffffff, 0.66, 0.12, this.windTimeUniform);
    const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCount);
    shrubInst.castShadow = false;
    shrubInst.receiveShadow = true;
    shrubInst.matrixAutoUpdate = false;

    let placedShrubs = 0;
    guard = 0;
    while (placedShrubs < shrubCount && guard < shrubCount * 10) {
      guard++;
      const nearRiver = rand() < 0.5;
      const z = (rand() - 0.5) * 300;
      const x = nearRiver
        ? sampleRiverCenterX(z) + (rand() < 0.5 ? -1 : 1) * (8.5 + rand() * 14.0)
        : (rand() - 0.5) * 290;
      if (!isClearForForest(x, z, 8.0)) continue;
      const y = sampleTerrainHeight(x, z);
      dummy.position.set(x, y - 0.05, z);
      dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
      const s = 0.72 + rand() * 0.55;
      dummy.scale.set(s, s * (0.78 + rand() * 0.32), s);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(placedShrubs, dummy.matrix);
      color.setHSL(0.24 + (rand() - 0.5) * 0.04, 0.38 + rand() * 0.14, 0.28 + rand() * 0.12);
      shrubInst.setColorAt(placedShrubs, color);
      placedShrubs++;
    }
    shrubInst.count = placedShrubs;
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    shrubInst.updateMatrix();
    group.add(shrubInst);

    // 6. Natural Fine-Blade Tropical Meadow & Rainforest Grass Carpet (Spatial Chunked + Distance Culled)
    const grassCount = Math.round(3400 * density);
    const grassGeo = buildLushGrassClumpGeometry(13, 0.54, 0.48, 0.026);
    const grassMat = createLushGrassMaterial(0xffffff, 0.68, 0.135, this.windTimeUniform);
    const grassMats: THREE.Matrix4[] = [];
    const grassCols: THREE.Color[] = [];

    const southBrgX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
    const northBrgX = sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z);

    guard = 0;
    while (grassMats.length < grassCount && guard < grassCount * 6) {
      guard++;
      const scenicBias = rand() < 0.38;
      const x = scenicBias ? (rand() - 0.5) * 168 : (rand() - 0.5) * 316;
      const z = scenicBias ? (rand() - 0.5) * 168 : (rand() - 0.5) * 316;
      const riverDist = Math.abs(x - sampleRiverCenterX(z));
      if (riverDist < 7.2) continue;
      if (Math.abs(z - sampleMainRoadZ(x)) < 3.0) continue;
      if (
        (Math.abs(z - LANDMARKS.SOUTH_BRIDGE_Z) < 3.8 && Math.abs(x - southBrgX) < 12.6) ||
        (Math.abs(z - LANDMARKS.NORTH_BRIDGE_Z) < 3.8 && Math.abs(x - northBrgX) < 12.6)
      ) {
        continue;
      }
      if (
        Math.hypot(x - LANDMARKS.MILITARY_CAMP_CENTER[0], z - (LANDMARKS.MILITARY_CAMP_CENTER[1] + 15)) < 9.8 ||
        Math.hypot(x - LANDMARKS.RANGE_CENTER[0], z - LANDMARKS.RANGE_CENTER[1]) < 15.5
      ) {
        continue;
      }
      const y = sampleTerrainHeight(x, z);
      if (y < RIVER_WATER_Y + 0.45) continue;
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
      const sXZ = 0.78 + rand() * 0.85;
      const sY = 0.65 + rand() * 0.82;
      dummy.scale.set(sXZ, sY, sXZ);
      dummy.updateMatrix();
      grassMats.push(dummy.matrix.clone());
      // Natural earthy olive/sage/emerald wild grass tones (NEVER neon plastic green!)
      const nearMoisture = riverDist < 18 ? 0.02 : 0;
      const hue = 0.235 + nearMoisture + (rand() - 0.5) * 0.05;
      const sat = 0.36 + rand() * 0.16;
      const lit = 0.3 + rand() * 0.14;
      grassCols.push(new THREE.Color().setHSL(hue, sat, lit));
    }
    this.appendChunkedInstancedLayer(group, grassGeo, grassMat, grassMats, grassCols, 90, 95);

    // 6B. Tall Swaying Riverbank Reeds & Golden-Olive Tropical Plume Grass (Single Draw Call)
    const reedCount = Math.round(880 * density);
    const reedGeo = buildLushGrassClumpGeometry(11, 1.08, 0.38, 0.022);
    const reedMat = createLushGrassMaterial(0xffffff, 0.62, 0.2, this.windTimeUniform);
    const reedInst = new THREE.InstancedMesh(reedGeo, reedMat, reedCount);
    reedInst.castShadow = false;
    reedInst.receiveShadow = true;
    reedInst.matrixAutoUpdate = false;

    let placedReeds = 0;
    guard = 0;
    while (placedReeds < reedCount && guard < reedCount * 10) {
      guard++;
      const z = -120 + rand() * 276;
      const bankSide = rand() < 0.5 ? -1 : 1;
      const x = sampleRiverCenterX(z) + bankSide * (8.4 + rand() * 5.2);
      if (
        (Math.abs(z - LANDMARKS.SOUTH_BRIDGE_Z) < 4.5 && Math.abs(x - southBrgX) < 13.5) ||
        (Math.abs(z - LANDMARKS.NORTH_BRIDGE_Z) < 4.5 && Math.abs(x - northBrgX) < 13.5)
      ) {
        continue;
      }
      const y = sampleTerrainHeight(x, z);
      if (y < RIVER_WATER_Y + 0.38) continue;
      dummy.position.set(x, y - 0.06, z);
      dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
      const rs = 0.78 + rand() * 0.62;
      dummy.scale.set(rs, rs * (0.78 + rand() * 0.42), rs);
      dummy.updateMatrix();
      reedInst.setMatrixAt(placedReeds, dummy.matrix);
      color.setHSL(0.20 + rand() * 0.055, 0.34 + rand() * 0.14, 0.33 + rand() * 0.13);
      reedInst.setColorAt(placedReeds, color);
      placedReeds++;
    }
    reedInst.count = placedReeds;
    reedInst.instanceMatrix.needsUpdate = true;
    if (reedInst.instanceColor) reedInst.instanceColor.needsUpdate = true;
    reedInst.updateMatrix();
    group.add(reedInst);

    // 7. Moss-Covered Stratified Riverbank Boulders & Crags
    const rockCount = Math.round(220 * density);
    const rockGeo = buildStratifiedRockGeometry();
    rockGeo.scale(1.22, 0.76, 1.02);
    const rockMat = this.assets.createTiledMaterial('forest_floor', 2, 2, 0x6f7d62);
    rockMat.vertexColors = true;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockInst.castShadow = false;
    rockInst.receiveShadow = true;

    let placedRocks = 0;
    guard = 0;
    while (placedRocks < rockCount && guard < rockCount * 6) {
      guard++;
      const nearBank = placedRocks % 2 === 0;
      const z = (rand() - 0.5) * 300;
      const x = nearBank
        ? sampleRiverCenterX(z) + (rand() < 0.5 ? -1 : 1) * (9.2 + rand() * 5.8)
        : (rand() - 0.5) * 290;
      const y = sampleTerrainHeight(x, z);
      // Keep riverbank boulders firmly on the earthen bank above waterline so water never slices across them
      if (y < RIVER_WATER_Y + 0.35) continue;
      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set(rand() * 0.35, rand() * Math.PI * 2, rand() * 0.35);
      if (!nearBank && placedRocks % 4 === 1) {
        // Elongated mossy fallen rainforest log!
        dummy.scale.set(3.2 + rand() * 1.6, 0.42, 0.45);
      } else {
        const rs = 0.55 + rand() * 0.9;
        dummy.scale.set(rs * 1.2, rs * 0.72, rs);
      }
      dummy.updateMatrix();
      rockInst.setMatrixAt(placedRocks, dummy.matrix);
      placedRocks++;
    }
    rockInst.count = placedRocks;
    rockInst.instanceMatrix.needsUpdate = true;
    group.add(rockInst);

    // Compute exact bounding spheres for hardware frustum culling across the 1080m world
    group.traverse((child) => {
      if (child instanceof THREE.InstancedMesh) {
        child.frustumCulled = true;
        child.computeBoundingSphere();
      }
    });
  }

  private rebuildMultiArenaFoliage(mapId: MultiplayerMapId): void {
    this.disposeFoliageGroup();
    const group = new THREE.Group();
    this.foliageGroup = group;
    this.root.add(group);

    const density = this.quality.vegetationDensityMultiplier;
    const rand = seededRand(
      mapId === 'border_battlefield'
        ? 20261215
        : mapId === 'city_district'
          ? 20261211
          : 20261212
    );
    const dummy = new THREE.Object3D();
    const chunkSize = 90;

    const sampleY = (x: number, z: number): number =>
      mapId === 'border_battlefield'
        ? sampleBorderBattlefieldTerrainHeight(x, z)
        : mapId === 'city_district'
          ? sampleCityDistrictTerrainHeight(x, z)
          : sampleHighlandVillageTerrainHeight(x, z);

    const isClearSpot = (x: number, z: number, roadBuf = 9.0): boolean => {
      if (mapId === 'border_battlefield') {
        if (Math.abs(x) > 338 || Math.abs(z) > 248) return false;
        const hwy = sampleBorderHighwayDistance(x, z);
        if (hwy.dist < hwy.halfWidth + roadBuf) return false;
        // Clear Zone A Checkpoint, Zone D Contested Trench Plateau, Zone E Opposing Bases & Weigh Station
        if (Math.hypot(x + 28, z + 82) < 34) return false;
        if (Math.hypot(x, z - 8) < 58) return false;
        if (Math.hypot(x + 245, z - 24) < 38) return false;
        if (Math.hypot(x - 245, z - 12) < 38) return false;
        if (Math.hypot(x - 145, z + 52) < 28) return false;
        const trench = sampleBorderTrenchProfile(x, z);
        if (trench.cutDepth > 0.08) return false;
        return true;
      }
      if (mapId === 'city_district') {
        if (Math.abs(z) < 15.5) return false;
        if (isCityAsphaltRoad(x, z)) return false;
        if (Math.abs(x) < 145 && Math.abs(z) < 148) return false;
        if (Math.hypot(x + 198, z) < 38 || Math.hypot(x - 198, z) < 38) return false;
        return true;
      }
      if (Math.abs(x - sampleHighlandRiverCenterX(z)) < 14.5) return false;
      const villageHubs: ReadonlyArray<readonly [number, number, number]> = [
        [-110, -95, 42],
        [22, -18, 34],
        [128, -72, 34],
        [105, 95, 40],
        [-118, 105, 36],
        [98, 155, 38],
      ];
      for (const [hx, hz, r] of villageHubs) {
        if (Math.hypot(x - hx, z - hz) < r) return false;
      }
      return true;
    };

    const spanX = mapId === 'border_battlefield' ? 670 : 580;
    const spanZ = mapId === 'border_battlefield' ? 490 : 580;

    // 1. Chunked Dipterocarp Canopy Trees & Trunks
    const treeCount = Math.round(
      (mapId === 'border_battlefield' ? 540 : mapId === 'city_district' ? 320 : 480) * density
    );
    const trunkGeo = buildDipterocarpTreeTrunkGeometry();
    const trunkMat = this.assets.createTiledMaterial('timber', 1, 5, 0x625543);
    trunkMat.roughness = 0.94;
    const crownGeo = buildLayeredRainforestCrownGeometry();
    const crownMat = createCanopyFoliageMaterial(0.042, this.windTimeUniform);

    const treeMatrices: THREE.Matrix4[] = [];
    const treeColors: THREE.Color[] = [];
    let guard = 0;
    while (treeMatrices.length < treeCount && guard < treeCount * 12) {
      guard++;
      let x = (rand() - 0.5) * spanX;
      let z = (rand() - 0.5) * spanZ;
      if (mapId === 'border_battlefield' && rand() < 0.72) {
        // Focus lush trees along North Forest Ridge & South Tropical Forest Flank
        z = rand() < 0.48 ? -240 + rand() * 135 : 58 + rand() * 182;
        x = (rand() - 0.5) * 640;
      }
      if (!isClearSpot(x, z, 9.5)) continue;
      const y = sampleY(x, z);
      if (y < 0.35 || y > 16.5) continue;

      const s = 0.9 + rand() * 0.68;
      const hScale = s * (0.88 + rand() * 0.45);
      dummy.position.set(x, y - 0.16, z);
      dummy.rotation.set((rand() - 0.5) * 0.05, rand() * Math.PI * 2, (rand() - 0.5) * 0.05);
      dummy.scale.set(s, hScale, s);
      dummy.updateMatrix();
      treeMatrices.push(dummy.matrix.clone());
      treeColors.push(
        new THREE.Color().setHSL(
          0.25 + (rand() - 0.5) * 0.05,
          0.46 + rand() * 0.16,
          0.28 + rand() * 0.12
        )
      );
    }

    this.appendChunkedInstancedLayer(
      group,
      trunkGeo,
      trunkMat,
      treeMatrices,
      null,
      chunkSize,
      360,
      { castShadow: this.quality.shadowsEnabled, receiveShadow: true }
    );
    this.appendChunkedInstancedLayer(
      group,
      crownGeo,
      crownMat,
      treeMatrices,
      treeColors,
      chunkSize,
      360,
      { castShadow: false, receiveShadow: true }
    );

    if (mapId === 'border_battlefield') {
      // 2. Bamboo Culm Groves in North/South Forest Belts
      const bambooCount = Math.round(360 * density);
      const bambooGeo = buildBambooCulmWithLeavesGeometry();
      const bambooMat = createWindVegetationMaterial(0xffffff, 0.62, 0.055, this.windTimeUniform);
      bambooMat.vertexColors = true;
      const bambooMats: THREE.Matrix4[] = [];
      const bambooCols: THREE.Color[] = [];
      guard = 0;
      while (bambooMats.length < bambooCount && guard < bambooCount * 12) {
        guard++;
        const x = (rand() - 0.5) * 620;
        const z = rand() < 0.5 ? -235 + rand() * 125 : 62 + rand() * 170;
        if (!isClearSpot(x, z, 8.0)) continue;
        const y = sampleY(x, z);
        if (y < 0.4 || y > 14.5) continue;
        dummy.position.set(x, y - 0.14, z);
        dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
        dummy.scale.set(1, 0.78 + rand() * 0.6, 1);
        dummy.updateMatrix();
        bambooMats.push(dummy.matrix.clone());
        bambooCols.push(new THREE.Color().setHSL(0.24 + rand() * 0.05, 0.48, 0.31 + rand() * 0.11));
      }
      this.appendChunkedInstancedLayer(
        group,
        bambooGeo,
        bambooMat,
        bambooMats,
        bambooCols,
        chunkSize,
        210
      );

      // 3. Multi-Frond Ferns & Understory Shrubs (culled beyond 120m)
      const fernCount = Math.round(560 * density);
      const fernGeo = buildRealisticFernGeometry(1.15, 0.56, 10);
      const fernMat = createLushGrassMaterial(0xffffff, 0.68, 0.09, this.windTimeUniform);
      const fernMats: THREE.Matrix4[] = [];
      const fernCols: THREE.Color[] = [];
      guard = 0;
      while (fernMats.length < fernCount && guard < fernCount * 10) {
        guard++;
        const x = (rand() - 0.5) * 630;
        const z = (rand() - 0.5) * 460;
        if (!isClearSpot(x, z, 6.2)) continue;
        const y = sampleY(x, z);
        if (y < 0.4 || y > 13.0) continue;
        dummy.position.set(x, y - 0.05, z);
        dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
        const sc = 0.72 + rand() * 0.48;
        dummy.scale.set(sc, sc * (0.85 + rand() * 0.25), sc);
        dummy.updateMatrix();
        fernMats.push(dummy.matrix.clone());
        fernCols.push(
          new THREE.Color().setHSL(0.25 + (rand() - 0.5) * 0.04, 0.42 + rand() * 0.14, 0.3 + rand() * 0.12)
        );
      }
      this.appendChunkedInstancedLayer(
        group,
        fernGeo,
        fernMat,
        fernMats,
        fernCols,
        chunkSize,
        125
      );

      // 4. Stratified Mossy Boulders along ridge outcrops & flanks
      const rockCount = Math.round(220 * density);
      const rockGeo = buildStratifiedRockGeometry();
      rockGeo.scale(1.22, 0.76, 1.02);
      const rockMat = this.assets.createTiledMaterial('forest_floor', 2, 2, 0x6f7d62);
      rockMat.vertexColors = true;
      const rockMats: THREE.Matrix4[] = [];
      guard = 0;
      while (rockMats.length < rockCount && guard < rockCount * 10) {
        guard++;
        const x = (rand() - 0.5) * 640;
        const z = (rand() - 0.5) * 470;
        if (!isClearSpot(x, z, 6.8)) continue;
        const y = sampleY(x, z);
        dummy.position.set(x, y - 0.12, z);
        dummy.rotation.set(rand() * 0.32, rand() * Math.PI * 2, rand() * 0.32);
        const rs = 0.65 + rand() * 0.95;
        dummy.scale.set(rs * 1.25, rs * 0.72, rs);
        dummy.updateMatrix();
        rockMats.push(dummy.matrix.clone());
      }
      this.appendChunkedInstancedLayer(group, rockGeo, rockMat, rockMats, null, chunkSize, 200);
    }

    // 5. Chunked Grass Carpet (distance culled beyond 95m)
    const grassScale = this.quality.fastShaders ? 0.25 : 1.0;
    const grassCount = Math.max(
      40,
      Math.round(
        (mapId === 'border_battlefield' ? 2800 : mapId === 'city_district' ? 1400 : 2600) *
          density *
          grassScale
      )
    );
    const grassGeo = buildLushGrassClumpGeometry(7, 0.54, 0.38, 0.028);
    const grassMat = createLushGrassMaterial(0xffffff, 0.55, 0.18, this.windTimeUniform);
    const grassMats: THREE.Matrix4[] = [];
    const grassCols: THREE.Color[] = [];
    guard = 0;
    while (grassMats.length < grassCount && guard < grassCount * 6) {
      guard++;
      const x = (rand() - 0.5) * (spanX - 20);
      const z = (rand() - 0.5) * (spanZ - 20);
      if (mapId === 'border_battlefield') {
        const hwy = sampleBorderHighwayDistance(x, z);
        if (hwy.dist < hwy.halfWidth + 2.4) continue;
        if (Math.hypot(x + 28, z + 82) < 28) continue;
        if (Math.hypot(x + 245, z - 24) < 24 || Math.hypot(x - 245, z - 12) < 24) continue;
        if (sampleBorderTrenchProfile(x, z).cutDepth > 0.05) continue;
      } else if (
        mapId === 'city_district' &&
        (Math.abs(z) < 13 || isCityAsphaltRoad(x, z) || (Math.abs(x) < 135 && Math.abs(z) < 135))
      ) {
        continue;
      } else if (
        mapId === 'highland_village' &&
        Math.abs(x - sampleHighlandRiverCenterX(z)) < 11.5
      ) {
        continue;
      }
      const y = sampleY(x, z);
      if (y < 0.25) continue;
      dummy.position.set(x, y - 0.05, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = 0.8 + rand() * 0.8;
      dummy.scale.set(s, 0.7 + rand() * 0.75, s);
      dummy.updateMatrix();
      grassMats.push(dummy.matrix.clone());
      grassCols.push(
        new THREE.Color().setHSL(0.235 + (rand() - 0.5) * 0.05, 0.36 + rand() * 0.16, 0.31 + rand() * 0.13)
      );
    }
    this.appendChunkedInstancedLayer(group, grassGeo, grassMat, grassMats, grassCols, chunkSize, 95);
  }

  private rebuildOpenWorldInstancedFoliage(): void {
    this.disposeFoliageGroup();
    const group = new THREE.Group();
    this.foliageGroup = group;
    this.root.add(group);

    const density = this.quality.vegetationDensityMultiplier;
    const rand = seededRand(20261201);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const hubExclusions: ReadonlyArray<readonly [number, number, number]> = [
      [310, -180, 56],  // Military Camp HQ compound
      [-310, 240, 58],  // Stilt Village plaza & rice paddies
      [138, 56, 68],    // Highway Interchange, Toll Plaza & Logistics Apron
      [280, -380, 44],  // Mountain Radar Summit Battery
      [-290, -370, 40], // Border Crossing Checkpoint
      [-280, -180, 32], // Deep Forest Timber FOB
      [-30, 40, 34],    // Main River Crossing Bridgehead
    ];

    const isClear = (x: number, z: number, minRiverDist: number, roadBuffer = 5.2): boolean => {
      if (Math.abs(x) > OPEN_WORLD_HALF - 18 || Math.abs(z) > OPEN_WORLD_HALF - 18) return false;
      if (Math.abs(x - sampleOpenWorldRiverCenterX(z)) < minRiverDist) return false;
      const road = sampleOpenWorldRoadInfo(x, z);
      const effectiveBuffer = road.surface === 'ASPHALT' ? Math.max(roadBuffer, 8.0) : roadBuffer;
      if (road.dist < road.halfWidth + effectiveBuffer) return false;
      for (const br of OPEN_WORLD_BRIDGES) {
        if (Math.hypot(x - br.x, z - br.z) < br.halfLength + 10) return false;
      }
      for (const [hx, hz, r] of hubExclusions) {
        if (Math.hypot(x - hx, z - hz) < r) return false;
      }
      return true;
    };

    // 1. Biome-Calibrated Trees (Dense Rainforest Dipterocarps in Forest/Border; Clear Highway/Camp/Village/Peak)
    const treeCount = Math.max(120, Math.round(680 * density));
    const trunkGeo = buildDipterocarpTreeTrunkGeometry();
    const trunkMat = this.assets.createTiledMaterial('timber', 1, 5, 0x5c4f3d);
    trunkMat.roughness = 0.94;
    const crownGeo = buildLayeredRainforestCrownGeometry();
    const crownMat = createCanopyFoliageMaterial(0.038, this.windTimeUniform);

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    trunkInst.castShadow = this.quality.shadowsEnabled;
    trunkInst.userData.castsShadow = true;
    trunkInst.receiveShadow = true;
    crownInst.castShadow = false;
    crownInst.receiveShadow = true;

    let placedTrees = 0;
    let guard = 0;
    while (placedTrees < treeCount && guard < treeCount * 14) {
      guard++;
      // Concentrate Dipterocarp canopy in Forest Reserve (-280, -180) & Frontier Hills while keeping Highway/Camp open
      const biasForest = rand() < 0.42;
      const x = biasForest
        ? -280 + (rand() - 0.5) * 330
        : (rand() - 0.5) * (OPEN_WORLD_SIZE - 44);
      const z = biasForest
        ? -170 + (rand() - 0.5) * 320
        : (rand() - 0.5) * (OPEN_WORLD_SIZE - 44);

      const hwyDist = Math.hypot(x - 135, z - 58);
      const campDist = Math.hypot(x - 310, z + 180);
      const vilDist = Math.hypot(x + 310, z - 240);
      const mntDist = Math.hypot(x - 280, z + 380);
      if (hwyDist < 130 && rand() < 0.94) continue;
      if (campDist < 102 && rand() < 0.86) continue;
      if (vilDist < 118 && rand() < 0.85) continue;
      if (mntDist < 142 && rand() < 0.88) continue;

      if (!isClear(x, z, 18.0, 13.0)) continue;
      const y = sampleOpenWorldTerrainHeight(x, z);
      if (y < RIVER_WATER_Y + 0.55 || y > 17.5) continue;

      const isMountainOrBorder = z < -240;
      const isForestBelt = x < -90 && z > -270 && z < 80;
      const scaleH = (isForestBelt ? 1.08 : 0.86) + rand() * 0.65;
      const scaleW = (isMountainOrBorder ? 0.78 : 0.92) + rand() * 0.52;
      dummy.position.set(x, y - 0.2, z);
      dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
      dummy.scale.set(scaleW, scaleH, scaleW);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(placedTrees, dummy.matrix);
      crownInst.setMatrixAt(placedTrees, dummy.matrix);

      if (isMountainOrBorder) {
        color.setHSL(0.31 + (rand() - 0.5) * 0.04, 0.34 + rand() * 0.14, 0.25 + rand() * 0.09);
      } else if (isForestBelt) {
        color.setHSL(0.28 + (rand() - 0.5) * 0.04, 0.54 + rand() * 0.16, 0.29 + rand() * 0.12);
      } else {
        color.setHSL(0.24 + (rand() - 0.5) * 0.05, 0.42 + rand() * 0.14, 0.32 + rand() * 0.11);
      }
      crownInst.setColorAt(placedTrees, color);
      placedTrees++;
    }
    trunkInst.count = placedTrees;
    crownInst.count = placedTrees;
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    group.add(trunkInst, crownInst);

    // 1B. Village Coconut Palms & Riverbank Palm Groves (Distinct Rural Thazin Village & River Flora)
    const palmCount = Math.max(24, Math.round(92 * density));
    const palmTrunkGeo = buildCoconutPalmTrunkGeometry();
    const palmFrondGeo = buildCoconutPalmFrondsGeometry();
    const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, palmCount);
    const palmFrondMat = createWindVegetationMaterial(0xffffff, 0.6, 0.048, this.windTimeUniform);
    palmFrondMat.vertexColors = true;
    const palmFrondInst = new THREE.InstancedMesh(palmFrondGeo, palmFrondMat, palmCount);
    palmTrunkInst.castShadow = this.quality.shadowsEnabled;
    palmTrunkInst.userData.castsShadow = true;
    palmFrondInst.castShadow = false;
    palmTrunkInst.receiveShadow = true;
    palmFrondInst.receiveShadow = true;

    let placedPalms = 0;
    guard = 0;
    while (placedPalms < palmCount && guard < palmCount * 16) {
      guard++;
      const inVillage = rand() < 0.72;
      let x = 0;
      let z = 0;
      if (inVillage) {
        const ang = rand() * Math.PI * 2;
        const rad = 26 + rand() * 98;
        x = -310 + Math.cos(ang) * rad;
        z = 240 + Math.sin(ang) * rad;
        // Skip Village stilt house pads & paddy water rectangles
        if (Math.hypot(x + 310, z - 240) < 30) continue;
      } else {
        z = -120 + rand() * 440;
        const bankSide = rand() < 0.5 ? -1 : 1;
        x = sampleOpenWorldRiverCenterX(z) + bankSide * (18.5 + rand() * 16.0);
      }
      if (!isClear(x, z, 17.0, 7.5)) continue;
      const y = sampleOpenWorldTerrainHeight(x, z);
      if (y < RIVER_WATER_Y + 0.55 || y > 7.5) continue;
      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      const pScale = 0.85 + rand() * 0.42;
      dummy.scale.set(pScale, pScale * (0.9 + rand() * 0.3), pScale);
      dummy.updateMatrix();
      palmTrunkInst.setMatrixAt(placedPalms, dummy.matrix);
      palmFrondInst.setMatrixAt(placedPalms, dummy.matrix);
      color.setHSL(0.24 + (rand() - 0.5) * 0.04, 0.48 + rand() * 0.14, 0.34 + rand() * 0.1);
      palmFrondInst.setColorAt(placedPalms, color);
      placedPalms++;
    }
    palmTrunkInst.count = placedPalms;
    palmFrondInst.count = placedPalms;
    palmTrunkInst.instanceMatrix.needsUpdate = true;
    palmFrondInst.instanceMatrix.needsUpdate = true;
    if (palmFrondInst.instanceColor) palmFrondInst.instanceColor.needsUpdate = true;
    group.add(palmTrunkInst, palmFrondInst);

    // 2. Bamboo Groves (Strictly in Forest Timber Reserve & Riverbanks — ZERO in Highway/Camp/Mountain!)
    const bambooCount = Math.max(60, Math.round(320 * density));
    const bambooGeo = buildBambooCulmWithLeavesGeometry();
    const bambooMat = createWindVegetationMaterial(0xffffff, 0.62, 0.055, this.windTimeUniform);
    bambooMat.vertexColors = true;
    const bambooInst = new THREE.InstancedMesh(bambooGeo, bambooMat, bambooCount);
    bambooInst.castShadow = false;
    bambooInst.receiveShadow = true;

    let placedBamboo = 0;
    guard = 0;
    while (placedBamboo < bambooCount && guard < bambooCount * 14) {
      guard++;
      const nearRiver = rand() < 0.45;
      const z = nearRiver ? -380 + rand() * 820 : -340 + rand() * 340;
      const x = nearRiver
        ? sampleOpenWorldRiverCenterX(z) + (rand() < 0.5 ? -1 : 1) * (16.5 + rand() * 24)
        : -390 + rand() * 250;
      if (Math.hypot(x - 135, z - 58) < 135) continue;
      if (Math.hypot(x - 310, z + 180) < 110) continue;
      if (Math.hypot(x - 280, z + 380) < 160) continue;
      if (Math.hypot(x + 310, z - 240) < 105) continue;
      if (!isClear(x, z, 15.5, 9.0)) continue;
      const y = sampleOpenWorldTerrainHeight(x, z);
      if (y < RIVER_WATER_Y + 0.35 || y > 10.5) continue;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
      dummy.scale.set(1, 0.75 + rand() * 0.65, 1);
      dummy.updateMatrix();
      bambooInst.setMatrixAt(placedBamboo, dummy.matrix);
      color.setHSL(0.24 + rand() * 0.05, 0.48, 0.31 + rand() * 0.11);
      bambooInst.setColorAt(placedBamboo, color);
      placedBamboo++;
    }
    bambooInst.count = placedBamboo;
    bambooInst.instanceMatrix.needsUpdate = true;
    if (bambooInst.instanceColor) bambooInst.instanceColor.needsUpdate = true;
    group.add(bambooInst);

    // 3. Ferns & Tropical Understory (Concentrated in Forest, Border Gorge & River Valleys)
    const fernCount = Math.max(120, Math.round(600 * density));
    const fernGeo = buildRealisticFernGeometry(1.15, 0.56, 10);
    const fernMat = createLushGrassMaterial(0xffffff, 0.68, 0.09, this.windTimeUniform);
    const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
    fernInst.castShadow = false;
    fernInst.receiveShadow = true;
    fernInst.matrixAutoUpdate = false;

    let placedFerns = 0;
    guard = 0;
    while (placedFerns < fernCount && guard < fernCount * 12) {
      guard++;
      const x = (rand() - 0.5) * (OPEN_WORLD_SIZE - 48);
      const z = (rand() - 0.5) * (OPEN_WORLD_SIZE - 48);
      if (Math.hypot(x - 135, z - 58) < 115 && rand() < 0.9) continue;
      if (Math.hypot(x - 310, z + 180) < 95 && rand() < 0.9) continue;
      if (Math.hypot(x - 280, z + 380) < 135 && rand() < 0.9) continue;
      if (!isClear(x, z, 13.0, 6.5)) continue;
      const y = sampleOpenWorldTerrainHeight(x, z);
      if (y < RIVER_WATER_Y + 0.35 || y > 13.5) continue;
      dummy.position.set(x, y - 0.05, z);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
      const s = 0.7 + rand() * 0.5;
      dummy.scale.set(s, s * (0.82 + rand() * 0.28), s);
      dummy.updateMatrix();
      fernInst.setMatrixAt(placedFerns, dummy.matrix);
      color.setHSL(0.25 + (rand() - 0.5) * 0.04, 0.42 + rand() * 0.14, 0.30 + rand() * 0.12);
      fernInst.setColorAt(placedFerns, color);
      placedFerns++;
    }
    fernInst.count = placedFerns;
    fernInst.instanceMatrix.needsUpdate = true;
    if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
    fernInst.updateMatrix();
    group.add(fernInst);

    // 4. Open-World Wild Grass, Dry Highway Shoulder Scrub & Rice Paddy Clumps
    const grassCount = Math.max(400, Math.round(2800 * density));
    const grassGeo = buildLushGrassClumpGeometry(13, 0.56, 0.48, 0.028);
    const grassMat = createLushGrassMaterial(0xffffff, 0.68, 0.135, this.windTimeUniform);
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
    grassInst.castShadow = false;
    grassInst.receiveShadow = true;
    grassInst.matrixAutoUpdate = false;

    let placedGrass = 0;
    guard = 0;
    while (placedGrass < grassCount && guard < grassCount * 10) {
      guard++;
      const x = (rand() - 0.5) * (OPEN_WORLD_SIZE - 40);
      const z = (rand() - 0.5) * (OPEN_WORLD_SIZE - 40);
      // Keep Camp Parade Ground and immediate Highway Interchange Tarmac clean
      if (Math.hypot(x - 310, z + 180) < 58) continue;
      if (Math.hypot(x - 138, z - 56) < 42) continue;
      if (!isClear(x, z, 12.0, 4.0)) continue;
      const y = sampleOpenWorldTerrainHeight(x, z);
      if (y < RIVER_WATER_Y + 0.4) continue;
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
      const isHighwayBelt = Math.hypot(x - 135, z - 58) < 125;
      const isPaddyArea = Math.hypot(x + 310, z - 240) < 115;
      const isMountain = Math.hypot(x - 280, z + 380) < 135;
      const sXZ = 0.85 + rand() * 0.9;
      const sY = (isHighwayBelt || isMountain ? 0.45 : 0.72) + rand() * 0.78;
      dummy.scale.set(sXZ, sY, sXZ);
      dummy.updateMatrix();
      grassInst.setMatrixAt(placedGrass, dummy.matrix);
      if (isHighwayBelt) {
        // Sun-baked dry golden savannah roadside grass near Highway!
        color.setHSL(0.14 + (rand() - 0.5) * 0.03, 0.34 + rand() * 0.12, 0.34 + rand() * 0.1);
      } else if (isPaddyArea) {
        color.setHSL(0.22 + (rand() - 0.5) * 0.03, 0.48 + rand() * 0.14, 0.34 + rand() * 0.12);
      } else if (isMountain) {
        color.setHSL(0.19 + (rand() - 0.5) * 0.04, 0.24 + rand() * 0.1, 0.3 + rand() * 0.1);
      } else {
        color.setHSL(0.24 + (rand() - 0.5) * 0.05, 0.36 + rand() * 0.16, 0.31 + rand() * 0.14);
      }
      grassInst.setColorAt(placedGrass, color);
      placedGrass++;
    }
    grassInst.count = placedGrass;
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.updateMatrix();
    group.add(grassInst);

    // 5. Stratified Mountain Crags, Border Canyon Cliffs & Riverbank Boulders
    const rockCount = Math.max(60, Math.round(280 * density));
    const rockGeo = buildStratifiedRockGeometry();
    const rockMat = this.assets.createTiledMaterial('concrete', 1, 1, 0x6a685f);
    rockMat.roughness = 0.94;
    rockMat.vertexColors = true;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockInst.castShadow = false;
    rockInst.receiveShadow = true;

    let placedRocks = 0;
    guard = 0;
    while (placedRocks < rockCount && guard < rockCount * 12) {
      guard++;
      const nearHighland = rand() < 0.78;
      const x = nearHighland
        ? (rand() < 0.58 ? 145 + rand() * 265 : -395 + rand() * 230)
        : (rand() - 0.5) * (OPEN_WORLD_SIZE - 60);
      const z = nearHighland
        ? -490 + rand() * 240
        : (rand() - 0.5) * (OPEN_WORLD_SIZE - 60);
      if (Math.hypot(x - 135, z - 58) < 110) continue;
      if (Math.hypot(x + 310, z - 240) < 95) continue;
      if (!isClear(x, z, 11.5, 6.5)) continue;
      const y = sampleOpenWorldTerrainHeight(x, z);
      dummy.position.set(x, y - 0.25, z);
      dummy.rotation.set(rand() * 2, rand() * 3.14, rand() * 2);
      const isPeakRock = Math.hypot(x - 280, z + 380) < 140;
      const rs = (isPeakRock ? 1.15 : 0.75) + rand() * 1.65;
      dummy.scale.set(rs * 1.28, rs * (isPeakRock ? 0.96 : 0.76), rs);
      dummy.updateMatrix();
      rockInst.setMatrixAt(placedRocks, dummy.matrix);
      placedRocks++;
    }
    rockInst.count = placedRocks;
    rockInst.instanceMatrix.needsUpdate = true;
    group.add(rockInst);

    // Compute exact bounding spheres for hardware frustum culling across the 1080m world
    group.traverse((child) => {
      if (child instanceof THREE.InstancedMesh) {
        child.frustumCulled = true;
        child.computeBoundingSphere();
      }
    });
  }

  public applyEnvironment(
    dt: number,
    focusX: number,
    focusZ: number,
    timeOfDay: WorldTimeOfDay,
    envManager: EnvironmentManager
  ): RegionId | null {
    if (!this.activeScene || !this.sunLight || !this.hemiLight) {
      return null;
    }

    const skyMat =
      this.skyDome?.material instanceof THREE.ShaderMaterial ? this.skyDome.material : undefined;
    const skyUniforms =
      skyMat &&
      skyMat.uniforms.uSunDir &&
      skyMat.uniforms.uHorizonColor &&
      skyMat.uniforms.uZenithColor
        ? {
            uSunDir: skyMat.uniforms.uSunDir as { value: THREE.Vector3 },
            uHorizonColor: skyMat.uniforms.uHorizonColor as { value: THREE.Color },
            uZenithColor: skyMat.uniforms.uZenithColor as { value: THREE.Color },
          }
        : undefined;

    const sunShaftOpacityUniform = this.sunShaftMaterial.uniforms.uOpacity
      ? (this.sunShaftMaterial.uniforms.uOpacity as { value: number })
      : undefined;

    const regionId = envManager.update(dt, focusX, focusZ, timeOfDay, {
      scene: this.activeScene,
      sunLight: this.sunLight,
      hemiLight: this.hemiLight,
      skyUniforms,
      sunShaftOpacityUniform,
    });
    const targetRain =
      regionId === 'FOREST' || regionId === 'RIVER' || regionId === 'BORDER'
        ? 0.42
        : regionId === 'MOUNTAIN' || regionId === 'VILLAGE'
          ? 0.14
          : 0.0;
    this.rainUniforms.uRainAlpha.value = THREE.MathUtils.lerp(
      this.rainUniforms.uRainAlpha.value,
      targetRain,
      Math.min(1, dt * 1.2)
    );
    return regionId;
  }

  public setWeatherRainEnabled(enabled: boolean): void {
    this.weatherRainEnabled = enabled;
  }

  private buildMonsoonRainSystem(): void {
    const dropCount = 520;
    const positions = new Float32Array(dropCount * 6);
    const phases = new Float32Array(dropCount * 2);
    for (let i = 0; i < dropCount; i++) {
      const rx = (Math.random() - 0.5) * 42;
      const ry = Math.random() * 18;
      const rz = (Math.random() - 0.5) * 42;
      const p = Math.random() * 100;
      const i6 = i * 6;
      positions[i6] = rx;
      positions[i6 + 1] = ry;
      positions[i6 + 2] = rz;
      positions[i6 + 3] = rx - 0.09;
      positions[i6 + 4] = ry - 0.65;
      positions[i6 + 5] = rz - 0.05;
      phases[i * 2] = p;
      phases[i * 2 + 1] = p;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.rainUniforms,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        uniform vec3 uCamPos;
        varying float vAlphaFade;
        void main() {
          vec3 p = position;
          float fall = mod(p.y - uTime * 19.5 - aPhase, 18.0);
          vec3 wp = vec3(
            uCamPos.x + p.x,
            max(-2.0, uCamPos.y - 4.0 + fall),
            uCamPos.z + p.z
          );
          float dist = length(wp.xz - uCamPos.xz);
          vAlphaFade = smoothstep(21.0, 5.0, dist) * smoothstep(0.0, 2.5, fall);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uRainAlpha;
        varying float vAlphaFade;
        void main() {
          float a = uRainAlpha * vAlphaFade * 0.48;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.76, 0.85, 0.88, a);
        }
      `,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.rainUniforms.uRainAlpha.value = this.isOpenWorldMap ? 0.12 : 0.06;
    this.root.add(this.rainLines);
  }

  public applyQuality(profile: QualityProfile): void {
    const prevDensity = this.quality.vegetationDensityMultiplier;
    this.quality = profile;
    this.terrainFastModeUniform.value = profile.fastShaders ? 1.0 : 0.0;
    if (this.hemiLight) {
      this.hemiLight.intensity = profile.fastShaders ? 1.38 : 1.06;
    }
    if (this.dustMotes) {
      this.dustMotes.visible = !profile.fastShaders;
    }
    if (this.sunShaftGroup) {
      this.sunShaftGroup.visible = !profile.fastShaders;
    }
    if (this.sunLight) {
      this.sunLight.castShadow = profile.shadowsEnabled;
      this.sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      const frustumHalf = profile.preset === 'LOW' ? 48 : profile.preset === 'MEDIUM' ? 62 : 78;
      this.sunLight.shadow.camera.left = -frustumHalf;
      this.sunLight.shadow.camera.right = frustumHalf;
      this.sunLight.shadow.camera.top = frustumHalf;
      this.sunLight.shadow.camera.bottom = -frustumHalf;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    for (const obj of this.propVisuals.values()) {
      if (obj instanceof THREE.LOD && obj.levels.length >= 2) {
        obj.levels[1].distance = profile.lodFarMeters;
        if (obj.levels.length >= 3) {
          obj.levels[2].distance = profile.fastShaders
            ? profile.lodFarMeters * 2.2
            : profile.lodFarMeters * 3.5;
        }
      }
    }
    if (Math.abs(prevDensity - profile.vegetationDensityMultiplier) > 0.05 && this.foliageGroup) {
      if (this.isOpenWorldMap) {
        this.rebuildOpenWorldInstancedFoliage();
      } else if (
        this.activeMapId === 'border_battlefield' ||
        this.activeMapId === 'city_district' ||
        this.activeMapId === 'highland_village'
      ) {
        this.rebuildMultiArenaFoliage(this.activeMapId);
      } else {
        this.rebuildInstancedRainforestFoliage();
      }
    } else if (this.foliageGroup) {
      this.foliageGroup.traverse((child) => {
        if (child instanceof THREE.InstancedMesh && child.userData.castsShadow === true) {
          child.castShadow = profile.shadowsEnabled;
        }
      });
    }
  }

  public getRenderDiagnostics(): {
    readonly propsCount: number;
    readonly lodCount: number;
    readonly instancedMeshesCount: number;
    readonly totalInstancesRendered: number;
    readonly shadowsEnabled: boolean;
    readonly shadowMapSize: number;
    readonly lodFarMeters: number;
    readonly isOpenWorldMap: boolean;
  } {
    let lodCount = 0;
    for (const obj of this.propVisuals.values()) {
      if (obj instanceof THREE.LOD) lodCount++;
    }
    let instancedMeshesCount = 0;
    let totalInstancesRendered = 0;
    if (this.foliageGroup) {
      this.foliageGroup.traverse((child) => {
        if (child instanceof THREE.InstancedMesh) {
          instancedMeshesCount++;
          totalInstancesRendered += child.count;
        }
      });
    }
    return {
      propsCount: this.propVisuals.size,
      lodCount,
      instancedMeshesCount,
      totalInstancesRendered,
      shadowsEnabled: this.quality.shadowsEnabled,
      shadowMapSize: this.quality.shadowMapSize,
      lodFarMeters: this.quality.lodFarMeters,
      isOpenWorldMap: this.isOpenWorldMap,
    };
  }

  public spawnBulletDecal(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surfaceType: 'concrete' | 'metal' | 'dirt' | 'wood' = 'concrete'
  ): void {
    if (this.decalMeshes.length === 0) return;
    const mesh = this.decalMeshes[this.decalCursor % this.decalMeshes.length];
    this.decalCursor++;
    mesh.material = surfaceType === 'metal' ? this.metalDecalMat : this.concreteDecalMat;
    mesh.position.copy(point).addScaledVector(normal, 0.008);
    const target = point.clone().add(normal);
    mesh.lookAt(target);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    const s = 0.82 + Math.random() * 0.42;
    mesh.scale.set(s, s, 1);
    mesh.visible = true;

    const splinterCount = surfaceType === 'wood' ? 3 : 2;
    for (let i = 0; i < splinterCount; i++) {
      const chip = this.debrisPool.acquire();
      if (surfaceType === 'wood') {
        chip.mesh.scale.set(0.28, 0.09, 0.46);
      } else {
        chip.mesh.scale.setScalar(0.18);
      }
      chip.mesh.position.copy(point).addScaledVector(normal, 0.04);
      chip.vel
        .copy(normal)
        .multiplyScalar((surfaceType === 'wood' ? 3.0 : 2.4) + Math.random() * 2.2)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 2.5,
            1.2 + Math.random() * 2.0,
            (Math.random() - 0.5) * 2.5
          )
        );
      chip.rotVel.set(Math.random() * 16, Math.random() * 16, Math.random() * 16);
      chip.age = 1.6;
      chip.mesh.visible = true;
    }

    if (surfaceType !== 'metal' && this.rocketSmokePool.activeItems.size < this.quality.maxSmokeParticles) {
      this.spawnRocketSmokePuff(
        point.clone().addScaledVector(normal, 0.14),
        surfaceType === 'dirt' ? 0.34 : 0.25
      );
    }
  }

  public spawnBlastCraterAndExplosion(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    scaleMult = 1.0
  ): void {
    if (this.craterMeshes.length > 0) {
      const crater = this.craterMeshes[this.craterCursor % this.craterMeshes.length];
      this.craterCursor++;
      crater.position.copy(point).addScaledVector(normal, 0.02);
      crater.lookAt(point.clone().add(normal));
      crater.rotateZ(Math.random() * Math.PI * 2);
      crater.scale.setScalar(scaleMult);
      crater.visible = true;
    }

    // Expanding HDR Shockwave Fireball Sphere + Ground Blast Ring!
    const fb = this.fireballPool.acquire();
    fb.group.position.copy(point).addScaledVector(normal, 0.35);
    fb.age = 0;
    fb.maxAge = 0.58 * Math.max(0.85, scaleMult);
    fb.scaleMult = scaleMult;
    fb.core.scale.setScalar(0.35);
    fb.shell.scale.setScalar(0.42);
    fb.shockRing.scale.setScalar(0.45);
    (fb.core.material as THREE.MeshBasicMaterial).opacity = 0.96;
    (fb.shell.material as THREE.MeshBasicMaterial).opacity = 0.84;
    (fb.shockRing.material as THREE.MeshBasicMaterial).opacity = 0.82;
    fb.group.visible = true;

    const debrisCount = Math.round(18 * scaleMult);
    for (let i = 0; i < debrisCount; i++) {
      const chunk = this.debrisPool.acquire();
      chunk.mesh.scale.setScalar((0.85 + Math.random() * 0.65) * Math.min(1.4, scaleMult));
      chunk.mesh.position.copy(point).addScaledVector(normal, 0.25);
      chunk.vel.set(
        (Math.random() - 0.5) * 18 * scaleMult,
        4.5 + Math.random() * 11 * scaleMult,
        (Math.random() - 0.5) * 18 * scaleMult
      );
      chunk.rotVel.set(Math.random() * 14, Math.random() * 14, Math.random() * 14);
      chunk.age = 0;
      chunk.mesh.visible = true;
    }

    for (let i = 0; i < 8; i++) {
      this.spawnRocketSmokePuff(
        point.clone().add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 2.6 * scaleMult,
            0.4 + Math.random() * 2.2 * scaleMult,
            (Math.random() - 0.5) * 2.6 * scaleMult
          )
        ),
        2.8 * scaleMult
      );
    }

    this.explosionFlash.position.copy(point).addScaledVector(normal, 1.2);
    this.explosionFlash.intensity = 68 * scaleMult;
    this.explosionFlashAge = 0;
  }

  public createCombatDroneVisual(): {
    group: THREE.Group;
    rotors: THREE.Object3D[];
    attachedBomb: THREE.Object3D | null;
  } {
    const group = this.assets.cloneModel('/assets/models/combat_drone.glb');
    const rotors: THREE.Object3D[] = [];
    for (const rName of ['RotorFL', 'RotorFR', 'RotorRL', 'RotorRR']) {
      const rNode = group.getObjectByName(rName);
      if (rNode) rotors.push(rNode);
    }
    const attachedBomb = group.getObjectByName('AttachedBomb') ?? null;
    this.root.add(group);
    return { group, rotors, attachedBomb };
  }

  public createDroneBombVisual(): THREE.Group {
    const g = this.assets.cloneModel('/assets/models/drone_bomb.glb');
    this.root.add(g);
    return g;
  }

  public removeSceneGroup(group: THREE.Group): void {
    this.root.remove(group);
  }

  public createRocketProjectileGroup(isGrenade = false): THREE.Group {
    const g = this.assets.cloneModel(
      isGrenade ? '/assets/models/m79_grenade.glb' : '/assets/models/pg7_rocket.glb'
    );
    this.root.add(g);
    return g;
  }

  public setActiveRocketLight(pos: THREE.Vector3 | null): void {
    if (!this.rocketLight) return;
    if (pos) {
      this.rocketLight.position.copy(pos);
      this.rocketLight.intensity = 7.5;
    } else if (this.rocketLight.intensity > 0) {
      this.rocketLight.intensity = 0;
    }
  }

  /**
   * Pre-compiles every hidden combat VFX shader & texture (shells, tracers, decals, craters,
   * debris, smoke, fireballs) during startup so the player's very first shot has ZERO FPS drop!
   */
  public prewarmCombatShaders(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ): void {
    const restored: Array<() => void> = [];
    const shell = this.shellPool.acquire();
    shell.mesh.visible = true;
    restored.push(() => this.shellPool.release(shell));

    const tracer = this.tracerPool.acquire();
    tracer.line.visible = true;
    restored.push(() => this.tracerPool.release(tracer));

    const debris = this.debrisPool.acquire();
    debris.mesh.visible = true;
    restored.push(() => this.debrisPool.release(debris));

    const puff = this.rocketSmokePool.acquire();
    puff.mesh.visible = true;
    restored.push(() => this.rocketSmokePool.release(puff));

    const fb = this.fireballPool.acquire();
    fb.group.visible = true;
    restored.push(() => this.fireballPool.release(fb));

    if (this.decalMeshes.length >= 2) {
      const d0 = this.decalMeshes[0];
      const d1 = this.decalMeshes[1];
      d0.material = this.concreteDecalMat;
      d1.material = this.metalDecalMat;
      d0.visible = true;
      d1.visible = true;
      restored.push(() => {
        d0.visible = false;
        d1.visible = false;
      });
    }
    if (this.craterMeshes.length >= 1) {
      const c0 = this.craterMeshes[0];
      c0.visible = true;
      restored.push(() => {
        c0.visible = false;
      });
    }

    try {
      renderer.compile(scene, camera);
    } catch {
      // Headless / mock renderer no-op
    } finally {
      for (const restore of restored) restore();
    }
  }

  public removeRocketProjectileGroup(group: THREE.Group): void {
    this.root.remove(group);
  }

  public spawnRocketSmokePuff(pos: THREE.Vector3, initialScale = 0.65): void {
    const puff = this.rocketSmokePool.acquire();
    puff.mesh.position.copy(pos);
    puff.mesh.scale.setScalar(initialScale);
    puff.age = 0;
    const mat = puff.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.52;
    puff.mesh.visible = true;
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const t = this.tracerPool.acquire();
    const posAttr = t.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, start.x, start.y, start.z);
    posAttr.setXYZ(1, end.x, end.y, end.z);
    posAttr.needsUpdate = true;
    t.age = 0;
    t.line.visible = true;
  }

  public spawnShellCasing(origin: THREE.Vector3, rightDir: THREE.Vector3, upDir: THREE.Vector3): void {
    if (this.shellPool.activeItems.size >= this.quality.maxShellCasings) return;
    const shell = this.shellPool.acquire();
    shell.mesh.position.copy(origin);
    shell.vel
      .copy(rightDir)
      .multiplyScalar(2.1 + Math.random() * 1.1)
      .addScaledVector(upDir, 1.5 + Math.random() * 0.8);
    shell.rotVel.set(Math.random() * 18, Math.random() * 18, Math.random() * 18);
    shell.age = 0;
    shell.mesh.visible = true;
  }

  public destroyPropVisual(
    propId: string,
    worldPos: THREE.Vector3,
    isExplosive: boolean,
    modelPath = ''
  ): void {
    const obj = this.propVisuals.get(propId);
    const isVehicle =
      modelPath.includes('apc_vehicle') || modelPath.includes('military_truck');

    if (obj) {
      if (isVehicle) {
        // Transform APC or Military Truck into a charred, tilted, burning & smoking vehicle wreck!
        const saved = this.propSavedStates.get(propId);
        const charredMat = new THREE.MeshStandardMaterial({
          color: 0x1b1918,
          roughness: 0.94,
          metalness: 0.28,
          emissive: 0x2b0b02,
          emissiveIntensity: 0.65,
        });
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.material = charredMat;
          }
        });
        obj.position.y = (saved ? saved.posY : worldPos.y) - 0.18;
        obj.rotation.x = -0.07;
        obj.rotation.z = 0.17;

        const fireGroup = new THREE.Group();
        fireGroup.position.set(worldPos.x, worldPos.y + 1.35, worldPos.z);

        const flameMesh = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.68, 1),
          new THREE.MeshBasicMaterial({
            color: 0xff6818,
            transparent: true,
            opacity: 0.86,
            depthWrite: false,
          })
        );
        const smokePlane = new THREE.Mesh(
          new THREE.PlaneGeometry(5.5, 6.2),
          this.smokeMaterial
        );
        smokePlane.position.y = 2.4;

        fireGroup.add(flameMesh, smokePlane);
        this.root.add(fireGroup);
        this.wreckFires.push({
          group: fireGroup,
          smokePlane,
          flameMesh,
          phase: Math.random() * Math.PI * 2,
        });
      } else {
        obj.visible = false;
      }
    }

    if (isExplosive) {
      this.spawnBlastCraterAndExplosion(
        worldPos,
        new THREE.Vector3(0, 1, 0),
        isVehicle ? 1.42 : 1.12
      );
    } else {
      for (let i = 0; i < 10; i++) {
        const chunk = this.debrisPool.acquire();
        chunk.mesh.position.copy(worldPos).add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 0.8,
            0.35 + Math.random() * 0.55,
            (Math.random() - 0.5) * 0.8
          )
        );
        chunk.vel.set(
          (Math.random() - 0.5) * 8.5,
          2.8 + Math.random() * 4.5,
          (Math.random() - 0.5) * 8.5
        );
        chunk.rotVel.set(Math.random() * 12, Math.random() * 12, Math.random() * 12);
        chunk.age = 0;
        chunk.mesh.visible = true;
      }
    }
  }

  public resetProps(): void {
    for (const wf of this.wreckFires) {
      this.root.remove(wf.group);
    }
    this.wreckFires.length = 0;

    for (const [id, obj] of this.propVisuals.entries()) {
      obj.visible = true;
      const saved = this.propSavedStates.get(id);
      if (saved) {
        obj.position.y = saved.posY;
        obj.rotation.x = saved.rotX;
        obj.rotation.z = saved.rotZ;
        for (const entry of saved.origMaterials) {
          entry.mesh.material = entry.material;
        }
      }
    }
  }

  public attachGisCityStreamer(streamer: GisCityMapStreamer): void {
    this.disposeGisCityStreamer();
    this.gisCityStreamer = streamer;
    this.root.add(streamer.root);
  }

  public disposeGisCityStreamer(): void {
    if (!this.gisCityStreamer) return;
    this.root.remove(this.gisCityStreamer.root);
    this.gisCityStreamer.dispose();
    this.gisCityStreamer = null;
  }

  public getGisStreamingStats(): GisStreamingStats | null {
    return this.gisCityStreamer ? this.gisCityStreamer.getStreamingStats() : null;
  }

  public update(dt: number, elapsedSec: number, camera: THREE.Camera): void {
    if (this.gisCityStreamer) {
      this.gisCityStreamer.update(camera.position.x, camera.position.z);
      this.gisCityStreamer.updateMaterials(elapsedSec);
    }
    if (this.smokeMaterial.uniforms.uTime) {
      this.smokeMaterial.uniforms.uTime.value = elapsedSec;
    }
    if (this.riverMaterial.uniforms.uTime) {
      this.riverMaterial.uniforms.uTime.value = elapsedSec;
    }
    if (this.waterfallMaterial.uniforms.uTime) {
      this.waterfallMaterial.uniforms.uTime.value = elapsedSec;
    }
    if (this.sunShaftGroup?.visible && this.sunShaftMaterial.uniforms.uTime) {
      this.sunShaftMaterial.uniforms.uTime.value = elapsedSec;
    }
    this.windTimeUniform.value = elapsedSec;

    if (this.foliageCullChunks.length > 0) {
      const camX = camera.position.x;
      const camZ = camera.position.z;
      const distMult =
        this.quality.preset === 'LOW'
          ? 0.68
          : this.quality.preset === 'MEDIUM'
            ? 0.85
            : 1.0;
      for (let i = 0; i < this.foliageCullChunks.length; i++) {
        const chunk = this.foliageCullChunks[i];
        const maxSq = (chunk.userData.maxCullDistSq as number | undefined) ?? 1e8;
        const dx = camX - ((chunk.userData.chunkCenterX as number | undefined) ?? 0);
        const dz = camZ - ((chunk.userData.chunkCenterZ as number | undefined) ?? 0);
        chunk.visible = dx * dx + dz * dz <= maxSq * distMult * distMult;
      }
    }

    if (this.skyDome) {
      this.skyDome.position.set(camera.position.x, 0, camera.position.z);
    }

    for (const p of this.smokePlanes) {
      p.quaternion.copy(camera.quaternion);
    }
    if (this.dustMotes && this.dustMotes.visible) {
      this.dustMotes.rotation.y = elapsedSec * 0.014;
      this.dustMotes.position.y = Math.sin(elapsedSec * 0.45) * 0.25;
    }
    if (this.rainLines) {
      this.rainUniforms.uTime.value = elapsedSec;
      this.rainUniforms.uCamPos.value.copy(camera.position);
      this.rainLines.visible =
        this.weatherRainEnabled &&
        this.quality.preset !== 'LOW' &&
        this.rainUniforms.uRainAlpha.value > 0.01;
    }

    // Center shadow frustum near player for crisp close-up foliage/soldier shadows
    if (!this.isOpenWorldMap && this.sunLight && this.quality.shadowsEnabled) {
      const snap = 4.0;
      const cx = Math.round(camera.position.x / snap) * snap;
      const cz = Math.round(camera.position.z / snap) * snap;
      this.sunLight.position.set(cx + 82, 96, cz - 74);
      this.sunLight.target.position.set(cx, 0, cz);
      this.sunLight.target.updateMatrixWorld();
    }

    for (const rt of this.rangeTargets) {
      if (rt.strafeSpan > 0) {
        rt.group.position.x = rt.basePos.x + Math.sin(elapsedSec * rt.speed) * rt.strafeSpan;
      }
      rt.hitTilt = THREE.MathUtils.damp(rt.hitTilt, 0, 6.5, dt);
      rt.group.rotation.x = rt.hitTilt;
    }

    if (this.explosionFlashAge < 1.0) {
      this.explosionFlashAge += dt;
      this.explosionFlash.intensity = Math.max(0, 42 * Math.exp(-this.explosionFlashAge * 9.0));
    }

    const toReleaseShells: ActiveShell[] = [];
    for (const s of this.shellPool.activeItems) {
      s.age += dt;
      if (s.age > 2.2) {
        toReleaseShells.push(s);
        continue;
      }
      s.vel.y -= 18.0 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      const floorY = sampleTerrainHeight(s.mesh.position.x, s.mesh.position.z) + 0.02;
      if (s.mesh.position.y < floorY) {
        s.mesh.position.y = floorY;
        s.vel.y = Math.abs(s.vel.y) * 0.35;
        s.vel.x *= 0.65;
        s.vel.z *= 0.65;
      }
    }
    for (const s of toReleaseShells) this.shellPool.release(s);

    const toReleaseTracers: ActiveTracer[] = [];
    for (const t of this.tracerPool.activeItems) {
      t.age += dt;
      if (t.age >= t.maxAge) {
        toReleaseTracers.push(t);
      } else {
        const mat = t.line.material as THREE.LineBasicMaterial;
        mat.opacity = 0.85 * (1 - t.age / t.maxAge);
      }
    }
    for (const t of toReleaseTracers) this.tracerPool.release(t);

    const toReleaseDebris: ActiveDebris[] = [];
    for (const d of this.debrisPool.activeItems) {
      d.age += dt;
      if (d.age > 2.6) {
        toReleaseDebris.push(d);
        continue;
      }
      d.vel.y -= 19.6 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      const floorY = sampleTerrainHeight(d.mesh.position.x, d.mesh.position.z) + 0.06;
      if (d.mesh.position.y < floorY) {
        d.mesh.position.y = floorY;
        d.vel.y = Math.abs(d.vel.y) * 0.28;
        d.vel.x *= 0.72;
        d.vel.z *= 0.72;
      }
    }
    for (const d of toReleaseDebris) {
      d.mesh.scale.setScalar(1);
      this.debrisPool.release(d);
    }

    const toReleaseSmoke: ActiveRocketSmoke[] = [];
    for (const p of this.rocketSmokePool.activeItems) {
      p.age += dt;
      if (p.age > 0.95) {
        toReleaseSmoke.push(p);
        continue;
      }
      p.mesh.position.y += 0.85 * dt;
      p.mesh.scale.addScalar(dt * 1.9);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.52 * (1 - p.age / 0.95);
    }
    for (const p of toReleaseSmoke) this.rocketSmokePool.release(p);

    const toReleaseFireballs: ActiveFireball[] = [];
    for (const fb of this.fireballPool.activeItems) {
      fb.age += dt;
      if (fb.age >= fb.maxAge) {
        toReleaseFireballs.push(fb);
        continue;
      }
      const t = fb.age / fb.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 3);
      fb.core.scale.setScalar((0.4 + easeOut * 2.8) * fb.scaleMult);
      fb.shell.scale.setScalar((0.45 + easeOut * 4.2) * fb.scaleMult);
      fb.shockRing.scale.setScalar((0.5 + easeOut * 7.8) * fb.scaleMult);
      (fb.core.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.96 * (1 - t * 1.35));
      (fb.shell.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.84 * (1 - t));
      (fb.shockRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.82 * (1 - t));
    }
    for (const fb of toReleaseFireballs) this.fireballPool.release(fb);

    for (const wf of this.wreckFires) {
      wf.smokePlane.quaternion.copy(camera.quaternion);
      const flicker = Math.sin(elapsedSec * 17.0 + wf.phase) * 0.22 + Math.cos(elapsedSec * 29.0) * 0.14;
      wf.flameMesh.scale.set(1 + flicker * 0.35, 1.15 + flicker * 0.55, 1 + flicker * 0.35);
      wf.flameMesh.rotation.y = elapsedSec * 2.4;
    }
  }
}

/**
 * Builds a realistic multi-blade tapered, gracefully arching tropical grass tuft BufferGeometry
 * with baked root-to-tip Ambient Occlusion vertex colors and upward-blended soft normals
 * for ultra-smooth single-draw-call GPU InstancedMesh rendering.
 */
function buildLushGrassClumpGeometry(
  bladeCount: number,
  height: number,
  spreadRadius: number,
  maxHalfWidth = 0.03
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let b = 0; b < bladeCount; b++) {
    const tFrac = b / bladeCount;
    const ang = tFrac * Math.PI * 2 + ((b * 1.6180339) % 1) * 0.62;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const tanX = -sinA;
    const tanZ = cosA;

    const radialOffset = (0.06 + ((b * 0.37) % 0.68)) * spreadRadius * 0.46;
    const rootX = cosA * radialOffset;
    const rootZ = sinA * radialOffset;

    const hScale = 0.64 + ((b * 0.53) % 0.64);
    const bH = height * hScale;
    const lean = spreadRadius * (0.36 + ((b * 0.41) % 0.58));
    const baseHalfW = Math.min(maxHalfWidth, spreadRadius * 0.075) * (0.82 + (b % 3) * 0.12);
    // Subtle natural dry/olive/emerald variation per blade
    const tintR = 0.94 + ((b * 0.29) % 0.16);
    const tintG = 0.96 + ((b * 0.19) % 0.12);

    const baseIdx = positions.length / 3;

    // 4 smooth arching tiers + tapered needle tip (9 vertices, 7 triangles per slender blade)
    const tiers: ReadonlyArray<readonly [number, number, number, number, readonly [number, number, number]]> = [
      [0.0, 0.0, baseHalfW, 0.0, [0.24 * tintR, 0.32 * tintG, 0.16]],
      [lean * 0.2, bH * 0.32, baseHalfW * 0.78, 0.3, [0.42 * tintR, 0.54 * tintG, 0.27]],
      [lean * 0.48, bH * 0.64, baseHalfW * 0.48, 0.62, [0.64 * tintR, 0.76 * tintG, 0.4]],
      [lean * 0.8, bH * 0.87, baseHalfW * 0.2, 0.86, [0.84 * tintR, 0.94 * tintG, 0.54]],
    ];

    // Smooth upward-biased normal prevents harsh dark crease artifacts on double-sided foliage
    const nx = cosA * 0.22;
    const ny = 0.95;
    const nz = sinA * 0.22;

    for (const [d, y, hw, v, col] of tiers) {
      const cx = rootX + cosA * d;
      const cz = rootZ + sinA * d;
      positions.push(cx - tanX * hw, y, cz - tanZ * hw);
      normals.push(nx, ny, nz);
      uvs.push(0, v);
      colors.push(col[0], col[1], col[2]);

      positions.push(cx + tanX * hw, y, cz + tanZ * hw);
      normals.push(nx, ny, nz);
      uvs.push(1, v);
      colors.push(col[0], col[1], col[2]);
    }

    // Fine gracefully drooping tip
    const tipX = rootX + cosA * lean * 1.12;
    const tipY = bH * 0.92;
    const tipZ = rootZ + sinA * lean * 1.12;
    positions.push(tipX, tipY, tipZ);
    normals.push(cosA * 0.14, 0.98, sinA * 0.14);
    uvs.push(0.5, 1.0);
    colors.push(0.95 * tintR, 1.04 * tintG, 0.64);

    indices.push(
      baseIdx, baseIdx + 1, baseIdx + 2,
      baseIdx + 1, baseIdx + 3, baseIdx + 2,
      baseIdx + 2, baseIdx + 3, baseIdx + 4,
      baseIdx + 3, baseIdx + 5, baseIdx + 4,
      baseIdx + 4, baseIdx + 5, baseIdx + 6,
      baseIdx + 5, baseIdx + 7, baseIdx + 6,
      baseIdx + 6, baseIdx + 7, baseIdx + 8
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a graceful, multi-segment arching tropical sword-fern rosette with slender tapered fronds,
 * natural midrib V-cupping, upward-biased soft normals (eliminating harsh black undersides),
 * and root-to-tip ambient occlusion vertex colors for GPU InstancedMesh rendering.
 */
function buildRealisticFernGeometry(
  spreadRadius: number,
  height: number,
  frondCount: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let f = 0; f < frondCount; f++) {
    const isInner = f % 2 === 1;
    const ang = (f / frondCount) * Math.PI * 2 + (isInner ? 0.19 : 0.0);
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const tanX = -sinA;
    const tanZ = cosA;

    const rScale = isInner ? 0.74 : 1.0;
    const hScale = isInner ? 1.12 : 0.92;
    const reach = spreadRadius * rScale * (0.9 + ((f * 0.37) % 0.22));
    const peakH = height * hScale * (0.88 + ((f * 0.29) % 0.24));
    const maxW = reach * 0.115;

    const baseIdx = positions.length / 3;

    // 5 smooth arched stations along each sword-fern frond + pointed drooping tip
    const stations: ReadonlyArray<readonly [number, number, number, number, readonly [number, number, number]]> = [
      [0.02, 0.02, maxW * 0.22, 0.0, [0.22, 0.32, 0.16]],
      [reach * 0.2, peakH * 0.48, maxW * 0.78, 0.22, [0.36, 0.52, 0.24]],
      [reach * 0.44, peakH * 0.86, maxW * 1.0, 0.48, [0.54, 0.72, 0.34]],
      [reach * 0.68, peakH * 0.94, maxW * 0.78, 0.72, [0.68, 0.84, 0.42]],
      [reach * 0.88, peakH * 0.78, maxW * 0.38, 0.9, [0.8, 0.94, 0.5]],
    ];

    const nx = cosA * 0.15;
    const ny = 0.97;
    const nz = sinA * 0.15;

    for (const [d, y, hw, v, col] of stations) {
      const cx = cosA * d;
      const cz = sinA * d;
      // Gentle natural upward V-cup on frond edges
      const cupLift = hw * 0.16;
      positions.push(cx - tanX * hw, y + cupLift, cz - tanZ * hw);
      normals.push(nx, ny, nz);
      uvs.push(0, v);
      colors.push(col[0], col[1], col[2]);

      positions.push(cx + tanX * hw, y + cupLift, cz + tanZ * hw);
      normals.push(nx, ny, nz);
      uvs.push(1, v);
      colors.push(col[0], col[1], col[2]);
    }

    // Delicate drooping frond tip
    positions.push(cosA * reach * 1.04, peakH * 0.54, sinA * reach * 1.04);
    normals.push(cosA * 0.12, 0.98, sinA * 0.12);
    uvs.push(0.5, 1.0);
    colors.push(0.86, 1.0, 0.54);

    indices.push(
      baseIdx, baseIdx + 1, baseIdx + 2,
      baseIdx + 1, baseIdx + 3, baseIdx + 2,
      baseIdx + 2, baseIdx + 3, baseIdx + 4,
      baseIdx + 3, baseIdx + 5, baseIdx + 4,
      baseIdx + 4, baseIdx + 5, baseIdx + 6,
      baseIdx + 5, baseIdx + 7, baseIdx + 6,
      baseIdx + 6, baseIdx + 7, baseIdx + 8,
      baseIdx + 7, baseIdx + 9, baseIdx + 8,
      baseIdx + 8, baseIdx + 9, baseIdx + 10
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Merges an array of indexed/non-indexed BufferGeometries into a single BufferGeometry for zero-overhead GPU Instancing.
 */
function mergePartGeometries(
  parts: ReadonlyArray<{ geo: THREE.BufferGeometry; color?: readonly [number, number, number] }>,
  withColors = false
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (const { geo, color } of parts) {
    const posAttr = geo.getAttribute('position');
    const normAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const colAttr = geo.getAttribute('color');
    const baseVertex = positions.length / 3;

    for (let i = 0; i < posAttr.count; i++) {
      positions.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
      normals.push(
        normAttr ? normAttr.getX(i) : 0,
        normAttr ? normAttr.getY(i) : 1,
        normAttr ? normAttr.getZ(i) : 0
      );
      uvs.push(uvAttr ? uvAttr.getX(i) : 0, uvAttr ? uvAttr.getY(i) : 0);
      if (withColors) {
        const c = color ?? [1, 1, 1];
        if (colAttr) {
          colors.push(colAttr.getX(i) * c[0], colAttr.getY(i) * c[1], colAttr.getZ(i) * c[2]);
        } else {
          colors.push(c[0], c[1], c[2]);
        }
      }
    }

    const idx = geo.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices.push(baseVertex + idx.getX(i));
      }
    } else {
      for (let i = 0; i < posAttr.count; i++) {
        indices.push(baseVertex + i);
      }
    }
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (withColors) {
    merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  merged.setIndex(indices);
  return merged;
}

/**
 * Builds an organic Dipterocarp rainforest tree trunk with 4 flared buttress roots + 4 forked upper canopy limbs.
 */
function buildDipterocarpTreeTrunkGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry }> = [];

  const lowerBole = new THREE.CylinderGeometry(0.27, 0.48, 5.2, 10);
  lowerBole.translate(0, 2.6, 0);
  parts.push({ geo: lowerBole });

  const upperBole = new THREE.CylinderGeometry(0.15, 0.27, 4.7, 9);
  upperBole.rotateZ(0.032);
  upperBole.translate(0.07, 7.35, 0);
  parts.push({ geo: upperBole });

  // 5 Flared Tropical Buttress Roots gripping forest floor
  for (let r = 0; r < 5; r++) {
    const ang = (r / 5) * Math.PI * 2 + 0.35;
    const fin = new THREE.BoxGeometry(0.13, 1.75, 0.96);
    fin.rotateX(-0.38);
    fin.rotateY(-ang + Math.PI * 0.5);
    fin.translate(Math.cos(ang) * 0.46, 0.66, Math.sin(ang) * 0.46);
    parts.push({ geo: fin });
  }

  // 5 Spreading Upper Canopy Limbs + forked sub-boughs
  const branches: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
    [-1.12, 8.2, 0.68, 0.48, -0.62, 3.0],
    [1.18, 8.4, -0.62, -0.46, 0.64, 3.1],
    [-0.64, 8.85, -1.08, -0.58, -0.36, 2.8],
    [0.68, 8.65, 1.08, 0.56, 0.38, 2.8],
    [0.14, 9.35, -0.18, -0.22, 0.24, 2.2],
  ];
  for (const [bx, by, bz, rx, rz, len] of branches) {
    const limb = new THREE.CylinderGeometry(0.068, 0.145, len, 7);
    limb.rotateX(rx);
    limb.rotateZ(rz);
    limb.translate(bx, by, bz);
    parts.push({ geo: limb });
  }

  return mergePartGeometries(parts, false);
}

/**
 * Builds a lush, organic 9-cluster layered Dipterocarp rainforest canopy crown using smooth-normal
 * organically ruffled spheres with vertical sun-to-shade AO gradients (zero blocky flat icosahedron facets).
 */
function buildLayeredRainforestCrownGeometry(): THREE.BufferGeometry {
  const lobes: ReadonlyArray<{
    pos: readonly [number, number, number];
    scale: readonly [number, number, number];
    shade: readonly [number, number, number];
    seed: number;
  }> = [
    // Deep shaded lower sub-canopy boughs
    { pos: [-2.15, 8.55, 1.25], scale: [2.25, 1.08, 2.1], shade: [0.58, 0.68, 0.52], seed: 1.1 },
    { pos: [2.2, 8.75, -1.15], scale: [2.3, 1.12, 2.15], shade: [0.6, 0.7, 0.54], seed: 2.3 },
    { pos: [-1.25, 9.05, -2.05], scale: [2.15, 1.06, 2.05], shade: [0.66, 0.75, 0.58], seed: 3.7 },
    { pos: [1.3, 8.95, 2.0], scale: [2.1, 1.08, 2.0], shade: [0.68, 0.77, 0.6], seed: 4.9 },
    // Mid spreading umbrella canopy clusters
    { pos: [0.0, 9.65, 0.0], scale: [3.25, 1.32, 3.15], shade: [0.8, 0.88, 0.7], seed: 6.1 },
    { pos: [-1.55, 9.85, -0.35], scale: [1.95, 1.05, 1.9], shade: [0.86, 0.94, 0.74], seed: 7.4 },
    { pos: [1.55, 9.95, 0.45], scale: [1.9, 1.04, 1.85], shade: [0.88, 0.96, 0.76], seed: 8.6 },
    // Sunlit emergent crown domes catching warm tropical canopy light
    { pos: [-0.82, 10.72, 0.48], scale: [2.05, 1.15, 1.95], shade: [0.98, 1.06, 0.82], seed: 9.8 },
    { pos: [0.78, 11.02, -0.38], scale: [2.25, 1.22, 2.12], shade: [1.05, 1.12, 0.86], seed: 11.2 },
  ];

  const parts = lobes.map((lobe) => {
    // Web-optimized smooth indexed SphereGeometry (8x6 cuts ~55% GPU triangles while staying silky smooth!)
    const g = new THREE.SphereGeometry(1.0, 8, 6);
    const pos = g.getAttribute('position');
    const vColors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      // Natural organic foliage bough undulation (slightly flattened bottom, gently billowing crown)
      const boughWave =
        1.0 +
        0.13 * Math.sin(vx * 3.4 + lobe.seed) * Math.cos(vz * 3.2 - lobe.seed * 0.7) +
        0.07 * Math.sin(vy * 4.6 + vx * 2.5 - vz * 2.8);
      const yFlatten = vy < 0 ? 0.72 : 1.05;
      pos.setXYZ(
        i,
        vx * lobe.scale[0] * boughWave,
        vy * lobe.scale[1] * yFlatten * boughWave,
        vz * lobe.scale[2] * boughWave
      );
      // Soft vertical sun-to-canopy-shade ambient occlusion gradient per lobe
      const vShade = 0.64 + Math.max(0, Math.min(1, vy * 0.5 + 0.52)) * 0.42;
      vColors[i * 3] = vShade;
      vColors[i * 3 + 1] = vShade * 1.03;
      vColors[i * 3 + 2] = vShade * 0.94;
    }
    g.setAttribute('color', new THREE.BufferAttribute(vColors, 3));
    g.computeVertexNormals();
    g.translate(lobe.pos[0], lobe.pos[1], lobe.pos[2]);
    const lobeParts: Array<{ geo: THREE.BufferGeometry; color: readonly [number, number, number] }> = [
      { geo: g, color: lobe.shade },
    ];
    // Crossed organic foliage branch-tuft cards radiating from upper canopy edges to break sphere silhouettes
    const sprayAngles = 10;
    for (let s = 0; s < sprayAngles; s++) {
      const ang = (s / sprayAngles) * Math.PI * 2 + lobe.seed;
      const elev = 0.22 + (s % 3) * 0.24;
      const dist = 0.72 + (s % 2) * 0.18;
      const spray = new THREE.PlaneGeometry(1.45 * lobe.scale[0] * 0.42, 0.85 * lobe.scale[1] * 0.65);
      spray.rotateX(-0.35 + (s % 3) * 0.22);
      spray.rotateY(ang);
      spray.translate(
        Math.cos(ang) * lobe.scale[0] * dist,
        lobe.scale[1] * elev,
        Math.sin(ang) * lobe.scale[2] * dist
      );
      const spPos = spray.getAttribute('position');
      const spCol = new Float32Array(spPos.count * 3);
      for (let i = 0; i < spPos.count; i++) {
        const tipLift = spPos.getY(i) > 0 ? 0.96 : 0.72;
        spCol[i * 3] = tipLift;
        spCol[i * 3 + 1] = tipLift * 1.04;
        spCol[i * 3 + 2] = tipLift * 0.88;
      }
      spray.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
      spray.computeVertexNormals();
      spray.translate(lobe.pos[0], lobe.pos[1], lobe.pos[2]);
      lobeParts.push({ geo: spray, color: lobe.shade });
    }

    return lobeParts;
  }).flat();

  return mergePartGeometries(parts, true);
}

/**
 * Builds a multi-joint bamboo culm with feathery upper leaf sprays (replaces bare sticks).
 */
function buildBambooCulmWithLeavesGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry; color?: readonly [number, number, number] }> = [];
  const culm = new THREE.CylinderGeometry(0.052, 0.076, 7.6, 7, 4);
  culm.translate(0, 3.8, 0);
  parts.push({ geo: culm, color: [0.42, 0.56, 0.24] });

  // Segmented node rings & radiating upper leaf sprays
  for (let tier = 0; tier < 3; tier++) {
    const h = 4.5 + tier * 1.35;
    for (let k = 0; k < 4; k++) {
      const ang = tier * 1.1 + (k / 4) * Math.PI * 2;
      const twig = new THREE.PlaneGeometry(0.88, 0.34);
      twig.translate(0.42, 0, 0);
      twig.rotateZ(-0.28 + tier * 0.06);
      twig.rotateY(ang);
      twig.translate(0, h, 0);
      parts.push({ geo: twig, color: [0.34, 0.52, 0.19] });
    }
  }
  return mergePartGeometries(parts, true);
}

/**
 * Builds a faceted stratified mountain/riverbank rock boulder with mossy top and damp base shading.
 */
function buildStratifiedRockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.95, 2);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const strata = Math.sin(y * 5.5 + x * 1.8) * 0.08 + Math.cos(z * 4.2 - x * 2.3) * 0.09;
    const facet = 1.0 + strata + (Math.abs(x) * 0.14 - Math.abs(z) * 0.08);
    x *= facet;
    y *= y < 0 ? 0.68 : 0.88 + strata * 0.4;
    z *= facet * 0.94;
    pos.setXYZ(i, x, y, z);

    const mossTop = THREE.MathUtils.smoothstep(y, -0.1, 0.65);
    col[i * 3] = THREE.MathUtils.lerp(0.68, 0.54, mossTop);
    col[i * 3 + 1] = THREE.MathUtils.lerp(0.66, 0.68, mossTop);
    col[i * 3 + 2] = THREE.MathUtils.lerp(0.62, 0.46, mossTop);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

const LOD_SILHOUETTE_MATS = {
  bark: new THREE.MeshStandardMaterial({ color: 0x4b3b2c, roughness: 0.94, metalness: 0.02 }),
  canopy: new THREE.MeshStandardMaterial({ color: 0x2f4d24, roughness: 0.88, metalness: 0.0 }),
  timber: new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.9, metalness: 0.03 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x4b584d, roughness: 0.68, metalness: 0.25 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0x62665e, roughness: 0.9, metalness: 0.04 }),
};

/**
 * Generates a recognizable, low-triangle geometric silhouette for LOD Level 1 (zero giant boxy cubes!).
 */
function buildPropSilhouetteLod(prop: PropPlacement): THREE.Group {
  const g = new THREE.Group();
  const [hx, hy, hz] = prop.colliderHalfExtents;
  const [ox, oy, oz] = prop.colliderCenterOffset;

  if (prop.modelPath.includes('jungle_tree')) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, Math.max(4.5, hy * 1.4), 6), LOD_SILHOUETTE_MATS.bark);
    trunk.position.set(0, hy * 0.7, 0);
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(Math.max(2.2, hx * 1.9), 0), LOD_SILHOUETTE_MATS.canopy);
    crown.scale.set(1.15, 0.68, 1.1);
    crown.position.set(0, Math.max(5.2, hy * 1.65), 0);
    g.add(trunk, crown);
    return g;
  }

  if (prop.modelPath.includes('tropical_palm')) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.22, Math.max(5.2, hy * 1.65), 6), LOD_SILHOUETTE_MATS.bark);
    trunk.position.set(0, hy * 0.82, 0);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(2.2, 1.35, 7), LOD_SILHOUETTE_MATS.canopy);
    crown.rotation.x = Math.PI;
    crown.position.set(0, Math.max(6.2, hy * 1.85), 0);
    g.add(trunk, crown);
    return g;
  }

  if (prop.modelPath.includes('stilt_house') || prop.modelPath.includes('military_tent')) {
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(hx * 0.92, hx * 1.15, hy * 1.05, 4),
      LOD_SILHOUETTE_MATS.timber
    );
    body.rotation.y = Math.PI * 0.25;
    body.scale.set(1.15, 1.0, hz / Math.max(0.5, hx));
    body.position.set(ox, Math.max(1.2, oy * 0.82), oz);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(hx, hz) * 1.32, hy * 0.9, 4),
      LOD_SILHOUETTE_MATS.roof
    );
    roof.rotation.y = Math.PI * 0.25;
    roof.position.set(ox, oy + hy * 0.88, oz);
    g.add(body, roof);
    return g;
  }

  if (prop.modelPath.includes('watchtower')) {
    const frame = new THREE.Mesh(new THREE.CylinderGeometry(hx * 0.72, hx * 0.92, hy * 1.75, 4), LOD_SILHOUETTE_MATS.timber);
    frame.rotation.y = Math.PI * 0.25;
    frame.position.set(ox, oy * 0.9, oz);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(hx * 1.4, hy * 0.45, 4), LOD_SILHOUETTE_MATS.roof);
    roof.rotation.y = Math.PI * 0.25;
    roof.position.set(ox, oy + hy * 0.95, oz);
    g.add(frame, roof);
    return g;
  }

  if (prop.modelPath.includes('jersey_barrier')) {
    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, hx * 1.05, hy * 1.85, 4),
      LOD_SILHOUETTE_MATS.concrete
    );
    rail.rotation.y = Math.PI * 0.25;
    rail.scale.set(1.0, 1.0, (hz * 1.9) / Math.max(0.25, hx));
    rail.position.set(ox, oy, oz);
    g.add(rail);
    return g;
  }

  if (prop.modelPath.includes('sandbag_bunker')) {
    const mound = new THREE.Mesh(
      new THREE.CylinderGeometry(hx * 0.72, hx * 0.98, hy * 1.65, 6),
      LOD_SILHOUETTE_MATS.timber
    );
    mound.scale.set(1.0, 1.0, (hz * 1.3) / Math.max(0.4, hx));
    mound.position.set(ox, oy, oz);
    g.add(mound);
    return g;
  }

  if (prop.modelPath.includes('explosive_barrel') || prop.modelPath.includes('stone_well')) {
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(hx * 0.9, hx * 0.95, hy * 1.9, 8),
      prop.modelPath.includes('barrel') ? LOD_SILHOUETTE_MATS.roof : LOD_SILHOUETTE_MATS.concrete
    );
    drum.position.set(ox, oy, oz);
    g.add(drum);
    return g;
  }

  if (
    prop.modelPath.includes('ford_raptor') ||
    prop.modelPath.includes('military_truck') ||
    prop.modelPath.includes('apc_vehicle')
  ) {
    const hull = new THREE.Mesh(
      new THREE.CylinderGeometry(hx * 0.85, hx * 1.0, hz * 1.85, 6),
      LOD_SILHOUETTE_MATS.roof
    );
    hull.rotation.x = Math.PI * 0.5;
    hull.scale.set(1.0, 1.0, hy / Math.max(0.4, hx));
    hull.position.set(ox, oy * 0.75, oz);
    const cab = new THREE.Mesh(
      new THREE.CylinderGeometry(hx * 0.55, hx * 0.82, hy * 0.95, 4),
      LOD_SILHOUETTE_MATS.roof
    );
    cab.rotation.y = Math.PI * 0.25;
    cab.position.set(ox, oy * 1.25, oz - hz * 0.18);
    g.add(hull, cab);
    return g;
  }

  const taperedHull = new THREE.Mesh(
    new THREE.CylinderGeometry(hx * 0.88, hx * 1.05, hy * 1.8, 4),
    prop.modelPath.includes('shipping_container') ? LOD_SILHOUETTE_MATS.roof : LOD_SILHOUETTE_MATS.concrete
  );
  taperedHull.rotation.y = Math.PI * 0.25;
  taperedHull.scale.set(1.1, 1.0, (hz * 1.4) / Math.max(0.4, hx));
  taperedHull.position.set(ox, oy, oz);
  g.add(taperedHull);
  return g;
}

/**
 * Gives village stilt houses, containers, and camp structures per-instance weathered tone variation
 * so adjacent buildings never look like identical plastic clones.
 */
function applyPropArchitecturalVariation(root: THREE.Group, propId: string, modelPath: string): void {
  let hash = 0;
  for (let i = 0; i < propId.length; i++) {
    hash = (hash * 31 + propId.charCodeAt(i)) >>> 0;
  }
  const v = hash % 4;
  if (
    !modelPath.includes('stilt_house') &&
    !modelPath.includes('shipping_container') &&
    !modelPath.includes('military_tent') &&
    !modelPath.includes('watchtower')
  ) {
    return;
  }
  const stiltRoofTints = [0x685a4e, 0x455849, 0x725244, 0x565a5b];
  const stiltWallTints = [0xa88f64, 0x94794f, 0xb29a70, 0x86704e];
  const containerTints = [0x394b34, 0x6b3529, 0x2f4354, 0x5c533c];
  const tentTints = [0x394a31, 0x4b4a36, 0x33402c, 0x524c3a];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) {
      return;
    }
    const name = obj.material.name;
    if (modelPath.includes('stilt_house') && (name === 'ThatchZincRoof' || name === 'WovenBambooWall')) {
      const m = obj.material.clone();
      m.color.setHex(name === 'ThatchZincRoof' ? stiltRoofTints[v] : stiltWallTints[v]);
      obj.material = m;
    } else if (modelPath.includes('shipping_container') && !name.includes('Steel')) {
      const m = obj.material.clone();
      m.color.setHex(containerTints[v]);
      obj.material = m;
    } else if (modelPath.includes('military_tent') && name === 'MilitaryTentOlive') {
      const m = obj.material.clone();
      m.color.setHex(tentTints[v]);
      obj.material = m;
    } else if (modelPath.includes('watchtower') && name === 'TowerZincRoof') {
      const m = obj.material.clone();
      m.color.setHex(stiltRoofTints[(v + 1) % 4]);
      obj.material = m;
    }
  });
}

/**
 * Builds a shell-shattered, splintered war-ground tree trunk snag for No-Man's-Land & artillery craters.
 */
function buildShatteredWarTreeGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry }> = [];
  const stump = new THREE.CylinderGeometry(0.2, 0.38, 3.8, 8);
  stump.translate(0, 1.9, 0);
  parts.push({ geo: stump });

  for (let s = 0; s < 4; s++) {
    const ang = (s / 4) * Math.PI * 2 + 0.3;
    const shard = new THREE.ConeGeometry(0.09, 1.25 + (s % 2) * 0.45, 5);
    shard.translate(Math.cos(ang) * 0.11, 4.15 + (s % 2) * 0.18, Math.sin(ang) * 0.11);
    parts.push({ geo: shard });
  }
  const brokenLimb = new THREE.CylinderGeometry(0.05, 0.12, 1.5, 6);
  brokenLimb.rotateZ(0.85);
  brokenLimb.translate(-0.55, 2.95, 0.1);
  parts.push({ geo: brokenLimb });

  return mergePartGeometries(parts, false);
}

/**
 * Builds a slender curving tropical coconut palm trunk with segmented bark taper.
 */
function buildCoconutPalmTrunkGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry }> = [];
  for (let i = 0; i < 8; i++) {
    const rBot = 0.24 - i * 0.015;
    const rTop = 0.22 - i * 0.015;
    const seg = new THREE.CylinderGeometry(rTop, rBot, 0.96, 8);
    const leanX = Math.sin(i * 0.19) * 0.42;
    const leanZ = Math.cos(i * 0.14) * 0.12 - 0.12;
    seg.rotateZ(-0.07 * Math.cos(i * 0.19));
    seg.translate(leanX, 0.45 + i * 0.88, leanZ);
    parts.push({ geo: seg });
  }
  return mergePartGeometries(parts, false);
}

/**
 * Builds 11 gracefully arching tropical coconut palm fronds radiating from crownshaft.
 */
function buildCoconutPalmFrondsGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry; color: readonly [number, number, number] }> = [];
  const topX = Math.sin(7 * 0.19) * 0.42;
  const topZ = Math.cos(7 * 0.14) * 0.12 - 0.12;
  const topY = 7.45;
  for (let f = 0; f < 11; f++) {
    const ang = (f / 11) * Math.PI * 2 + (f % 2) * 0.15;
    const lift = f % 2 === 0 ? 0.18 : -0.05;
    const inner = new THREE.PlaneGeometry(0.68, 1.45);
    inner.rotateX(-Math.PI * 0.5 - 0.22);
    inner.translate(0, 0.2 + lift, 0.72);
    inner.rotateY(ang);
    inner.translate(topX, topY, topZ);

    const outer = new THREE.PlaneGeometry(0.54, 1.55);
    outer.rotateX(-Math.PI * 0.5 + 0.38);
    outer.translate(0, 0.04 + lift, 2.02);
    outer.rotateY(ang);
    outer.translate(topX, topY, topZ);

    parts.push({ geo: inner, color: [0.36, 0.56, 0.2] });
    parts.push({ geo: outer, color: [0.42, 0.62, 0.22] });
  }
  return mergePartGeometries(parts, true);
}
