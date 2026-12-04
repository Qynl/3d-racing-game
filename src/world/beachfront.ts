/**
 * The working beach: lifeguard tower, surf club, changing huts, boardwalk, umbrellas,
 * loungers, a volleyball net, showers, and all the small evidence that people were
 * here this afternoon. Everything is procedural and merged into a handful of draws,
 * and every Y is sampled from the live heightfield so it survives a terrain reshape.
 */
import * as THREE from 'three';
import { PALETTE, SEA_LEVEL } from '../config';
import { CITY_BOUNDS } from './cityplan';
import { mulberry32 } from '../engine/noise';
import type { Heightfield } from './heightfield';
import type { Collider, WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ palette */

const C = {
  timber: PALETTE.timber,
  timberLight: PALETTE.timberLight,
  timberDark: 0x5d4630,
  paintWhite: 0xe4dcc8,
  paintCream: 0xd9cdb2,
  coral: 0xc9604a,
  coralLight: 0xdd8468,
  teal: 0x2f7b74,
  tealLight: 0x4a9a90,
  sage: 0x7f8d68,
  orange: 0xd97a3c,
  rope: PALETTE.rope,
  metal: 0x6d7578,
  metalLight: 0x99a3a5,
  canvasCream: 0xefe0c2,
  net: 0xe8e2d2,
  glass: 0x8fb6b8,
  shadow: 0x9d8663,
  sandDark: 0xc2a97f,
};

/* --------------------------------------------------------------- geometry kit */

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const CYL6 = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
const CONE = new THREE.ConeGeometry(0.5, 1, 10);
const SPHERE = new THREE.SphereGeometry(0.5, 12, 9);
const TORUS = new THREE.TorusGeometry(0.5, 0.12, 6, 14);

/** Accumulates transformed primitives with baked vertex colours. */
class Kit {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];
  private c = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  add(
    geo: THREE.BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): this {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.v.set(x, y, z);
    this.s.set(sx, sy, sz);
    this.m.compose(this.v, this.q, this.s);
    const g = geo.clone();
    g.applyMatrix4(this.m);
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const base = this.pos.length / 3;
    this.c.setHex(color);
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    const index = g.index;
    if (index) {
      for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    }
    g.dispose();
    return this;
  }

  box(
    w: number,
    h: number,
    d: number,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    return this.add(BOX, color, x, y, z, rx, ry, rz, w, h, d);
  }

  cyl(
    rt: number,
    rb: number,
    h: number,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    base: THREE.BufferGeometry = CYL,
  ) {
    // base cylinder is 0.5 radius top and bottom, unit height: emulate taper by stacking
    if (Math.abs(rt - rb) < 1e-4) {
      return this.add(base, color, x, y, z, rx, ry, rz, rt * 2, h, rt * 2);
    }
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const r0 = rb + (rt - rb) * t0;
      const r1 = rb + (rt - rb) * t1;
      const r = (r0 + r1) * 0.5;
      const yy = y - h * 0.5 + h * (t0 + t1) * 0.5;
      this.add(base, color, x, yy, z, rx, ry, rz, r * 2, h / steps, r * 2);
    }
    return this;
  }

  sphere(r: number, color: number, x: number, y: number, z: number, sy = 1, sx = 1, sz = 1) {
    return this.add(SPHERE, color, x, y, z, 0, 0, 0, r * 2 * sx, r * 2 * sy, r * 2 * sz);
  }

  cone(r: number, h: number, color: number, x: number, y: number, z: number, ry = 0) {
    return this.add(CONE, color, x, y, z, 0, ry, 0, r * 2, h, r * 2);
  }

  /** Raw triangle with a computed face normal — used for the umbrella canopies. */
  tri(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    color: number,
  ): this {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const base = this.pos.length / 3;
    this.c.setHex(color);
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let i = 0; i < 3; i++) {
      this.nor.push(nx, ny, nz);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    this.idx.push(base, base + 1, base + 2);
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }

  get empty(): boolean {
    return this.pos.length === 0;
  }
}

/* --------------------------------------------------------------- sign textures */

function signMaterial(text: string, bg: string, fg: string, w = 512, h = 160): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(h * 0.4)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(text, w / 2, h / 2 + 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map: tex, transparent: false, toneMapped: true });
}

function chalkMaterial(): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#26302c';
  ctx.fillRect(0, 0, 384, 256);
  ctx.strokeStyle = 'rgba(240,236,220,0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, 360, 232);
  ctx.fillStyle = '#f2ecd8';
  ctx.textAlign = 'center';
  ctx.font = 'italic 700 42px Georgia, serif';
  ctx.fillText('TODAY', 192, 66);
  ctx.font = '500 27px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('small swell 1–2 ft', 192, 118);
  ctx.fillText('offshore till 5', 192, 156);
  ctx.fillText('boards  ·  wax  ·  cold water', 192, 200);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex });
}

function netMaterial(): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  ctx.strokeStyle = 'rgba(244,240,228,0.95)';
  ctx.lineWidth = 2.4;
  for (let x = 0; x <= 256; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.25,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

/* --------------------------------------------------------------------- build */

export function buildBeachfront(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = mulberry32(Math.floor(ctx.rng() * 1e9));
  const group = new THREE.Group();
  group.name = 'beachfront';

  const kit = new Kit();
  const colliders = ctx.colliders;

  const addBox = (x: number, z: number, hx: number, hz: number, rot: number, h: number) => {
    const col: Collider = { x, z, r: Math.hypot(hx, hz), box: { hx, hz, rot }, h };
    colliders.push(col);
  };

  /** z where the sand first falls to this height, scanning seaward. */
  const sandZ = (x: number, targetH: number, z0 = 100, z1 = 152): number => {
    for (let z = z0; z <= z1; z += 0.4) {
      if (hf.heightAt(x, z) <= targetH) return z;
    }
    return z1;
  };
  const hAt = (x: number, z: number) => hf.heightAt(x, z);
  /**
   * Beach furniture sits on the sand, never on the new promenade, kerb or road.
   * The city owns everything north of CITY_BOUNDS.z1, so clamp seaward of it.
   */
  const sandPoint = (x: number, targetH: number, back: number): number =>
    Math.max(100.6, sandZ(x, targetH) - back);

  /* ------------------------------------------------------------ boardwalk */
  const BW_Z = 106.4;
  const BW_FROM = CITY_BOUNDS.x0 + 5;
  const BW_TO = CITY_BOUNDS.x1 - 5;
  const bwDry = (x: number, z: number): boolean => hAt(x, z) > SEA_LEVEL + 0.24;
  for (let x = BW_FROM; x <= BW_TO; x += 0.34) {
    const z = BW_Z + Math.sin(x * 0.021) * 0.7;
    const h = hAt(x, z);
    if (!bwDry(x, z)) continue;
    const tilt = Math.atan2(hAt(x + 0.6, z) - hAt(x - 0.6, z), 1.2);
    const shade = 0.88 + rng() * 0.24;
    const col = new THREE.Color(C.paintCream).multiplyScalar(shade).getHex();
    kit.box(0.3, 0.075, 2.7, col, x, h + 0.1, z, 0, 0, tilt);
  }
  // stringers, posts and the rope fence on the landward side
  for (let x = BW_FROM; x <= BW_TO; x += 2.6) {
    const z = BW_Z + Math.sin(x * 0.021) * 0.7;
    if (!bwDry(x, z) || !bwDry(x + 2.6, z)) continue;
    const h = hAt(x, z);
    kit.box(2.6, 0.14, 0.16, C.timberDark, x + 1.3, h + 0.02, z - 0.95);
    kit.box(2.6, 0.14, 0.16, C.timberDark, x + 1.3, h + 0.02, z + 0.95);
  }
  for (let x = BW_FROM; x <= BW_TO; x += 4.2) {
    const z = BW_Z - 1.55;
    if (!bwDry(x, z)) continue;
    const h = hAt(x, z);
    kit.cyl(0.075, 0.09, 1.05, C.timber, x, h + 0.5, z);
    kit.sphere(0.085, C.timberDark, x, h + 1.03, z);
    if (x % 8.4 < 4.2) {
      kit.cyl(0.022, 0.022, 4.2, C.rope, x + 2.1, h + 0.82, z, 0, 0, Math.PI / 2);
      kit.cyl(0.022, 0.022, 4.2, C.rope, x + 2.1, h + 0.52, z, 0, 0, Math.PI / 2);
    }
  }

  /* ---------------------------------------------------------- lifeguard tower */
  {
    const x = 18;
    const z = sandPoint(x, 1.5, 5);
    const g = hAt(x, z);
    const deckY = g + 2.15;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        kit.cyl(0.1, 0.12, 2.3, C.timber, x + sx * 1.35, g + 1.15, z + sz * 1.05);
      }
    }
    // cross bracing
    kit.cyl(0.06, 0.06, 3.5, C.timberDark, x, g + 0.75, z - 1.05, 0, 0, 0.72);
    kit.cyl(0.06, 0.06, 3.5, C.timberDark, x, g + 0.75, z - 1.05, 0, 0, -0.72);
    kit.box(3.2, 0.16, 2.5, C.timberLight, x, deckY, z);
    // railings
    for (const sx of [-1, 1]) {
      kit.box(0.09, 0.85, 0.09, C.paintWhite, x + sx * 1.5, deckY + 0.5, z - 1.15);
      kit.box(0.09, 0.85, 0.09, C.paintWhite, x + sx * 1.5, deckY + 0.5, z + 1.15);
    }
    kit.box(3.1, 0.08, 0.08, C.paintWhite, x, deckY + 0.9, z - 1.15);
    kit.box(3.1, 0.08, 0.08, C.paintWhite, x, deckY + 0.9, z + 1.15);
    kit.box(0.08, 0.08, 2.3, C.paintWhite, x - 1.5, deckY + 0.9, z);
    kit.box(0.08, 0.08, 2.3, C.paintWhite, x + 1.5, deckY + 0.9, z);
    // little cabin under a hip roof
    kit.box(2.5, 1.55, 1.9, C.paintCream, x, deckY + 0.78, z);
    kit.box(0.72, 0.95, 0.07, C.teal, x + 0.45, deckY + 0.48, z + 0.97);
    kit.box(0.62, 0.55, 0.05, C.glass, x - 0.55, deckY + 0.95, z + 0.97);
    kit.cone(2.25, 0.75, C.coral, x, deckY + 1.95, z, Math.PI / 4);
    // ladder, flag, rescue board
    for (let i = 0; i < 5; i++) {
      kit.box(0.5, 0.05, 0.06, C.timberLight, x + 1.5, g + 0.35 + i * 0.42, z + 1.3);
    }
    kit.cyl(0.045, 0.045, 3.2, C.paintWhite, x - 1.45, deckY + 2.3, z - 1.0);
    kit.box(0.75, 0.42, 0.03, C.orange, x - 1.09, deckY + 3.55, z - 1.0, 0, 0, -0.1);
    kit.add(BOX, C.orange, x + 2.05, g + 1.0, z + 1.1, 0.12, 0.5, 0.2, 0.55, 2.0, 0.09);
    addBox(x, z, 1.7, 1.5, 0, 3.4);
  }

  /* -------------------------------------------------------------- surf club */
  {
    const x = -42;
    const z = sandPoint(x, 2.6, 7);
    const g = hAt(x, z);
    // floor + frame
    kit.box(7.6, 0.2, 4.6, C.timberLight, x, g + 0.12, z);
    kit.box(7.6, 0.22, 0.22, C.timberDark, x, g + 0.3, z + 2.2);
    for (const sx of [-3.7, 3.7]) {
      for (const sz of [-2.2, 2.2]) kit.cyl(0.1, 0.1, 2.7, C.timber, x + sx, g + 1.4, z + sz);
    }
    // back and side walls, open front
    kit.box(7.6, 2.6, 0.14, C.paintCream, x, g + 1.45, z - 2.2);
    kit.box(0.14, 2.6, 4.4, C.paintCream, x - 3.7, g + 1.45, z);
    kit.box(0.14, 2.6, 4.4, C.paintCream, x + 3.7, g + 1.45, z);
    // gable roof
    kit.box(8.4, 0.14, 2.9, C.metal, x, g + 3.0, z - 1.2, 0.32, 0, 0);
    kit.box(8.4, 0.14, 2.9, C.metal, x, g + 3.0, z + 1.2, -0.32, 0, 0);
    kit.box(8.5, 0.1, 0.12, C.metalLight, x, g + 3.4, z);
    // counter
    kit.box(6.0, 0.9, 0.6, C.timber, x, g + 0.62, z + 1.9);
    kit.box(6.2, 0.09, 0.75, C.timberLight, x, g + 1.12, z + 1.9);
    // board rack with boards
    const boardCols = [C.paintCream, C.coral, C.teal, C.canvasCream, C.coralLight, C.tealLight];
    for (let i = 0; i < 6; i++) {
      const bx = x - 2.7 + i * 0.62;
      kit.add(BOX, boardCols[i], bx, g + 0.75, z - 1.55, 0.06, 0.12 + i * 0.02, 0.08, 0.5, 2.0, 0.06);
      kit.add(BOX, C.paintCream, bx, g + 0.75, z - 1.55, 0.06, 0.12 + i * 0.02, 0.08, 0.08, 1.95, 0.07);
    }
    // hose reel, bell, bench
    kit.cyl(0.32, 0.32, 0.16, C.teal, x + 3.0, g + 0.55, z + 2.0, Math.PI / 2, 0, 0);
    kit.cyl(0.3, 0.3, 0.04, C.paintCream, x + 3.0, g + 0.55, z + 2.09, Math.PI / 2, 0, 0);
    kit.sphere(0.11, C.orange, x - 3.0, g + 2.5, z + 2.25);
    kit.box(0.06, 0.4, 0.06, C.metal, x - 3.0, g + 2.7, z + 2.25);
    kit.box(2.0, 0.09, 0.5, C.timber, x + 1.0, g + 0.55, z + 2.4);
    addBox(x, z, 3.85, 2.3, 0, 3.2);
  }

  /* ------------------------------------------------------------ changing huts */
  const hutXs = [-110, -74, 74, 110];
  hutXs.forEach((x, i) => {
    const z = sandPoint(x, 2.7, 6);
    const g = hAt(x, z);
    kit.box(2.2, 0.16, 2.0, C.timberLight, x, g + 0.08, z);
    kit.box(2.2, 2.2, 2.0, i % 2 === 0 ? C.teal : C.coral, x, g + 1.22, z);
    kit.box(0.8, 1.75, 0.09, C.paintCream, x, g + 1.02, z + 1.02);
    kit.box(0.9, 1.85, 0.06, i % 2 === 0 ? C.coral : C.teal, x, g + 1.03, z + 1.07);
    kit.box(0.06, 0.06, 0.12, C.metalLight, x + 0.32, g + 1.0, z + 1.12);
    kit.box(2.7, 0.12, 2.5, C.metal, x, g + 2.45, z, 0.1, 0, 0);
    kit.box(2.7, 0.12, 2.5, C.metal, x, g + 2.45, z, -0.1, 0, 0);
    kit.cyl(0.05, 0.05, 0.5, C.paintWhite, x - 0.9, g + 0.5, z + 1.35);
    addBox(x, z, 1.15, 1.05, 0, 2.6);
  });

  /* ------------------------------------------------------------- umbrellas */
  const umbrellaCols = [C.coral, C.teal, C.canvasCream, C.coralLight, C.tealLight, C.sage];
  for (let i = 0; i < 6; i++) {
    const x = -104 + i * 41 + (rng() - 0.5) * 12;
    const z = sandPoint(x, 1.2, 6) - rng() * 9;
    const g = hAt(x, z);
    const lean = (rng() - 0.5) * 0.18;
    kit.cyl(0.045, 0.055, 2.1, C.paintWhite, x, g + 1.05, z, lean, 0, lean * 0.6);
    const col = umbrellaCols[i % umbrellaCols.length];
    const topY = g + 2.18;
    const edgeY = g + 1.8;
    const radius = 1.85;
    const segments = 10;
    for (let s = 0; s < segments; s++) {
      const a0 = (s / segments) * Math.PI * 2;
      const a1 = ((s + 1) / segments) * Math.PI * 2;
      const x0 = x + Math.cos(a0) * radius + lean * 0.8;
      const z0 = z + Math.sin(a0) * radius;
      const x1 = x + Math.cos(a1) * radius + lean * 0.8;
      const z1 = z + Math.sin(a1) * radius;
      const panel = s % 2 === 0 ? col : C.paintCream;
      kit.tri(x, topY, z, x0, edgeY, z0, x1, edgeY, z1, panel);
      kit.tri(x, topY, z, x1, edgeY, z1, x0, edgeY, z0, C.timberDark);
      // little hanging valance at the edge
      kit.tri(x0, edgeY, z0, x1, edgeY, z1, x1, edgeY - 0.16, z1, panel);
      kit.tri(x0, edgeY, z0, x1, edgeY - 0.16, z1, x0, edgeY - 0.16, z0, panel);
    }
    kit.sphere(0.07, C.timberDark, x, topY + 0.14, z);
    colliders.push({ x, z, r: 0.14, h: 2.2 });

    // lounger beside it
    const lx = x + 1.5;
    const lz = z + 0.6;
    const lg = hAt(lx, lz);
    kit.box(0.62, 0.07, 1.7, C.timberLight, lx, lg + 0.36, lz, -0.06, 0, 0);
    kit.box(0.62, 0.07, 0.75, C.timberLight, lx, lg + 0.62, lz - 1.05, -0.55, 0, 0);
    for (const sx of [-0.26, 0.26]) {
      kit.box(0.06, 0.34, 0.06, C.metal, lx + sx, lg + 0.18, lz + 0.7);
      kit.box(0.06, 0.34, 0.06, C.metal, lx + sx, lg + 0.18, lz - 0.7);
    }
    kit.box(0.58, 0.05, 1.6, i % 2 === 0 ? C.paintCream : C.tealLight, lx, lg + 0.41, lz);

    // towel
    if (i % 2 === 0) {
      const tx = x - 2.2;
      const tz = z + 1.1;
      kit.box(0.9, 0.02, 1.6, C.coral, tx, hAt(tx, tz) + 0.03, tz, 0, rng(), 0);
      kit.box(0.9, 0.02, 0.14, C.paintCream, tx, hAt(tx, tz) + 0.04, tz + 0.5, 0, rng(), 0);
      kit.box(0.9, 0.02, 0.14, C.paintCream, tx, hAt(tx, tz) + 0.04, tz - 0.5, 0, rng(), 0);
    }
  }

  /* ---------------------------------------------------------- volleyball net */
  let netMesh: THREE.Mesh | null = null;
  {
    const x = 52;
    const z = sandPoint(x, 1.6, 9);
    const g = hAt(x, z);
    for (const sx of [-4, 4]) {
      kit.cyl(0.07, 0.09, 2.55, C.timber, x + sx, g + 1.28, z);
      kit.sphere(0.09, C.timberDark, x + sx, g + 2.55, z);
      colliders.push({ x: x + sx, z, r: 0.14, h: 2.6 });
    }
    const net = new THREE.Mesh(new THREE.PlaneGeometry(8, 0.95), netMaterial());
    net.position.set(x, g + 2.0, z);
    group.add(net);
    netMesh = net;
    kit.box(8, 0.09, 0.09, C.paintWhite, x, g + 2.5, z);
    kit.box(8, 0.09, 0.09, C.paintWhite, x, g + 1.5, z);
  }

  /* ------------------------------------------------------------- shower + tap */
  {
    const x = -20;
    const z = sandPoint(x, 2.2, 4);
    const g = hAt(x, z);
    kit.box(1.5, 0.1, 1.5, C.timberLight, x, g + 0.05, z);
    kit.cyl(0.06, 0.075, 2.2, C.metal, x, g + 1.15, z);
    kit.cyl(0.02, 0.02, 0.42, C.metalLight, x + 0.2, g + 2.24, z, 0, 0, Math.PI / 2);
    kit.cyl(0.13, 0.05, 0.1, C.metalLight, x + 0.42, g + 2.2, z);
    kit.box(0.5, 0.55, 0.08, C.teal, x - 0.1, g + 1.6, z + 0.32);
    colliders.push({ x, z, r: 0.35, h: 2.2 });
  }

  /* --------------------------------------------------------- bins, buoy, tap */
  {
    const binSpots: Array<[number, number]> = [
      [-30, 2.4],
      [36, 2.4],
    ];
    for (const [bx, target] of binSpots) {
      const bz = sandPoint(bx, target, 3);
      const g = hAt(bx, bz);
      kit.cyl(0.3, 0.28, 0.95, C.teal, bx, g + 0.48, bz);
      kit.cyl(0.34, 0.34, 0.08, C.timberDark, bx, g + 0.98, bz);
      kit.box(0.24, 0.1, 0.02, C.paintCream, bx, g + 0.7, bz + 0.29);
      colliders.push({ x: bx, z: bz, r: 0.36, h: 1 });
    }

    const rx = 6;
    const rz = sandPoint(rx, 1.3, 4);
    const rg = hAt(rx, rz);
    kit.cyl(0.07, 0.09, 1.7, C.timber, rx, rg + 0.85, rz);
    kit.add(TORUS, C.orange, rx, rg + 1.35, rz, 0, 0, 0, 0.62, 0.62, 0.62);
    kit.add(TORUS, C.paintCream, rx, rg + 1.35, rz, 0, 0, 0, 0.5, 0.5, 0.5);
    colliders.push({ x: rx, z: rz, r: 0.2, h: 1.7 });
  }

  /* ------------------------------------------------------------- sandcastle */
  {
    const x = 34;
    const z = sandPoint(x, 0.9, 5);
    const g = hAt(x, z);
    kit.cyl(0.38, 0.45, 0.3, C.sandDark, x, g + 0.15, z);
    for (const [dx, dz, r] of [
      [-0.28, 0.1, 0.16],
      [0.26, 0.05, 0.18],
      [0.0, -0.26, 0.15],
    ]) {
      kit.cyl(r, r * 1.15, 0.42, C.sandDark, x + dx, g + 0.4, z + dz);
      kit.cone(r * 1.2, 0.26, C.sandDark, x + dx, g + 0.72, z + dz);
    }
    kit.cyl(0.24, 0.26, 0.16, C.coral, x + 0.6, g + 0.08, z + 0.4);
    kit.cyl(0.03, 0.03, 0.3, C.paintWhite, x + 0.6, g + 0.2, z + 0.4, 0.5, 0, 0.4);
    kit.box(0.18, 0.022, 0.24, C.paintWhite, x + 0.72, g + 0.12, z + 0.52, 0, 0.4, 0);
  }

  /* ----------------------------------------------------------------- kayak */
  {
    const x = -12;
    const z = sandPoint(x, 0.7, 3);
    const g = hAt(x, z);
    kit.add(SPHERE, C.coral, x, g + 0.14, z, 0, 0.45, 0, 0.72, 0.28, 3.4);
    kit.add(SPHERE, C.paintCream, x, g + 0.2, z, 0, 0.45, 0, 0.62, 0.12, 2.6);
    kit.cyl(0.03, 0.03, 2.3, C.paintWhite, x + 0.6, g + 0.3, z + 0.9, 0, 0.9, 0);
    colliders.push({ x, z, r: 0.9, h: 0.6 });
  }

  /* ----------------------------------------------------- bollards at car park */
  for (let x = CITY_BOUNDS.x0 + 6; x <= CITY_BOUNDS.x1 - 6; x += 12) {
    const z = 100.6;
    const g = hAt(x, z);
    if (g < SEA_LEVEL + 0.2) continue;
    kit.cyl(0.12, 0.14, 0.75, C.timber, x, g + 0.36, z);
    kit.sphere(0.14, C.timberDark, x, g + 0.74, z, 0.7);
    colliders.push({ x, z, r: 0.16, h: 0.8 });
  }

  /* -------------------------------------------------------------- footprints */
  for (let trail = 0; trail < 2; trail++) {
    let fx = trail === 0 ? -4 : 24;
    let fz = 128;
    for (let i = 0; i < 26; i++) {
      const side = i % 2 === 0 ? 0.16 : -0.16;
      const z = fz + i * 0.62;
      const x = fx + side;
      const g = hAt(x, z);
      if (g < 0.05) break;
      kit.add(BOX, C.shadow, x, g + 0.012, z, 0, 0.35, 0, 0.14, 0.012, 0.26);
      if (i % 3 === 0) {
        fx += 0.18 * (trail === 0 ? 1 : -1);
        fz += 0.1;
      }
    }
  }

  /* ----------------------------------------------------------------- bucket */
  {
    const x = 36.2;
    const z = sandPoint(x, 1.0, 4.2);
    kit.cyl(0.16, 0.12, 0.24, C.coral, x, hAt(x, z) + 0.12, z);
    kit.box(0.03, 0.4, 0.03, C.paintCream, x + 0.18, hAt(x, z) + 0.1, z + 0.1, 0, 0, 0.7);
  }

  /* -------------------------------------------------------------- signage */
  const signs: Array<{ text: string; bg: string; fg: string; x: number; y: number; z: number; w: number; h: number; posts: boolean }> = [
    { text: 'KŌLEA BAY', bg: '#e7dcc4', fg: '#2a4a45', x: -62, y: 2.3, z: sandPoint(-62, 2.2, 2), w: 2.6, h: 0.85, posts: true },
    { text: 'SURF CLUB', bg: '#2f7b74', fg: '#f0e6d0', x: -42, y: 3.3, z: sandPoint(-42, 2.6, 4.85), w: 2.1, h: 0.62, posts: false },
    { text: 'NO GLASS ON THE SAND', bg: '#d9cdb2', fg: '#5a3a2a', x: 44, y: 1.6, z: sandPoint(44, 1.9, 2.6), w: 1.55, h: 0.46, posts: true },
  ];
  for (const s of signs) {
    const g = hAt(s.x, s.z);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), signMaterial(s.text, s.bg, s.fg));
    board.position.set(s.x, g + s.y, s.z);
    group.add(board);
    if (s.posts) {
      kit.cyl(0.05, 0.055, s.y, C.timber, s.x - s.w * 0.36, g + s.y * 0.5, s.z);
      kit.cyl(0.05, 0.055, s.y, C.timber, s.x + s.w * 0.36, g + s.y * 0.5, s.z);
    }
  }

  // surf club chalkboard leaning inside the shack
  {
    const z = sandPoint(-42, 2.6, 7);
    const g = hAt(-42, z);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.85), chalkMaterial());
    board.position.set(-40.2, g + 1.3, z + 2.24);
    board.rotation.y = 0.04;
    group.add(board);
  }

  /* ------------------------------------------------ beach dressing, full width */
  {
    const beachOk = (x: number, z: number): boolean => hAt(x, z) > SEA_LEVEL + 0.3;
    const sandLine = (x: number, targetH: number, back: number): number =>
      Math.max(101.4, sandZ(x, targetH) - back);

    /** One parasol plus the lounger and towel that belong to it. */
    const seat = (x: number, z: number, tintCol: number, stripe: number): void => {
      if (!beachOk(x, z)) return;
      const g = hAt(x, z);
      const lean = (rng() - 0.5) * 0.16;
      kit.cyl(0.045, 0.055, 2.05, C.paintWhite, x, g + 1.02, z, lean, 0, lean * 0.5);
      const topY = g + 2.12;
      const edgeY = g + 1.74;
      const radius = 1.8;
      for (let s = 0; s < 10; s++) {
        const a0 = (s / 10) * Math.PI * 2;
        const a1 = ((s + 1) / 10) * Math.PI * 2;
        const x0 = x + Math.cos(a0) * radius + lean * 0.8;
        const z0 = z + Math.sin(a0) * radius;
        const x1 = x + Math.cos(a1) * radius + lean * 0.8;
        const z1 = z + Math.sin(a1) * radius;
        const panel = s % 2 === 0 ? tintCol : stripe;
        kit.tri(x, topY, z, x0, edgeY, z0, x1, edgeY, z1, panel);
        kit.tri(x, topY, z, x1, edgeY, z1, x0, edgeY, z0, C.timberDark);
        kit.tri(x0, edgeY, z0, x1, edgeY, z1, x1, edgeY - 0.16, z1, panel);
        kit.tri(x0, edgeY, z0, x1, edgeY - 0.16, z1, x0, edgeY - 0.16, z0, panel);
      }
      kit.sphere(0.07, C.timberDark, x, topY + 0.13, z);
      colliders.push({ x, z, r: 0.14, h: 2.1 });

      const lx = x + 1.55;
      const lz = z + 0.55;
      if (beachOk(lx, lz)) {
        const lg = hAt(lx, lz);
        kit.box(0.62, 0.07, 1.7, C.timberLight, lx, lg + 0.36, lz, -0.06, 0, 0);
        kit.box(0.62, 0.07, 0.75, C.timberLight, lx, lg + 0.62, lz - 1.05, -0.55, 0, 0);
        for (const sx of [-0.26, 0.26]) {
          kit.box(0.06, 0.34, 0.06, C.metal, lx + sx, lg + 0.18, lz + 0.7);
          kit.box(0.06, 0.34, 0.06, C.metal, lx + sx, lg + 0.18, lz - 0.7);
        }
        kit.box(0.58, 0.05, 1.6, stripe, lx, lg + 0.41, lz);
      }
    };

    // A second and third row of parasols, spaced along the whole bay.
    const palettes: Array<[number, number]> = [
      [C.coral, C.paintCream],
      [C.teal, C.canvasCream],
      [C.canvasCream, C.coral],
      [C.tealLight, C.paintCream],
      [C.sage, C.canvasCream],
      [C.coralLight, C.teal],
    ];
    for (let x = CITY_BOUNDS.x0 + 12; x <= CITY_BOUNDS.x1 - 12; x += 17) {
      const jitter = (rng() - 0.5) * 7;
      const z = sandLine(x + jitter, 1.5, 7);
      const pair = palettes[Math.abs(Math.round(x / 21)) % palettes.length];
      seat(x + jitter, z, pair[0], pair[1]);
      if (rng() < 0.55) {
        const x2 = x + jitter + 4.6;
        const z2 = z + (rng() - 0.5) * 5;
        seat(x2, z2, pair[1], pair[0]);
      }
    }

    // Compact lifeguard towers at the quiet ends of the bay.
    const tower = (x: number): void => {
      const z = sandLine(x, 1.7, 6);
      if (!beachOk(x, z)) return;
      const g = hAt(x, z);
      const deckY = g + 1.95;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) kit.cyl(0.09, 0.11, 2.1, C.timber, x + sx * 1.1, g + 1.05, z + sz * 0.9);
      }
      kit.box(2.6, 0.14, 2.1, C.timberLight, x, deckY, z);
      kit.box(2.0, 1.35, 1.6, C.paintCream, x, deckY + 0.7, z);
      kit.box(0.62, 0.72, 0.06, C.teal, x + 0.3, deckY + 0.55, z + 0.82);
      kit.cone(1.85, 0.62, C.coral, x, deckY + 1.7, z, Math.PI / 4);
      for (const sz of [-1, 1]) kit.box(2.5, 0.06, 0.06, C.paintWhite, x, deckY + 0.66, z + sz * 0.98);
      kit.cyl(0.04, 0.04, 2.6, C.paintWhite, x - 1.2, deckY + 2.1, z - 0.8);
      kit.box(0.62, 0.36, 0.03, C.orange, x - 0.9, deckY + 3.2, z - 0.8);
      addBox(x, z, 1.35, 1.15, 0, 3.1);
    };
    tower(-98);
    tower(138);

    // Dune grass along the back of the beach, so the sand edge is not a hard seam.
    for (let i = 0; i < 120; i++) {
      const x = CITY_BOUNDS.x0 + 8 + rng() * (CITY_BOUNDS.x1 - CITY_BOUNDS.x0 - 16);
      const z = 100.9 + rng() * 2.6;
      const g = hAt(x, z);
      if (g < SEA_LEVEL + 0.3) continue;
      const blades = 5 + Math.floor(rng() * 4);
      const green = rng() < 0.5 ? C.sage : 0x9aa06a;
      for (let b = 0; b < blades; b++) {
        const bx = x + (rng() - 0.5) * 1.1;
        const bz = z + (rng() - 0.5) * 1.1;
        const h = 0.35 + rng() * 0.55;
        kit.box(0.026, h, 0.026, green, bx, g + h / 2, bz, (rng() - 0.5) * 0.3, 0, (rng() - 0.5) * 0.35);
      }
    }

    // Paths down to the water from the promenade.
    for (const px of [-148, -112, 32, 74, 118, 158]) {
      const zStart = 99.4;
      const zEnd = 106.2;
      for (let z = zStart; z < zEnd; z += 0.62) {
        const g = hAt(px, z + 0.3);
        if (g < SEA_LEVEL + 0.2) break;
        kit.box(2.4, 0.07, 0.56, C.paintCream, px, g + 0.06, z + 0.3, 0, 0, Math.atan2(hAt(px + 0.6, z) - hAt(px - 0.6, z), 1.2));
      }
    }

    // Low dune lights along the promenade edge.
    for (let x = CITY_BOUNDS.x0 + 10; x <= CITY_BOUNDS.x1 - 10; x += 26) {
      const z = 100.9;
      const g = hAt(x, z);
      if (g < SEA_LEVEL + 0.2) continue;
      kit.cyl(0.05, 0.06, 2.1, C.timberDark, x, g + 1.05, z);
      kit.box(0.18, 0.3, 0.18, 0xfff0c8, x, g + 2.2, z);
      kit.box(0.24, 0.06, 0.24, C.metal, x, g + 2.38, z);
    }

    // Driftwood and shells at the waterline.
    for (let i = 0; i < 14; i++) {
      const x = CITY_BOUNDS.x0 + 10 + rng() * (CITY_BOUNDS.x1 - CITY_BOUNDS.x0 - 20);
      const z = 112 + rng() * 10;
      const g = hAt(x, z);
      if (g < SEA_LEVEL + 0.12) continue;
      if (rng() < 0.55) {
        const len = 1.2 + rng() * 2.4;
        kit.cyl(0.09, 0.13, len, 0x8a7358, x, g + 0.11, z, 0, rng() * Math.PI, Math.PI / 2);
        kit.cyl(0.06, 0.08, len * 0.4, 0x9c8365, x + len * 0.25, g + 0.18, z + 0.15, 0, rng() * Math.PI, Math.PI / 2 + 0.3);
      } else {
        for (let s = 0; s < 5; s++) {
          kit.sphere(0.07 + rng() * 0.05, rng() < 0.5 ? C.paintCream : C.coralLight, x + (rng() - 0.5) * 1.2, g + 0.03, z + (rng() - 0.5) * 1.2, 0.5);
        }
      }
    }

    // Second volleyball court on the quiet side.
    {
      const x = -78;
      const z = sandLine(x, 1.6, 10);
      if (beachOk(x, z)) {
        const g = hAt(x, z);
        for (const sx of [-4, 4]) {
          kit.cyl(0.07, 0.09, 2.55, C.timber, x + sx, g + 1.28, z);
          kit.sphere(0.09, C.timberDark, x + sx, g + 2.55, z);
          colliders.push({ x: x + sx, z, r: 0.14, h: 2.6 });
        }
        const net = new THREE.Mesh(new THREE.PlaneGeometry(8, 0.95), netMaterial());
        net.position.set(x, g + 2.0, z);
        group.add(net);
        kit.box(8, 0.09, 0.09, C.paintWhite, x, g + 2.5, z);
        kit.box(8, 0.09, 0.09, C.paintWhite, x, g + 1.5, z);
        
      }
    }
  }

  /* ------------------------------------------------------------------ build */
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.87,
    metalness: 0.02,
  });
  const mesh = new THREE.Mesh(kit.build(), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = 'beachfront-detail';
  group.add(mesh);

  return {
    group,
    update(_dt: number, elapsed: number) {
      if (netMesh) netMesh.rotation.z = Math.sin(elapsed * 1.1) * 0.004;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          if (o !== mesh) {
            o.geometry.dispose();
            const m = o.material as THREE.Material | THREE.Material[];
            const list = Array.isArray(m) ? m : [m];
            for (const mat of list) {
              (mat as THREE.MeshBasicMaterial).map?.dispose();
              mat.dispose();
            }
          }
        }
      });
    },
  };
}
