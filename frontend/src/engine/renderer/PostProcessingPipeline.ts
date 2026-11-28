import * as THREE from 'three';

/**
 * Natural Tropical Daylight HDR Multi-Sample Post-Processing Composer:
 *  - MSAA HalfFloat Offscreen Render Target (4x samples on High/Ultra)
 *  - Multi-tap HDR Sunlight & Muzzle Bloom
 *  - Contrast-Adaptive Sharpening (CAS) + Micro-Contrast Depth Relief
 *  - Natural Rainforest Color Grading & Suppression Chromatic Vignette
 */
export class PostProcessingPipeline {
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly compositeMat: THREE.ShaderMaterial;
  private width = 0;
  private height = 0;
  private samples = 4;
  private fboUnsupported = false;

  public constructor() {
    this.compositeMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
        uBloomStrength: { value: 0.28 },
        uSharpness: { value: 0.46 },
        uCombatStress: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        uniform vec2 uTexelSize;
        uniform float uBloomStrength;
        uniform float uSharpness;
        uniform float uCombatStress;

        vec3 brightPass(vec3 c) {
          float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float knee = smoothstep(0.95, 1.8, lum);
          return c * knee;
        }

        vec3 acesFilm(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec2 centerOffset = vUv - 0.5;
          float radial = length(centerOffset);

          float caShift = uCombatStress * radial * 0.008;
          vec3 centerCol;
          centerCol.r = texture2D(tDiffuse, vUv + centerOffset * caShift).r;
          centerCol.g = texture2D(tDiffuse, vUv).g;
          centerCol.b = texture2D(tDiffuse, vUv - centerOffset * caShift).b;

          // Contrast-Adaptive Sharpening (CAS)
          vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexelSize.y)).rgb;
          vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexelSize.y)).rgb;
          vec3 e = texture2D(tDiffuse, vUv + vec2(uTexelSize.x, 0.0)).rgb;
          vec3 w = texture2D(tDiffuse, vUv - vec2(uTexelSize.x, 0.0)).rgb;
          vec3 avgNeighbors = (n + s + e + w) * 0.25;
          vec3 sharpened = centerCol + (centerCol - avgNeighbors) * uSharpness;
          sharpened = max(vec3(0.0), sharpened);

          // Wide 9-tap HDR Sunlight & Muzzle Bloom
          vec3 bloom = brightPass(centerCol) * 0.24;
          vec2 bStep1 = uTexelSize * 3.5;
          vec2 bStep2 = uTexelSize * 8.5;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(bStep1.x, bStep1.y)).rgb) * 0.12;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(-bStep1.x, bStep1.y)).rgb) * 0.12;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(bStep1.x, -bStep1.y)).rgb) * 0.12;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(-bStep1.x, -bStep1.y)).rgb) * 0.12;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(bStep2.x, 0.0)).rgb) * 0.07;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(-bStep2.x, 0.0)).rgb) * 0.07;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(0.0, bStep2.y)).rgb) * 0.07;
          bloom += brightPass(texture2D(tDiffuse, vUv + vec2(0.0, -bStep2.y)).rgb) * 0.07;

          vec3 hdrCombined = sharpened + bloom * uBloomStrength;

          // ACES Filmic + Natural Rainforest Contrast & Subtle Saturation Lift
          vec3 mapped = acesFilm(hdrCombined * 1.05);
          float luma = dot(mapped, vec3(0.299, 0.587, 0.114));
          mapped = mix(vec3(luma), mapped, 1.12);
          mapped = pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));

          float vignette = smoothstep(0.98, 0.36, radial * (1.0 + uCombatStress * 0.35));
          mapped *= mix(0.78, 1.0, vignette);

          gl_FragColor = vec4(mapped, 1.0);
        }
      `,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compositeMat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    msaaSamples: number,
    combatStress: number
  ): void {
    if (this.fboUnsupported) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    const drawingSize = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(1, Math.floor(drawingSize.x));
    const h = Math.max(1, Math.floor(drawingSize.y));

    const canHalfFloat =
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_half_float') ||
        renderer.extensions.has('EXT_color_buffer_float'));
    const maxSamples = renderer.capabilities.maxSamples ?? 0;
    const safeSamples = canHalfFloat ? Math.min(msaaSamples, maxSamples, 4) : 0;
    const texType = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    let recreated = false;
    if (!this.target || this.width !== w || this.height !== h || this.samples !== safeSamples) {
      this.target?.dispose();
      this.width = w;
      this.height = h;
      this.samples = safeSamples;
      this.target = new THREE.WebGLRenderTarget(w, h, {
        type: texType,
        samples: safeSamples,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.compositeMat.uniforms.uTexelSize.value.set(1 / w, 1 / h);
      recreated = true;
    }

    const prevToneMapping = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(this.target);

    if (recreated) {
      const gl = renderer.getContext();
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        this.fboUnsupported = true;
        renderer.setRenderTarget(null);
        renderer.toneMapping = prevToneMapping;
        renderer.render(scene, camera);
        return;
      }
    }

    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    this.compositeMat.uniforms.tDiffuse.value = this.target.texture;
    this.compositeMat.uniforms.uCombatStress.value = combatStress;
    renderer.render(this.quadScene, this.quadCamera);
    renderer.toneMapping = prevToneMapping;
  }

  public dispose(): void {
    this.target?.dispose();
    this.compositeMat.dispose();
  }
}
