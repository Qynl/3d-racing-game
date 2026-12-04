/**
 * City furniture — everything that stands on the sidewalk and makes a street read as a
 * street rather than a set of boxes: lamp columns, signal masts, palms in tree pits,
 * benches, bins, hydrants, parking meters, a bus shelter, café tables and name blades.
 *
 * All of it is placed from `cityplan`, never from raw coordinates, so nothing can end
 * up in a driving lane. Repeated pieces are instanced; one-offs are merged by material.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../engine/noise';
import {
  BLOCKS,
  CITY_GROUND,
  ROADS,
  SIDEWALK,
  onRoad,
  onSidewalk,
  type Road,
} from './cityplan';
import type { WorldContext, WorldModule } from './types';

const SIDEWALK_Y = CITY_GROUND + 0.16;

/* ------------------------------------------------------------------ palette */

const C = {
  steel: 0x5c6468,
  steelDark: 0x363d40,
  galvanised: 0x8d9497,
  cream: 0xe7dcc3,
  coral: 0xc4674f,
  teal: 0x2f6f6a,
  tealDeep: 0x234f4b,
  sage: 0x7c8c62,
  timber: 0x9a7a52,
  timberDark: 0x6b5336,
  concrete: 0xb3a890,
  soil: 0x4a3a29,
  wood: 0x8a6a48,
  red: 0xb8483c,
  yellow: 0xd8bb64,
  blue: 0x2f5f86,
  white: 0xefe7d4,
  glassWarm: 0xffe9b8,
  glass: 0x2a3a3d,
  leaf: 0x4f8a3c,
  leafMid: 0x6ea844,
  leafLight: 0x9dc95c,
  leafDark: 0x35632e,
  coconut: 0x5f4d2a,
  lampWarm: 0xffe2a8,
} as const;

/* --------------------------------------------------------------- geometry kit */

const tmpColor = new THREE.Color();

function paint(
  source: THREE.BufferGeometry,
  color: number,
  m?: THREE.Matrix4,
): THREE.BufferGeometry {
  let g = source;
  if (g.index) {
    g = g.toNonIndexed();
    source.dispose();
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('uv1');
  g.deleteAttribute('uv2');
  if (m) g.applyMatrix4(m);
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  tmpColor.setHex(color);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const tmpEuler = new THREE.Euler();
const tmpQuat = new THREE.Quaternion();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3(1, 1, 1);
const tmpMatrix = new THREE.Matrix4();

function mat(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  base?: THREE.Matrix4,
): THREE.Matrix4 {
  tmpEuler.set(rx, ry, rz);
  tmpQuat.setFromEuler(tmpEuler);
  tmpPos.set(x, y, z);
  tmpScale.set(sx, sy, sz);
  const m = new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale);
  if (base) m.premultiply(base);
  return m;
}

/** One merged batch per material. */
class Parts {
  private list: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: number, m?: THREE.Matrix4): this {
    this.list.push(paint(geo, color, m));
    return this;
  }

  box(
    w: number,
    h: number,
    d: number,
    color: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    base?: THREE.Matrix4,
  ): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, mat(x, y, z, rx, ry, rz, 1, 1, 1, base));
  }

  cyl(
    rt: number,
    rb: number,
    h: number,
    seg: number,
    color: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): this {
    return this.add(
      new THREE.CylinderGeometry(rt, rb, h, seg),
      color,
      mat(x, y, z, rx, ry, rz),
    );
  }

  sphere(
    r: number,
    color: number,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): this {
    return this.add(
      new THREE.SphereGeometry(r, 8, 6),
      color,
      mat(x, y, z, 0, 0, 0, sx, sy, sz),
    );
  }

  quad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    color: number,
  ): this {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array([
      a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
      a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return this.add(geo, color);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.list.length) return null;
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list.length = 0;
    return merged;
  }
}

/* --------------------------------------------------------------- placement */

function yawToward(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Direction from a sidewalk point toward the carriageway. */
function towardRoad(road: Road, side: number): { dx: number; dz: number } {
  return road.axis === 'x' ? { dx: 0, dz: -side } : { dx: -side, dz: 0 };
}

/** True when a point is clear of a junction, so we never plant a pole on a crossing. */
function clearOfJunction(road: Road, x: number, z: number, margin: number): boolean {
  if (road.axis === 'x') {
    for (const r of ROADS) {
      if (r.axis !== 'z') continue;
      if (Math.abs(x - r.center) < r.width / 2 + SIDEWALK + margin) return false;
    }
  } else {
    for (const r of ROADS) {
      if (r.axis !== 'x') continue;
      if (Math.abs(z - r.center) < r.width / 2 + SIDEWALK + margin) return false;
    }
  }
  return true;
}

interface AlongHit {
  x: number;
  z: number;
  yaw: number;
  side: number;
}

function alongSidewalk(
  road: Road,
  side: number,
  offset: number,
  step: number,
  phase: number,
  margin: number,
  cb: (hit: AlongHit) => void,
): void {
  const half = road.width / 2;
  for (let a = road.from + phase; a < road.to - 0.5; a += step) {
    const lateral = road.center + side * (half + offset);
    const x = road.axis === 'x' ? a : lateral;
    const z = road.axis === 'x' ? lateral : a;
    if (!onSidewalk(x, z, 0.05)) continue;
    if (!clearOfJunction(road, x, z, margin)) continue;
    if (onRoad(x, z, 0.25)) continue;
    const d = towardRoad(road, side);
    cb({ x, z, yaw: yawToward(d.dx, d.dz), side });
  }
}

/* -------------------------------------------------------------------- palms */

function pushTri(
  pos: number[],
  col: number[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  color: number,
): void {
  const ca = tmpColor.setHex(color);
  pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let i = 0; i < 3; i++) col.push(ca.r, ca.g, ca.b);
}

function frond(
  pos: number[],
  col: number[],
  len: number,
  lift: number,
  droop: number,
  yaw: number,
  leanDown: number,
): void {
  const segs = 5;
  const dirX = Math.cos(yaw);
  const dirZ = Math.sin(yaw);
  const sideX = -dirZ;
  const sideZ = dirX;
  const pts: Array<{ c: THREE.Vector3; l: THREE.Vector3; r: THREE.Vector3 }> = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = t * len;
    const y = lift * Math.sin(t * Math.PI * 0.72) - droop * t * t * len - leanDown * t * len * 0.15;
    const w = (0.5 - t * 0.38) * len * 0.16 + 0.02;
    const cx = dirX * r;
    const cz = dirZ * r;
    pts.push({
      c: new THREE.Vector3(cx, y + w * 0.55, cz),
      l: new THREE.Vector3(cx + sideX * w, y, cz + sideZ * w),
      r: new THREE.Vector3(cx - sideX * w, y, cz - sideZ * w),
    });
  }
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const t = i / segs;
    const color = i < 2 ? C.leafDark : t < 0.7 ? C.leafMid : C.leafLight;
    pushTri(pos, col, a.l, b.l, b.c, color);
    pushTri(pos, col, a.l, b.c, a.c, color);
    pushTri(pos, col, a.c, b.c, b.r, color);
    pushTri(pos, col, a.c, b.r, a.r, color);
  }
}

function buildPalmVariant(seed: number, height: number, lean: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const pos: number[] = [];
  const col: number[] = [];

  // Trunk: stacked tapered sections following a gentle curve.
  const sections = 6;
  const sectionH = height / sections;
  for (let i = 0; i < sections; i++) {
    const t = i / sections;
    const t1 = (i + 1) / sections;
    const x = Math.pow(t, 1.6) * lean;
    const x1 = Math.pow(t1, 1.6) * lean;
    const y = t * height;
    const y1 = t1 * height;
    const r0 = 0.26 - t * 0.09;
    const r1 = 0.26 - t1 * 0.09;
    const parts = new Parts();
    const geo = new THREE.CylinderGeometry(r1, r0, sectionH * 1.06, 7, 1, true);
    const color = i % 2 === 0 ? 0x8a6b4a : 0x7d6042;
    parts.add(geo, color, mat((x + x1) / 2, (y + y1) / 2, 0));
    // ring scar at the joint
    parts.add(
      new THREE.CylinderGeometry(r1 * 1.06, r1 * 1.06, 0.07, 7),
      i % 2 === 0 ? 0x6f5539 : 0x7a5e40,
      mat(x1, y1, 0),
    );
    const merged = parts.build();
    if (merged) {
      const p = merged.attributes.position.array as Float32Array;
      const c = merged.attributes.color.array as Float32Array;
      for (let k = 0; k < p.length; k += 3) {
        pos.push(p[k], p[k + 1], p[k + 2]);
        col.push(c[k], c[k + 1], c[k + 2]);
      }
      merged.dispose();
    }
  }

  const crownY = height;
  const crownX = lean;

  // Living fronds.
  const count = 9 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    const yaw = (i / count) * Math.PI * 2 + rng() * 0.28;
    const len = 2.7 + rng() * 1.1;
    const start = new THREE.Vector3(crownX, crownY, 0);
    const saved = pos.length;
    frond(pos, col, len, 0.75 + rng() * 0.35, 0.55 + rng() * 0.3, yaw, 0);
    for (let k = saved; k < pos.length; k += 3) {
      pos[k] += start.x;
      pos[k + 1] += start.y;
      pos[k + 2] += start.z;
    }
  }

  // Drooping dead fronds under the crown.
  for (let i = 0; i < 4; i++) {
    const yaw = (i / 4) * Math.PI * 2 + 0.4;
    const saved = pos.length;
    frond(pos, col, 2.1 + rng() * 0.4, -0.2, 1.15, yaw, 1);
    for (let k = saved; k < pos.length; k += 3) {
      pos[k] += crownX;
      pos[k + 1] += crownY - 0.15;
    }
    for (let k = saved * 1; k < col.length; k += 3) {
      col[k] = 0.46;
      col[k + 1] = 0.42;
      col[k + 2] = 0.27;
    }
  }

  // Coconuts.
  for (let i = 0; i < 3; i++) {
    const a = rng() * Math.PI * 2;
    const geo = new THREE.SphereGeometry(0.15, 6, 5);
    const m = mat(crownX + Math.cos(a) * 0.24, crownY - 0.18, Math.sin(a) * 0.24);
    const c = paint(geo, C.coconut, m);
    const p = c.attributes.position.array as Float32Array;
    const cc = c.attributes.color.array as Float32Array;
    for (let k = 0; k < p.length; k += 3) {
      pos.push(p[k], p[k + 1], p[k + 2]);
      col.push(cc[k], cc[k + 1], cc[k + 2]);
    }
    c.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------- signs */

interface SignBatch {
  name: string;
  quads: THREE.BufferGeometry[];
  texture: THREE.CanvasTexture;
}

function nameTexture(title: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1f5f4e';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e9e2cc';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.fillStyle = '#f3eddb';
  ctx.font = 'bold 54px "Trebuchet MS", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = title.toUpperCase();
  let size = 54;
  while (ctx.measureText(label).width > 440 && size > 26) {
    size -= 4;
    ctx.font = `bold ${size}px "Trebuchet MS", Arial, sans-serif`;
  }
  ctx.fillText(label, 256, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* ---------------------------------------------------------- signal registry */

export interface SignalHead {
  id: string;
  road: string;
  /** 0 = green for the east–west movement, 1 = green for north–south. */
  phase: 0 | 1;
  x: number;
  y: number;
  z: number;
  /** Facing direction of the lenses, radians. */
  yaw: number;
}

/** Filled during the build; a later traffic system can drive an animated overlay. */
export const SIGNAL_HEADS: SignalHead[] = [];

/* ------------------------------------------------------------------- build */

export function buildCityFurniture(ctx: WorldContext): WorldModule {
  SIGNAL_HEADS.length = 0;
  signBatches.clear();
  const rng = mulberry32(0x7a17c0de);
  const hf = ctx.heightfield;
  const metal = new Parts();
  const paintParts = new Parts();
  const glow = new Parts();
  const cloth = new Parts();

  const group = new THREE.Group();
  group.name = 'city-furniture';

  const addCollider = (x: number, z: number, r: number, h: number): void => {
    ctx.colliders.push({ x, z, r, h });
  };

  /* ------------------------------------------------------------ street lamps */
  const lampPlacements: AlongHit[] = [];

  for (const road of ROADS) {
    const isBoulevard = road.id === 'ocean';
    const isMain = road.id === 'main';
    const step = isBoulevard ? 19 : isMain ? 21 : 26;
    for (const side of [-1, 1] as const) {
      const phase = side > 0 ? 5 : 14;
      alongSidewalk(road, side, 0.72, step, phase, 1.4, (hit) => {
        lampPlacements.push(hit);
      });
    }
  }

  for (const p of lampPlacements) {
    const h = 7.1;
    const reach = 2.1;
    const baseY = SIDEWALK_Y;
    // column with a slight taper, base collar and bolted foot
    metal.cyl(0.075, 0.11, h, 7, C.steel, p.x, baseY + h / 2, p.z);
    metal.cyl(0.16, 0.19, 0.5, 8, C.steelDark, p.x, baseY + 0.25, p.z);
    metal.cyl(0.2, 0.24, 0.1, 8, C.steelDark, p.x, baseY + 0.05, p.z);
    // arm out over the kerb, angled slightly upward toward the head
    const armX = Math.sin(p.yaw) * reach;
    const armZ = Math.cos(p.yaw) * reach;
    metal.box(0.09, 0.09, reach, C.steel, p.x + armX / 2, baseY + h + 0.2, p.z + armZ / 2, 0.12, p.yaw, 0);
    // brace back to the column
    metal.box(0.05, 0.05, 1.15, C.steelDark, p.x + armX * 0.24, baseY + h - 0.06, p.z + armZ * 0.24, 0.62, p.yaw, 0);
    // lamp head
    metal.box(0.66, 0.16, 0.3, C.steelDark, p.x + armX, baseY + h + 0.28, p.z + armZ, 0, p.yaw, 0);
    glow.box(0.5, 0.06, 0.2, C.glassWarm, p.x + armX, baseY + h + 0.2, p.z + armZ, 0, p.yaw, 0);
    // banner on every third column
    if (rng() < 0.34) {
      cloth.box(0.42, 1.15, 0.03, rng() < 0.5 ? C.coral : C.teal, p.x + Math.sin(p.yaw + 1.4) * 0.32, baseY + h - 1.35, p.z + Math.cos(p.yaw + 1.4) * 0.32, 0, p.yaw, 0);
      metal.box(0.5, 0.04, 0.04, C.steelDark, p.x + Math.sin(p.yaw + 1.4) * 0.32, baseY + h - 0.76, p.z + Math.cos(p.yaw + 1.4) * 0.32, 0, p.yaw, 0);
    }
  }

  /* --------------------------------------------------------------- signals */
  const ewRoads = ROADS.filter((r) => r.axis === 'x');
  const nsRoads = ROADS.filter((r) => r.axis === 'z');
  let signalIndex = 0;

  for (const ew of ewRoads) {
    for (const ns of nsRoads) {
      const cx = ns.center;
      const cz = ew.center;
      const phase: 0 | 1 = signalIndex % 2 === 0 ? 1 : 0;
      signalIndex++;

      // Mast A: south-east corner, arm reaching north over the eastbound lanes,
      // heads facing the eastbound traffic (looking west).
      const ax = cx + ns.width / 2 + 1.35;
      const az = cz + ew.width / 2 + 1.15;
      const armA = ew.width / 2 + 1.15;
      mast(metal, glow, paintParts, ax, az, Math.PI, armA, -Math.PI / 2, phase);
      for (let i = 0; i < 3; i++) {
        const t = (i + 1) / 3.4;
        SIGNAL_HEADS.push({
          id: `sigA-${signalIndex}-${i}`,
          road: ew.id,
          phase,
          x: ax,
          y: SIDEWALK_Y + 4.65,
          z: az - t * armA,
          yaw: -Math.PI / 2,
        });
      }

      // Mast B: north-west corner, arm reaching east over the southbound lanes,
      // heads facing the southbound traffic (looking north).
      const bx = cx - ns.width / 2 - 1.15;
      const bz = cz - ew.width / 2 - 1.35;
      const armB = ns.width / 2 + 1.15;
      mast(metal, glow, paintParts, bx, bz, Math.PI / 2, armB, Math.PI, phase === 0 ? 1 : 0);
      for (let i = 0; i < 3; i++) {
        const t = (i + 1) / 3.4;
        SIGNAL_HEADS.push({
          id: `sigB-${signalIndex}-${i}`,
          road: ns.id,
          phase: phase === 0 ? 1 : 0,
          x: bx + t * armB,
          y: SIDEWALK_Y + 4.65,
          z: bz,
          yaw: Math.PI,
        });
      }

      // name blades on the two poles
      addNameSign(group, ew.name, ax, az, Math.PI / 2);
      addNameSign(group, ns.name, bx, bz, Math.PI);
    }
  }

  /* ------------------------------------------------------------------ palms */
  const palmPlaces: Array<{ x: number; z: number; rot: number; scale: number }> = [];

  for (const road of ROADS) {
    const boulevard = road.id === 'ocean' || road.id === 'main';
    const step = boulevard ? 13.5 : 17;
    for (const side of [-1, 1] as const) {
      const phase = side > 0 ? 8.5 : 15.5;
      alongSidewalk(road, side, 2.15, step, phase, 3.4, (hit) => {
        if (rng() < 0.16) return;
        palmPlaces.push({
          x: hit.x,
          z: hit.z,
          rot: rng() * Math.PI * 2,
          scale: 0.9 + rng() * 0.35,
        });
        // soil pit ring
        paintParts.cyl(0.62, 0.62, 0.06, 10, C.soil, hit.x, SIDEWALK_Y + 0.02, hit.z);
        paintParts.cyl(0.72, 0.72, 0.1, 10, C.concrete, hit.x, SIDEWALK_Y + 0.0, hit.z);
        addCollider(hit.x, hit.z, 0.34, 8.5);
      });
    }
  }

  // Palm geometry uses world-space Y offset; instance matrices handle the rest.
  const palmGeoA = buildPalmVariant(11, 7.4, 0.85);
  const palmGeoB = buildPalmVariant(29, 8.6, 1.35);
  const palmMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const half = Math.ceil(palmPlaces.length / 2);
  const palmMeshes: THREE.InstancedMesh[] = [];
  for (const [geo, list] of [
    [palmGeoA, palmPlaces.slice(0, half)],
    [palmGeoB, palmPlaces.slice(half)],
  ] as const) {
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(geo, palmMat, list.length);
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const tint = new THREE.Color();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      tmpEuler.set(0, p.rot, 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpPos.set(p.x, hf.heightAt(p.x, p.z) + 0.13, p.z);
      tmpScale.set(p.scale, p.scale, p.scale);
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
      mesh.setMatrixAt(i, tmpMatrix);
      tint.setRGB(0.92 + rng() * 0.1, 0.95 + rng() * 0.08, 0.86 + rng() * 0.1);
      mesh.setColorAt(i, tint);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = 'city-palms';
    group.add(mesh);
    palmMeshes.push(mesh);
  }

  /* ------------------------------------------------ benches, bins, hydrants */
  const benchPlaces: AlongHit[] = [];
  const binPlaces: AlongHit[] = [];
  let hydrantTick = 0;
  const hydrantPlaces: AlongHit[] = [];

  for (const road of ROADS) {
    const step = road.id === 'ocean' ? 24 : 30;
    for (const side of [-1, 1] as const) {
      const phase = (side > 0 ? 11 : 22) + rng() * 3;
      let n = 0;
      alongSidewalk(road, side, 2.55, step, phase, 4.5, (hit) => {
        n++;
        if (n % 2 === 0) benchPlaces.push(hit);
        else binPlaces.push(hit);
        if (hydrantTick++ % 7 === 0) hydrantPlaces.push(hit);
      });
    }
  }

  for (const p of benchPlaces) {
    paintParts.box(1.9, 0.09, 0.5, C.timber, p.x, SIDEWALK_Y + 0.46, p.z, 0, p.yaw, 0);
    paintParts.box(1.9, 0.4, 0.08, C.timber, p.x - Math.sin(p.yaw) * 0.24, SIDEWALK_Y + 0.68, p.z - Math.cos(p.yaw) * 0.24, -0.16, p.yaw, 0);
    for (const s of [-1, 1]) {
      const ox = Math.sin(p.yaw + Math.PI / 2) * 0.72 * s;
      const oz = Math.cos(p.yaw + Math.PI / 2) * 0.72 * s;
      metal.box(0.08, 0.44, 0.46, C.steelDark, p.x + ox, SIDEWALK_Y + 0.22, p.z + oz, 0, p.yaw, 0);
    }
  }

  for (const p of binPlaces) {
    const color = rng() < 0.5 ? C.tealDeep : 0x3f4a45;
    paintParts.cyl(0.28, 0.24, 0.82, 9, color, p.x, SIDEWALK_Y + 0.41, p.z);
    paintParts.cyl(0.3, 0.3, 0.06, 9, C.steelDark, p.x, SIDEWALK_Y + 0.83, p.z);
    paintParts.cyl(0.2, 0.2, 0.05, 8, 0x1f2422, p.x, SIDEWALK_Y + 0.86, p.z);
  }

  for (const p of hydrantPlaces) {
    paintParts.cyl(0.15, 0.18, 0.55, 8, C.red, p.x, SIDEWALK_Y + 0.28, p.z);
    paintParts.sphere(0.16, C.red, p.x, SIDEWALK_Y + 0.58, p.z, 1, 0.75, 1);
    paintParts.cyl(0.06, 0.06, 0.42, 6, C.red, p.x, SIDEWALK_Y + 0.4, p.z, 0, 0, Math.PI / 2);
    paintParts.cyl(0.2, 0.22, 0.06, 8, C.steelDark, p.x, SIDEWALK_Y + 0.03, p.z);
    addCollider(p.x, p.z, 0.22, 0.7);
  }

  /* ------------------------------------------------------------ parking meters */
  const meterRoad = ROADS.find((r) => r.id === 'ocean')!;
  for (const side of [-1, 1] as const) {
    alongSidewalk(meterRoad, side, 1.05, 7.4, 6, 3.2, (hit) => {
      metal.cyl(0.035, 0.045, 1.1, 6, C.steelDark, hit.x, SIDEWALK_Y + 0.55, hit.z);
      paintParts.box(0.2, 0.32, 0.14, 0x2e3436, hit.x, SIDEWALK_Y + 1.22, hit.z, 0, hit.yaw, 0);
      paintParts.box(0.12, 0.13, 0.02, 0x9fd6c8, hit.x + Math.sin(hit.yaw) * 0.08, SIDEWALK_Y + 1.27, hit.z + Math.cos(hit.yaw) * 0.08, 0, hit.yaw, 0);
    });
  }

  /* ------------------------------------------------------------- bus shelter */
  {
    const sx = 20;
    const sz = 55.6;
    const yaw = Math.PI;
    const base = new THREE.Matrix4().makeRotationY(yaw).setPosition(sx, SIDEWALK_Y, sz);
    // posts
    for (const ox of [-2.1, 0, 2.1]) {
      for (const oz of [-0.75, 0.75]) {
        metal.box(0.1, 2.5, 0.1, C.steelDark, ox, 1.25, oz, 0, 0, 0, base);
      }
    }
    // roof with a slight tilt
    paintParts.box(4.6, 0.12, 1.9, C.cream, 0, 2.56, 0, -0.04, 0, 0, base);
    metal.box(4.7, 0.07, 2.0, C.steel, 0, 2.48, 0, -0.04, 0, 0, base);
    // glass back and sides
    for (const ox of [-2.05, 2.05]) {
      paintParts.add(new THREE.BoxGeometry(0.05, 2.2, 1.5), C.glass, mat(ox, 1.28, 0, 0, 0, 0, 1, 1, 1, base));
    }
    paintParts.add(new THREE.BoxGeometry(4.1, 2.2, 0.05), C.glass, mat(0, 1.28, -0.74, 0, 0, 0, 1, 1, 1, base));
    // bench
    paintParts.box(2.6, 0.09, 0.42, C.timber, 0, 0.5, -0.36, 0, 0, 0, base);
    paintParts.box(2.6, 0.34, 0.07, C.timber, 0, 0.72, -0.56, 0, 0, 0, base);
    for (const ox of [-1.1, 1.1]) metal.box(0.07, 0.5, 0.4, C.steelDark, ox, 0.25, -0.36, 0, 0, 0, base);
    // timetable
    paintParts.box(0.7, 1.0, 0.06, C.cream, 1.55, 1.55, -0.68, 0, 0, 0, base);
    for (let i = 0; i < 6; i++) {
      paintParts.box(0.55, 0.035, 0.01, 0x2a3634, 1.55, 1.85 - i * 0.12, -0.715, 0, 0, 0, base);
    }
    // shelter sign
    paintParts.box(1.1, 0.3, 0.04, C.teal, 0, 2.78, 0.9, 0, 0, 0, base);
    addCollider(sx, sz, 2.3, 2.8);
  }

  /* ------------------------------------------------------- phone booth + post */
  {
    const bx = -30.5;
    const bz = 56.8;
    paintParts.box(0.9, 2.3, 0.9, C.teal, bx, SIDEWALK_Y + 1.15, bz);
    paintParts.add(new THREE.BoxGeometry(0.76, 1.5, 0.02), C.glass, mat(bx, SIDEWALK_Y + 1.35, bz + 0.46));
    paintParts.add(new THREE.BoxGeometry(0.02, 1.5, 0.76), C.glass, mat(bx + 0.46, SIDEWALK_Y + 1.35, bz));
    paintParts.add(new THREE.BoxGeometry(0.02, 1.5, 0.76), C.glass, mat(bx - 0.46, SIDEWALK_Y + 1.35, bz));
    paintParts.box(0.96, 0.14, 0.96, C.tealDeep, bx, SIDEWALK_Y + 2.33, bz);
    paintParts.box(0.6, 0.16, 0.02, C.cream, bx, SIDEWALK_Y + 2.12, bz + 0.47);
    addCollider(bx, bz, 0.62, 2.4);
  }
  {
    const mx = -8;
    const mz = 56.9;
    paintParts.box(0.55, 0.62, 0.42, C.blue, mx, SIDEWALK_Y + 0.95, mz);
    paintParts.box(0.58, 0.07, 0.45, 0x284e6d, mx, SIDEWALK_Y + 1.28, mz);
    paintParts.box(0.34, 0.05, 0.02, 0x152a3c, mx, SIDEWALK_Y + 1.1, mz + 0.22);
    for (const ox of [-0.2, 0.2]) metal.box(0.05, 0.62, 0.05, C.steelDark, mx + ox, SIDEWALK_Y + 0.31, mz);
    addCollider(mx, mz, 0.34, 1.3);
  }

  /* ------------------------------------------------------------- café tables */
  const cafeSpots: Array<{ x: number; z: number; yaw: number }> = [
    { x: -26, z: 41.4, yaw: 0 },
    { x: -20, z: 55.2, yaw: Math.PI },
    { x: 33, z: 41.4, yaw: 0 },
    { x: 60, z: 76.2, yaw: 0 },
  ];
  for (const spot of cafeSpots) {
    const railing = new THREE.Matrix4().makeRotationY(spot.yaw);
    metal.cyl(0.04, 0.05, 0.72, 6, C.steelDark, spot.x, SIDEWALK_Y + 0.36, spot.z);
    paintParts.cyl(0.5, 0.5, 0.05, 12, C.timber, spot.x, SIDEWALK_Y + 0.73, spot.z);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const cx = spot.x + Math.cos(a) * 0.85;
      const cz = spot.z + Math.sin(a) * 0.85;
      paintParts.box(0.4, 0.05, 0.4, C.timber, cx, SIDEWALK_Y + 0.45, cz, 0, -a, 0);
      paintParts.box(0.4, 0.42, 0.05, C.timber, cx + Math.cos(a) * 0.18, SIDEWALK_Y + 0.66, cz + Math.sin(a) * 0.18, 0, -a, 0);
      for (const s of [-1, 1]) {
        metal.box(0.04, 0.45, 0.04, C.steelDark, cx + Math.sin(a) * 0.16 * s, SIDEWALK_Y + 0.22, cz - Math.cos(a) * 0.16 * s);
      }
    }
    // parasol
    cloth.cyl(0.03, 0.03, 2.3, 5, C.steel, spot.x, SIDEWALK_Y + 1.15, spot.z);
    const canopy = new THREE.ConeGeometry(1.35, 0.5, 8, 1, true);
    cloth.add(canopy, iMix(spot.yaw), mat(spot.x, SIDEWALK_Y + 2.25, spot.z));
    void railing;
  }

  /* ------------------------------------------------------ planters + bollards */
  for (const block of BLOCKS) {
    if (block.kind !== 'downtown' && block.kind !== 'shops') continue;
    for (const edge of ['south', 'north'] as const) {
      const z = edge === 'south' ? block.z1 + 1.6 : block.z0 - 1.6;
      for (let x = block.x0 + 4; x < block.x1 - 3; x += 11) {
        if (!clearOfJunctionX(x, 5)) continue;
        if (onRoad(x, z, 0.4)) continue;
        paintParts.box(1.1, 0.5, 0.7, C.concrete, x, SIDEWALK_Y + 0.25, z);
        paintParts.box(0.94, 0.08, 0.54, C.soil, x, SIDEWALK_Y + 0.5, z);
        paintParts.sphere(0.42, C.sage, x - 0.22, SIDEWALK_Y + 0.72, z, 1, 0.8, 0.9);
        paintParts.sphere(0.36, C.leaf, x + 0.24, SIDEWALK_Y + 0.68, z + 0.05, 1, 0.85, 0.9);
      }
    }
  }

  // Bollards along the beach promenade kerb, alternating gaps for access.
  for (let x = -118; x <= 118; x += 3.6) {
    if (Math.abs(x) % 28 < 4) continue;
    if (!clearOfJunctionX(x, 2.4)) continue;
    paintParts.cyl(0.09, 0.11, 0.85, 7, C.steelDark, x, SIDEWALK_Y + 0.42, 93.2);
    paintParts.cyl(0.12, 0.12, 0.05, 7, C.steel, x, SIDEWALK_Y + 0.86, 93.2);
  }

  /* --------------------------------------------------------------- newspaper */
  for (const [x, z, yaw] of [
    [-52.5, 55.9, Math.PI],
    [6.2, 41.1, 0],
    [72.2, 76.3, 0],
  ] as const) {
    for (let i = 0; i < 3; i++) {
      const color = [C.red, C.blue, C.yellow][i];
      paintParts.box(0.36, 0.52, 0.34, color, x + Math.cos(yaw) * i * 0.42, SIDEWALK_Y + 0.26, z + Math.sin(yaw) * i * 0.42, 0, yaw, 0);
      paintParts.add(new THREE.BoxGeometry(0.26, 0.2, 0.01), C.glass, mat(x + Math.cos(yaw) * i * 0.42 + Math.sin(yaw) * 0.18, SIDEWALK_Y + 0.42, z + Math.sin(yaw) * i * 0.42 + Math.cos(yaw) * 0.18, 0, yaw, 0));
    }
  }

  /* ------------------------------------------------------------------ assemble */
  const materials: Record<string, THREE.Material> = {
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.62,
      envMapIntensity: 1.0,
    }),
    paint: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.74,
      metalness: 0.08,
      envMapIntensity: 0.7,
    }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
  };

  const meshes: THREE.Mesh[] = [];
  const batches: Array<[string, THREE.BufferGeometry | null]> = [
    ['metal', metal.build()],
    ['paint', paintParts.build()],
    ['glow', glow.build()],
    ['cloth', cloth.build()],
  ];
  for (const [key, geo] of batches) {
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, materials[key]);
    mesh.castShadow = key === 'metal' || key === 'paint';
    mesh.receiveShadow = true;
    mesh.name = `furniture-${key}`;
    group.add(mesh);
    meshes.push(mesh);
  }

  return {
    group,
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      for (const m of palmMeshes) m.geometry.dispose();
      palmGeoA.dispose();
      palmGeoB.dispose();
      palmMat.dispose();
      for (const mat of Object.values(materials)) mat.dispose();
      for (const sign of signBatches.values()) {
        for (const g of sign.quads) g.dispose();
        sign.texture.dispose();
        sign.mesh?.geometry.dispose();
        (sign.mesh?.material as THREE.Material | undefined)?.dispose();
      }
      group.clear();
    },
  };
}

function iMix(seed: number): number {
  return seed % 2 === 0 ? C.coral : C.teal;
}

function clearOfJunctionX(x: number, margin: number): boolean {
  for (const r of ROADS) {
    if (r.axis !== 'z') continue;
    if (Math.abs(x - r.center) < r.width / 2 + SIDEWALK + margin) return false;
  }
  return true;
}

/* ------------------------------------------------------------- signal masts */

function mast(
  metal: Parts,
  glow: Parts,
  paintParts: Parts,
  x: number,
  z: number,
  armYaw: number,
  armLength: number,
  faceYaw: number,
  phase: 0 | 1,
): void {
  const baseY = SIDEWALK_Y;
  const h = 6.0;
  metal.cyl(0.09, 0.12, h, 7, C.steelDark, x, baseY + h / 2, z);
  metal.cyl(0.19, 0.22, 0.12, 8, C.steelDark, x, baseY + 0.06, z);
  // arm reaching over the carriageway
  const ax = Math.sin(armYaw) * armLength * 0.5;
  const az = Math.cos(armYaw) * armLength * 0.5;
  metal.box(0.13, 0.13, armLength, C.steel, x + ax, baseY + h - 0.15, z + az, 0, armYaw, 0);
  // diagonal brace from the pole up to the arm
  metal.box(0.07, 0.07, 1.5, C.steelDark, x + Math.sin(armYaw) * armLength * 0.2, baseY + h - 0.72, z + Math.cos(armYaw) * armLength * 0.2, 0.7, armYaw, 0);

  // heads hanging from the arm, lenses facing the approaching traffic
  for (let i = 0; i < 3; i++) {
    const t = (i + 1) / 3.4;
    const hx = x + Math.sin(armYaw) * armLength * t;
    const hz = z + Math.cos(armYaw) * armLength * t;
    const hy = baseY + h - 1.35;
    const base = new THREE.Matrix4().makeRotationY(faceYaw).setPosition(hx, hy, hz);

    metal.box(0.36, 1.02, 0.22, 0x2b3133, 0, 0, 0, 0, 0, 0, base);
    paintParts.box(0.5, 1.16, 0.04, 0x1e2426, 0, 0, -0.12, 0, 0, 0, base);
    // hoods
    for (let l = 0; l < 3; l++) {
      paintParts.box(0.3, 0.07, 0.18, 0x1e2426, 0, 0.34 - l * 0.31, 0.16, 0, 0, 0, base);
      const lit = phase === 0 ? l === 2 : l === 0;
      const color = l === 0 ? (lit ? 0xff3b2f : 0x4a1b16) : l === 1 ? (lit ? 0xffb02e : 0x4a3a16) : lit ? 0x3ff07a : 0x164a28;
      if (lit) {
        glow.add(
          new THREE.CylinderGeometry(0.105, 0.105, 0.05, 10),
          color,
          mat(0, 0.31 - l * 0.31, 0.13, Math.PI / 2, 0, 0, 1, 1, 1, base),
        );
      } else {
        paintParts.add(
          new THREE.CylinderGeometry(0.105, 0.105, 0.05, 10),
          color,
          mat(0, 0.31 - l * 0.31, 0.13, Math.PI / 2, 0, 0, 1, 1, 1, base),
        );
      }
    }
    // pedestrian signal on the pole-side head
    if (i === 0) {
      paintParts.box(0.26, 0.34, 0.16, 0x1e2426, 0, -0.95, 0, 0, 0, 0, base);
      glow.box(0.14, 0.14, 0.02, 0xff7a3a, 0, -0.95, 0.09, 0, 0, 0, base);
    }
  }
}

/* -------------------------------------------------------------- name blades */

interface NameBatch {
  quads: THREE.BufferGeometry[];
  texture: THREE.CanvasTexture;
  mesh?: THREE.Mesh;
}

const signBatches = new Map<string, NameBatch>();

function addNameSign(
  group: THREE.Group,
  name: string,
  x: number,
  z: number,
  yaw: number,
): void {
  let batch = signBatches.get(name);
  if (!batch) {
    batch = { quads: [], texture: nameTexture(name) };
    signBatches.set(name, batch);
  }
  const y = SIDEWALK_Y + 3.55;
  const w = 1.9;
  const h = 0.46;
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  const px = -dz;
  const pz = dx;
  const geo = new THREE.BufferGeometry();
  const a = [x - px * (w / 2), y - h / 2, z - pz * (w / 2)];
  const b = [x + px * (w / 2), y - h / 2, z + pz * (w / 2)];
  const c = [x + px * (w / 2), y + h / 2, z + pz * (w / 2)];
  const d = [x - px * (w / 2), y + h / 2, z - pz * (w / 2)];
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]),
      3,
    ),
  );
  geo.setAttribute(
    'uv',
    new THREE.BufferAttribute(
      new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]),
      2,
    ),
  );
  geo.computeVertexNormals();
  batch.quads.push(geo);

  if (!batch.mesh) {
    const material = new THREE.MeshStandardMaterial({
      map: batch.texture,
      roughness: 0.6,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const merged = mergeGeometries(batch.quads, false);
    if (merged) {
      for (const g of batch.quads) g.dispose();
      batch.quads.length = 0;
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = `street-name-${name}`;
      mesh.castShadow = true;
      group.add(mesh);
      batch.mesh = mesh;
    }
  } else {
    // Rebuild this batch with the extra blade merged in.
    const material = batch.mesh.material as THREE.Material;
    const geoList = [batch.mesh.geometry, ...batch.quads];
    const merged = mergeGeometries(geoList, false);
    for (const g of batch.quads) g.dispose();
    batch.quads.length = 0;
    if (merged) {
      batch.mesh.geometry.dispose();
      batch.mesh.geometry = merged;
    }
    void material;
  }
}
