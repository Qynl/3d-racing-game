/**
 * Coconut palms — the silhouette of the whole cove.
 *
 * Five procedurally grown variants, each merged into a single vertex-coloured
 * BufferGeometry and drawn with one InstancedMesh. Trunks are built ring by ring with
 * a base flare and a gradual seaward lean; each crown carries 12–14 fronds whose
 * leaflets are real geometry, plus a few coconuts and a skirt of dead frond bases.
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

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const DOWN = new THREE.Vector3(0, -1, 0);
const VARIANTS = 5;
const MIN_SPACING = 9;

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
  const rings = 18;
  const sides = 9;
  const baseR = 0.29 + rng() * 0.07;

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.06, height * 0.24, 0),
    new THREE.Vector3(lean * 0.26, height * 0.53, 0),
    new THREE.Vector3(lean * 0.6, height * 0.79, 0),
    new THREE.Vector3(lean, height, 0),
  ]);

  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];
  const index: number[] = [];

  const dark = new THREE.Color(PALETTE.trunk);
  const light = new THREE.Color(PALETTE.trunkLight);
  const ringColor = new THREE.Color();

  const side = new THREE.Vector3();
  const up = new THREE.Vector3();

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);

    side.crossVectors(tan, Z_AXIS);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    up.crossVectors(side, tan).normalize();

    // Base flare, taper, and the stepped leaf-scar rings that read as a palm trunk.
    const flare = 1 + 0.8 * Math.pow(1 - t, 7);
    const taper = 1 - 0.44 * t;
    const ripple = 1 + 0.05 * Math.sin(t * 52 + i * 0.8);
    const radius = baseR * taper * flare * ripple;

    const band = 0.5 + 0.5 * Math.sin(t * 52);
    ringColor
      .copy(dark)
      .lerp(light, 0.2 + band * 0.5 + t * 0.22 + (rng() - 0.5) * 0.06);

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
      sway.push(0.05 + Math.pow(t, 2.1) * 0.55);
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

/* -------------------------------------------------------------------- frond */

function buildFrond(len: number, rng: () => number): THREE.BufferGeometry {
  const spineSteps = 14;
  const leafletCount = 20;

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(len * 0.2, len * 0.07, 0),
    new THREE.Vector3(len * 0.45, len * 0.05, 0),
    new THREE.Vector3(len * 0.68, -len * 0.07, 0),
    new THREE.Vector3(len * 0.86, -len * 0.25, 0),
    new THREE.Vector3(len, -len * 0.5, 0),
  ]);

  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];

  const dark = new THREE.Color(PALETTE.frondDark);
  const mid = new THREE.Color(PALETTE.frondMid);
  const light = new THREE.Color(PALETTE.frondLight);
  const tint = new THREE.Color().setHSL(0.24 + rng() * 0.035, 0.45, 0.5);
  const cA = new THREE.Color();
  const cB = new THREE.Color();

  // Spine ribbon
  for (let i = 0; i < spineSteps; i++) {
    const t0 = i / spineSteps;
    const t1 = (i + 1) / spineSteps;
    const p0 = curve.getPointAt(t0);
    const p1 = curve.getPointAt(t1);
    const w0 = 0.055 * (1 - t0 * 0.9);
    const w1 = 0.055 * (1 - t1 * 0.9);

    cA.copy(dark).lerp(mid, 0.25 + t0 * 0.5).lerp(tint, 0.12);
    cB.copy(dark).lerp(mid, 0.25 + t1 * 0.5).lerp(tint, 0.12);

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
      1.0 + t0 * 0.25,
      1.0 + t0 * 0.25,
      1.0 + t1 * 0.25,
      1.0 + t1 * 0.25,
    );
  }

  // Leaflets
  for (let i = 0; i < leafletCount; i++) {
    const t = 0.07 + (i / (leafletCount - 1)) * 0.9;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const envelope = Math.sin(Math.PI * Math.pow(t, 0.56));
    const leafLen = len * (0.155 + rng() * 0.055) * envelope;
    if (leafLen < 0.02) continue;

    const baseSway = 1.05 + t * 0.22;

    for (let s = 0; s < 2; s++) {
      const sign = s === 0 ? -1 : 1;
      const dir = new THREE.Vector3(0, 0, sign)
        .addScaledVector(tan, 0.52)
        .addScaledVector(DOWN, 0.58)
        .normalize();

      const base = new THREE.Vector3(p.x, p.y, p.z);
      const baseA = base.clone().addScaledVector(tan, -0.055);
      const baseB = base.clone().addScaledVector(tan, 0.055);
      const tip = base.clone().addScaledVector(dir, leafLen);
      const tipHalf = tan.clone().multiplyScalar(0.013);
      const tipA = tip.clone().sub(tipHalf);
      const tipB = tip.clone().add(tipHalf);

      cA.copy(dark).lerp(mid, 0.35).lerp(tint, 0.18);
      cB.copy(mid).lerp(light, 0.55 + rng() * 0.3);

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
        baseSway + 0.5,
        baseSway + 0.5,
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
    const radial = 0.16 + rng() * 0.34;
    const radius = 0.15 + rng() * 0.055;
    const geo = new THREE.IcosahedronGeometry(radius, 1);
    geo.scale(1, 1.22, 1);
    geo.rotateY(rng() * Math.PI);
    geo.rotateX((rng() - 0.5) * 0.5);
    geo.translate(
      crown.x + Math.cos(a) * radial,
      crown.y - 0.34 - rng() * 0.55,
      crown.z + Math.sin(a) * radial,
    );
    const color = new THREE.Color(PALETTE.palmNut).offsetHSL(
      0,
      (rng() - 0.5) * 0.06,
      (rng() - 0.5) * 0.12,
    );
    paintPrimitive(geo, color, 1.0);
    out.push(geo.index ? geo.toNonIndexed() : geo);
  }
  return out;
}

function buildFrondSkirt(crown: THREE.Vector3, rng: () => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];
  const count = 11;
  const dark = new THREE.Color(0x57402a);
  const mid = new THREE.Color(0x8a6a44);

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.25;
    const outward = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const base = new THREE.Vector3(crown.x, crown.y - 0.06, crown.z);
    const len = 0.65 + rng() * 0.8;
    const tip = base
      .clone()
      .addScaledVector(outward, len * 0.5)
      .addScaledVector(DOWN, len);
    const w = 0.055;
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
      1.0,
      1.0,
      1.45,
    );
  }

  return rawGeometry(pos, col, sway);
}

/* ------------------------------------------------------------------ variant */

function buildVariant(rng: () => number): Variant {
  const height = 7.6 + rng() * 4.4;
  const leanAngle = 0.06 + rng() * 0.2; // ~3.4° to ~15°
  const lean = Math.tan(leanAngle) * height;
  const crown = new THREE.Vector3(lean, height, 0);

  const parts: THREE.BufferGeometry[] = [buildTrunk(height, lean, rng)];

  const frondCount = 12 + Math.floor(rng() * 3);
  for (let i = 0; i < frondCount; i++) {
    const length = (3.4 + rng() * 1.5) * (0.86 + height / 36);
    const frond = buildFrond(length, rng);
    frond.rotateZ(-0.45 + rng() * 1.02);
    frond.rotateY((i / frondCount) * Math.PI * 2 + (rng() - 0.5) * 0.4);
    frond.translate(crown.x, crown.y, crown.z);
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
    roughness: 0.84,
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
        transformed.x += sin(uTime * 1.12 + palmPhase + transformed.y * 0.18) * 0.115 * palmWeight;
        transformed.z += cos(uTime * 0.87 + palmPhase * 1.31 + transformed.y * 0.13) * 0.09 * palmWeight;
        transformed.y += sin(uTime * 1.47 + palmPhase * 0.71) * 0.028 * palmWeight;`,
      );
  };
  material.customProgramCacheKey = () => 'palm-sway-v1';
  return material;
}

/* ---------------------------------------------------------------- placement */

function placePalms(ctx: WorldContext, target: number): Placement[] {
  const { heightfield: hf, rng } = ctx;
  const placed: Placement[] = [];
  const minDistSq = MIN_SPACING * MIN_SPACING;
  const maxAttempts = target * 320;

  for (let attempt = 0; attempt < maxAttempts && placed.length < target; attempt++) {
    const x = (rng() * 2 - 1) * 292;
    const z = (rng() * 2 - 1) * 292;

    const h = hf.heightAt(x, z);
    if (h < 0.35 || h > 15) continue;
    if (hf.slopeAt(x, z) > 0.34) continue;

    const biome = hf.biomeAt(x, z);
    if (biome !== 'sand' && biome !== 'grass') continue;

    // Bias to the back of the beach, and to the cove side of the island.
    const beachWeight = clamp(1 - Math.abs(h - 4.1) / 8.6, 0.1, 1);
    const coveWeight = z > 25 ? 1 : 0.62;
    if (rng() > beachWeight * coveWeight) continue;

    let free = true;
    for (let i = 0; i < placed.length; i++) {
      const dx = placed[i].x - x;
      const dz = placed[i].z - z;
      if (dx * dx + dz * dz < minDistSq) {
        free = false;
        break;
      }
    }
    if (!free) continue;

    // Lean seaward: the baked lean points along local +X, so rotate +X to face outward.
    let ox = x;
    let oz = z;
    const radial = Math.hypot(ox, oz) || 1;
    ox /= radial;
    oz /= radial;
    const rot = Math.atan2(-oz, ox) + (rng() - 0.5) * 0.7;

    const scale = 0.78 + rng() * 0.5;
    const variant = Math.min(VARIANTS - 1, Math.floor(rng() * VARIANTS));

    placed.push({ x, z, y: h - 0.05, scale, variant, rot });
    ctx.colliders.push({
      x,
      z,
      r: 0.4 * scale + 0.14,
      h: 9 * scale,
    });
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

  const target = Math.max(14, Math.floor(ctx.quality.palms));
  const placements = placePalms(ctx, target);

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
