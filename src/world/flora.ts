/**
 * Understory: wind-blown grass, scrub, ferns, monstera and hibiscus. All instanced,
 * all procedural, so the island reads lush without a megabyte of textures.
 */
import * as THREE from 'three';
import { mulberry32, Noise, clamp } from '../engine/noise';
import { PALETTE } from '../config';
import type { WorldContext, WorldModule } from './types';
import { isCity } from './cityplan';

const GRASS_HEIGHT = 0.42;

export function buildFlora(ctx: WorldContext): WorldModule {
  const { heightfield: hf, quality } = ctx;
  const rng = mulberry32(Math.floor(ctx.rng() * 1e8));
  const noise = new Noise(3311);
  const group = new THREE.Group();
  group.name = 'flora';

  const uniforms = { uTime: { value: 0 } };
  const disposables: Array<{ dispose(): void }> = [];

  const leafMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.65,
  });
  addWind(leafMat, uniforms, 0.16, 1.6);
  disposables.push(leafMat);

  const grassMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.5,
  });
  addWind(grassMat, uniforms, 0.22, GRASS_HEIGHT);
  disposables.push(grassMat);

  /* ------------------------------------------------------------- grass */
  const grassGeos = [makeGrassClump(rng, 0), makeGrassClump(rng, 1), makeGrassClump(rng, 2)];
  const grassPlacements: Array<{ v: number; x: number; z: number; y: number; s: number; rot: number }> = [];
  const cell = 5.2;
  const reach = 300;
  for (let gx = -reach; gx < reach; gx += cell) {
    for (let gz = -reach; gz < reach; gz += cell) {
      const x = gx + (rng() - 0.5) * cell;
      const z = gz + (rng() - 0.5) * cell;
      if (Math.hypot(x, z - 150) < 8) continue;
      if (isCity(x, z)) continue;
      const h = hf.heightAt(x, z);
      if (h < 2.4) continue;
      const biome = hf.biomeAt(x, z);
      if (biome !== 'grass' && biome !== 'scrub') continue;
      if (hf.slopeAt(x, z) > 0.46) continue;
      const density = noise.fbm(x * 0.035, z * 0.035, 3) * 0.5 + 0.5;
      if (rng() > density * 1.15) continue;
      grassPlacements.push({
        v: (rng() * grassGeos.length) | 0,
        x,
        z,
        y: h,
        s: 0.7 + rng() * 0.8,
        rot: rng() * Math.PI * 2,
      });
    }
  }

  const grassCounts = new Array(grassGeos.length).fill(0);
  for (const p of grassPlacements) grassCounts[p.v]++;
  const maxGrass = Math.min(quality.grassClumps, 16000);
  const grassLimit = Math.min(1, maxGrass / Math.max(1, grassPlacements.length));

  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const tint = new THREE.Color();

    for (let v = 0; v < grassGeos.length; v++) {
      const subset = grassPlacements.filter((p) => p.v === v);
      const count = Math.floor(subset.length * grassLimit);
      if (count <= 0) continue;
      const mesh = new THREE.InstancedMesh(grassGeos[v], grassMat, count);
      mesh.receiveShadow = true;
      mesh.name = `grass-${v}`;
      for (let i = 0; i < count; i++) {
        const p = subset[i];
        e.set(0, p.rot, 0);
        q.setFromEuler(e);
        pos.set(p.x, p.y - 0.02, p.z);
        scl.set(p.s, p.s * (0.8 + rng() * 0.5), p.s);
        m.compose(pos, q, scl);
        mesh.setMatrixAt(i, m);
        const t = 0.82 + rng() * 0.36;
        tint.setRGB(t * 0.94, t, t * 0.8);
        mesh.setColorAt(i, tint);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      group.add(mesh);
      disposables.push(mesh);
    }
  }

  /* ------------------------------------------------------------- scrub + ferns */
  const shrubGeos = [makeShrub(rng, noise, 0), makeShrub(rng, noise, 1), makeShrub(rng, noise, 2), makeShrub(rng, noise, 3)];
  const fernGeos = [makeFern(rng, noise, 0), makeFern(rng, noise, 1)];

  const scatterPoints = (count: number, minH: number, maxH: number, biomes: string[], maxSlope: number) => {
    const out: Array<{ x: number; z: number; y: number }> = [];
    let guard = 0;
    while (out.length < count && guard < count * 60) {
      guard++;
      const x = (rng() * 2 - 1) * 300;
      const z = (rng() * 2 - 1) * 290;
      if (Math.hypot(x, z - 150) < 12) continue;
      if (isCity(x, z)) continue;
      const h = hf.heightAt(x, z);
      if (h < minH || h > maxH) continue;
      if (!biomes.includes(hf.biomeAt(x, z))) continue;
      if (hf.slopeAt(x, z) > maxSlope) continue;
      out.push({ x, z, y: h });
    }
    return out;
  };

  const shrubs = scatterPoints(Math.min(quality.shrubs, 620), 2.2, 30, ['grass', 'scrub'], 0.45);
  const ferns = scatterPoints(Math.min(quality.shrubs * 0.45, 260), 3, 26, ['grass', 'scrub'], 0.4);

  placeInstances(group, shrubGeos, shrubs, leafMat, rng, 0.75, 1.5, disposables);
  placeInstances(group, fernGeos, ferns, leafMat, rng, 0.7, 1.3, disposables);

  /* ------------------------------------------------------------- hibiscus */
  const flowerGeo = makeFlower(rng);
  const flowerMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.9,
  });
  addWind(flowerMat, uniforms, 0.05, 1.0);
  disposables.push(flowerMat);

  const flowers: Array<{ x: number; z: number; y: number }> = [];
  for (const s of shrubs) {
    const n = rng() < 0.35 ? 1 + ((rng() * 3) | 0) : 0;
    for (let i = 0; i < n; i++) {
      flowers.push({ x: s.x + (rng() - 0.5) * 1.4, z: s.z + (rng() - 0.5) * 1.4, y: s.y + 0.55 + rng() * 0.55 });
    }
  }
  placeInstances(group, [flowerGeo], flowers, flowerMat, rng, 0.6, 1.1, disposables, false);

  /* ------------------------------------------------------------- beach runners */
  const runnerGeo = makeMorningGlory(rng);
  const runners = scatterPoints(180, 0.6, 2.8, ['sand', 'wetSand', 'grass'], 0.3);
  placeInstances(group, [runnerGeo], runners, leafMat, rng, 0.8, 1.6, disposables, false);

  return {
    group,
    update(_dt, elapsed) {
      uniforms.uTime.value = elapsed;
    },
    dispose() {
      for (const g of [...grassGeos, ...shrubGeos, ...fernGeos, flowerGeo, runnerGeo]) g.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

/* ------------------------------------------------------------------ helpers */

function placeInstances(
  group: THREE.Group,
  geos: THREE.BufferGeometry[],
  points: Array<{ x: number; z: number; y: number }>,
  material: THREE.Material,
  rng: () => number,
  minScale: number,
  maxScale: number,
  disposables: Array<{ dispose(): void }>,
  randomY = true,
) {
  const buckets: number[][] = geos.map(() => []);
  points.forEach((_, i) => buckets[(rng() * geos.length) | 0].push(i));

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const tint = new THREE.Color();

  geos.forEach((geo, v) => {
    const indices = buckets[v];
    if (!indices.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, indices.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `flora-${v}`;
    indices.forEach((pi, i) => {
      const p = points[pi];
      e.set(0, randomY ? rng() * Math.PI * 2 : 0, 0);
      q.setFromEuler(e);
      pos.set(p.x, p.y - 0.05, p.z);
      const s = minScale + rng() * (maxScale - minScale);
      scl.set(s * (0.9 + rng() * 0.2), s, s * (0.9 + rng() * 0.2));
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      const t = 0.85 + rng() * 0.3;
      tint.setRGB(t * 0.95, t, t * 0.86);
      mesh.setColorAt(i, tint);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
    disposables.push(mesh);
  });
}

function addWind(
  material: THREE.MeshStandardMaterial,
  uniforms: { uTime: { value: number } },
  strength: number,
  heightScale: number,
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;`)
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3( position );
         #ifdef USE_INSTANCING
           vec3 floraOrigin = instanceMatrix[3].xyz;
         #else
           vec3 floraOrigin = vec3(0.0);
         #endif
         float floraBend = clamp(position.y / ${heightScale.toFixed(3)}, 0.0, 1.0);
         floraBend *= floraBend;
         float gustA = sin(uTime * 1.35 + floraOrigin.x * 0.07 + floraOrigin.z * 0.05);
         float gustB = sin(uTime * 0.42 + floraOrigin.z * 0.02) * 0.5 + 0.5;
         transformed.x += gustA * floraBend * ${(strength * (1 + 0.5)).toFixed(3)} * (0.55 + gustB * 0.45);
         transformed.z += cos(uTime * 1.07 + floraOrigin.x * 0.04) * floraBend * ${(strength * 0.7).toFixed(3)};`,
      );
  };
  material.customProgramCacheKey = () => `flora-wind-${strength}-${heightScale}`;
}

function makeGrassClump(rng: () => number, variant: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const blades = 5 + ((rng() * 3) | 0);
  const root = new THREE.Color(PALETTE.grassShade);
  const tip = new THREE.Color(variant === 0 ? PALETTE.grassSun : PALETTE.grassMid);
  const c = new THREE.Color();
  let vi = 0;

  for (let b = 0; b < blades; b++) {
    const angle = rng() * Math.PI * 2;
    const lean = 0.18 + rng() * 0.4;
    const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const h = GRASS_HEIGHT * (0.6 + rng() * 0.7);
    const w = 0.028 + rng() * 0.02;
    const segs = 4;

    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const bend0 = t0 * t0 * lean;
      const bend1 = t1 * t1 * lean;
      const p0 = new THREE.Vector3(dir.x * bend0, h * t0, dir.z * bend0);
      const p1 = new THREE.Vector3(dir.x * bend1, h * t1, dir.z * bend1);
      const w0 = w * (1 - t0 * 0.9);
      const w1 = w * (1 - t1 * 0.9);

      positions.push(
        p0.x - side.x * w0, p0.y, p0.z - side.z * w0,
        p0.x + side.x * w0, p0.y, p0.z + side.z * w0,
        p1.x - side.x * w1, p1.y, p1.z - side.z * w1,
        p1.x + side.x * w1, p1.y, p1.z + side.z * w1,
      );

      c.copy(root).lerp(tip, Math.pow(t0, 1.2));
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      c.copy(root).lerp(tip, Math.pow(t1, 1.2));
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);

      indices.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
      vi += 4;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeShrub(rng: () => number, noise: Noise, variant: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const leaves = 22 + ((rng() * 14) | 0);
  const base = new THREE.Color(variant === 0 ? PALETTE.grassShade : PALETTE.grassMid);
  const tip = new THREE.Color(variant === 2 ? PALETTE.scrub : PALETTE.grassSun);
  const c = new THREE.Color();
  let vi = 0;

  const height = 0.9 + rng() * 0.7;
  for (let i = 0; i < leaves; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.pow(rng(), 0.6) * 0.75;
    const y = 0.15 + Math.pow(rng(), 0.7) * height;
    const p = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const dir = new THREE.Vector3(Math.cos(a), 0.3 + rng() * 0.5, Math.sin(a)).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const len = 0.22 + rng() * 0.3;
    const w = 0.11 + rng() * 0.12;
    const tipP = p.clone().addScaledVector(dir, len);
    tipP.y += noise.noise2(i * 1.7, variant * 5) * 0.08;

    positions.push(
      p.x - side.x * w * 0.3, p.y, p.z - side.z * w * 0.3,
      p.x + side.x * w * 0.3, p.y, p.z + side.z * w * 0.3,
      tipP.x, tipP.y, tipP.z,
    );
    c.copy(base).lerp(tip, clamp(0.35 + y / height * 0.6, 0, 1));
    colors.push(c.r * 0.7, c.g * 0.75, c.b * 0.55, c.r * 0.7, c.g * 0.75, c.b * 0.55);
    colors.push(c.r, c.g, c.b);
    indices.push(vi, vi + 1, vi + 2);
    vi += 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeFern(rng: () => number, noise: Noise, variant: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const fronds = 9;
  const base = new THREE.Color(0x2f5c31);
  const tip = new THREE.Color(0x7cae4a);
  const c = new THREE.Color();
  let vi = 0;

  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng() * 0.2;
    const len = 0.65 + rng() * 0.45 + variant * 0.1;
    const rise = 0.55 + rng() * 0.3;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const segs = 9;
    const prevP = new THREE.Vector3();
    const prevSide = new THREE.Vector3();

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const p = new THREE.Vector3()
        .copy(dir)
        .multiplyScalar(t * len)
        .setY(Math.sin(t * Math.PI * 0.8) * rise * 0.6 + 0.05);
      const w = 0.055 * (1 - t * 0.55) * Math.sin(t * Math.PI * 0.9 + 0.2);
      const left = p.clone().addScaledVector(side, -w);
      const right = p.clone().addScaledVector(side, w);
      if (s > 0) {
        const pl = prevP.clone().addScaledVector(prevSide, -prevSide.length());
        void pl;
        const prevLeft = prevP.clone().addScaledVector(side, -w);
        const prevRight = prevP.clone().addScaledVector(side, w);
        positions.push(
          prevLeft.x, prevLeft.y, prevLeft.z,
          prevRight.x, prevRight.y, prevRight.z,
          left.x, left.y, left.z,
          right.x, right.y, right.z,
        );
        c.copy(base).lerp(tip, Math.pow(t, 0.8));
        colors.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
        indices.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
        vi += 4;
      }
      prevP.copy(p);
      prevSide.set(w, 0, w);
    }
  }

  void noise;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeFlower(rng: () => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const petal = new THREE.Color(rng() > 0.5 ? PALETTE.flower : 0xf0a94a);
  const core = new THREE.Color(0xf7d76a);
  const c = new THREE.Color();
  let vi = 0;

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const next = ((i + 1) / 5) * Math.PI * 2;
    const r = 0.09;
    const mid = (a + next) / 2;
    positions.push(0, 0, 0);
    positions.push(Math.cos(a) * r, 0.015, Math.sin(a) * r);
    positions.push(Math.cos(mid) * r * 1.35, 0.03, Math.sin(mid) * r * 1.35);
    c.copy(petal);
    colors.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r * 1.08, c.g * 1.03, c.b * 0.95);
    indices.push(vi, vi + 1, vi + 2);
    vi += 3;
  }
  // stamen
  positions.push(0, 0.06, 0);
  colors.push(core.r, core.g, core.b);
  vi++;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeMorningGlory(rng: () => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const green = new THREE.Color(PALETTE.grassMid);
  const c = new THREE.Color();
  let vi = 0;

  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2;
    const r = rng() * 0.55;
    const p = new THREE.Vector3(Math.cos(a) * r, 0.03 + rng() * 0.05, Math.sin(a) * r);
    const s = 0.09 + rng() * 0.08;
    positions.push(p.x - s, p.y, p.z, p.x + s, p.y, p.z, p.x, p.y + 0.01, p.z + s);
    c.copy(green).offsetHSL(0, 0, (rng() - 0.5) * 0.1);
    colors.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
    indices.push(vi, vi + 1, vi + 2);
    vi += 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
