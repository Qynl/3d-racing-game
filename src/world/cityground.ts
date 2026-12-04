/**
 * Everything at ground level inside the city blocks: the civic park, the service
 * courtyards behind the shopfronts, and the police station forecourt.
 *
 * These are the spaces you glimpse between buildings while driving — they are the
 * difference between "a row of facades" and "a town". All of it is generated from
 * the city plan so nothing spills onto a road or into a building.
 */
import * as THREE from 'three';
import { CITY_GROUND, BLOCKS, LOTS, CIVIC_LOTS, type Block, type Lot } from './cityplan';
import { Buckets } from './buildings';
import type { Collider, WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ palette */

const C = {
  lawn: 0x4f7d3c,
  lawnDry: 0x6f8c47,
  lawnShade: 0x3d6533,
  gravel: 0xc3b093,
  gravelDark: 0xa8967c,
  paving: 0xb3a68f,
  pavingDark: 0x948875,
  concrete: 0x9a938a,
  concreteDark: 0x7d766d,
  asphalt: 0x4b4a47,
  lineWhite: 0xd9d2c2,
  stone: 0x9b8f7c,
  stoneLight: 0xbdb09a,
  stoneDark: 0x6f6556,
  iron: 0x2f3330,
  ironLight: 0x4a504c,
  timber: 0x8a6a48,
  timberDark: 0x5f4a34,
  water: 0x3f9aa6,
  waterLight: 0x63bcc2,
  hedge: 0x3f6b34,
  hedgeLight: 0x5d8a41,
  leaf: 0x3f7a36,
  leafLight: 0x6aa24a,
  leafDark: 0x2b5628,
  trunk: 0x7a5b3f,
  flowerA: 0xd0554b,
  flowerB: 0xe1a33c,
  flowerC: 0xd98cb0,
  flowerD: 0xe7d8b6,
  dumpster: 0x2f5348,
  dumpsterBlue: 0x33586b,
  rust: 0x8a5a3a,
  crate: 0xa87c4e,
  pallet: 0xb99a6d,
  acMetal: 0xa9adaa,
  acDark: 0x6f7672,
  bin: 0x3c4a44,
  blue: 0x2f5f86,
  red: 0xa8443c,
  cream: 0xe9dcc1,
} as const;

/* ------------------------------------------------------------------ helpers */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function tint(color: number, rand: () => number, amount = 0.06): number {
  return new THREE.Color(color)
    .multiplyScalar(1 - amount / 2 + rand() * amount)
    .getHex();
}

/** Upward-facing quad. Order gives a +Y normal. */
function slab(
  b: Buckets['ground'],
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
  color: number,
): void {
  b.quad(V(x0, y, z0), V(x0, y, z1), V(x1, y, z1), V(x1, y, z0), color);
}

/** Circle as a triangle fan at a constant height. */
function disc(
  b: Buckets['ground'],
  cx: number,
  cz: number,
  y: number,
  radius: number,
  color: number,
  segments = 18,
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    b.tri(
      V(cx, y, cz),
      V(cx + Math.cos(a1) * radius, y, cz + Math.sin(a1) * radius),
      V(cx + Math.cos(a0) * radius, y, cz + Math.sin(a0) * radius),
      color,
    );
  }
}

/** Ring of boxes, octagonal-ish planters and fountain basins. */
function ring(
  b: Buckets['wall'],
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  count: number,
  w: number,
  h: number,
  d: number,
  color: number,
): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    b.box(
      w,
      h,
      d,
      cx + Math.cos(a) * radius,
      cy + h / 2,
      cz + Math.sin(a) * radius,
      color,
      0,
      -a,
      0,
    );
  }
}

interface Footprint {
  x: number;
  z: number;
  hw: number;
  hd: number;
  ry: number;
}

const FOOTPRINTS: Footprint[] = [...LOTS, ...CIVIC_LOTS].map((l) => ({
  x: l.x,
  z: l.z,
  hw: l.w / 2,
  hd: l.d / 2,
  ry: l.ry,
}));

function hitsAnyFootprint(x: number, z: number, r: number): boolean {
  for (const f of FOOTPRINTS) {
    const ca = Math.cos(f.ry);
    const sa = Math.sin(f.ry);
    const dx = x - f.x;
    const dz = z - f.z;
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    if (Math.abs(lx) <= f.hw + r && Math.abs(lz) <= f.hd + r) return true;
  }
  return false;
}

function inBlock(b: Block, x: number, z: number, inset = 0): boolean {
  return (
    x > b.x0 + inset && x < b.x1 - inset && z > b.z0 + inset && z < b.z1 - inset
  );
}

function free(b: Block, x: number, z: number, r: number): boolean {
  return inBlock(b, x, z, 1.2) && !hitsAnyFootprint(x, z, r);
}

/** World position at a lot's back wall, offset outward. */
function backOf(l: Lot, out = 0.6): { x: number; z: number } {
  const ca = Math.cos(l.ry);
  const sa = Math.sin(l.ry);
  const lx = 0;
  const lz = -(l.d / 2 + out);
  return { x: l.x + lx * ca + lz * sa, z: l.z - lx * sa + lz * ca };
}

function addCircle(ctx: WorldContext, x: number, z: number, r: number, h: number): void {
  ctx.colliders.push({ x, z, r, h });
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
  const c: Collider = { x, z, r: Math.hypot(hx, hz), box: { hx, hz, rot }, h };
  ctx.colliders.push(c);
}

/* ------------------------------------------------------------- small props */

function shadeTree(
  b: Buckets,
  ctx: WorldContext,
  rand: () => number,
  x: number,
  z: number,
  scale = 1,
): void {
  const y = CITY_GROUND;
  const h = (3.4 + rand() * 1.1) * scale;
  b.wall.box(0.52 * scale, h, 0.52 * scale, x, y + h / 2, z, C.trunk);
  b.wall.box(0.72 * scale, 0.5, 0.72 * scale, x, y + h - 0.3, z, C.timberDark);
  for (let i = 0; i < 3; i++) {
    const a = rand() * Math.PI;
    const len = (1.5 + rand() * 1.2) * scale;
    b.wall.box(0.26 * scale, 0.22 * scale, len, x, y + h * 0.75, z, C.timberDark, 0, a, 0.5);
  }
  const blobs = 4 + Math.floor(rand() * 3);
  for (let i = 0; i < blobs; i++) {
    const a = rand() * Math.PI * 2;
    const rad = rand() * 1.5 * scale;
    const s = (1.5 + rand() * 1.4) * scale;
    b.wall.box(
      s,
      s * 0.72,
      s,
      x + Math.cos(a) * rad,
      y + h + 0.5 + rand() * 0.8,
      z + Math.sin(a) * rad,
      i % 3 === 0 ? C.leafLight : i % 3 === 1 ? C.leaf : C.leafDark,
      0,
      rand() * Math.PI,
      0,
    );
  }
  addCircle(ctx, x, z, 0.5 * scale, h + 2.4);
}

function palmTree(
  b: Buckets,
  ctx: WorldContext,
  rand: () => number,
  x: number,
  z: number,
  scale = 1,
): void {
  const y = CITY_GROUND;
  const h = (4.6 + rand() * 2.2) * scale;
  let px = x;
  let pz = z;
  const lean = (rand() - 0.5) * 0.16;
  const leanZ = (rand() - 0.5) * 0.16;
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const sw = (0.4 - t * 0.12) * scale;
    b.wall.box(
      sw,
      h / segs + 0.06,
      sw,
      px,
      y + (i + 0.5) * (h / segs),
      pz,
      i === 0 ? C.timberDark : i % 2 ? C.trunk : 0x8a6c4c,
    );
    px += lean * (h / segs);
    pz += leanZ * (h / segs);
  }
  const topY = y + h;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rand() * 0.4;
    const len = (2.2 + rand() * 1.1) * scale;
    b.wall.box(
      0.44 * scale,
      0.07,
      len,
      px + Math.cos(a) * len * 0.42,
      topY + 0.12 - Math.abs(Math.sin(a * 2)) * 0.25,
      pz + Math.sin(a) * len * 0.42,
      i % 2 ? C.leaf : C.leafLight,
      0.16,
      -a + Math.PI / 2,
      0,
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = rand() * Math.PI * 2;
    b.wall.box(0.24, 0.24, 0.24, px + Math.cos(a) * 0.26, topY - 0.22, pz + Math.sin(a) * 0.26, 0x6b5a2e);
  }
  addCircle(ctx, px, pz, 0.42 * scale, h + 1.8);
}

function bench(b: Buckets, x: number, z: number, ry: number, color = C.timber): void {
  const y = CITY_GROUND;
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  b.wall.box(2.05, 0.09, 0.5, 0, 0.46, 0, color, 0, 0, 0, m);
  b.wall.box(2.05, 0.38, 0.08, 0, 0.72, -0.22, color, -0.14, 0, 0, m);
  for (const sx of [-0.82, 0.82]) {
    b.wall.box(0.09, 0.44, 0.46, sx, 0.23, 0, C.iron, 0, 0, 0, m);
    b.wall.box(0.08, 0.36, 0.08, sx, 0.62, -0.24, C.iron, 0, 0, 0, m);
  }
}

function bin(b: Buckets, x: number, z: number, color = C.bin): void {
  const y = CITY_GROUND;
  b.wall.box(0.56, 0.86, 0.56, x, y + 0.48, z, color);
  b.wall.box(0.64, 0.09, 0.64, x, y + 0.94, z, C.iron);
  b.wall.box(0.2, 0.06, 0.2, x, y + 1.0, z, C.ironLight);
}

function lampPost(b: Buckets, x: number, z: number, h = 4.4): void {
  const y = CITY_GROUND;
  b.wall.box(0.5, 0.3, 0.5, x, y + 0.15, z, C.stoneDark);
  b.wall.box(0.16, h, 0.16, x, y + h / 2, z, C.iron);
  b.wall.box(0.62, 0.08, 0.62, x, y + h - 0.1, z, C.iron);
  b.wall.box(0.46, 0.36, 0.46, x, y + h + 0.14, z, 0xfff0c8);
  b.wall.box(0.56, 0.1, 0.56, x, y + h + 0.36, z, C.iron);
  b.wall.box(0.1, 0.16, 0.1, x, y + h + 0.48, z, C.iron);
}

function planter(b: Buckets, x: number, z: number, w = 1.2, d = 1.2, h = 0.5): void {
  const y = CITY_GROUND;
  b.wall.box(w, h, d, x, y + h / 2, z, C.stone);
  b.wall.box(w + 0.12, 0.09, d + 0.12, x, y + h, z, C.stoneLight);
  b.ground.box(w - 0.2, 0.05, d - 0.2, x, y + h + 0.02, z, 0x3a2c20);
  for (let i = 0; i < 3; i++) {
    b.wall.box(
      0.34,
      0.4 + (i % 2) * 0.2,
      0.34,
      x + (i - 1) * (w * 0.26),
      y + h + 0.24,
      z + ((i % 2) - 0.5) * 0.24,
      i === 1 ? C.hedgeLight : C.hedge,
    );
  }
}

/* -------------------------------------------------------------------- park */

function buildPark(buckets: Buckets, ctx: WorldContext, block: Block, rand: () => number): void {
  const y = CITY_GROUND;
  const x0 = block.x0;
  const x1 = block.x1;
  const z0 = block.z0;
  const z1 = block.z1;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  // Parks come in two sizes now: the big central garden and the shallow seaside
  // green. Everything below scales off the short side so neither one overflows.
  const side = Math.min(x1 - x0, z1 - z0);
  const s = THREE.MathUtils.clamp(side / 34, 0.56, 1);

  // lawn with gentle mown variation
  for (let x = x0; x < x1; x += 4) {
    for (let z = z0; z < z1; z += 4) {
      const c = tint(x % 8 === 0 ? C.lawnDry : C.lawn, rand, 0.1);
      slab(buckets.ground, x, Math.min(x + 4, x1), z, Math.min(z + 4, z1), y + 0.035, c);
    }
  }

  // perimeter gravel promenade
  const ringW = 2.3;
  slab(buckets.ground, x0, x1, z0, z0 + ringW, y + 0.07, C.gravel);
  slab(buckets.ground, x0, x1, z1 - ringW, z1, y + 0.07, C.gravel);
  slab(buckets.ground, x0, x0 + ringW, z0 + ringW, z1 - ringW, y + 0.07, C.gravel);
  slab(buckets.ground, x1 - ringW, x1, z0 + ringW, z1 - ringW, y + 0.07, C.gravel);

  // cross paths to the fountain
  slab(buckets.ground, cx - 1.5, cx + 1.5, z0 + ringW, cz - 4.4, y + 0.08, C.gravel);
  slab(buckets.ground, cx - 1.5, cx + 1.5, cz + 4.4, z1 - ringW, y + 0.08, C.gravel);
  slab(buckets.ground, x0 + ringW, cx - 4.4, cz - 1.5, cz + 1.5, y + 0.08, C.gravel);
  slab(buckets.ground, cx + 4.4, x1 - ringW, cz - 1.5, cz + 1.5, y + 0.08, C.gravel);

  // fountain plaza
  disc(buckets.ground, cx, cz, y + 0.1, 7.2 * s, C.stoneLight, 28);
  disc(buckets.ground, cx, cz, y + 0.115, 6.4 * s, C.paving, 28);

  /* ---- tiered fountain */
  const fb = buckets.wall;
  ring(fb, cx, y + 0.12, cz, 3.55 * s, 16, 1.5 * s, 0.52, 0.42 * s, C.stone);
  ring(fb, cx, y + 0.64, cz, 3.6 * s, 16, 1.28 * s, 0.14, 0.38 * s, C.stoneLight);
  disc(buckets.glass, cx, cz, y + 0.5, 3.35 * s, C.water, 26);
  ring(fb, cx, y + 0.5, cz, 1.15 * s, 10, 0.5 * s, 1.5, 0.28 * s, C.stone);
  disc(buckets.glass, cx, cz, y + 1.55, 1.75 * s, C.waterLight, 20);
  ring(fb, cx, y + 1.5, cz, 1.8 * s, 14, 0.5 * s, 0.2, 0.26 * s, C.stoneLight);
  fb.box(0.36, 1.2, 0.36, cx, y + 2.2, cz, C.stone);
  fb.box(0.72, 0.18, 0.72, cx, y + 2.85, cz, C.stoneLight);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = 2.7 * s;
    buckets.glass.box(
      0.07,
      0.9,
      0.07,
      cx + Math.cos(a) * r,
      y + 1.05,
      cz + Math.sin(a) * r,
      C.waterLight,
      0,
      0,
      Math.sin(a) * 0.18,
    );
  }
  addCircle(ctx, cx, cz, 3.75 * s, 1.1);

  /* ---- bandstand, north east corner (only where there is room for it) */
  if (side >= 27) {
  const gx = x1 - 6.4;
  const gz = z0 + 7.4;
  const gr = 2.7;
  disc(buckets.ground, gx, gz, y + 0.1, gr + 0.45, C.pavingDark, 16);
  disc(buckets.ground, gx, gz, y + 0.12, gr + 0.2, C.stoneLight, 16);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = gx + Math.cos(a) * gr;
    const pz = gz + Math.sin(a) * gr;
    fb.box(0.22, 2.9, 0.22, px, y + 1.55, pz, C.cream);
    fb.box(0.3, 0.24, 0.3, px, y + 0.24, pz, C.stone);
    if (i % 2 === 0) {
      const a2 = ((i + 1) / 8) * Math.PI * 2;
      const px2 = gx + Math.cos(a2) * gr;
      const pz2 = gz + Math.sin(a2) * gr;
      const mx = (px + px2) / 2;
      const mz = (pz + pz2) / 2;
      const len = Math.hypot(px2 - px, pz2 - pz);
      fb.box(0.1, 0.1, len, mx, y + 1.06, mz, C.cream, 0, -Math.atan2(pz2 - pz, px2 - px) + Math.PI / 2, 0);
      fb.box(0.1, 0.1, len, mx, y + 0.72, mz, C.cream, 0, -Math.atan2(pz2 - pz, px2 - px) + Math.PI / 2, 0);
    }
  }
  fb.box(4.9, 0.36, 4.9, gx, y + 2.96, gz, C.cream);
  const apex = 4.55;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = ((i + 1) / 8) * Math.PI * 2;
    const r = gr + 0.55;
    buckets.roof.tri(
      V(gx, y + apex, gz),
      V(gx + Math.cos(a0) * r, y + 3.12, gz + Math.sin(a0) * r),
      V(gx + Math.cos(a1) * r, y + 3.12, gz + Math.sin(a1) * r),
      i % 2 ? 0x5c7462 : 0x53695a,
    );
  }
  fb.box(0.26, 0.5, 0.26, gx, y + apex + 0.2, gz, C.iron);
  addCircle(ctx, gx, gz, gr + 0.2, 3.2);
  }

  /* ---- pocket park kiosk for the shallow seaside green */
  if (side < 27) {
    const kx = cx - 1.2;
    const kz = z1 - 3.5;
    fb.box(3.4, 0.92, 2.0, kx, y + 0.46, kz, C.timber);
    fb.box(3.6, 0.08, 2.2, kx, y + 0.96, kz, C.stoneLight);
    for (const dx of [-1.55, 1.55]) {
      for (const dz of [-0.85, 0.85]) {
        fb.box(0.1, 2.45, 0.1, kx + dx, y + 1.22, kz + dz, C.timberDark);
      }
    }
    for (let i = 0; i < 3; i++) {
      buckets.cloth.box(3.3, 0.06, 0.6, kx, y + 2.48, kz - 0.62 + i * 0.62, i % 2 === 0 ? C.cream : C.red);
    }
    fb.box(3.5, 0.34, 0.1, kx, y + 2.2, kz - 0.98, C.cream);
    addBox(ctx, kx, kz, 1.8, 1.1, 0, 2.7);
    // a row of benches looking through the palms at the water
    for (const bx of [kx + 4.4, kx + 7.6]) {
      bench(buckets, bx, kz, 0, C.timber);
      addBox(ctx, bx, kz, 1.05, 0.3, 0, 0.9);
    }
  }

  /* ---- hedges and railings around the lawn */
  const hedge = (hx: number, hz: number, w: number, d: number) => {
    fb.box(w, 0.85, d, hx, y + 0.46, hz, C.hedge);
    fb.box(w + 0.1, 0.18, d + 0.1, hx, y + 0.92, hz, C.hedgeLight);
    addBox(ctx, hx, hz, w / 2, d / 2, 0, 0.95);
  };
  // leave the four gate gaps open
  const gate = 3.4;
  const seg = 2.6;
  for (let x = x0 + 1.2; x < x1 - 1.2; x += seg) {
    if (Math.abs(x + seg / 2 - cx) < gate) continue;
    hedge(x + seg / 2, z0 + 0.55, seg - 0.1, 0.6);
    hedge(x + seg / 2, z1 - 0.55, seg - 0.1, 0.6);
  }
  for (let z = z0 + 1.6; z < z1 - 1.2; z += seg) {
    if (Math.abs(z + seg / 2 - cz) < gate) continue;
    hedge(x0 + 0.55, z + seg / 2, 0.6, seg - 0.1);
    hedge(x1 - 0.55, z + seg / 2, 0.6, seg - 0.1);
  }

  // iron railing just outside the hedge
  for (const zz of [z0 + 0.18, z1 - 0.18]) {
    for (let x = x0 + 0.6; x < x1 - 0.4; x += 0.34) {
      if (Math.abs(x - cx) < gate) continue;
      fb.box(0.045, 0.9, 0.045, x, y + 0.45, zz, C.iron);
    }
    for (let x = x0 + 0.6; x < x1 - 0.4; x += 2.4) {
      if (Math.abs(x + 1.2 - cx) < gate) continue;
      fb.box(2.4, 0.06, 0.06, x + 1.2, y + 0.82, zz, C.iron);
      fb.box(2.4, 0.05, 0.05, x + 1.2, y + 0.36, zz, C.iron);
    }
  }
  for (const xx of [x0 + 0.18, x1 - 0.18]) {
    for (let z = z0 + 0.6; z < z1 - 0.4; z += 0.34) {
      if (Math.abs(z - cz) < gate) continue;
      fb.box(0.045, 0.9, 0.045, xx, y + 0.45, z, C.iron);
    }
    for (let z = z0 + 0.6; z < z1 - 0.4; z += 2.4) {
      if (Math.abs(z + 1.2 - cz) < gate) continue;
      fb.box(0.06, 0.06, 2.4, xx, y + 0.82, z + 1.2, C.iron);
      fb.box(0.05, 0.05, 2.4, xx, y + 0.36, z + 1.2, C.iron);
    }
  }

  /* ---- flowerbeds flanking the fountain */
  const bedAt = (bx: number, bz: number, w: number, d: number) => {
    fb.box(w, 0.38, d, bx, y + 0.19, bz, C.stone);
    fb.box(w + 0.14, 0.08, d + 0.14, bx, y + 0.38, bz, C.stoneLight);
    buckets.ground.box(w - 0.24, 0.04, d - 0.24, bx, y + 0.4, bz, 0x3c2d20);
    const cols = [C.flowerA, C.flowerB, C.flowerC, C.flowerD];
    for (let i = 0; i < Math.floor(w * d * 1.5); i++) {
      const fx = bx + (rand() - 0.5) * (w - 0.5);
      const fz = bz + (rand() - 0.5) * (d - 0.5);
      const s = 0.22 + rand() * 0.2;
      buckets.ground.box(s, 0.18 + rand() * 0.2, s, fx, y + 0.48, fz, cols[Math.floor(rand() * 4)]);
    }
  };
  bedAt(cx - 7.6 * s, cz - 4.4 * s, 4.2 * s, 1.6 * s);
  bedAt(cx + 7.6 * s, cz - 4.4 * s, 4.2 * s, 1.6 * s);
  bedAt(cx - 7.6 * s, cz + 4.4 * s, 4.2 * s, 1.6 * s);
  bedAt(cx + 7.6 * s, cz + 4.4 * s, 4.2 * s, 1.6 * s);

  /* ---- furniture */
  bench(buckets, cx - 4.2 * s, cz - 6.1 * s, Math.PI, C.timber);
  bench(buckets, cx + 4.2 * s, cz - 6.1 * s, Math.PI, C.timber);
  bench(buckets, cx - 4.2 * s, cz + 6.1 * s, 0, C.timber);
  bench(buckets, cx + 4.2 * s, cz + 6.1 * s, 0, C.timber);
  addBox(ctx, cx - 4.2 * s, cz - 6.1 * s, 1.05, 0.3, Math.PI, 0.9);
  addBox(ctx, cx + 4.2 * s, cz - 6.1 * s, 1.05, 0.3, Math.PI, 0.9);
  addBox(ctx, cx - 4.2 * s, cz + 6.1 * s, 1.05, 0.3, 0, 0.9);
  addBox(ctx, cx + 4.2 * s, cz + 6.1 * s, 1.05, 0.3, 0, 0.9);

  bin(buckets, x0 + 2.6, z0 + 2.2);
  bin(buckets, x1 - 2.6, z1 - 2.2);

  for (const [lx, lz] of [
    [x0 + 2.4, z0 + 2.4],
    [x1 - 2.4, z0 + 2.4],
    [x0 + 2.4, z1 - 2.4],
    [x1 - 2.4, z1 - 2.4],
  ]) {
    lampPost(buckets, lx, lz, 4.2);
    addCircle(ctx, lx, lz, 0.22, 4.6);
  }

  // shade trees in the lawn quadrants
  for (const [tx, tz] of [
    [x0 + 6.2, cz - 6.8],
    [x0 + 6.2, cz + 6.8],
    [x1 - 13.4, cz + 6.8],
    [x1 - 13.4, cz - 4.2],
    [cx - 9.8, z1 - 5.2],
    [cx + 9.8, z0 + 4.6],
  ]) {
    if (hitsAnyFootprint(tx, tz, 2.4)) continue;
    shadeTree(buckets, ctx, rand, tx, tz, 0.95 + rand() * 0.2);
  }
  for (const [px, pz] of [
    [x0 + 6.4, z0 + 5.2],
    [x1 - 9.6, z1 - 5.4],
    [cx - 11.2, cz + 8.6],
    [cx + 11.2, cz - 8.6],
  ]) {
    if (hitsAnyFootprint(px, pz, 1.6)) continue;
    palmTree(buckets, ctx, rand, px, pz, 0.9 + rand() * 0.2);
  }

  // a couple of chess tables under the trees
  for (const [tx, tz] of [
    [x0 + 8.4, cz + 3.6],
    [x1 - 11.4, cz - 3.6],
  ]) {
    fb.box(0.16, 0.72, 0.16, tx, y + 0.36, tz, C.iron);
    fb.box(0.9, 0.08, 0.9, tx, y + 0.76, tz, C.stoneLight);
  }
}

/* --------------------------------------------------------------- courtyards */

function buildCourtyard(buckets: Buckets, ctx: WorldContext, block: Block, rand: () => number): void {
  const y = CITY_GROUND;
  const cell = 2.6;
  const lotsHere = LOTS.filter((l) => l.block === block.id);

  // Irregular service-yard surface that hugs the backs of the buildings.
  for (let x = block.x0 + 1.1; x < block.x1 - 1.1; x += cell) {
    for (let z = block.z0 + 1.1; z < block.z1 - 1.1; z += cell) {
      const px = x + cell / 2;
      const pz = z + cell / 2;
      if (hitsAnyFootprint(px, pz, 0.15)) continue;
      const base =
        block.kind === 'residential' ? (rand() < 0.35 ? C.lawnShade : C.gravelDark) : rand() < 0.5 ? C.asphalt : C.concreteDark;
      slab(
        buckets.ground,
        x,
        Math.min(x + cell, block.x1 - 1.1),
        z,
        Math.min(z + cell, block.z1 - 1.1),
        y + 0.05,
        tint(base, rand, 0.1),
      );
      // occasional moss / weed in the seams
      if (rand() < 0.1) {
        buckets.ground.box(0.3, 0.1, 0.3, px, y + 0.1, pz, C.hedge);
      }
    }
  }

  /* ---- parking stalls where there is room */
  const bayW = 2.55;
  const bayD = 4.9;
  for (const edge of ['north', 'south'] as const) {
    const ez = edge === 'south' ? block.z1 - 3.2 : block.z0 + 3.2;
    for (let x = block.x0 + 3; x < block.x1 - 3 - bayW; x += bayW + 0.1) {
      if (!free(block, x + bayW / 2, ez, 1.4)) continue;
      let allFree = true;
      for (let k = 0; k < 4; k++) {
        if (!free(block, x + bayW / 2, ez + (edge === 'south' ? -1 : 1) * (k * 1.1), 1.2)) {
          allFree = false;
          break;
        }
      }
      if (!allFree) continue;
      const z0 = ez - (edge === 'south' ? bayD : 0);
      const z1 = ez + (edge === 'south' ? 0 : bayD);
      // painted divider
      buckets.ground.box(0.1, 0.02, bayD, x, y + 0.075, (z0 + z1) / 2, C.lineWhite);
      // wheel stop
      buckets.wall.box(1.9, 0.16, 0.24, x + bayW / 2, y + 0.12, edge === 'south' ? z1 - 0.5 : z0 + 0.5, C.concrete);
    }
  }

  /* ---- dumpsters tucked against the rear walls */
  const dumpSpots: Array<{ x: number; z: number; ry: number }> = [];
  for (const lot of lotsHere) {
    if (dumpSpots.length >= 2) break;
    if (rand() > 0.72) continue;
    const p = backOf(lot, 1.5);
    if (!free(block, p.x, p.z, 1.5)) continue;
    if (dumpSpots.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < 5)) continue;
    dumpSpots.push({ x: p.x, z: p.z, ry: lot.ry });
  }
  for (const d of dumpSpots) {
    const col = rand() < 0.5 ? C.dumpster : C.dumpsterBlue;
    const m = new THREE.Matrix4().makeRotationY(d.ry).setPosition(d.x, y, d.z);
    buckets.wall.box(2.0, 1.15, 1.25, 0, 0.62, 0, col, 0, 0, 0, m);
    buckets.wall.box(2.04, 0.14, 1.3, 0, 1.24, 0, 0x223c35, 0, 0, 0, m);
    // lid ajar
    buckets.wall.box(0.96, 0.09, 1.2, -0.5, 1.4, 0.04, 0x223c35, 0, 0, 0.24, m);
    buckets.wall.box(0.96, 0.09, 1.2, 0.5, 1.28, 0.02, 0x1d332d, 0, 0, 0, m);
    for (const sx of [-0.75, 0.75]) {
      for (const sz of [-0.45, 0.45]) {
        buckets.wall.box(0.22, 0.2, 0.22, sx, 0.1, sz, C.iron, 0, 0, 0, m);
      }
    }
    addBox(ctx, d.x, d.z, 1.05, 0.68, d.ry, 1.3);
    // scattered bags
    for (let i = 0; i < 3; i++) {
      const a = rand() * Math.PI * 2;
      buckets.wall.box(
        0.4 + rand() * 0.2,
        0.34,
        0.44,
        d.x + Math.cos(a) * (1.5 + rand() * 0.8),
        y + 0.17,
        d.z + Math.sin(a) * (1.3 + rand() * 0.6),
        rand() < 0.5 ? 0x2b2b28 : 0x3a3a33,
        0,
        rand() * 3,
        0,
      );
    }
  }

  /* ---- air-conditioning units on the back walls */
  let acCount = 0;
  for (const lot of lotsHere) {
    if (acCount >= 4) break;
    if (rand() > 0.45) continue;
    const p = backOf(lot, 0.5);
    if (!free(block, p.x, p.z, 0.6)) continue;
    const m = new THREE.Matrix4().makeRotationY(lot.ry).setPosition(p.x, y, p.z);
    buckets.wall.box(0.86, 0.72, 0.5, 0, 0.92, 0, C.acMetal, 0, 0, 0, m);
    buckets.wall.box(0.9, 0.08, 0.56, 0, 0.58, 0, C.iron, 0, 0, 0, m);
    for (let i = 0; i < 4; i++) {
      buckets.wall.box(0.7, 0.035, 0.04, 0, 0.72 + i * 0.14, 0.26, C.acDark, 0, 0, 0, m);
    }
    buckets.wall.box(0.1, 0.4, 0.1, 0, 0.35, 0, C.iron, 0, 0, 0, m);
    acCount++;
  }

  /* ---- crates, pallets, an overturned bin */
  const clutter = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < clutter; i++) {
    const px = block.x0 + 3 + rand() * (block.x1 - block.x0 - 6);
    const pz = block.z0 + 3 + rand() * (block.z1 - block.z0 - 6);
    if (!free(block, px, pz, 1.2)) continue;
    const kind = rand();
    if (kind < 0.45) {
      const s = 0.7 + rand() * 0.3;
      buckets.wall.box(s, s * 0.75, s, px, y + s * 0.375 + 0.05, pz, C.crate, 0, rand() * 3, 0);
      if (rand() < 0.5) {
        buckets.wall.box(s * 0.85, s * 0.6, s * 0.85, px, y + s * 0.75 + s * 0.3, pz, C.pallet, 0, rand() * 3, 0);
      }
      addCircle(ctx, px, pz, s * 0.6, 1.2);
    } else if (kind < 0.75) {
      buckets.wall.box(1.15, 0.12, 0.8, px, y + 0.06, pz, C.pallet, 0, rand() * 3, 0);
      buckets.wall.box(1.15, 0.12, 0.8, px, y + 0.24, pz, C.pallet, 0, rand() * 3, 0);
    } else {
      // wheelie bin on its side
      buckets.wall.box(0.58, 0.62, 1.0, px, y + 0.32, pz, C.bin, Math.PI / 2, rand() * 3, 0);
      buckets.wall.box(0.52, 0.06, 0.94, px + 0.34, y + 0.34, pz, C.bin, Math.PI / 2, rand() * 3, 0);
    }
  }

  /* ---- rooftop drainpipes running down the back walls */
  for (const lot of lotsHere) {
    if (rand() > 0.55) continue;
    const p = backOf(lot, 0.28);
    const h = lot.floors * 3.3;
    buckets.wall.box(0.16, h, 0.16, p.x, y + h / 2, p.z, C.concreteDark);
    for (let i = 1; i < 3; i++) {
      buckets.wall.box(0.34, 0.1, 0.34, p.x, y + (h / 3) * i, p.z, C.iron);
    }
  }

  /* ---- laundry lines on the residential band */
  if (block.kind === 'residential') {
    for (let i = 0; i < 2; i++) {
      const px = block.x0 + 5 + rand() * (block.x1 - block.x0 - 10);
      const pz = block.z0 + 5 + rand() * (block.z1 - block.z0 - 9);
      if (!free(block, px, pz, 3.2)) continue;
      const len = 5.5;
      for (const dx of [-len / 2, len / 2]) {
        buckets.wall.box(0.12, 2.3, 0.12, px + dx, y + 1.15, pz, C.timberDark);
        buckets.wall.box(0.7, 0.08, 0.08, px + dx, y + 2.26, pz, C.timberDark);
      }
      buckets.wall.box(len, 0.03, 0.03, px, y + 2.2, pz, 0xcfc6b4);
      const cols = [0xe4dccb, 0xcf6b5a, 0x4f7c8a, 0xe0b74f, 0xd9d2c2];
      for (let k = 0; k < 5; k++) {
        const s = 0.5 + rand() * 0.3;
        buckets.cloth.box(
          s,
          0.75 + rand() * 0.3,
          0.03,
          px - len / 2 + 0.7 + k * 1.0,
          y + 1.82,
          pz,
          cols[k % cols.length],
          0,
          0,
          0,
        );
      }
    }
  }

  /* ---- a service door or two, straight into a back room */
  for (const lot of lotsHere) {
    if (rand() > 0.6) continue;
    const p = backOf(lot, 0.12);
    const m = new THREE.Matrix4().makeRotationY(lot.ry).setPosition(p.x, y, p.z);
    buckets.wall.box(1.15, 2.15, 0.14, 0, 1.08, 0, 0x4c4a42, 0, 0, 0, m);
    buckets.wall.box(1.3, 2.3, 0.1, 0, 1.15, -0.06, C.concreteDark, 0, 0, 0, m);
    buckets.wall.box(0.12, 0.12, 0.1, 0.4, 1.05, 0.1, 0xb9b3a4, 0, 0, 0, m);
  }

  /* ---- back-lane garages and workshops: cheap sheds that make the block
     interior read as a working neighbourhood instead of a paved void. */
  if (block.kind !== 'residential') {
    let sheds = 0;
    for (let attempt = 0; attempt < 30 && sheds < 3; attempt++) {
      const gw = 4.4;
      const gd = 3.2;
      const gx = block.x0 + 3 + rand() * (block.x1 - block.x0 - 6);
      const gz = block.z0 + 3 + rand() * (block.z1 - block.z0 - 6);
      if (!free(block, gx, gz, 3.4)) continue;
      const rot = rand() < 0.5 ? 0 : Math.PI;
      const base = new THREE.Matrix4().makeRotationY(rot).setPosition(gx, y, gz);
      buckets.wall.box(gw, 2.55, gd, 0, 1.27, 0, C.concrete, 0, 0, 0, base);
      buckets.wall.box(gw + 0.24, 0.14, gd + 0.24, 0, 2.62, 0, C.concreteDark, 0, 0, 0, base);
      buckets.ground.box(gw - 0.4, 0.03, gd + 0.04, 0, 0.02, 0.18, C.asphalt, 0, 0, 0, base);
      buckets.wall.box(gw - 0.9, 1.9, 0.08, 0, 0.98, gd / 2 + 0.02, 0x6a6d68, 0, 0, 0, base);
      for (let s = 0; s < 6; s++) {
        buckets.wall.box(gw - 1.0, 0.03, 0.03, 0, 0.25 + s * 0.31, gd / 2 + 0.07, 0x9a958a, 0, 0, 0, base);
      }
      buckets.wall.box(0.7, 0.5, 0.06, gw * 0.34, 1.95, gd / 2 + 0.02, C.iron, 0, 0, 0, base);
      addBox(ctx, gx, gz, gw / 2 + 0.15, gd / 2 + 0.15, rot, 2.9);
      sheds++;
    }
  }
}

/* ------------------------------------------------------------ civic block */

function buildCivic(buckets: Buckets, ctx: WorldContext, block: Block, rand: () => number): void {
  const y = CITY_GROUND;
  const lot = CIVIC_LOTS.find((l) => l.block === block.id);
  const cx = (block.x0 + block.x1) / 2;
  const front = lot ? lot.z + lot.d / 2 : block.z0 + 22;

  // paved apron from the building line to the street
  for (let x = block.x0 + 1.4; x < block.x1 - 1.4; x += 3) {
    for (let z = front; z < block.z1 - 1.4; z += 3) {
      slab(
        buckets.ground,
        x,
        Math.min(x + 3, block.x1 - 1.4),
        z,
        Math.min(z + 3, block.z1 - 1.4),
        y + 0.06,
        tint((Math.floor((x - block.x0) / 3) + Math.floor((z - front) / 3)) % 2 ? C.paving : C.pavingDark, rand, 0.05),
      );
    }
  }

  // kerbed island with a flagpole and planting
  const islandX = cx;
  const islandZ = front + 4.2;
  buckets.wall.box(7.2, 0.34, 2.2, islandX, y + 0.17, islandZ, C.stone);
  buckets.wall.box(7.3, 0.09, 2.3, islandX, y + 0.37, islandZ, C.stoneLight);
  buckets.ground.box(6.7, 0.05, 1.7, islandX, y + 0.38, islandZ, 0x3c2d20);
  for (let i = 0; i < 6; i++) {
    buckets.wall.box(
      0.5,
      0.5 + rand() * 0.3,
      0.5,
      islandX - 2.6 + i * 1.05,
      y + 0.6,
      islandZ + (rand() - 0.5) * 0.5,
      i % 2 ? C.hedge : C.flowerB,
    );
  }
  buckets.wall.box(0.16, 9.5, 0.16, islandX, y + 4.75, islandZ, C.stoneLight);
  buckets.wall.box(0.26, 0.26, 0.26, islandX, y + 9.55, islandZ, 0xe7d8b6);
  buckets.cloth.box(1.5, 0.9, 0.03, islandX + 0.8, y + 8.9, islandZ, 0x2f5f86);
  addBox(ctx, islandX, islandZ, 3.6, 1.1, 0, 1.0);

  // visitor bays to the east of the island
  for (let i = 0; i < 6; i++) {
    const bx = cx + 6.2 + i * 2.7;
    if (bx > block.x1 - 3) break;
    buckets.ground.box(0.1, 0.02, 5.0, bx, y + 0.08, front + 6.2, C.lineWhite);
  }
  buckets.ground.box(0.1, 0.02, 5.0, cx + 6.2 + 6 * 2.7, y + 0.08, front + 6.2, C.lineWhite);

  // motorcycle parking to the west
  for (let i = 0; i < 5; i++) {
    const bx = cx - 6.4 - i * 1.6;
    if (bx < block.x0 + 3) break;
    buckets.ground.box(0.08, 0.02, 2.3, bx, y + 0.08, front + 6.0, C.lineWhite);
    buckets.wall.box(0.24, 0.12, 0.24, bx, y + 0.1, front + 7.0, C.stoneDark);
  }

  // low wall with an entrance gap on the street frontage
  const gate = 6.5;
  for (let x = block.x0 + 0.8; x < block.x1 - 0.8; x += 2.2) {
    if (Math.abs(x + 1.1 - cx) < gate) continue;
    buckets.wall.box(2.2, 0.95, 0.42, x + 1.1, y + 0.48, block.z1 - 0.55, C.stone);
    buckets.wall.box(2.3, 0.12, 0.52, x + 1.1, y + 1.0, block.z1 - 0.55, C.stoneLight);
  }
  for (const sx of [-gate, gate]) {
    buckets.wall.box(0.9, 1.5, 0.9, cx + sx, y + 0.75, block.z1 - 0.6, C.stone);
    buckets.wall.box(1.05, 0.14, 1.05, cx + sx, y + 1.55, block.z1 - 0.6, C.stoneLight);
    buckets.wall.box(0.55, 0.5, 0.55, cx + sx, y + 1.85, block.z1 - 0.6, 0xfff0c8);
  }

  // planters along the forecourt edge
  for (let i = 0; i < 4; i++) {
    const px = block.x0 + 4 + i * ((block.x1 - block.x0 - 8) / 3);
    if (Math.abs(px - cx) < 4) continue;
    planter(buckets, px, block.z1 - 2.4, 1.4, 1.0, 0.55);
    addCircle(ctx, px, block.z1 - 2.4, 0.85, 0.9);
  }

  // a pair of palms framing the entrance
  for (const sx of [-8.5, 8.5]) {
    palmTree(buckets, ctx, rand, cx + sx, block.z1 - 3.2, 1.05);
  }
}

/* ---------------------------------------------------------------- assembly */

export function buildCityGround(ctx: WorldContext): WorldModule {
  const rand = ctx.rng;
  const buckets = new Buckets();

  for (const block of BLOCKS) {
    if (block.kind === 'park') {
      buildPark(buckets, ctx, block, rand);
    } else if (block.kind === 'civic') {
      buildCivic(buckets, ctx, block, rand);
      buildCourtyard(buckets, ctx, block, rand);
    } else {
      buildCourtyard(buckets, ctx, block, rand);
    }
  }

  const materials: Record<string, THREE.Material> = {
    wall: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.6,
    }),
    roof: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.12,
      envMapIntensity: 0.8,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.12,
      metalness: 0.35,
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
  group.name = 'city-ground';
  const meshes: THREE.Mesh[] = [];

  for (const entry of buckets.entries()) {
    const geometry = entry.geometry;
    const mesh = new THREE.Mesh(geometry, materials[entry.key]);
    mesh.castShadow = entry.key === 'wall' || entry.key === 'cloth';
    mesh.receiveShadow = true;
    mesh.name = `city-ground-${entry.key}`;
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
