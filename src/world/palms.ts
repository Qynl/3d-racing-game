/**
 * Coconut palms — the silhouette of the whole cove.
 *
 * Six procedurally grown variants. Each palm is merged into a single vertex-coloured
 * BufferGeometry and drawn with one InstancedMesh, so the whole grove is six draw
 * calls. Trunks are built ring by ring with a flared base, a slow S-curve, real
 * geometric leaf-scar bands and a green crownshaft; crowns carry a layered set of
 * 17-20 fronds — short upright inner fronds inside long drooping outer ones — with
 * 24-30 real leaflet blades per side.
 *
 * A vertex-shader injection sways the crown in the trade wind. The weight comes from
 * the per-vertex `aSway` attribute, so the base of the trunk stays planted while the
 * fronds flutter a little harder than the crown they hang from.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config';
import { clamp } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';
import { isCity } from './cityplan';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const DOWN = new THREE.Vector3(0, -1, 0);
const VARIANTS = 6;
const MIN_SPACING = 7;

interface Variant {
  geometry: THREE.BufferGeometry;
  height: number;
}

interface Placement {
  x: number;
  z: number;
  y: number;
  scale: number;
  variant: number;
  rot: number;
}

/* ------------------------------------------------------------------ helpers */

function pushTri(
  pos: number[],
  col: number[],
  sway: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  ca: THREE.Color,
  cb: THREE.Color,
  cc: THREE.Color,
  sa: number,
  sb: number,
  sc: number,
): void {
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  sway.push(sa, sb, sc);
}

/** Quad in order a → b → c → d, split into two triangles. */
function pushQuad(
  pos: number[],
  col: number[],
  sway: number[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  ca: THREE.Color,
  cb: THREE.Color,
  cc: THREE.Color,
  cd: THREE.Color,
  sa: number,
  sb: number,
  sc: number,
  sd: number,
): void {
  pushTri(pos, col, sway, a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, ca, cb, cc, sa, sb, sc);
  pushTri(pos, col, sway, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z, ca, cc, cd, sa, sc, sd);
}

function rawGeometry(pos: number[], col: number[], sway: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  g.computeVertexNormals();
  return g;
}

/** Adds flat colour + sway attributes to a primitive before merging. */
function paintPrimitive(geo: THREE.BufferGeometry, color: THREE.Color, swayValue: number): void {
  geo.deleteAttribute('uv');
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  const sway = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
    sway[i] = swayValue;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSway', new THREE.BufferAttribute(sway, 1));
}

/* -------------------------------------------------------------------- trunk */

function buildTrunk(height: number, lean: number, rng: () => number): THREE.BufferGeometry {
  const rings = 24;
  const sides = 10;
  // 0.22-0.32 m diameter at the base, narrowing to the crown.
  const baseR = 0.11 + rng() * 0.05;

  const swayA = (rng() - 0.5) * lean * 0.14;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.04 + swayA, height * 0.2, 0),
    new THREE.Vector3(lean * 0.2 - swayA * 1.4, height * 0.46, 0),
    new THREE.Vector3(lean * 0.52 + swayA * 0.8, height * 0.73, 0),
    new THREE.Vector3(lean * 0.88, height * 0.92, 0),
    new THREE.Vector3(lean, height, 0),
  ]);

  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];
  const index: number[] = [];

  const dark = new THREE.Color(PALETTE.trunk);
  const light = new THREE.Color(PALETTE.trunkLight);
  const green = new THREE.Color(PALETTE.frondMid);
  const ringColor = new THREE.Color();

  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const crownStart = 0.915;

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);

    side.crossVectors(tan, Z_AXIS);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    up.crossVectors(side, tan).normalize();

    // Base flare, taper, then the stepped leaf-scar bands that read as a palm trunk.
    const flare = 1 + 0.85 * Math.pow(1 - t, 8);
    const taper = 1 - 0.4 * t;
    const scar = Math.pow(Math.abs(Math.sin(t * Math.PI * 13)), 3.4);
    const ripple = 1 + 0.055 * scar;
    const crownBump = t > crownStart ? 1 + 0.28 * smooth01((t - crownStart) / (1 - crownStart)) : 1;
    const radius = baseR * taper * flare * ripple * crownBump;

    if (t > crownStart) {
      // green crownshaft at the top, sunlit on one side
      const k = smooth01((t - crownStart) / (1 - crownStart));
      ringColor.copy(green).lerp(light, 0.12 + k * 0.16);
      ringColor.offsetHSL(0, 0.04, -scar * 0.05);
    } else {
      const band = 0.5 + 0.5 * Math.sin(t * Math.PI * 26);
      ringColor
        .copy(dark)
        .lerp(light, 0.18 + band * 0.42 + t * 0.2 + (rng() - 0.5) * 0.05);
      // a little green algae low on the trunk, where the sea air reaches
      if (t < 0.09) ringColor.lerp(green, (1 - t / 0.09) * 0.16);
    }

    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      pos.push(
        p.x + side.x * cos * radius + up.x * sin * radius,
        p.y + side.y * cos * radius + up.y * sin * radius,
        p.z + side.z * cos * radius + up.z * sin * radius,
      );
      col.push(ringColor.r, ringColor.g, ringColor.b);
      // Trunk barely flexes at the base, more toward the crown.
      sway.push(0.04 + Math.pow(t, 2.0) * 0.6);
    }
  }

  const row = sides + 1;
  for (let i = 0; i < rings; i++) {
    for (let s = 0; s < sides; s++) {
      const a = i * row + s;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo.toNonIndexed();
}

function smooth01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/* -------------------------------------------------------------------- frond */

/**
 * A single frond: a curved rachis with real leaflet blades on both sides.
 * `droop` 0 = held almost level, 1 = long arching drop at the tip.
 */
function buildFrond(len: number, droop: number, rng: () => number): THREE.BufferGeometry {
  const spineSteps = 13;
  const leafletCount = 24 + Math.floor(rng() * 7); // 24-30 per side

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(len * 0.18, len * 0.055 * (1 - droop * 0.3), 0),
    new THREE.Vector3(len * 0.42, len * 0.02 - len * 0.06 * droop, 0),
    new THREE.Vector3(len * 0.66, -len * 0.1 * droop, 0),
    new THREE.Vector3(len * 0.85, -len * 0.29 * droop, 0),
    new THREE.Vector3(len, -len * 0.5 * droop, 0),
  ]);

  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];

  const dark = new THREE.Color(PALETTE.frondDark);
  const mid = new THREE.Color(PALETTE.frondMid);
  const light = new THREE.Color(PALETTE.frondLight);
  const tint = new THREE.Color().setHSL(0.24 + rng() * 0.035, 0.46, 0.48);
  const cA = new THREE.Color();
  const cB = new THREE.Color();

  // Rachis ribbon
  for (let i = 0; i < spineSteps; i++) {
    const t0 = i / spineSteps;
    const t1 = (i + 1) / spineSteps;
    const p0 = curve.getPointAt(t0);
    const p1 = curve.getPointAt(t1);
    const w0 = 0.062 * (1 - t0 * 0.88);
    const w1 = 0.062 * (1 - t1 * 0.88);

    cA.copy(dark).lerp(mid, 0.28 + t0 * 0.5).lerp(tint, 0.12);
    cB.copy(dark).lerp(mid, 0.28 + t1 * 0.5).lerp(tint, 0.12);

    pushQuad(
      pos,
      col,
      sway,
      new THREE.Vector3(p0.x, p0.y, -w0),
      new THREE.Vector3(p0.x, p0.y, w0),
      new THREE.Vector3(p1.x, p1.y, w1),
      new THREE.Vector3(p1.x, p1.y, -w1),
      cA,
      cA,
      cB,
      cB,
      0.95 + t0 * 0.3,
      0.95 + t0 * 0.3,
      0.95 + t1 * 0.3,
      0.95 + t1 * 0.3,
    );
  }

  // Leaflets: long near the middle of the frond, short at the root and tip.
  for (let i = 0; i < leafletCount; i++) {
    const t = 0.055 + (i / (leafletCount - 1)) * 0.92;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const envelope = Math.sin(Math.PI * Math.pow(t, 0.5));
    const leafLen = len * (0.17 + rng() * 0.06) * envelope;
    if (leafLen < 0.02) continue;

    const baseSway = 1.0 + t * 0.3;

    for (let s = 0; s < 2; s++) {
      const sign = s === 0 ? -1 : 1;
      const dir = new THREE.Vector3(0, 0, sign)
        .addScaledVector(tan, 0.44)
        .addScaledVector(DOWN, 0.56)
        .normalize();

      const base = new THREE.Vector3(p.x, p.y, p.z);
      const baseA = base.clone().addScaledVector(tan, -0.06);
      const baseB = base.clone().addScaledVector(tan, 0.06);
      const tip = base.clone().addScaledVector(dir, leafLen);
      const tipHalf = tan.clone().multiplyScalar(0.016);
      const tipA = tip.clone().sub(tipHalf);
      const tipB = tip.clone().add(tipHalf);

      cA.copy(dark).lerp(mid, 0.38).lerp(tint, 0.16);
      cB.copy(mid).lerp(light, 0.56 + rng() * 0.28);

      pushQuad(
        pos,
        col,
        sway,
        baseA,
        baseB,
        tipB,
        tipA,
        cA,
        cA,
        cB,
        cB,
        baseSway,
        baseSway,
        baseSway + 0.55,
        baseSway + 0.55,
      );
    }
  }

  return rawGeometry(pos, col, sway);
}

/* ------------------------------------------------------- crown detail bits */

function buildCoconuts(crown: THREE.Vector3, rng: () => number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const count = 3 + Math.floor(rng() * 4);
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const radial = 0.16 + rng() * 0.3;
    const radius = 0.14 + rng() * 0.05;
    const geo = new THREE.IcosahedronGeometry(radius, 1);
    geo.scale(1, 1.22, 1);
    geo.rotateY(rng() * Math.PI);
    geo.rotateX((rng() - 0.5) * 0.5);
    geo.translate(
      crown.x + Math.cos(a) * radial,
      crown.y - 0.3 - rng() * 0.5,
      crown.z + Math.sin(a) * radial,
    );
    const color = new THREE.Color(PALETTE.palmNut).offsetHSL(
      0,
      (rng() - 0.5) * 0.06,
      (rng() - 0.5) * 0.1,
    );
    paintPrimitive(geo, color, 0.9);
    out.push(geo.index ? geo.toNonIndexed() : geo);
  }
  return out;
}

function buildFrondSkirt(crown: THREE.Vector3, rng: () => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];
  const count = 12;
  const dark = new THREE.Color(0x4f3a26);
  const mid = new THREE.Color(0x8a6a44);

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.25;
    const outward = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const base = new THREE.Vector3(crown.x, crown.y - 0.05, crown.z);
    const len = 0.7 + rng() * 0.85;
    const tip = base
      .clone()
      .addScaledVector(outward, len * 0.5)
      .addScaledVector(DOWN, len);
    const w = 0.06;
    const b1 = base.clone().add(new THREE.Vector3(-outward.z * w, 0.04, outward.x * w));
    const b2 = base.clone().add(new THREE.Vector3(outward.z * w, 0.04, -outward.x * w));

    pushTri(
      pos,
      col,
      sway,
      b1.x,
      b1.y,
      b1.z,
      b2.x,
      b2.y,
      b2.z,
      tip.x,
      tip.y,
      tip.z,
      dark,
      dark,
      mid,
      0.9,
      0.9,
      1.35,
    );
  }

  return rawGeometry(pos, col, sway);
}

/* ------------------------------------------------------------------ variant */

function buildVariant(rng: () => number): Variant {
  // 5.2-11 m tall so the grove has real depth.
  const height = 5.2 + rng() * 5.8;
  const leanAngle = 0.05 + rng() * 0.23;
  const lean = Math.tan(leanAngle) * height;
  const crown = new THREE.Vector3(lean, height, 0);

  const parts: THREE.BufferGeometry[] = [buildTrunk(height, lean, rng)];

  // Outer ring: long, arching, drooping fronds — the dome.
  const outer = 12 + Math.floor(rng() * 3); // 12-14
  const outerPhase = rng() * Math.PI * 2;
  for (let i = 0; i < outer; i++) {
    const length = (3.2 + rng() * 1.4) * (0.9 + height / 40);
    const frond = buildFrond(length, 0.85 + rng() * 0.3, rng);
    frond.rotateZ(-0.16 + rng() * 0.24);
    frond.rotateY(outerPhase + (i / outer) * Math.PI * 2 + (rng() - 0.5) * 0.34);
    frond.translate(crown.x, crown.y, crown.z);
    parts.push(frond);
  }

  // Inner ring: shorter, held upright, filling the centre of the crown.
  const inner = 5 + Math.floor(rng() * 2); // 5-6
  const innerPhase = rng() * Math.PI * 2;
  for (let i = 0; i < inner; i++) {
    const length = 2.3 + rng() * 1.0;
    const frond = buildFrond(length, 0.34 + rng() * 0.22, rng);
    frond.rotateZ(0.34 + rng() * 0.36);
    frond.rotateY(innerPhase + (i / inner) * Math.PI * 2 + (rng() - 0.5) * 0.5);
    frond.translate(crown.x, crown.y + 0.08, crown.z);
    parts.push(frond);
  }

  parts.push(...buildCoconuts(crown, rng));
  parts.push(buildFrondSkirt(crown, rng));

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('palm geometry merge failed');

  merged.computeBoundingSphere();
  return { geometry: merged, height };
}

/* ----------------------------------------------------------------- material */

function makeMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
    side: THREE.DoubleSide,
    dithering: true,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uSwayAmp = { value: 1 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSway;
        uniform float uTime;
        uniform float uSwayAmp;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float palmPhase = 0.0;
        #ifdef USE_INSTANCING
          palmPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
        #endif
        float palmWeight = aSway * uSwayAmp;
        transformed.x += sin(uTime * 1.12 + palmPhase + transformed.y * 0.18) * 0.13 * palmWeight;
        transformed.z += cos(uTime * 0.87 + palmPhase * 1.31 + transformed.y * 0.13) * 0.1 * palmWeight;
        transformed.y += sin(uTime * 1.47 + palmPhase * 0.71) * 0.03 * palmWeight;`,
      );
  };
  material.customProgramCacheKey = () => 'palm-sway-v2';
  return material;
}

/* ---------------------------------------------------------------- placement */

function tooClose(placed: Placement[], x: number, z: number, min: number): boolean {
  const minSq = min * min;
  for (let i = 0; i < placed.length; i++) {
    const dx = placed[i].x - x;
    const dz = placed[i].z - z;
    if (dx * dx + dz * dz < minSq) return true;
  }
  return false;
}

function inTownCore(x: number, z: number): boolean {
  // Keep the street corridor and the plaza clear of trunks.
  if (Math.abs(x) < 150 && z > 40 && z < 66) return true;
  if (x > 10 && x < 48 && z > 18 && z < 44) return true;
  return false;
}

function placeLandmarks(ctx: WorldContext): Placement[] {
  const { heightfield: hf, rng } = ctx;
  const out: Placement[] = [];
  const target = 10;

  for (let i = 0; i < target; i++) {
    const x = -48 + (i / (target - 1)) * 96 + (rng() - 0.5) * 5;
    let shoreZ = -1;
    for (let z = 112; z < 175; z += 1) {
      if (hf.heightAt(x, z) < 0.5) {
        shoreZ = z;
        break;
      }
    }
    if (shoreZ < 0) continue;
    const z = shoreZ - (4.5 + rng() * 6.5);
    if (isCity(x, z)) continue;
    const h = hf.heightAt(x, z);
    if (h < 0.35) continue;

    // Face the sea: baked lean along +X rotated to point +Z.
    const rot = -Math.PI / 2 + (rng() - 0.5) * 0.5;
    out.push({
      x,
      z,
      y: h - 0.06,
      scale: 1.05 + rng() * 0.32,
      variant: Math.floor(rng() * VARIANTS),
      rot,
    });
    ctx.colliders.push({ x, z, r: 0.58, h: 11 });
  }
  return out;
}

function placePalms(ctx: WorldContext, target: number): Placement[] {
  const { heightfield: hf, rng } = ctx;
  const placed: Placement[] = [];
  const maxAttempts = target * 420;

  for (let attempt = 0; attempt < maxAttempts && placed.length < target; attempt++) {
    const x = (rng() * 2 - 1) * 300;
    const z = (rng() * 2 - 1) * 300;
    // The city builds its own planting; nothing may sprout through its paving.
    if (isCity(x, z)) continue;

    const h = hf.heightAt(x, z);
    if (h < 0.3 || h > 16) continue;
    if (hf.slopeAt(x, z) > 0.4) continue;

    const biome = hf.biomeAt(x, z);
    if (biome !== 'sand' && biome !== 'grass') continue;
    if (inTownCore(x, z)) continue;

    // Clusters: the back of the beach, the town edges, and the lower hillside.
    const beach = clamp(1 - Math.abs(h - 3.6) / 7.5, 0.08, 1);
    const townEdge = Math.abs(x) < 165 && z > 8 && z < 118 ? 1 : 0.5;
    const hillside = h > 8 && h < 16 ? 0.85 : 0.55;
    const accepting = clamp(beach * 0.7 + townEdge * 0.35 + hillside * 0.3, 0, 1.35);
    if (rng() > accepting) continue;
    if (tooClose(placed, x, z, MIN_SPACING)) continue;

    // Lean seaward: local +X becomes the outward radial direction.
    const radial = Math.hypot(x, z) || 1;
    const rot = Math.atan2(-(z / radial), x / radial) + (rng() - 0.5) * 0.7;

    const scale = 0.78 + rng() * 0.5;
    const variant = Math.min(VARIANTS - 1, Math.floor(rng() * VARIANTS));

    placed.push({ x, z, y: h - 0.05, scale, variant, rot });
    ctx.colliders.push({ x, z, r: 0.34 * scale + 0.12, h: 10 * scale });
  }

  return placed;
}

/* -------------------------------------------------------------------- build */

export function buildPalms(ctx: WorldContext): WorldModule {
  const group = new THREE.Group();
  group.name = 'palms';

  const rng = ctx.rng;
  const variants: Variant[] = [];
  for (let i = 0; i < VARIANTS; i++) variants.push(buildVariant(rng));

  const time = { value: 0 };
  const materials = variants.map(() => makeMaterial(time));

  const target =
    ctx.quality.name === 'high'
      ? Math.max(200, ctx.quality.palms)
      : Math.max(90, ctx.quality.palms);
  const placements = [...placeLandmarks(ctx), ...placePalms(ctx, target)];

  const buckets: Placement[][] = Array.from({ length: VARIANTS }, () => []);
  for (const p of placements) buckets[p.variant].push(p);

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let v = 0; v < VARIANTS; v++) {
    const list = buckets[v];
    if (list.length === 0) {
      variants[v].geometry.dispose();
      continue;
    }

    const mesh = new THREE.InstancedMesh(variants[v].geometry, materials[v], list.length);
    mesh.name = `palms-${v}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      // Slight per-tree variation layered on top of the vertex colours.
      tint.setRGB(0.9 + rng() * 0.14, 0.93 + rng() * 0.1, 0.86 + rng() * 0.16);
      mesh.setColorAt(i, tint);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  let elapsed = 0;

  return {
    group,
    update(dt: number) {
      elapsed += dt;
      time.value = elapsed;
    },
    dispose() {
      for (const mesh of group.children) {
        if (mesh instanceof THREE.InstancedMesh) {
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
      }
      group.clear();
    },
  };
}
