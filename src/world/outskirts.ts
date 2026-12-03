/**
 * The neighbourhood above the village: rows of small timber houses climbing the
 * green slope behind the main street. Built from three procedural house variants
 * crossed with four paint schemes, then instanced, so a whole hillside of homes
 * costs a handful of draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config';
import type { Collider, WorldContext, WorldModule } from './types';

interface Scheme {
  wall: number;
  trim: number;
  roof: number;
  door: number;
}

const SCHEMES: Scheme[] = [
  { wall: 0xe9dcc2, trim: 0xf7f0e2, roof: 0x7b5a45, door: 0x2f5d55 },
  { wall: 0xdfae91, trim: 0xf3e5d2, roof: 0x4c6b62, door: 0x7a3f34 },
  { wall: 0xb9cdb2, trim: 0xf0eee2, roof: 0x8a4638, door: 0x3c4f63 },
  { wall: 0xe4d3a8, trim: 0xfaf1de, roof: 0x5a5f63, door: 0x7d5a3c },
];

const tmpColor = new THREE.Color();

function tint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  tmpColor.setHex(hex);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = tmpColor.r;
    arr[i * 3 + 1] = tmpColor.g;
    arr[i * 3 + 2] = tmpColor.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function box(
  parts: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  hex: number,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  parts.push(tint(g, hex));
}

/** Triangular gable ends at z = ±d/2. */
function gableEnds(
  parts: THREE.BufferGeometry[],
  w: number,
  rh: number,
  d: number,
  y: number,
  hex: number,
): void {
  const zf = d / 2;
  const positions = new Float32Array([
    -w / 2, 0, zf, w / 2, 0, zf, 0, rh, zf, w / 2, 0, -zf, -w / 2, 0, -zf, 0, rh, -zf,
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.computeVertexNormals();
  g.translate(0, y, 0);
  parts.push(tint(g, hex));
}

/** One small Hawaiian plantation-style cottage, facing +Z. */
function makeHouse(scheme: Scheme, variant: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const w = variant === 0 ? 6.2 : variant === 1 ? 5.2 : 7.4;
  const d = variant === 0 ? 5.4 : variant === 1 ? 4.6 : 6.0;
  const storeys = variant === 2 ? 2 : 1;
  const h = storeys === 2 ? 5.4 : 3.0;
  const rh = variant === 2 ? 1.5 : 1.9;

  // stone footing and body
  box(parts, w + 0.35, 0.55, d + 0.35, 0, 0.27, 0, 0x9a917f);
  box(parts, w, h, d, 0, h / 2 + 0.45, 0, scheme.wall);

  // skirting shadow line
  box(parts, w + 0.06, 0.12, d + 0.06, 0, 0.62, 0, 0x8d8271);

  // roof slabs
  const over = 0.55;
  const halfD = d / 2 + over;
  const slope = Math.atan2(rh, halfD);
  const slabLen = Math.hypot(halfD, rh);
  const roofY = 0.45 + h;

  for (const s of [1, -1]) {
    const slab = new THREE.BoxGeometry(w + 1.0, 0.11, slabLen);
    slab.rotateX(s * slope);
    slab.translate(0, roofY + rh / 2, (s * halfD) / 2);
    parts.push(tint(slab, scheme.roof));
  }
  gableEnds(parts, w, rh, d, roofY, scheme.wall);

  // ridge cap
  box(parts, w + 1.05, 0.1, 0.22, 0, roofY + rh, 0, scheme.roof);

  // fascia
  box(parts, w + 1.0, 0.12, 0.1, 0, roofY + 0.04, halfD, scheme.trim);
  box(parts, w + 1.0, 0.12, 0.1, 0, roofY + 0.04, -halfD, scheme.trim);

  // windows: two or three across the front, one on each side
  const winY = storeys === 2 ? 3.5 : 1.75;
  const cols = w > 6.5 ? 3 : 2;
  for (let i = 0; i < cols; i++) {
    const wx = (i - (cols - 1) / 2) * (w / (cols + 0.4));
    box(parts, 1.0, 1.15, 0.08, wx, winY, d / 2 + 0.04, 0x2c3d40);
    box(parts, 0.9, 1.02, 0.06, wx, winY, d / 2 + 0.075, 0x8fb6b8);
    box(parts, 1.12, 0.09, 0.12, wx, winY + 0.62, d / 2 + 0.07, scheme.trim);
    box(parts, 1.12, 0.09, 0.12, wx, winY - 0.62, d / 2 + 0.07, scheme.trim);
    box(parts, 0.07, 1.24, 0.12, wx - 0.52, winY, d / 2 + 0.07, scheme.trim);
    box(parts, 0.07, 1.24, 0.12, wx + 0.52, winY, d / 2 + 0.07, scheme.trim);
    // mullion
    box(parts, 0.05, 1.02, 0.05, wx, winY, d / 2 + 0.09, scheme.trim);
  }
  if (storeys === 2) {
    for (let i = 0; i < 2; i++) {
      const wx = (i - 0.5) * 2.2;
      box(parts, 1.0, 1.1, 0.08, wx, 1.75, d / 2 + 0.04, 0x2c3d40);
      box(parts, 0.9, 0.98, 0.06, wx, 1.75, d / 2 + 0.075, 0x9dbfc0);
    }
  }
  // side windows
  for (const s of [-1, 1]) {
    const side = new THREE.BoxGeometry(0.08, 1.05, 0.9);
    side.translate((s * w) / 2 + 0.03, winY, 0);
    parts.push(tint(side, 0x2f4144));
  }

  // door + frame + step
  const doorX = variant === 1 ? 0 : -w * 0.18;
  box(parts, 1.05, 2.15, 0.1, doorX, 1.55, d / 2 + 0.05, 0x3b2f26);
  box(parts, 1.22, 2.3, 0.08, doorX, 1.6, d / 2 + 0.03, scheme.trim);
  box(parts, 1.2, 0.16, 0.55, doorX, 0.58, d / 2 + 0.3, 0xa89d8b);
  box(parts, 1.35, 0.14, 0.7, doorX, 0.5, d / 2 + 0.55, 0x9c917f);

  // porch on the front
  if (variant !== 1) {
    const pw = w * 0.9;
    box(parts, pw, 0.14, 1.5, 0, 0.5, d / 2 + 0.9, 0xb3a58d);
    for (const s of [-1, 1]) {
      box(parts, 0.14, 2.2, 0.14, (s * pw) / 2.1, 1.6, d / 2 + 1.45, scheme.trim);
    }
    const proof = new THREE.BoxGeometry(pw + 0.3, 0.1, 1.75);
    proof.rotateX(0.16);
    proof.translate(0, 2.75, d / 2 + 0.95);
    parts.push(tint(proof, scheme.roof));
    box(parts, pw, 0.1, 0.1, 0, 2.62, d / 2 + 1.6, scheme.trim);
  }

  // chimney / vent
  if (variant === 0) box(parts, 0.55, 1.5, 0.55, w * 0.28, roofY + rh * 0.7, -d * 0.18, 0x8d8271);

  // all parts must share the same attributes before merging
  for (const p of parts) {
    p.deleteAttribute('uv');
    p.clearGroups();
  }
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

export function buildOutskirts(ctx: WorldContext): WorldModule {
  const { heightfield: hf, rng } = ctx;
  const group = new THREE.Group();
  group.name = 'outskirts';

  const variants: THREE.BufferGeometry[] = [];
  for (let v = 0; v < 3; v++) {
    for (const scheme of SCHEMES) variants.push(makeHouse(scheme, v));
  }

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
  });

  const spots: Array<{ x: number; z: number; y: number; rot: number; v: number }> = [];
  const boxColliders: Collider[] = [];

  const taken = (x: number, z: number) => {
    for (const c of ctx.colliders) {
      if ((c.x - x) * (c.x - x) + (c.z - z) * (c.z - z) < (c.r + 3.6) ** 2) return true;
    }
    for (const s of spots) {
      if ((s.x - x) * (s.x - x) + (s.z - z) * (s.z - z) < 12 * 12) return true;
    }
    return false;
  };

  // Rows climbing the slope behind the village.
  for (let z = 20; z >= -110; z -= 15) {
    for (let x = -150; x <= 150; x += 15) {
      if (spots.length > 78) break;
      const jx = x + (rng() - 0.5) * 7;
      const jz = z + (rng() - 0.5) * 7;
      // keep the main street and its frontage clear
      if (jz > 34 && jz < 70 && Math.abs(jx) < 146) continue;
      const h = hf.heightAt(jx, jz);
      if (h < 3.2 || h > 58) continue;
      if (hf.slopeAt(jx, jz) > 0.36) continue;
      if (hf.biomeAt(jx, jz) === 'water') continue;
      if (taken(jx, jz)) continue;

      const n = hf.normalAt(jx, jz);
      // face downhill
      const rot = Math.atan2(-n.x, -n.z) + Math.PI;
      spots.push({ x: jx, z: jz, y: h, rot, v: (rng() * variants.length) | 0 });
    }
  }

  // A few beachfront cottages facing the water.
  for (let x = -125; x <= 125; x += 17) {
    if (rng() < 0.35) continue;
    const jx = x + (rng() - 0.5) * 4;
    const jz = 92 + rng() * 8;
    const h = hf.heightAt(jx, jz);
    if (h < 2.2 || h > 6) continue;
    if (taken(jx, jz)) continue;
    spots.push({ x: jx, z: jz, y: h, rot: 0.1 + (rng() - 0.5) * 0.2, v: (rng() * variants.length) | 0 });
  }

  const byVariant: typeof spots[] = variants.map(() => []);
  for (const s of spots) byVariant[s.v].push(s);

  const dummy = new THREE.Object3D();
  for (let v = 0; v < variants.length; v++) {
    const list = byVariant[v];
    if (!list.length) {
      variants[v].dispose();
      continue;
    }
    const mesh = new THREE.InstancedMesh(variants[v], material, list.length);
    mesh.name = `outskirts-${v}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      dummy.position.set(s.x, s.y - 0.1, s.z);
      dummy.rotation.set(0, s.rot, 0);
      dummy.scale.setScalar(0.94 + (i % 5) * 0.03);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  for (const s of spots) {
    const isLarge = s.v >= 6;
    const hx = isLarge ? 4.2 : 3.6;
    const hz = isLarge ? 3.4 : 3.0;
    boxColliders.push({
      x: s.x,
      z: s.z,
      r: Math.hypot(hx, hz),
      box: { hx, hz, rot: s.rot },
      h: 6,
    });
  }
  ctx.colliders.push(...boxColliders);

  void PALETTE;

  return {
    group,
    dispose() {
      for (const g of variants) g.dispose();
      material.dispose();
    },
  };
}
