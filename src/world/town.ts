/**
 * Kōlea Bay village: a curved main street, sidewalks and kerbs, a cross street to a
 * sandy car park, a stone plaza, a beach path, and thirty-odd buildings built from
 * the procedural kit. Everything conforms to the terrain and merges into a handful
 * of vertex-coloured draw calls.
 */
import * as THREE from 'three';
import { mulberry32 } from '../engine/noise';
import type { Heightfield } from './heightfield';
import type { Collider, WorldContext, WorldModule } from './types';
import {
  Buckets,
  TRIM,
  WALL_COLORS,
  ROOF_COLORS,
  ACCENT_COLORS,
  emitBuilding,
  type BuildingSpec,
} from './buildings';

/* ------------------------------------------------------------------ street */

const STREET_Z = (x: number) => 52 + 5.5 * Math.sin(x / 72) - 2.2 * Math.cos(x / 34);
const STREET_SLOPE = (x: number) => (5.5 / 72) * Math.cos(x / 72) + (2.2 / 34) * Math.sin(x / 34);

interface Pt {
  x: number;
  z: number;
}

const ROAD = 0x514d46;
const KERB = 0xc7bda8;
const WALK = 0xb3a890;
const DASH = 0xd8c9a2;
const GRAVEL = 0x8f8474;
const SAND_PATH = 0xd9c4a0;
const STONE = 0xa39a8a;

type BoxCollider = Collider & { box?: { hx: number; hz: number; rot: number } };

function addBox(ctx: WorldContext, x: number, z: number, hx: number, hz: number, rot: number, h: number): void {
  (ctx.colliders as BoxCollider[]).push({
    x,
    z,
    r: Math.hypot(hx, hz),
    box: { hx, hz, rot },
    h,
  });
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

/* ------------------------------------------------------------------ ground */

function ribbon(
  buckets: Buckets,
  hf: Heightfield,
  pts: Pt[],
  halfWidth: number,
  offset: number,
  color: number,
  lift: number,
  rng: () => number,
  variation = 0.05,
): void {
  const buf = buckets.ground;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const nx = -dz;
    const nz = dx;
    const lx = nx * (offset + halfWidth);
    const lz = nz * (offset + halfWidth);
    const rx = nx * (offset - halfWidth);
    const rz = nz * (offset - halfWidth);

    const aL = new THREE.Vector3(a.x + lx, hf.heightAt(a.x + lx, a.z + lz) + lift, a.z + lz);
    const bL = new THREE.Vector3(b.x + lx, hf.heightAt(b.x + lx, b.z + lz) + lift, b.z + lz);
    const bR = new THREE.Vector3(b.x + rx, hf.heightAt(b.x + rx, b.z + rz) + lift, b.z + rz);
    const aR = new THREE.Vector3(a.x + rx, hf.heightAt(a.x + rx, a.z + rz) + lift, a.z + rz);

    const tint = new THREE.Color(color).multiplyScalar(1 - variation / 2 + rng() * variation).getHex();
    buf.quad(aL, bL, bR, aR, tint);
  }
}

function emitStreet(buckets: Buckets, hf: Heightfield, rng: () => number): void {
  const centre: Pt[] = [];
  for (let x = -132; x <= 132; x += 2) centre.push({ x, z: STREET_Z(x) });

  ribbon(buckets, hf, centre, 3.5, 0, ROAD, 0.04, rng, 0.07);
  ribbon(buckets, hf, centre, 1.55, 4.3, WALK, 0.16, rng, 0.05);
  ribbon(buckets, hf, centre, 1.55, -4.3, WALK, 0.16, rng, 0.05);

  // kerb faces
  for (const side of [-1, 1]) {
    const face: Pt[] = [];
    for (let x = -132; x <= 132; x += 2) {
      const z = STREET_Z(x);
      const n = Math.hypot(1, STREET_SLOPE(x));
      face.push({ x, z: z + (side * 3.55) / n });
    }
    ribbon(buckets, hf, face, 0.13, 0, KERB, 0.14, rng, 0.03);
  }

  // faded centre dashes
  for (let x = -128; x < 128; x += 6) {
    const z0 = STREET_Z(x);
    const z1 = STREET_Z(x + 2.1);
    const y = hf.heightAt(x, z0) + 0.07;
    const y1 = hf.heightAt(x + 2.1, z1) + 0.07;
    if (STREET_SLOPE(x) > 0.4) continue;
    buckets.ground.quad(
      new THREE.Vector3(x, y, z0 - 0.09),
      new THREE.Vector3(x + 2.1, y1, z1 - 0.09),
      new THREE.Vector3(x + 2.1, y1, z1 + 0.09),
      new THREE.Vector3(x, y, z0 + 0.09),
      DASH,
    );
  }

  // cross street south to the car park
  const cross: Pt[] = [];
  for (let z = 44; z <= 100; z += 2) cross.push({ x: -22 - (z - 44) * 0.02, z });
  ribbon(buckets, hf, cross, 3.0, 0, ROAD, 0.045, rng, 0.06);
  for (const side of [-1, 1]) {
    const walk: Pt[] = cross.map((p) => ({ x: p.x + side * 3.55, z: p.z }));
    ribbon(buckets, hf, walk, 0.8, 0, WALK, 0.16, rng, 0.04);
  }

  // car park
  for (let x = -42; x < -6; x += 2) {
    for (let z = 92; z < 102; z += 2) {
      const y = hf.heightAt(x, z) + 0.05;
      buckets.ground.quad(
        new THREE.Vector3(x, y, z),
        new THREE.Vector3(x, hf.heightAt(x, z + 2) + 0.05, z + 2),
        new THREE.Vector3(x + 2, hf.heightAt(x + 2, z + 2) + 0.05, z + 2),
        new THREE.Vector3(x + 2, hf.heightAt(x + 2, z) + 0.05, z),
        new THREE.Color(GRAVEL).multiplyScalar(0.94 + rng() * 0.1).getHex(),
      );
    }
  }
  // parking bays
  for (let i = 0; i < 6; i++) {
    const x = -40 + i * 5.4;
    const y = hf.heightAt(x, 94) + 0.07;
    buckets.ground.quad(
      new THREE.Vector3(x, y, 94),
      new THREE.Vector3(x, hf.heightAt(x, 100) + 0.07, 100),
      new THREE.Vector3(x + 0.12, hf.heightAt(x + 0.12, 100) + 0.07, 100),
      new THREE.Vector3(x + 0.12, y, 94),
      0xe7dcc4,
    );
  }

  // promenade along the top of the beach
  const prom: Pt[] = [];
  for (let x = -112; x <= 112; x += 3) prom.push({ x, z: 104 + Math.sin(x / 46) * 1.1 });
  ribbon(buckets, hf, prom, 1.5, 0, 0xc9b99c, 0.1, rng, 0.04);

  // sandy path from the car park down to the water
  const path: Pt[] = [];
  for (let z = 100; z <= 146; z += 2) path.push({ x: -22 + Math.sin((z - 100) * 0.16) * 1.4, z });
  ribbon(buckets, hf, path, 1.5, 0, SAND_PATH, 0.07, rng, 0.05);

  // a few stone steps where the path drops off the terrace
  for (let z = 104; z <= 124; z += 2.4) {
    const x = -22 + Math.sin((z - 100) * 0.16) * 1.4;
    const y = hf.heightAt(x, z) + 0.08;
    buckets.wall.box(3.4, 0.16, 0.5, x, y - 0.04, z, STONE, 0, STREET_SLOPE(x) * 0.2, 0);
  }

  // town welcome sign at the western entrance
  {
    const sx = -119;
    const sz = STREET_Z(sx) + 6.4;
    const sy = hf.heightAt(sx, sz);
    for (const dx of [-1.1, 1.1]) {
      buckets.wall.box(0.18, 2.4, 0.18, sx + dx, sy + 1.2, sz, 0x7c5f42, 0, 0, 0);
    }
    buckets.wall.box(2.7, 0.9, 0.12, sx, sy + 2.2, sz, 0xf1e4c8, 0, 0, 0);
    buckets.wall.box(2.8, 0.08, 0.16, sx, sy + 2.66, sz, 0x2f6f68, 0, 0, 0);
    buckets.wall.box(2.8, 0.08, 0.16, sx, sy + 1.74, sz, 0x2f6f68, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      buckets.wall.box(0.2 + (i % 3) * 0.07, 0.26, 0.03, sx - 0.9 + i * 0.36, sy + 2.22, sz + 0.08, 0x2b3a36, 0, 0, 0);
    }
  }
}

/* ------------------------------------------------------------------- plaza */

function emitPlaza(buckets: Buckets, hf: Heightfield, ctx: WorldContext, rng: () => number): void {
  const x0 = 12;
  const x1 = 46;
  const z0 = 20;
  const z1 = 42;
  const tile = 1.35;

  for (let x = x0; x < x1; x += tile) {
    for (let z = z0; z < z1; z += tile) {
      const c = new THREE.Color(0xb4a78f).multiplyScalar(0.9 + rng() * 0.14).getHex();
      buckets.ground.quad(
        new THREE.Vector3(x + 0.03, hf.heightAt(x, z) + 0.12, z + 0.03),
        new THREE.Vector3(x + 0.03, hf.heightAt(x, z + tile) + 0.12, z + tile - 0.03),
        new THREE.Vector3(x + tile - 0.03, hf.heightAt(x + tile, z + tile) + 0.12, z + tile - 0.03),
        new THREE.Vector3(x + tile - 0.03, hf.heightAt(x + tile, z) + 0.12, z + 0.03),
        c,
      );
    }
  }

  // low stone wall on the back and sides, open to the street
  const wallH = 0.55;
  const seg = 2.0;
  for (let x = x0; x <= x1; x += seg) {
    const y = hf.heightAt(x, z0);
    buckets.wall.box(seg + 0.05, wallH, 0.36, x + seg / 2, y + wallH / 2, z0, 0x9d9484, 0, 0, 0);
    buckets.wall.box(seg + 0.11, 0.12, 0.46, x + seg / 2, y + wallH + 0.02, z0, 0xb7ae9c, 0, 0, 0);
    addBox(ctx, x + seg / 2, z0, seg / 2, 0.24, 0, wallH);
  }
  for (const x of [x0, x1]) {
    for (let z = z0; z <= z1; z += seg) {
      const y = hf.heightAt(x, z);
      buckets.wall.box(0.36, wallH, seg + 0.05, x, y + wallH / 2, z + seg / 2, 0x9d9484, 0, 0, 0);
      buckets.wall.box(0.46, 0.12, seg + 0.11, x, y + wallH + 0.02, z + seg / 2, 0xb7ae9c, 0, 0, 0);
      addBox(ctx, x, z + seg / 2, 0.24, seg / 2, 0, wallH);
    }
  }

  // circular planter for the banyan
  const cx = 28;
  const cz = 30;
  const cy = hf.heightAt(cx, cz);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    buckets.wall.box(0.7, 0.62, 0.42, cx + Math.cos(a) * 2.2, cy + 0.31, cz + Math.sin(a) * 2.2, 0xa89c88, 0, -a, 0);
    buckets.wall.box(0.78, 0.1, 0.5, cx + Math.cos(a) * 2.2, cy + 0.64, cz + Math.sin(a) * 2.2, 0xbdb29c, 0, -a, 0);
  }
  buckets.ground.box(4.2, 0.2, 4.2, cx, cy + 0.1, cz, 0x5d4c37);
  addBox(ctx, cx, cz, 2.3, 2.3, 0, 0.7);

  // benches around the plaza
  for (const [bx, bz, ry] of [
    [20, 24, 0.3],
    [36, 24, -0.4],
    [18, 36, 1.2],
    [40, 35, -1.1],
  ]) {
    const y = hf.heightAt(bx, bz);
    const m = new THREE.Matrix4().makeRotationY(ry).setPosition(bx, y, bz);
    buckets.wall.box(2.1, 0.1, 0.52, 0, 0.46, 0, 0x9a7a52, 0, 0, 0, m);
    buckets.wall.box(2.1, 0.42, 0.09, 0, 0.72, -0.24, 0x9a7a52, -0.12, 0, 0, m);
    for (const sx of [-0.85, 0.85]) {
      buckets.wall.box(0.1, 0.46, 0.46, sx, 0.23, 0, 0x4b4a44, 0, 0, 0, m);
    }
  }
}

/* --------------------------------------------------------------- buildings */

function footprintHeight(hf: Heightfield, x: number, z: number, w: number, d: number, ry: number) {
  let min = Infinity;
  let max = -Infinity;
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  for (const [lx, lz] of [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ]) {
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    const h = hf.heightAt(wx, wz);
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { min, max };
}

interface Lot {
  x: number;
  z: number;
  w: number;
  d: number;
  ry: number;
  storeys: 1 | 2;
  civic?: boolean;
}

function emitLot(buckets: Buckets, hf: Heightfield, ctx: WorldContext, lot: Lot, rng: () => number): void {
  const { min, max } = footprintHeight(hf, lot.x, lot.z, lot.w, lot.d, lot.ry);
  const baseY = min - 0.18;
  const base = new THREE.Matrix4().makeRotationY(lot.ry).setPosition(lot.x, baseY, lot.z);

  const spec: BuildingSpec = {
    width: lot.w,
    depth: lot.d,
    storeys: lot.storeys,
    wall: pick(rng, WALL_COLORS),
    trim: TRIM,
    roofColor: pick(rng, ROOF_COLORS),
    accent: pick(rng, ACCENT_COLORS),
    roof: lot.civic ? 'hip' : pick(rng, ['gable', 'gable', 'gable', 'hip', 'shed'] as const),
    veranda: true,
    awning: rng() < 0.55,
    sign: true,
    foundation: Math.max(0.35, max - min + 0.4),
    civic: lot.civic,
  };

  emitBuilding(buckets, spec, base, rng);
  addBox(ctx, lot.x, lot.z, lot.w / 2 + 0.35, lot.d / 2 + 0.35, lot.ry, lot.storeys === 2 ? 6.2 : 3.4);
}

function placeRows(buckets: Buckets, hf: Heightfield, ctx: WorldContext, rng: () => number): number {
  let count = 0;
  const maxBuildings = 31;

  const blocked = (cx: number, w: number, side: -1 | 1): boolean => {
    const a = cx - w / 2;
    const b = cx + w / 2;
    // cross street
    if (b > -34 && a < -8) return true;
    if (side === -1) {
      // plaza and the meeting hall's forecourt
      if (b > 6 && a < 54) return true;
      if (b > -92 && a < -52) return true;
    }
    return false;
  };

  for (const side of [-1, 1] as const) {
    let x = -116;
    while (x < 112 && count < maxBuildings) {
      const w = 8.5 + rng() * 5.5;
      const gap = 2.2 + rng() * 3.6;
      const cx = x + w / 2;
      x += w + gap;
      if (blocked(cx, w, side)) continue;

      const setback = (side === -1 ? 12.6 : 13.2) + rng() * 1.8;
      const zc = STREET_Z(cx);
      const z = zc + side * setback;
      const ry = (side === -1 ? 0 : Math.PI) - Math.atan(STREET_SLOPE(cx));
      const storeys: 1 | 2 = rng() < 0.34 ? 2 : 1;

      emitLot(buckets, hf, ctx, { x: cx, z, w, d: 7.5 + rng() * 2.5, ry, storeys }, rng);
      count++;
    }
  }

  // the meeting hall, set back behind the street
  emitLot(
    buckets,
    hf,
    ctx,
    { x: -72, z: 26, w: 17, d: 12, ry: 0.04, storeys: 2, civic: true },
    rng,
  );
  count++;

  // beachfront cottages looking straight out to sea
  for (const bx of [-96, -62, 24, 64, 98]) {
    if (count >= maxBuildings + 3) break;
    const jitter = (rng() - 0.5) * 1.6;
    emitLot(
      buckets,
      hf,
      ctx,
      { x: bx + jitter, z: 92.5, w: 8.4 + rng() * 2.2, d: 7.2, ry: (rng() - 0.5) * 0.08, storeys: 1 },
      rng,
    );
    count++;
  }

  return count;
}

/* -------------------------------------------------------------------- build */

export function buildTown(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = mulberry32(0x5eed1a2b);
  const buckets = new Buckets();

  emitStreet(buckets, hf, rng);
  emitPlaza(buckets, hf, ctx, rng);
  placeRows(buckets, hf, ctx, rng);

  const materials: Record<string, THREE.Material> = {
    wall: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.65,
    }),
    roof: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      metalness: 0.42,
      envMapIntensity: 1.05,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0.55,
      envMapIntensity: 1.35,
    }),
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    ground: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.97,
      metalness: 0,
    }),
  };

  const group = new THREE.Group();
  group.name = 'town';
  const meshes: THREE.Mesh[] = [];

  for (const entry of buckets.entries()) {
    const material = materials[entry.key];
    const mesh = new THREE.Mesh(entry.geometry, material);
    mesh.castShadow = entry.key === 'wall' || entry.key === 'roof' || entry.key === 'cloth';
    mesh.receiveShadow = true;
    mesh.name = `town-${entry.key}`;
    group.add(mesh);
    meshes.push(mesh);
  }

  return {
    group,
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const mat of Object.values(materials)) mat.dispose();
    },
  };
}
