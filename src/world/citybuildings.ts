/**
 * The downtown building kit.
 *
 * Ground floors are shopfronts — recessed glass, bulkheads, awnings, sign fascias,
 * roll-down shutters and blade signs. Upper floors are window grids with sills,
 * lintels, shutters, flower boxes and air conditioners, and hotels get continuous
 * balconies. Roofs carry parapets, cornices, stair housings, AC banks, water tanks,
 * dishes and laundry. Everything is written into five shared vertex-colour buckets,
 * so a whole city block is five draw calls.
 *
 * Origin: ground level at the centre of the footprint, shopfront facing local +Z.
 */
import * as THREE from 'three';
import { emitBuilding, type Buckets, type BuildingSpec, type GeoBuilder } from './buildings';
import type { LotKind } from './cityplan';

/* ------------------------------------------------------------------ palette */

const TRIM = 0xf3ecdd;
const DARK = 0x24292a;
const METAL = 0x3b4143;
const METAL_LIGHT = 0x8d9497;
const STONE = 0xa79d8c;
const TILE = 0x2f3636;
const GLASS = 0x27454a;

const STUCCO = [
  0xf0e2c8, 0xe8d3b4, 0xf2e9d8, 0xdfc6a8, 0xd9c2a0, 0xe6d0b0, 0xcbb79a, 0xf4e6cf,
  0xeddcc2,
] as const;

const PASTEL = [
  0xbfd8d2, 0xa8c8c2, 0xc9d8b4, 0xe8c3a8, 0xd9b0a0, 0xb9c8d8, 0xe3cf9f, 0xd6c2d8,
  0xa9c4b0, 0xe0b9a4,
] as const;

const BRICK = [0x9d5b45, 0x8b4f3c, 0xa9674e, 0x94513e] as const;
const CONCRETE = [0xb9b3a6, 0xa8a294, 0xc4bfb2, 0xb0aa9c] as const;

const ACCENTS = [
  0x1f5f5c, 0x2c6e6a, 0xb8543f, 0xd47a3f, 0xc9a227, 0x2f4f6f, 0x7a4a5a, 0x4c6b46,
  0x1d3f4a, 0xd8b24d,
] as const;

const GLASSES = [0x27454a, 0x31565a, 0x22383d, 0x3a5c60, 0x2a4b50] as const;
const ROOFS = [0x6f6a60, 0x7a7368, 0x5d5a52, 0x847c6e] as const;

export interface CityPalette {
  wall: number;
  accent: number;
  trim: number;
  glass: number;
  roof: number;
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

export function pickCityPalette(rng: () => number, kind: LotKind): CityPalette {
  let wall: number;
  let accent = pick(rng, ACCENTS);
  if (kind === 'hotel') {
    wall = rng() < 0.65 ? pick(rng, PASTEL) : pick(rng, STUCCO);
  } else if (kind === 'corner') {
    wall = rng() < 0.5 ? pick(rng, BRICK) : pick(rng, CONCRETE);
  } else if (kind === 'civic') {
    wall = pick(rng, CONCRETE);
    accent = 0x2f4f6f;
  } else if (kind === 'house') {
    wall = pick(rng, STUCCO);
  } else {
    const r = rng();
    wall = r < 0.45 ? pick(rng, STUCCO) : r < 0.78 ? pick(rng, PASTEL) : r < 0.9 ? pick(rng, BRICK) : pick(rng, CONCRETE);
  }
  if (rng() < 0.3) accent = pick(rng, ACCENTS);
  return {
    wall,
    accent,
    trim: rng() < 0.65 ? TRIM : 0xe6dcc6,
    glass: pick(rng, GLASSES),
    roof: pick(rng, ROOFS),
  };
}

/* -------------------------------------------------------------------- spec */

export interface CityBuildingSpec extends CityPalette {
  width: number;
  depth: number;
  floors: number;
  kind: LotKind;
  awning: boolean;
  sign: boolean;
  fireEscape: boolean;
  balcony: boolean;
  /** Ground floor is taller and gets a grander entrance. */
  civic?: boolean;
}

/* ----------------------------------------------------------------- helpers */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function shade(color: number, amount: number): number {
  return new THREE.Color(color).multiplyScalar(amount).getHex();
}

/** Vertical cylinder built from quads — water tanks, bollards, chimneys. */
function cylinder(
  g: GeoBuilder,
  color: number,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  h: number,
  sides: number,
  base: THREE.Matrix4,
): void {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const x0 = cx + Math.cos(a0) * r;
    const z0 = cz + Math.sin(a0) * r;
    const x1 = cx + Math.cos(a1) * r;
    const z1 = cz + Math.sin(a1) * r;
    g.quad(
      V(x0, cy, z0),
      V(x1, cy, z1),
      V(x1, cy + h, z1),
      V(x0, cy + h, z0),
      color,
      base,
      true,
    );
    g.tri(V(cx, cy + h, cz), V(x0, cy + h, z0), V(x1, cy + h, z1), shade(color, 1.06), base, true);
  }
}

/** A row of small bars that reads as painted lettering without any font. */
function lettering(
  g: GeoBuilder,
  width: number,
  height: number,
  x: number,
  y: number,
  z: number,
  color: number,
  base: THREE.Matrix4,
  rng: () => number,
): void {
  let cursor = x - width / 2;
  const end = x + width / 2;
  while (cursor < end - 0.12) {
    const w = Math.min(end - cursor, 0.09 + rng() * 0.16);
    const gap = 0.07 + rng() * 0.1;
    g.box(w, height, 0.02, cursor + w / 2, y, z, color, 0, 0, 0, base);
    cursor += w + gap;
  }
}

/* ------------------------------------------------------------- window unit */

interface WindowOpts {
  w: number;
  h: number;
  trim: number;
  accent: number;
  glass: number;
  shutters: boolean;
  flowerBox: boolean;
  ac: boolean;
  /** Slimmer reveal for service windows. */
  plain?: boolean;
}

function windowUnit(b: Buckets, m: THREE.Matrix4, o: WindowOpts): void {
  const { w, h, trim, accent, glass } = o;

  if (!o.plain) {
    // recessed reveal so the opening has depth
    b.wall.box(w + 0.26, h + 0.26, 0.18, 0, 0, -0.07, 0x1d2426, 0, 0, 0, m);
    b.wall.box(w + 0.1, h + 0.1, 0.06, 0, 0, -0.02, 0x3a4340, 0, 0, 0, m);
  }
  b.glass.box(w, h, 0.035, 0, 0, 0.02, glass, 0, 0, 0, m);
  // sky reflection streak
  b.glass.box(w * 0.28, h * 0.86, 0.012, -w * 0.22, 0.02, 0.045, shade(glass, 1.45), 0, 0, -0.18, m);

  if (!o.plain) {
    // casing
    b.wall.box(w + 0.3, 0.1, 0.18, 0, h / 2 + 0.05, 0.05, trim, 0, 0, 0, m);
    b.wall.box(w + 0.3, 0.1, 0.18, 0, -h / 2 - 0.05, 0.05, trim, 0, 0, 0, m);
    b.wall.box(0.12, h + 0.2, 0.18, -w / 2 - 0.05, 0, 0.05, trim, 0, 0, 0, m);
    b.wall.box(0.12, h + 0.2, 0.18, w / 2 + 0.05, 0, 0.05, trim, 0, 0, 0, m);
  }
  // mullion + transom rail
  b.wall.box(0.05, h - 0.04, 0.06, 0, 0, 0.06, o.plain ? METAL_LIGHT : trim, 0, 0, 0, m);
  b.wall.box(w - 0.03, 0.05, 0.06, 0, h * 0.18, 0.06, o.plain ? METAL_LIGHT : trim, 0, 0, 0, m);

  if (!o.plain) {
    // sill, drip and lintel
    b.wall.box(w + 0.4, 0.1, 0.3, 0, -h / 2 - 0.16, 0.12, trim, 0, 0, 0, m);
    b.wall.box(w + 0.34, 0.05, 0.07, 0, -h / 2 - 0.22, 0.25, 0x6b6153, 0, 0, 0, m);
    b.wall.box(w + 0.38, 0.1, 0.16, 0, h / 2 + 0.14, 0.07, trim, 0, 0, 0, m);

    if (o.shutters) {
      for (const s of [-1, 1] as const) {
        const sx = s * (w / 2 + 0.33);
        b.wall.box(0.36, h + 0.16, 0.055, sx, 0, 0.1, accent, 0, s * 0.09, 0, m);
        for (let i = 0; i < 6; i++) {
          b.wall.box(
            0.3,
            0.042,
            0.028,
            sx,
            -h / 2 + 0.1 + i * (h / 5.6),
            0.132,
            shade(accent, 0.62),
            0.45,
            s * 0.09,
            0,
            m,
          );
        }
        b.wall.box(0.4, 0.055, 0.07, sx, h / 2 + 0.06, 0.1, trim, 0, s * 0.09, 0, m);
        b.wall.box(0.4, 0.055, 0.07, sx, -h / 2 - 0.06, 0.1, trim, 0, s * 0.09, 0, m);
      }
    }
  }

  if (o.flowerBox) {
    b.wall.box(w + 0.14, 0.26, 0.36, 0, -h / 2 - 0.3, 0.24, 0x74513a, 0, 0, 0, m);
    b.wall.box(w + 0.18, 0.08, 0.4, 0, -h / 2 - 0.15, 0.24, 0x8a6547, 0, 0, 0, m);
    for (let i = 0; i < 6; i++) {
      const px = -w / 2 + 0.18 + (i / 5) * (w - 0.36);
      b.wall.box(0.16, 0.2, 0.24, px, -h / 2 - 0.06, 0.26, i % 2 ? 0x4d7a3e : 0x628c46, 0.3, 0, 0, m);
      if (i % 3 === 0) b.wall.box(0.1, 0.1, 0.1, px, -h / 2 + 0.06, 0.26, 0xd4574c, 0, 0, 0, m);
    }
  }

  if (o.ac) {
    b.wall.box(0.66, 0.44, 0.38, w / 2 - 0.28, -h / 2 - 0.5, 0.3, 0xb9b7ad, 0, 0, 0, m);
    b.wall.box(0.5, 0.3, 0.03, w / 2 - 0.28, -h / 2 - 0.5, 0.5, 0x6f7268, 0, 0, 0, m);
    for (let i = 0; i < 4; i++) {
      b.wall.box(0.46, 0.025, 0.02, w / 2 - 0.28, -h / 2 - 0.62 + i * 0.075, 0.515, 0x3f423c, 0, 0, 0, m);
    }
    b.wall.box(0.08, 0.08, 0.3, w / 2 - 0.62, -h / 2 - 0.34, 0.18, METAL, 0, 0, 0, m);
  }
}

/* ----------------------------------------------------------- shop interior */

/**
 * A shop you can actually see into. The glass material is opaque, so the interior is
 * built as a shallow lit stage just behind the opening: warm back wall, shelf run with
 * stock, a counter, pendant lamps and a bright threshold. Open-front shops skip the
 * glass entirely; glazed ones get the same stage plus a warm wash painted on the pane.
 */
function shopInterior(
  b: Buckets,
  cx: number,
  bayW: number,
  front: number,
  spec: CityBuildingSpec,
  base: THREE.Matrix4,
  rng: () => number,
  glazed: boolean,
): void {
  const w = bayW - 0.14;
  const back = front - 0.62;
  const warm = 0xffd7a0;
  const warmHot = 0xfff0cd;

  // side returns and ceiling frame the stage
  for (const s of [-1, 1] as const) {
    b.wall.box(0.07, 2.05, 0.66, cx + s * (w / 2), 1.63, front - 0.31, 0x3c362c, 0, 0, 0, base);
  }
  b.wall.box(w, 0.08, 0.66, cx, 2.68, front - 0.31, 0x5a4a38, 0, 0, 0, base);
  b.wall.box(w, 0.05, 0.62, cx, 0.63, front - 0.3, 0xc9a273, 0, 0, 0, base);

  // the lit back wall — the thing that stops the shop reading as a black hole
  b.wall.box(w, 1.98, 0.06, cx, 1.64, back, warm, 0, 0, 0, base);
  b.wall.box(w * 0.82, 0.34, 0.03, cx, 2.34, back + 0.05, warmHot, 0, 0, 0, base);
  b.wall.box(w * 0.9, 0.1, 0.03, cx, 0.72, back + 0.05, 0xd8ae7c, 0, 0, 0, base);

  if (glazed) {
    // Painted interior read on the opaque pane: ceiling wash, shelves, stock, a face.
    b.glass.box(w, 1.9, 0.04, cx, 1.63, front + 0.045, spec.glass, 0, 0, 0, base);
    b.wall.box(w - 0.06, 0.44, 0.012, cx, 2.28, front + 0.07, warmHot, 0, 0, 0, base);
    for (let s = 0; s < 3; s++) {
      const sy = 0.92 + s * 0.44;
      b.wall.box(w * 0.72, 0.075, 0.012, cx, sy, front + 0.07, shade(warm, 0.78), 0, 0, 0, base);
      for (let p = 0; p < 4; p++) {
        const px = cx - w * 0.3 + p * (w * 0.2);
        const ph = 0.12 + rng() * 0.2;
        b.wall.box(
          0.1 + rng() * 0.08,
          ph,
          0.012,
          px,
          sy + 0.04 + ph / 2,
          front + 0.072,
          pick(rng, [0xb8503f, 0x2f7a72, 0xd9a63c, 0x4a6b8c, 0xd8d0bc, 0x7a5c8c]),
          0,
          0,
          0,
          base,
        );
      }
    }
    // reflection: two soft diagonal streaks, not a flat mirror
    b.glass.box(w * 0.2, 1.72, 0.012, cx - w * 0.26, 1.66, front + 0.085, shade(spec.glass, 1.7), 0, 0, -0.16, base);
    b.glass.box(w * 0.06, 1.5, 0.012, cx + w * 0.08, 1.7, front + 0.085, shade(spec.glass, 1.45), 0, 0, -0.16, base);
    return;
  }

  // open front: a shelving run, a counter and two pendants
  const shelfUnit = w * 0.82;
  b.wall.box(shelfUnit, 1.62, 0.16, cx, 1.46, back + 0.14, 0x6a5238, 0, 0, 0, base);
  for (let s = 0; s < 3; s++) {
    const sy = 0.96 + s * 0.46;
    b.wall.box(shelfUnit - 0.04, 0.05, 0.24, cx, sy, back + 0.2, shade(warm, 0.9), 0, 0, 0, base);
    for (let p = 0; p < 5; p++) {
      const px = cx - shelfUnit * 0.4 + p * (shelfUnit * 0.2);
      const ph = 0.13 + rng() * 0.19;
      b.wall.box(
        0.11 + rng() * 0.08,
        ph,
        0.14,
        px,
        sy + 0.03 + ph / 2,
        back + 0.21,
        pick(rng, [0xb8503f, 0x2f7a72, 0xd9a63c, 0x4a6b8c, 0xd8d0bc, 0x7a5c8c, 0xa8552f]),
        0,
        0,
        0,
        base,
      );
    }
  }
  // counter on one side, with a till and a paper stack
  const counterX = cx + w * 0.22;
  b.wall.box(w * 0.3, 0.86, 0.38, counterX, 1.05, front - 0.28, 0x7b5a3c, 0, 0, 0, base);
  b.wall.box(w * 0.34, 0.07, 0.44, counterX, 1.5, front - 0.28, 0xe6d8bc, 0, 0, 0, base);
  b.wall.box(0.26, 0.16, 0.2, counterX + w * 0.06, 1.65, front - 0.26, 0x3d4442, 0, 0, 0, base);
  b.wall.box(0.22, 0.05, 0.16, counterX - w * 0.08, 1.57, front - 0.24, 0xf1e6cc, 0, 0, 0, base);

  // pendant lamps hanging from the ceiling
  for (const s of [-1, 1] as const) {
    const px = cx + s * w * 0.22;
    b.wall.box(0.02, 0.34, 0.02, px, 2.5, front - 0.34, METAL, 0, 0, 0, base);
    b.wall.box(0.24, 0.1, 0.24, px, 2.32, front - 0.34, 0x3d3a32, 0, 0, 0, base);
    b.wall.box(0.16, 0.04, 0.16, px, 2.26, front - 0.34, 0xfff0cc, 0, 0, 0, base);
  }
  // threshold slab and jambs
  b.wall.box(w + 0.1, 0.1, 0.34, cx, 0.6, front + 0.14, 0xbfb39a, 0, 0, 0, base);
  b.wall.box(w + 0.14, 0.18, 0.14, cx, 2.72, front + 0.05, shade(spec.accent, 0.85), 0, 0, 0, base);
  void rng;
}

/* --------------------------------------------------------------- shopfront */

function shopFront(
  b: Buckets,
  w: number,
  d: number,
  spec: CityBuildingSpec,
  base: THREE.Matrix4,
  rng: () => number,
): void {
  const { accent, trim, glass } = spec;
  const front = d / 2;
  // leave room for the return stubs that close the sides of the recess
  const inner = w - 1.5;

  // bulkhead: dark glazed tile under the windows
  b.wall.box(inner, 0.58, 0.14, 0, 0.29, front + 0.06, 0x353a37, 0, 0, 0, base);
  for (let i = 0; i < Math.floor(inner / 0.62); i++) {
    b.wall.box(0.5, 0.44, 0.02, -inner / 2 + 0.34 + i * 0.62, 0.3, front + 0.14, 0x474d48, 0, 0, 0, base);
  }
  b.wall.box(inner + 0.06, 0.09, 0.2, 0, 0.61, front + 0.08, trim, 0, 0, 0, base);

  // Shopfront bays: alternating open-front stages and glazed windows, each with a
  // visible lit interior so the street level never reads as a row of black voids.
  const bays = Math.max(2, Math.min(5, Math.round(inner / 2.15)));
  const bayW = inner / bays;
  // no full-width backing panel here: the bay interiors are real openings
  b.wall.box(inner, 0.16, 0.22, 0, 2.78, front - 0.02, 0x2b2b26, 0, 0, 0, base);
  for (let i = 0; i < bays; i++) {
    const cx = -inner / 2 + bayW * (i + 0.5);
    const shopOpen = rng() < (i === 0 ? 0.62 : 0.38);
    shopInterior(b, cx, bayW, front, spec, base, rng, !shopOpen);
    // frame posts and a slim transom over every bay
    b.wall.box(0.085, 2.08, 0.16, cx - bayW / 2 + 0.06, 1.63, front + 0.06, METAL, 0, 0, 0, base);
    if (i === bays - 1) {
      b.wall.box(0.085, 2.08, 0.16, cx + bayW / 2 - 0.06, 1.63, front + 0.06, METAL, 0, 0, 0, base);
    }
    b.wall.box(bayW - 0.1, 0.09, 0.16, cx, 0.63, front + 0.07, METAL, 0, 0, 0, base);
    b.wall.box(bayW - 0.1, 0.07, 0.14, cx, 2.66, front + 0.06, METAL, 0, 0, 0, base);
    // a warm light pool spilling onto the pavement from open shops
    if (shopOpen) {
      b.wall.box(bayW * 0.46, 0.02, 0.5, cx, 0.36, front + 0.32, 0xe8cfa4, 0, 0, 0, base);
    }
  }

  // recessed entrance
  const doorX = rng() < 0.5 ? -w * 0.32 : w * 0.32;
  const dw = 1.16;
  b.wall.box(dw + 0.24, 2.36, 0.16, doorX, 1.2, front + 0.02, 0x181e20, 0, 0, 0, base);
  b.wall.box(dw, 2.2, 0.06, doorX, 1.14, front + 0.1, accent, 0, 0, 0, base);
  b.glass.box(dw - 0.24, 1.45, 0.03, doorX, 1.45, front + 0.14, glass, 0, 0, 0, base);
  b.wall.box(dw, 0.12, 0.1, doorX, 0.06, front + 0.12, trim, 0, 0, 0, base);
  b.wall.box(0.05, 0.5, 0.05, doorX + dw * 0.34, 1.1, front + 0.18, 0xc9ae78, 0, 0, 0, base);
  // step
  b.wall.box(dw + 0.5, 0.12, 0.46, doorX, 0.02, front + 0.3, STONE, 0, 0, 0, base);
  b.wall.box(dw + 0.7, 0.14, 0.62, doorX, 0.09, front + 0.5, STONE, 0, 0, 0, base);

  // pilasters and a fascia band
  for (const s of [-1, 1] as const) {
    b.wall.box(0.3, 3.3, 0.16, s * (w / 2 - 0.18), 1.65, front + 0.05, shade(spec.wall, 0.92), 0, 0, 0, base);
    b.wall.box(0.38, 0.14, 0.22, s * (w / 2 - 0.18), 3.28, front + 0.06, trim, 0, 0, 0, base);
  }

  // fascia sign band
  b.wall.box(w - 0.1, 0.7, 0.24, 0, 3.52, front + 0.08, accent, 0, 0, 0, base);
  b.wall.box(w - 0.46, 0.5, 0.08, 0, 3.53, front + 0.22, 0xf4ecd9, 0, 0, 0, base);
  b.wall.box(w - 0.46, 0.05, 0.09, 0, 3.3, front + 0.23, shade(accent, 1.2), 0, 0, 0, base);
  lettering(b.wall, w * 0.5, 0.15, 0, 3.56, front + 0.27, 0x25332f, base, rng);
  lettering(b.wall, w * 0.22, 0.07, 0, 3.38, front + 0.27, 0x4a5a54, base, rng);
  // gooseneck lamps over the sign
  for (const s of [-1, 1] as const) {
    b.wall.box(0.06, 0.3, 0.06, s * (w * 0.28), 3.95, front + 0.24, METAL, 0, 0, 0, base);
    b.wall.box(0.28, 0.1, 0.2, s * (w * 0.28), 3.82, front + 0.34, METAL, 0, 0, 0, base);
    b.wall.box(0.22, 0.03, 0.14, s * (w * 0.28), 3.76, front + 0.36, 0xffdca6, 0, 0, 0, base);
  }

  // striped awning
  if (spec.awning) {
    const aw = w - 0.5;
    const strips = Math.max(6, Math.round(aw / 0.5));
    const y = 3.24;
    const drop = 0.4;
    const out = 1.3;
    for (let i = 0; i < strips; i++) {
      const x0 = -aw / 2 + (i / strips) * aw;
      const x1 = -aw / 2 + ((i + 1) / strips) * aw;
      const color = i % 2 === 0 ? accent : 0xf2e8d2;
      b.cloth.quad(
        V(x0, y, front + 0.06),
        V(x1, y, front + 0.06),
        V(x1, y - drop, front + out),
        V(x0, y - drop, front + out),
        color,
        base,
        true,
      );
      b.cloth.quad(
        V(x0, y - drop, front + out),
        V(x1, y - drop, front + out),
        V(x1, y - drop - 0.22, front + out + 0.02),
        V(x0, y - drop - 0.22, front + out + 0.02),
        color,
        base,
        true,
      );
    }
    // frame arms
    for (const s of [-1, 1] as const) {
      b.wall.box(0.06, 0.06, out, s * (aw / 2 - 0.05), y - drop * 0.5, front + out / 2, METAL, 0, 0, 0, base);
    }
  }

  // blade sign, perpendicular to the facade
  if (spec.sign) {
    const sx = w / 2 - 0.55;
    const sy = 4.28;
    const sz = front + 0.62;
    const board = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(sx, sy, sz);
    board.premultiply(base);
    b.wall.box(1.15, 0.86, 0.08, 0, 0, 0, 0xf4ecd9, 0, 0, 0, board);
    b.wall.box(1.23, 0.1, 0.1, 0, 0.47, 0, accent, 0, 0, 0, board);
    b.wall.box(1.23, 0.1, 0.1, 0, -0.47, 0, accent, 0, 0, 0, board);
    b.wall.box(0.55, 0.24, 0.02, 0, 0.08, 0.05, accent, 0, 0, 0, board);
    b.wall.box(0.7, 0.07, 0.02, 0, -0.2, 0.05, 0x4b5751, 0, 0, 0, board);
    b.wall.box(0.06, 0.06, 0.5, 0, 0.55, -0.28, METAL, 0, 0, 0, base);
  }

  // roll-down shutter over one bay
  if (rng() < 0.34) {
    const bay = Math.floor(rng() * bays);
    const cx = -inner / 2 + bayW * (bay + 0.5);
    const closed = rng() < 0.5;
    const h = closed ? 1.95 : 0.55;
    b.wall.box(bayW - 0.12, h, 0.06, cx, closed ? 1.6 : 2.55 - h / 2 + 0.1, front + 0.12, 0xb3ac9c, 0, 0, 0, base);
    for (let i = 0; i < Math.floor(h / 0.13); i++) {
      b.wall.box(bayW - 0.16, 0.045, 0.02, cx, (closed ? 0.65 : 2.55 - h) + i * 0.13, front + 0.16, 0x8e8778, 0, 0, 0, base);
    }
    b.wall.box(bayW - 0.06, 0.16, 0.18, cx, closed ? 2.62 : 2.6, front + 0.12, METAL, 0, 0, 0, base);
  }

  // security grille on another bay
  if (rng() < 0.28) {
    const bay = Math.floor(rng() * bays);
    const cx = -inner / 2 + bayW * (bay + 0.5);
    for (let i = 0; i < Math.floor(bayW / 0.28); i++) {
      const bx = cx - bayW / 2 + 0.18 + i * 0.28;
      b.wall.box(0.045, 1.9, 0.045, bx, 1.6, front + 0.1, METAL_LIGHT, 0, 0, 0, base);
    }
    for (const yy of [0.72, 1.55, 2.5]) {
      b.wall.box(bayW - 0.1, 0.05, 0.05, cx, yy, front + 0.1, METAL_LIGHT, 0, 0, 0, base);
    }
  }

  // potted plants flanking the door
  for (const s of [-1, 1] as const) {
    const px = doorX + s * 1.05;
    if (Math.abs(px) > w / 2 - 0.35) continue;
    b.wall.box(0.46, 0.5, 0.46, px, 0.25, front + 0.32, 0xa9603f, 0, 0, 0, base);
    b.wall.box(0.54, 0.1, 0.54, px, 0.52, front + 0.32, 0x8a4e34, 0, 0, 0, base);
    for (let l = 0; l < 5; l++) {
      const a = (l / 5) * Math.PI * 2;
      b.wall.box(
        0.08,
        0.7,
        0.035,
        px + Math.cos(a) * 0.16,
        0.9,
        front + 0.32 + Math.sin(a) * 0.16,
        0x4f7a3f,
        Math.sin(a) * 0.55,
        a,
        0.22,
        base,
      );
    }
  }
}

/* ---------------------------------------------------------------- balconies */

function balcony(
  b: Buckets,
  w: number,
  d: number,
  y: number,
  trim: number,
  accent: number,
  base: THREE.Matrix4,
): void {
  const bw = w - 0.5;
  const depth = 1.15;
  const slabY = y + 0.06;
  b.wall.box(bw, 0.18, depth, 0, slabY, d / 2 + depth / 2, trim, 0, 0, 0, base);
  b.wall.box(bw - 0.1, 0.08, depth - 0.08, 0, slabY - 0.12, d / 2 + depth / 2, shade(trim, 0.86), 0, 0, 0, base);
  // brackets
  for (const s of [-1, 1] as const) {
    b.wall.box(0.1, 0.5, 0.1, s * (bw / 2 - 0.25), slabY - 0.32, d / 2 + 0.28, METAL, 0, 0, 0.6, base);
  }
  // railings: front and two returns
  const railY = slabY + 0.55;
  const rz = d / 2 + depth - 0.08;
  b.wall.box(bw, 0.08, 0.1, 0, slabY + 1.02, rz, accent, 0, 0, 0, base);
  b.wall.box(bw, 0.05, 0.08, 0, slabY + 0.5, rz, accent, 0, 0, 0, base);
  const railCount = Math.floor(bw / 0.22);
  for (let i = 0; i <= railCount; i++) {
    b.wall.box(0.04, 0.98, 0.04, -bw / 2 + (i / railCount) * bw, railY, rz, 0xe9e2d2, 0, 0, 0, base);
  }
  for (const s of [-1, 1] as const) {
    const x = s * (bw / 2 - 0.02);
    b.wall.box(0.08, 0.08, depth, x, slabY + 1.02, d / 2 + depth / 2, accent, 0, 0, 0, base);
    for (let i = 0; i <= 4; i++) {
      b.wall.box(0.04, 0.98, 0.04, x, railY, d / 2 + 0.1 + (i / 4) * (depth - 0.16), 0xe9e2d2, 0, 0, 0, base);
    }
  }
  // a pair of chairs and a plant, so balconies read as used
  b.wall.box(0.45, 0.42, 0.45, -bw * 0.28, slabY + 0.3, d / 2 + depth * 0.55, 0xd8cbb2, 0, 0, 0, base);
  b.wall.box(0.42, 0.5, 0.42, bw * 0.24, slabY + 0.34, d / 2 + depth * 0.5, 0x8a5c46, 0, 0, 0, base);
  b.wall.box(0.3, 0.35, 0.3, bw * 0.02, slabY + 0.27, d / 2 + depth * 0.62, 0x4f7a3f, 0, 0, 0, base);
}

/* --------------------------------------------------------------- fire escape */

function fireEscape(
  b: Buckets,
  w: number,
  d: number,
  floors: number,
  groundH: number,
  floorH: number,
  base: THREE.Matrix4,
): void {
  const px = -w / 2 + 1.55;
  const out = 0.95;
  const pz = d / 2 + out / 2;
  for (let f = 1; f <= floors; f++) {
    const y = groundH + (f - 1) * floorH;
    // platform grating
    b.wall.box(2.3, 0.08, out, px, y + 0.04, pz, METAL, 0, 0, 0, base);
    for (let i = 0; i < 5; i++) {
      b.wall.box(2.2, 0.025, 0.04, px, y + 0.09, pz - out / 2 + 0.1 + i * (out / 4.6), METAL_LIGHT, 0, 0, 0, base);
    }
    // railing
    const ry = y + 0.55;
    for (const side of [-1, 1] as const) {
      b.wall.box(2.3, 0.05, 0.05, px, y + 1.05, pz + side * (out / 2 - 0.04), METAL, 0, 0, 0, base);
      b.wall.box(0.05, 0.05, out, px + side * 1.14, y + 1.05, pz, METAL, 0, 0, 0, base);
    }
    for (let i = 0; i < 8; i++) {
      const bx = px - 1.1 + i * 0.31;
      b.wall.box(0.035, 1.0, 0.035, bx, ry, pz + out / 2 - 0.04, METAL, 0, 0, 0, base);
    }
    // ladder up to the next floor
    if (f < floors) {
      const ladderTop = y + floorH;
      for (const s of [-1, 1] as const) {
        b.wall.box(0.05, floorH, 0.05, px + s * 0.42, y + floorH / 2, pz - out / 2 + 0.18, METAL, 0, 0, 0, base);
      }
      for (let r = 0; r < 9; r++) {
        b.wall.box(0.8, 0.035, 0.035, px, y + 0.35 + r * ((floorH - 0.5) / 8), pz - out / 2 + 0.18, METAL_LIGHT, 0, 0, 0, base);
      }
      void ladderTop;
    }
    // drop ladder to the street
    if (f === 1) {
      for (const s of [-1, 1] as const) {
        b.wall.box(0.05, 2.9, 0.05, px + s * 0.42, y - 1.45, pz + out / 2, METAL, 0, 0, 0, base);
      }
      for (let r = 0; r < 8; r++) {
        b.wall.box(0.8, 0.035, 0.035, px, y - 0.55 - r * 0.28, pz + out / 2, METAL_LIGHT, 0, 0, 0, base);
      }
    }
  }
}

/* --------------------------------------------------------------- roof gear */

function roofGear(
  b: Buckets,
  w: number,
  d: number,
  topY: number,
  spec: CityBuildingSpec,
  base: THREE.Matrix4,
  rng: () => number,
): void {
  const wall = shade(spec.wall, 0.94);

  // stair housing
  if (rng() < 0.85 && spec.floors >= 2) {
    const sx = w * 0.16;
    const sz = -d * 0.1;
    b.wall.box(2.9, 2.5, 2.5, sx, topY + 1.25, sz, wall, 0, 0, 0, base);
    b.roof.box(3.1, 0.16, 2.7, sx, topY + 2.56, sz, spec.roof, 0, 0, 0, base);
    b.wall.box(1.0, 2.0, 0.06, sx - 0.6, topY + 1.0, sz + 1.26, 0x3a4038, 0, 0, 0, base);
    b.wall.box(0.16, 0.08, 0.12, sx - 0.25, topY + 1.05, sz + 1.3, 0xd8c48a, 0, 0, 0, base);
    b.wall.box(0.6, 0.5, 0.04, sx + 0.7, topY + 1.7, sz + 1.27, 0x8fa5a8, 0, 0, 0, base);
  }

  // AC bank
  const units = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < units; i++) {
    const ax = -w * 0.28 + rng() * w * 0.45;
    const az = -d * 0.12 - rng() * d * 0.26;
    b.wall.box(1.05, 0.82, 0.85, ax, topY + 0.41, az, 0xb6b4a9, 0, 0, 0, base);
    b.wall.box(0.92, 0.06, 0.72, ax, topY + 0.84, az, 0x8f8d82, 0, 0, 0, base);
    for (let r = 0; r < 5; r++) {
      b.wall.box(0.86, 0.03, 0.02, ax, topY + 0.2 + r * 0.11, az + 0.44, 0x5d6058, 0, 0, 0, base);
    }
    b.wall.box(0.5, 0.5, 0.03, ax - 0.05, topY + 0.44, az + 0.46, 0x494c46, 0, 0, 0, base);
  }

  // water tank on legs
  if (rng() < 0.5) {
    const tx = w * 0.3;
    const tz = d * 0.12;
    for (const dx of [-0.55, 0.55]) {
      for (const dz of [-0.55, 0.55]) {
        b.wall.box(0.09, 1.2, 0.09, tx + dx, topY + 0.6, tz + dz, METAL, 0, 0, 0, base);
      }
    }
    cylinder(b.wall, 0xa9a998, tx, topY + 1.2, tz, 0.82, 1.55, 12, base);
    for (let i = 0; i < 3; i++) {
      cylinder(b.wall, 0x8b8b7c, tx, topY + 1.32 + i * 0.45, tz, 0.84, 0.07, 12, base);
    }
    cylinder(b.wall, 0x77776a, tx, topY + 2.78, tz, 0.2, 0.22, 8, base);
  }

  // satellite dish
  if (rng() < 0.45) {
    const dx = -w * 0.14;
    const dz = d * 0.24;
    b.wall.box(0.07, 1.0, 0.07, dx, topY + 0.5, dz, METAL, 0, 0, 0, base);
    const dish = new THREE.Matrix4().makeRotationX(-0.6).setPosition(dx, topY + 1.05, dz + 0.1);
    dish.premultiply(base);
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 1) / 8) * Math.PI * 2;
      b.wall.tri(
        V(0, 0, 0.12),
        V(Math.cos(a0) * 0.5, Math.sin(a0) * 0.5, 0),
        V(Math.cos(a1) * 0.5, Math.sin(a1) * 0.5, 0),
        0xdedbd0,
        dish,
        true,
      );
    }
    b.wall.box(0.05, 0.4, 0.05, dx, topY + 1.0, dz + 0.32, METAL, 0, 0, 0, base);
  }

  // vents and pipes
  for (let i = 0; i < 2; i++) {
    const vx = -w * 0.34 + i * 0.7;
    const vz = d * 0.3;
    b.wall.box(0.24, 0.7, 0.24, vx, topY + 0.35, vz, 0x8d8b80, 0, 0, 0, base);
    b.wall.box(0.34, 0.09, 0.34, vx, topY + 0.74, vz, 0x6f6d63, 0, 0, 0, base);
  }

  // laundry lines on the smaller roofs
  if (spec.floors <= 3 && rng() < 0.4) {
    const lx = -w * 0.3;
    const lz = d * 0.22;
    for (const s of [-1, 1] as const) {
      b.wall.box(0.07, 1.5, 0.07, lx + s * 1.2, topY + 0.75, lz, METAL, 0, 0, 0, base);
    }
    for (let line = 0; line < 2; line++) {
      const y = topY + 1.3 - line * 0.35;
      b.wall.box(2.4, 0.015, 0.015, lx, y, lz, 0xd8d4c4, 0, 0, 0, base);
      for (let i = 0; i < 4; i++) {
        const cx = lx - 0.9 + i * 0.6;
        b.cloth.box(0.38, 0.5, 0.01, cx, y - 0.26, lz, i % 2 ? 0xe8e2d2 : 0x9fc4c8, 0, 0, 0, base);
      }
    }
  }

  // rooftop billboard facing the street
  if (spec.floors >= 3 && rng() < 0.22) {
    const bw = Math.min(w - 1, 6.2);
    const by = topY + 2.9;
    for (const s of [-1, 1] as const) {
      b.wall.box(0.1, 2.8, 0.1, s * (bw / 2 - 0.4), topY + 1.4, d * 0.18, METAL, 0, 0, 0, base);
    }
    b.wall.box(bw + 0.3, 2.6, 0.16, 0, by, d * 0.18, 0x2b3438, 0, 0, 0, base);
    b.wall.box(bw, 2.3, 0.05, 0, by, d * 0.18 + 0.1, 0xf2e6c8, 0, 0, 0, base);
    for (let i = 0; i < 3; i++) {
      b.wall.box(bw * 0.62, 0.2, 0.02, 0, by + 0.6 - i * 0.5, d * 0.18 + 0.14, spec.accent, 0, 0, 0, base);
    }
    lettering(b.wall, bw * 0.55, 0.16, 0, by - 0.55, d * 0.18 + 0.14, 0x25332f, base, rng);
  }
}

/* ------------------------------------------------------------- side details */

function sideDetails(
  b: Buckets,
  w: number,
  d: number,
  groundH: number,
  wallTop: number,
  spec: CityBuildingSpec,
  base: THREE.Matrix4,
  rng: () => number,
): void {
  const floors = Math.max(1, spec.floors);
  for (const s of [-1, 1] as const) {
    const x = s * (w / 2);
    // upper side windows
    for (let f = 1; f < floors; f++) {
      const count = Math.max(2, Math.floor(d / 2.65));
      for (let i = 0; i < count; i++) {
        const z = -d / 2 + 1.4 + (i + 0.5) * ((d - 2.8) / count);
        const m = new THREE.Matrix4()
          .makeRotationY(s * Math.PI * 0.5)
          .setPosition(x + s * 0.02, groundH + (f - 1) * 3.25 + 1.7, z);
        windowUnit(b, m, {
          w: 0.85,
          h: 1.3,
          trim: spec.trim,
          accent: spec.accent,
          glass: spec.glass,
          shutters: false,
          flowerBox: false,
          ac: false,
          plain: true,
        });
      }
    }
    // downpipe
    b.wall.box(0.1, wallTop, 0.1, x - s * 0.12, wallTop / 2, d / 2 - 0.22, shade(spec.wall, 0.7), 0, 0, 0, base);
    for (let i = 0; i < Math.floor(wallTop / 2.2); i++) {
      b.wall.box(0.16, 0.07, 0.05, x - s * 0.12, 1.1 + i * 2.2, d / 2 - 0.22, METAL, 0, 0, 0, base);
    }
    // ground-floor meter box and conduit
    if (rng() < 0.6) {
      const mz = -d * 0.2;
      b.wall.box(0.06, 0.7, 0.45, x + s * 0.04, 1.6, mz, 0xa8a69a, 0, 0, 0, base);
      b.wall.box(0.05, 0.06, 0.06, x + s * 0.05, 1.9, mz, METAL, 0, 0, 0, base);
    }
  }

  // rear service wall
  b.wall.box(1.05, 2.15, 0.12, -w * 0.18, 1.07, -d / 2 - 0.02, 0x3a403c, 0, 0, 0, base);
  b.wall.box(1.2, 0.1, 0.16, -w * 0.18, 2.2, -d / 2, spec.trim, 0, 0, 0, base);
  b.wall.box(0.9, 0.6, 0.04, w * 0.22, 1.7, -d / 2 - 0.04, 0x8fa5a8, 0, 0, 0, base);
  b.wall.box(0.06, 1.6, 0.06, w * 0.34, 0.8, -d / 2 - 0.06, METAL, 0, 0, 0, base);
  // rear fire-escape ladder rungs
  for (let i = 0; i < 5; i++) {
    b.wall.box(0.9, 0.04, 0.04, w * 0.05, 1.2 + i * 0.32, -d / 2 - 0.08, METAL_LIGHT, 0, 0, 0, base);
  }
}

/* --------------------------------------------------------------------- civic */

function civicEntrance(
  b: Buckets,
  w: number,
  d: number,
  spec: CityBuildingSpec,
  base: THREE.Matrix4,
  rng: () => number,
): void {
  const front = d / 2;
  // broad steps
  for (let i = 0; i < 3; i++) {
    b.wall.box(w * 0.5 - i * 0.5, 0.16, 0.6 + i * 0.34, 0, 0.08 + i * 0.16, front + 0.42 + i * 0.2, STONE, 0, 0, 0, base);
  }
  // colonnade
  for (const s of [-1, 1] as const) {
    for (let i = 0; i < 2; i++) {
      const cx = s * (1.55 + i * 2.1);
      cylinder(b.wall, 0xe6ddc8, cx, 0.5, front + 1.05, 0.24, 3.1, 10, base);
      b.wall.box(0.62, 0.18, 0.62, cx, 0.44, front + 1.05, 0xd8cfb8, 0, 0, 0, base);
      b.wall.box(0.58, 0.18, 0.58, cx, 3.66, front + 1.05, 0xd8cfb8, 0, 0, 0, base);
    }
  }
  b.wall.box(4.9, 0.34, 1.1, 0, 3.83, front + 0.96, 0xe6ddc8, 0, 0, 0, base);
  b.wall.box(5.2, 0.14, 1.3, 0, 4.02, front + 0.96, 0xd8cfb8, 0, 0, 0, base);

  // doors
  b.wall.box(3.1, 2.6, 0.16, 0, 1.3, front + 0.02, 0x171d1f, 0, 0, 0, base);
  b.wall.box(1.45, 2.45, 0.07, -0.78, 1.22, front + 0.1, 0x2f4f6f, 0, 0, 0, base);
  b.wall.box(1.45, 2.45, 0.07, 0.78, 1.22, front + 0.1, 0x2f4f6f, 0, 0, 0, base);
  b.glass.box(0.95, 1.55, 0.03, -0.78, 1.55, front + 0.14, spec.glass, 0, 0, 0, base);
  b.glass.box(0.95, 1.55, 0.03, 0.78, 1.55, front + 0.14, spec.glass, 0, 0, 0, base);
  b.wall.box(0.06, 0.5, 0.06, -0.2, 1.1, front + 0.18, 0xc9ae78, 0, 0, 0, base);
  b.wall.box(0.06, 0.5, 0.06, 0.2, 1.1, front + 0.18, 0xc9ae78, 0, 0, 0, base);

  // name band, kept clear of the first-floor windows above
  b.wall.box(w - 1.0, 0.56, 0.2, 0, 4.45, front + 0.06, 0x22343f, 0, 0, 0, base);
  lettering(b.wall, w * 0.42, 0.2, 0, 4.46, front + 0.18, 0xe9e4d6, base, rng);

  // ground windows with security bars
  for (const s of [-1, 1] as const) {
    const wx = s * (w * 0.3);
    b.glass.box(2.1, 1.5, 0.04, wx, 1.75, front + 0.05, spec.glass, 0, 0, 0, base);
    b.wall.box(2.3, 0.12, 0.16, wx, 0.95, front + 0.06, spec.trim, 0, 0, 0, base);
    b.wall.box(2.3, 0.12, 0.16, wx, 2.55, front + 0.06, spec.trim, 0, 0, 0, base);
    for (let i = 0; i < 7; i++) {
      b.wall.box(0.05, 1.6, 0.05, wx - 0.95 + i * 0.32, 1.75, front + 0.12, METAL, 0, 0, 0, base);
    }
  }

  // flagpoles
  for (const s of [-1, 1] as const) {
    const fx = s * (w * 0.26);
    const fz = front + 1.7;
    b.wall.box(0.07, 4.2, 0.07, fx, 2.1, fz, 0xcfc9b8, 0, 0, 0, base);
    b.wall.box(1.15, 0.62, 0.02, fx + 0.6, 3.55, fz, 0x2f4f6f, 0, 0, 0, base);
    b.wall.box(0.3, 0.2, 0.021, fx + 0.2, 3.55, fz, 0xd8c48a, 0, 0, 0, base);
  }
}

/* -------------------------------------------------------------------- build */

export function emitCityBuilding(
  b: Buckets,
  spec: CityBuildingSpec,
  base: THREE.Matrix4,
  rng: () => number,
): void {
  const { width: w, depth: d, kind } = spec;

  // The residential band keeps the pitched-roof cottage language of the old town.
  if (kind === 'house') {
    const house: BuildingSpec = {
      width: w,
      depth: d,
      storeys: 2,
      wall: spec.wall,
      trim: spec.trim,
      roofColor: spec.roof,
      accent: spec.accent,
      roof: rng() < 0.6 ? 'gable' : 'hip',
      veranda: true,
      awning: false,
      sign: false,
      foundation: 0.5,
    };
    emitBuilding(b, house, base, rng);
    return;
  }

  const floors = Math.max(1, spec.floors);
  const groundH = 3.75;
  const floorH = 3.25;
  const wallTop = groundH + (floors - 1) * floorH;
  const civic = spec.kind === 'civic';

  // foundation plinth
  b.wall.box(w + 0.16, 0.34, d + 0.16, 0, 0.17, 0, STONE, 0, 0, 0, base);
  if (civic) {
    // civic buildings keep a flush front for the colonnade
    b.wall.box(w, wallTop + 0.2, d, 0, wallTop / 2 + 0.1, 0, spec.wall, 0, 0, 0, base);
  } else {
    // Shopfronts need a real opening, not a painted one. Upper storeys keep the full
    // footprint; the ground floor steps back 0.8 m so the lit interiors are visible
    // through the bays, with return stubs closing the sides of the recess.
    const recess = 0.8;
    const upperH = wallTop + 0.2 - groundH;
    b.wall.box(w, Math.max(0.3, upperH), d, 0, groundH + Math.max(0.3, upperH) / 2, 0, spec.wall, 0, 0, 0, base);
    b.wall.box(w, groundH, d - recess, 0, groundH / 2, -recess / 2, spec.wall, 0, 0, 0, base);
    for (const s of [-1, 1] as const) {
      b.wall.box(0.7, groundH, recess, s * (w / 2 - 0.35), groundH / 2, d / 2 - recess / 2, spec.wall, 0, 0, 0, base);
    }
    // soffit so you never see through the upper box from under the awning
    b.wall.box(w, 0.1, recess, 0, groundH - 0.04, d / 2 - recess / 2, shade(spec.wall, 0.8), 0, 0, 0, base);
  }
  // ground-floor base band
  b.wall.box(w + 0.05, 0.24, d + 0.05, 0, 0.5, 0, shade(spec.wall, 0.72), 0, 0, 0, base);
  // corner quoins
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      b.wall.box(0.22, wallTop, 0.22, sx * (w / 2 - 0.02), wallTop / 2, sz * (d / 2 - 0.02), shade(spec.wall, 1.05), 0, 0, 0, base);
    }
  }

  if (civic) {
    civicEntrance(b, w, d, spec, base, rng);
  } else {
    shopFront(b, w, d, spec, base, rng);
    // Corner sites get a chamfered glass corner: the one shopfront detail that
    // still reads at speed and stops every corner building looking like a box.
    if (spec.kind === 'corner' && w > 9) {
      const kx = w / 2 - 0.62;
      const kz = d / 2 - 0.62;
      b.wall.box(2.3, groundH - 0.25, 0.3, kx, (groundH - 0.25) / 2, kz, shade(spec.wall, 0.94), 0, Math.PI / 4, 0, base);
      b.glass.box(1.6, 2.45, 0.1, kx + 0.12, 1.95, kz + 0.12, spec.glass, 0, Math.PI / 4, 0, base);
      b.wall.box(0.14, 2.7, 0.14, kx + 0.32, 1.45, kz + 0.32, spec.trim, 0, Math.PI / 4, 0, base);
    }
  }

  // upper floors
  for (let f = 1; f < floors; f++) {
    const y = groundH + (f - 1) * floorH;
    // string course
    b.wall.box(w + 0.08, 0.14, d + 0.08, 0, y, 0, spec.trim, 0, 0, 0, base);
    // spandrel band under the windows
    b.wall.box(w - 0.2, 0.22, 0.05, 0, y + 0.2, d / 2 + 0.03, shade(spec.wall, 0.9), 0, 0, 0, base);

    const wantsBalcony = spec.balcony && (f === 1 || rng() < 0.55);
    if (wantsBalcony) {
      balcony(b, w, d, y + 0.2, spec.trim, spec.accent, base);
      // sliding glass doors behind the balcony
      const doors = Math.max(1, Math.round((w - 1.4) / 2.6));
      for (let i = 0; i < doors; i++) {
        const dx = -w / 2 + 1.0 + (i + 0.5) * ((w - 2.0) / doors);
        b.wall.box(1.7, 2.36, 0.12, dx, y + 1.35, d / 2 + 0.02, 0x2a3436, 0, 0, 0, base);
        b.glass.box(1.55, 2.2, 0.03, dx, y + 1.34, d / 2 + 0.1, spec.glass, 0, 0, 0, base);
        b.wall.box(0.05, 2.2, 0.06, dx, y + 1.34, d / 2 + 0.12, METAL, 0, 0, 0, base);
      }
    } else {
      // Dense, varied fenestration: paired sashes, full-width picture windows and
      // tall singles, tied together with continuous sill and lintel bands.
      const bays = Math.max(3, Math.min(8, Math.round(w / 1.72)));
      const slotW = w / bays;
      const style = rng();
      for (let i = 0; i < bays; i++) {
        const x = -w / 2 + (i + 0.5) * slotW;
        const common = {
          trim: spec.trim,
          accent: spec.accent,
          glass: spec.glass,
          shutters: rng() < 0.26,
          flowerBox: rng() < 0.2,
          ac: rng() < 0.1,
        };
        if (style < 0.36 && slotW > 1.55) {
          for (const sx of [-1, 1] as const) {
            const m = new THREE.Matrix4().setPosition(x + sx * slotW * 0.21, y + 1.78, d / 2 + 0.02);
            windowUnit(b, m, { ...common, w: Math.min(0.68, slotW * 0.3), h: 1.52, shutters: false });
          }
        } else if (style < 0.6 && slotW > 1.9) {
          const m = new THREE.Matrix4().setPosition(x, y + 1.8, d / 2 + 0.02);
          windowUnit(b, m, { ...common, w: slotW * 0.76, h: 1.78, shutters: false, flowerBox: false });
        } else {
          const m = new THREE.Matrix4().setPosition(x, y + 1.78, d / 2 + 0.02);
          windowUnit(b, m, { ...common, w: Math.min(1.15, slotW * 0.56), h: 1.62 });
        }
      }
      // continuous sill and lintel bands, so the wall never reads as an empty plane
      b.wall.box(w + 0.08, 0.1, 0.22, 0, y + 0.9, d / 2 + 0.08, spec.trim, 0, 0, 0, base);
      b.wall.box(w + 0.06, 0.09, 0.16, 0, y + 2.8, d / 2 + 0.06, shade(spec.trim, 0.94), 0, 0, 0, base);
      // shallow pilasters on wide facades, on bay boundaries only
      if (bays > 4) {
        for (let i = 2; i < bays; i += 2) {
          b.wall.box(
            0.26,
            floorH - 0.55,
            0.13,
            -w / 2 + i * slotW,
            y + floorH / 2 - 0.04,
            d / 2 + 0.04,
            shade(spec.wall, 0.96),
            0,
            0,
            0,
            base,
          );
          b.wall.box(0.34, 0.12, 0.17, -w / 2 + i * slotW, y + floorH - 0.32, d / 2 + 0.05, spec.trim, 0, 0, 0, base);
        }
      }
    }
    // a painted band on some floors
    if (rng() < 0.22) {
      b.wall.box(w + 0.06, 0.2, d + 0.06, 0, y + floorH - 0.15, 0, spec.accent, 0, 0, 0, base);
    }
  }

  sideDetails(b, w, d, groundH, wallTop, spec, base, rng);

  if (spec.fireEscape && floors >= 2) {
    fireEscape(b, w, d, floors, groundH, floorH, base);
  }

  // cornice + parapet
  b.wall.box(w + 0.24, 0.14, d + 0.24, 0, wallTop + 0.05, 0, spec.trim, 0, 0, 0, base);
  b.wall.box(w + 0.4, 0.2, d + 0.4, 0, wallTop + 0.22, 0, spec.trim, 0, 0, 0, base);
  b.wall.box(w + 0.5, 0.1, d + 0.5, 0, wallTop + 0.36, 0, shade(spec.trim, 0.88), 0, 0, 0, base);
  // dentils
  const dentils = Math.max(4, Math.floor(w / 0.62));
  for (let i = 0; i < dentils; i++) {
    b.wall.box(0.26, 0.16, 0.16, -w / 2 + 0.3 + (i / (dentils - 1)) * (w - 0.6), wallTop + 0.09, d / 2 + 0.16, shade(spec.trim, 0.94), 0, 0, 0, base);
  }
  // corbel brackets give the cornice a shadow line instead of a flat band
  const corbels = Math.max(3, Math.floor(w / 1.5));
  for (let i = 0; i < corbels; i++) {
    b.wall.box(
      0.17,
      0.26,
      0.34,
      -w / 2 + 0.4 + (i / (corbels - 1)) * (w - 0.8),
      wallTop - 0.12,
      d / 2 + 0.16,
      shade(spec.trim, 0.88),
      0,
      0,
      0,
      base,
    );
  }

  const pTop = wallTop + 0.42;
  const pH = 0.85;
  b.wall.box(w, pH, 0.28, 0, pTop + pH / 2, d / 2 - 0.14, spec.wall, 0, 0, 0, base);
  b.wall.box(w, pH, 0.28, 0, pTop + pH / 2, -d / 2 + 0.14, spec.wall, 0, 0, 0, base);
  b.wall.box(0.28, pH, d, -w / 2 + 0.14, pTop + pH / 2, 0, spec.wall, 0, 0, 0, base);
  b.wall.box(0.28, pH, d, w / 2 - 0.14, pTop + pH / 2, 0, spec.wall, 0, 0, 0, base);
  // coping
  b.wall.box(w + 0.1, 0.1, 0.36, 0, pTop + pH + 0.05, d / 2 - 0.14, spec.trim, 0, 0, 0, base);
  b.wall.box(w + 0.1, 0.1, 0.36, 0, pTop + pH + 0.05, -d / 2 + 0.14, spec.trim, 0, 0, 0, base);
  b.wall.box(0.36, 0.1, d + 0.1, -w / 2 + 0.14, pTop + pH + 0.05, 0, spec.trim, 0, 0, 0, base);
  b.wall.box(0.36, 0.1, d + 0.1, w / 2 - 0.14, pTop + pH + 0.05, 0, spec.trim, 0, 0, 0, base);
  // Raised centre parapet with a painted name panel: a stepped roofline silhouette.
  const panelW = Math.min(3.6, w * 0.44);
  b.wall.box(panelW, 0.62, 0.3, 0, pTop + pH + 0.3, d / 2 - 0.14, spec.wall, 0, 0, 0, base);
  b.wall.box(panelW + 0.16, 0.11, 0.4, 0, pTop + pH + 0.65, d / 2 - 0.14, spec.trim, 0, 0, 0, base);
  b.wall.box(panelW - 0.3, 0.34, 0.06, 0, pTop + pH + 0.32, d / 2 + 0.02, shade(spec.accent, 1.08), 0, 0, 0, base);
  lettering(b.wall, panelW * 0.6, 0.16, 0, pTop + pH + 0.32, d / 2 + 0.06, shade(spec.trim, 0.62), base, rng);
  // roof deck
  b.roof.box(w - 0.3, 0.08, d - 0.3, 0, pTop + 0.02, 0, spec.roof, 0, 0, 0, base);

  // Landmark towers get a lit crown and a rooftop sign frame that can be read all
  // the way down the avenue, so the skyline has more than one silhouette.
  if (floors >= 7) {
    b.wall.box(w + 0.12, 0.62, d + 0.12, 0, wallTop - 0.6, 0, spec.accent, 0, 0, 0, base);
    b.wall.box(w + 0.24, 0.12, d + 0.24, 0, wallTop - 0.92, 0, shade(spec.trim, 1.04), 0, 0, 0, base);
    const signW = Math.min(6.4, w * 0.72);
    const legH = 2.2;
    for (const sx of [-1, 1] as const) {
      b.wall.box(0.16, legH + 2.4, 0.16, sx * signW * 0.4, pTop + pH + (legH + 2.4) / 2, -0.25, 0x3a3f3d, 0, 0, 0, base);
    }
    b.wall.box(signW, 2.35, 0.26, 0, pTop + pH + legH + 1.15, -0.25, shade(spec.wall, 0.78), 0, 0, 0, base);
    b.wall.box(signW - 0.22, 2.1, 0.06, 0, pTop + pH + legH + 1.15, -0.1, shade(spec.accent, 1.12), 0, 0, 0, base);
    lettering(b.wall, signW * 0.6, 0.42, 0, pTop + pH + legH + 1.15, 0.0, 0xf6eeda, base, rng);
    b.wall.box(0.12, 2.4, 0.12, 0, pTop + pH + 1.2, -d * 0.22, 0x8a8f8b, 0, 0, 0, base);
    b.wall.box(0.3, 0.16, 0.3, 0, pTop + pH + 2.4, -d * 0.22, 0xb8543f, 0, 0, 0, base);
  }

  roofGear(b, w, d, pTop + 0.02, spec, base, rng);

  // a little roof-edge stencil / building number
  if (rng() < 0.5) {
    b.wall.box(0.9, 0.36, 0.05, -w / 2 + 1.1, wallTop - 0.55, d / 2 + 0.04, shade(spec.accent, 1.05), 0, 0, 0, base);
    b.wall.box(0.72, 0.1, 0.02, -w / 2 + 1.1, wallTop - 0.55, d / 2 + 0.08, 0xf4ecd9, 0, 0, 0, base);
  }
}
