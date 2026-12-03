/**
 * The back block: a second commercial lane behind the main street, with taller
 * shop-houses, a market square and a service alley. It fills the gap the village
 * left between the waterfront row and the hillside, so the town reads as a town
 * from the beach rather than a single straggling street.
 *
 * Uses the shared building kit (`Buckets` + `emitBuilding`) so the whole block is
 * five vertex-coloured draw calls plus three painted signs.
 */
import * as THREE from 'three';
import { mulberry32 } from '../engine/noise';
import type { Heightfield } from './heightfield';
import type { Collider, WorldContext, WorldModule } from './types';
import {
  ACCENT_COLORS,
  Buckets,
  ROOF_COLORS,
  TRIM,
  WALL_COLORS,
  emitBuilding,
  type BuildingSpec,
} from './buildings';

/* ------------------------------------------------------------------ palette */

const GRAVEL = 0x8d8273;
const GRAVEL_DARK = 0x796f61;
const STONE = 0xa39a8a;
const TIMBER = 0x7c5f42;
const DECK = 0x9c7c57;
const CLOTH_CREAM = 0xeadcc2;

type BoxCollider = Collider & { box?: { hx: number; hz: number; rot: number } };

/* ------------------------------------------------------------------- layout */

const LANE_Z = (x: number) => 22 + 2.2 * Math.sin(x / 64);

/** Rectangles the block must not build into: the plaza, hall, cross street, market. */
const EXCLUSIONS: Array<{ x0: number; x1: number; z0: number; z1: number }> = [
  { x0: 10, x1: 48, z0: 17, z1: 45 }, // the town plaza
  { x0: -82, x1: -61, z0: 17, z1: 35 }, // the meeting hall
  { x0: -37, x1: -7, z0: 34, z1: 102 }, // the cross street to the beach
  { x0: -59, x1: -33, z0: 24, z1: 41 }, // the market square
  { x0: -1.5, x1: 8.5, z0: 33, z1: 48 }, // the service alley
  { x0: -1, x1: 9, z0: 14, z1: 48 }, // the west connector
  { x0: 46, x1: 55, z0: 14, z1: 48 }, // the east connector
];

function overlaps(x0: number, x1: number, z0: number, z1: number): boolean {
  for (const r of EXCLUSIONS) {
    if (x0 < r.x1 && x1 > r.x0 && z0 < r.z1 && z1 > r.z0) return true;
  }
  return false;
}

function addBox(
  ctx: WorldContext,
  x: number,
  z: number,
  hx: number,
  hz: number,
  rot: number,
  h: number,
): void {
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

interface Pt {
  x: number;
  z: number;
}

function ribbon(
  buckets: Buckets,
  hf: Heightfield,
  pts: Pt[],
  halfWidth: number,
  offset: number,
  color: number,
  lift: number,
  rng: () => number,
  variation = 0.06,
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

    const tint = new THREE.Color(color)
      .multiplyScalar(1 - variation / 2 + rng() * variation)
      .getHex();
    buf.quad(aL, bL, bR, aR, tint);
  }
}

function emitLane(buckets: Buckets, hf: Heightfield, rng: () => number): void {
  // West lane, then a short dog-leg around the plaza, then the east lane.
  const west: Pt[] = [];
  for (let x = -122; x <= 8; x += 2) west.push({ x, z: LANE_Z(x) });
  ribbon(buckets, hf, west, 2.7, 0, GRAVEL, 0.05, rng, 0.09);
  ribbon(buckets, hf, west, 0.18, 2.72, STONE, 0.12, rng, 0.04);
  ribbon(buckets, hf, west, 0.18, -2.72, STONE, 0.12, rng, 0.04);

  const east: Pt[] = [];
  for (let x = 50; x <= 122; x += 2) east.push({ x, z: LANE_Z(x) });
  ribbon(buckets, hf, east, 2.7, 0, GRAVEL, 0.05, rng, 0.09);
  ribbon(buckets, hf, east, 0.18, 2.72, STONE, 0.12, rng, 0.04);
  ribbon(buckets, hf, east, 0.18, -2.72, STONE, 0.12, rng, 0.04);

  // Connectors down to the main street on both sides of the plaza.
  for (const cx of [4, 50]) {
    const leg: Pt[] = [];
    for (let z = LANE_Z(cx) - 2; z <= 48; z += 2) leg.push({ x: cx, z });
    ribbon(buckets, hf, leg, 2.3, 0, GRAVEL, 0.05, rng, 0.07);
    ribbon(buckets, hf, leg, 0.16, 2.32, STONE, 0.12, rng, 0.03);
    ribbon(buckets, hf, leg, 0.16, -2.32, STONE, 0.12, rng, 0.03);
  }

  // Wheel ruts and a few patched potholes give the gravel some history.
  for (let i = 0; i < 60; i++) {
    const x = -118 + rng() * 236;
    if (x > 8 && x < 50) continue;
    const z0 = LANE_Z(x) + (rng() - 0.5) * 3.6;
    const w = 0.5 + rng() * 1.6;
    const d = 0.24 + rng() * 0.3;
    const y = hf.heightAt(x, z0) + 0.062;
    buckets.ground.quad(
      new THREE.Vector3(x - w / 2, y, z0 - d / 2),
      new THREE.Vector3(x - w / 2, y, z0 + d / 2),
      new THREE.Vector3(x + w / 2, y, z0 + d / 2),
      new THREE.Vector3(x + w / 2, y, z0 - d / 2),
      new THREE.Color(GRAVEL_DARK).multiplyScalar(0.9 + rng() * 0.2).getHex(),
    );
  }
}

/* ---------------------------------------------------------------- buildings */

interface Lot {
  x: number;
  z: number;
  w: number;
  d: number;
  ry: number;
  storeys: 1 | 2;
  tall?: boolean;
  wall: number;
  roofColor: number;
  accent: number;
  sign?: string;
}

function footprintHeight(hf: Heightfield, lot: Lot) {
  const cos = Math.cos(lot.ry);
  const sin = Math.sin(lot.ry);
  let min = Infinity;
  let max = -Infinity;
  for (const [lx, lz] of [
    [-lot.w / 2, -lot.d / 2],
    [lot.w / 2, -lot.d / 2],
    [lot.w / 2, lot.d / 2],
    [-lot.w / 2, lot.d / 2],
  ]) {
    const wx = lot.x + lx * cos + lz * sin;
    const wz = lot.z - lx * sin + lz * cos;
    const h = hf.heightAt(wx, wz);
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { min, max };
}

/** A third storey set back above a flat-roofed shop, with its own cornice. */
function emitTopFloor(
  b: Buckets,
  lot: Lot,
  base: THREE.Matrix4,
  wallH: number,
  y: number,
): void {
  const w = lot.w * 0.88;
  const d = lot.d * 0.84;
  const h = 2.85;
  const joint = new THREE.Color(lot.wall).multiplyScalar(0.86).getHex();

  b.wall.box(w, h, d, 0, y + h / 2, -0.25, lot.wall, 0, 0, 0, base);
  b.wall.box(w + 0.16, 0.16, d + 0.16, 0, y + h, -0.25, TRIM, 0, 0, 0, base);
  b.wall.box(w + 0.1, 0.12, d + 0.1, 0, y + 0.02, -0.25, TRIM, 0, 0, 0, base);

  // clapboard lines
  for (let i = 1; i < 6; i++) {
    b.wall.box(w - 0.1, 0.02, 0.03, 0, y + 0.28 + i * 0.42, -0.25 + d / 2 + 0.01, joint, 0, 0, 0, base);
  }

  // two windows on the lane side
  for (const sx of [-1, 1]) {
    const wx = sx * w * 0.24;
    const wz = -0.25 + d / 2 + 0.02;
    b.glass.box(0.92, 1.05, 0.06, wx, y + 1.55, wz, 0x25363a, 0, 0, 0, base);
    b.wall.box(1.12, 0.1, 0.14, wx, y + 2.13, wz + 0.03, TRIM, 0, 0, 0, base);
    b.wall.box(1.12, 0.1, 0.14, wx, y + 0.97, wz + 0.03, TRIM, 0, 0, 0, base);
    b.wall.box(0.1, 1.2, 0.14, wx - 0.56, y + 1.55, wz + 0.03, TRIM, 0, 0, 0, base);
    b.wall.box(0.1, 1.2, 0.14, wx + 0.56, y + 1.55, wz + 0.03, TRIM, 0, 0, 0, base);
    b.wall.box(1.24, 0.08, 0.2, wx, y + 0.95, wz + 0.06, TRIM, 0, 0, 0, base);
    for (let i = 0; i < 5; i++) {
      b.wall.box(0.82, 0.04, 0.02, wx, y + 1.12 + i * 0.2, wz + 0.05, TRIM, 0.5, 0, 0, base);
    }
  }

  // flat cap + rooftop tank
  b.roof.box(w + 0.3, 0.16, d + 0.3, 0, y + h + 0.06, -0.25, lot.roofColor, 0, 0, 0, base);
  b.roof.box(0.9, 0.9, 0.9, w * 0.22, y + h + 0.55, -0.9, 0x7c8a86, 0, 0.4, 0, base);
  b.wall.box(0.1, 0.5, 0.1, w * 0.14, y + h + 0.25, -0.9, TIMBER, 0, 0, 0, base);
  b.wall.box(0.1, 0.5, 0.1, w * 0.3, y + h + 0.25, -0.9, TIMBER, 0, 0, 0, base);
  void wallH;
}

/** External stair up the side of a shop to a first-floor door. */
function emitSideStair(b: Buckets, lot: Lot, base: THREE.Matrix4, groundY: number): void {
  const side = lot.w / 2 + 0.55;
  const steps = 8;
  const rise = 0.24;
  const run = 0.32;
  for (let i = 0; i < steps; i++) {
    b.wall.box(1.15, rise, run, side, groundY + rise / 2 + i * rise, lot.d / 2 - 0.4 - i * run, TIMBER, 0, 0, 0, base);
  }
  const topY = groundY + steps * rise;
  b.wall.box(1.5, 0.14, 1.5, side + 0.1, topY, lot.d / 2 - 0.4 - steps * run - 0.6, DECK, 0, 0, 0, base);
  for (const sz of [-1, 1]) {
    b.wall.box(0.1, 0.95, 0.1, side + 0.75, topY + 0.55, lot.d / 2 - 0.4 - steps * run - 0.6 + sz * 0.62, TIMBER, 0, 0, 0, base);
  }
  b.wall.box(0.08, 0.08, 1.32, side + 0.75, topY + 1.0, lot.d / 2 - 0.4 - steps * run - 0.6, TIMBER, 0, 0, 0, base);
  // door in the side wall at the top of the stair
  b.wall.box(0.1, 1.95, 0.9, lot.w / 2 - 0.03, topY + 1.0, lot.d / 2 - 0.4 - steps * run - 1.3, lot.accent, 0, 0, 0, base);
}

function emitBalcony(b: Buckets, lot: Lot, base: THREE.Matrix4, y: number): void {
  const w = lot.w * 0.56;
  const z = lot.d / 2 + 0.65;
  b.wall.box(w, 0.12, 1.35, 0, y, z, DECK, 0, 0, 0, base);
  b.wall.box(w, 0.1, 1.45, 0, y - 0.1, z, TIMBER, 0, 0, 0, base);
  for (const sx of [-1, 1]) {
    b.wall.box(0.1, 0.95, 0.1, sx * (w / 2 - 0.06), y + 0.53, z + 0.62, TRIM, 0, 0, 0, base);
  }
  b.wall.box(w, 0.09, 0.1, 0, y + 1.0, z + 0.62, TRIM, 0, 0, 0, base);
  b.wall.box(w, 0.06, 0.08, 0, y + 0.35, z + 0.62, TRIM, 0, 0, 0, base);
  const count = Math.max(4, Math.round(w / 0.24));
  for (let i = 0; i <= count; i++) {
    const bx = -w / 2 + (i / count) * w;
    b.wall.box(0.045, 0.68, 0.045, bx, y + 0.66, z + 0.62, TRIM, 0, 0, 0, base);
  }
}

function emitLot(b: Buckets, hf: Heightfield, ctx: WorldContext, lot: Lot, rng: () => number): void {
  const { min, max } = footprintHeight(hf, lot);
  const baseY = min - 0.18;
  const base = new THREE.Matrix4().makeRotationY(lot.ry).setPosition(lot.x, baseY, lot.z);

  const spec: BuildingSpec = {
    width: lot.w,
    depth: lot.d,
    storeys: lot.storeys,
    wall: lot.wall,
    trim: TRIM,
    roofColor: lot.roofColor,
    accent: lot.accent,
    roof: lot.tall ? 'flat' : pick(rng, ['gable', 'gable', 'hip', 'shed'] as const),
    veranda: false,
    awning: rng() < 0.6,
    // the kit's hanging board needs a veranda to hang from; this block has its own
    // painted shopfront signs instead
    sign: false,
    foundation: Math.max(0.35, max - min + 0.4),
  };

  emitBuilding(b, spec, base, rng);

  if (lot.tall) emitTopFloor(b, lot, base, 5.95, 6.36);
  if (rng() < 0.55) emitBalcony(b, lot, base, 3.18 + 0.12);
  if (rng() < 0.35) emitSideStair(b, lot, base, 0.12);

  // A doorway lantern and a bench by the shopfront, so the lane feels used.
  const doorX = lot.w * 0.24;
  b.wall.box(0.2, 0.34, 0.2, doorX, 3.15, lot.d / 2 + 0.16, 0x2f3a37, 0, 0, 0, base);
  b.wall.box(0.13, 0.18, 0.13, doorX, 3.34, lot.d / 2 + 0.16, 0xffe6b0, 0, 0, 0, base);

  addBox(ctx, lot.x, lot.z, lot.w / 2 + 0.3, lot.d / 2 + 0.3, lot.ry, lot.tall ? 9.6 : lot.storeys === 2 ? 6.3 : 3.5);
}

function planLots(rng: () => number): Lot[] {
  const lots: Lot[] = [];
  const palette = WALL_COLORS;

  const tryPlace = (
    side: -1 | 1,
    cx: number,
    w: number,
    storeys: 1 | 2,
    tall: boolean,
    sign?: string,
  ) => {
    const d = 7.4 + rng() * 1.6;
    const z = LANE_Z(cx) + side * (d / 2 + 4.9);
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = z - d / 2;
    const z1 = z + d / 2;
    if (overlaps(x0, x1, z0, z1)) return false;
    if (z1 > 38 || z0 < 4) return false;

    lots.push({
      x: cx,
      z,
      w,
      d,
      ry: side === -1 ? Math.PI : 0,
      storeys,
      tall,
      wall: pick(rng, palette),
      roofColor: pick(rng, ROOF_COLORS),
      accent: pick(rng, ACCENT_COLORS),
      sign,
    });
    return true;
  };

  // North row: faces the lane, backs onto the hillside.
  let x = -118;
  let tallBudget = 3;
  while (x < 118) {
    const w = 7.2 + rng() * 4.6;
    const cx = x + w / 2;
    x += w + 1.6 + rng() * 2.6;
    if (cx > 8 && cx < 46) {
      // the plaza frontage: keep the north side open for a couple of shops only
      if (rng() < 0.4) continue;
    }
    const tall = tallBudget > 0 && rng() < 0.28;
    if (tall) tallBudget--;
    tryPlace(1, cx, w, tall ? 2 : rng() < 0.7 ? 2 : 1, tall);
  }

  // South row: the taller shopfronts, broken by the market and the plaza.
  x = -118;
  let signBudget = 3;
  while (x < 118) {
    const w = 8.0 + rng() * 4.4;
    const cx = x + w / 2;
    x += w + 1.4 + rng() * 3.2;
    const tall = tallBudget > 0 && rng() < 0.25;
    if (tall) tallBudget--;
    let sign: string | undefined;
    if (signBudget > 0 && rng() < 0.22) {
      sign = signBudget === 3 ? 'BAKERY' : signBudget === 2 ? 'HARDWARE' : 'MARKET';
      signBudget--;
    }
    tryPlace(-1, cx, w, rng() < 0.62 ? 2 : 1, tall, sign);
  }

  return lots;
}

/* -------------------------------------------------------------- the market */

function emitMarket(b: Buckets, hf: Heightfield, ctx: WorldContext, rng: () => number): void {
  const cx = -46;
  const cz = 30;
  const ground = hf.heightAt(cx, cz);

  // Pavilion: six posts, a shallow hip tin roof, a counter and a bell.
  const pw = 8.4;
  const pd = 5.0;
  const postH = 3.1;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.wall.box(0.18, postH, 0.18, cx + sx * (pw / 2 - 0.35), ground + postH / 2, cz + sz * (pd / 2 - 0.35), TIMBER, 0, 0, 0);
      b.wall.box(0.26, 0.2, 0.26, cx + sx * (pw / 2 - 0.35), ground + 0.1, cz + sz * (pd / 2 - 0.35), STONE, 0, 0, 0);
    }
  }
  // roof
  const eaveY = ground + postH + 0.1;
  const ridgeY = eaveY + 1.0;
  const hw = pw / 2 + 0.7;
  const hd = pd / 2 + 0.7;
  const ridgeHalf = hw * 0.42;
  const A = new THREE.Vector3(cx - hw, eaveY, cz + hd);
  const B = new THREE.Vector3(cx + hw, eaveY, cz + hd);
  const C = new THREE.Vector3(cx + ridgeHalf, ridgeY, cz);
  const D = new THREE.Vector3(cx - ridgeHalf, ridgeY, cz);
  b.roof.quad(A, B, C, D, 0x5f6a62, undefined, true);
  const A2 = new THREE.Vector3(cx + hw, eaveY, cz - hd);
  const B2 = new THREE.Vector3(cx - hw, eaveY, cz - hd);
  b.roof.quad(A2, B2, D, C, 0x5f6a62, undefined, true);
  b.roof.tri(new THREE.Vector3(cx + hw, eaveY, cz + hd), new THREE.Vector3(cx + hw, eaveY, cz - hd), C, 0x5f6a62);
  b.roof.tri(new THREE.Vector3(cx - hw, eaveY, cz - hd), new THREE.Vector3(cx - hw, eaveY, cz + hd), D, 0x5f6a62);
  b.wall.box(pw + 1.4, 0.12, 0.1, cx, eaveY - 0.02, cz + hd, TRIM, 0, 0, 0);
  b.wall.box(pw + 1.4, 0.12, 0.1, cx, eaveY - 0.02, cz - hd, TRIM, 0, 0, 0);

  // back counter + shelves
  b.wall.box(pw - 1.0, 0.95, 0.55, cx, ground + 0.48, cz - pd / 2 + 0.5, 0x8a6a4a, 0, 0, 0);
  b.wall.box(pw - 1.0, 0.1, 0.7, cx, ground + 0.98, cz - pd / 2 + 0.5, 0xa07a52, 0, 0, 0);

  // produce stalls in front
  for (let i = 0; i < 3; i++) {
    const sx = cx - 2.8 + i * 2.8;
    const sz = cz + pd / 2 + 1.5;
    const gy = hf.heightAt(sx, sz);
    b.wall.box(2.1, 0.12, 1.0, sx, gy + 0.86, sz, 0x9a7a52, 0, 0, 0);
    for (const lx of [-0.85, 0.85]) {
      for (const lz of [-0.35, 0.35]) {
        b.wall.box(0.1, 0.86, 0.1, sx + lx, gy + 0.43, sz + lz, TIMBER, 0, 0, 0);
      }
    }
    // striped awning
    for (let s = 0; s < 6; s++) {
      const x0 = sx - 1.1 + (s / 6) * 2.2;
      const x1 = sx - 1.1 + ((s + 1) / 6) * 2.2;
      const col = s % 2 === 0 ? 0xc9604c : CLOTH_CREAM;
      b.cloth.quad(
        new THREE.Vector3(x0, gy + 2.25, sz - 0.55),
        new THREE.Vector3(x1, gy + 2.25, sz - 0.55),
        new THREE.Vector3(x1, gy + 2.05, sz + 0.65),
        new THREE.Vector3(x0, gy + 2.05, sz + 0.65),
        col,
        undefined,
        true,
      );
    }
    for (const lx of [-1.05, 1.05]) {
      b.wall.box(0.08, 2.2, 0.08, sx + lx, gy + 1.1, sz + 0.62, TIMBER, 0, 0, 0);
    }
    // crates of fruit
    for (let c = 0; c < 3; c++) {
      const cxp = sx - 0.7 + c * 0.7;
      b.wall.box(0.42, 0.26, 0.34, cxp, gy + 1.0, sz, 0xa98455, 0, 0.1 * c, 0);
      b.wall.box(0.36, 0.12, 0.28, cxp, gy + 1.16, sz, c === 0 ? 0xd8723c : c === 1 ? 0xd9c24a : 0x7fae4a, 0, 0.1 * c, 0);
    }
    addBox(ctx, sx, sz, 1.2, 0.7, 0, 2.3);
  }

  // flagpole with a faded flag
  const fx = cx + pw / 2 + 2.2;
  const fz = cz - 1.4;
  const fy = hf.heightAt(fx, fz);
  b.wall.box(0.13, 7.2, 0.13, fx, fy + 3.6, fz, 0xd8d2c2, 0, 0, 0);
  b.wall.box(0.3, 0.16, 0.3, fx, fy + 7.2, fz, 0xc9b07a, 0, 0, 0);
  const flagA = new THREE.Vector3(fx + 0.06, fy + 6.9, fz);
  const flagB = new THREE.Vector3(fx + 0.06, fy + 6.9, fz + 1.7);
  const flagC = new THREE.Vector3(fx + 0.06, fy + 5.95, fz + 1.55);
  const flagD = new THREE.Vector3(fx + 0.06, fy + 5.95, fz);
  b.cloth.tri(flagA, flagB, flagC, 0x2f6f68);
  b.cloth.tri(flagA, flagC, flagD, 0x2f6f68);

  // string of bunting between the pavilion and the flagpole
  for (let i = 0; i < 12; i++) {
    const t = i / 12;
    const x0 = cx + 3.4 + t * 3.4;
    const y0 = ground + 3.0 - Math.sin(t * Math.PI) * 0.55;
    const z0 = cz + 2.4;
    b.cloth.tri(
      new THREE.Vector3(x0, y0, z0),
      new THREE.Vector3(x0 + 0.3, y0, z0),
      new THREE.Vector3(x0 + 0.15, y0 - 0.34, z0),
      i % 2 === 0 ? 0xd8c46a : 0xc9604c,
    );
  }

  addBox(ctx, cx, cz, pw / 2, pd / 2, 0, 3.4);
}

/* ------------------------------------------------------------- service alley */

function emitAlley(b: Buckets, hf: Heightfield, ctx: WorldContext, rng: () => number): void {
  const ax = 3.4;
  const z0 = 34;
  const z1 = 46;

  // Steps up the terrace lip toward the main street.
  for (let z = z0; z <= z1; z += 1.2) {
    const y = hf.heightAt(ax, z) + 0.1;
    b.wall.box(3.0, 0.16, 0.55, ax, y - 0.06, z, STONE, 0, 0, 0);
  }
  // Gravel strip between the steps.
  for (let z = z0; z < z1; z += 1.0) {
    const y = hf.heightAt(ax + 1.2, z) + 0.06;
    b.ground.quad(
      new THREE.Vector3(ax + 1.2, y, z),
      new THREE.Vector3(ax + 1.2, hf.heightAt(ax + 1.2, z + 1) + 0.06, z + 1),
      new THREE.Vector3(ax + 2.4, hf.heightAt(ax + 2.4, z + 1) + 0.06, z + 1),
      new THREE.Vector3(ax + 2.4, hf.heightAt(ax + 2.4, z) + 0.06, z),
      GRAVEL,
    );
  }

  const gy = hf.heightAt(ax, z0 + 2);

  // Bins and crates against the wall.
  for (let i = 0; i < 4; i++) {
    const bx = ax - 1.0 + rng() * 0.4;
    const bz = z0 + 2.2 + i * 1.5;
    const y = hf.heightAt(bx, bz);
    b.wall.box(0.62, 0.86, 0.58, bx, y + 0.43, bz, i % 2 === 0 ? 0x3f5a52 : 0x6b5a44, 0, rng() * 0.3, 0);
    b.wall.box(0.68, 0.08, 0.64, bx, y + 0.9, bz, 0x2f3a36, 0, rng() * 0.3, 0);
  }

  // Laundry line between two posts, with clothes pegged out.
  const px1 = ax - 1.1;
  const px2 = ax + 1.9;
  const pz = z0 + 6.4;
  const py = hf.heightAt(px1, pz);
  for (const px of [px1, px2]) {
    b.wall.box(0.11, 2.5, 0.11, px, py + 1.25, pz, TIMBER, 0, 0, 0);
    b.wall.box(0.3, 0.1, 0.3, px, py + 2.5, pz, TIMBER, 0, 0, 0);
  }
  b.wall.box(3.0, 0.02, 0.02, (px1 + px2) / 2, py + 2.42, pz, 0xcdbfa6, 0, 0, 0);
  const clothes: Array<[number, number, number]> = [
    [-0.9, 0.1, 0.9],
    [-0.2, 0.75, 0.55],
    [0.6, 1.15, 0.7],
  ];
  for (const [dx, drop, h] of clothes) {
    b.cloth.quad(
      new THREE.Vector3((px1 + px2) / 2 + dx - 0.36, py + 2.4 - drop, pz),
      new THREE.Vector3((px1 + px2) / 2 + dx + 0.36, py + 2.4 - drop, pz),
      new THREE.Vector3((px1 + px2) / 2 + dx + 0.3, py + 2.4 - drop - h, pz + 0.02),
      new THREE.Vector3((px1 + px2) / 2 + dx - 0.3, py + 2.4 - drop - h, pz + 0.02),
      dx < 0 ? 0xcfc0a4 : dx < 0.5 ? 0x8fa9a2 : 0xc98a6e,
      undefined,
      true,
    );
  }

  // Lean-to against the alley wall.
  const lx = ax + 2.1;
  const lz = z0 + 1.0;
  const ly = hf.heightAt(lx, lz);
  b.wall.box(1.7, 0.1, 2.4, lx, ly + 2.2, lz, 0x5a6a64, 0.18, 0, 0);
  for (const [dx, dz] of [
    [-0.7, -1.0],
    [-0.7, 1.0],
    [0.7, -1.0],
    [0.7, 1.0],
  ]) {
    b.wall.box(0.09, 2.15, 0.09, lx + dx, ly + 1.07, lz + dz, TIMBER, 0, 0, 0);
  }
  b.wall.box(1.4, 0.75, 0.5, lx, ly + 0.38, lz - 0.6, 0x8a6a4a, 0, 0, 0);
  b.wall.box(1.4, 0.08, 0.6, lx, ly + 0.78, lz - 0.6, 0xa07a52, 0, 0, 0);

  // A puddle of shade and a spare water tank complete the service yard.
  b.wall.box(0.9, 1.15, 0.9, ax - 1.1, gy + 0.6, z0 + 4.9, 0x7c8a86, 0, 0.3, 0);
  b.roof.box(0.94, 0.1, 0.94, ax - 1.1, gy + 1.2, z0 + 4.9, 0x5d6b67, 0, 0.3, 0);

  // only the lean-to is solid; the alley itself must stay walkable
  addBox(ctx, ax + 2.1, z0 + 1.0, 0.9, 1.2, 0, 2.2);
}

/* ------------------------------------------------------------------- signs */

function makeSignTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);

  // weathering: grain, streaks, chipped paint
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 160;
    ctx.fillStyle = `rgba(60,44,30,${0.02 + Math.random() * 0.05})`;
    ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 2);
  }
  for (let i = 0; i < 12; i++) {
    const x = Math.random() * 512;
    ctx.fillStyle = `rgba(70,50,32,${0.03 + Math.random() * 0.04})`;
    ctx.fillRect(x, 0, 2 + Math.random() * 6, 160);
  }

  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 140);

  ctx.fillStyle = fg;
  ctx.font = 'bold 78px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 86);

  ctx.font = '20px Georgia, serif';
  ctx.fillStyle = fg;
  ctx.globalAlpha = 0.7;
  ctx.fillText('KŌLEA BAY', 256, 136);
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* -------------------------------------------------------------------- build */

export function buildTownBack(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = mulberry32(0x51de7a11);
  const b = new Buckets();

  emitLane(b, hf, rng);

  const lots = planLots(rng);
  for (const lot of lots) emitLot(b, hf, ctx, lot, rng);

  emitMarket(b, hf, ctx, rng);
  emitAlley(b, hf, ctx, rng);

  const materials: Record<string, THREE.Material> = {
    wall: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.6,
    }),
    roof: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.38,
      envMapIntensity: 1.0,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.18,
      metalness: 0.5,
      envMapIntensity: 1.3,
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
  group.name = 'townback';
  const meshes: THREE.Mesh[] = [];
  const signTextures: THREE.CanvasTexture[] = [];
  const signMaterials: THREE.Material[] = [];

  for (const entry of b.entries()) {
    const material = materials[entry.key];
    const mesh = new THREE.Mesh(entry.geometry, material);
    mesh.castShadow = entry.key === 'wall' || entry.key === 'roof' || entry.key === 'cloth';
    mesh.receiveShadow = true;
    mesh.name = `townback-${entry.key}`;
    group.add(mesh);
    meshes.push(mesh);
  }

  // Painted boards on the shopfronts that claimed one.
  for (const lot of lots) {
    if (!lot.sign) continue;
    const tex = makeSignTexture(lot.sign, '#efe2c6', '#2b3a36');
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    signTextures.push(tex);
    signMaterials.push(mat);

    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.82), mat);
    const front = lot.z + (Math.cos(lot.ry) * (lot.d / 2 + 0.28));
    const y = hf.heightAt(lot.x, lot.z) + 2.9;
    board.position.set(lot.x, y, front);
    board.rotation.y = lot.ry;
    board.castShadow = false;
    group.add(board);
  }

  return {
    group,
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const mesh of group.children) {
        if (mesh instanceof THREE.Mesh && mesh.geometry instanceof THREE.PlaneGeometry) {
          mesh.geometry.dispose();
        }
      }
      for (const mat of Object.values(materials)) mat.dispose();
      for (const mat of signMaterials) mat.dispose();
      for (const tex of signTextures) tex.dispose();
    },
  };
}

/* keep the oxide palette honest — unused imports are trimmed by the bundler */
void DECK;
