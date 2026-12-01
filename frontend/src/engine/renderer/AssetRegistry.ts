import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FactionId, SoldierRole, WeaponId } from '../../contracts/game.contracts';

export type PbrSurfaceName =
  | 'asphalt'
  | 'concrete'
  | 'brick'
  | 'gunmetal'
  | 'corrugated'
  | 'laterite'
  | 'timber'
  | 'tatmadaw_camo'
  | 'eao_camo'
  | 'forest_floor'
  | 'human_warface';

function withAssetVersion(url: string): string {
  const ver = typeof __ASSET_VERSION__ === 'string' ? __ASSET_VERSION__ : '';
  if (!ver) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(ver)}`;
}

export class AssetRegistry {
  private readonly gltfLoader = new GLTFLoader();
  private readonly texLoader = new THREE.TextureLoader();
  private readonly models = new Map<string, THREE.Group>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly soldierMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly tiledMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly decalTextures = new Map<'concrete' | 'metal' | 'crater', THREE.Texture>();
  private readonly flagTextures = new Map<FactionId, THREE.Texture>();
  private loaded = false;

  public get isLoaded(): boolean {
    return this.loaded;
  }

  public async preloadAll(anisotropy = 8): Promise<void> {
    if (this.loaded) return;

    const modelPaths: readonly string[] = [
      '/assets/models/ma1_carbine.glb',
      '/assets/models/ak47_kalashnikov.glb',
      '/assets/models/type81_rifle.glb',
      '/assets/models/m4a1_tactical.glb',
      '/assets/models/scar_h_battle.glb',
      '/assets/models/m249_saw.glb',
      '/assets/models/pkm_mg.glb',
      '/assets/models/mp7_pdw.glb',
      '/assets/models/vector_kriss_smg.glb',
      '/assets/models/awm_sniper.glb',
      '/assets/models/svd_marksman.glb',
      '/assets/models/m1014_shotgun.glb',
      '/assets/models/spas12_shotgun.glb',
      '/assets/models/usp45_pistol.glb',
      '/assets/models/glock19_pistol.glb',
      '/assets/models/deagle_50_pistol.glb',
      '/assets/models/rpg7_launcher.glb',
      '/assets/models/carl_gustaf_at.glb',
      '/assets/models/pg7_rocket.glb',
      '/assets/models/m79_launcher.glb',
      '/assets/models/m79_grenade.glb',
      '/assets/models/drone_bomber.glb',
      '/assets/models/combat_drone.glb',
      '/assets/models/drone_bomb.glb',
      '/assets/models/myanmar_soldier.glb',
      '/assets/models/myanmar_rifleman.glb',
      '/assets/models/myanmar_heavy.glb',
      '/assets/models/myanmar_leader.glb',
      '/assets/models/myanmar_support.glb',
      '/assets/models/eao_soldier.glb',
      '/assets/models/eao_rifleman.glb',
      '/assets/models/eao_heavy.glb',
      '/assets/models/eao_leader.glb',
      '/assets/models/eao_support.glb',
      '/assets/models/eao_airforce.glb',
      '/assets/models/fp_human_arms.glb',
      '/assets/models/ford_raptor.glb',
      '/assets/models/apc_vehicle.glb',
      '/assets/models/military_truck.glb',
      '/assets/models/sandbag_bunker.glb',
      '/assets/models/jungle_tree.glb',
      '/assets/models/tropical_palm.glb',
      '/assets/models/barbed_wire.glb',
      '/assets/models/flagpole_myanmar.glb',
      '/assets/models/flagpole_eao.glb',
      '/assets/models/shipping_container.glb',
      '/assets/models/jersey_barrier.glb',
      '/assets/models/destructible_crate.glb',
      '/assets/models/explosive_barrel.glb',
      '/assets/models/stilt_house.glb',
      '/assets/models/wooden_bridge.glb',
      '/assets/models/watchtower.glb',
      '/assets/models/military_tent.glb',
      '/assets/models/stone_well.glb',
    ];

    const surfaces: readonly PbrSurfaceName[] = [
      'asphalt',
      'concrete',
      'brick',
      'gunmetal',
      'corrugated',
      'laterite',
      'timber',
      'tatmadaw_camo',
      'eao_camo',
      'forest_floor',
      'human_warface',
    ];

    const decalFiles: ReadonlyArray<['concrete' | 'metal' | 'crater', string]> = [
      ['concrete', '/assets/textures/bullet_hole_concrete.png'],
      ['metal', '/assets/textures/bullet_hole_metal.png'],
      ['crater', '/assets/textures/blast_crater.png'],
    ];

    const flagFiles: ReadonlyArray<[FactionId, string]> = [
      ['TATMADAW', '/assets/textures/myanmar_flag.png'],
      ['EAO', '/assets/textures/eao_flag.png'],
    ];

    await Promise.all([
      ...modelPaths.map(async (p) => {
        const gltf = await this.gltfLoader.loadAsync(withAssetVersion(p));
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        this.models.set(p, gltf.scene);
      }),
      ...surfaces.map(async (surf) => {
        const [albedo, normal, roughness, ao] = await Promise.all([
          this.texLoader.loadAsync(withAssetVersion(`/assets/textures/${surf}_albedo.png`)),
          this.texLoader.loadAsync(withAssetVersion(`/assets/textures/${surf}_normal.png`)),
          this.texLoader.loadAsync(withAssetVersion(`/assets/textures/${surf}_roughness.png`)),
          this.texLoader
            .loadAsync(withAssetVersion(`/assets/textures/${surf}_ao.png`))
            .catch(() => null),
        ]);
        albedo.colorSpace = THREE.SRGBColorSpace;
        for (const t of [albedo, normal, roughness, ...(ao ? [ao] : [])]) {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = anisotropy;
        }
        if (ao) {
          ao.channel = 0;
        }
        const metalness = surf === 'gunmetal' ? 0.86 : surf === 'corrugated' ? 0.52 : 0.03;
        const nScale = surf === 'asphalt' ? 0.36 : surf.endsWith('_camo') ? 0.65 : 1.05;
        const aoIntensity = surf === 'human_warface' ? 0.38 : surf === 'gunmetal' ? 0.55 : 0.78;
        const mat = new THREE.MeshStandardMaterial({
          map: albedo,
          normalMap: normal,
          normalScale: new THREE.Vector2(nScale, nScale),
          roughnessMap: roughness,
          ...(ao ? { aoMap: ao, aoMapIntensity: aoIntensity } : {}),
          metalness,
          roughness: 1.0,
        });
        this.materials.set(surf, mat);
      }),
      ...decalFiles.map(async ([key, url]) => {
        const tex = await this.texLoader.loadAsync(withAssetVersion(url));
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = anisotropy;
        this.decalTextures.set(key, tex);
      }),
      ...flagFiles.map(async ([factionKey, url]) => {
        const tex = await this.texLoader.loadAsync(withAssetVersion(url));
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.anisotropy = anisotropy;
        this.flagTextures.set(factionKey, tex);
      }),
    ]);

    this.loaded = true;
  }

  public getDecalTexture(kind: 'concrete' | 'metal' | 'crater'): THREE.Texture | null {
    return this.decalTextures.get(kind) ?? null;
  }

  public getFlagTexture(faction: FactionId): THREE.Texture | null {
    return this.flagTextures.get(faction) ?? null;
  }

  public getFactionCamoTextures(faction: FactionId): {
    map: THREE.Texture | null;
    normalMap: THREE.Texture | null;
    roughnessMap: THREE.Texture | null;
    aoMap: THREE.Texture | null;
  } {
    const mat = this.materials.get(faction === 'TATMADAW' ? 'tatmadaw_camo' : 'eao_camo');
    return {
      map: mat?.map ?? null,
      normalMap: mat?.normalMap ?? null,
      roughnessMap: mat?.roughnessMap ?? null,
      aoMap: mat?.aoMap ?? null,
    };
  }

  public cloneModel(path: string): THREE.Group {
    const src = this.models.get(path);
    if (!src) {
      throw new Error(`Model not preloaded: ${path}`);
    }
    const cloned = src.clone(true);

    // Enhance concrete, burlap, stone, teak timber & waving faction flagpole props with real PBR/flag maps
    const conc = this.materials.get('concrete');
    const timb = this.materials.get('timber');
    if (path.includes('flagpole_myanmar') || path.includes('flagpole_eao')) {
      const fTex = this.flagTextures.get(path.includes('flagpole_myanmar') ? 'TATMADAW' : 'EAO');
      if (fTex) {
        cloned.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            if (obj.material.name.includes('FlagBanner')) {
              const m = obj.material.clone();
              m.map = fTex;
              m.color.setHex(0xffffff);
              m.roughness = 0.65;
              m.metalness = 0.02;
              m.side = THREE.DoubleSide;
              m.needsUpdate = true;
              obj.material = m;
            }
          }
        });
      }
    } else if (path.includes('jungle_tree') && timb) {
      cloned.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          if (obj.material.name === 'TropicalBark') {
            const m = obj.material.clone();
            m.normalMap = timb.normalMap;
            m.roughnessMap = timb.roughnessMap;
            m.normalScale = new THREE.Vector2(1.15, 1.15);
            obj.material = m;
          }
        }
      });
    } else if (
      conc &&
      (path.includes('jersey_barrier') ||
        path.includes('sandbag_bunker') ||
        path.includes('stone_well'))
    ) {
      cloned.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          if (obj.material.metalness < 0.3) {
            const m = obj.material.clone();
            m.normalMap = conc.normalMap;
            m.roughnessMap = conc.roughnessMap;
            m.normalScale = new THREE.Vector2(0.88, 0.88);
            obj.material = m;
          }
        }
      });
    } else if (timb && path.includes('wooden_bridge')) {
      const gunm = this.materials.get('gunmetal');
      cloned.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          const m = obj.material.clone();
          if (m.name === 'BridgeLanternGlow') {
            m.emissive.setHex(0xffa93a);
            m.emissiveIntensity = 1.65;
            m.roughness = 0.2;
          } else if (m.name === 'BridgeStoneAbutment' && conc) {
            m.normalMap = conc.normalMap;
            m.roughnessMap = conc.roughnessMap;
            m.aoMap = conc.aoMap;
            m.normalScale = new THREE.Vector2(1.05, 1.05);
          } else if (m.name === 'BridgeIronHardware' && gunm) {
            m.normalMap = gunm.normalMap;
            m.aoMap = gunm.aoMap;
            m.normalScale = new THREE.Vector2(0.55, 0.55);
            m.envMapIntensity = 1.15;
          } else if (m.metalness < 0.25) {
            m.normalMap = timb.normalMap;
            m.roughnessMap = timb.roughnessMap;
            m.aoMap = timb.aoMap;
            m.normalScale = new THREE.Vector2(1.05, 1.05);
          }
          obj.material = m;
        }
      });
    } else if (
      timb &&
      (path.includes('stilt_house') || path.includes('watchtower'))
    ) {
      const corr = this.materials.get('corrugated');
      cloned.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          const m = obj.material.clone();
          if (m.name === 'StiltLanternGlow') {
            m.emissive.setHex(0xffa93a);
            m.emissiveIntensity = 1.6;
            m.roughness = 0.22;
          } else if (m.name === 'StiltStoneBase' && conc) {
            m.normalMap = conc.normalMap;
            m.roughnessMap = conc.roughnessMap;
            m.aoMap = conc.aoMap;
            m.normalScale = new THREE.Vector2(0.95, 0.95);
          } else if (m.name === 'ThatchZincRoof' && corr) {
            m.normalMap = corr.normalMap;
            m.roughnessMap = corr.roughnessMap;
            m.aoMap = corr.aoMap;
            m.normalScale = new THREE.Vector2(1.05, 1.05);
          } else if (m.name === 'StiltWindowGlass') {
            m.roughness = 0.16;
            m.metalness = 0.22;
          } else if (m.metalness < 0.25) {
            m.normalMap = timb.normalMap;
            m.roughnessMap = timb.roughnessMap;
            m.aoMap = timb.aoMap;
            m.normalScale = new THREE.Vector2(0.92, 0.92);
          }
          obj.material = m;
        }
      });
    }
    return cloned;
  }

  public cloneSoldierRoleModel(faction: FactionId, role: SoldierRole): THREE.Group {
    // Strictly enforce AIR_FORCE as EAO-only (Myanmar Army never has AIR_FORCE role)
    const effectiveRole: SoldierRole =
      faction === 'TATMADAW' && role === 'AIR_FORCE' ? 'RIFLEMAN' : role;
    const prefix = faction === 'TATMADAW' ? 'myanmar' : 'eao';
    const roleSuffix =
      effectiveRole === 'AIR_FORCE'
        ? 'airforce'
        : effectiveRole === 'HEAVY'
          ? 'heavy'
          : effectiveRole === 'SQUAD_LEADER'
            ? 'leader'
            : effectiveRole === 'SUPPORT'
              ? 'support'
              : 'rifleman';
    const cloned = this.cloneModel(`/assets/models/${prefix}_${roleSuffix}.glb`);
    const camo = this.getFactionCamoTextures(faction);
    const flagTex = this.getFlagTexture(faction);
    const warface = this.materials.get('human_warface');
    const cordura = this.materials.get('concrete');
    const gunmetal = this.materials.get('gunmetal');

    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        const cacheKey = `${faction}:${effectiveRole}:${obj.material.name || obj.material.uuid}`;
        let shared = this.soldierMaterialCache.get(cacheKey);
        if (!shared) {
          const m = obj.material.clone();
          const applyToBoonie =
            m.name === 'JungleBoonieHat' &&
            effectiveRole !== 'SUPPORT' &&
            effectiveRole !== 'AIR_FORCE';
          const applyHelmetCover =
            m.name === 'PASGTOliveHelmet' && effectiveRole !== 'SQUAD_LEADER';
          if (flagTex && (m.name === 'MyanmarFlagPatch' || m.name === 'EaoFlagPatch')) {
            // Subdued, weathered fabric shoulder insignia (never glowing bright logo white)
            m.color.setHex(0xa8a69a);
            m.map = flagTex;
            m.roughness = 0.9;
            m.metalness = 0.02;
            m.envMapIntensity = 0.45;
          } else if (camo.map && (m.name.includes('CamoUniform') || applyToBoonie || applyHelmetCover)) {
            m.map = camo.map;
            m.normalMap = camo.normalMap;
            m.roughnessMap = camo.roughnessMap;
            m.aoMap = camo.aoMap;
            m.aoMapIntensity = 0.65;
            m.normalScale = new THREE.Vector2(0.85, 0.85);
            m.roughness = 0.92;
            m.metalness = 0.02;
            m.envMapIntensity = 0.52;
          } else if (warface?.map && m.name === 'HumanSkin') {
            m.color.setHex(0xffffff);
            m.map = warface.map;
            m.normalMap = warface.normalMap;
            m.roughnessMap = warface.roughnessMap;
            m.aoMap = warface.aoMap;
            m.aoMapIntensity = 0.34;
            m.normalScale = new THREE.Vector2(0.22, 0.22);
            m.roughness = 0.68;
            m.metalness = 0.01;
            m.envMapIntensity = 0.42;
          } else if (
            cordura?.normalMap &&
            (m.name.includes('Rig') || m.name.includes('Backpack') || m.name.includes('Gloves'))
          ) {
            m.normalMap = cordura.normalMap;
            m.aoMap = cordura.aoMap;
            m.aoMapIntensity = 0.55;
            m.normalScale = new THREE.Vector2(0.45, 0.45);
            m.roughness = 0.88;
            m.envMapIntensity = 0.52;
          } else if (gunmetal?.normalMap && m.name === 'RifleSteel') {
            m.normalMap = gunmetal.normalMap;
            m.aoMap = gunmetal.aoMap;
            m.normalScale = new THREE.Vector2(0.42, 0.42);
            m.envMapIntensity = 1.2;
          } else if (m.name === 'BallisticLens' || m.name === 'FPVDroneVisor') {
            m.envMapIntensity = 1.55;
          } else {
            m.envMapIntensity = 0.65;
          }
          m.needsUpdate = true;
          this.soldierMaterialCache.set(cacheKey, m);
          shared = m;
        }
        obj.material = shared;
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return cloned;
  }

  public cloneSoldierModel(faction: FactionId): THREE.Group {
    return this.cloneSoldierRoleModel(faction, 'RIFLEMAN');
  }

  public cloneWeaponModel(weaponId: WeaponId): THREE.Group {
    const cloned = this.cloneModel(`/assets/models/${weaponId}.glb`);
    const gunmetalBase = this.materials.get('gunmetal');
    const concBase = this.materials.get('concrete');
    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        const m = obj.material.clone();
        if (m.metalness > 0.5 && gunmetalBase) {
          m.normalMap = gunmetalBase.normalMap;
          m.roughnessMap = m.roughnessMap ?? gunmetalBase.roughnessMap;
          m.aoMap = gunmetalBase.aoMap;
          m.aoMapIntensity = 0.6;
          m.normalScale = new THREE.Vector2(0.45, 0.45);
          m.envMapIntensity = 1.25;
        } else if (m.name.toLowerCase().includes('optic') || m.name.toLowerCase().includes('lens')) {
          m.roughness = 0.08;
          m.metalness = 0.35;
          m.envMapIntensity = 1.75;
        } else if (concBase?.normalMap && m.metalness < 0.25) {
          m.normalMap = m.normalMap ?? concBase.normalMap;
          m.aoMap = concBase.aoMap;
          m.aoMapIntensity = 0.5;
          m.normalScale = new THREE.Vector2(0.32, 0.32);
          m.envMapIntensity = 0.72;
        }
        m.needsUpdate = true;
        obj.material = m;
      }
    });
    return cloned;
  }

  public cloneFirstPersonArms(): THREE.Group {
    return this.cloneModel('/assets/models/fp_human_arms.glb');
  }

  public createTiledMaterial(
    surface: PbrSurfaceName,
    repeatX: number,
    repeatY: number,
    tintHex?: number
  ): THREE.MeshStandardMaterial {
    const cacheKey = `${surface}:${repeatX}:${repeatY}:${tintHex ?? 'none'}`;
    const cached = this.tiledMaterialCache.get(cacheKey);
    if (cached) return cached;

    const base = this.materials.get(surface);
    if (!base) {
      const fallback = new THREE.MeshStandardMaterial({ color: tintHex ?? 0x666666 });
      this.tiledMaterialCache.set(cacheKey, fallback);
      return fallback;
    }
    const cloned = base.clone();
    if (repeatX !== 1 || repeatY !== 1) {
      if (base.map) {
        cloned.map = base.map.clone();
        cloned.map.repeat.set(repeatX, repeatY);
        cloned.map.needsUpdate = true;
      }
      if (base.normalMap) {
        cloned.normalMap = base.normalMap.clone();
        cloned.normalMap.repeat.set(repeatX, repeatY);
        cloned.normalMap.needsUpdate = true;
      }
      if (base.roughnessMap) {
        cloned.roughnessMap = base.roughnessMap.clone();
        cloned.roughnessMap.repeat.set(repeatX, repeatY);
        cloned.roughnessMap.needsUpdate = true;
      }
      if (base.aoMap) {
        cloned.aoMap = base.aoMap.clone();
        cloned.aoMap.channel = 0;
        cloned.aoMap.repeat.set(repeatX, repeatY);
        cloned.aoMap.needsUpdate = true;
      }
    }
    if (tintHex !== undefined) {
      cloned.color.setHex(tintHex);
    }
    this.tiledMaterialCache.set(cacheKey, cloned);
    return cloned;
  }

  public buildEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(28, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x5d7d96, side: THREE.BackSide })
    );
    const horizonRing = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 24, 9, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x9ab0a5, side: THREE.BackSide })
    );
    horizonRing.position.y = 2;
    const sunCard = new THREE.Mesh(
      new THREE.CircleGeometry(4.5, 20),
      new THREE.MeshBasicMaterial({ color: 0xffe4b3, side: THREE.DoubleSide })
    );
    sunCard.position.set(11, 11, -13);
    sunCard.lookAt(0, 0, 0);

    const canopyBounce = new THREE.Mesh(
      new THREE.CylinderGeometry(20, 20, 7, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x263d20, side: THREE.BackSide })
    );
    canopyBounce.position.y = -2.2;

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(52, 52),
      new THREE.MeshBasicMaterial({ color: 0x35291e })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -5;

    envScene.add(sky, horizonRing, sunCard, canopyBounce, ground);
    const rt = pmrem.fromScene(envScene, 0.045);
    pmrem.dispose();
    return rt.texture;
  }
}
