/**
 * Render stack: HDR scene → bloom on the brightest highlights → ACES + sRGB output →
 * a small grade pass (vignette, grain, micro-aberration, warm highlights).
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GRADE, type QualityTier } from '../config';
import { attachPerf, type PerfHandle } from './perf';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: GRADE.vignette },
    uGrain: { value: GRADE.grain },
    uAberration: { value: 0.0016 },
    uSaturation: { value: GRADE.saturation },
    uContrast: { value: GRADE.contrast },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uAberration;
    uniform float uSaturation;
    uniform float uContrast;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      vec2 d = uv - 0.5;
      float r2 = dot(d, d);

      // a whisper of lens separation at the corners
      float ab = uAberration * r2 * 2.0;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + d * ab).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - d * ab).b;

      // contrast + saturation
      col = (col - 0.5) * uContrast + 0.5;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSaturation);

      // warm the highlights, cool the shadows very slightly
      col = mix(col, col * vec3(0.975, 0.998, 1.025), (1.0 - l) * 0.3);
      col = mix(col, col * vec3(1.045, 1.005, 0.945), l * 0.4);

      // vignette
      float vig = smoothstep(0.18, 0.95, r2 * 1.9);
      col *= 1.0 - uVignette * vig;

      // film grain (also dithers the gradients)
      float n = rand(uv * vec2(1920.0, 1080.0) + fract(uTime) * 91.7) - 0.5;
      col += n * uGrain;

      // keep the very top end from clipping to pure white
      col = col - 0.02 * smoothstep(0.85, 1.0, l);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export interface PostStack {
  composer: EffectComposer;
  render(dt: number): void;
  setSize(width: number, height: number): void;
  dispose(): void;
}

export function createPostFX(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  quality: QualityTier,
): PostStack {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = GRADE.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: quality.msaa,
    depthBuffer: true,
  });
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;

  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(size.x / renderer.getPixelRatio(), size.y / renderer.getPixelRatio());

  composer.addPass(new RenderPass(scene, camera));

  let bloom: UnrealBloomPass | null = null;
  if (quality.bloom) {
    bloom = new UnrealBloomPass(
      new THREE.Vector2(size.x * 0.5, size.y * 0.5),
      GRADE.bloomStrength,
      GRADE.bloomRadius,
      GRADE.bloomThreshold,
    );
    composer.addPass(bloom);
  }

  composer.addPass(new OutputPass());

  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  // The profiler rides along with the render stack: it has the renderer, the scene
  // and the camera here, so no game-loop code has to know about it. `?stats=1` opens
  // the overlay and F3 toggles it; `window.__covePerf` is always available.
  const perf: PerfHandle = attachPerf(renderer, scene, camera, {
    adaptive: true,
    setBloom: (on) => {
      if (bloom) bloom.enabled = on;
    },
    onPixelRatio: (ratio) => {
      composer.setPixelRatio(ratio);
      const size = renderer.getSize(new THREE.Vector2());
      composer.setSize(size.x, size.y);
      bloom?.setSize(size.x * 0.5, size.y * 0.5);
    },
  });

  let time = 0;

  return {
    composer,
    render(dt: number) {
      time += dt;
      grade.uniforms.uTime.value = time;
      const t0 = performance.now();
      composer.render(dt);
      perf.noteRender(performance.now() - t0);
    },
    setSize(width: number, height: number) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
      bloom?.setSize(width * 0.5, height * 0.5);
    },
    dispose() {
      composer.dispose();
      target.dispose();
      grade.dispose();
      bloom?.dispose();
    },
  };
}
