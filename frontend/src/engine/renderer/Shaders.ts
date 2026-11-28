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

export function createAtmosphericSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(520, 40, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.48, 0.54, -0.69).normalize() },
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

      void main() {
        vec3 d = normalize(vWorldDir);
        float horizon = clamp(d.y, 0.0, 1.0);
        // Natural Daylight Myanmar Highland Rainforest Sky
        vec3 zenithCol = vec3(0.14, 0.32, 0.56);
        vec3 midSkyCol = vec3(0.42, 0.59, 0.72);
        vec3 horizonMist = vec3(0.74, 0.81, 0.78);
        vec3 sky = mix(horizonMist, midSkyCol, smoothstep(0.0, 0.26, horizon));
        sky = mix(sky, zenithCol, smoothstep(0.24, 0.88, horizon));

        // Layered Distant Shan / Kachin Forested Mountain Ranges
        float farRange = 0.065 + 0.028 * sin(d.x * 7.0 + 0.8) + 0.018 * cos(d.z * 11.0);
        float nearRange = 0.038 + 0.022 * sin(d.x * 13.0 + 2.4) + 0.014 * sin(d.z * 9.0);
        if (d.y < farRange && d.y > -0.15) {
          vec3 farMount = vec3(0.32, 0.44, 0.42);
          sky = mix(farMount, sky, smoothstep(farRange - 0.01, farRange + 0.008, d.y));
        }
        if (d.y < nearRange && d.y > -0.18) {
          vec3 nearMount = vec3(0.16, 0.28, 0.21);
          sky = mix(nearMount, sky, smoothstep(nearRange - 0.008, nearRange + 0.006, d.y));
        }

        float sunDot = max(dot(d, uSunDir), 0.0);
        sky += vec3(1.0, 0.88, 0.64) * pow(sunDot, 12.0) * 0.42;
        sky += vec3(1.0, 0.98, 0.9) * smoothstep(0.998, 0.9997, sunDot) * 3.2;
        gl_FragColor = vec4(sky, 1.0);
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
  return mat;
}

/**
 * Realistic Flowing & Reflective Tropical Jungle River Shader
 */
export function createJungleRiverMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.48, 0.54, -0.69).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += sin(wp.x * 1.8 + uTime * 2.4) * 0.025 + cos(wp.z * 1.5 - uTime * 2.1) * 0.025;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uSunDir;

      float waveHeight(vec2 p) {
        float w1 = sin(p.x * 2.6 + p.y * 1.9 - uTime * 2.6) * 0.5;
        float w2 = cos(p.x * 4.3 - p.y * 3.7 - uTime * 3.2) * 0.3;
        float w3 = sin(p.x * 8.5 + p.y * 7.1 - uTime * 4.4) * 0.2;
        return (w1 + w2 + w3) * 0.08;
      }

      void main() {
        vec2 p = vWorldPos.xz * 0.65;
        float eps = 0.08;
        float hC = waveHeight(p);
        float hX = waveHeight(p + vec2(eps, 0.0));
        float hZ = waveHeight(p + vec2(0.0, eps));
        vec3 normal = normalize(vec3(hC - hX, eps * 2.2, hC - hZ));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.6);

        // Deep emerald-olive jungle river water + reflected canopy/sky tint
        vec3 deepWater = vec3(0.05, 0.14, 0.11);
        vec3 shallowSilt = vec3(0.14, 0.22, 0.15);
        float bankEdge = abs(vUv.x - 0.5) * 2.0;
        vec3 waterBase = mix(deepWater, shallowSilt, smoothstep(0.45, 0.98, bankEdge));

        // Canopy + sky reflection
        vec3 skyReflect = mix(vec3(0.18, 0.34, 0.22), vec3(0.62, 0.76, 0.82), clamp(viewDir.y + 0.35, 0.0, 1.0));
        vec3 col = mix(waterBase, skyReflect, clamp(0.18 + fresnel * 0.78, 0.0, 0.92));

        // Sun specular sparkle across ripples
        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(normal, halfVec), 0.0), 96.0);
        col += vec3(1.0, 0.94, 0.78) * spec * 1.65;

        // Subtle riverbank shoreline foam
        float foam = smoothstep(0.88, 0.99, bankEdge + hC * 0.8);
        col = mix(col, vec3(0.78, 0.82, 0.78), foam * 0.45);

        float alpha = mix(0.92, 0.72, foam);
        gl_FragColor = vec4(col, alpha);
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
      void main() {
        float horiz = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float shimmer = 0.84 + 0.16 * sin(uTime * 0.95 + vUv.x * 6.2831);
        float alpha = pow(max(horiz, 0.0), 2.2) * vert * 0.085 * shimmer;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}
