/**
 * Ground cover for the cove: three instanced systems (lush grass, dry dune tufts and
 * low coastal groundcover) sharing one wind shader. Thousands of clumps, three draw
 * calls, no shadows — this is what keeps the island from reading as bare sand.
 */
import * as THREE from 'three';
import { PALETTE } from '../config';
import type { Heightfield } from './heightfield';
import type { WorldContext, WorldModule } from './types';
import { isCity } from './cityplan';

interface Placement {
  x: number;
  z: number;
  y: number;
  scale: number;
  rot: number;
  tint: number;
}

interface WindUniforms {
  uTime: { value: number };
  uSway: { value: number };
  uFadeNear: { value: number };
  uFadeFar: { value: number };
  uHeight: { value: number };
}

export function buildGrass(ctx: WorldContext): WorldModule {
  const { heightfield: hf, quality, rng } = ctx;
  const group = new THREE.Group();
  group.name = 'grass';

  const clock: WindUniforms = {
    uTime: { value: 0 },
    uSway: { value: 0 },
    uFadeNear: { value: 0 },
    uFadeFar: { value: 0 },
    uHeight: { value: 1 },
  };

  const lush = makeGrassSystem(
    hf,
    rng,
    quality.grassClumps,
    {
      blades: 9,
      spread: 0.3,
      height: 0.36,
      root: new THREE.Color(0x2c4a1e),
      tip: new THREE.Color(0xb7d46a),
      width: 0.036,
    },
    {
      minH: 2.6,
      maxH: 62,
      maxSlope: 0.5,
      biomes: ['grass', 'scrub'],
      scale: [0.72, 1.5],
      wind: { sway: 0.2, fadeNear: 46, fadeFar: 118 },
      avoidTown: true,
    },
    clock,
  );
  if (lush) group.add(lush);

  const dune = makeGrassSystem(
    hf,
    rng,
    Math.round(quality.grassClumps * 0.16),
    {
      blades: 7,
      spread: 0.3,
      height: 0.34,
      root: new THREE.Color(0x6b6134),
      tip: new THREE.Color(0xe6d7a0),
      width: 0.028,
    },
    {
      minH: 1.15,
      maxH: 4.6,
      maxSlope: 0.4,
      biomes: ['sand'],
      scale: [0.55, 1.15],
      wind: { sway: 0.24, fadeNear: 52, fadeFar: 132 },
      avoidTown: true,
    },
    clock,
  );
  if (dune) group.add(dune);

  const cover = makeCoverSystem(hf, rng, Math.round(quality.grassClumps * 0.3), clock);
  if (cover) group.add(cover);

  return {
    group,
    update(_dt: number, elapsed: number) {
      clock.uTime.value = elapsed;
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      group.clear();
    },
  };
}

/* ------------------------------------------------------------------ systems */

interface GrassOptions {
  blades: number;
  spread: number;
  height: number;
  root: THREE.Color;
  tip: THREE.Color;
  width: number;
}

interface ScatterOptions {
  minH: number;
  maxH: number;
  maxSlope: number;
  biomes: Array<'sand' | 'grass' | 'scrub' | 'rock' | 'wetSand' | 'water'>;
  scale: [number, number];
  wind: { sway: number; fadeNear: number; fadeFar: number };
  avoidTown: boolean;
}

function makeGrassSystem(
  hf: Heightfield,
  rng: () => number,
  count: number,
  geometryOptions: GrassOptions,
  scatter: ScatterOptions,
  clock: WindUniforms,
): THREE.InstancedMesh | null {
  const placements = sample(hf, rng, count, scatter);
  if (placements.length === 0) return null;

  const geometry = createBladeCluster(rng, geometryOptions);
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: false,
  });
  material.dithering = true;
  applyWind(
    material,
    {
      uTime: clock.uTime,
      uSway: { value: scatter.wind.sway },
      uFadeNear: { value: scatter.wind.fadeNear },
      uFadeFar: { value: scatter.wind.fadeFar },
      uHeight: { value: geometryOptions.height },
    },
    'kolea-grass-blades',
  );

  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  mesh.name = 'grass-clumps';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    quat.setFromAxisAngle(up, p.rot);
    pos.set(p.x, p.y, p.z);
    scale.set(p.scale, p.scale * (0.85 + (p.tint - 1) * 0.6), p.scale);
    matrix.compose(pos, quat, scale);
    mesh.setMatrixAt(i, matrix);

    // Per-instance tint: slight warm/cool and lightness variation keeps big fields
    // from looking like one flat colour.
    color.setHSL(0.24 + (p.tint - 1) * 0.035, 0.42, 0.52 + (p.tint - 1) * 0.16);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return mesh;
}

/** Low rosettes and creeping groundcover near the dunes and the village. */
function makeCoverSystem(
  hf: Heightfield,
  rng: () => number,
  count: number,
  clock: WindUniforms,
): THREE.InstancedMesh | null {
  const placements = sample(hf, rng, count, {
    minH: 1.1,
    maxH: 26,
    maxSlope: 0.42,
    biomes: ['sand', 'grass'],
    scale: [0.55, 1.25],
    wind: { sway: 0.05, fadeNear: 30, fadeFar: 78 },
    avoidTown: false,
  });
  if (placements.length === 0) return null;

  const geometry = createRosette(rng);
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  material.dithering = true;
  applyWind(
    material,
    {
      uTime: clock.uTime,
      uSway: { value: 0.035 },
      uFadeNear: { value: 30 },
      uFadeFar: { value: 78 },
      uHeight: { value: 0.16 },
    },
    'kolea-grass-cover',
  );

  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  mesh.name = 'groundcover';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const axis = new THREE.Vector3();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    // lie mostly flat, tilted by the local slope so leaves hug the ground
    const n = hf.normalAt(p.x, p.z);
    axis.set(n.z, 0, -n.x).normalize();
    if (!Number.isFinite(axis.x) || axis.lengthSq() < 0.01) axis.set(1, 0, 0);
    quat.setFromAxisAngle(axis, Math.acos(THREE.MathUtils.clamp(n.y, -1, 1)));
    quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot));

    pos.set(p.x, p.y + 0.01, p.z);
    scale.set(p.scale, 1, p.scale);
    matrix.compose(pos, quat, scale);
    mesh.setMatrixAt(i, matrix);

    color.setHSL(0.27 + (p.tint - 1) * 0.03, 0.44, 0.3 + (p.tint - 1) * 0.12);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return mesh;
}

/* --------------------------------------------------------------- scattering */

function sample(
  hf: Heightfield,
  rng: () => number,
  count: number,
  options: ScatterOptions,
): Placement[] {
  const out: Placement[] = [];
  const maxAttempts = Math.max(400, count * 26);
  const limit = 330;
  let attempts = 0;

  while (out.length < count && attempts < maxAttempts) {
    attempts++;
    const x = (rng() * 2 - 1) * limit;
    const z = (rng() * 2 - 1) * limit;

    const h = hf.heightAt(x, z);
    if (h < options.minH || h > options.maxH) continue;

    if (options.avoidTown && isPaved(x, z)) continue;

    const slope = hf.slopeAt(x, z);
    if (slope > options.maxSlope) continue;

    const biome = hf.biomeAt(x, z);
    if (!options.biomes.includes(biome as ScatterOptions['biomes'][number])) continue;

    // Reject the steep lip at the back of the beach where blades read as floating.
    if (biome === 'sand' && slope > 0.3) continue;

    out.push({
      x,
      z,
      y: h - 0.03,
      scale: THREE.MathUtils.lerp(options.scale[0], options.scale[1], rng()),
      rot: rng() * Math.PI * 2,
      tint: 0.82 + rng() * 0.36,
    });
  }

  return out;
}

/** Road corridor, plaza and beach car park — no grass through the paving. */
function isPaved(x: number, z: number): boolean {
  // The whole city platform is paved, planted or built: no wild grass clumps.
  if (isCity(x, z)) return true;
  if (Math.abs(x) < 146) {
    // main street
    if (z > 38 && z < 66) return true;
    // plaza
    if (x > 6 && x < 52 && z > 22 && z < 52) return true;
    // car park at the end of the beach road
    if (x > -46 && x < 6 && z > 84 && z < 106) return true;
  }
  return false;
}

/* -------------------------------------------------------------- geometry */

function createBladeCluster(rng: () => number, options: GrassOptions): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const root = new THREE.Color();
  const tip = new THREE.Color();
  const c = new THREE.Color();
  let base = 0;

  for (let b = 0; b < options.blades; b++) {
    const angle = rng() * Math.PI * 2;
    const radius = Math.sqrt(rng()) * options.spread;
    const cx = Math.cos(angle) * radius;
    const cz = Math.sin(angle) * radius;

    const height = options.height * (0.62 + rng() * 0.62);
    const width = options.width * (0.75 + rng() * 0.5);
    const facing = rng() * Math.PI;
    const dirX = Math.cos(facing);
    const dirZ = Math.sin(facing);
    const bendX = (rng() - 0.5) * 0.42;
    const bendZ = (rng() - 0.5) * 0.42;

    // Root colour shifts per blade so a clump is not one uniform green.
    root.copy(options.root).offsetHSL((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.1, (rng() - 0.5) * 0.05);
    tip.copy(options.tip).offsetHSL((rng() - 0.5) * 0.04, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.06);

    const rows = [0, 0.5, 1];
    const widths = [width, width * 0.62, 0];

    for (let r = 0; r < rows.length; r++) {
      const t = rows[r];
      const px = cx + bendX * t * t * height;
      const pz = cz + bendZ * t * t * height;
      const py = height * t;
      const w = widths[r];

      c.copy(root).lerp(tip, Math.pow(t, 0.82));

      if (r === rows.length - 1) {
        positions.push(px, py, pz);
        colors.push(c.r, c.g, c.b);
      } else {
        positions.push(px + dirX * w, py, pz + dirZ * w);
        positions.push(px - dirX * w, py, pz - dirZ * w);
        colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }

    const a0 = base;
    const b0 = base + 1;
    const a1 = base + 2;
    const b1 = base + 3;
    const tipIndex = base + 4;
    indices.push(a0, b0, b1, a0, b1, a1, a1, b1, tipIndex);

    base += 5;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function createRosette(rng: () => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const inner = new THREE.Color(0x33502a);
  const outer = new THREE.Color(0x6d8f42);
  const c = new THREE.Color();

  const leaves = 7;
  positions.push(0, 0.03, 0);
  colors.push(inner.r, inner.g, inner.b);

  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + rng() * 0.35;
    const len = 0.1 + rng() * 0.07;
    const w = 0.032 + rng() * 0.018;
    const lift = 0.04 + rng() * 0.05;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz * w;
    const pz = dx * w;

    c.copy(outer).offsetHSL((rng() - 0.5) * 0.03, 0, (rng() - 0.5) * 0.08);

    positions.push(px, lift, pz);
    positions.push(-px, lift, -pz);
    positions.push(dx * len, lift * 0.35, dz * len);
    colors.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);

    const b = 1 + i * 3;
    indices.push(0, b, b + 1, b + 1, b, b + 2, b, b + 1, b + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/* ---------------------------------------------------------------- shaders */

function applyWind(
  material: THREE.Material,
  uniforms: WindUniforms,
  cacheKey: string,
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSway = uniforms.uSway;
    shader.uniforms.uFadeNear = uniforms.uFadeNear;
    shader.uniforms.uFadeFar = uniforms.uFadeFar;
    shader.uniforms.uHeight = uniforms.uHeight;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uSway;
        uniform float uFadeNear;
        uniform float uFadeFar;
        uniform float uHeight;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>

        #ifdef USE_INSTANCING
          vec3 instOrigin = instanceMatrix[3].xyz;
          float phase = instOrigin.x * 0.37 + instOrigin.z * 0.53;
          float heightT = clamp(position.y / max(uHeight, 0.001), 0.0, 1.0);
          float gust = 0.55 + 0.45 * sin(uTime * 0.31 + instOrigin.x * 0.02);
          float bend = sin(uTime * 1.35 + phase) * 0.6
                     + sin(uTime * 2.93 + phase * 1.7) * 0.24
                     + gust;
          transformed.x += bend * heightT * heightT * uSway;
          transformed.z += bend * heightT * heightT * uSway * 0.55;
          transformed.x += sin(uTime * 4.7 + phase + position.y * 5.0) * 0.012 * heightT;

          float camDist = distance(instOrigin, cameraPosition);
          float fade = 1.0 - smoothstep(uFadeNear, uFadeFar, camDist);
          transformed *= fade;
        #endif
        `,
      );
  };
  material.customProgramCacheKey = () => cacheKey;
}
