import * as THREE from 'three';

/**
 * AAA Tropical Rainforest WebGL2 Shaders:
 *  1. Starburst HDR Muzzle Flash
 *  2. Volumetric Jungle Mist & Battlefield Smoke
 *  3. Myanmar Highland & Rainforest Atmospheric Sky Dome
 *  4. GPU Wind-Sway Instanced Vegetation PBR Material (preserves shadows & IBL!)
 *  5. Flowing Reflective Jungle River & Waterfall Shaders
 *  6. Volumetric Canopy Sun-Shaft God-Rays
 */
export function createMuzzleFlashMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uIntensity: { value: 0.0 },
      uSeed: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uIntensity;
      uniform float uSeed;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float angle = atan(p.y, p.x) + uSeed * 6.2831;
        float spikes = pow(abs(cos(angle * 4.0)), 6.0) * 0.58 + pow(abs(sin(angle * 2.0 + 0.8)), 8.0) * 0.42;
        float core = smoothstep(0.58, 0.0, r);
        float plume = smoothstep(1.0, 0.06, r / (0.45 + spikes * 0.68));
        float alpha = clamp((core * 1.4 + plume * 0.9) * uIntensity, 0.0, 1.0);
        vec3 col = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.97, 0.85), core);
        gl_FragColor = vec4(col * 2.6, alpha);
      }
    `,
  });
}

export function createVolumetricSmokeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0.0 },
      uColor: { value: new THREE.Color(0.76, 0.82, 0.78) },
      uOpacity: { value: 0.2 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 p = vUv - 0.5;
        float dist = length(p) * 2.0;
        float mask = smoothstep(1.0, 0.12, dist);
        vec2 uvShift = vUv * 3.4 + vec2(uTime * 0.05, -uTime * 0.08);
        float n = noise(uvShift) * 0.62 + noise(uvShift * 2.3 - uTime * 0.04) * 0.38;
        float alpha = mask * n * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor * (0.82 + 0.32 * n), alpha);
      }
    `,
  });
}

export function createAtmosphericSkyDome(radius = 520): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 48, 28);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.48, 0.56, -0.68).normalize() },
      uZenithColor: { value: new THREE.Color(0.14, 0.30, 0.52) },
      uHorizonColor: { value: new THREE.Color(0.68, 0.76, 0.74) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldDir;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;

      float skyHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float skyNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), u.x),
          mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float cloudFbm(vec2 p) {
        float v = 0.0;
        v += skyNoise(p) * 0.54;
        v += skyNoise(p * 2.13 + vec2(3.1, -1.7)) * 0.28;
        v += skyNoise(p * 4.41 + vec2(-2.4, 5.2)) * 0.14;
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float horizon = clamp(d.y, 0.0, 1.0);
        // Natural Daylight & Dynamic Time-of-Day Myanmar Highland Sky (prevents overexposed white skies)
        vec3 midSkyCol = mix(uHorizonColor, uZenithColor, 0.48);
        vec3 sky = mix(uHorizonColor * 0.92, midSkyCol, smoothstep(0.0, 0.24, horizon));
        sky = mix(sky, uZenithColor, smoothstep(0.22, 0.86, horizon));

        // Soft Monsoon Cirrus & Tropical Trade-Wind Cloud Layer (tinted smoothly by time-of-day)
        if (d.y > 0.02) {
          vec2 cloudUv = d.xz / (d.y + 0.19);
          float c1 = cloudFbm(cloudUv * 1.15 + vec2(0.35, -0.22));
          float c2 = cloudFbm(cloudUv * 2.65 + vec2(-1.4, 0.8));
          float cloudMask = smoothstep(0.47, 0.78, c1 * 0.72 + c2 * 0.28) * smoothstep(0.02, 0.18, d.y);
          float cloudShadow = smoothstep(0.38, 0.74, c2);
          float sunAlign = max(dot(d, uSunDir), 0.0);
          vec3 cloudLit = mix(uHorizonColor * 1.08, vec3(0.96, 0.94, 0.88), 0.35 + pow(sunAlign, 4.0) * 0.35);
          vec3 cloudBase = mix(uZenithColor * 1.15, uHorizonColor * 0.82, 0.58);
          vec3 cloudCol = mix(cloudBase, cloudLit, 1.0 - cloudShadow * 0.45);
          sky = mix(sky, cloudCol, cloudMask * 0.62);
        }

        // Layered Distant Shan / Kachin Forested Mountain Ranges with Aerial Perspective Mist
        float farRange = 0.068 + 0.028 * sin(d.x * 7.0 + 0.8) + 0.018 * cos(d.z * 11.0);
        float nearRange = 0.038 + 0.022 * sin(d.x * 13.0 + 2.4) + 0.014 * sin(d.z * 9.0);
        if (d.y < farRange && d.y > -0.15) {
          vec3 farMount = mix(vec3(0.24, 0.34, 0.35), uHorizonColor * 0.72, 0.45);
          sky = mix(farMount, sky, smoothstep(farRange - 0.01, farRange + 0.008, d.y));
        }
        if (d.y < nearRange && d.y > -0.18) {
          vec3 nearMount = mix(vec3(0.14, 0.23, 0.18), uHorizonColor * 0.46, 0.25);
          sky = mix(nearMount, sky, smoothstep(nearRange - 0.008, nearRange + 0.006, d.y));
        }

        // Controlled Mie Sun Halo & Clamped Disc (never blows out into whitewash)
        float sunDot = max(dot(d, uSunDir), 0.0);
        sky += mix(uHorizonColor, vec3(1.0, 0.86, 0.62), 0.65) * pow(sunDot, 10.0) * 0.26;
        sky += vec3(1.0, 0.94, 0.82) * smoothstep(0.9985, 0.9998, sunDot) * 1.35;
        gl_FragColor = vec4(min(sky, vec3(1.85)), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * GPU Wind-Animated PBR Vegetation Material (retains full shadows, normals & IBL!)
 */
export function attachWindBannerWave(
  mat: THREE.MeshStandardMaterial,
  timeUniform: { value: number }
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWindTime;
      `
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      float flyDist = clamp(uv.x, 0.0, 1.0);
      float ripple = sin(uWindTime * 5.2 - flyDist * 6.8 + transformed.y * 2.1) * 0.14
                   + cos(uWindTime * 8.4 - flyDist * 11.5) * 0.045;
      transformed.z += ripple * flyDist;
      transformed.y -= flyDist * flyDist * 0.06 + abs(ripple) * 0.025 * flyDist;
      `
    );
  };
  mat.customProgramCacheKey = () => 'wind-banner-wave-v1';
}

export function createWindVegetationMaterial(
  colorHex: number,
  roughness: number,
  swayAmp: number,
  timeUniform: { value: number }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWindTime;
      uniform float uSwayAmp;
      `
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      float hFactor = max(0.0, transformed.y - 0.15);
      float instPhase = 0.0;
      #ifdef USE_INSTANCING
        instPhase = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.29;
      #endif
      float gust = sin(uWindTime * 1.85 + instPhase + transformed.x * 1.4) * 0.65
                 + cos(uWindTime * 3.1 + instPhase * 1.7) * 0.35;
      transformed.x += gust * hFactor * uSwayAmp;
      transformed.z += gust * 0.55 * hFactor * uSwayAmp;
      `
    );
  };
  mat.customProgramCacheKey = () => `wind-veg-${swayAmp.toFixed(3)}`;
  return mat;
}

/**
 * High-Detail GPU-Instanced Tropical Grass Material:
 *  - Travelling valley wind waves with quadratic root-to-tip bend (roots stay pinned in earth)
 *  - Per-vertex root-AO to sunlit-tip gradient + per-instance natural hue variation
 *  - Sunlit subsurface translucency glow on grass tips (fast analytical WebGL2 shader)
 */
export function createLushGrassMaterial(
  colorHex: number,
  roughness: number,
  swayAmp: number,
  timeUniform: { value: number }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness,
    metalness: 0.0,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.uniforms.uSunDir = { value: new THREE.Vector3(0.48, 0.54, -0.69).normalize() };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWindTime;
      uniform float uSwayAmp;
      varying float vTipMask;
      varying vec3 vGrassWorldPos;
      `
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      float hNorm = clamp(uv.y, 0.0, 1.0);
      vTipMask = hNorm;
      float bendWeight = hNorm * hNorm;
      vec2 wXZ = transformed.xz;
      #ifdef USE_INSTANCING
        wXZ += vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
      #endif
      // Travelling tropical breeze wave across the valley + fine tip flutter
      float waveMain = sin(wXZ.x * 0.14 + wXZ.y * 0.11 - uWindTime * 2.15);
      float waveCross = cos(wXZ.x * 0.27 - wXZ.y * 0.21 - uWindTime * 3.35) * 0.42;
      float microFlutter = sin(uWindTime * 6.2 + wXZ.x * 1.9 + wXZ.y * 1.5) * 0.14;
      float gust = (waveMain * 0.65 + waveCross + microFlutter + 0.22);
      float dispX = gust * bendWeight * uSwayAmp;
      float dispZ = (gust * 0.62 + waveCross * 0.45) * bendWeight * uSwayAmp;
      transformed.x += dispX;
      transformed.z += dispZ;
      // Preserve blade arc length slightly when bending in strong gusts
      transformed.y -= (dispX * dispX + dispZ * dispZ) * 0.35;
      #ifdef USE_INSTANCING
        vGrassWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vGrassWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform vec3 uSunDir;
      varying float vTipMask;
      varying vec3 vGrassWorldPos;
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
      // Subsurface sunlit blade translucency when looking toward tropical sun (natural olive-gold, never neon)
      vec3 gViewDir = normalize(cameraPosition - vGrassWorldPos);
      float backLight = pow(max(dot(gViewDir, -uSunDir), 0.0), 3.2);
      float skySheen = smoothstep(0.35, 1.0, vTipMask);
      gl_FragColor.rgb += vec3(0.18, 0.24, 0.06) * (backLight * 0.42 + 0.03) * skySheen;
      #include <dithering_fragment>
      `
    );
  };
  mat.customProgramCacheKey = () => `lush-grass-v2-${swayAmp.toFixed(3)}`;
  return mat;
}

/**
 * Organic Dappled Rainforest Tree Canopy Material:
 *  - Procedural world-space multi-scale leaf-cluster dappling & shadowed canopy cavities
 *  - Eliminates low-poly "plastic broccoli ball" look on Dipterocarp rainforest crowns
 *  - Preserves full shadows, wind sway, IBL, vertex AO, and FogExp2 at 60 FPS
 */
export function createCanopyFoliageMaterial(
  swayAmp: number,
  timeUniform: { value: number }
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWindTime;
      uniform float uSwayAmp;
      varying vec3 vCanopyWorldPos;
      varying vec3 vCanopyLocalNormal;
      `
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      vCanopyLocalNormal = normalize(objectNormal);
      float hFactor = max(0.0, transformed.y - 6.0);
      float instPhase = 0.0;
      #ifdef USE_INSTANCING
        instPhase = instanceMatrix[3][0] * 0.23 + instanceMatrix[3][2] * 0.19;
      #endif
      float gust = sin(uWindTime * 1.45 + instPhase + transformed.x * 0.6) * 0.65
                 + cos(uWindTime * 2.4 + instPhase * 1.5) * 0.35;
      transformed.x += gust * hFactor * uSwayAmp * 0.35;
      transformed.z += gust * 0.6 * hFactor * uSwayAmp * 0.35;
      #ifdef USE_INSTANCING
        vCanopyWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vCanopyWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vCanopyWorldPos;
      varying vec3 vCanopyLocalNormal;

      float cHash(vec3 p) {
        p = fract(p * vec3(127.1, 311.7, 74.7));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      float cNoise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(
            mix(cHash(i), cHash(i + vec3(1,0,0)), f.x),
            mix(cHash(i + vec3(0,1,0)), cHash(i + vec3(1,1,0)), f.x),
            f.y
          ),
          mix(
            mix(cHash(i + vec3(0,0,1)), cHash(i + vec3(1,0,1)), f.x),
            mix(cHash(i + vec3(0,1,1)), cHash(i + vec3(1,1,1)), f.x),
            f.y
          ),
          f.z
        );
      }
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
      #include <color_fragment>
      // Multi-scale 3D leaf-cluster dappling & canopy branch-pocket shading
      float leafCluster = cNoise3(vCanopyWorldPos * 1.9);
      float leafFine = cNoise3(vCanopyWorldPos * 5.6);
      float cavity = smoothstep(0.2, 0.82, leafCluster * 0.6 + leafFine * 0.4);
      float sunTop = smoothstep(-0.25, 0.85, vCanopyLocalNormal.y);
      vec3 deepShade = vec3(0.24, 0.36, 0.21);
      vec3 sunlitLeaf = vec3(0.94, 1.0, 0.72);
      diffuseColor.rgb *= mix(deepShade, sunlitLeaf, cavity * (0.42 + 0.58 * sunTop));
      `
    );
  };
  mat.customProgramCacheKey = () => `canopy-dappled-v2-${swayAmp.toFixed(3)}`;
  return mat;
}

/**
 * Photorealistic Multi-Biome World-Space Terrain PBR Enhancement:
 *  - Eliminates repeating UV texture tiling via 3-scale world-space soil/moss/pebble/leaf-litter detail
 *  - Automatic slope-driven striated mossy cliff rock on steep hillsides
 *  - Wet glistening muddy riverbank darkening + specular low-roughness sheen near water level
 *  - Preserves 100% of Three.js PBR shadows, normal maps, IBL, vertex biome splatting, and FogExp2
 */
export function enhanceRealisticTerrainMaterial(
  mat: THREE.MeshStandardMaterial,
  waterY: number,
  fastModeUniform: { value: number } = { value: 0.0 }
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterY = { value: waterY };
    shader.uniforms.uFastMode = fastModeUniform;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vTerrainWorldPos;
      varying vec3 vTerrainWorldNormal;
      `
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
      #include <worldpos_vertex>
      vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWaterY;
      uniform float uFastMode;
      varying vec3 vTerrainWorldPos;
      varying vec3 vTerrainWorldNormal;

      float tHash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float tNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(tHash21(i), tHash21(i + vec2(1.0, 0.0)), u.x),
          mix(tHash21(i + vec2(0.0, 1.0)), tHash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
      #include <color_fragment>
      vec2 tXZ = vTerrainWorldPos.xz;
      if (uFastMode > 0.5) {
        // Ultra-fast LOW preset terrain path (skips 6 procedural noise octaves per pixel -> ~70% less ALU!)
        float tSlopeFast = 1.0 - clamp(vTerrainWorldNormal.y, 0.0, 1.0);
        float tRockFast = smoothstep(0.22, 0.48, tSlopeFast);
        diffuseColor.rgb *= 1.14;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.31, 0.30, 0.27), tRockFast * 0.78);
        float tWetFast = 1.0 - smoothstep(uWaterY - 0.15, uWaterY + 0.85, vTerrainWorldPos.y);
        diffuseColor.rgb *= mix(1.0, 0.62, clamp(tWetFast, 0.0, 1.0));
      } else {
      float tCamDist = length(cameraPosition - vTerrainWorldPos);
      float tNearFade = 1.0 - smoothstep(18.0, 72.0, tCamDist);

      // Zero-repetition 3-scale organic ground detail (macro patches + mid turf/humus + micro pebbles/leaves)
      float tMacro = tNoise(tXZ * 0.065 + vec2(4.2, -3.1));
      float tMid = tNoise(tXZ * 0.42 + vec2(tMacro * 1.4, -tMacro * 1.1));
      float tMicro = tNoise(tXZ * 2.85 + vec2(tMid * 0.8));
      float tFinePebble = tNoise(tXZ * 7.6);

      // Rich organic soil, leaf-litter & mossy earth color modulation (eliminates flat painted ground!)
      vec3 humusDark = vec3(0.18, 0.14, 0.09);
      vec3 dryLeaf = vec3(0.42, 0.31, 0.17);
      vec3 lushMoss = vec3(0.24, 0.40, 0.17);
      float leafPatch = smoothstep(0.56, 0.82, tMid * 0.65 + tMicro * 0.35);
      float humusPatch = smoothstep(0.58, 0.85, (1.0 - tMacro) * 0.6 + (1.0 - tMid) * 0.4);
      float mossPatch = smoothstep(0.52, 0.80, tMacro * 0.7 + tMid * 0.3) * smoothstep(0.75, 0.96, vTerrainWorldNormal.y);

      // Lift base albedo slightly and infuse crisp multi-scale micro-contrast
      diffuseColor.rgb *= (1.16 + (tMid - 0.5) * 0.34 + (tMicro - 0.5) * 0.24 * tNearFade + (tFinePebble - 0.5) * 0.14 * tNearFade);
      diffuseColor.rgb = mix(diffuseColor.rgb, dryLeaf * 0.72, leafPatch * 0.28 * tNearFade);
      diffuseColor.rgb = mix(diffuseColor.rgb, humusDark * 0.85, humusPatch * 0.26);
      diffuseColor.rgb = mix(diffuseColor.rgb, lushMoss * 0.75, mossPatch * 0.22);

      // Steep hillside striated mossy granite/shale cliff rock
      float tSlope = 1.0 - clamp(vTerrainWorldNormal.y, 0.0, 1.0);
      float tRockMask = smoothstep(0.18, 0.44, tSlope);
      if (tRockMask > 0.01) {
        float strata = sin(vTerrainWorldPos.y * 5.2 + tNoise(tXZ * 0.28) * 3.5) * 0.5 + 0.5;
        float rockGrain = tNoise(vec2(tXZ.x + tXZ.y, vTerrainWorldPos.y * 2.4) * 1.4);
        vec3 rockBase = mix(vec3(0.22, 0.22, 0.20), vec3(0.40, 0.38, 0.34), strata * 0.55 + rockGrain * 0.45);
        // Moss clings to upper rock crevices
        float rockMoss = smoothstep(0.58, 0.84, tMid) * (1.0 - tRockMask * 0.5);
        rockBase = mix(rockBase, vec3(0.18, 0.30, 0.14), rockMoss * 0.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockBase, tRockMask * 0.88);
      }

      // Wet glistening muddy riverbank darkening right above water level
      float tWetBand = 1.0 - smoothstep(uWaterY - 0.15, uWaterY + 0.92, vTerrainWorldPos.y);
      float tWetNoise = 0.75 + 0.25 * tMid;
      float tWetness = clamp(tWetBand * tWetNoise, 0.0, 1.0);
      diffuseColor.rgb *= mix(1.0, 0.56, tWetness);
      }
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
      #include <roughnessmap_fragment>
      if (uFastMode <= 0.5) {
        float rMacro = tNoise(vTerrainWorldPos.xz * 0.12);
        float rWet = 1.0 - smoothstep(uWaterY - 0.1, uWaterY + 0.88, vTerrainWorldPos.y);
        // Natural dry soil/moss roughness variation + glistening wet riverbank mud
        roughnessFactor = clamp(roughnessFactor * (0.86 + rMacro * 0.24), 0.58, 0.98);
        roughnessFactor = mix(roughnessFactor, 0.24, rWet * 0.82);
      }
      `
    );
  };
  mat.customProgramCacheKey = () => 'realistic-terrain-biome-v3';
}

/**
 * Physically-Calibrated Linear-HDR Tropical Jungle River Shader:
 *  - Calibrated for ACES Filmic + 2.2 Gamma PostProcessing (rich deep emerald/jade, NEVER milky white!)
 *  - Exact vertex-sampled water depth (`aWaterDepth`) for seamless transparent shoreline feathering
 *  - Multi-layer downstream ripples, subtle riverbed caustics, canopy reflections & natural foam
 */
export function createJungleRiverMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.48, 0.54, -0.69).normalize() },
      uFogColor: { value: new THREE.Color(0x9fb8aa) },
      uFogDensity: { value: 0.0042 },
      uSouthBridgeZ: { value: 28.0 },
      uNorthBridgeZ: { value: -34.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aWaterDepth;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vDistToCam;
      varying float vDepth;
      uniform float uTime;
      void main() {
        vUv = uv;
        vDepth = aWaterDepth;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float deepMask = smoothstep(0.18, 0.95, aWaterDepth);
        float swell = sin(wp.x * 0.9 + wp.z * 0.55 - uTime * 2.0) * 0.018
                    + cos(wp.x * 1.75 - wp.z * 1.1 - uTime * 2.6) * 0.011;
        wp.y += swell * deepMask;
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vDistToCam = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vDistToCam;
      varying float vDepth;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uSouthBridgeZ;
      uniform float uNorthBridgeZ;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      // 5-octave directional downstream river ripples
      float waveHeight(vec2 p, float flowSpeed) {
        vec2 f1 = p + vec2(0.0, -uTime * flowSpeed);
        vec2 f2 = p * 1.85 + vec2(uTime * 0.16, -uTime * flowSpeed * 1.38);
        float w1 = sin(f1.x * 2.2 + f1.y * 1.65) * 0.36;
        float w2 = cos(f1.x * 4.1 - f1.y * 3.1 + w1 * 0.85) * 0.24;
        float w3 = sin(f2.x * 5.2 + f2.y * 4.4) * 0.15;
        float w4 = (vNoise(p * 1.6 + vec2(0.0, -uTime * flowSpeed * 0.95)) - 0.5) * 0.42;
        float w5 = (vNoise(p * 4.2 + vec2(uTime * 0.25, -uTime * flowSpeed * 1.75)) - 0.5) * 0.22;
        return (w1 + w2 + w3 + w4 + w5) * 0.088;
      }

      void main() {
        // Discard dry riverbank overhang cleanly so water stays strictly inside the recessed channel
        if (vDepth <= 0.025) discard;

        float depthNorm = clamp(vDepth / 1.15, 0.0, 1.0);
        float flowSpeed = mix(0.55, 1.38, depthNorm);

        vec2 p = vWorldPos.xz * 0.62;
        float eps = 0.07;
        float hC = waveHeight(p, flowSpeed);
        float hX = waveHeight(p + vec2(eps, 0.0), flowSpeed);
        float hZ = waveHeight(p + vec2(0.0, eps), flowSpeed);
        float distFade = 1.0 / (1.0 + vDistToCam * 0.014);
        vec3 normal = normalize(vec3((hC - hX) * (1.1 + 0.55 * distFade), eps * 1.65, (hC - hZ) * (1.1 + 0.55 * distFade)));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = max(dot(viewDir, normal), 0.0);
        // Realistic water Fresnel capped so grazing views keep rich deep water color instead of whiteout
        float fresnel = 0.03 + 0.58 * pow(1.0 - ndotv, 4.0);

        // True linear-HDR tropical river palette (deep dark emerald-teal -> olive shallows)
        vec3 deepWater = vec3(0.009, 0.036, 0.038);
        vec3 midJade = vec3(0.018, 0.068, 0.056);
        vec3 shallowOlive = vec3(0.048, 0.072, 0.036);
        vec3 waterBody = mix(shallowOlive, midJade, smoothstep(0.05, 0.42, depthNorm));
        waterBody = mix(waterBody, deepWater, smoothstep(0.38, 0.92, depthNorm));

        // Shimmering golden-green riverbed sunlight caustics in shallow clear water
        vec2 cUv1 = vWorldPos.xz * 0.48 + normal.xz * 0.55 + vec2(0.0, -uTime * 0.52);
        vec2 cUv2 = vWorldPos.xz * 0.78 - normal.xz * 0.42 + vec2(uTime * 0.14, -uTime * 0.82);
        float c1 = abs(vNoise(cUv1 * 2.2) - 0.5);
        float c2 = abs(vNoise(cUv2 * 2.6) - 0.5);
        float caustic = pow(1.0 - min(1.0, (c1 + c2) * 1.85), 3.4);
        float causticMask = smoothstep(0.02, 0.25, depthNorm) * (1.0 - smoothstep(0.45, 0.88, depthNorm));
        waterBody += vec3(0.09, 0.14, 0.08) * caustic * causticMask * distFade;

        // Linear-space deep sky & dark emerald canopy reflections (NEVER milky white!)
        vec3 reflDir = reflect(-viewDir, normal);
        float skyGrad = clamp(reflDir.y * 1.6 + 0.15, 0.0, 1.0);
        vec3 canopyReflect = vec3(0.016, 0.046, 0.022);
        vec3 skyReflect = mix(vec3(0.11, 0.20, 0.26), vec3(0.05, 0.15, 0.30), skyGrad);
        float bankCanopyMask = 1.0 - smoothstep(0.18, 0.72, depthNorm);
        vec3 envRefl = mix(skyReflect, canopyReflect, bankCanopyMask * 0.72);

        vec3 col = mix(waterBody, envRefl, clamp(fresnel, 0.04, 0.66));

        // Crisp sun sparkle glints across moving wave facets
        vec3 halfVec = normalize(uSunDir + viewDir);
        float ndoth = max(dot(normal, halfVec), 0.0);
        float broadSpec = pow(ndoth, 42.0) * 0.16;
        float crispGlint = pow(ndoth, 240.0) * 1.85;
        col += vec3(0.95, 0.88, 0.68) * (broadSpec + crispGlint);

        // Delicate organic foam lapping at shallow shore edge, bridge pilings & waterfall plunge
        float foamNoise = vNoise(vWorldPos.xz * 2.1 + vec2(0.0, -uTime * 1.35));
        float fineFoam = vNoise(vWorldPos.xz * 5.2 + vec2(uTime * 0.22, -uTime * 2.1));
        float shoreLine = (1.0 - smoothstep(0.02, 0.22, vDepth)) * smoothstep(0.46, 0.82, foamNoise * 0.7 + fineFoam * 0.3);
        float currentStreak = smoothstep(0.79, 0.96, foamNoise * 0.6 + fineFoam * 0.4) * depthNorm * 0.14;

        float dSouth = vWorldPos.z - uSouthBridgeZ;
        float southWake = smoothstep(6.5, 0.0, abs(dSouth - 2.4)) * step(-1.6, dSouth)
                        * smoothstep(0.45, 0.86, foamNoise) * depthNorm;
        float dNorth = vWorldPos.z - uNorthBridgeZ;
        float northWake = smoothstep(6.5, 0.0, abs(dNorth - 2.4)) * step(-1.6, dNorth)
                        * smoothstep(0.45, 0.86, foamNoise) * depthNorm;
        float waterfallRapids = smoothstep(-108.0, -125.0, vWorldPos.z) * (0.35 + 0.55 * fineFoam);

        float totalFoam = clamp(shoreLine * 0.65 + currentStreak + (southWake + northWake) * 0.32 + waterfallRapids * 0.78, 0.0, 1.0);
        vec3 foamColor = vec3(0.46, 0.54, 0.52); // Natural linear-space aerated foam (not blown-out neon white)
        col = mix(col, foamColor, totalFoam * 0.72);

        // Exponential squared fog matching scene.fog (FogExp2) in linear space
        vec3 linearFog = pow(uFogColor, vec3(2.2));
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDistToCam * vDistToCam);
        col = mix(col, linearFog, clamp(fogFactor, 0.0, 1.0));

        // Crystal-clear shallow edge alpha ramp -> rich deep water opacity
        float shoreAlpha = smoothstep(0.008, 0.36, vDepth);
        float alpha = clamp(mix(0.42, 0.91, depthNorm) + totalFoam * 0.16, 0.0, 0.96) * shoreAlpha;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Cascading North Gorge Waterfall Curtain Shader (aerated vertical plunge ribbons & mist)
 */
export function createWaterfallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uFogColor: { value: new THREE.Color(0x9fb8aa) },
      uFogDensity: { value: 0.0042 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDistToCam;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 pos = position;
        pos.z += sin(uv.x * 14.0 + uTime * 3.5) * 0.14 * (1.0 - uv.y);
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vDistToCam = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDistToCam;
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 flow1 = vec2(vUv.x * 9.0, vUv.y * 2.8 + uTime * 2.4);
        vec2 flow2 = vec2(vUv.x * 18.0, vUv.y * 5.2 + uTime * 3.9);
        float streak = vNoise(flow1) * 0.62 + vNoise(flow2) * 0.38;
        float edgeMask = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float topCrest = smoothstep(1.0, 0.86, vUv.y);
        float plungeSpray = smoothstep(0.0, 0.24, vUv.y);

        vec3 waterCol = vec3(0.32, 0.56, 0.54);
        vec3 foamCol = vec3(0.90, 0.95, 0.95);
        float foamAmt = smoothstep(0.32, 0.78, streak) + (1.0 - plungeSpray) * 0.65;
        vec3 col = mix(waterCol, foamCol, clamp(foamAmt, 0.0, 1.0));

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDistToCam * vDistToCam);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = edgeMask * (0.58 + 0.36 * clamp(foamAmt, 0.0, 1.0)) * (0.45 + 0.55 * topCrest);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

/**
 * Volumetric Canopy Sunbeam Shafts (Additive God-Rays)
 */
export function createSunShaftMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uColor: { value: new THREE.Color(1.0, 0.93, 0.74) },
      uOpacity: { value: 0.085 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        float horiz = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float shimmer = 0.84 + 0.16 * sin(uTime * 0.95 + vUv.x * 6.2831);
        float alpha = pow(max(horiz, 0.0), 2.2) * vert * uOpacity * shimmer;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}
