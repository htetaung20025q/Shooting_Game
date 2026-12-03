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

function finalizeFacadeBundle(
  albCanvas: HTMLCanvasElement,
  bumpCanvas: HTMLCanvasElement,
  roughCanvas: HTMLCanvasElement
): FacadeTextureBundle {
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
 * Style 1: Myanmar Urban Shophouse (မြေညီဆိုင်ခန်း + တိုက်ခန်း)
 * Ground-floor galvanized rolling steel shutters, vibrant shopfront fascia stripe,
 * upper wrought-iron balcony window bays & split-AC condenser.
 */
function createShophouseFacadeTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const albCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albCanvas.height = bumpCanvas.height = roughCanvas.height = size;
  const a = albCanvas.getContext('2d');
  const b = bumpCanvas.getContext('2d');
  const r = roughCanvas.getContext('2d');
  if (!a || !b || !r) return null;

  // Warm cream plaster base
  a.fillStyle = '#ece4d3';
  a.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  r.fillStyle = '#d6d6d6';
  r.fillRect(0, 0, size, size);

  // Molded cornice & vertical shophouse bay pillars
  a.fillStyle = '#d4cab6';
  a.fillRect(0, 0, size, 44);
  b.fillStyle = '#c8c8c8';
  b.fillRect(0, 0, size, 44);
  for (const px of [0, 494, 994]) {
    a.fillStyle = '#dbd2bf';
    a.fillRect(px, 0, 30, size);
    b.fillStyle = '#bababa';
    b.fillRect(px, 0, 30, size);
  }

  // Clean architectural shophouse header lintel + subtle awning valance (real unique 3D shop signboards mount separately!)
  a.fillStyle = '#c8beaa';
  a.fillRect(30, 48, size - 60, 74);
  a.fillStyle = '#9e9584';
  a.fillRect(30, 122, size - 60, 14);
  // Subtle alternating tropical shop canopy trim beneath lintel
  for (let ax = 36; ax < size - 36; ax += 48) {
    a.fillStyle = (Math.floor(ax / 48) % 2 === 0) ? '#2f5d47' : '#d8d0be';
    a.fillRect(ax, 136, 48, 22);
  }
  b.fillStyle = '#d4d4d4';
  b.fillRect(30, 48, size - 60, 88);
  r.fillStyle = '#b4b4b4';
  r.fillRect(30, 48, size - 60, 88);

  // Two ground-floor Myanmar shopfront bays: left = glass storefront showcase, right = galvanized rolling shutter
  for (let bIdx = 0; bIdx < 2; bIdx++) {
    const bx = bIdx === 0 ? 54 : 548;
    const bw = 420;
    // Aluminum / steel storefront frame
    a.fillStyle = '#334155';
    a.fillRect(bx - 10, 174, bw + 20, 818);
    // Transom skylight glass above doorway
    a.fillStyle = '#1e3a4c';
    a.fillRect(bx, 184, bw, 96);
    r.fillStyle = '#242424';
    r.fillRect(bx, 184, bw, 96);

    if (bIdx === 0) {
      // Open glass-front Myanmar shop showcase with warm interior depth & wooden counter base
      const gGrad = a.createLinearGradient(bx, 294, bx + bw * 0.3, 860);
      gGrad.addColorStop(0, '#36586e');
      gGrad.addColorStop(0.55, '#1b3140');
      gGrad.addColorStop(1, '#2a241d');
      a.fillStyle = gGrad;
      a.fillRect(bx, 294, bw, 560);
      r.fillStyle = '#1e1e1e';
      r.fillRect(bx, 294, bw, 560);
      // Warm interior shelf / light hint
      a.fillStyle = 'rgba(245, 206, 138, 0.16)';
      a.fillRect(bx + 24, 520, bw - 48, 280);
      // Aluminum sliding door mullions
      a.fillStyle = '#475569';
      a.fillRect(bx + bw * 0.5 - 6, 294, 12, 560);
      a.fillRect(bx, 580, bw, 10);
      // Tiled lower storefront kick-wall
      a.fillStyle = '#9e978b';
      a.fillRect(bx, 854, bw, 128);
    } else {
      // Galvanized rolling steel shutter door
      a.fillStyle = '#7c8691';
      a.fillRect(bx, 294, bw, 688);
      r.fillStyle = '#6e6e6e';
      r.fillRect(bx, 294, bw, 688);
      for (let sy = 304; sy < 972; sy += 20) {
        a.fillStyle = '#96a0ab';
        a.fillRect(bx + 4, sy, bw - 8, 8);
        a.fillStyle = '#4c555f';
        a.fillRect(bx + 4, sy + 12, bw - 8, 4);
        b.fillStyle = '#d4d4d4';
        b.fillRect(bx + 4, sy, bw - 8, 8);
        b.fillStyle = '#3a3a3a';
        b.fillRect(bx + 4, sy + 12, bw - 8, 4);
      }
      a.fillStyle = '#1f2937';
      a.fillRect(bx + bw * 0.5 - 38, 860, 76, 18);
    }
  }

  return finalizeFacadeBundle(albCanvas, bumpCanvas, roughCanvas);
}

/**
 * Style 2: Traditional Myanmar Burmese Teak & Timber Home (မြန်မာသစ်သား/ပျဉ်ထောင်အိမ်)
 * Horizontal lap-joint teak planks, dark structural posts, louvered teak windows & carved fretwork eaves.
 */
function createTimberHouseFacadeTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const albCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albCanvas.height = bumpCanvas.height = roughCanvas.height = size;
  const a = albCanvas.getContext('2d');
  const b = bumpCanvas.getContext('2d');
  const r = roughCanvas.getContext('2d');
  if (!a || !b || !r) return null;

  a.fillStyle = '#7d5636';
  a.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  r.fillStyle = '#e0e0e0';
  r.fillRect(0, 0, size, size);

  // Horizontal teak clapboard planks with subtle grain tone shifts & shadow grooves
  let seed = 8821;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let py = 0; py < size; py += 32) {
    const shade = Math.floor((rand() - 0.5) * 26);
    a.fillStyle = `rgb(${128 + shade}, ${88 + Math.floor(shade * 0.7)}, ${56 + Math.floor(shade * 0.5)})`;
    a.fillRect(0, py, size, 28);
    a.fillStyle = '#3d2716';
    a.fillRect(0, py + 28, size, 4);
    b.fillStyle = '#b8b8b8';
    b.fillRect(0, py, size, 26);
    b.fillStyle = '#343434';
    b.fillRect(0, py + 26, size, 6);
  }

  // Carved Myanmar teak top ventilation lattice frieze
  a.fillStyle = '#4f331d';
  a.fillRect(0, 0, size, 128);
  for (let lx = 20; lx < size - 20; lx += 36) {
    a.fillStyle = '#25170c';
    a.fillRect(lx, 24, 18, 80);
    b.fillStyle = '#222222';
    b.fillRect(lx, 24, 18, 80);
  }

  // Heavy dark-teak vertical structural posts
  for (const px of [0, 492, 988]) {
    a.fillStyle = '#4a2f1b';
    a.fillRect(px, 0, 36, size);
    b.fillStyle = '#d8d8d8';
    b.fillRect(px, 0, 36, size);
  }

  // Two traditional wooden shuttered Myanmar home windows with open timber slats & sill rail
  for (const cx of [256, 768]) {
    const wx = cx - 122;
    const wy = 230;
    const ww = 244;
    const wh = 370;
    a.fillStyle = '#2b1b0f';
    a.fillRect(wx - 10, wy - 10, ww + 20, wh + 20);
    a.fillStyle = '#18242c';
    a.fillRect(wx + 14, wy + 14, ww - 28, wh - 28);
    r.fillStyle = '#323232';
    r.fillRect(wx + 14, wy + 14, ww - 28, wh - 28);
    // Wooden vertical security bars
    a.fillStyle = '#5e3c22';
    for (let gx = wx + 46; gx < wx + ww - 30; gx += 32) {
      a.fillRect(gx, wy + 14, 7, wh - 28);
    }
    // Louvered side shutters
    for (const sx of [wx - 54, wx + ww + 8]) {
      a.fillStyle = '#5c3c24';
      a.fillRect(sx, wy, 46, wh);
      b.fillStyle = '#c4c4c4';
      b.fillRect(sx, wy, 46, wh);
      for (let ly = wy + 16; ly < wy + wh - 16; ly += 18) {
        a.fillStyle = '#332012';
        a.fillRect(sx + 6, ly, 34, 6);
      }
    }
    // Timber veranda railing below window
    a.fillStyle = '#4c311c';
    a.fillRect(wx - 34, wy + wh + 26, ww + 68, 14);
    for (let rx = wx - 28; rx <= wx + ww + 24; rx += 26) {
      a.fillRect(rx, wy + wh + 40, 8, 128);
    }
  }

  return finalizeFacadeBundle(albCanvas, bumpCanvas, roughCanvas);
}

/**
 * Style 3: Modern Bago RC Concrete Residence (ခေတ်သစ် RC ကွန်ကရစ်အိမ်)
 * Crisp painted concrete, dark-tinted aluminum sliding glass windows, stone accent band & steel rails.
 */
function createModernRCFacadeTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const albCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albCanvas.height = bumpCanvas.height = roughCanvas.height = size;
  const a = albCanvas.getContext('2d');
  const b = bumpCanvas.getContext('2d');
  const r = roughCanvas.getContext('2d');
  if (!a || !b || !r) return null;

  a.fillStyle = '#eeece6';
  a.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  r.fillStyle = '#c8c8c8';
  r.fillRect(0, 0, size, size);

  // Modern architectural stone-grey horizontal slab band + accent stripe
  a.fillStyle = '#9ca3af';
  a.fillRect(0, 0, size, 58);
  a.fillStyle = '#b45309';
  a.fillRect(0, 58, size, 12);
  a.fillStyle = '#cbd5e1';
  a.fillRect(0, size - 72, size, 72);
  b.fillStyle = '#c4c4c4';
  b.fillRect(0, 0, size, 64);
  b.fillRect(0, size - 72, size, 72);

  // Vertical modern concrete reveal grooves
  a.fillStyle = 'rgba(71, 85, 105, 0.22)';
  a.fillRect(508, 70, 8, size - 142);

  // Wide sleek dark-aluminum framed sliding glass windows (high-gloss sky reflections)
  for (const cx of [256, 768]) {
    const wx = cx - 168;
    const wy = 190;
    const ww = 336;
    const wh = 430;

    // Charcoal aluminum frame
    a.fillStyle = '#1e293b';
    a.fillRect(wx, wy, ww, wh);
    b.fillStyle = '#404040';
    b.fillRect(wx, wy, ww, wh);

    // Reflective modern blue-tinted glass panes
    const grad = a.createLinearGradient(wx, wy, wx + ww * 0.4, wy + wh);
    grad.addColorStop(0, '#4f82a3');
    grad.addColorStop(0.5, '#26465c');
    grad.addColorStop(1, '#122433');
    a.fillStyle = grad;
    a.fillRect(wx + 14, wy + 14, ww - 28, wh - 28);
    r.fillStyle = '#1c1c1c';
    r.fillRect(wx + 14, wy + 14, ww - 28, wh - 28);

    // Crisp diagonal glass reflection
    a.fillStyle = 'rgba(224, 242, 254, 0.24)';
    a.beginPath();
    a.moveTo(wx + 18, wy + 18);
    a.lineTo(wx + 190, wy + 18);
    a.lineTo(wx + 18, wy + 250);
    a.closePath();
    a.fill();

    // Aluminum sliding mullions
    a.fillStyle = '#334155';
    a.fillRect(cx - 5, wy + 12, 10, wh - 24);
    a.fillRect(wx + 12, wy + 106, ww - 24, 8);

    // Stainless steel horizontal modern balcony rail beneath window
    a.fillStyle = '#cbd5e1';
    for (let ry = wy + wh + 28; ry <= wy + wh + 128; ry += 25) {
      a.fillRect(wx - 12, ry, ww + 24, 6);
    }
    r.fillStyle = '#383838';
    r.fillRect(wx - 12, wy + wh + 24, ww + 24, 112);
  }

  return finalizeFacadeBundle(albCanvas, bumpCanvas, roughCanvas);
}

/**
 * Style 4: Myanmar Civic, Monastery & Pagoda Hall (ဘုန်းကြီးကျောင်း / ဌာနဆိုင်ရာ)
 * Cream/gold stucco pilasters, Burmese arched windows & crimson/gold ornate cornice frieze.
 */
function createCivicMonasteryFacadeTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const albCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albCanvas.height = bumpCanvas.height = roughCanvas.height = size;
  const a = albCanvas.getContext('2d');
  const b = bumpCanvas.getContext('2d');
  const r = roughCanvas.getContext('2d');
  if (!a || !b || !r) return null;

  a.fillStyle = '#f2ead7';
  a.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  r.fillStyle = '#d4d4d4';
  r.fillRect(0, 0, size, size);

  // Royal Burmese crimson & gold decorative upper frieze
  a.fillStyle = '#8f1d1d';
  a.fillRect(0, 0, size, 72);
  a.fillStyle = '#eab308';
  a.fillRect(0, 72, size, 16);
  a.fillRect(0, 12, size, 10);
  b.fillStyle = '#dcdcdc';
  b.fillRect(0, 0, size, 88);
  r.fillStyle = '#606060';
  r.fillRect(0, 72, size, 16);

  // Classical white-cream pilasters
  for (const px of [0, 488, 976]) {
    a.fillStyle = '#e6dec9';
    a.fillRect(px, 88, 48, size - 88);
    a.fillStyle = '#eab308';
    a.fillRect(px - 4, 88, 56, 20);
    b.fillStyle = '#d0d0d0';
    b.fillRect(px, 88, 48, size - 88);
  }

  // Two Burmese arched ceremonial windows with gold outer arch trim
  for (const cx of [256, 768]) {
    const ww = 216;
    const wh = 420;
    const wx = cx - ww * 0.5;
    const wy = 280;

    // Gold arch surround
    a.fillStyle = '#d99b1e';
    a.beginPath();
    a.arc(cx, wy + 40, ww * 0.5 + 16, Math.PI, 0);
    a.lineTo(wx + ww + 16, wy + wh + 16);
    a.lineTo(wx - 16, wy + wh + 16);
    a.closePath();
    a.fill();

    // Recessed arched dark teak/glass opening
    a.fillStyle = '#243440';
    a.beginPath();
    a.arc(cx, wy + 40, ww * 0.5, Math.PI, 0);
    a.lineTo(wx + ww, wy + wh);
    a.lineTo(wx, wy + wh);
    a.closePath();
    a.fill();
    r.fillStyle = '#282828';
    r.fillRect(wx + 12, wy + 40, ww - 24, wh - 40);

    // Ornate wooden window muntins
    a.fillStyle = '#7c4d24';
    a.fillRect(cx - 6, wy - 56, 12, wh + 56);
    a.fillRect(wx, wy + 130, ww, 10);
    a.fillRect(wx, wy + 270, ww, 10);
  }

  // Lower crimson plinth band
  a.fillStyle = '#7a2520';
  a.fillRect(0, size - 108, size, 108);
  return finalizeFacadeBundle(albCanvas, bumpCanvas, roughCanvas);
}

/**
 * Style 5: Industrial Warehouse & Market Hall (စက်ရုံ / ဈေးရုံ / ဂိုဒေါင်)
 * Vertical ribbed galvanized steel sheets, concrete lower dado wall, high louver vents & wide cargo door.
 */
function createWarehouseFacadeTextures(): FacadeTextureBundle | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const albCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albCanvas.height = bumpCanvas.height = roughCanvas.height = size;
  const a = albCanvas.getContext('2d');
  const b = bumpCanvas.getContext('2d');
  const r = roughCanvas.getContext('2d');
  if (!a || !b || !r) return null;

  a.fillStyle = '#9aa1a8';
  a.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  r.fillStyle = '#8c8c8c';
  r.fillRect(0, 0, size, size);

  // Vertical ribbed industrial corrugated metal cladding
  for (let x = 0; x < size; x += 24) {
    a.fillStyle = '#b4bbc2';
    a.fillRect(x, 0, 10, size - 240);
    a.fillStyle = '#788088';
    a.fillRect(x + 12, 0, 8, size - 240);
    b.fillStyle = '#d8d8d8';
    b.fillRect(x, 0, 10, size - 240);
    b.fillStyle = '#383838';
    b.fillRect(x + 12, 0, 8, size - 240);
  }

  // High clerestory industrial louver windows
  for (const wx of [76, 568]) {
    a.fillStyle = '#27313b';
    a.fillRect(wx, 128, 380, 126);
    a.fillStyle = '#475569';
    for (let ly = 144; ly < 246; ly += 18) {
      a.fillRect(wx + 8, ly, 364, 6);
    }
    b.fillStyle = '#282828';
    b.fillRect(wx, 128, 380, 126);
  }

  // Heavy lower weathered concrete dado wall
  a.fillStyle = '#8c887f';
  a.fillRect(0, size - 240, size, 240);
  a.fillStyle = '#5c5851';
  a.fillRect(0, size - 248, size, 12);
  r.fillStyle = '#dcdcdc';
  r.fillRect(0, size - 240, size, 240);

  // Wide steel industrial cargo bay door
  a.fillStyle = '#3b4a59';
  a.fillRect(280, 440, 464, 584);
  a.strokeStyle = '#eab308';
  a.lineWidth = 8;
  a.strokeRect(276, 436, 472, 588);
  for (let dy = 468; dy < 1012; dy += 28) {
    a.fillStyle = '#293542';
    a.fillRect(292, dy, 440, 8);
    b.fillStyle = '#404040';
    b.fillRect(292, dy, 440, 8);
  }

  return finalizeFacadeBundle(albCanvas, bumpCanvas, roughCanvas);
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

    // 1. 5 Distinct Real Myanmar Building Architectural Facade Materials (vertex-colored per building, GPU cached)
    const registerFacadeMat = (
      matName: string,
      bundle: FacadeTextureBundle | null,
      roughness: number,
      metalness: number,
      bumpScale = 0.28
    ): void => {
      if (bundle) {
        this.ownedTextures.push(bundle.albedo, bundle.bump, bundle.roughness);
      }
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        ...(bundle
          ? {
              map: bundle.albedo,
              bumpMap: bundle.bump,
              bumpScale,
              roughnessMap: bundle.roughness,
            }
          : {}),
        roughness,
        metalness,
      });
      mat.userData.sharedCached = true;
      this.sharedMaterials.set(matName, mat);
    };

    registerFacadeMat('BagoWallStucco', createMyanmarFacadeTextures(), 0.84, 0.08, 0.28);
    registerFacadeMat('BagoFacadeShophouse', createShophouseFacadeTextures(), 0.78, 0.14, 0.30);
    registerFacadeMat('BagoFacadeTimberHouse', createTimberHouseFacadeTextures(), 0.88, 0.04, 0.32);
    registerFacadeMat('BagoFacadeModernRC', createModernRCFacadeTextures(), 0.74, 0.12, 0.24);
    registerFacadeMat('BagoFacadeCivicMonastery', createCivicMonasteryFacadeTextures(), 0.78, 0.12, 0.28);
    registerFacadeMat('BagoFacadeWarehouse', createWarehouseFacadeTextures(), 0.66, 0.36, 0.34);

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

    // 3. Terrain Ground & Roads hooked directly into AssetRegistry PBR maps (high-frequency crisp tiling)
    if (assets) {
      const terrainMat = assets.createTiledMaterial('forest_floor', 4, 4).clone();
      terrainMat.vertexColors = true;
      terrainMat.color.setHex(0xffffff);
      terrainMat.roughness = 0.92;
      terrainMat.metalness = 0.02;
      terrainMat.normalScale.set(1.4, 1.4);
      terrainMat.userData.sharedCached = true;
      this.sharedMaterials.set('BagoTerrainGround', terrainMat);

      const arterialMat = assets.createTiledMaterial('asphalt', 3, 3, 0x464a50).clone();
      arterialMat.roughness = 0.80;
      arterialMat.metalness = 0.06;
      arterialMat.normalScale.set(1.35, 1.35);
      arterialMat.userData.sharedCached = true;
      this.sharedMaterials.set('AsphaltArterial', arterialMat);

      const resRoadMat = assets.createTiledMaterial('asphalt', 3, 3, 0x62666c).clone();
      resRoadMat.roughness = 0.85;
      resRoadMat.metalness = 0.04;
      resRoadMat.normalScale.set(1.25, 1.25);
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

      const curbMat = assets.createTiledMaterial('concrete', 1, 1, 0xd4d0c7).clone();
      curbMat.roughness = 0.78;
      curbMat.userData.sharedCached = true;
      this.sharedMaterials.set('RoadCurbConcrete', curbMat);

      const medianPlanterMat = assets.createTiledMaterial('forest_floor', 1, 1, 0x4b7444).clone();
      medianPlanterMat.roughness = 0.92;
      medianPlanterMat.userData.sharedCached = true;
      this.sharedMaterials.set('RoadMedianPlanter', medianPlanterMat);

      const yellowMarkingMat = new THREE.MeshStandardMaterial({
        color: 0xf2bc24,
        roughness: 0.62,
        metalness: 0.04,
      });
      yellowMarkingMat.userData.sharedCached = true;
      this.sharedMaterials.set('RoadMarkingYellow', yellowMarkingMat);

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
