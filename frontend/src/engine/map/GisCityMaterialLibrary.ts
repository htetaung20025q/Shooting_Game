import * as THREE from 'three';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import { createJungleRiverMaterial } from '../renderer/Shaders';

interface FacadeTextureBundle {
  readonly albedo: THREE.CanvasTexture;
  readonly bump: THREE.CanvasTexture;
  readonly roughness: THREE.CanvasTexture;
}

function createMyanmarFacadeTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 512;

  const albCanvas = document.createElement('canvas');
  albCanvas.width = size;
  albCanvas.height = size;
  const aCtx = albCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (!aCtx || !bCtx || !rCtx) return null;

  // 1. Neutral bright stucco base (multiplied by per-building vertex color for rich Myanmar variety!)
  aCtx.fillStyle = '#e8e4dc';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc'; // matte plaster (roughness ~0.86)
  rCtx.fillRect(0, 0, size, size);

  // Subtle plaster trowel grain + tropical monsoon weathering streaks
  let seed = 1337;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 212 + Math.floor(rand() * 34);
    aCtx.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
    aCtx.fillRect(x, y, 3, 3);
    const bv = 116 + Math.floor(rand() * 24);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // Horizontal floor slab molding / cornice trim at top & bottom of each story
  aCtx.fillStyle = '#cfc7ba';
  aCtx.fillRect(0, 0, size, 20);
  aCtx.fillRect(0, size - 24, size, 24);
  aCtx.fillStyle = '#b4aa9a';
  aCtx.fillRect(0, 20, size, 6);
  bCtx.fillStyle = '#b8b8b8';
  bCtx.fillRect(0, 0, size, 22);
  bCtx.fillRect(0, size - 24, size, 24);

  // Vertical architectural corner/bay pilasters
  for (const px of [0, 248, 502]) {
    aCtx.fillStyle = '#dad4c8';
    aCtx.fillRect(px, 0, 12, size);
    bCtx.fillStyle = '#a0a0a0';
    bCtx.fillRect(px, 0, 12, size);
  }

  // 2. Two Authentic Myanmar Shuttered Windows per tile (with lintel rain-hood, teak frame, glass mullions & sill)
  const windowCenters = [128, 384];
  for (const cx of windowCenters) {
    const wx = cx - 64;
    const wy = 104;
    const ww = 128;
    const wh = 196;

    // Subtle rain-stain weathering below sill
    const grad = aCtx.createLinearGradient(0, wy + wh, 0, wy + wh + 74);
    grad.addColorStop(0, 'rgba(72, 64, 52, 0.24)');
    grad.addColorStop(1, 'rgba(72, 64, 52, 0.0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(wx - 6, wy + wh, ww + 12, 74);

    // Concrete tropical sun-breaker / rain hood above window
    aCtx.fillStyle = '#c4bdb0';
    aCtx.fillRect(wx - 16, wy - 20, ww + 32, 18);
    aCtx.fillStyle = '#8b8377';
    aCtx.fillRect(wx - 16, wy - 4, ww + 32, 6);
    bCtx.fillStyle = '#e0e0e0';
    bCtx.fillRect(wx - 16, wy - 20, ww + 32, 18);

    // Outer recessed shadow box
    aCtx.fillStyle = '#3d342c';
    aCtx.fillRect(wx - 6, wy - 2, ww + 12, wh + 8);
    bCtx.fillStyle = '#363636';
    bCtx.fillRect(wx, wy, ww, wh);

    // Burmese teak wood outer window frame
    aCtx.fillStyle = '#5c3c24';
    aCtx.fillRect(wx, wy, ww, wh);

    // Recessed reflective window glass panes (sky-tinted dark interior glass)
    const gGrad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
    gGrad.addColorStop(0, '#2a4152');
    gGrad.addColorStop(0.55, '#192a36');
    gGrad.addColorStop(1, '#101b24');
    aCtx.fillStyle = gGrad;
    aCtx.fillRect(wx + 12, wy + 12, ww - 24, wh - 24);
    // Low roughness on glass panes so sunlight glints crisply!
    rCtx.fillStyle = '#303030';
    rCtx.fillRect(wx + 12, wy + 12, ww - 24, wh - 24);

    // Subtle glass reflection highlight diagonal
    aCtx.fillStyle = 'rgba(180, 215, 235, 0.16)';
    aCtx.beginPath();
    aCtx.moveTo(wx + 14, wy + 14);
    aCtx.lineTo(wx + 76, wy + 14);
    aCtx.lineTo(wx + 14, wy + 96);
    aCtx.closePath();
    aCtx.fill();

    // Teak wooden mullions & decorative iron security bars
    aCtx.fillStyle = '#6c492c';
    aCtx.fillRect(cx - 4, wy + 10, 8, wh - 20);
    aCtx.fillRect(wx + 10, wy + 72, ww - 20, 7);
    aCtx.fillRect(wx + 10, wy + 132, ww - 20, 7);

    // Open louvered side shutters (Burmese teak/olive timber)
    for (const sx of [wx - 28, wx + ww + 4]) {
      aCtx.fillStyle = '#4e3c2c';
      aCtx.fillRect(sx, wy + 2, 24, wh - 4);
      bCtx.fillStyle = '#a8a8a8';
      bCtx.fillRect(sx, wy + 2, 24, wh - 4);
      aCtx.fillStyle = '#35281d';
      for (let ly = wy + 12; ly < wy + wh - 10; ly += 14) {
        aCtx.fillRect(sx + 3, ly, 18, 4);
      }
    }

    // Concrete window sill & decorative balcony rail below
    aCtx.fillStyle = '#c8c1b4';
    aCtx.fillRect(wx - 12, wy + wh, ww + 24, 14);
    bCtx.fillStyle = '#d4d4d4';
    bCtx.fillRect(wx - 12, wy + wh, ww + 24, 14);
  }

  // Subtle decorative horizontal ventilation louvers / ground-plinth band
  aCtx.fillStyle = 'rgba(85, 76, 65, 0.18)';
  aCtx.fillRect(0, size - 78, size, 54);

  const mkTex = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedo: mkTex(albCanvas, true),
    bump: mkTex(bumpCanvas, false),
    roughness: mkTex(roughCanvas, false),
  };
}

function createMyanmarRoofTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 256;

  const albCanvas = document.createElement('canvas');
  albCanvas.width = size;
  albCanvas.height = size;
  const aCtx = albCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (!aCtx || !bCtx || !rCtx) return null;

  aCtx.fillStyle = '#dedad2';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, size, size);

  // Corrugated zinc / clay tile ribs
  for (let x = 0; x < size; x += 12) {
    aCtx.fillStyle = '#f2eee6';
    aCtx.fillRect(x, 0, 5, size);
    aCtx.fillStyle = '#a8a298';
    aCtx.fillRect(x + 6, 0, 5, size);
    bCtx.fillStyle = '#dcdcdc';
    bCtx.fillRect(x, 0, 5, size);
    bCtx.fillStyle = '#3c3c3c';
    bCtx.fillRect(x + 6, 0, 5, size);
  }
  // Overlapping horizontal sheet/tile joints
  for (let y = 0; y < size; y += 42) {
    aCtx.fillStyle = 'rgba(40, 34, 28, 0.34)';
    aCtx.fillRect(0, y, size, 4);
    bCtx.fillStyle = '#282828';
    bCtx.fillRect(0, y, size, 4);
  }

  const mkTex = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedo: mkTex(albCanvas, true),
    bump: mkTex(bumpCanvas, false),
    roughness: mkTex(roughCanvas, false),
  };
}

/**
 * Shared PBR Material Library for manifest-streamed GIS City Maps (`bago_east`, etc.).
 * Allocates textures & shaders ONCE per map lifecycle and tags all shared materials with
 * `userData.sharedCached = true` so chunk unloaders never double-dispose shared GPU resources.
 */
export class GisCityMaterialLibrary {
  private readonly sharedMaterials = new Map<string, THREE.Material>();
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly riverShaderMat: THREE.ShaderMaterial;

  public constructor(assets?: AssetRegistry | null) {
    this.riverShaderMat = createJungleRiverMaterial();
    this.riverShaderMat.userData.sharedCached = true;
    this.sharedMaterials.set('BagoRiverWater', this.riverShaderMat);

    // 1. Myanmar Home & Shophouse PBR Facade Material (vertex-colored per building)
    const facadeTex = createMyanmarFacadeTextures();
    if (facadeTex) {
      this.ownedTextures.push(facadeTex.albedo, facadeTex.bump, facadeTex.roughness);
    }
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      ...(facadeTex
        ? {
            map: facadeTex.albedo,
            bumpMap: facadeTex.bump,
            bumpScale: 0.14,
            roughnessMap: facadeTex.roughness,
          }
        : {}),
      roughness: 0.86,
      metalness: 0.06,
    });
    wallMat.userData.sharedCached = true;
    this.sharedMaterials.set('BagoWallStucco', wallMat);

    // 2. Myanmar Corrugated Zinc & Clay Tile Roof Material (vertex-colored per building)
    const roofTex = createMyanmarRoofTextures();
    if (roofTex) {
      this.ownedTextures.push(roofTex.albedo, roofTex.bump, roofTex.roughness);
    }
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      ...(roofTex
        ? {
            map: roofTex.albedo,
            bumpMap: roofTex.bump,
            bumpScale: 0.16,
            roughnessMap: roofTex.roughness,
          }
        : {}),
      roughness: 0.68,
      metalness: 0.22,
    });
    roofMat.userData.sharedCached = true;
    this.sharedMaterials.set('BagoRoofMaterial', roofMat);

    // 3. Terrain Ground & Roads hooked directly into AssetRegistry PBR maps
    if (assets) {
      const terrainMat = assets.createTiledMaterial('forest_floor', 1, 1).clone();
      terrainMat.vertexColors = true;
      terrainMat.color.setHex(0xffffff);
      terrainMat.roughness = 0.92;
      terrainMat.metalness = 0.02;
      terrainMat.normalScale.set(1.25, 1.25);
      terrainMat.userData.sharedCached = true;
      this.sharedMaterials.set('BagoTerrainGround', terrainMat);

      const arterialMat = assets.createTiledMaterial('asphalt', 1, 1, 0x56595e).clone();
      arterialMat.roughness = 0.84;
      arterialMat.userData.sharedCached = true;
      this.sharedMaterials.set('AsphaltArterial', arterialMat);

      const resRoadMat = assets.createTiledMaterial('asphalt', 1, 1, 0x74767a).clone();
      resRoadMat.roughness = 0.88;
      resRoadMat.userData.sharedCached = true;
      this.sharedMaterials.set('AsphaltResidential', resRoadMat);

      const lateriteMat = assets.createTiledMaterial('laterite', 1, 1, 0xb88f70).clone();
      lateriteMat.roughness = 0.94;
      lateriteMat.userData.sharedCached = true;
      this.sharedMaterials.set('LateriteTrack', lateriteMat);

      const sidewalkMat = assets.createTiledMaterial('concrete', 1, 1, 0xc2beb4).clone();
      sidewalkMat.roughness = 0.84;
      sidewalkMat.userData.sharedCached = true;
      this.sharedMaterials.set('SidewalkConcrete', sidewalkMat);

      const bridgeMat = assets.createTiledMaterial('concrete', 1, 1, 0xb2afa7).clone();
      bridgeMat.roughness = 0.8;
      bridgeMat.userData.sharedCached = true;
      this.sharedMaterials.set('BridgeConcrete', bridgeMat);

      const brickPlinthMat = assets.createTiledMaterial('brick', 1, 1, 0xaa634d).clone();
      brickPlinthMat.roughness = 0.86;
      brickPlinthMat.userData.sharedCached = true;
      this.sharedMaterials.set('MyanmarBrickPlinth', brickPlinthMat);

      const teakMat = assets.createTiledMaterial('timber', 1, 1, 0x9c2c22).clone();
      teakMat.roughness = 0.72;
      teakMat.userData.sharedCached = true;
      this.sharedMaterials.set('RoyalCrimsonTeak', teakMat);
    }
  }

  public enhanceObjectMaterials(root: THREE.Object3D): void {
    root.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const orig = child.material;
      if (Array.isArray(orig)) {
        child.material = orig.map((m) => this.resolveMaterial(m));
      } else if (orig) {
        child.material = this.resolveMaterial(orig);
      }
    });
  }

  private resolveMaterial(orig: THREE.Material): THREE.Material {
    const replacement = this.sharedMaterials.get(orig.name);
    if (replacement) {
      orig.dispose();
      return replacement;
    }
    return orig;
  }

  public update(elapsedSec: number): void {
    if (this.riverShaderMat.uniforms.uTime) {
      this.riverShaderMat.uniforms.uTime.value = elapsedSec;
    }
  }

  public getMaterialCount(): number {
    return this.sharedMaterials.size;
  }

  public dispose(): void {
    for (const mat of this.sharedMaterials.values()) {
      mat.dispose();
    }
    this.sharedMaterials.clear();
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;
  }
}
