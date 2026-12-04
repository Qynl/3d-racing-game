/**
 * The streets of Kōlea Bay.
 *
 * Everything here is derived from `cityplan.ts`: asphalt rectangles, sidewalk bands,
 * kerb lines, crossings, parking bays. Nothing is hand-placed, so a marking can never
 * end up in a shopfront and a kerb can never cut through an intersection.
 *
 * Surface heights (relative to CITY_GROUND):
 *   asphalt  +0.02
 *   paint    +0.05
 *   sidewalk +0.15
 * `citySurfaceAt()` reports the walkable height so the player controller and the
 * vehicles stand on the paving rather than sinking into it.
 */
import * as THREE from 'three';
import {
  CITY_BOUNDS,
  CITY_GROUND,
  ROADS,
  SIDEWALK,
  isCity,
  onRoad,
  onSidewalk,
  type Road,
} from './cityplan';
import type { WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ heights */

const Y_ASPHALT = CITY_GROUND + 0.02;
const Y_WALK = CITY_GROUND + 0.15;
// Paint and decals sit only a few millimetres proud of the tarmac. Earlier values
// lifted the lines a full centimetre-plus, which read as floating strips at grazing
// angles from the chase camera.
const Y_OVER = CITY_GROUND + 0.026;
const Y_PAINT = CITY_GROUND + 0.032;
const Y_METAL = CITY_GROUND + 0.034;

/** Visual asphalt top. */
export const CITY_ROAD_SURFACE = Y_ASPHALT;

/**
 * Walkable surface height inside the city: sidewalks sit a kerb above the asphalt.
 * Returns -Infinity outside the platform so callers can simply take the max with the
 * terrain height.
 */
export function citySurfaceAt(x: number, z: number): number {
  if (!isCity(x, z)) return Number.NEGATIVE_INFINITY;
  if (onSidewalk(x, z)) return Y_WALK;
  if (onRoad(x, z)) return Y_ASPHALT;
  return CITY_GROUND;
}

/* ------------------------------------------------------------------ palette */

const COL = {
  asphalt: 0x575450,
  asphaltCool: 0x504d49,
  patchDark: 0x4b4845,
  patchLight: 0x605c56,
  tar: 0x3a3835,
  gutter: 0x494743,
  concrete: 0xcabda2,
  concreteAlt: 0xc1b498,
  joint: 0x9e937d,
  kerb: 0xd9cdb4,
  kerbShade: 0xb9ac92,
  paintWhite: 0xece6d4,
  paintYellow: 0xd8b451,
  tactile: 0xd0a24a,
  tactileDot: 0xb0802f,
  metal: 0x47453f,
  metalLight: 0x6a665d,
  drain: 0x2f2d29,
} as const;

/* ------------------------------------------------------------------ surface */

type Vec3 = [number, number, number];

/** Minimal triangle soup with vertex colours and computed face normals. */
class Surface {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: number): void {
    this.triRaw(a, b, c, color);
    this.triRaw(a, c, d, color);
  }

  tri(a: Vec3, b: Vec3, c: Vec3, color: number): void {
    this.triRaw(a, b, c, color);
  }

  private triRaw(a: Vec3, b: Vec3, c: Vec3, color: number): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len;
    ny /= len;
    nz /= len;

    this.pos.push(...a, ...b, ...c);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.col.push(...colr(color), ...colr(color), ...colr(color));
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  build(): THREE.BufferGeometry | null {
    if (this.pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const colorTmp = new THREE.Color();
const colorCache = new Map<number, [number, number, number]>();
function colr(hex: number): [number, number, number] {
  const hit = colorCache.get(hex);
  if (hit) return hit;
  colorTmp.setHex(hex);
  const out: [number, number, number] = [colorTmp.r, colorTmp.g, colorTmp.b];
  colorCache.set(hex, out);
  return out;
}

function tint(hex: number, amount: number): number {
  colorTmp.setHex(hex);
  colorTmp.offsetHSL(0, 0, amount);
  return colorTmp.getHex();
}

/* ---------------------------------------------------------------- geometry */

function slab(
  s: Surface,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  color: number,
): void {
  s.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], color);
}

/** Ground slab split into cells so vertex colour can breathe. */
function patchSlab(
  s: Surface,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  base: number,
  jitter: number,
  rng: () => number,
  cell = 7,
): void {
  const nx = Math.max(1, Math.round((x1 - x0) / cell));
  const nz = Math.max(1, Math.round((z1 - z0) / cell));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const ax = x0 + ((x1 - x0) * i) / nx;
      const bx = x0 + ((x1 - x0) * (i + 1)) / nx;
      const az = z0 + ((z1 - z0) * j) / nz;
      const bz = z0 + ((z1 - z0) * (j + 1)) / nz;
      slab(s, ax, az, bx, bz, y, tint(base, (rng() * 2 - 1) * jitter));
    }
  }
}

function rotQuad(
  s: Surface,
  cx: number,
  cz: number,
  len: number,
  wid: number,
  angle: number,
  y: number,
  color: number,
): void {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const hl = len / 2;
  const hw = wid / 2;
  const p = (lx: number, lz: number): Vec3 => [cx + lx * ca - lz * sa, y, cz + lx * sa + lz * ca];
  s.quad(p(-hl, -hw), p(-hl, hw), p(hl, hw), p(hl, -hw), color);
}

function circle(
  s: Surface,
  cx: number,
  cz: number,
  radius: number,
  y: number,
  color: number,
  segments = 10,
  rot = 0,
): void {
  const center: Vec3 = [cx, y, cz];
  for (let i = 0; i < segments; i++) {
    const a0 = rot + (i / segments) * Math.PI * 2;
    const a1 = rot + ((i + 1) / segments) * Math.PI * 2;
    s.tri(
      center,
      [cx + Math.cos(a1) * radius, y, cz + Math.sin(a1) * radius],
      [cx + Math.cos(a0) * radius, y, cz + Math.sin(a0) * radius],
      color,
    );
  }
}

/* ------------------------------------------------------------- run clipping */

interface Span {
  a: number;
  b: number;
}

function subtract(from: number, to: number, blocks: Span[]): Span[] {
  const inside = blocks
    .filter((b) => b.b > from && b.a < to)
    .map((b) => ({ a: Math.max(from, b.a), b: Math.min(to, b.b) }))
    .sort((p, q) => p.a - q.a);
  const out: Span[] = [];
  let cursor = from;
  for (const b of inside) {
    if (b.a > cursor) out.push({ a: cursor, b: b.a });
    cursor = Math.max(cursor, b.b);
    if (cursor >= to) break;
  }
  if (cursor < to) out.push({ a: cursor, b: to });
  return out.filter((s) => s.b - s.a > 0.12);
}

/* -------------------------------------------------------------------- grid */

const EW = ROADS.filter((r) => r.axis === 'x').sort((a, b) => a.center - b.center);
const NS = ROADS.filter((r) => r.axis === 'z').sort((a, b) => a.center - b.center);

interface Crossing {
  ew: Road;
  ns: Road;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const CROSSINGS: Crossing[] = [];
for (const ew of EW) {
  for (const ns of NS) {
    CROSSINGS.push({
      ew,
      ns,
      x0: ns.center - ns.width / 2,
      x1: ns.center + ns.width / 2,
      z0: ew.center - ew.width / 2,
      z1: ew.center + ew.width / 2,
    });
  }
}

const CROSS_X: Span[] = CROSSINGS.map((c) => ({ a: c.x0, b: c.x1 }));
const CROSS_Z: Span[] = CROSSINGS.map((c) => ({ a: c.z0, b: c.z1 }));

/** Expanded blocks so dashes stop short of the crosswalk apron. */
const X_BLOCKS: Span[] = CROSSINGS.map((c) => ({ a: c.x0 - 3.6, b: c.x1 + 3.6 }));
const Z_BLOCKS: Span[] = CROSSINGS.map((c) => ({ a: c.z0 - 3.6, b: c.z1 + 3.6 }));

/* ------------------------------------------------------------------- paint */

function dashedRunX(
  paint: Surface,
  x0: number,
  x1: number,
  z: number,
  width: number,
  dash: number,
  gap: number,
  color: number,
): void {
  for (const run of subtract(x0, x1, X_BLOCKS)) {
    for (let x = run.a + gap * 0.5; x < run.b - dash; x += dash + gap) {
      slab(paint, x, z - width / 2, x + dash, z + width / 2, Y_PAINT, color);
    }
  }
}

function dashedRunZ(
  paint: Surface,
  z0: number,
  z1: number,
  x: number,
  width: number,
  dash: number,
  gap: number,
  color: number,
): void {
  for (const run of subtract(z0, z1, Z_BLOCKS)) {
    for (let z = run.a + gap * 0.5; z < run.b - dash; z += dash + gap) {
      slab(paint, x - width / 2, z, x + width / 2, z + dash, Y_PAINT, color);
    }
  }
}

function solidRunX(
  paint: Surface,
  x0: number,
  x1: number,
  z: number,
  width: number,
  color: number,
): void {
  for (const run of subtract(x0, x1, X_BLOCKS)) {
    slab(paint, run.a, z - width / 2, run.b, z + width / 2, Y_PAINT, color);
  }
}

function solidRunZ(
  paint: Surface,
  z0: number,
  z1: number,
  x: number,
  width: number,
  color: number,
): void {
  for (const run of subtract(z0, z1, Z_BLOCKS)) {
    slab(paint, x - width / 2, run.a, x + width / 2, run.b, Y_PAINT, color);
  }
}

function arrowX(paint: Surface, x: number, z: number, dir: 1 | -1): void {
  const tail = x;
  const head = x + dir * 2.1;
  const tip = x + dir * 3.0;
  slab(paint, Math.min(tail, head), z - 0.16, Math.max(tail, head), z + 0.16, Y_PAINT, COL.paintWhite);
  paint.tri(
    [tip, Y_PAINT, z],
    [head, Y_PAINT, z - 0.52],
    [head, Y_PAINT, z + 0.52],
    COL.paintWhite,
  );
}

function arrowZ(paint: Surface, x: number, z: number, dir: 1 | -1): void {
  const head = z + dir * 2.1;
  const tip = z + dir * 3.0;
  slab(paint, x - 0.16, Math.min(z, head), x + 0.16, Math.max(z, head), Y_PAINT, COL.paintWhite);
  paint.tri(
    [x, Y_PAINT, tip],
    [x - 0.52, Y_PAINT, head],
    [x + 0.52, Y_PAINT, head],
    COL.paintWhite,
  );
}

/* ------------------------------------------------------------------ module */

export function buildCityRoads(ctx: WorldContext): WorldModule {
  const rng = ctx.rng;
  const asphalt = new Surface();
  const paint = new Surface();
  const concrete = new Surface();
  const metal = new Surface();

  /* ----------------------------------------------------------- asphalt base */

  for (const road of EW) {
    patchSlab(
      asphalt,
      road.from,
      road.center - road.width / 2,
      road.to,
      road.center + road.width / 2,
      Y_ASPHALT,
      COL.asphalt,
      0.022,
      rng,
      8,
    );
  }

  // North–south roads are split between the east–west carriageways so two asphalt
  // quads never sit on top of each other and shimmer.
  for (const road of NS) {
    const cuts: number[] = [road.from];
    for (const ew of EW) cuts.push(ew.center - ew.width / 2, ew.center + ew.width / 2);
    cuts.push(road.to);
    for (let i = 0; i < cuts.length; i += 2) {
      const a = Math.max(road.from, cuts[i]);
      const b = Math.min(road.to, cuts[i + 1] ?? road.to);
      if (b - a < 0.5) continue;
      patchSlab(
        asphalt,
        road.center - road.width / 2,
        a,
        road.center + road.width / 2,
        b,
        Y_ASPHALT,
        COL.asphaltCool,
        0.026,
        rng,
        8,
      );
    }
  }

  /* -------------------------------------------------- gutters + kerb faces */

  for (const road of EW) {
    const blocks = NS.map((ns) => ({ a: ns.center - ns.width / 2, b: ns.center + ns.width / 2 }));
    for (const side of [-1, 1] as const) {
      const edge = road.center + side * road.width / 2;
      for (const run of subtract(road.from, road.to, blocks)) {
        slab(
          asphalt,
          run.a,
          edge - side * 0.42,
          run.b,
          edge,
          Y_OVER,
          tint(COL.gutter, (rng() - 0.5) * 0.02),
        );
        // granite kerb face
        const y0 = Y_ASPHALT;
        const y1 = Y_WALK;
        const z = edge;
        const p = (x: number, y: number): Vec3 => [x, y, z];
        concrete.quad(p(run.a, y0), p(run.b, y0), p(run.b, y1), p(run.a, y1), COL.kerb);
        // thin shadow line under the kerb
        slab(asphalt, run.a, edge - side * 0.06, run.b, edge, Y_OVER + 0.004, COL.kerbShade);
      }
    }
  }

  for (const road of NS) {
    const blocks = EW.map((ew) => ({ a: ew.center - ew.width / 2, b: ew.center + ew.width / 2 }));
    for (const side of [-1, 1] as const) {
      const edge = road.center + side * road.width / 2;
      for (const run of subtract(road.from, road.to, blocks)) {
        slab(
          asphalt,
          edge - side * 0.42,
          run.a,
          edge,
          run.b,
          Y_OVER,
          tint(COL.gutter, (rng() - 0.5) * 0.02),
        );
        const p = (z: number, y: number): Vec3 => [edge, y, z];
        concrete.quad(p(run.a, Y_ASPHALT), p(run.b, Y_ASPHALT), p(run.b, Y_WALK), p(run.a, Y_WALK), COL.kerb);
        slab(asphalt, edge - side * 0.06, run.a, edge, run.b, Y_OVER + 0.004, COL.kerbShade);
      }
    }
  }

  /* --------------------------------------------------------------- sidewalks */

  const walkTile = (x0: number, z0: number, x1: number, z1: number): void => {
    patchSlab(concrete, x0, z0, x1, z1, Y_WALK, COL.concrete, 0.016, rng, 2.4);
    // expansion joints, one direction alternating for a laid-slab look
    for (let x = x0 + 1.6; x < x1 - 0.2; x += 2.4) {
      slab(concrete, x, z0, x + 0.045, z1, Y_WALK + 0.003, COL.joint);
    }
    for (let z = z0 + 2.4; z < z1 - 0.2; z += 4.8) {
      slab(concrete, x0, z, x1, z + 0.045, Y_WALK + 0.003, COL.joint);
    }
  };

  // East–west sidewalks stop at the far edge of each cross-street sidewalk, so the
  // corner paving comes from the north–south walk and nothing overlaps.
  for (const road of EW) {
    const blocks = NS.map((ns) => ({
      a: ns.center - ns.width / 2 - SIDEWALK,
      b: ns.center + ns.width / 2 + SIDEWALK,
    }));
    for (const side of [-1, 1] as const) {
      const z0 = road.center + side * road.width / 2;
      const z1 = road.center + side * (road.width / 2 + SIDEWALK);
      for (const run of subtract(road.from, road.to, blocks)) {
        walkTile(run.a, Math.min(z0, z1), run.b, Math.max(z0, z1));
      }
    }
  }

  for (const road of NS) {
    const blocks = EW.map((ew) => ({ a: ew.center - ew.width / 2, b: ew.center + ew.width / 2 }));
    for (const side of [-1, 1] as const) {
      const x0 = road.center + side * road.width / 2;
      const x1 = road.center + side * (road.width / 2 + SIDEWALK);
      for (const run of subtract(road.from, road.to, blocks)) {
        walkTile(Math.min(x0, x1), run.a, Math.max(x0, x1), run.b);
      }
    }
  }

  /* ------------------------------------------------------------ centre lines */

  for (const road of EW) {
    const zc = road.center;
    if (road.kind === 'ocean' || road.kind === 'main' || road.kind === 'avenue') {
      solidRunX(paint, road.from, road.to, zc - 0.14, 0.12, COL.paintYellow);
      solidRunX(paint, road.from, road.to, zc + 0.14, 0.12, COL.paintYellow);
    } else {
      dashedRunX(paint, road.from, road.to, zc, 0.13, 3.0, 5.6, COL.paintWhite);
    }
  }

  for (const road of NS) {
    dashedRunZ(paint, road.from, road.to, road.center, 0.13, 3.0, 5.6, COL.paintWhite);
  }

  /* ------------------------------------------------------------ edge / bays */

  for (const road of EW) {
    if (!road.parking) continue;
    const inset = road.width / 2 - 2.45;
    for (const side of [-1, 1] as const) {
      // parking-lane boundary
      for (const run of subtract(road.from, road.to, X_BLOCKS)) {
        slab(
          paint,
          run.a,
          road.center + side * inset - 0.05,
          run.b,
          road.center + side * inset + 0.05,
          Y_PAINT,
          COL.paintWhite,
        );
      }
      // bay ticks, matching the 7.6 m spacing the parked-car plan uses
      for (let x = road.from + 6; x < road.to - 6; x += 7.6) {
        if (CROSSINGS.some((c) => x > c.x0 - 7 && x < c.x1 + 7)) continue;
        const zNear = road.center + side * (road.width / 2 - 2.5);
        const zFar = road.center + side * (road.width / 2 - 0.25);
        slab(paint, x - 0.05, Math.min(zNear, zFar), x + 0.05, Math.max(zNear, zFar), Y_PAINT, COL.paintWhite);
      }
    }
  }

  for (const road of NS) {
    if (!road.parking) continue;
    const inset = road.width / 2 - 2.35;
    for (const side of [-1, 1] as const) {
      for (const run of subtract(road.from, road.to, Z_BLOCKS)) {
        slab(
          paint,
          road.center + side * inset - 0.05,
          run.a,
          road.center + side * inset + 0.05,
          run.b,
          Y_PAINT,
          COL.paintWhite,
        );
      }
      for (let z = road.from + 6; z < road.to - 6; z += 7.6) {
        if (CROSSINGS.some((c) => z > c.z0 - 7 && z < c.z1 + 7)) continue;
        const xNear = road.center + side * (road.width / 2 - 2.5);
        const xFar = road.center + side * (road.width / 2 - 0.25);
        slab(paint, Math.min(xNear, xFar), z - 0.05, Math.max(xNear, xFar), z + 0.05, Y_PAINT, COL.paintWhite);
      }
    }
  }

  /* -------------------------------------------------------------- crossings */

  for (const c of CROSSINGS) {
    // Zebra across the east–west carriageway, west and east legs.
    for (const side of [-1, 1] as const) {
      const edge = side < 0 ? c.x0 : c.x1;
      const bx0 = side < 0 ? edge - 3.0 : edge + 0.18;
      const bx1 = side < 0 ? edge - 0.18 : edge + 3.0;
      for (let z = c.z0 + 0.4; z < c.z1 - 0.5; z += 1.06) {
        slab(paint, bx0, z, bx1, z + 0.56, Y_PAINT, COL.paintWhite);
      }
      // kerb ramp down to the crossing
      const rampX = (bx0 + bx1) / 2;
      const kerbZ = side < 0 ? c.z0 : c.z1;
      const dir = side < 0 ? -1 : 1;
      concrete.quad(
        [rampX - 0.75, Y_WALK, kerbZ],
        [rampX + 0.75, Y_WALK, kerbZ],
        [rampX + 0.75, Y_ASPHALT + 0.002, kerbZ + dir * 0.95],
        [rampX - 0.75, Y_ASPHALT + 0.002, kerbZ + dir * 0.95],
        COL.concreteAlt,
      );
    }

    // Zebra across the north–south carriageway.
    for (const side of [-1, 1] as const) {
      const edge = side < 0 ? c.z0 : c.z1;
      const bz0 = side < 0 ? edge - 3.0 : edge + 0.18;
      const bz1 = side < 0 ? edge - 0.18 : edge + 3.0;
      for (let x = c.x0 + 0.4; x < c.x1 - 0.5; x += 1.06) {
        slab(paint, x, bz0, x + 0.56, bz1, Y_PAINT, COL.paintWhite);
      }
      const rampZ = (bz0 + bz1) / 2;
      const kerbX = side < 0 ? c.x0 : c.x1;
      const dir = side < 0 ? -1 : 1;
      concrete.quad(
        [kerbX, Y_WALK, rampZ - 0.75],
        [kerbX + dir * 0.95, Y_ASPHALT + 0.002, rampZ - 0.75],
        [kerbX + dir * 0.95, Y_ASPHALT + 0.002, rampZ + 0.75],
        [kerbX, Y_WALK, rampZ + 0.75],
        COL.concreteAlt,
      );
    }

    // Stop bars, one per approach.
    slab(paint, c.x0 - 3.55, c.ew.center + 0.15, c.x0 - 3.16, c.z1 - 0.25, Y_PAINT, COL.paintWhite);
    slab(paint, c.x1 + 3.16, c.z0 + 0.25, c.x1 + 3.55, c.ew.center - 0.15, Y_PAINT, COL.paintWhite);
    slab(paint, c.x0 + 0.25, c.z0 - 3.55, c.ns.center - 0.15, c.z0 - 3.16, Y_PAINT, COL.paintWhite);
    slab(paint, c.ns.center + 0.15, c.z1 + 3.16, c.x1 - 0.25, c.z1 + 3.55, Y_PAINT, COL.paintWhite);

    // Tactile pads at each corner, sitting on the north–south sidewalk.
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        const px = sx < 0 ? c.x0 - 1.55 : c.x1 + 1.55;
        const pz = sz < 0 ? c.z0 - 1.55 : c.z1 + 1.55;
        slab(paint, px - 0.62, pz - 0.62, px + 0.62, pz + 0.62, Y_WALK + 0.004, COL.tactile);
        for (let ix = -1; ix <= 1; ix++) {
          for (let iz = -1; iz <= 1; iz++) {
            slab(
              paint,
              px + ix * 0.34 - 0.07,
              pz + iz * 0.34 - 0.07,
              px + ix * 0.34 + 0.07,
              pz + iz * 0.34 + 0.07,
              Y_WALK + 0.006,
              COL.tactileDot,
            );
          }
        }
      }
    }
  }

  // Lane arrows on every approach, in the right-hand lane, set back far enough that
  // the tip stops short of the crosswalk piano keys.
  for (const c of CROSSINGS) {
    const qx = c.ew.width / 4;
    const qz = c.ns.width / 4;
    arrowX(paint, c.x0 - 8.4, c.ew.center + qx, 1);
    arrowX(paint, c.x1 + 8.4, c.ew.center - qx, -1);
    arrowZ(paint, c.ns.center - qz, c.z0 - 8.4, 1);
    arrowZ(paint, c.ns.center + qz, c.z1 + 8.4, -1);
  }

  /* ------------------------------------------------------- asphalt character */

  // Tyre-polished wheel tracks down each traffic lane.
  for (const road of EW) {
    for (const side of [-1, 1] as const) {
      for (const run of subtract(road.from, road.to, X_BLOCKS)) {
        const z = road.center + side * (road.width / 4);
        slab(asphalt, run.a, z - 0.42, run.b, z + 0.42, Y_OVER + 0.002, COL.asphaltCool);
      }
    }
  }
  for (const road of NS) {
    for (const side of [-1, 1] as const) {
      for (const run of subtract(road.from, road.to, Z_BLOCKS)) {
        const x = road.center + side * (road.width / 4);
        slab(asphalt, x - 0.42, run.a, x + 0.42, run.b, Y_OVER + 0.002, COL.asphaltCool);
      }
    }
  }

  // Tar seams, utility patches and repairs — the things that stop tarmac reading
  // like a plastic sheet.
  let tries = 0;
  let seams = 0;
  const X0 = CITY_BOUNDS.x0;
  const XW = CITY_BOUNDS.x1 - CITY_BOUNDS.x0;
  const Z0 = CITY_BOUNDS.z0;
  const ZW = CITY_BOUNDS.z1 - CITY_BOUNDS.z0;
  while (seams < 130 && tries < 1400) {
    tries++;
    const x = X0 + 4 + rng() * (XW - 8);
    const z = Z0 + 4 + rng() * (ZW - 8);
    if (!onRoad(x, z, -1.2)) continue;
    if (CROSSINGS.some((c) => x > c.x0 - 1 && x < c.x1 + 1 && z > c.z0 - 1 && z < c.z1 + 1)) continue;
    rotQuad(asphalt, x, z, 3 + rng() * 14, 0.07, rng() * Math.PI, Y_OVER + 0.004, COL.tar);
    seams++;
  }

  tries = 0;
  let patches = 0;
  while (patches < 46 && tries < 1100) {
    tries++;
    const x = X0 + 5 + rng() * (XW - 10);
    const z = Z0 + 5 + rng() * (ZW - 10);
    if (!onRoad(x, z, -2.4)) continue;
    const len = 2.4 + rng() * 6;
    const wid = 1.4 + rng() * 3.4;
    const color = rng() < 0.5 ? COL.patchDark : COL.patchLight;
    rotQuad(asphalt, x, z, len, wid, rng() * Math.PI, Y_OVER + 0.006, tint(color, (rng() - 0.5) * 0.02));
    patches++;
  }

  // Manholes and drains.
  tries = 0;
  let covers = 0;
  while (covers < 34 && tries < 900) {
    tries++;
    const x = X0 + 6 + rng() * (XW - 12);
    const z = Z0 + 6 + rng() * (ZW - 12);
    if (!onRoad(x, z, -0.9)) continue;
    if (CROSSINGS.some((c) => x > c.x0 - 2 && x < c.x1 + 2 && z > c.z0 - 2 && z < c.z1 + 2)) continue;
    circle(metal, x, z, 0.42, Y_METAL, COL.metal, 10, rng());
    circle(metal, x, z, 0.34, Y_METAL + 0.002, COL.metalLight, 10, rng());
    for (let i = 0; i < 4; i++) {
      rotQuad(metal, x, z, 0.52, 0.05, (i / 4) * Math.PI, Y_METAL + 0.004, COL.metal);
    }
    covers++;
  }

  for (const road of EW) {
    for (const side of [-1, 1] as const) {
      const z = road.center + side * (road.width / 2 - 0.32);
      for (let x = road.from + 12; x < road.to - 12; x += 23 + rng() * 9) {
        if (CROSSINGS.some((c) => x > c.x0 - 6 && x < c.x1 + 6)) continue;
        slab(metal, x - 0.45, z - 0.17, x + 0.45, z + 0.17, Y_OVER + 0.005, COL.drain);
        for (let i = 0; i < 4; i++) {
          slab(metal, x - 0.36 + i * 0.19, z - 0.1, x - 0.3 + i * 0.19, z + 0.1, Y_OVER + 0.008, COL.metal);
        }
      }
    }
  }

  /* ---------------------------------------------------------------- assemble */

  const materials: Record<string, THREE.Material> = {
    asphalt: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.97,
      metalness: 0,
      envMapIntensity: 0.25,
    }),
    paint: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.74,
      metalness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 0.3,
      // Paint and repair patches are only millimetres apart. The offset guarantees
      // the markings win the depth test on any GPU instead of shimmering.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -6,
    }),
    concrete: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.93,
      metalness: 0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.35,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.48,
      metalness: 0.62,
      envMapIntensity: 0.7,
    }),
  };

  const surfaces: Array<[string, Surface]> = [
    ['asphalt', asphalt],
    ['paint', paint],
    ['concrete', concrete],
    ['metal', metal],
  ];

  const group = new THREE.Group();
  group.name = 'city-roads';
  const meshes: THREE.Mesh[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  for (const [key, surface] of surfaces) {
    const geometry = surface.build();
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, materials[key]);
    mesh.name = `city-roads-${key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.push(mesh);
    geometries.push(geometry);
  }

  return {
    group,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of Object.values(materials)) m.dispose();
      meshes.length = 0;
    },
  };
}
