/**
 * Gardens: the planting that makes the village feel grown-in rather than placed.
 *
 * One landmark banyan at the plaza, clipped hedges and flower beds along the street
 * frontage, banana and monstera clumps in the shade of the verandas, tree ferns,
 * naupaka down by the sand, and terracotta planters along the sidewalk.
 *
 * Everything is procedural, vertex-coloured and merged or instanced: the whole
 * garden costs a single-digit number of draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config';
import { clamp } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ palette */

const LEAF_DARK = new THREE.Color(0x2f6b36);
const LEAF_MID = new THREE.Color(0x4f8f3f);
const LEAF_LIGHT = new THREE.Color(0x8fbf57);
const LEAF_WARM = new THREE.Color(0xa9c95e);
const BARK = new THREE.Color(0x7d6448);
const BARK_LIGHT = new THREE.Color(0x9c8464);
const SOIL = new THREE.Color(0x4a3a2a);
const STONE = new THREE.Color(0x8b8378);
const TERRA = new THREE.Color(0xb26a45);
const TERRA_LIGHT = new THREE.Color(0xd08a5e);

const FLOWER_HIBISCUS = new THREE.Color(0xd8283c);
const FLOWER_PLUMERIA = new THREE.Color(0xf6ecd6);
const FLOWER_BOUGAIN = new THREE.Color(0xc0398a);

/* ---------------------------------------------------------------- utilities */

function h1(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const _col = new THREE.Color();

/** Give a geometry a vertex-colour ramp: darker at the base, sunlit at the top. */
function paint(
  geo: THREE.BufferGeometry,
  base: THREE.Color,
  lightVar = 0.16,
  hueVar = 0.014,
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.001, maxY - minY);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / span;
    _col
      .copy(base)
      .offsetHSL((h1(i) - 0.5) * hueVar, (h1(i + 17) - 0.5) * 0.05, (t - 0.32) * lightVar);
    colors[i * 3] = _col.r;
    colors[i * 3 + 1] = _col.g;
    colors[i * 3 + 2] = _col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Merge a list of parts into one draw-call geometry with a consistent attribute set. */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    n.deleteAttribute('uv');
    n.deleteAttribute('uv1');
    n.deleteAttribute('tangent');
    if (!n.attributes.normal) n.computeVertexNormals();
    if (!n.attributes.color) paint(n, LEAF_MID, 0.1);
    return n;
  });
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) throw new Error('gardens: geometry merge failed');
  merged.computeBoundingSphere();
  return merged;
}

/** Transform helper: move/rotate/scale a geometry in place and hand it back. */
function xform(
  geo: THREE.BufferGeometry,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  m.compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    q,
    new THREE.Vector3(scale[0], scale[1], scale[2]),
  );
  geo.applyMatrix4(m);
  return geo;
}

/** Gentle trade-wind sway, weighted by height so trunks stay planted. */
function addSway(mat: THREE.MeshStandardMaterial, time: { value: number }, amount: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGardenTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uGardenTime;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        {
          float sway = clamp(transformed.y * 0.32, 0.0, 1.0);
          float phase = transformed.x * 0.55 + transformed.z * 0.42;
          transformed.x += sin(uGardenTime * 1.15 + phase) * ${amount.toFixed(3)} * sway * sway;
          transformed.z += cos(uGardenTime * 0.93 + phase * 1.31) * ${(amount * 0.6).toFixed(3)} * sway * sway;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `garden-sway-${amount.toFixed(3)}`;
}

/* -------------------------------------------------------------------- banyan */

function buildBanyan(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  /* trunk, fluted with buttress roots */
  const trunk = new THREE.CylinderGeometry(0.52, 0.78, 4.9, 22, 9, false);
  trunk.translate(0, 2.45, 0);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i);
    const y = tp.getY(i);
    const z = tp.getZ(i);
    const ang = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const base = 1 - clamp(y / 4.9, 0, 1);
    const flute =
      1 + base * (0.4 * Math.sin(ang * 7 + 0.7) + 0.16 * Math.sin(ang * 13 - 1.2));
    const bend = Math.sin(y * 0.42) * 0.1;
    tp.setXYZ(i, Math.cos(ang) * r * flute + bend, y, Math.sin(ang) * r * flute);
  }
  parts.push(paint(trunk, BARK_LIGHT, 0.2, 0.02));

  /* main boughs */
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.35;
    const len = 2.2 + h1(i) * 1.5;
    const branch = new THREE.CylinderGeometry(0.11, 0.26, len, 7, 2);
    branch.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(Math.cos(a) * 0.75, 0.85, Math.sin(a) * 0.75).normalize(),
    );
    const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
    m.setPosition(Math.cos(a) * 0.35, 4.3, Math.sin(a) * 0.35);
    branch.applyMatrix4(m);
    parts.push(paint(branch, BARK, 0.16, 0.02));
  }

  /* canopy: irregular overlapping lobes */
  const lobes: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    const ring = i < 7 ? 1 : 0.45;
    lobes.push([
      Math.cos(a) * (1.5 + h1(i) * 2.4) * ring,
      5.4 + h1(i + 20) * 1.6,
      Math.sin(a) * (1.5 + h1(i + 40) * 2.4) * ring,
      (1.9 + h1(i + 60) * 1.5) * (i < 7 ? 1 : 0.8),
    ]);
  }

  for (const [lx, ly, lz, lr] of lobes) {
    const lobe = new THREE.SphereGeometry(lr, 9, 7);
    const lp = lobe.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const x = lp.getX(i);
      const y = lp.getY(i);
      const z = lp.getZ(i);
      const n =
        Math.sin(x * 2.6 + y * 1.7) * 0.5 + Math.sin(z * 3.1 - y * 2.2) * 0.35 + Math.sin(x * 5.2) * 0.15;
      const k = 1 + n * 0.13;
      lp.setXYZ(i, x * k, y * k * 0.72, z * k);
    }
    lobe.translate(lx, ly, lz);
    paint(lobe, LEAF_MID, 0.34, 0.02);
    parts.push(lobe);
  }

  /* dappled underside: dark shadow leaf mass under the crown */
  const under = new THREE.SphereGeometry(3.4, 10, 6, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
  under.scale(1.25, 0.38, 1.25);
  under.translate(0, 5.05, 0);
  paint(under, LEAF_DARK, 0.1, 0.01);
  parts.push(under);

  /* aerial roots: some reach the ground, some hang */
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.9;
    const reach = 2.4 + h1(i + 90) * 2.6;
    const foot = 1.9 + h1(i + 120) * 2.8;
    const ground = i < 6 ? 0 : 0.7 + h1(i + 150) * 0.5;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 1.1, 5.0, Math.sin(a) * 1.1),
      new THREE.Vector3(Math.cos(a) * (reach * 0.55), 3.6, Math.sin(a) * (reach * 0.55)),
      new THREE.Vector3(Math.cos(a) * reach, 1.7, Math.sin(a) * reach),
      new THREE.Vector3(Math.cos(a) * foot, ground, Math.sin(a) * foot),
    ]);
    const root = new THREE.TubeGeometry(curve, 10, 0.055, 4, false);
    parts.push(paint(root, BARK, 0.14, 0.02));
  }

  /* a low ring of stones at the foot, as a village would build */
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const stone = new THREE.DodecahedronGeometry(0.24 + h1(i + 200) * 0.12, 0);
    stone.scale(1.2, 0.5, 0.9);
    xform(stone, [Math.cos(a) * 2.55, 0.08, Math.sin(a) * 2.55], [0, a, 0]);
    parts.push(paint(stone, STONE, 0.12, 0.01));
  }

  return mergeParts(parts);
}

/* -------------------------------------------------------------------- banana */

function buildBanana(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const stem = new THREE.CylinderGeometry(0.09, 0.15, 1.7, 8, 3);
  stem.translate(0, 0.85, 0);
  parts.push(paint(stem, new THREE.Color(0x6f7f44), 0.14, 0.02));

  const leaves = 8;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + 0.4;
    const lean = 0.5 + (i % 3) * 0.16;
    const len = 1.25 + h1(i + 3) * 0.5;
    const lift = 1.45 + h1(i + 8) * 0.45;

    // Ribbon blade: 5 segments, widest in the middle, bent over under its own weight.
    const segments = 5;
    const positions: number[] = [];
    const indices: number[] = [];
    let vi = 0;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const along = t * len;
      const drop = -t * t * len * lean;
      const width = Math.sin(t * Math.PI) * 0.34 + 0.03;
      const cx = Math.cos(a) * along;
      const cz = Math.sin(a) * along;
      const sx = -Math.sin(a);
      const sz = Math.cos(a);
      positions.push(cx + sx * width, lift + drop, cz + sz * width);
      positions.push(cx - sx * width, lift + drop, cz - sz * width);
      if (s < segments) {
        indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
      }
      vi += 2;
    }
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    blade.setIndex(indices);
    blade.computeVertexNormals();
    // darker split veins across the blade
    paint(blade, i % 2 === 0 ? LEAF_MID : LEAF_LIGHT, 0.2, 0.015);
    parts.push(blade);
  }

  return mergeParts(parts);
}

/* ------------------------------------------------------------------ monstera */

function buildMonstera(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  for (let l = 0; l < 6; l++) {
    const a = (l / 6) * Math.PI * 2 + 0.8;
    const height = 0.5 + h1(l + 5) * 0.55;
    const reach = 0.55 + h1(l + 11) * 0.4;

    const positions: number[] = [];
    const indices: number[] = [];
    let vi = 0;

    // A fan of paired leaflets with deep notches between them: the monstera read.
    const pairs = 6;
    for (let p = 0; p < pairs; p++) {
      const t = (p + 0.6) / (pairs + 0.4);
      const along = t * reach;
      const lobe = Math.sin(t * Math.PI) * 0.19;
      const cx = Math.cos(a) * along;
      const cz = Math.sin(a) * along;
      const sx = -Math.sin(a);
      const sz = Math.cos(a);
      const y = height + 0.9 - t * t * 0.35;

      for (const side of [-1, 1]) {
        const inner = cx + sx * 0.015 * side;
        const innerZ = cz + sz * 0.015 * side;
        positions.push(inner, y, innerZ);
        positions.push(cx + sx * lobe * side, y + 0.01, cz + sz * lobe * side);
        positions.push(
          cx + sx * lobe * 0.7 * side + Math.cos(a) * 0.1,
          y - 0.05,
          cz + sz * lobe * 0.7 * side + Math.sin(a) * 0.1,
        );
        if (side === 1) {
          indices.push(vi, vi + 1, vi + 2);
        } else {
          indices.push(vi, vi + 2, vi + 1);
        }
        vi += 3;
      }
    }

    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    leaf.setIndex(indices);
    leaf.computeVertexNormals();
    paint(leaf, LEAF_DARK, 0.22, 0.02);
    parts.push(leaf);
  }

  // a couple of stems so the clump reads from the side
  for (let s = 0; s < 4; s++) {
    const a = (s / 4) * Math.PI * 2 + 0.3;
    const stem = new THREE.CylinderGeometry(0.018, 0.03, 1.0, 5);
    stem.translate(0, 0.5, 0);
    xform(stem, [Math.cos(a) * 0.2, 0.0, Math.sin(a) * 0.2], [0.2, a, 0.12]);
    parts.push(paint(stem, new THREE.Color(0x59703c), 0.1, 0.01));
  }

  return mergeParts(parts);
}

/* ---------------------------------------------------------------- tree fern */

function buildTreeFern(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const trunk = new THREE.CylinderGeometry(0.07, 0.11, 1.5, 7, 2);
  trunk.translate(0, 0.75, 0);
  parts.push(paint(trunk, BARK, 0.12, 0.02));

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const len = 0.9 + h1(i + 30) * 0.45;
    const droop = 0.75 + h1(i + 33) * 0.3;
    const segments = 5;
    const positions: number[] = [];
    const indices: number[] = [];
    let vi = 0;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const along = t * len;
      const y = 1.45 + Math.sin(t * 1.35) * 0.55 - t * t * droop * 0.7;
      const width = Math.sin(t * Math.PI) * 0.15 + 0.025;
      const cx = Math.cos(a) * along;
      const cz = Math.sin(a) * along;
      const sx = -Math.sin(a);
      const sz = Math.cos(a);
      positions.push(cx + sx * width, y, cz + sz * width);
      positions.push(cx - sx * width, y, cz - sz * width);
      if (s < segments) indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
      vi += 2;
    }
    const frond = new THREE.BufferGeometry();
    frond.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    frond.setIndex(indices);
    frond.computeVertexNormals();
    paint(frond, i % 2 === 0 ? LEAF_MID : LEAF_WARM, 0.26, 0.02);
    parts.push(frond);
  }

  return mergeParts(parts);
}

/* ------------------------------------------------------------------ naupaka */

function buildNaupaka(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = 7;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 0.3 + h1(i + 44) * 0.45;
    const lobe = new THREE.SphereGeometry(0.4 + h1(i + 66) * 0.26, 8, 6);
    lobe.scale(1.15, 0.72, 1.0);
    const lp = lobe.attributes.position;
    for (let v = 0; v < lp.count; v++) {
      const x = lp.getX(v);
      const y = lp.getY(v);
      const z = lp.getZ(v);
      const n = Math.sin(x * 9 + y * 4) * 0.5 + Math.sin(z * 8) * 0.5;
      lp.setXYZ(v, x * (1 + n * 0.12), y * (1 + n * 0.1), z * (1 + n * 0.12));
    }
    xform(lobe, [Math.cos(a) * r, 0.42 + h1(i + 80) * 0.16, Math.sin(a) * r], [0, a, 0]);
    parts.push(paint(lobe, i % 3 === 0 ? LEAF_LIGHT : LEAF_MID, 0.28, 0.03));
  }
  return mergeParts(parts);
}

/* ------------------------------------------------------------------ planter */

function buildPlanter(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const pot = new THREE.CylinderGeometry(0.36, 0.27, 0.62, 12, 2);
  pot.translate(0, 0.31, 0);
  parts.push(paint(pot, TERRA, 0.2, 0.012));

  const lip = new THREE.TorusGeometry(0.35, 0.035, 5, 12);
  lip.rotateX(Math.PI / 2);
  lip.translate(0, 0.61, 0);
  parts.push(paint(lip, TERRA_LIGHT, 0.12, 0.01));

  const soil = new THREE.CylinderGeometry(0.32, 0.32, 0.05, 12);
  soil.translate(0, 0.6, 0);
  parts.push(paint(soil, SOIL, 0.08, 0.01));

  // small fan palm
  const stem = new THREE.CylinderGeometry(0.035, 0.05, 0.6, 6);
  stem.translate(0, 0.92, 0);
  parts.push(paint(stem, BARK, 0.1, 0.01));

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const len = 0.42 + h1(i + 12) * 0.18;
    const positions: number[] = [];
    const indices: number[] = [];
    let vi = 0;
    for (let s = 0; s <= 3; s++) {
      const t = s / 3;
      const along = t * len;
      const y = 1.2 + Math.sin(t * 1.3) * 0.22 - t * t * 0.3;
      const width = Math.sin(t * Math.PI) * 0.1 + 0.012;
      const cx = Math.cos(a) * along;
      const cz = Math.sin(a) * along;
      positions.push(cx - Math.sin(a) * width, y, cz + Math.cos(a) * width);
      positions.push(cx + Math.sin(a) * width, y, cz - Math.cos(a) * width);
      if (s < 3) indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
      vi += 2;
    }
    const frond = new THREE.BufferGeometry();
    frond.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    frond.setIndex(indices);
    frond.computeVertexNormals();
    paint(frond, LEAF_LIGHT, 0.18, 0.02);
    parts.push(frond);
  }

  return mergeParts(parts);
}

/* ------------------------------------------------------------------- flower */

function buildFlower(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const colors: number[] = [];
  const white = new THREE.Color(0xffffff);
  let vi = 0;

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const next = ((i + 0.5) / 5) * Math.PI * 2;
    const r = 0.052;
    positions.push(0, 0.012, 0);
    positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    positions.push(Math.cos(next) * r * 1.15, 0.012, Math.sin(next) * r * 1.15);
    for (let k = 0; k < 3; k++) colors.push(white.r, white.g, white.b);
    indices.push(vi, vi + 1, vi + 2);
    vi += 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo.toNonIndexed();
}

/* --------------------------------------------------------------------- main */

export function buildGardens(ctx: WorldContext): WorldModule {
  const { heightfield: hf } = ctx;
  const rng = ctx.rng;
  const group = new THREE.Group();
  group.name = 'gardens';

  const time = { value: 0 };
  const foliageMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.55,
  });
  addSway(foliageMat, time, 0.028);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [foliageMat];
  const ground = (x: number, z: number) => hf.heightAt(x, z);

  /* ------------------------------------------------------------ the banyan */
  const banyanGeo = buildBanyan();
  const bx = 28;
  const bz = 40;
  const by = ground(bx, bz);
  xform(banyanGeo, [bx, by, bz], [0, 0.7, 0]);
  banyanGeo.computeBoundingSphere();
  const banyan = new THREE.Mesh(banyanGeo, foliageMat);
  banyan.castShadow = true;
  banyan.receiveShadow = true;
  banyan.name = 'banyan';
  group.add(banyan);
  geometries.push(banyanGeo);
  ctx.colliders.push({ x: bx, z: bz, r: 1.15, h: 8 });

  /* ------------------------------------------------------- hedges and beds */
  const hedgeParts: THREE.BufferGeometry[] = [];
  const bedParts: THREE.BufferGeometry[] = [];
  const flowerSpots: Array<{ x: number; y: number; z: number; c: THREE.Color }> = [];
  const flowerColors = [FLOWER_HIBISCUS, FLOWER_PLUMERIA, FLOWER_BOUGAIN];

  for (const lineZ of [43.6, 62.2]) {
    for (let x = -128; x <= 128; x += 6.2) {
      // leave the plaza and the odd doorway open
      if (Math.abs(x - 28) < 7 && Math.abs(lineZ - 43.6) < 1) continue;
      if (rng() < 0.2) continue;
      const z = lineZ + (rng() - 0.5) * 0.5;
      const len = 4.2 + rng() * 1.1;
      const h = 0.72 + rng() * 0.24;

      const hedge = new THREE.BoxGeometry(len, h, 0.86, 4, 2, 2);
      const hp = hedge.attributes.position;
      for (let i = 0; i < hp.count; i++) {
        const px = hp.getX(i);
        const py = hp.getY(i);
        const pz = hp.getZ(i);
        const edge = Math.abs(px) / (len / 2);
        const n = Math.sin(px * 2.3 + py * 3.7) * 0.5 + Math.sin(pz * 3.1 - px * 1.4) * 0.5;
        hp.setXYZ(
          i,
          px + n * 0.06,
          py + (edge > 0.8 ? -0.1 : 0) + n * 0.05,
          pz + n * 0.05,
        );
      }
      const gy = ground(x, z);
      xform(hedge, [x, gy + h * 0.42, z], [0, 0, 0]);
      paint(hedge, rng() > 0.5 ? LEAF_MID : LEAF_DARK, 0.22, 0.02);
      hedgeParts.push(hedge);

      // soil bed + flowers at the foot
      const bed = new THREE.BoxGeometry(len + 0.3, 0.1, 1.15);
      xform(bed, [x, gy + 0.04, z]);
      paint(bed, SOIL, 0.06, 0.0);
      bedParts.push(bed);

      const flowers = 3 + ((rng() * 4) | 0);
      for (let f = 0; f < flowers; f++) {
        flowerSpots.push({
          x: x + (rng() - 0.5) * len * 0.85,
          y: gy + 0.12,
          z: z + (rng() - 0.5) * 0.8,
          c: flowerColors[(rng() * flowerColors.length) | 0],
        });
      }
    }
  }

  const hedgeMesh = new THREE.Mesh(mergeParts(hedgeParts), foliageMat);
  hedgeMesh.castShadow = true;
  hedgeMesh.receiveShadow = true;
  hedgeMesh.name = 'hedges';
  group.add(hedgeMesh);
  geometries.push(hedgeMesh.geometry);

  const bedMesh = new THREE.Mesh(mergeParts(bedParts), foliageMat);
  bedMesh.receiveShadow = true;
  bedMesh.name = 'flowerbeds';
  group.add(bedMesh);
  geometries.push(bedMesh.geometry);

  /* ------------------------------------------------------------- flowers */
  if (flowerSpots.length > 0) {
    const flowerGeo = buildFlower();
    const flowerMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.68,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    addSway(flowerMat, time, 0.02);
    materials.push(flowerMat);
    const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerSpots.length);
    flowers.name = 'flowers';
    flowers.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < flowerSpots.length; i++) {
      const f = flowerSpots[i];
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
      dummy.scale.setScalar(0.85 + rng() * 0.6);
      dummy.updateMatrix();
      flowers.setMatrixAt(i, dummy.matrix);
      flowers.setColorAt(i, f.c);
    }
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    group.add(flowers);
    geometries.push(flowerGeo);
  }

  /* ------------------------------------------------ understory plant bands */
  interface Spec {
    geo: THREE.BufferGeometry;
    count: number;
    scale: [number, number];
    bands: Array<[number, number, number, number]>; // x0, x1, z0, z1
    skipRoad?: boolean;
    name: string;
  }

  const specs: Spec[] = [
    {
      geo: buildBanana(),
      count: 46,
      scale: [0.62, 0.95],
      bands: [
        [-134, 134, 36, 47],
        [-134, 134, 57, 76],
        [-120, 120, 86, 108],
      ],
      skipRoad: true,
      name: 'banana',
    },
    {
      geo: buildMonstera(),
      count: 62,
      scale: [0.6, 0.95],
      bands: [
        [-134, 134, 36, 46],
        [-134, 134, 58, 82],
        [-120, 120, 88, 112],
      ],
      skipRoad: true,
      name: 'monstera',
    },
    {
      geo: buildTreeFern(),
      count: 38,
      scale: [0.7, 1.1],
      bands: [
        [-130, 130, 50, 78],
        [-120, 120, 84, 116],
      ],
      skipRoad: true,
      name: 'treefern',
    },
    {
      geo: buildNaupaka(),
      count: 54,
      scale: [0.7, 1.15],
      bands: [
        [-150, 150, 96, 124],
        [-134, 134, 70, 92],
      ],
      skipRoad: false,
      name: 'naupaka',
    },
  ];

  for (const spec of specs) {
    const placements: Array<{ x: number; z: number; y: number; s: number; rot: number }> = [];
    let guard = 0;
    while (placements.length < spec.count && guard < spec.count * 40) {
      guard++;
      const band = spec.bands[(rng() * spec.bands.length) | 0];
      const x = band[0] + rng() * (band[1] - band[0]);
      const z = band[2] + rng() * (band[3] - band[2]);
      if (spec.skipRoad && z > 48.4 && z < 55.6) continue;
      // keep the beach path clear: nothing tall may block the walk to the water
      if (Math.abs(x) < 11 && z > 78 && z < 134) continue;
      const h = hf.heightAt(x, z);
      if (h < 0.8 || h > 30) continue;
      if (hf.slopeAt(x, z) > 0.42) continue;
      if (Math.hypot(x - bx, z - bz) < 3.4) continue;
      if (placements.some((p) => Math.hypot(p.x - x, p.z - z) < 1.8)) continue;
      placements.push({ x, z, y: h, s: spec.scale[0] + rng() * (spec.scale[1] - spec.scale[0]), rot: rng() * Math.PI * 2 });
    }

    if (placements.length === 0) {
      spec.geo.dispose();
      continue;
    }

    const mesh = new THREE.InstancedMesh(spec.geo, foliageMat, placements.length);
    mesh.name = spec.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    geometries.push(spec.geo);
  }

  /* ------------------------------------------------------------- planters */
  const planterGeo = buildPlanter();
  const planterSpots: Array<{ x: number; z: number; y: number }> = [];
  for (const side of [47.2, 56.8]) {
    for (let x = -120; x <= 120; x += 15.5) {
      if (Math.abs(x - 28) < 8) continue;
      const z = side + (rng() - 0.5) * 0.4;
      planterSpots.push({ x, z, y: ground(x, z) });
    }
  }
  const planters = new THREE.InstancedMesh(planterGeo, foliageMat, planterSpots.length);
  planters.name = 'planters';
  planters.castShadow = true;
  planters.receiveShadow = true;
  planters.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < planterSpots.length; i++) {
      const p = planterSpots[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.setScalar(0.88 + rng() * 0.24);
      dummy.updateMatrix();
      planters.setMatrixAt(i, dummy.matrix);
      ctx.colliders.push({ x: p.x, z: p.z, r: 0.4, h: 1.9 });
    }
    planters.instanceMatrix.needsUpdate = true;
    group.add(planters);
  }
  geometries.push(planterGeo);

  /* --------------------------------------------------------------- return */
  let elapsed = 0;

  return {
    group,
    update(dt: number) {
      elapsed += dt;
      time.value = elapsed;
    },
    dispose() {
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      group.clear();
    },
  };
}
