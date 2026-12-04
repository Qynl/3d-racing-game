/**
 * The lived-in layer of Kōlea Bay.
 *
 * Buildings and roads are generated; this is the hand-dressed part that makes the
 * streets feel inhabited: painted side walls, café spill-out on the pavement, flower
 * and fruit carts, chalkboard menus, potted plants, string lights, ladders, posters,
 * kerbside puddles and hopscotch.
 *
 * Everything is anchored to a real lot from `cityplan.ts`, so a mural can only ever
 * sit flush on a real wall and a cart can only stand on real paving. Each candidate
 * spot is validated against the pavement, the junctions, the street furniture
 * colliders and everything already placed here, which is what keeps the sidewalks
 * walkable instead of turning them into a jumble sale.
 *
 * Output is five merged vertex-colour meshes (wall / cloth / glass / roof / ground).
 */
import * as THREE from 'three';
import { Buckets, type GeoBuilder } from './buildings';
import {
  BLOCKS,
  CITY_GROUND,
  CIVIC_LOTS,
  LOTS,
  ROADS,
  inLot,
  onRoad,
  onSidewalk,
  type Lot,
} from './cityplan';
import type { Collider, WorldContext, WorldModule } from './types';

const WALK = CITY_GROUND + 0.15;
const Y_DECAL = WALK + 0.006;
const Y_CHALK = WALK + 0.005;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/* ------------------------------------------------------------------ palette */

const C = {
  cream: 0xefe4cb,
  chalk: 0xf4ecd8,
  coral: 0xc75a44,
  coralDeep: 0x9c3f30,
  teal: 0x2f7d74,
  tealDeep: 0x1d4f4c,
  navy: 0x244b58,
  mustard: 0xd7a83f,
  jade: 0x5f8f5a,
  plum: 0x7c4a5e,
  terracotta: 0xb46b45,
  timber: 0x8a6640,
  timberDark: 0x5d4630,
  metal: 0x3b4143,
  metalLight: 0x8d9497,
  leaf: 0x4f8540,
  leafLight: 0x7fb35b,
  leafDark: 0x35602f,
  soil: 0x3b2c20,
  clothCream: 0xe9dcc2,
  clothCoral: 0xb8543f,
  clothTeal: 0x2f6f68,
  bulb: 0xffdfa2,
  puddle: 0x6f7f80,
  puddleRim: 0x8b9a98,
  asphaltMark: 0x2f2d2a,
  ink: 0x2b2724,
} as const;

const POSTER_COLORS = [0xe9dcc2, 0xd9534f, 0x2f6f68, 0xd8b24d, 0x7a4a5a, 0xf0e6d2] as const;
const FLOWER_COLORS = [0xd9534f, 0xe08fa2, 0xf3e3b6, 0xd8b24d, 0xc9d8b4, 0xb47fa8] as const;
const FRUIT_COLORS = [0xd7a02f, 0xc75a44, 0x7fa04a, 0xd9b24d, 0xa85f2f] as const;

type Rand = () => number;

const pick = <T>(rand: Rand, list: readonly T[]): T =>
  list[Math.floor(rand() * list.length) % list.length];

/* --------------------------------------------------------------- geometry kit */

const lotBase = (lot: Lot): THREE.Matrix4 =>
  new THREE.Matrix4().makeRotationY(lot.ry).setPosition(lot.x, CITY_GROUND, lot.z);

/** A child frame at local (x,z), rotated by ry, parented to a lot base. */
function frame(base: THREE.Matrix4, x: number, z: number, ry = 0): THREE.Matrix4 {
  const t = new THREE.Matrix4().makeRotationY(ry);
  t.setPosition(x, 0, z);
  return base.clone().multiply(t);
}

const worldOf = (m: THREE.Matrix4, x: number, z: number): THREE.Vector3 =>
  new THREE.Vector3(x, 0, z).applyMatrix4(m);

function box(
  b: GeoBuilder,
  m: THREE.Matrix4,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  b.box(w, h, d, x, y, z, color, rx, ry, rz, m);
}

/** Flat painted quad on a wall plane, double-sided so winding never bites. */
function wallQuad(
  b: GeoBuilder,
  m: THREE.Matrix4,
  x: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  color: number,
): void {
  b.quad(V(x, v0, u0), V(x, v0, u1), V(x, v1, u1), V(x, v1, u0), color, m, true);
}

function disc(
  b: GeoBuilder,
  m: THREE.Matrix4,
  x: number,
  cu: number,
  cv: number,
  r: number,
  color: number,
  segs = 14,
): void {
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    b.tri(
      V(x, cv, cu),
      V(x, cv + Math.sin(a0) * r, cu + Math.cos(a0) * r),
      V(x, cv + Math.sin(a1) * r, cu + Math.cos(a1) * r),
      color,
      m,
      true,
    );
  }
}

/** Horizontal octagonal fan — table tops, parasol canopies. */
function octagon(
  b: GeoBuilder,
  m: THREE.Matrix4,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  color: number,
  droop = 0,
): void {
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    b.tri(
      V(cx, cy, cz),
      V(cx + Math.cos(a0) * r, cy - droop, cz + Math.sin(a0) * r),
      V(cx + Math.cos(a1) * r, cy - droop, cz + Math.sin(a1) * r),
      color,
      m,
      true,
    );
  }
}

/* ------------------------------------------------------------ placement guards */

interface Used {
  x: number;
  z: number;
  r: number;
}

const used: Used[] = [];

function nearJunction(x: number, z: number, margin: number): boolean {
  const ew = ROADS.filter((r) => r.axis === 'x');
  const ns = ROADS.filter((r) => r.axis === 'z');
  for (const a of ew) {
    if (Math.abs(z - a.center) > a.width / 2 + margin) continue;
    for (const b of ns) {
      if (Math.abs(x - b.center) > b.width / 2 + margin) continue;
      return true;
    }
  }
  return false;
}

function canPlace(ctx: WorldContext, x: number, z: number, r: number): boolean {
  if (!onSidewalk(x, z, 0.25)) return false;
  if (onRoad(x, z, 0.5)) return false;
  if (nearJunction(x, z, 3.5)) return false;
  for (const u of used) {
    if (Math.hypot(u.x - x, u.z - z) < u.r + r) return false;
  }
  for (const c of ctx.colliders) {
    // Buildings are behind the building line; only street furniture can conflict.
    if (c.box) continue;
    if (Math.hypot(c.x - x, c.z - z) < c.r + r) return false;
  }
  return true;
}

function reserve(x: number, z: number, r: number): void {
  used.push({ x, z, r });
}

/* --------------------------------------------------------------------- murals */

const MURALS = [
  { bg: 0xefe4cb, a: 0xd7a83f, b: 0xc75a44, c: 0x2f7d74, d: 0x244b58 },
  { bg: 0x244b58, a: 0xf0e6d2, b: 0xc75a44, c: 0xd7a83f, d: 0x2f7d74 },
  { bg: 0x2f6f68, a: 0xe9dcc2, b: 0xd9534f, c: 0xd8b24d, d: 0x1d4f4c },
  { bg: 0xb46b45, a: 0xf4ecd8, b: 0x244b58, c: 0xd7a83f, d: 0x7c4a5e },
] as const;

function paintMural(
  buckets: Buckets,
  lot: Lot,
  side: -1 | 1,
  rand: Rand,
): void {
  const m = lotBase(lot);
  const x = side * (lot.w / 2 + 0.035);
  const hz = Math.max(1.6, lot.d / 2 - 0.6);
  const y0 = 0.5;
  const h = Math.min(3.15, Math.max(1.7, lot.floors * 3.25 - 2.4));
  const pal = pick(rand, MURALS);
  const q = (u0: number, u1: number, v0: number, v1: number, color: number) =>
    wallQuad(buckets.wall, m, x, u0, u1, v0, v1, color);

  // primed wall
  q(-hz, hz, y0, y0 + h, pal.bg);

  const motif = Math.floor(rand() * 3);

  if (motif === 0) {
    // Sunset over the bay, with palms.
    disc(buckets.wall, m, x, -hz * 0.15, y0 + h * 0.62, h * 0.27, pal.a);
    q(-hz, hz, y0, y0 + h * 0.2, pal.c);
    q(-hz, hz, y0 + h * 0.18, y0 + h * 0.26, pal.d);
    q(-hz, hz, y0 + h * 0.3, y0 + h * 0.36, pal.c);
    // two palms on the left
    for (const [px, ph] of [
      [-hz * 0.62, 0.62],
      [-hz * 0.86, 0.46],
    ] as const) {
      q(px - 0.07, px + 0.07, y0 + h * 0.16, y0 + h * ph, pal.d);
      const tipY = y0 + h * ph;
      const tip = V(x, tipY, px);
      const fronds: Array<[number, number]> = [
        [-0.55, 0.1],
        [0.55, 0.14],
        [-0.36, 0.34],
        [0.36, 0.3],
      ];
      for (const [du, dv] of fronds) {
        buckets.wall.tri(
          tip,
          V(x, tipY + dv * h * 0.4, px + du * 0.42),
          V(x, tipY - 0.06, px + du * 0.2),
          pal.d,
          m,
          true,
        );
      }
    }
  } else if (motif === 1) {
    // Graphic colour blocks and a big sun.
    const cols = [pal.a, pal.b, pal.c, pal.d];
    const w = (hz * 2) / 4;
    for (let i = 0; i < 4; i++) {
      const u0 = -hz + i * w;
      const top = y0 + h * (i % 2 === 0 ? 1 : 0.78);
      q(u0, u0 + w * 0.94, y0, top, cols[i]);
    }
    disc(buckets.wall, m, x, hz * 0.25, y0 + h * 0.55, h * 0.24, pal.bg);
    q(-hz, hz * 0.55, y0 + h * 0.46, y0 + h * 0.55, pal.a);
  } else {
    // Fish and bubbles.
    q(-hz, hz, y0, y0 + h * 0.24, pal.c);
    for (let i = 0; i < 3; i++) {
      const cu = -hz * 0.5 + i * hz * 0.55;
      const cv = y0 + h * (0.46 + (i % 2) * 0.16);
      const r = h * 0.1;
      buckets.wall.tri(
        V(x, cv, cu - r * 1.5),
        V(x, cv + r, cu + r * 0.7),
        V(x, cv - r, cu + r * 0.7),
        i === 1 ? pal.b : pal.a,
        m,
        true,
      );
      buckets.wall.tri(
        V(x, cv + r * 0.35, cu - r * 1.5),
        V(x, cv - r * 0.35, cu - r * 1.5),
        V(x, cv, cu - r * 2.1),
        pal.d,
        m,
        true,
      );
      disc(buckets.wall, m, x, cu + r * 1.1, cv + r * 1.4, r * 0.16, pal.bg, 8);
    }
    for (let i = 0; i < 5; i++) {
      q(-hz, hz, y0 + h * (0.16 + i * 0.16) - 0.025, y0 + h * (0.16 + i * 0.16) + 0.025, pal.bg);
    }
  }
}

/**
 * A faded painted band above the shopfront — the ghost of a sign that has been
 * repainted over three times. Sits between the mural top and the first-floor
 * windows, where the flank is always blank.
 */
function ghostBand(buckets: Buckets, lot: Lot, side: -1 | 1, rand: Rand): void {
  const m = lotBase(lot);
  const x = side * (lot.w / 2 + 0.03);
  const hz = Math.max(1.2, lot.d / 2 - 0.55);
  const y0 = 3.84;
  const h = Math.min(0.92, lot.floors * 3.25 - 3.1);
  if (h < 0.5) return;
  const bg = pick(rand, [0xe4d9bd, 0xdccfb0, 0xeee3c8]);
  const ink = pick(rand, [C.tealDeep, C.coralDeep, C.navy, C.timberDark]);
  wallQuad(buckets.wall, m, x, -hz, hz, y0, y0 + h, bg);
  wallQuad(buckets.wall, m, x, -hz, hz, y0, y0 + 0.04, ink);
  wallQuad(buckets.wall, m, x, -hz, hz, y0 + h - 0.04, y0 + h, ink);
  const letters = 5 + Math.floor(rand() * 3);
  const step = (hz * 2 - 0.4) / letters;
  for (let i = 0; i < letters; i++) {
    const u0 = -hz + 0.2 + i * step;
    wallQuad(buckets.wall, m, x, u0, u0 + step * 0.56, y0 + h * 0.28, y0 + h * 0.74, ink);
  }
  // a faded swoosh under the word
  wallQuad(buckets.wall, m, x, -hz + 0.2, hz - 0.25, y0 + h * 0.14, y0 + h * 0.2, ink);
}

/** Old painted advertisement on a blank single-storey flank. */
function ghostSign(buckets: Buckets, lot: Lot, side: -1 | 1, rand: Rand): void {
  const m = lotBase(lot);
  const x = side * (lot.w / 2 + 0.03);
  const hz = Math.max(1.4, lot.d / 2 - 0.55);
  const y0 = 1.9;
  const h = 1.35;
  const faded = pick(rand, [0xe4d9bd, 0xdccfb0, 0xe9dfc6]);
  const ink = pick(rand, [C.tealDeep, C.coralDeep, C.navy, C.timberDark]);
  wallQuad(buckets.wall, m, x, -hz, hz, y0, y0 + h, faded);
  wallQuad(buckets.wall, m, x, -hz, hz, y0, y0 + 0.07, ink);
  wallQuad(buckets.wall, m, x, -hz, hz, y0 + h - 0.07, y0 + h, ink);
  // abstract hand-painted word
  const letters = 4 + Math.floor(rand() * 3);
  const step = (hz * 2 - 0.5) / letters;
  for (let i = 0; i < letters; i++) {
    const u0 = -hz + 0.25 + i * step;
    const bw = step * 0.58;
    const bh = h * (0.42 + rand() * 0.12);
    wallQuad(buckets.wall, m, x, u0, u0 + bw, y0 + h * 0.42, y0 + h * 0.42 + bh, ink);
    if (rand() < 0.5) {
      wallQuad(buckets.wall, m, x, u0, u0 + bw * 0.42, y0 + h * 0.42 + bh, y0 + h * 0.62 + bh, ink);
    }
  }
}

/* -------------------------------------------------------------------- posters */

function posters(buckets: Buckets, lot: Lot, side: -1 | 1, rand: Rand): void {
  const m = lotBase(lot);
  const x = side * (lot.w / 2 + 0.05);
  const zFront = lot.d / 2 - 1.35;
  const count = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < count; i++) {
    const u = zFront - i * (0.5 + rand() * 0.25);
    const color = pick(rand, POSTER_COLORS);
    const hh = 0.36 + rand() * 0.14;
    box(
      buckets.wall,
      m,
      0.025,
      hh,
      0.3,
      x,
      1.45 + rand() * 0.5,
      u,
      color,
      0,
      0,
      (rand() - 0.5) * 0.12,
    );
    box(buckets.wall, m, 0.035, 0.035, 0.035, x, 1.72, u, C.ink);
  }
}

/* ------------------------------------------------------------- small greenery */

function pottedPlant(
  buckets: Buckets,
  m: THREE.Matrix4,
  x: number,
  z: number,
  rand: Rand,
): void {
  const pot = pick(rand, [C.terracotta, 0xd9cbb0, C.teal]);
  box(buckets.wall, m, 0.42, 0.42, 0.42, x, WALK + 0.21, z, pot);
  box(buckets.wall, m, 0.46, 0.06, 0.46, x, WALK + 0.44, z, 0xa8845c);
  for (let i = 0; i < 3; i++) {
    const a = rand() * Math.PI * 2;
    box(
      buckets.wall,
      m,
      0.3 + rand() * 0.14,
      0.34 + rand() * 0.2,
      0.3 + rand() * 0.14,
      x + Math.cos(a) * 0.1,
      WALK + 0.62 + rand() * 0.2,
      z + Math.sin(a) * 0.1,
      i === 0 ? C.leafLight : i === 1 ? C.leaf : C.leafDark,
      0,
      rand() * Math.PI,
      0,
    );
  }
}

function hangingPlant(buckets: Buckets, m: THREE.Matrix4, x: number, y: number, z: number): void {
  box(buckets.wall, m, 0.05, 0.05, 0.34, x, y + 0.24, z, C.metal);
  box(buckets.wall, m, 0.3, 0.22, 0.3, x - 0.02, y, z, 0x9a7648);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    box(
      buckets.wall,
      m,
      0.07,
      0.3 + (i % 2) * 0.16,
      0.07,
      x + Math.cos(a) * 0.12,
      y - 0.2 - (i % 2) * 0.05,
      z + Math.sin(a) * 0.12,
      i % 2 ? C.leaf : C.leafLight,
      0.2,
      0,
      0.12,
    );
  }
}

/* --------------------------------------------------------------------- café */

function chair(buckets: Buckets, base: THREE.Matrix4, x: number, z: number, ry: number): void {
  const m = frame(base, x, z, ry);
  box(buckets.wall, m, 0.42, 0.05, 0.42, 0, WALK + 0.45, 0, 0xb7a07c);
  for (const sx of [-0.17, 0.17]) {
    for (const sz of [-0.17, 0.17]) {
      box(buckets.wall, m, 0.04, 0.45, 0.04, sx, WALK + 0.225, sz, C.metal);
    }
  }
  box(buckets.wall, m, 0.42, 0.44, 0.05, 0, WALK + 0.68, -0.2, 0xb7a07c, -0.1, 0, 0);
  box(buckets.wall, m, 0.36, 0.12, 0.06, 0, WALK + 0.74, -0.19, 0x8f5f52, -0.1, 0, 0);
}

function cafeTable(buckets: Buckets, base: THREE.Matrix4, x: number, z: number, rand: Rand): void {
  const m = frame(base, x, z);
  octagon(buckets.wall, m, 0, WALK + 0.75, 0, 0.52, 0xe0d3b6);
  box(buckets.wall, m, 0.5, 0.045, 0.5, 0, WALK + 0.06, 0, C.metal);
  box(buckets.wall, m, 0.07, 0.7, 0.07, 0, WALK + 0.4, 0, C.metal);
  // a little vase and two cups
  box(buckets.wall, m, 0.09, 0.16, 0.09, 0.1, WALK + 0.86, 0.05, 0x9fb6a4);
  box(buckets.wall, m, 0.06, 0.06, 0.06, 0.1, WALK + 0.98, 0.05, pick(rand, FLOWER_COLORS));
  box(buckets.wall, m, 0.07, 0.09, 0.07, -0.16, WALK + 0.82, -0.1, 0xf0e6d2);
  box(buckets.wall, m, 0.07, 0.09, 0.07, -0.02, WALK + 0.82, 0.16, 0xf0e6d2);

  const start = rand() * Math.PI * 2;
  for (let i = 0; i < 3; i++) {
    const a = start + (i * Math.PI * 2) / 3;
    const cx = Math.cos(a) * 0.84;
    const cz = Math.sin(a) * 0.84;
    chair(buckets, m, cx, cz, Math.atan2(-cx, -cz));
  }
}

function parasol(buckets: Buckets, base: THREE.Matrix4, x: number, z: number, rand: Rand): void {
  const m = frame(base, x, z);
  box(buckets.wall, m, 0.05, 2.32, 0.05, 0, WALK + 1.16, 0, 0xd9cbb0);
  const r = 1.24;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = ((i + 1) / 8) * Math.PI * 2;
    buckets.cloth.tri(
      V(0, WALK + 2.34, 0),
      V(Math.cos(a0) * r, WALK + 2.18, Math.sin(a0) * r),
      V(Math.cos(a1) * r, WALK + 2.18, Math.sin(a1) * r),
      i % 2 === 0 ? C.clothCream : pick(rand, [C.clothCoral, C.clothTeal, C.mustard]),
      m,
      true,
    );
    // scalloped valance
    box(
      buckets.cloth,
      m,
      0.16,
      0.12,
      0.02,
      Math.cos((a0 + a1) / 2) * (r - 0.02),
      WALK + 2.13,
      Math.sin((a0 + a1) / 2) * (r - 0.02),
      C.clothCream,
      0,
      -(a0 + a1) / 2 + Math.PI / 2,
      0,
    );
  }
  box(buckets.wall, m, 0.1, 0.12, 0.1, 0, WALK + 2.4, 0, C.timber);
}

function chalkboard(buckets: Buckets, base: THREE.Matrix4, x: number, z: number, ry: number): void {
  const m = frame(base, x, z, ry);
  for (const s of [-1, 1]) {
    box(buckets.wall, m, 0.56, 0.86, 0.035, 0, WALK + 0.62, s * 0.12, 0x2f2b26, s * 0.17, 0, 0);
    box(buckets.wall, m, 0.6, 0.05, 0.05, 0, WALK + 0.22, s * 0.18, C.timber, s * 0.17, 0, 0);
    // chalk scribbles
    for (let i = 0; i < 3; i++) {
      box(
        buckets.wall,
        m,
        0.34 - i * 0.06,
        0.02,
        0.04,
        -0.02,
        WALK + 0.86 - i * 0.13,
        s * 0.145 + s * 0.005,
        C.chalk,
        s * 0.17,
        0,
        0,
      );
    }
  }
}

function cafeCluster(
  buckets: Buckets,
  ctx: WorldContext,
  lot: Lot,
  rand: Rand,
): boolean {
  const m = lotBase(lot);
  const front = lot.d / 2;
  const anchor = worldOf(m, 0, front + 1.3);
  if (!canPlace(ctx, anchor.x, anchor.z, 2.1)) return false;

  for (const [x, z] of [
    [-1.55, front + 1.32],
    [1.5, front + 1.32],
  ] as const) {
    const p = worldOf(m, x, z);
    if (onRoad(p.x, p.z, 0.3) || !onSidewalk(p.x, p.z, 0.1)) continue;
    cafeTable(buckets, m, x, z, rand);
  }
  parasol(buckets, m, 1.5, front + 1.32, rand);
  // Chairs for the second table under the parasol.
  chalkboard(buckets, m, -2.55, front + 0.55, 0.1);

  // String lights along the shopfront above the tables.
  const y0 = WALK + 2.95;
  stringLights(buckets, m, -2.9, front + 0.32, 2.9, front + 0.32, y0, 0.42);

  // Brackets.
  for (const bx of [-2.9, 2.9]) {
    box(buckets.wall, m, 0.07, 0.07, 0.4, bx, y0 + 0.04, front + 0.18, C.metal);
  }

  // Doorway greenery.
  pottedPlant(buckets, m, -lot.w / 2 + 0.7, front + 0.38, rand);
  hangingPlant(buckets, m, lot.w / 2 - 0.9, WALK + 2.55, front + 0.3);

  reserve(anchor.x, anchor.z, 2.1);
  return true;
}

/**
 * A catenary of warm bulbs between two points in lot space. The wire is built from
 * short rotated boxes; the bulbs sit on every other segment so it reads at night.
 */
function stringLights(
  buckets: Buckets,
  base: THREE.Matrix4,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  sag: number,
): void {
  const segs = 14;
  let px = x0;
  let pz = z0;
  let py = y;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const nx = x0 + (x1 - x0) * t;
    const nz = z0 + (z1 - z0) * t;
    const ny = y - Math.sin(Math.PI * t) * sag;
    const dx = nx - px;
    const dz = nz - pz;
    const dy = ny - py;
    const len = Math.hypot(dx, dz);
    const m = frame(base, (px + nx) / 2, (pz + nz) / 2, Math.atan2(dx, dz));
    box(buckets.wall, m, 0.018, 0.018, len, 0, (py + ny) / 2, 0, 0x2e2b27);
    if (i % 2 === 1) {
      box(buckets.glass, m, 0.055, 0.09, 0.055, 0, ny - 0.05, 0, C.bulb);
    }
    px = nx;
    pz = nz;
    py = ny;
  }
}

/* ------------------------------------------------------------------- stalls */

function counter(
  buckets: Buckets,
  m: THREE.Matrix4,
  w: number,
  d: number,
  color: number,
): void {
  box(buckets.wall, m, w, 0.07, d, 0, WALK + 0.86, 0, 0xd9cbb0);
  box(buckets.wall, m, w - 0.12, 0.72, d - 0.1, 0, WALK + 0.44, 0, color);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(
        buckets.wall,
        m,
        0.06,
        0.18,
        0.06,
        (sx * (w - 0.18)) / 2,
        WALK + 0.09,
        (sz * (d - 0.14)) / 2,
        C.timberDark,
      );
    }
  }
}

function crate(
  buckets: Buckets,
  m: THREE.Matrix4,
  x: number,
  z: number,
  color: number,
  fill: readonly number[],
  rand: Rand,
): void {
  box(buckets.wall, m, 0.36, 0.22, 0.3, x, WALK + 0.98, z, color);
  for (let i = 0; i < 3; i++) {
    box(
      buckets.wall,
      m,
      0.1,
      0.09,
      0.1,
      x - 0.11 + i * 0.11,
      WALK + 1.11,
      z + (rand() - 0.5) * 0.12,
      pick(rand, fill),
      0,
      rand() * 0.5,
      0,
    );
  }
}

function flowerStall(buckets: Buckets, m: THREE.Matrix4, rand: Rand): void {
  counter(buckets, m, 1.9, 0.72, C.teal);
  for (let i = 0; i < 4; i++) {
    const x = -0.66 + i * 0.44;
    box(buckets.wall, m, 0.16, 0.26, 0.16, x, WALK + 1.03, 0, 0xc9d8b4);
    for (let f = 0; f < 5; f++) {
      box(
        buckets.wall,
        m,
        0.09,
        0.1,
        0.09,
        x + (rand() - 0.5) * 0.18,
        WALK + 1.24 + rand() * 0.16,
        (rand() - 0.5) * 0.18,
        pick(rand, FLOWER_COLORS),
        0,
        rand(),
        0,
      );
    }
  }
  // striped awning on two posts
  const awningY = WALK + 2.32;
  for (const sx of [-0.92, 0.92]) {
    box(buckets.wall, m, 0.05, 2.3, 0.05, sx, WALK + 1.15, -0.42, C.timber);
  }
  for (let i = 0; i < 6; i++) {
    box(
      buckets.cloth,
      m,
      0.31,
      0.03,
      1.4,
      -0.78 + i * 0.31,
      awningY,
      -0.05,
      i % 2 === 0 ? C.clothCream : C.clothCoral,
      -0.16,
      0,
      0,
    );
  }
  // buckets of stems leaning by the leg
  for (let i = 0; i < 3; i++) {
    box(buckets.wall, m, 0.15, 0.4, 0.15, 0.72, WALK + 0.2, 0.34 + i * 0.02, 0xb9c9c4);
    box(buckets.wall, m, 0.03, 0.6, 0.03, 0.72, WALK + 0.55, 0.34, C.leafDark, 0.08, 0, 0.05);
  }
}

function fruitStand(buckets: Buckets, m: THREE.Matrix4, rand: Rand): void {
  counter(buckets, m, 2.3, 0.76, C.timber);
  for (let i = 0; i < 4; i++) {
    crate(buckets, m, -0.8 + i * 0.54, 0.02, 0x9a7648, FRUIT_COLORS, rand);
  }
  const y = WALK + 2.4;
  for (let i = 0; i < 8; i++) {
    box(
      buckets.cloth,
      m,
      0.29,
      0.035,
      1.5,
      -1.0 + i * 0.29,
      y,
      0.02,
      i % 2 === 0 ? 0xb8543f : C.clothCream,
      -0.19,
      0,
      0,
    );
  }
  for (const sx of [-1.12, 1.12]) {
    box(buckets.wall, m, 0.06, 2.42, 0.06, sx, WALK + 1.2, -0.62, C.timber);
  }
  box(buckets.wall, m, 2.4, 0.12, 0.06, 0, y - 0.1, -0.64, C.timberDark);
}

function shaveIceCart(buckets: Buckets, m: THREE.Matrix4, rand: Rand): void {
  const body = pick(rand, [0xf0e6d2, 0xb9d8d2, 0xf2d7a0]);
  box(buckets.wall, m, 1.15, 0.82, 0.66, 0, WALK + 0.62, 0, body);
  box(buckets.wall, m, 1.2, 0.06, 0.72, 0, WALK + 1.05, 0, 0xd9cbb0);
  for (const sx of [-1, 1]) {
    box(buckets.wall, m, 0.34, 0.34, 0.1, sx * 0.52, WALK + 0.2, 0.04, C.metal, 0, 0, 0);
    box(buckets.wall, m, 0.26, 0.26, 0.12, sx * 0.52, WALK + 0.2, 0.04, 0xb9b3a6);
  }
  // shaver and syrup bottles
  box(buckets.wall, m, 0.28, 0.2, 0.28, -0.2, WALK + 1.18, 0, 0xd9d4c8);
  for (let i = 0; i < 5; i++) {
    box(
      buckets.wall,
      m,
      0.07,
      0.22,
      0.07,
      0.12 + i * 0.11,
      WALK + 1.2,
      -0.1,
      pick(rand, [0xd9534f, 0x2f7d74, 0xd7a83f, 0x7a4a5e, 0x5f8f5a]),
    );
  }
  // umbrella
  box(buckets.wall, m, 0.04, 2.1, 0.04, 0.1, WALK + 1.9, -0.1, C.metal);
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = ((i + 1) / 8) * Math.PI * 2;
    buckets.cloth.tri(
      V(0.1, WALK + 2.5, -0.1),
      V(0.1 + Math.cos(a0) * 1.05, WALK + 2.32, -0.1 + Math.sin(a0) * 1.05),
      V(0.1 + Math.cos(a1) * 1.05, WALK + 2.32, -0.1 + Math.sin(a1) * 1.05),
      i % 2 === 0 ? 0xf0e6d2 : pick(rand, [C.clothCoral, C.clothTeal]),
      m,
      true,
    );
  }
}

function newsstand(buckets: Buckets, m: THREE.Matrix4, rand: Rand): void {
  box(buckets.wall, m, 1.5, 1.85, 0.7, 0, WALK + 0.94, 0, 0x2f4f46);
  box(buckets.wall, m, 1.62, 0.1, 0.82, 0, WALK + 1.9, 0, 0x243c35);
  box(buckets.wall, m, 1.3, 1.1, 0.06, 0, WALK + 1.05, 0.37, 0x1c2f2a);
  // magazine grid
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 5; c++) {
      box(
        buckets.wall,
        m,
        0.19,
        0.24,
        0.03,
        -0.52 + c * 0.26,
        WALK + 0.72 + r * 0.3,
        0.41,
        pick(rand, POSTER_COLORS),
      );
    }
  }
  // papers on a stack
  for (let i = 0; i < 4; i++) {
    box(buckets.wall, m, 0.4, 0.03, 0.3, 0.52, WALK + 0.96 + i * 0.035, 0.42, 0xe9e2cf, 0, 0.1 * i, 0);
  }
  box(buckets.wall, m, 0.5, 0.34, 0.05, 0, WALK + 1.55, 0.39, 0xd9534f);
}

function tacoCart(buckets: Buckets, m: THREE.Matrix4, rand: Rand): void {
  box(buckets.wall, m, 1.55, 0.72, 0.8, 0, WALK + 0.6, 0, 0xc75a44);
  box(buckets.wall, m, 1.62, 0.06, 0.86, 0, WALK + 0.99, 0, 0xd9cbb0);
  for (const sx of [-1, 1]) {
    box(buckets.wall, m, 0.3, 0.3, 0.09, sx * 0.72, WALK + 0.18, 0.06, C.metal);
  }
  // grill with a warm glow
  box(buckets.wall, m, 0.5, 0.14, 0.42, 0.08, WALK + 1.1, 0, 0x3b4143);
  box(buckets.glass, m, 0.4, 0.03, 0.32, 0.08, WALK + 1.19, 0, 0xd77a3a);
  // tortilla stack and salsa
  box(buckets.wall, m, 0.2, 0.16, 0.2, -0.42, WALK + 1.11, 0.06, 0xe6d3a8);
  for (let i = 0; i < 3; i++) {
    box(buckets.wall, m, 0.08, 0.1, 0.08, -0.6 + i * 0.1, WALK + 1.08, -0.18, pick(rand, [0xb8543f, 0x5f8f5a, 0xd7a83f]));
  }
  // menu board on the cart
  box(buckets.wall, m, 0.62, 0.4, 0.04, 0, WALK + 1.42, -0.42, 0x2f2b26);
  for (let i = 0; i < 3; i++) {
    box(buckets.wall, m, 0.4, 0.02, 0.05, 0, WALK + 1.5 - i * 0.08, -0.44, C.chalk);
  }
  // string of warm bulbs along the cart front
  stringLights(buckets, m, -0.78, 0.52, 0.78, 0.52, WALK + 1.9, 0.22);
}

/* ------------------------------------------------------------ vertical detail */

function acUnit(buckets: Buckets, m: THREE.Matrix4, x: number, y: number, z: number, side: number): void {
  box(buckets.wall, m, 0.18, 0.46, 0.7, x + side * 0.09, y, z, 0xb9b6aa);
  box(buckets.wall, m, 0.03, 0.32, 0.5, x + side * 0.2, y, z, 0x9a978c);
  // drip stain
  box(buckets.wall, m, 0.012, 0.5, 0.1, x + side * 0.015, y - 0.42, z, 0x8f938c);
}

function ladder(buckets: Buckets, m: THREE.Matrix4, x: number, z: number, top: number, side: number): void {
  for (const dz of [-0.24, 0.24]) {
    box(buckets.wall, m, 0.05, top, 0.05, x + side * 0.05, top / 2, z + dz, C.metal);
  }
  const rungs = Math.floor(top / 0.32);
  for (let i = 1; i < rungs; i++) {
    box(buckets.wall, m, 0.05, 0.035, 0.48, x + side * 0.05, i * 0.32, z, C.metalLight);
  }
}

/* ------------------------------------------------------------ ground detail */

function puddle(buckets: Buckets, x: number, z: number, rand: Rand): void {
  const w = 0.6 + rand() * 0.7;
  const d = 0.9 + rand() * 1.1;
  const g = buckets.ground;
  g.quad(
    V(x - w / 2, Y_DECAL, z - d / 2),
    V(x + w / 2, Y_DECAL, z - d / 2 + 0.1),
    V(x + w * 0.4, Y_DECAL, z + d / 2),
    V(x - w * 0.3, Y_DECAL, z + d / 2 - 0.08),
    C.puddle,
  );
  g.quad(
    V(x - w * 0.3, Y_DECAL + 0.001, z - d * 0.2),
    V(x + w * 0.45, Y_DECAL + 0.001, z - d * 0.15),
    V(x + w * 0.2, Y_DECAL + 0.001, z + d * 0.3),
    V(x - w * 0.15, Y_DECAL + 0.001, z + d * 0.25),
    C.puddleRim,
  );
}

function petals(buckets: Buckets, x: number, z: number, rand: Rand, count = 14): void {
  const g = buckets.ground;
  for (let i = 0; i < count; i++) {
    const px = x + (rand() - 0.5) * 2.4;
    const pz = z + (rand() - 0.5) * 2;
    const s = 0.045 + rand() * 0.03;
    g.quad(
      V(px - s, Y_DECAL + 0.002, pz - s),
      V(px + s, Y_DECAL + 0.002, pz - s * 0.6),
      V(px + s * 0.8, Y_DECAL + 0.002, pz + s),
      V(px - s * 0.7, Y_DECAL + 0.002, pz + s * 0.7),
      rand() < 0.5 ? 0xf3e3c8 : 0xe8c9b4,
    );
  }
}

function hopscotch(buckets: Buckets, x: number, z: number): void {
  const g = buckets.ground;
  const s = 0.52;
  const gaps = [0, 1, 1, 2, 1, 1, 2];
  let oz = 0;
  for (let row = 0; row < gaps.length; row++) {
    const cols = gaps[row];
    for (let c = 0; c < cols; c++) {
      const cx = x + (c - (cols - 1) / 2) * (s + 0.1);
      const cz = z + oz;
      // outline
      const t = 0.035;
      g.quad(V(cx - s / 2, Y_CHALK, cz - s / 2), V(cx + s / 2, Y_CHALK, cz - s / 2), V(cx + s / 2, Y_CHALK, cz - s / 2 + t), V(cx - s / 2, Y_CHALK, cz - s / 2 + t), C.chalk);
      g.quad(V(cx - s / 2, Y_CHALK, cz + s / 2 - t), V(cx + s / 2, Y_CHALK, cz + s / 2 - t), V(cx + s / 2, Y_CHALK, cz + s / 2), V(cx - s / 2, Y_CHALK, cz + s / 2), C.chalk);
      g.quad(V(cx - s / 2, Y_CHALK, cz - s / 2), V(cx - s / 2 + t, Y_CHALK, cz - s / 2), V(cx - s / 2 + t, Y_CHALK, cz + s / 2), V(cx - s / 2, Y_CHALK, cz + s / 2), C.chalk);
      g.quad(V(cx + s / 2 - t, Y_CHALK, cz - s / 2), V(cx + s / 2, Y_CHALK, cz - s / 2), V(cx + s / 2, Y_CHALK, cz + s / 2), V(cx + s / 2 - t, Y_CHALK, cz + s / 2), C.chalk);
      if (row === 3) {
        // the number 3, chalked
        g.quad(V(cx - 0.12, Y_CHALK + 0.001, cz - 0.12), V(cx + 0.12, Y_CHALK + 0.001, cz - 0.12), V(cx + 0.12, Y_CHALK + 0.001, cz - 0.06), V(cx - 0.12, Y_CHALK + 0.001, cz - 0.06), C.chalk);
      }
    }
    oz += s + 0.12;
  }
}

function stormDrain(buckets: Buckets, x: number, z: number, ry: number): void {
  const m = frame(new THREE.Matrix4(), x, z, ry);
  box(buckets.wall, m, 0.52, 0.07, 0.34, 0, WALK + 0.03, 0, 0x3a3d3c);
  for (let i = 0; i < 4; i++) {
    box(buckets.wall, m, 0.05, 0.02, 0.3, -0.18 + i * 0.12, WALK + 0.075, 0, 0x222423);
  }
}

function tyreMarks(buckets: Buckets, x: number, z: number, ry: number): void {
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z);
  const g = buckets.ground;
  for (const off of [-0.9, 0.9]) {
    const lx = off;
    g.quad(
      V(lx - 0.13, CITY_GROUND + 0.036, -2.4),
      V(lx + 0.13, CITY_GROUND + 0.036, -2.4),
      V(lx + 0.1, CITY_GROUND + 0.036, 2.2),
      V(lx - 0.1, CITY_GROUND + 0.036, 2.2),
      C.asphaltMark,
      m,
    );
  }
}

/* ---------------------------------------------------------------- candidates */

function sidewalkInFront(lot: Lot): boolean {
  const m = lotBase(lot);
  const p = worldOf(m, 0, lot.d / 2 + 1.4);
  return onSidewalk(p.x, p.z, 0.1) && !onRoad(p.x, p.z, 0.1);
}

function shuffled<T>(rand: Rand, list: readonly T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* --------------------------------------------------------------------- build */

/* ---------------------------------------------------------------- street acts */

/** A busker's pitch: amp, open case, mic stand and a stool. */
function buskerSetup(
  buckets: Buckets,
  ctx: WorldContext,
  x: number,
  z: number,
  ry: number,
): void {
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, WALK, z);
  box(buckets.wall, m, 0.5, 0.44, 0.34, -0.5, 0.22, 0.1, 0x2a2a28);
  box(buckets.wall, m, 0.4, 0.06, 0.3, -0.5, 0.45, 0.12, 0x1c1c1b);
  box(buckets.wall, m, 0.62, 0.12, 0.36, 0.7, 0.07, 0.3, 0xb8543f);
  box(buckets.wall, m, 0.56, 0.04, 0.3, 0.7, 0.14, 0.3, 0x6b4b2f);
  box(buckets.wall, m, 0.05, 1.5, 0.05, 0.2, 0.75, -0.35, 0x2b2b29);
  box(buckets.wall, m, 0.14, 0.2, 0.1, 0.2, 1.5, -0.35, 0x33332f);
  box(buckets.wall, m, 0.34, 0.42, 0.34, -0.05, 0.21, -0.8, 0x3d4a48);
  box(buckets.glass, m, 0.12, 0.24, 0.12, 1.0, 0.12, 0.5, 0x63bcc2);
  ctx.colliders.push({ x, z, r: 0.85, h: 1.6 } satisfies Collider);
}

/** A striped beach kiosk for the promenade, built on the paving at `y`. */
function beachKiosk(
  buckets: Buckets,
  ctx: WorldContext,
  x: number,
  z: number,
  y: number,
): void {
  const m = new THREE.Matrix4().setPosition(x, y, z);
  box(buckets.wall, m, 2.8, 1.0, 1.5, 0, 0.5, 0, 0x9a7a52);
  box(buckets.wall, m, 3.0, 0.09, 1.7, 0, 1.02, 0, 0xe9dcc1);
  for (const dx of [-1.25, 1.25]) {
    for (const dz of [-0.6, 0.6]) {
      box(buckets.wall, m, 0.09, 2.3, 0.09, dx, 1.15, dz, 0x6b5336);
    }
  }
  for (let i = 0; i < 4; i++) {
    box(
      buckets.cloth,
      m,
      2.9,
      0.05,
      0.36,
      0,
      2.28,
      -0.55 + i * 0.36,
      i % 2 === 0 ? 0xe9dcc1 : 0x2f8f8a,
    );
  }
  box(buckets.wall, m, 2.9, 0.3, 0.08, 0, 2.05, 0.8, 0xe9dcc1);
  box(buckets.wall, m, 0.5, 0.7, 0.06, -1.6, 0.36, 0.5, 0x2b2b26);
  box(buckets.wall, m, 0.7, 0.5, 0.5, 1.7, 0.25, 0.3, 0xa87c4e);
  ctx.colliders.push({ x, z, r: 1.5, h: 2.4 } satisfies Collider);
}

export function buildCityLife(ctx: WorldContext): WorldModule {
  const rand = ctx.rng;
  const buckets = new Buckets();

  const lots = shuffled(rand, LOTS.filter((l) => l.kind !== 'house' && l.kind !== 'civic'));
  const counts = { murals: 0, ghosts: 0, posters: 0, cafes: 0, stalls: 0, plants: 0, details: 0 };

  /* ------------------------------------------------- murals and ghost signs */
  let murals = 0;
  for (const lot of lots) {
    if (murals >= 18) break;
    if (!sidewalkInFront(lot)) continue;
    for (const side of [-1, 1] as const) {
      if (murals >= 18) break;
      const m = lotBase(lot);
      const probe = worldOf(m, side * (lot.w / 2 + 1.7), 0);
      if (inLot(probe.x, probe.z, 0.4)) continue;
      if (!canPlace(ctx, probe.x, probe.z, 0.6)) {
        // A wall can still be painted where a bench or bin stands in front of it.
        if (onRoad(probe.x, probe.z, 0.2)) continue;
      }
      if (lot.floors <= 1) {
        ghostSign(buckets, lot, side, rand);
        counts.ghosts++;
      } else {
        paintMural(buckets, lot, side, rand);
        counts.murals++;
      }
      posters(buckets, lot, side, rand);
      counts.posters++;
      murals++;
      break;
    }
  }

  /* --------------------------------------------- faded bands over the shops */
  let bands = 0;
  for (const lot of lots) {
    if (bands >= 6) break;
    if (lot.floors < 2 || lot.d < 8) continue;
    if (!sidewalkInFront(lot)) continue;
    for (const side of [-1, 1] as const) {
      const probe = worldOf(lotBase(lot), side * (lot.w / 2 + 1.7), 0);
      if (inLot(probe.x, probe.z, 0.4)) continue;
      ghostBand(buckets, lot, side, rand);
      counts.ghosts++;
      bands++;
      break;
    }
  }

  /* ---------------------------------------------------------- café spill-out */
  let cafes = 0;
  for (const lot of lots) {
    if (cafes >= 10) break;
    if (lot.kind === 'corner' || lot.w < 8.5 || lot.d < 7) continue;
    if (!sidewalkInFront(lot)) continue;
    if (cafeCluster(buckets, ctx, lot, rand)) {
      cafes++;
      counts.cafes++;
    }
  }

  /* ---------------------------------------------------------- sidewalk trade */
  const traders = [
    flowerStall,
    fruitStand,
    shaveIceCart,
    newsstand,
    tacoCart,
  ] as const;
  let stalls = 0;
  for (const lot of lots) {
    if (stalls >= 12) break;
    if (lot.w < 7 || lot.d < 6.5) continue;
    if (!sidewalkInFront(lot)) continue;
    const m = lotBase(lot);
    // Kerbside pitch: keeps the building line free for walking.
    const localZ = lot.d / 2 + 2.15;
    const p = worldOf(m, 0.2, localZ);
    if (!canPlace(ctx, p.x, p.z, 1.15)) continue;
    // The lot base already turns local +Z toward the street, so the cart faces out.
    const fm = frame(lotBase(lot), 0.2, localZ);
    traders[stalls % traders.length](buckets, fm, rand);
    ctx.colliders.push({ x: p.x, z: p.z, r: 1.05, h: 2.4 } satisfies Collider);
    reserve(p.x, p.z, 1.2);
    // a chalkboard and a crate beside the pitch belong to the cart
    box(buckets.wall, fm, 0.4, 0.3, 0.35, 1.05, WALK + 0.15, 0.1, 0x9a7648);
    stalls++;
    counts.stalls++;
  }

  /* --------------------------------------------------------- vertical detail */
  let acs = 0;
  let ladders = 0;
  let windowBoxes = 0;
  for (const lot of lots) {
    if (acs >= 10 && ladders >= 6 && windowBoxes >= 10) break;
    if (!sidewalkInFront(lot)) continue;
    const m = lotBase(lot);
    for (const side of [-1, 1] as const) {
      const probe = worldOf(m, side * (lot.w / 2 + 1.7), 0);
      if (inLot(probe.x, probe.z, 0.5)) continue;
      const x = side * (lot.w / 2 + 0.02);
      if (acs < 10 && rand() < 0.55) {
        acUnit(buckets, m, x, 3.35, -lot.d * 0.12, side);
        acs++;
      }
      if (ladders < 6 && lot.floors >= 2 && rand() < 0.3) {
        const top = 3.75 + (lot.floors - 1) * 3.25 + 0.9;
        ladder(buckets, m, x, -lot.d / 2 + 1.1, top, side);
        ladders++;
      }
      if (windowBoxes < 10 && lot.floors >= 2 && rand() < 0.4) {
        box(buckets.wall, m, 0.16, 0.18, 0.72, x + side * 0.08, 4.62, -lot.d * 0.1, 0x9a7648);
        for (let i = 0; i < 5; i++) {
          box(
            buckets.wall,
            m,
            0.1,
            0.1,
            0.1,
            x + side * 0.06,
            4.76,
            -lot.d * 0.1 - 0.26 + i * 0.13,
            pick(rand, FLOWER_COLORS),
          );
        }
        windowBoxes++;
      }
      break;
    }
  }

  // A couple of doorways get potted palms.
  let pots = 0;
  for (const lot of lots) {
    if (pots >= 18) break;
    if (!sidewalkInFront(lot) || lot.w < 7) continue;
    const m = lotBase(lot);
    const x = lot.w / 2 - 0.65;
    const p = worldOf(m, x, lot.d / 2 + 0.5);
    if (!canPlace(ctx, p.x, p.z, 0.5)) continue;
    pottedPlant(buckets, m, x, lot.d / 2 + 0.45, rand);
    ctx.colliders.push({ x: p.x, z: p.z, r: 0.34, h: 1.1 } satisfies Collider);
    reserve(p.x, p.z, 0.5);
    pots++;
    counts.plants++;
  }

  /* ------------------------------------------------------------ ground detail */
  for (const park of BLOCKS.filter((b) => b.kind === 'park')) {
    if (!onRoad(park.x0 + 3, park.z0 - 1.6, 0.2)) hopscotch(buckets, park.x0 + 3, park.z0 - 1.6);
    if (onSidewalk(park.x1 - 9, park.z1 + 1.5, 0.2)) petals(buckets, park.x1 - 9, park.z1 + 1.5, rand, 18);
    if (onSidewalk(park.x0 + 5, park.z1 + 1.35, 0.2)) puddle(buckets, park.x0 + 5, park.z1 + 1.35, rand);
  }

  // Puddles and petals near the café / market pitches, on the paving only.
  const dressing: Array<{ x: number; z: number }> = [];
  for (const lot of lots) {
    if (dressing.length >= 10) break;
    if (!sidewalkInFront(lot)) continue;
    const m = lotBase(lot);
    const p = worldOf(m, -lot.w / 2 + 0.9, lot.d / 2 + 2.2);
    if (!onSidewalk(p.x, p.z, 0.1) || onRoad(p.x, p.z, 0.2)) continue;
    dressing.push({ x: p.x, z: p.z });
  }
  for (const d of dressing) {
    puddle(buckets, d.x, d.z, rand);
    petals(buckets, d.x + 1.2, d.z, rand, 8);
    counts.details++;
  }

  /* --------------------------------------------------- promenade and park trade */
  for (const [kx, kz] of [
    [-130, 95.0],
    [-80, 95.0],
    [20, 95.0],
    [130, 95.0],
  ] as const) {
    if (onRoad(kx, kz, 0.4)) continue;
    let clash = false;
    for (const c of ctx.colliders) {
      if (!c.box && Math.hypot(c.x - kx, c.z - kz) < c.r + 2.2) {
        clash = true;
        break;
      }
    }
    if (clash) continue;
    beachKiosk(buckets, ctx, kx, kz, 4.36);
    reserve(kx, kz, 2.4);
    counts.stalls++;
  }

  // Market pitches on the paving in front of both parks.
  for (const park of BLOCKS.filter((b) => b.kind === 'park')) {
    for (const px of [park.x0 + 7, park.x1 - 7]) {
      const pz = park.z1 + 1.4;
      if (!canPlace(ctx, px, pz, 1.2)) continue;
      const fm = frame(new THREE.Matrix4().makeRotationY(Math.PI).setPosition(px, WALK, pz), 0, 0);
      (stalls % 2 === 0 ? fruitStand : flowerStall)(buckets, fm, rand);
      ctx.colliders.push({ x: px, z: pz, r: 1.0, h: 2.2 } satisfies Collider);
      reserve(px, pz, 1.3);
      stalls++;
      counts.stalls++;
    }
  }

  // Buskers on the sunniest corners of Main Street and Ocean Drive.
  for (const [bx, bz, bry] of [
    [-30, 54.3, Math.PI],
    [30, 41.7, 0],
    [-76, 91.9, Math.PI],
    [64, 76.1, 0],
  ] as const) {
    if (!canPlace(ctx, bx, bz, 1.0)) continue;
    buskerSetup(buckets, ctx, bx, bz, bry);
    reserve(bx, bz, 1.1);
    counts.details++;
  }

  // Storm drains sit on the paving at the kerb line of three boulevards.
  for (const road of ROADS.filter((r) => r.kind === 'ocean' || r.kind === 'main')) {
    for (const side of [-1, 1] as const) {
      const span = road.to - road.from - 36;
      for (let i = 0; i < 8; i++) {
        const x = road.from + 18 + i * (span / 7) + (rand() - 0.5) * 9;
        if (nearJunction(x, road.center + side * (road.width / 2 + 0.3), 4)) continue;
        stormDrain(
          buckets,
          x,
          road.center + side * (road.width / 2 + 0.24),
          road.axis === 'x' ? 0 : Math.PI / 2,
        );
      }
    }
  }

  // Rubber laid down at four approaches to the busiest junctions.
  tyreMarks(buckets, -14, 48 - 3.4, 0);
  tyreMarks(buckets, 54, 84 + 3.4, 0);
  tyreMarks(buckets, -48 + 3.2, 12, Math.PI / 2);
  tyreMarks(buckets, 96 - 3.2, 60, Math.PI / 2);

  /* ------------------------------------------------------------------ meshes */
  const materials: Record<string, THREE.Material> = {
    wall: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.75,
    }),
    roof: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      metalness: 0.3,
      envMapIntensity: 0.9,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.22,
      metalness: 0.4,
      envMapIntensity: 1.2,
    }),
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    ground: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
    }),
  };

  const group = new THREE.Group();
  group.name = 'citylife';
  group.userData.life = counts;
  const meshes: THREE.Mesh[] = [];

  for (const entry of buckets.entries()) {
    const mesh = new THREE.Mesh(entry.geometry, materials[entry.key]);
    mesh.castShadow = entry.key === 'wall' || entry.key === 'cloth';
    mesh.receiveShadow = true;
    mesh.name = `citylife-${entry.key}`;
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
