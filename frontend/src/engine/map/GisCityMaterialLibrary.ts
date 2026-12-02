import * as THREE from 'three';
import type { AssetRegistry } from '../renderer/AssetRegistry';

interface FacadeTextureBundle {
  readonly albedo: THREE.CanvasTexture;
  readonly bump: THREE.CanvasTexture;
  readonly roughness: THREE.CanvasTexture;
}

/**
 * Dedicated Eastern Bago Tropical Water Shader (Rivers, Historic Moat & Lakes).
 * Unlike the dense-jungle shader, this shader has ZERO custom vertex-attribute dependencies
 * (works on streamed GLB river meshes AND triangulated 3D lake polygons), uses Bago's
 * daylight fog density (0.00048), dual animated wave ripples, Schlick Fresnel sky reflection,
 * sunlit specular sparkle, and subtle shoreline foam shimmer.
 */
export function createBagoWaterShaderMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uDeepColor: { value: new THREE.Color(0x0b4c5e) },
      uShallowColor: { value: new THREE.Color(0x1f8791) },
      uSkyColor: { value: new THREE.Color(0xaed8f2) },
      uFoamColor: { value: new THREE.Color(0xdcf5f8) },
      uFogColor: { value: new THREE.Color(0xc2d5df) },
      uFogDensity: { value: 0.00048 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveHeight;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        // Subtle animated vertical swell so rivers & lakes visibly breathe
        float swell =
          sin(worldPos.x * 0.22 + uTime * 1.45) * 0.045 +
          cos(worldPos.z * 0.26 - uTime * 1.15) * 0.038 +
          sin((worldPos.x + worldPos.z) * 0.45 + uTime * 2.1) * 0.018;
        worldPos.y += swell;
        vWorldPos = worldPos.xyz;
        vWaveHeight = swell;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uFoamColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vWaveHeight;

      float waveNoise(vec2 p) {
        return sin(p.x) * cos(p.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;

        // Multi-directional capillary ripples (cross-propagating lake & river waves)
        float w1 = sin(p.x * 0.34 + uTime * 1.75) * cos(p.y * 0.29 - uTime * 1.35);
        float w2 = sin((p.x * 0.62 - p.y * 0.48) + uTime * 2.4) * 0.55;
        float w3 = cos((p.x * 1.25 + p.y * 1.15) - uTime * 3.1) * 0.28;
        float w4 = waveNoise(p * 0.18 + vec2(uTime * 0.4, -uTime * 0.35)) * 0.4;

        // Analytical surface normal perturbation
        vec3 n = normalize(vec3(
          (w1 * 0.18 + w2 * 0.14 + w3 * 0.09),
          1.0,
          (w2 * 0.16 - w1 * 0.14 + w4 * 0.12)
        ));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(n, viewDir), 0.0, 1.0);

        // Schlick Fresnel sky reflection
        float fresnel = 0.06 + 0.94 * pow(1.0 - ndotv, 3.6);

        // Tropical emerald-teal depth variation across the basin
        float basinVar = clamp(0.5 + 0.35 * sin(p.x * 0.045) * cos(p.y * 0.045) + vWaveHeight * 4.5, 0.0, 1.0);
        vec3 waterBody = mix(uDeepColor, uShallowColor, basinVar);

        // Diffuse sunlight wrap + bright reflected sky
        float ndotl = clamp(dot(n, uSunDir), 0.2, 1.0);
        vec3 col = mix(waterBody * (0.72 + 0.38 * ndotl), uSkyColor, fresnel * 0.68);

        // Crisp sunlit specular glints dancing on ripples
        vec3 halfVec = normalize(uSunDir + viewDir);
        float specTight = pow(max(dot(n, halfVec), 0.0), 140.0) * 1.15;
        float specBroad = pow(max(dot(n, halfVec), 0.0), 22.0) * 0.22;
        col += vec3(1.0, 0.96, 0.86) * (specTight + specBroad);

        // Subtle sunlit foam crests on ripple peaks
        float foamMask = smoothstep(0.62, 0.95, (w1 + w2) * 0.55 + 0.32);
        col = mix(col, uFoamColor, foamMask * 0.22);

        // Exponential squared atmospheric fog matched to Eastern Bago sky (0.00048)
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 0.91);
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.name = 'BagoRiverWater';
  mat.userData.sharedCached = true;
  return mat;
}

/**
 * Generates 1024×1024 HD PBR Myanmar Architecture Facade Maps:
 * - Stucco trowel grain + tropical monsoon weathering + floor cornice moldings + pilasters
 * - Burmese teak shuttered windows with reflective sky-glinting glass & wrought-iron security bars
 * - Concrete tropical sun-breaker rain hoods + ornamental balconies
 * - Split-AC condenser units + ground-floor striped shophouse awning accent
 */
function createMyanmarFacadeTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;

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

  // 1. Bright neutral lime-stucco base (multiplied cleanly by per-building vertex color)
  aCtx.fillStyle = '#ece8df';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc'; // matte lime stucco (~0.86 roughness)
  rCtx.fillRect(0, 0, size, size);

  // Fine plaster trowel texture + subtle tropical damp/monsoon grain
  let seed = 1337;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 12000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 216 + Math.floor(rand() * 34);
    aCtx.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
    aCtx.fillRect(x, y, 4, 4);
    const bv = 114 + Math.floor(rand() * 28);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 3, 3);
  }

  // Subtle horizontal masonry plaster joint courses
  aCtx.fillStyle = 'rgba(95, 86, 74, 0.07)';
  bCtx.fillStyle = '#727272';
  for (let y = 64; y < size - 64; y += 64) {
    aCtx.fillRect(0, y, size, 2);
    bCtx.fillRect(0, y, size, 2);
  }

  // Molded horizontal floor-slab cornice & frieze trim at top & bottom of each story
  aCtx.fillStyle = '#d6cfc2';
  aCtx.fillRect(0, 0, size, 40);
  aCtx.fillStyle = '#bfb6a5';
  aCtx.fillRect(0, 40, size, 12);
  aCtx.fillStyle = 'rgba(42, 36, 30, 0.24)';
  aCtx.fillRect(0, 52, size, 10);

  aCtx.fillStyle = '#cec6b8';
  aCtx.fillRect(0, size - 48, size, 48);
  aCtx.fillStyle = '#b4ab9c';
  aCtx.fillRect(0, size - 56, size, 8);

  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, size, 46);
  bCtx.fillRect(0, size - 52, size, 52);

  // Architectural vertical corner & center-bay fluted pilasters
  for (const px of [0, 496, 996]) {
    const pw = 28;
    aCtx.fillStyle = '#dfd9cc';
    aCtx.fillRect(px, 0, pw, size);
    aCtx.fillStyle = '#c7bfb0';
    aCtx.fillRect(px + 6, 48, 4, size - 104);
    aCtx.fillRect(px + 18, 48, 4, size - 104);
    bCtx.fillStyle = '#b4b4b4';
    bCtx.fillRect(px, 0, pw, size);
  }

  // 2. Two Detailed Myanmar Shuttered Windows + Balconies per Story Tile
  const windowCenters = [256, 768];
  for (let wIdx = 0; wIdx < windowCenters.length; wIdx++) {
    const cx = windowCenters[wIdx];
    const wx = cx - 126;
    const wy = 204;
    const ww = 252;
    const wh = 384;

    // Monsoon rain-stain weathering beneath sill
    const rainGrad = aCtx.createLinearGradient(0, wy + wh + 24, 0, wy + wh + 180);
    rainGrad.addColorStop(0, 'rgba(62, 55, 44, 0.26)');
    rainGrad.addColorStop(1, 'rgba(62, 55, 44, 0.0)');
    aCtx.fillStyle = rainGrad;
    aCtx.fillRect(wx - 14, wy + wh + 24, ww + 28, 156);

    // Concrete tropical sun-breaker / sloped rain hood above window
    aCtx.fillStyle = '#cdc6b8';
    aCtx.fillRect(wx - 34, wy - 44, ww + 68, 34);
    aCtx.fillStyle = '#9b9385';
    aCtx.fillRect(wx - 34, wy - 10, ww + 68, 14);
    aCtx.fillStyle = 'rgba(28, 24, 20, 0.32)';
    aCtx.fillRect(wx - 30, wy + 4, ww + 60, 14);
    bCtx.fillStyle = '#eeeeee';
    bCtx.fillRect(wx - 34, wy - 44, ww + 68, 36);

    // Deep recessed outer masonry reveal
    aCtx.fillStyle = '#3b322a';
    aCtx.fillRect(wx - 12, wy - 4, ww + 24, wh + 14);
    bCtx.fillStyle = '#2e2e2e';
    bCtx.fillRect(wx, wy, ww, wh);

    // Rich carved Burmese teak outer frame
    aCtx.fillStyle = '#5f3d23';
    aCtx.fillRect(wx, wy, ww, wh);
    aCtx.strokeStyle = '#7c5332';
    aCtx.lineWidth = 4;
    aCtx.strokeRect(wx + 4, wy + 4, ww - 8, wh - 8);

    // Sky-reflecting recessed glass panes (glossy roughness 0.14 for realistic sunlight glint)
    const gGrad = aCtx.createLinearGradient(wx, wy, wx + ww * 0.25, wy + wh);
    gGrad.addColorStop(0, '#36586e');
    gGrad.addColorStop(0.45, '#1e3545');
    gGrad.addColorStop(1, '#101d28');
    aCtx.fillStyle = gGrad;
    aCtx.fillRect(wx + 22, wy + 22, ww - 44, wh - 44);

    // Subtle warm interior curtains / warm indoor depth hint in lower third
    aCtx.fillStyle = 'rgba(235, 190, 128, 0.08)';
    aCtx.fillRect(wx + 24, wy + wh * 0.56, ww - 48, wh * 0.36);

    rCtx.fillStyle = '#242424'; // glossy glass panes
    rCtx.fillRect(wx + 22, wy + 22, ww - 44, wh - 44);

    // Crisp diagonal sky glare reflection across glass panes
    aCtx.fillStyle = 'rgba(196, 228, 248, 0.20)';
    aCtx.beginPath();
    aCtx.moveTo(wx + 26, wy + 26);
    aCtx.lineTo(wx + 158, wy + 26);
    aCtx.lineTo(wx + 26, wy + 194);
    aCtx.closePath();
    aCtx.fill();

    aCtx.fillStyle = 'rgba(210, 236, 250, 0.10)';
    aCtx.beginPath();
    aCtx.moveTo(wx + 188, wy + 26);
    aCtx.lineTo(wx + 226, wy + 26);
    aCtx.lineTo(wx + 26, wy + 278);
    aCtx.lineTo(wx + 26, wy + 236);
    aCtx.closePath();
    aCtx.fill();

    // Decorative wrought-iron Burmese security grille bars inside window
    aCtx.fillStyle = 'rgba(22, 26, 30, 0.65)';
    for (let gx = wx + 56; gx < wx + ww - 40; gx += 34) {
      aCtx.fillRect(gx, wy + 22, 4, wh - 44);
    }

    // Carved Burmese teak mullions & transom bars
    aCtx.fillStyle = '#6f4a2b';
    aCtx.fillRect(cx - 8, wy + 18, 16, wh - 36);
    aCtx.fillRect(wx + 18, wy + 118, ww - 36, 13);
    aCtx.fillRect(wx + 18, wy + 248, ww - 36, 13);
    bCtx.fillStyle = '#9c9c9c';
    bCtx.fillRect(cx - 8, wy + 18, 16, wh - 36);
    bCtx.fillRect(wx + 18, wy + 118, ww - 36, 13);
    bCtx.fillRect(wx + 18, wy + 248, ww - 36, 13);

    // Open louvered Burmese teak side shutters with individual slats
    for (const sx of [wx - 58, wx + ww + 8]) {
      aCtx.fillStyle = '#4f3a29';
      aCtx.fillRect(sx, wy + 4, 50, wh - 8);
      aCtx.strokeStyle = '#6b4f39';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(sx + 2, wy + 6, 46, wh - 12);
      bCtx.fillStyle = '#b4b4b4';
      bCtx.fillRect(sx, wy + 4, 50, wh - 8);
      for (let ly = wy + 18; ly < wy + wh - 18; ly += 18) {
        aCtx.fillStyle = '#332418';
        aCtx.fillRect(sx + 7, ly, 36, 6);
        aCtx.fillStyle = '#684e38';
        aCtx.fillRect(sx + 7, ly + 6, 36, 3);
        bCtx.fillStyle = '#666666';
        bCtx.fillRect(sx + 7, ly, 36, 6);
      }
    }

    // Molded concrete sill
    aCtx.fillStyle = '#d0c8ba';
    aCtx.fillRect(wx - 24, wy + wh, ww + 48, 24);
    aCtx.fillStyle = '#a59d8f';
    aCtx.fillRect(wx - 24, wy + wh + 20, ww + 48, 6);
    bCtx.fillStyle = '#e2e2e2';
    bCtx.fillRect(wx - 24, wy + wh, ww + 48, 24);

    // Decorative wrought-iron Myanmar balcony railing beneath window
    const balY = wy + wh + 26;
    const balH = 98;
    aCtx.fillStyle = '#2b3238';
    aCtx.fillRect(wx - 22, balY, ww + 44, 8);
    aCtx.fillRect(wx - 22, balY + balH - 8, ww + 44, 8);
    for (let bx = wx - 16; bx <= wx + ww + 16; bx += 22) {
      aCtx.fillRect(bx, balY + 8, 5, balH - 16);
    }
    bCtx.fillStyle = '#c0c0c0';
    bCtx.fillRect(wx - 22, balY, ww + 44, 8);
    bCtx.fillRect(wx - 22, balY + balH - 8, ww + 44, 8);
    rCtx.fillStyle = '#505050';
    rCtx.fillRect(wx - 22, balY, ww + 44, 8);

    // Split-AC exterior condenser unit mounted beside second window (authentic Bago urban detail!)
    if (wIdx === 1) {
      const acX = wx + ww + 64;
      const acY = wy + wh - 96;
      aCtx.fillStyle = '#d8d5ce';
      aCtx.fillRect(acX, acY, 74, 54);
      aCtx.strokeStyle = '#928f88';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(acX, acY, 74, 54);
      // Fan grille circle
      aCtx.fillStyle = '#383d42';
      aCtx.beginPath();
      aCtx.arc(acX + 26, acY + 27, 18, 0, Math.PI * 2);
      aCtx.fill();
      aCtx.strokeStyle = '#72787e';
      aCtx.lineWidth = 2;
      aCtx.beginPath();
      aCtx.arc(acX + 26, acY + 27, 11, 0, Math.PI * 2);
      aCtx.stroke();
      // Right louver slats
      aCtx.fillStyle = '#62666b';
      for (let sy = acY + 10; sy < acY + 46; sy += 7) {
        aCtx.fillRect(acX + 50, sy, 18, 3);
      }
      bCtx.fillStyle = '#e6e6e6';
      bCtx.fillRect(acX, acY, 74, 54);
    }
  }

  // 3. Decorative ground-floor ventilation band & subtle striped shophouse awning valance
  const bandY = size - 166;
  aCtx.fillStyle = 'rgba(72, 64, 54, 0.16)';
  aCtx.fillRect(0, bandY, size, 110);
  // Subtle alternating awning valance stripe band along bottom cornice
  for (let ax = 36; ax < size - 36; ax += 48) {
    aCtx.fillStyle = (Math.floor(ax / 48) % 2 === 0)
      ? 'rgba(148, 56, 42, 0.24)'
      : 'rgba(235, 228, 212, 0.28)';
    aCtx.fillRect(ax, size - 120, 48, 32);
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
 * Generates 512×512 HD PBR Corrugated Galvanized Zinc & Burmese Clay-Tile Roof Maps.
 */
function createMyanmarRoofTextures(): FacadeTextureBundle | null {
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

  aCtx.fillStyle = '#e0dcd4';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, size, size);

  // Crisp corrugated zinc / terracotta tile ribs with specular crest contrast
  for (let x = 0; x < size; x += 16) {
    aCtx.fillStyle = '#f5f1e9';
    aCtx.fillRect(x, 0, 6, size);
    aCtx.fillStyle = '#c8c2b7';
    aCtx.fillRect(x + 6, 0, 3, size);
    aCtx.fillStyle = '#9c968b';
    aCtx.fillRect(x + 9, 0, 5, size);
    aCtx.fillStyle = '#c4beb3';
    aCtx.fillRect(x + 14, 0, 2, size);

    bCtx.fillStyle = '#e8e8e8';
    bCtx.fillRect(x, 0, 6, size);
    bCtx.fillStyle = '#323232';
    bCtx.fillRect(x + 9, 0, 5, size);

    // Glossy sunlit crests, rougher weathered valleys
    rCtx.fillStyle = '#6c6c6c';
    rCtx.fillRect(x, 0, 6, size);
    rCtx.fillStyle = '#d8d8d8';
    rCtx.fillRect(x + 9, 0, 5, size);
  }

  // Overlapping horizontal sheet / tile lap seams + subtle monsoon weathering
  for (let y = 0; y < size; y += 64) {
    aCtx.fillStyle = 'rgba(38, 32, 26, 0.36)';
    aCtx.fillRect(0, y, size, 5);
    aCtx.fillStyle = 'rgba(255, 250, 240, 0.25)';
    aCtx.fillRect(0, y + 5, size, 2);
    bCtx.fillStyle = '#222222';
    bCtx.fillRect(0, y, size, 5);
  }

  // Subtle tropical patina speckles
  let seed = 4242;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(92, 74, 52, 0.14)' : 'rgba(65, 78, 56, 0.12)';
    aCtx.fillRect(x, y, 4, 8);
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
  private readonly waterShaderMat: THREE.ShaderMaterial;
  private readonly lakeBankMat: THREE.MeshStandardMaterial;

  public constructor(assets?: AssetRegistry | null) {
    this.waterShaderMat = createBagoWaterShaderMaterial();
    this.waterShaderMat.userData.sharedCached = true;
    this.sharedMaterials.set('BagoRiverWater', this.waterShaderMat);

    // Masonry / stone lake embankment material for Bago's Historic Moat, Lake Pyar Kan & Okktha Lake
    this.lakeBankMat = new THREE.MeshStandardMaterial({
      color: 0x8e8778,
      roughness: 0.9,
      metalness: 0.04,
    });
    this.lakeBankMat.userData.sharedCached = true;
    this.sharedMaterials.set('BagoLakeEmbankment', this.lakeBankMat);

    // 1. Myanmar Home & Shophouse HD 1024×1024 PBR Facade Material (vertex-colored per building)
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
            bumpScale: 0.22,
            roughnessMap: facadeTex.roughness,
          }
        : {}),
      roughness: 0.84,
      metalness: 0.08,
    });
    wallMat.userData.sharedCached = true;
    this.sharedMaterials.set('BagoWallStucco', wallMat);

    // 2. Myanmar HD 512×512 Corrugated Zinc & Clay Tile Roof Material (vertex-colored per building)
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
            bumpScale: 0.22,
            roughnessMap: roofTex.roughness,
          }
        : {}),
      roughness: 0.62,
      metalness: 0.26,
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

  public getWaterMaterial(): THREE.ShaderMaterial {
    return this.waterShaderMat;
  }

  public getLakeBankMaterial(): THREE.MeshStandardMaterial {
    return this.lakeBankMat;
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
    if (this.waterShaderMat.uniforms.uTime) {
      this.waterShaderMat.uniforms.uTime.value = elapsedSec;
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
