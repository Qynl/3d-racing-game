/**
 * The grain of the village.
 *
 * The buildings and streets already exist; this fills the green gaps between them
 * with the things people actually leave in a yard: fences, sheds, water tanks,
 * washing lines, vegetable beds, bikes, a boat on a trailer, fruit trees and the
 * stone paths that connect it all. Every piece is merged by material, so four
 * hundred objects still cost six draw calls.
 *
 * Everything is sampled onto the terrain and rejected against the shared collider
 * list, so nothing grows through a house or a palm.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../engine/noise';
import type { Collider, WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ layout */

const STREET_Z = (x: number) => 52 + 5.5 * Math.sin(x / 72) - 2.2 * Math.cos(x / 34);

const C = {
  wood: 0x8a6a48,
  woodDark: 0x5f4931,
  woodPale: 0xb69a72,
  stone: 0x9a9184,
  stoneDark: 0x6f675c,
  metal: 0x5b6163,
  metalDark: 0x33383a,
  soil: 0x3a2c20,
  leaf: 0x4c8439,
  leafLight: 0x82b64c,
  leafDark: 0x2f5c33,
  straw: 0xc9b477,
  terracotta: 0xa9613c,
  clothCream: 0xe4d6ba,
  clothCoral: 0xc06a52,
  clothTeal: 0x39766f,
  gravel: 0x9a8f7d,
  shell: 0xd8cbb1,
  fruit: 0xcf7a2c,
} as const;

const UP = new THREE.Vector3(0, 1, 0);

type Key = 'wood' | 'metal' | 'cloth' | 'leaf' | 'stone' | 'ground';

const BUCKET_KEYS: Key[] = ['wood', 'metal', 'cloth', 'leaf', 'stone', 'ground'];

/* ------------------------------------------------------------------- utils */

const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpScale = new THREE.Vector3();

function mat4(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  tmpEuler.set(rx, ry, rz);
  tmpQuat.setFromEuler(tmpEuler);
  tmpPos.set(x, y, z);
  tmpScale.set(sx, sy, sz);
  return new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale);
}

export function buildTownYard(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = mulberry32(Math.floor(ctx.rng() * 1e9));

  const buckets: Record<Key, THREE.BufferGeometry[]> = {
    wood: [],
    metal: [],
    cloth: [],
    leaf: [],
    stone: [],
    ground: [],
  };

  const color = new THREE.Color();

  /** Stamp a primitive into a material bucket with a baked vertex colour. */
  const add = (key: Key, geo: THREE.BufferGeometry, hex: number, m: THREE.Matrix4): void => {
    let g = geo;
    if (g.index) {
      g = g.toNonIndexed();
      geo.dispose();
    }
    g.deleteAttribute('uv');
    g.deleteAttribute('uv1');
    g.deleteAttribute('uv2');
    g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();

    const count = g.attributes.position.count;
    const colors = new Float32Array(count * 3);
    color.setHex(hex);
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      colors[j] = color.r;
      colors[j + 1] = color.g;
      colors[j + 2] = color.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    buckets[key].push(g);
  };

  const box = (
    key: Key,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    hex: number,
    ry = 0,
    rx = 0,
    rz = 0,
  ): void => {
    add(key, new THREE.BoxGeometry(w, h, d), hex, mat4(x, y, z, rx, ry, rz));
  };

  const cyl = (
    key: Key,
    rTop: number,
    rBottom: number,
    h: number,
    x: number,
    y: number,
    z: number,
    hex: number,
    seg = 8,
    ry = 0,
    rx = 0,
    rz = 0,
  ): void => {
    add(key, new THREE.CylinderGeometry(rTop, rBottom, h, seg), hex, mat4(x, y, z, rx, ry, rz));
  };

  const sphere = (
    key: Key,
    r: number,
    x: number,
    y: number,
    z: number,
    hex: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): void => {
    add(key, new THREE.SphereGeometry(r, 7, 5), hex, mat4(x, y, z, 0, 0, 0, sx, sy, sz));
  };

  /* ------------------------------------------------------- terrain-conforming */

  /** Flat patch of gravel/dirt that follows the ground with a small lift. */
  const patch = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    yaw: number,
    hex: number,
    lift = 0.035,
  ): void => {
    const geo = new THREE.PlaneGeometry(w, d, 2, 2);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let i = 0; i < p.count; i++) {
      const lx = p.getX(i);
      const lz = p.getZ(i);
      const wx = cx + lx * cos - lz * sin;
      const wz = cz + lx * sin + lz * cos;
      p.setX(i, wx);
      p.setZ(i, wz);
      p.setY(i, hf.heightAt(wx, wz) + lift);
    }
    add('ground', geo, hex, new THREE.Matrix4());
  };

  /* ------------------------------------------------------------------ fences */

  const picketFence = (x: number, z: number, len: number, yaw: number): void => {
    const n = Math.max(4, Math.round(len / 0.55));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let i = 0; i <= n; i++) {
      const t = (i / n - 0.5) * len;
      const px = x + cos * t;
      const pz = z - sin * t;
      const g = hf.heightAt(px, pz);
      box('wood', 0.075, 0.95, 0.035, px, g + 0.48, pz, i % 3 === 0 ? C.woodPale : C.wood, yaw);
    }
    // rails
    for (const railY of [0.32, 0.72]) {
      const g = hf.heightAt(x, z);
      box('wood', len, 0.055, 0.03, x, g + railY, z, C.woodDark, yaw);
    }
  };

  const chainFence = (x: number, z: number, len: number, yaw: number): void => {
    const posts = Math.max(2, Math.round(len / 2.2));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let i = 0; i <= posts; i++) {
      const t = (i / posts - 0.5) * len;
      const px = x + cos * t;
      const pz = z - sin * t;
      cyl('metal', 0.035, 0.035, 1.25, px, hf.heightAt(px, pz) + 0.62, pz, C.metal, 6);
    }
    const g = hf.heightAt(x, z);
    for (const railY of [0.28, 0.72, 1.16]) {
      box('metal', len, 0.018, 0.018, x, g + railY, z, C.metalDark, yaw);
    }
  };

  const stoneWall = (x: number, z: number, len: number, yaw: number): void => {
    const n = Math.max(2, Math.round(len / 0.9));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const t = (i / n - 0.5 + 0.5 / n) * len;
      const px = x + cos * t;
      const pz = z - sin * t;
      const g = hf.heightAt(px, pz);
      for (let row = 0; row < 2; row++) {
        const w = len / n + (rng() - 0.5) * 0.12;
        box(
          'stone',
          w,
          0.22,
          0.42 + rng() * 0.08,
          px,
          g + 0.12 + row * 0.22,
          pz,
          rng() > 0.5 ? C.stone : C.stoneDark,
          yaw + (rng() - 0.5) * 0.08,
        );
      }
    }
  };

  const hedge = (x: number, z: number, len: number, yaw: number): void => {
    const n = Math.max(2, Math.round(len / 1.1));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const t = (i / n - 0.5 + 0.5 / n) * len;
      const px = x + cos * t;
      const pz = z - sin * t;
      const g = hf.heightAt(px, pz);
      const h = 0.72 + rng() * 0.22;
      sphere('leaf', 0.6, px, g + h * 0.55, pz, rng() > 0.45 ? C.leaf : C.leafDark, 1, h / 0.6, 1);
    }
  };

  /* ------------------------------------------------------------------- units */

  const shed = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    box('wood', 2.6, 2.15, 2.2, x, g + 1.08, z, C.woodPale, yaw);
    // gable roof
    box('wood', 2.95, 0.09, 1.35, x, g + 2.36, z, C.woodDark, yaw, 0.32, 0);
    box('wood', 2.95, 0.09, 1.35, x, g + 2.36, z, C.woodDark, yaw + Math.PI, 0.32, 0);
    box('wood', 0.72, 1.45, 0.05, x, g + 0.73, z + 1.11, C.woodDark, yaw);
    box('metal', 0.3, 0.06, 0.05, x + 0.18, g + 0.95, z + 1.14, C.metal, yaw);
    // stone footing
    box('stone', 2.8, 0.16, 2.4, x, g + 0.08, z, C.stoneDark, yaw);
  };

  const waterTank = (x: number, z: number): void => {
    const g = hf.heightAt(x, z);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      cyl('metal', 0.035, 0.035, 0.9, x + Math.cos(a) * 0.5, g + 0.45, z + Math.sin(a) * 0.5, C.metal, 5);
    }
    cyl('metal', 0.62, 0.62, 1.15, x, g + 1.5, z, 0x8d9294, 12);
    cyl('metal', 0.66, 0.66, 0.06, x, g + 2.09, z, C.metalDark, 12);
  };

  const gardenBed = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    const w = 1.9;
    const d = 0.95;
    box('wood', w, 0.24, 0.09, x, g + 0.12, z + d / 2, C.wood, yaw);
    box('wood', w, 0.24, 0.09, x, g + 0.12, z - d / 2, C.wood, yaw);
    box('wood', 0.09, 0.24, d, x + w / 2, g + 0.12, z, C.wood, yaw);
    box('wood', 0.09, 0.24, d, x - w / 2, g + 0.12, z, C.wood, yaw);
    box('ground', w - 0.2, 0.14, d - 0.2, x, g + 0.12, z, C.soil, yaw);
    for (let i = 0; i < 8; i++) {
      const lx = (rng() - 0.5) * (w - 0.4);
      const lz = (rng() - 0.5) * (d - 0.35);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const px = x + lx * cos - lz * sin;
      const pz = z + lx * sin + lz * cos;
      sphere('leaf', 0.11 + rng() * 0.07, px, g + 0.28, pz, rng() > 0.35 ? C.leafLight : C.leaf);
      if (rng() > 0.55) sphere('leaf', 0.055, px, g + 0.4, pz, C.fruit);
    }
  };

  const washingLine = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const half = 3.1;
    for (const s of [-1, 1]) {
      const px = x + cos * half * s;
      const pz = z - sin * half * s;
      box('wood', 0.09, 1.95, 0.09, px, g + 0.98, pz, C.woodDark, yaw);
      box('wood', 0.55, 0.07, 0.07, px, g + 1.9, pz, C.woodDark, yaw + Math.PI / 2);
    }
    box('metal', half * 2, 0.012, 0.012, x, g + 1.88, z, C.metalDark, yaw);
    const cloth = [C.clothCream, C.clothCoral, C.clothTeal];
    for (let i = 0; i < 4; i++) {
      const t = -half + 0.9 + i * 1.35;
      const px = x + cos * t;
      const pz = z - sin * t;
      box('cloth', 0.62, 0.72, 0.02, px, g + 1.5, pz, cloth[i % 3], yaw);
    }
  };

  const bicycle = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const wheel = new THREE.TorusGeometry(0.32, 0.025, 5, 14);
    add('metal', wheel, C.metalDark, mat4(x - cos * 0.42, g + 0.34, z + sin * 0.42, 0, yaw, 0));
    add(
      'metal',
      new THREE.TorusGeometry(0.32, 0.025, 5, 14),
      C.metalDark,
      mat4(x + cos * 0.42, g + 0.34, z - sin * 0.42, 0, yaw, 0),
    );
    box('metal', 0.8, 0.035, 0.035, x, g + 0.62, z, C.metal, yaw);
    box('metal', 0.035, 0.34, 0.035, x - cos * 0.1, g + 0.45, z + sin * 0.1, C.metal, yaw, 0, 0.35);
    box('wood', 0.26, 0.05, 0.1, x + cos * 0.42, g + 0.78, z - sin * 0.42, C.woodDark, yaw);
  };

  const fruitTree = (x: number, z: number, scale = 1): void => {
    const g = hf.heightAt(x, z);
    const trunkH = (1.5 + rng() * 0.7) * scale;
    cyl('wood', 0.09 * scale, 0.15 * scale, trunkH, x, g + trunkH / 2, z, C.woodDark, 7);
    const canopyY = g + trunkH + 0.35 * scale;
    const lobes = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < lobes; i++) {
      const a = (i / lobes) * Math.PI * 2 + rng();
      const r = (0.62 + rng() * 0.3) * scale;
      sphere(
        'leaf',
        r,
        x + Math.cos(a) * 0.55 * scale,
        canopyY + (rng() - 0.3) * 0.4 * scale,
        z + Math.sin(a) * 0.55 * scale,
        rng() > 0.5 ? C.leaf : C.leafLight,
        1,
        0.85,
        1,
      );
    }
    if (rng() > 0.5) sphere('leaf', 0.075, x + 0.3, canopyY, z + 0.25, C.fruit);
  };

  const shrub = (x: number, z: number, scale = 1): void => {
    const g = hf.heightAt(x, z);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + rng();
      sphere(
        'leaf',
        (0.35 + rng() * 0.2) * scale,
        x + Math.cos(a) * 0.28 * scale,
        g + 0.3 * scale,
        z + Math.sin(a) * 0.28 * scale,
        rng() > 0.45 ? C.leaf : C.leafDark,
        1,
        0.8,
        1,
      );
    }
  };

  const picnicTable = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    box('wood', 1.7, 0.09, 0.8, x, g + 0.74, z, C.woodPale, yaw);
    for (const s of [-1, 1]) {
      box('wood', 1.6, 0.07, 0.28, x, g + 0.45, z + s * 0.62, C.wood, yaw);
      box('wood', 0.09, 0.44, 0.7, x + s * 0.6, g + 0.22, z, C.woodDark, yaw, 0.3, 0);
    }
  };

  const boatTrailer = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    // trailer
    box('metal', 3.3, 0.1, 1.15, x, g + 0.42, z, C.metal, yaw);
    for (const s of [-1, 1]) {
      add(
        'metal',
        new THREE.TorusGeometry(0.3, 0.09, 5, 12),
        C.metalDark,
        mat4(x + Math.cos(yaw) * 0.9, g + 0.3, z - Math.sin(yaw) * 0.9 + s * 0.62, 0, yaw, 0),
      );
    }
    // hull
    box('wood', 3.1, 0.5, 1.05, x, g + 0.82, z, C.woodPale, yaw);
    box('wood', 2.6, 0.35, 0.72, x, g + 0.95, z, C.woodDark, yaw);
    box('wood', 0.9, 0.1, 0.75, x - Math.cos(yaw) * 1.4, g + 0.62, z + Math.sin(yaw) * 1.4, C.woodPale, yaw, 0, 0.4);
  };

  const bin = (x: number, z: number): void => {
    const g = hf.heightAt(x, z);
    cyl('metal', 0.28, 0.24, 0.72, x, g + 0.36, z, C.metalDark, 9);
    cyl('metal', 0.3, 0.3, 0.06, x, g + 0.74, z, C.metal, 9);
  };

  const crateStack = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      box(
        'wood',
        0.55,
        0.38,
        0.42,
        x + (rng() - 0.5) * 0.2,
        g + 0.19 + i * 0.38,
        z + (rng() - 0.5) * 0.2,
        i % 2 ? C.woodPale : C.wood,
        yaw + (rng() - 0.5) * 0.3,
      );
    }
  };

  const steppingStones = (x: number, z: number, yaw: number, len: number): void => {
    const n = Math.max(2, Math.round(len / 1.1));
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1) - 0.5) * len;
      const px = x + cos * t;
      const pz = z - sin * t;
      add(
        'stone',
        new THREE.CylinderGeometry(0.28 + rng() * 0.08, 0.3, 0.07, 7),
        C.shell,
        mat4(px, hf.heightAt(px, pz) + 0.04, pz, 0, rng() * 3, 0, 1, 1, 0.8),
      );
    }
  };

  const dogHouse = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    box('wood', 0.9, 0.75, 0.85, x, g + 0.38, z, C.woodPale, yaw);
    box('wood', 1.1, 0.07, 0.55, x, g + 0.86, z, C.woodDark, yaw, 0.42, 0);
    box('wood', 1.1, 0.07, 0.55, x, g + 0.86, z, C.woodDark, yaw + Math.PI, 0.42, 0);
    box('wood', 0.34, 0.42, 0.03, x, g + 0.3, z + 0.44, C.woodDark, yaw);
  };

  const woodpile = (x: number, z: number, yaw: number): void => {
    const g = hf.heightAt(x, z);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 4 - row; i++) {
        const t = (i - (3 - row) / 2) * 0.22;
        cyl(
          'wood',
          0.09,
          0.09,
          0.75,
          x + cos * t,
          g + 0.1 + row * 0.18,
          z - sin * t,
          rng() > 0.5 ? C.wood : C.woodDark,
          6,
          yaw + Math.PI / 2,
        );
      }
    }
  };

  /* --------------------------------------------------------------- placement */

  const occupied = new Set<string>();
  const cell = (x: number, z: number) => `${Math.round(x / 2.4)},${Math.round(z / 2.4)}`;
  const isFree = (x: number, z: number): boolean => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (occupied.has(`${Math.round(x / 2.4) + dx},${Math.round(z / 2.4) + dz}`)) return false;
      }
    }
    return true;
  };

  const nearestBuilding = (x: number, z: number): number => {
    let best = 99;
    for (const c of ctx.colliders) {
      if (!c.box) continue;
      const d = Math.hypot(x - c.x, z - c.z) - c.r;
      if (d < best) best = d;
    }
    return best;
  };

  let placed = 0;

  for (let x = -146; x <= 146; x += 2.6) {
    for (let z = -4; z <= 102; z += 2.6) {
      if (placed >= 430) break;

      const h = hf.heightAt(x, z);
      if (h < 1.4 || h > 8.6) continue;
      if (hf.slopeAt(x, z) > 0.38) continue;

      // keep the roads, sidewalks, plaza, promenade and car park clear
      if (Math.abs(z - STREET_Z(x)) < 7.0) continue;
      if (Math.abs(z - 26) < 4.8) continue;
      if (Math.abs(x + 22) < 4.4 && z > 55) continue;
      if (x > 8 && x < 50 && z > 15 && z < 47) continue;
      if (z > 96) continue;

      // nothing inside a building, palm or boulder
      let blocked = false;
      for (const c of ctx.colliders) {
        const dx = x - c.x;
        const dz = z - c.z;
        const rr = c.r + 1.5;
        if (dx * dx + dz * dz < rr * rr) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      if (!isFree(x, z)) continue;

      const near = nearestBuilding(x, z);
      const chance = near < 7 ? 0.62 : near < 14 ? 0.34 : 0.16;
      if (rng() > chance) continue;

      const yaw = rng() * Math.PI * 2;
      // Lot lines run parallel or perpendicular to the street, never diagonally.
      const lotYaw =
        (rng() > 0.5 ? 0 : Math.PI / 2) + (rng() - 0.5) * 0.14;
      const roll = rng();
      let radius = 1.6;

      if (roll < 0.16 && near < 5.5) {
        picketFence(x, z, 2.6 + rng() * 2.2, lotYaw);
        radius = 3.6;
      } else if (roll < 0.27 && near < 5.5) {
        hedge(x, z, 2.8 + rng() * 2.4, lotYaw);
        radius = 3.2;
      } else if (roll < 0.34 && near < 5.5) {
        stoneWall(x, z, 2.4 + rng() * 2.6, lotYaw);
        radius = 2.9;
      } else if (roll < 0.4 && near < 5.5) {
        chainFence(x, z, 3 + rng() * 2.4, lotYaw);
        radius = 3.1;
      } else if (roll < 0.45 && near > 2.2) {
        patch(x, z, 2.4 + rng() * 2.2, 2.2 + rng() * 2, yaw, rng() > 0.5 ? C.gravel : C.shell, 0.04);
        steppingStones(x, z, yaw, 3.4);
        radius = 2.2;
      } else if (roll < 0.52 && near > 3.2) {
        gardenBed(x, z, yaw);
        radius = 1.9;
      } else if (roll < 0.57 && near > 3) {
        shed(x, z, yaw);
        ctx.colliders.push({
          x,
          z,
          r: 1.9,
          box: { hx: 1.4, hz: 1.2, rot: yaw },
          h: 2.4,
        });
        radius = 2.4;
      } else if (roll < 0.62 && near > 3) {
        waterTank(x, z);
        radius = 1.5;
      } else if (roll < 0.67 && near > 3.5) {
        picnicTable(x, z, yaw);
        radius = 1.8;
      } else if (roll < 0.72 && near > 3.6) {
        washingLine(x, z, yaw);
        radius = 3.4;
      } else if (roll < 0.76) {
        bicycle(x, z, yaw);
        radius = 1.2;
      } else if (roll < 0.8) {
        bin(x, z);
        radius = 0.9;
      } else if (roll < 0.84) {
        crateStack(x, z, yaw);
        radius = 1.2;
      } else if (roll < 0.88) {
        dogHouse(x, z, yaw);
        radius = 1.3;
      } else if (roll < 0.91 && near > 4) {
        boatTrailer(x, z, yaw);
        radius = 3.2;
      } else if (roll < 0.94) {
        woodpile(x, z, yaw);
        radius = 1.3;
      } else if (roll < 0.97) {
        fruitTree(x, z, 0.85 + rng() * 0.45);
        radius = 1.9;
      } else {
        shrub(x, z, 0.9 + rng() * 0.5);
        radius = 1.2;
      }

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          occupied.add(`${Math.round(x / 2.4) + dx},${Math.round(z / 2.4) + dz}`);
        }
      }
      void radius;
      placed++;
    }
  }

  /* ------------------------------------------------------------------- meshes */

  const materials: Record<Key, THREE.Material> = {
    wood: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0,
      envMapIntensity: 0.4,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.55,
      envMapIntensity: 0.8,
    }),
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    leaf: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0,
      envMapIntensity: 0.35,
    }),
    stone: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.02,
    }),
    ground: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  };

  const group = new THREE.Group();
  group.name = 'townyard';
  const meshes: THREE.Mesh[] = [];

  for (const key of BUCKET_KEYS) {
    const list = buckets[key];
    if (!list.length) continue;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, materials[key]);
    mesh.name = `townyard-${key}`;
    mesh.castShadow = key === 'wood' || key === 'stone' || key === 'metal';
    mesh.receiveShadow = true;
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

/* keeps the unused-import warning honest for a helper used only by some builds */
void UP;
void tmpQuat;
