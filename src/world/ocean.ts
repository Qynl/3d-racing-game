/**
 * The bay.
 *
 * A large surface that follows the camera. Waves are a small Gerstner stack with
 * analytic normals, the colour comes from the real depth of the seabed sampled out
 * of the baked heightfield, and the foam is driven by that same depth so the swash
 * line always sits exactly where the sand meets the water.
 *
 * Output is linear HDR — the composite/tonemap stage owns the final grade.
 */
import * as THREE from 'three';
import { PALETTE } from '../config';
import type { WorldContext, WorldModule } from './types';

const NEAR_SIZE = 2600;
const NEAR_SEGMENTS = 384;
const FOLLOW_STEP = 32;

/* ------------------------------------------------------------------ shader */

const VERT = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uWaveAmp;
uniform sampler2D uHeight;
uniform float uWorldSize;
uniform float uWorldHalf;

varying vec3 vWorld;
varying vec3 vNormal;
varying float vCrest;

void addWave(vec2 p, float t, vec2 dir, float wavelength, float amp, inout float h, inout vec2 grad) {
  float k = 6.2831853 / wavelength;
  float w = sqrt(9.81 * k);
  float phase = dot(p, dir) * k - t * w;
  h += amp * sin(phase);
  grad += dir * (amp * k * cos(phase));
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p = wp.xz;

  // waves flatten as they run up the sand so the surface never floods the beach
  vec2 huv = clamp((p + uWorldHalf) / uWorldSize, 0.0, 1.0);
  float terrainH = texture2D(uHeight, huv).r;
  float shoreCalm = smoothstep(0.0, 1.8, max(0.0, -terrainH));

  float h = 0.0;
  vec2 grad = vec2(0.0);
  float a = uWaveAmp * mix(0.22, 1.0, shoreCalm);

  addWave(p, uTime, normalize(vec2(0.78, 0.63)), 41.0, 0.130 * a, h, grad);
  addWave(p, uTime, normalize(vec2(0.95, 0.30)), 26.0, 0.085 * a, h, grad);
  addWave(p, uTime, normalize(vec2(0.42, 0.91)), 15.5, 0.050 * a, h, grad);
  addWave(p, uTime, normalize(vec2(0.88, -0.47)), 9.2, 0.026 * a, h, grad);

  wp.y += h;

  vWorld = wp.xyz;
  vCrest = h;
  vec3 n = normalize(vec3(-grad.x * 2.4, 1.0, -grad.y * 2.4));
  vNormal = normalize(mat3(modelMatrix) * n);

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform sampler2D uHeight;
uniform sampler2D uDetail;
uniform float uWorldSize;
uniform float uWorldHalf;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uDeep;
uniform vec3 uAbyss;
uniform vec3 uFoamCol;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uHaze;

varying vec3 vWorld;
varying vec3 vNormal;
varying float vCrest;

void main() {
  vec3 V = normalize(cameraPosition - vWorld);

  /* ---- fine surface detail ------------------------------------------------ */
  vec2 uv1 = vWorld.xz * 0.019 + vec2(uTime * 0.0042, uTime * 0.0030);
  vec2 uv2 = vWorld.xz * 0.052 - vec2(uTime * 0.0070, -uTime * 0.0052);
  vec3 d1 = texture2D(uDetail, uv1).xyz * 2.0 - 1.0;
  vec3 d2 = texture2D(uDetail, uv2).xyz * 2.0 - 1.0;
  vec3 N = normalize(vNormal + vec3(d1.x + d2.x, 0.0, d1.y + d2.y) * 0.62);

  /* ---- depth of the real seabed ------------------------------------------ */
  vec2 huv = clamp((vWorld.xz + uWorldHalf) / uWorldSize, 0.0, 1.0);
  float terrainH = texture2D(uHeight, huv).r;
  float baseDepth = max(0.0, -terrainH);
  float depth = max(0.0, baseDepth + vCrest * 0.55 * smoothstep(0.0, 0.5, baseDepth));

  /* ---- body colour -------------------------------------------------------- */
  vec3 col = mix(uShallow, uMid, smoothstep(0.12, 1.15, depth));
  col = mix(col, uDeep, smoothstep(0.95, 4.6, depth));
  col = mix(col, uAbyss, smoothstep(5.5, 22.0, depth));

  float littoral = 1.0 - smoothstep(0.0, 2.2, depth);
  col = mix(col, uShallow * 1.09, littoral * 0.55);

  // light scattered through the shallow water over bright sand
  float sss = pow(clamp(dot(N, V), 0.0, 1.0), 1.5) * littoral;
  col += vec3(0.10, 0.17, 0.13) * sss;

  /* ---- sky reflection ----------------------------------------------------- */
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.55, R.y));
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
  fres = clamp(fres, 0.025, 0.82);
  col = mix(col, sky, fres * 0.72);

  /* ---- sun ---------------------------------------------------------------- */
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float glint = texture2D(uDetail, vWorld.xz * 0.31 + vec2(uTime * 0.032, -uTime * 0.021)).r;
  float sparkle = smoothstep(0.58, 0.93, glint * 0.6 + d1.x * 0.5 + 0.38);
  float spec = pow(ndh, 240.0) * (0.45 + 2.8 * sparkle);
  float sheen = pow(ndh, 28.0) * 0.14;
  col += uSunColor * (spec + sheen);

  /* ---- foam --------------------------------------------------------------- */
  float n1 = texture2D(uDetail, vWorld.xz * 0.021 + vec2(uTime * 0.008, -uTime * 0.005)).g;
  float n2 = texture2D(uDetail, vWorld.xz * 0.079 - vec2(uTime * 0.016, uTime * 0.011)).r;

  float shore = 1.0 - smoothstep(0.02, 1.15, depth);
  // irregular swash rather than evenly spaced rings
  float pulse = sin(depth * 3.1 - uTime * 1.35 + n1 * 9.0 + n2 * 6.0) * 0.55 + n1 * 0.45 + n2 * 0.3;
  float wash = smoothstep(0.52, 0.95, pulse) * shore;
  float foam = wash * (0.3 + 0.7 * n2);

  // the thin lace right at the waterline
  foam += (1.0 - smoothstep(0.04, 0.40, depth)) * (0.32 + 0.68 * n2) * 0.85;

  // a breaker line rolling in over the shelf
  float band = smoothstep(2.9, 1.75, depth) * smoothstep(0.95, 1.9, depth);
  float breaker = smoothstep(0.55, 0.92, sin(depth * 6.4 - uTime * 1.9 + n1 * 11.0 + n2 * 7.0)) * band;
  foam = clamp(foam + breaker * 0.3, 0.0, 1.0);
  // never paint foam on dry sand
  foam *= smoothstep(0.0, 0.06, baseDepth);

  vec3 foamCol = uFoamCol * (0.84 + 0.24 * n2) + uSunColor * 0.07;
  col = mix(col, foamCol, clamp(foam, 0.0, 0.94));

  /* ---- haze + alpha ------------------------------------------------------- */
  float dist = length(cameraPosition - vWorld);
  float fog = 1.0 - exp(-pow(dist * 0.00115, 2.0));
  fog = clamp(fog, 0.0, 1.0);
  col = mix(col, uHaze, fog);

  float alpha = mix(0.16, 0.97, smoothstep(0.0, 1.7, depth));
  alpha = max(alpha, foam);
  alpha = mix(alpha, 1.0, fog);

  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

/* ------------------------------------------------------- detail normal map */

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash2(ix: number, iy: number, period: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return fract(h);
}

function tileNoise(x: number, y: number, period: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, period);
  const b = hash2(x0 + 1, y0, period);
  const c = hash2(x0, y0 + 1, period);
  const d = hash2(x0 + 1, y0 + 1, period);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Tileable ripple normal map generated from wrapped value noise. */
function makeDetailTexture(size = 256): THREE.DataTexture {
  const heights = new Float32Array(size * size);
  let min = Infinity;
  let max = -Infinity;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 0.55;
      let freq = 4;
      for (let o = 0; o < 5; o++) {
        v += amp * tileNoise((x / size) * freq, (y / size) * freq, freq);
        amp *= 0.5;
        freq *= 2;
      }
      heights[y * size + x] = v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }

  const span = max - min || 1;
  for (let i = 0; i < heights.length; i++) heights[i] = (heights[i] - min) / span;

  const data = new Uint8Array(size * size * 4);
  const strength = 3.2;
  const sample = (x: number, y: number) =>
    heights[(((y % size) + size) % size) * size + (((x % size) + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * size + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * 0.5 + 0.5) * 255;
      data[i + 2] = (nz * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* --------------------------------------------------------- height -> texture */

/** Half-float R texture of the terrain, so the shader knows the true seabed depth. */
function makeHeightTexture(ctx: WorldContext): THREE.DataTexture {
  const hf = ctx.heightfield;
  const w = hf.stride;
  const h = hf.stride;
  const half = new Uint16Array(w * h);
  for (let i = 0; i < hf.data.length; i++) {
    half[i] = THREE.DataUtils.toHalfFloat(hf.data[i]);
  }
  const tex = new THREE.DataTexture(half, w, h, THREE.RedFormat, THREE.HalfFloatType);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/* -------------------------------------------------------------------- build */

export function buildOcean(ctx: WorldContext): WorldModule {
  const group = new THREE.Group();
  group.name = 'ocean';

  const heightTex = makeHeightTexture(ctx);
  const detailTex = makeDetailTexture(256);

  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uWaveAmp: { value: 1 },
    uHeight: { value: heightTex },
    uDetail: { value: detailTex },
    uWorldSize: { value: ctx.heightfield.size },
    uWorldHalf: { value: ctx.heightfield.half },
    uSunDir: { value: ctx.sunDir.clone() },
    uSunColor: { value: new THREE.Color(PALETTE.sunDisc) },
    uShallow: { value: new THREE.Color(PALETTE.waterShallow) },
    uMid: { value: new THREE.Color(PALETTE.waterMid) },
    uDeep: { value: new THREE.Color(PALETTE.waterDeep) },
    uAbyss: { value: new THREE.Color(PALETTE.waterAbyss) },
    uFoamCol: { value: new THREE.Color(PALETTE.foam) },
    uSkyMid: { value: new THREE.Color(PALETTE.skyMid) },
    uSkyHorizon: { value: new THREE.Color(PALETTE.skyHorizon) },
    uHaze: { value: new THREE.Color(PALETTE.haze) },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });

  const geometry = new THREE.PlaneGeometry(NEAR_SIZE, NEAR_SIZE, NEAR_SEGMENTS, NEAR_SEGMENTS);
  geometry.rotateX(-Math.PI / 2);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.position.y = 0;
  group.add(mesh);

  let time = 0;

  return {
    group,
    update(dt: number, elapsed: number, camera?: THREE.Camera) {
      time = Math.min(time + dt, 100000);
      uniforms.uTime.value = time;
      void elapsed;

      if (camera) {
        // keep the detailed patch centred on the viewer; the haze hides its edge
        mesh.position.x = Math.round(camera.position.x / FOLLOW_STEP) * FOLLOW_STEP;
        mesh.position.z = Math.round(camera.position.z / FOLLOW_STEP) * FOLLOW_STEP;
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      heightTex.dispose();
      detailTex.dispose();
    },
  };
}
