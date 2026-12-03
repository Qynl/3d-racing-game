/**
 * The ground.
 *
 * One mesh, painted by the heightfield, then pushed hard in the shader: macro colour
 * variation so no beach reads as one flat fill, anisotropic wind ripples near the
 * waterline, a damp-sand band that goes glossy, and 512 grain/roughness/albedo maps so
 * the sand holds up at arm's length. All displacement is cosmetic (a few centimetres)
 * so the walking controller's heightfield contract stays exact.
 */
import * as THREE from 'three';
import { Noise, clamp, smoothstep } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';

export function buildTerrain(ctx: WorldContext): WorldModule {
  const { heightfield: hf, quality } = ctx;
  const seg = quality.terrainSegments;
  const size = hf.size;

  const geometry = new THREE.PlaneGeometry(size, size, seg, seg);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const wet = new Float32Array(pos.count);
  const color = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };

  const micro = new Noise(5150);
  const macro = new Noise(8821);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = hf.heightAt(x, z);

    /* ---------------------------------------------------- geometric micro-relief */
    // A few centimetres of grain everywhere, then wind ripples in the dry sand band.
    const grain = micro.noise2(x * 1.9, z * 1.9) * 0.018 + micro.noise2(x * 6.1, z * 6.1) * 0.006;
    const band = smoothstep(0.12, 0.9, y) * (1 - smoothstep(2.1, 3.4, y));
    const warp = micro.fbm(x * 0.14 + 4, z * 0.14 - 2, 2) * 3.4;
    const ripple =
      Math.sin(x * 0.95 + z * 0.42 + warp) * 0.042 +
      Math.sin(x * 0.47 - z * 0.9 + warp * 1.7) * 0.017;
    y += grain + ripple * band;

    pos.setY(i, y);

    /* ------------------------------------------------------------ vertex colour */
    hf.colorAt(x, z, color);

    // Macro variation: two frequencies of light/dark so big areas breathe.
    const m1 = macro.fbm(x * 0.012 + 9, z * 0.012 - 3, 3);
    const m2 = macro.fbm(x * 0.055 - 4, z * 0.055 + 7, 2);
    const macroLift = clamp(1 + m1 * 0.14 + m2 * 0.07, 0.78, 1.18);

    color.getHSL(hsl);
    color.setHSL(
      hsl.h + m2 * 0.004,
      clamp(hsl.s * 1.16, 0, 1),
      clamp(hsl.l * macroLift, 0, 0.94),
    );

    // Wind-winnowed pale streaks on the dry sand, darker shell/pebble speckle.
    const sandBand = smoothstep(0.5, 1.6, y) * (1 - smoothstep(2.2, 3.2, y));
    const streak = Math.max(0, micro.fbm(x * 0.35, z * 0.09, 2));
    color.offsetHSL(0.004, -0.02, streak * 0.045 * sandBand);

    const speck = Math.sin(x * 37.7 + z * 91.3) * Math.sin(x * 17.1 - z * 23.9);
    if (speck > 0.992) color.offsetHSL(0, -0.05, -0.13);
    else if (speck < -0.994) color.offsetHSL(0, -0.03, 0.07);

    // A hint of cool reflection in the damp band, warm light on the dry sand.
    const damp = 1 - smoothstep(0.1, 1.1, y);
    color.offsetHSL(-0.006, 0.01 * damp, -0.06 * damp);

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;

    // Wetness attribute: 1 on the damp sand, fading out as the beach dries.
    wet[i] = clamp(1 - smoothstep(0.05, 1.35, y + m2 * 0.15), 0, 1);
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aWet', new THREE.BufferAttribute(wet, 1));
  geometry.computeVertexNormals();

  const maps = makeDetailMaps();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: maps.roughness,
    map: maps.albedo,
    envMapIntensity: 0.45,
    dithering: true,
  });

  material.map!.repeat.set(300, 300);
  material.normalMap!.repeat.set(170, 170);
  material.roughnessMap!.repeat.set(210, 210);

  // Damp sand reads wetter: drop roughness where aWet is high.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aWet;\nvarying float vWet;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet = aWet;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWet;')
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, roughnessFactor * 0.34, vWet);',
      );
  };
  material.customProgramCacheKey = () => 'kolea-terrain-wet';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  mesh.name = 'terrain';

  const group = new THREE.Group();
  group.name = 'terrain';
  group.add(mesh);

  return {
    group,
    dispose() {
      geometry.dispose();
      material.dispose();
      maps.albedo.dispose();
      maps.normal.dispose();
      maps.roughness.dispose();
    },
  };
}

/* ------------------------------------------------------------------ maps ---- */

const TAU = Math.PI * 2;

/** Periodic value noise on an integer lattice, so the texture tiles seamlessly. */
function tileNoise(x: number, y: number, period: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (n: number) => ((n % period) + period) % period;
  const h = (a: number, b: number) => {
    const s = Math.sin(wrap(a) * 127.1 + wrap(b) * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const a = h(xi, yi);
  const b = h(xi + 1, yi);
  const c = h(xi, yi + 1);
  const d = h(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function makeDetailMaps() {
  const S = 512;
  const height = new Float32Array(S * S);

  // Anisotropic wind ripples: long crests running across the beach, warped at a
  // lower frequency so the pattern never reads as a stripe.
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const warp =
        Math.sin(TAU * (2 * v + 0.5 * u)) * 0.55 +
        Math.sin(TAU * (5 * v - 2 * u) + 1.7) * 0.3;
      const crest = Math.sin(TAU * (13 * u + 3 * v) + warp * 1.9);
      const fine = Math.sin(TAU * (31 * u - 7 * v) + warp * 3.1) * 0.35;
      const grain =
        tileNoise(u * 96, v * 96, 96) * 0.32 + tileNoise(u * 220, v * 220, 220) * 0.18;
      height[y * S + x] = crest * 0.5 + fine * 0.3 + grain * 0.55;
    }
  }

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = albedoCanvas.height = S;
  const actx = albedoCanvas.getContext('2d')!;
  const albedo = actx.createImageData(S, S);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = S;
  const rctx = roughCanvas.getContext('2d')!;
  const rough = rctx.createImageData(S, S);

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = normalCanvas.height = S;
  const nctx = normalCanvas.getContext('2d')!;
  const normal = nctx.createImageData(S, S);

  // Sparse shell and coral speckle, in tile space so it repeats cleanly.
  const speck = (x: number, y: number) => {
    const s = Math.sin((x * 12.9898 + y * 78.233) * 0.017) * 43758.5453;
    return s - Math.floor(s);
  };

  const sample = (x: number, y: number) =>
    height[(((y % S) + S) % S) * S + (((x % S) + S) % S)];

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const h = height[y * S + x];

      // albedo: fine grain around neutral, with a few brighter shell flecks
      const g = clamp(0.945 + h * 0.05, 0.88, 1);
      const fleck = speck(x, y);
      const fleckLift = fleck > 0.9975 ? 0.1 : fleck < 0.0045 ? -0.1 : 0;
      const vA = clamp(g + fleckLift, 0.72, 1) * 255;
      albedo.data[i] = vA;
      albedo.data[i + 1] = vA * (0.995 + fleck * 0.01);
      albedo.data[i + 2] = vA * 0.985;
      albedo.data[i + 3] = 255;

      // roughness: sand is matte, with slightly smoother ripple troughs
      const r = clamp(0.97 + h * -0.12 + tileNoise(x / 8, y / 8, S / 8) * 0.06, 0.72, 1) * 255;
      rough.data[i] = r;
      rough.data[i + 1] = r;
      rough.data[i + 2] = r;
      rough.data[i + 3] = 255;

      // normal from the ripple height field
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * 2.6;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * 2.6;
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      normal.data[i] = (nx * 0.5 + 0.5) * 255;
      normal.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      normal.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      normal.data[i + 3] = 255;
    }
  }

  actx.putImageData(albedo, 0, 0);
  rctx.putImageData(rough, 0, 0);
  nctx.putImageData(normal, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.wrapS = albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = 8;

  const roughnessTex = new THREE.CanvasTexture(roughCanvas);
  roughnessTex.wrapS = roughnessTex.wrapT = THREE.RepeatWrapping;
  roughnessTex.colorSpace = THREE.NoColorSpace;
  roughnessTex.anisotropy = 8;

  const normalTex = new THREE.CanvasTexture(normalCanvas);
  normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.anisotropy = 8;

  return { albedo: albedoTex, normal: normalTex, roughness: roughnessTex };
}
