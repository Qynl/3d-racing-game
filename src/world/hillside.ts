/**
 * The hillside above Kōlea Bay: terraced cottages climbing the green slope, a
 * switchback lane, stone steps down to the village, a white clapboard church with a
 * steeple, and a timber water tower that give the town a silhouette from the beach.
 *
 * Everything is authored into the shared building Buckets, so the whole district is a
 * handful of draw calls and the same materials as the village below.
 */
import * as THREE from 'three';
import { mulberry32 } from '../engine/noise';
import type { Heightfield } from './heightfield';
import { isCity } from './cityplan';
import type { WorldContext, WorldModule } from './types';
import {
  Buckets,
  emitBuilding,
  TRIM,
  WALL_COLORS,
  ROOF_COLORS,
  ACCENT_COLORS,
  type BuildingSpec,
} from './buildings';

/* ------------------------------------------------------------------ palette */

const STONE = 0x9a9184;
const STONE_DARK = 0x7d7466;
const LANE_COLOR = 0x8b8174;
const LANE_EDGE = 0xa39887;
const TIMBER = 0x8a6a4a;
const TIMBER_DARK = 0x6c523a;
const GALV = 0x9aa3a2;
const WHITE_WALL = 0xf1ebdd;
const CHURCH_ROOF = 0x4f6157;

const CHURCH = { x: -104, z: -124 } as const;
const TOWER = { x: 96, z: -132 } as const;

interface Lot {
  x: number;
  z: number;
  rot: number;
  padY: number;
  minY: number;
  w: number;
  d: number;
  storeys: 1 | 2;
  wall: number;
  trim: number;
  roof: number;
  accent: number;
  roofType: BuildingSpec['roof'];
  veranda: boolean;
  awning: boolean;
}

/* --------------------------------------------------------------- terrain pad */

function samplePad(
  hf: Heightfield,
  x: number,
  z: number,
  w: number,
  d: number,
  rot: number,
): { padY: number; minY: number; maxY: number } {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  let min = Infinity;
  let max = -Infinity;
  const corners: Array<[number, number]> = [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
    [0, 0],
    [0, d / 2],
    [0, -d / 2],
  ];
  for (const [lx, lz] of corners) {
    const wx = x + lx * c + lz * s;
    const wz = z - lx * s + lz * c;
    const h = hf.heightAt(wx, wz);
    if (h < min) min = h;
    if (h > max) max = h;
  }
  return { padY: max + 0.12, minY: min, maxY: max };
}

function dist(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/* ------------------------------------------------------------------- layout */

// The hillside lane now stays behind the city: the flat platform owns everything from
// z = -26 south, so the old switchback that ran down Main Street is gone.
const LANE_PATH: Array<[number, number]> = [
  [-170, -104],
  [-132, -112],
  [-90, -106],
  [-48, -114],
  [-6, -108],
  [36, -116],
  [78, -110],
  [120, -118],
  [162, -108],
];

function laneDistance(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < LANE_PATH.length - 1; i++) {
    const [ax, az] = LANE_PATH[i];
    const [bx, bz] = LANE_PATH[i + 1];
    const vx = bx - ax;
    const vz = bz - az;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)),
    );
    const px = ax + vx * t;
    const pz = az + vz * t;
    best = Math.min(best, Math.hypot(x - px, z - pz));
  }
  return best;
}

function planLots(hf: Heightfield, rng: () => number): Lot[] {
  const lots: Lot[] = [];
  const wanted = 32;
  const minSpacing = 13.5;

  for (let attempt = 0; attempt < 4200 && lots.length < wanted; attempt++) {
    const x = -160 + rng() * 320;
    const z = -160 + rng() * 58;
    if (isCity(x, z)) continue;

    const h = hf.heightAt(x, z);
    if (h < 6.4 || h > 44) continue;
    if (hf.slopeAt(x, z) > 0.44) continue;
    if (dist({ x, z }, CHURCH) < 21) continue;
    if (dist({ x, z }, TOWER) < 17) continue;
    if (laneDistance(x, z) < 6.5) continue;

    let tooClose = false;
    for (const lot of lots) {
      if (dist({ x, z }, lot) < minSpacing) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const storeys: 1 | 2 = rng() < 0.3 ? 2 : 1;
    const w = 6.6 + rng() * 4.2;
    const d = 5.6 + rng() * 2.8;
    const rot = (rng() - 0.5) * 0.55;
    const pad = samplePad(hf, x, z, w, d, rot);

    lots.push({
      x,
      z,
      rot,
      padY: pad.padY,
      minY: pad.minY,
      w,
      d,
      storeys,
      wall: WALL_COLORS[Math.floor(rng() * WALL_COLORS.length)],
      trim: rng() < 0.72 ? TRIM : 0xe3d7bf,
      roof: ROOF_COLORS[Math.floor(rng() * ROOF_COLORS.length)],
      accent: ACCENT_COLORS[Math.floor(rng() * ACCENT_COLORS.length)],
      roofType: rng() < 0.58 ? 'gable' : rng() < 0.6 ? 'hip' : 'shed',
      veranda: rng() < 0.58,
      awning: false,
    });
  }

  return lots;
}

/* ------------------------------------------------------------------ the lane */

function emitLane(b: Buckets, hf: Heightfield, rng: () => number): void {
  const half = 1.45;

  for (let i = 0; i < LANE_PATH.length - 1; i++) {
    const [ax, az] = LANE_PATH[i];
    const [bx, bz] = LANE_PATH[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    const steps = Math.max(2, Math.ceil(len / 2.2));
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const x0 = ax + dx * t0;
      const z0 = az + dz * t0;
      const x1 = ax + dx * t1;
      const z1 = az + dz * t1;

      const a = new THREE.Vector3(x0 + nx * half, hf.heightAt(x0 + nx * half, z0 + nz * half) + 0.05, z0 + nz * half);
      const bb = new THREE.Vector3(x1 + nx * half, hf.heightAt(x1 + nx * half, z1 + nz * half) + 0.05, z1 + nz * half);
      const c = new THREE.Vector3(x1 - nx * half, hf.heightAt(x1 - nx * half, z1 - nz * half) + 0.05, z1 - nz * half);
      const d = new THREE.Vector3(x0 - nx * half, hf.heightAt(x0 - nx * half, z0 - nz * half) + 0.05, z0 - nz * half);
      const shade = 0.94 + rng() * 0.1;
      b.ground.quad(a, bb, c, d, tint(LANE_COLOR, shade), undefined, true);

      // gravel shoulders
      for (const side of [-1, 1]) {
        const e0 = new THREE.Vector3(
          x0 + nx * half * side,
          hf.heightAt(x0 + nx * half * side, z0 + nz * half * side) + 0.035,
          z0 + nz * half * side,
        );
        const e1 = new THREE.Vector3(
          x1 + nx * half * side,
          hf.heightAt(x1 + nx * half * side, z1 + nz * half * side) + 0.035,
          z1 + nz * half * side,
        );
        const o0 = new THREE.Vector3(
          x0 + nx * (half + 0.5) * side,
          hf.heightAt(x0 + nx * (half + 0.5) * side, z0 + nz * (half + 0.5) * side) + 0.03,
          z0 + nz * (half + 0.5) * side,
        );
        const o1 = new THREE.Vector3(
          x1 + nx * (half + 0.5) * side,
          hf.heightAt(x1 + nx * (half + 0.5) * side, z1 + nz * (half + 0.5) * side) + 0.03,
          z1 + nz * (half + 0.5) * side,
        );
        b.ground.quad(e0, e1, o1, o0, LANE_EDGE, undefined, true);
      }
    }
  }

  // low stone wall on the outside of the steepest bends
  for (let i = 1; i < LANE_PATH.length - 1; i++) {
    const [x, z] = LANE_PATH[i];
    const h = hf.heightAt(x, z);
    if (hf.slopeAt(x, z) < 0.2) continue;
    b.wall.box(1.8, 0.55, 0.42, x, h + 0.28, z, STONE, 0, 0, 0);
    b.wall.box(1.9, 0.09, 0.5, x, h + 0.58, z, STONE_DARK, 0, 0, 0);
  }
}

function tint(hex: number, k: number): number {
  return new THREE.Color(hex)
    .multiplyScalar(k)
    .getHex();
}

/* ------------------------------------------------------------------- stairs */

function emitStairs(b: Buckets, hf: Heightfield, x: number, zTop: number, zBottom: number): void {
  const steps = Math.max(4, Math.ceil(Math.abs(zBottom - zTop) / 0.62));
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const z = THREE.MathUtils.lerp(zTop, zBottom, t);
    const y = hf.heightAt(x, z);
    b.wall.box(2.3, 0.3, 0.72, x, y + 0.02, z, STONE, 0, 0, 0);
    b.wall.box(2.36, 0.07, 0.78, x, y + 0.2, z, STONE_DARK, 0, 0, 0);
    for (const side of [-1, 1]) {
      b.wall.box(0.18, 0.5, 0.78, x + side * 1.22, y + 0.28, z, STONE, 0, 0, 0);
    }
  }
}

/* -------------------------------------------------------------------- houses */

function emitLot(b: Buckets, hf: Heightfield, lot: Lot, rng: () => number): void {
  const base = new THREE.Matrix4().makeRotationY(lot.rot).setPosition(lot.x, lot.padY, lot.z);

  // levelled pad with a stone edge; the hillside is cut on the uphill side
  const retain = Math.min(2.6, Math.max(0, lot.padY - lot.minY));
  b.ground.box(lot.w + 2.0, 0.08, lot.d + 2.0, 0, 0.01, 0, 0x8f8676, 0, 0, 0, base);

  if (retain > 0.18) {
    b.wall.box(lot.w + 2.1, retain + 0.15, 0.62, 0, -retain / 2, lot.d / 2 + 0.9, STONE, 0, 0, 0, base);
    b.wall.box(lot.w + 2.2, 0.1, 0.72, 0, 0.1, lot.d / 2 + 0.9, STONE_DARK, 0, 0, 0, base);
    // wing walls on the corners where the drop is deeper
    for (const side of [-1, 1]) {
      b.wall.box(0.62, retain + 0.12, lot.d * 0.5, side * (lot.w / 2 + 0.95), -retain / 2, lot.d * 0.2, STONE, 0, 0, 0, base);
    }
    // a short flight of steps up to the veranda
    b.wall.box(1.9, 0.16, 0.5, (rng() < 0.5 ? -1 : 1) * lot.w * 0.22, 0.02, lot.d / 2 + 1.5, STONE, 0, 0, 0, base);
    b.wall.box(1.9, 0.16, 0.5, (rng() < 0.5 ? -1 : 1) * lot.w * 0.22, 0.18, lot.d / 2 + 1.95, STONE, 0, 0, 0, base);
  }

  const spec: BuildingSpec = {
    width: lot.w,
    depth: lot.d,
    storeys: lot.storeys,
    wall: lot.wall,
    trim: lot.trim,
    roofColor: lot.roof,
    accent: lot.accent,
    roof: lot.roofType,
    veranda: lot.veranda,
    awning: lot.awning,
    sign: false,
    foundation: 1.35,
    civic: false,
  };
  emitBuilding(b, spec, base, rng);

  const frontY = lot.padY;

  // hedge along one side of the yard
  for (let i = 0; i < 5; i++) {
    const lx = -lot.w / 2 - 0.9 + (i % 3) * 0.46;
    const lz = -lot.d / 2 + 0.6 + i * 0.55;
    const wx = lot.x + lx * Math.cos(lot.rot) + lz * Math.sin(lot.rot);
    const wz = lot.z - lx * Math.sin(lot.rot) + lz * Math.cos(lot.rot);
    b.wall.box(0.5, 0.72 + rng() * 0.18, 0.62, wx, frontY + 0.36, wz, 0x4c7440, 0, lot.rot, 0);
    b.wall.box(0.58, 0.1, 0.7, wx, frontY + 0.76, wz, 0x5d8a4a, 0, lot.rot, 0);
  }

  // mailbox by the lane
  {
    const lx = lot.w / 2 + 1.5;
    const lz = lot.d / 2 + 1.5;
    const wx = lot.x + lx * Math.cos(lot.rot) + lz * Math.sin(lot.rot);
    const wz = lot.z - lx * Math.sin(lot.rot) + lz * Math.cos(lot.rot);
    b.wall.box(0.09, 1.0, 0.09, wx, frontY + 0.5, wz, TIMBER_DARK, 0, 0, 0);
    b.wall.box(0.34, 0.24, 0.5, wx, frontY + 1.05, wz, rng() < 0.5 ? 0x2f5f66 : 0x8a4a3c, 0, lot.rot, 0);
  }

  // washing line across the yard
  if (rng() < 0.55) {
    const lx0 = -lot.w / 2 - 0.6;
    const lx1 = lot.w / 2 + 1.2;
    const lz = -lot.d / 2 - 1.6;
    const c = Math.cos(lot.rot);
    const s = Math.sin(lot.rot);
    const p0 = { x: lot.x + lx0 * c + lz * s, z: lot.z - lx0 * s + lz * c };
    const p1 = { x: lot.x + lx1 * c + lz * s, z: lot.z - lx1 * s + lz * c };
    for (const p of [p0, p1]) {
      b.wall.box(0.08, 2.2, 0.08, p.x, hf.heightAt(p.x, p.z) + 1.1, p.z, TIMBER, 0, 0, 0);
    }
    const lineY = Math.min(hf.heightAt(p0.x, p0.z), hf.heightAt(p1.x, p1.z)) + 2.1;
    const cloth = [0xf1ead9, 0xe2c9a5, 0x9fc0bd, 0xd8a79a];
    for (let i = 0; i < 4; i++) {
      const t = 0.2 + i * 0.2;
      const x = THREE.MathUtils.lerp(p0.x, p1.x, t);
      const z = THREE.MathUtils.lerp(p0.z, p1.z, t);
      const a = new THREE.Vector3(x - 0.35, lineY, z);
      const bb = new THREE.Vector3(x + 0.35, lineY, z);
      const cc = new THREE.Vector3(x + 0.3, lineY - 0.75, z);
      const dd = new THREE.Vector3(x - 0.3, lineY - 0.75, z);
      b.cloth.quad(a, bb, cc, dd, cloth[i % cloth.length], undefined, true);
    }
  }

  // corrugated water tank on a stand behind the house
  if (rng() < 0.5) {
    const lx = -lot.w / 2 - 1.6;
    const lz = -lot.d / 2 - 0.8;
    const c = Math.cos(lot.rot);
    const s = Math.sin(lot.rot);
    const wx = lot.x + lx * c + lz * s;
    const wz = lot.z - lx * s + lz * c;
    const gy = hf.heightAt(wx, wz);
    for (let i = 0; i < 4; i++) {
      const ox = i % 2 === 0 ? -0.42 : 0.42;
      const oz = i < 2 ? -0.42 : 0.42;
      b.wall.box(0.09, 1.0, 0.09, wx + ox, gy + 0.5, wz + oz, TIMBER_DARK, 0, 0, 0);
    }
    b.wall.box(1.15, 0.1, 1.15, wx, gy + 1.0, wz, TIMBER_DARK, 0, 0, 0);
    b.wall.box(0.98, 0.9, 0.98, wx, gy + 1.5, wz, GALV, 0, 0, 0);
    b.wall.box(1.04, 0.07, 1.04, wx, gy + 1.75, wz, 0x7f8785, 0, 0, 0);
    b.wall.box(1.04, 0.07, 1.04, wx, gy + 1.28, wz, 0x7f8785, 0, 0, 0);
  }
}

/* ------------------------------------------------------------------- church */

function emitChurch(b: Buckets, hf: Heightfield): void {
  const y = hf.heightAt(CHURCH.x, CHURCH.z);
  const base = new THREE.Matrix4().setPosition(CHURCH.x, y, CHURCH.z);
  const wallH = 5.6;
  const depth = 15;
  const width = 8.6;
  const frontZ = depth / 2;

  // stone plinth and nave
  b.wall.box(width + 0.6, 0.7, depth + 0.6, 0, 0.35, 0, STONE, 0, 0, 0, base);
  b.wall.box(width, wallH, depth, 0, wallH / 2 + 0.4, 0, WHITE_WALL, 0, 0, 0, base);

  // corner boards and clapboard shadow lines
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.wall.box(0.18, wallH + 0.1, 0.18, sx * (width / 2), wallH / 2 + 0.4, sz * (depth / 2), TRIM, 0, 0, 0, base);
    }
  }
  const joint = tint(WHITE_WALL, 0.9);
  for (let i = 1; i < 12; i++) {
    b.wall.box(width - 0.1, 0.025, 0.03, 0, 0.5 + i * 0.44, depth / 2 + 0.012, joint, 0, 0, 0, base);
    b.wall.box(width - 0.1, 0.025, 0.03, 0, 0.5 + i * 0.44, -depth / 2 - 0.012, joint, 0, 0, 0, base);
  }

  // gable roof, ridge running along Z
  const halfW = width / 2 + 0.55;
  const eaveY = wallH + 0.4;
  const rise = 2.6;
  const ridgeY = eaveY + rise;
  const angle = Math.atan2(rise, halfW);
  const slopeLen = Math.hypot(halfW, rise);
  for (const s of [-1, 1]) {
    b.roof.box(slopeLen, 0.16, depth + 1.2, (s * halfW) / 2, (ridgeY + eaveY) / 2, 0, CHURCH_ROOF, 0, 0, -s * angle, base);
    b.wall.box(width + 1.3, 0.16, 0.12, 0, eaveY - 0.02, (s * (depth + 1.1)) / 2, TRIM, 0, 0, 0, base);
  }
  b.roof.box(slopeLen * 2 + 0.1, 0.14, 0.34, 0, ridgeY + 0.03, 0, tint(CHURCH_ROOF, 0.85), 0, 0, 0, base);
  for (const sz of [-1, 1]) {
    const a = new THREE.Vector3(-width / 2, eaveY, sz * depth / 2);
    const bb = new THREE.Vector3(width / 2, eaveY, sz * depth / 2);
    const c = new THREE.Vector3(0, ridgeY, sz * depth / 2);
    b.wall.tri(a, bb, c, WHITE_WALL, base);
  }

  // tower and steeple at the front
  const towerY = eaveY;
  b.wall.box(4.8, 9.2, 4.8, 0, towerY + 4.6 - 2.2, frontZ + 0.4, WHITE_WALL, 0, 0, 0, base);
  b.wall.box(5.0, 0.2, 5.0, 0, towerY + 7.1, frontZ + 0.4, TRIM, 0, 0, 0, base);
  // belfry openings
  for (const [ox, oz, ry] of [
    [0, 2.45, 0],
    [0, -2.45, 0],
    [2.45, 0, Math.PI / 2],
    [-2.45, 0, Math.PI / 2],
  ] as Array<[number, number, number]>) {
    const m = new THREE.Matrix4().makeRotationY(ry).setPosition(ox, towerY + 8.3, frontZ + 0.4 + oz);
    m.premultiply(base);
    b.glass.box(1.5, 2.1, 0.08, 0, 0, 0, 0x2a3438, 0, 0, 0, m);
    for (let i = 0; i < 5; i++) {
      b.wall.box(1.6, 0.09, 0.14, 0, -0.8 + i * 0.4, 0.06, TRIM, 0.5, 0, 0, m);
    }
  }
  // lantern roof + spire
  b.wall.box(5.4, 0.26, 5.4, 0, towerY + 9.4, frontZ + 0.4, STONE_DARK, 0, 0, 0, base);
  const apexY = towerY + 16.4;
  const hw = 2.7;
  const corners: Array<[number, number]> = [
    [-hw, -hw],
    [hw, -hw],
    [hw, hw],
    [-hw, hw],
  ];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i];
    const [bx, bz] = corners[(i + 1) % 4];
    const a = new THREE.Vector3(ax, towerY + 9.55, frontZ + 0.4 + az);
    const bb = new THREE.Vector3(bx, towerY + 9.55, frontZ + 0.4 + bz);
    const c = new THREE.Vector3(0, apexY, frontZ + 0.4);
    b.roof.tri(a, bb, c, CHURCH_ROOF, base);
  }
  // cross
  b.wall.box(0.12, 1.5, 0.12, 0, apexY + 0.6, frontZ + 0.4, TRIM, 0, 0, 0, base);
  b.wall.box(0.8, 0.12, 0.12, 0, apexY + 0.9, frontZ + 0.4, TRIM, 0, 0, 0, base);

  // arched windows down both sides
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = -depth / 2 + 2.6 + i * 2.9;
      const m = new THREE.Matrix4().makeRotationY(sx * Math.PI * 0.5).setPosition(sx * (width / 2 + 0.02), 2.6, z);
      m.premultiply(base);
      b.glass.box(0.95, 2.1, 0.07, 0, 0, 0, 0x27383c, 0, 0, 0, m);
      b.wall.box(1.15, 0.12, 0.16, 0, 1.1, 0.03, TRIM, 0, 0, 0, m);
      b.wall.box(1.15, 0.12, 0.16, 0, -1.1, 0.03, TRIM, 0, 0, 0, m);
      b.wall.box(0.12, 2.3, 0.16, -0.52, 0, 0.03, TRIM, 0, 0, 0, m);
      b.wall.box(0.12, 2.3, 0.16, 0.52, 0, 0.03, TRIM, 0, 0, 0, m);
      b.wall.box(0.1, 2.1, 0.1, 0, 0, 0.04, TRIM, 0, 0, 0, m);
      const a = new THREE.Vector3(-0.57, 1.26, 0.03);
      const bb = new THREE.Vector3(0.57, 1.26, 0.03);
      const c = new THREE.Vector3(0, 1.82, 0.03);
      b.wall.tri(a, bb, c, TRIM, m);
    }
  }

  // double doors and porch
  b.wall.box(2.3, 2.9, 0.16, 0, 1.7, frontZ + 2.82, STONE_DARK, 0, 0, 0, base);
  b.wall.box(2.0, 2.6, 0.1, 0, 1.62, frontZ + 2.9, 0x5d4630, 0, 0, 0, base);
  b.wall.box(0.08, 2.4, 0.12, 0, 1.6, frontZ + 2.96, TRIM, 0, 0, 0, base);
  b.wall.box(4.4, 0.16, 2.2, 0, 0.28, frontZ + 3.9, STONE, 0, 0, 0, base);
  b.wall.box(3.9, 0.16, 0.4, 0, 0.12, frontZ + 4.7, STONE, 0, 0, 0, base);
  for (const sx of [-1, 1]) {
    b.wall.box(0.16, 3.0, 0.16, sx * 1.55, 1.75, frontZ + 3.9, TRIM, 0, 0, 0, base);
  }
  b.wall.box(3.4, 0.18, 1.9, 0, 3.35, frontZ + 3.85, CHURCH_ROOF, 0.12, 0, 0, base);

  // low stone wall around the churchyard
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const rx = 11.5;
    const rz = 13.5;
    const x = Math.cos(a) * rx;
    const z = Math.sin(a) * rz;
    b.wall.box(2.1, 0.58, 0.42, x, hf.heightAt(CHURCH.x + x, CHURCH.z + z) + 0.28, z, STONE, 0, -a + Math.PI / 2, 0);
  }

  ctxCollider(CHURCH.x, CHURCH.z, 5.6, 9.0, 0);
}

/* --------------------------------------------------------------- water tower */

function emitWaterTower(b: Buckets, hf: Heightfield): void {
  const y = hf.heightAt(TOWER.x, TOWER.z);
  const base = new THREE.Matrix4().setPosition(TOWER.x, y, TOWER.z);
  const legH = 9.2;
  const spread = 2.4;

  // stone footings
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.wall.box(1.1, 0.5, 1.1, sx * spread, 0.2, sz * spread, STONE, 0, 0, 0, base);
    }
  }
  // splayed legs and cross bracing
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.wall.box(0.34, legH, 0.34, sx * spread * 0.86, legH / 2, sz * spread * 0.86, TIMBER, sx * 0.02, 0, sz * -0.02, base);
    }
  }
  for (let level = 1; level <= 3; level++) {
    const ly = level * 2.35;
    const s = spread * (0.9 + level * 0.012);
    for (const sz of [-1, 1]) {
      b.wall.box(s * 2, 0.16, 0.16, 0, ly, sz * s, TIMBER_DARK, 0, 0, 0, base);
    }
    for (const sx of [-1, 1]) {
      b.wall.box(0.16, 0.16, s * 2, sx * s, ly, 0, TIMBER_DARK, 0, 0, 0, base);
    }
    // diagonal braces
    for (const sz of [-1, 1]) {
      b.wall.box(Math.hypot(s * 2, 2.35) * 0.98, 0.1, 0.1, 0, ly - 1.15, sz * s, TIMBER, 0, 0, sz * 0.72, base);
    }
  }

  // tank: twelve-sided timber-stave prism
  const segs = 12;
  const radius = 3.1;
  const tankBottom = legH;
  const tankH = 4.4;
  const colors = [0x8f6b49, 0x97724f, 0x866242];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const p0 = new THREE.Vector3(Math.cos(a0) * radius, tankBottom, Math.sin(a0) * radius);
    const p1 = new THREE.Vector3(Math.cos(a1) * radius, tankBottom, Math.sin(a1) * radius);
    const p2 = new THREE.Vector3(Math.cos(a1) * radius, tankBottom + tankH, Math.sin(a1) * radius);
    const p3 = new THREE.Vector3(Math.cos(a0) * radius, tankBottom + tankH, Math.sin(a0) * radius);
    b.wall.quad(p0, p1, p2, p3, colors[i % colors.length], base, true);
  }
  // iron hoops
  for (let h = 1; h <= 3; h++) {
    const ly = tankBottom + (h / 4) * tankH;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const r = radius + 0.035;
      const p0 = new THREE.Vector3(Math.cos(a0) * r, ly - 0.055, Math.sin(a0) * r);
      const p1 = new THREE.Vector3(Math.cos(a1) * r, ly - 0.055, Math.sin(a1) * r);
      const p2 = new THREE.Vector3(Math.cos(a1) * r, ly + 0.055, Math.sin(a1) * r);
      const p3 = new THREE.Vector3(Math.cos(a0) * r, ly + 0.055, Math.sin(a0) * r);
      b.wall.quad(p0, p1, p2, p3, 0x5f5a4f, base, true);
    }
  }
  // conical roof
  const apex = new THREE.Vector3(0, tankBottom + tankH + 2.1, 0);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const p0 = new THREE.Vector3(Math.cos(a0) * (radius + 0.25), tankBottom + tankH, Math.sin(a0) * (radius + 0.25));
    const p1 = new THREE.Vector3(Math.cos(a1) * (radius + 0.25), tankBottom + tankH, Math.sin(a1) * (radius + 0.25));
    b.roof.tri(p0, p1, apex, 0x6d6255, base);
  }
  // platform ring and railing
  b.wall.box(radius * 2 + 0.5, 0.14, 0.3, 0, tankBottom - 0.09, radius + 0.15, TIMBER_DARK, 0, 0, 0, base);
  b.wall.box(radius * 2 + 0.5, 0.14, 0.3, 0, tankBottom - 0.09, -radius - 0.15, TIMBER_DARK, 0, 0, 0, base);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const px = Math.cos(a) * (radius + 0.22);
    const pz = Math.sin(a) * (radius + 0.22);
    b.wall.box(0.06, 0.9, 0.06, px, tankBottom + 0.3, pz, 0x6a6458, 0, 0, 0, base);
  }
  for (let ring = 0; ring < 2; ring++) {
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = ((i + 1) / 16) * Math.PI * 2;
      const r = radius + 0.22;
      const p0 = new THREE.Vector3(Math.cos(a0) * r, tankBottom + 0.35 + ring * 0.45, Math.sin(a0) * r);
      const p1 = new THREE.Vector3(Math.cos(a1) * r, tankBottom + 0.35 + ring * 0.45, Math.sin(a1) * r);
      const p2 = new THREE.Vector3(Math.cos(a1) * r, tankBottom + 0.4 + ring * 0.45, Math.sin(a1) * r);
      const p3 = new THREE.Vector3(Math.cos(a0) * r, tankBottom + 0.4 + ring * 0.45, Math.sin(a0) * r);
      b.wall.quad(p0, p1, p2, p3, 0x6a6458, base, true);
    }
  }

  // ladder up the south face
  for (const sx of [-0.34, 0.34]) {
    b.wall.box(0.07, legH + 1.0, 0.07, sx, (legH + 1.0) / 2, radius + 0.12, 0x6a6458, 0, 0, 0, base);
  }
  for (let i = 0; i < 18; i++) {
    b.wall.box(0.62, 0.05, 0.05, 0, 0.5 + i * 0.52, radius + 0.12, 0x6a6458, 0, 0, 0, base);
  }
  // outlet pipe
  b.wall.box(0.16, legH, 0.16, 1.9, legH / 2, 1.9, GALV, 0, 0, 0, base);
  b.wall.box(0.2, 0.1, 1.2, 1.9, 0.35, 1.4, GALV, 0, 0, 0, base);

  ctxCollider(TOWER.x, TOWER.z, 4.2, 4.2, 0);
}

/* -------------------------------------------------------------------- build */

const pendingColliders: Array<{ x: number; z: number; hx: number; hz: number; rot: number }> = [];

function ctxCollider(x: number, z: number, hx: number, hz: number, rot: number): void {
  pendingColliders.push({ x, z, hx, hz, rot });
}

export function buildHillside(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = mulberry32(0x51de51);
  pendingColliders.length = 0;

  const buckets = new Buckets();
  emitLane(buckets, hf, rng);

  // Stairs come down the cut bank from the lane to the city's north green strip,
  // landing between the avenues so nobody walks out into a junction.
  for (const x of [-120, -72, -24, 24, 72, 120]) {
    emitStairs(buckets, hf, x, -104, -86);
  }

  const lots = planLots(hf, rng);
  for (const lot of lots) emitLot(buckets, hf, lot, rng);

  emitChurch(buckets, hf);
  emitWaterTower(buckets, hf);

  // a few rock walls and hedges along the lane, and street trees at the bends
  for (let i = 1; i < LANE_PATH.length - 1; i += 2) {
    const [x, z] = LANE_PATH[i];
    if (isCity(x, z)) continue;
    const h = hf.heightAt(x, z);
    bTree(buckets, rng, x + 3.4, z + 1.4, h);
  }

  for (const lot of lots) {
    ctx.colliders.push({
      x: lot.x,
      z: lot.z,
      r: Math.hypot(lot.w / 2 + 0.6, lot.d / 2 + 0.6),
      box: { hx: lot.w / 2 + 0.55, hz: lot.d / 2 + 0.55, rot: lot.rot },
      h: 7,
    });
  }
  for (const c of pendingColliders) {
    ctx.colliders.push({
      x: c.x,
      z: c.z,
      r: Math.hypot(c.hx, c.hz),
      box: { hx: c.hx, hz: c.hz, rot: c.rot },
      h: 18,
    });
  }

  const materials: Record<string, THREE.Material> = {
    wall: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.01,
      envMapIntensity: 0.6,
    }),
    roof: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.32,
      envMapIntensity: 0.95,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.18,
      metalness: 0.5,
      envMapIntensity: 1.25,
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
  group.name = 'hillside';
  const meshes: THREE.Mesh[] = [];

  for (const entry of buckets.entries()) {
    const mesh = new THREE.Mesh(entry.geometry, materials[entry.key]);
    mesh.castShadow = entry.key !== 'ground';
    mesh.receiveShadow = true;
    mesh.name = `hillside-${entry.key}`;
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

/** Simple round-canopy tree, so the lane does not look bare between houses. */
function bTree(b: Buckets, rng: () => number, x: number, z: number, h: number): void {
  const trunkH = 3.4 + rng() * 1.6;
  b.wall.box(0.34, trunkH, 0.34, x, h + trunkH / 2, z, TIMBER_DARK, 0, rng() * 3, 0);
  const crownY = h + trunkH + 0.7;
  const R = 1.9 + rng() * 0.9;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rng() * 0.6;
    b.wall.box(R * 1.25, 1.25, R * 1.25, x + Math.cos(a) * R * 0.42, crownY + rng() * 0.5, z + Math.sin(a) * R * 0.42, i % 2 ? 0x44703c : 0x507f42, 0.12, a, 0.1);
  }
  b.wall.box(R * 1.1, 1.1, R * 1.1, x, crownY + 0.85, z, 0x5b8a48, 0.06, rng() * 3, 0.06);
  ctxCollider(x, z, 0.4, 0.4, 0);
}
