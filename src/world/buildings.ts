/**
 * The building kit. Everything is authored from boxes, quads and triangles and
 * written straight into shared vertex buffers, so an entire town can be a handful
 * of draw calls. Origin sits at ground level, centre of the footprint, front faces +Z.
 */
import * as THREE from 'three';

/* ------------------------------------------------------------------ buffers */

class FloatBuf {
  data: Float32Array;
  length = 0;

  constructor(initial = 16384) {
    this.data = new Float32Array(initial);
  }

  private ensure(n: number): void {
    if (this.length + n <= this.data.length) return;
    let cap = this.data.length * 2;
    while (cap < this.length + n) cap *= 2;
    const next = new Float32Array(cap);
    next.set(this.data.subarray(0, this.length));
    this.data = next;
  }

  push(x: number, y: number, z: number): void {
    this.ensure(3);
    this.data[this.length++] = x;
    this.data[this.length++] = y;
    this.data[this.length++] = z;
  }

  attribute(): THREE.BufferAttribute {
    return new THREE.BufferAttribute(this.data.slice(0, this.length), 3);
  }

  get empty(): boolean {
    return this.length === 0;
  }
}

const CUBE_FACES: ReadonlyArray<{
  n: readonly [number, number, number];
  v: ReadonlyArray<readonly [number, number, number]>;
}> = [
  { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
  { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
  { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
  { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
  { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
];

export class GeoBuilder {
  private pos = new FloatBuf();
  private nor = new FloatBuf();
  private col = new FloatBuf();

  private m = new THREE.Matrix4();
  private nm = new THREE.Matrix3();
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private c = new THREE.Color();
  private nTmp = new THREE.Vector3();
  private vTmp = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private cc = new THREE.Vector3();
  private d = new THREE.Vector3();

  get triangleCount(): number {
    return this.pos.length / 9;
  }

  get empty(): boolean {
    return this.pos.empty;
  }

  /** Axis-aligned (then rotated) box. */
  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: THREE.ColorRepresentation,
    rx = 0,
    ry = 0,
    rz = 0,
    base?: THREE.Matrix4,
  ): void {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.p.set(x, y, z);
    this.s.set(w, h, d);
    this.m.compose(this.p, this.q, this.s);
    if (base) this.m.premultiply(base);
    this.nm.getNormalMatrix(this.m);
    this.c.set(color);
    const cr = this.c.r;
    const cg = this.c.g;
    const cb = this.c.b;

    for (const face of CUBE_FACES) {
      this.nTmp.set(face.n[0], face.n[1], face.n[2]).applyMatrix3(this.nm).normalize();
      const v = face.v;
      this.a.set(v[0][0], v[0][1], v[0][2]).applyMatrix4(this.m);
      this.b.set(v[1][0], v[1][1], v[1][2]).applyMatrix4(this.m);
      this.cc.set(v[2][0], v[2][1], v[2][2]).applyMatrix4(this.m);
      this.d.set(v[3][0], v[3][1], v[3][2]).applyMatrix4(this.m);
      const nx = this.nTmp.x;
      const ny = this.nTmp.y;
      const nz = this.nTmp.z;
      const verts = [this.a, this.b, this.cc, this.a, this.cc, this.d];
      for (const v of verts) {
        this.vertex(v, cr, cg, cb);
        this.nor.push(nx, ny, nz);
      }
    }
  }

  /** Quad in world space. Winding a -> b -> c -> d is front-faced. */
  quad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    color: THREE.ColorRepresentation,
    base?: THREE.Matrix4,
    doubleSided = false,
  ): void {
    const ta = base ? a.clone().applyMatrix4(base) : a;
    const tb = base ? b.clone().applyMatrix4(base) : b;
    const tc = base ? c.clone().applyMatrix4(base) : c;
    const td = base ? d.clone().applyMatrix4(base) : d;

    const u = new THREE.Vector3().subVectors(tb, ta);
    const v = new THREE.Vector3().subVectors(td, ta);
    const n = new THREE.Vector3().crossVectors(u, v).normalize();
    this.c.set(color);

    this.emitTri(ta, tb, tc, n);
    this.emitTri(ta, tc, td, n);
    if (doubleSided) {
      this.emitTri(ta, tc, tb, n.negate());
      this.emitTri(ta, td, tc, n);
    }
  }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.ColorRepresentation, base?: THREE.Matrix4, doubleSided = true): void {
    const ta = base ? a.clone().applyMatrix4(base) : a;
    const tb = base ? b.clone().applyMatrix4(base) : b;
    const tc = base ? c.clone().applyMatrix4(base) : c;
    const n = new THREE.Vector3()
      .subVectors(tb, ta)
      .cross(new THREE.Vector3().subVectors(tc, ta))
      .normalize();
    this.c.set(color);
    this.emitTri(ta, tb, tc, n);
    if (doubleSided) this.emitTri(ta, tc, tb, n.clone().negate());
  }

  private emitTri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3): void {
    const { r, g, b: bl } = this.c;
    this.vertex(a, r, g, bl);
    this.nor.push(n.x, n.y, n.z);
    this.vertex(b, r, g, bl);
    this.nor.push(n.x, n.y, n.z);
    this.vertex(c, r, g, bl);
    this.nor.push(n.x, n.y, n.z);
  }

  private vertex(v: THREE.Vector3, r: number, g: number, b: number): void {
    this.pos.push(v.x, v.y, v.z);
    this.col.push(r, g, b);
  }

  build(): THREE.BufferGeometry | null {
    if (this.pos.empty) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.pos.attribute());
    geometry.setAttribute('normal', this.nor.attribute());
    geometry.setAttribute('color', this.col.attribute());
    geometry.computeBoundingSphere();
    return geometry;
  }
}

export type MaterialKey = 'wall' | 'roof' | 'glass' | 'cloth' | 'ground';

export class Buckets {
  readonly wall = new GeoBuilder();
  readonly roof = new GeoBuilder();
  readonly glass = new GeoBuilder();
  readonly cloth = new GeoBuilder();
  readonly ground = new GeoBuilder();

  entries(): Array<{ key: MaterialKey; geometry: THREE.BufferGeometry }> {
    const list: Array<{ key: MaterialKey; geometry: THREE.BufferGeometry }> = [];
    const pairs: Array<[MaterialKey, GeoBuilder]> = [
      ['wall', this.wall],
      ['roof', this.roof],
      ['glass', this.glass],
      ['cloth', this.cloth],
      ['ground', this.ground],
    ];
    for (const [key, builder] of pairs) {
      const g = builder.build();
      if (g) list.push({ key, geometry: g });
    }
    return list;
  }
}

/* ------------------------------------------------------------------ palette */

export interface BuildingSpec {
  width: number;
  depth: number;
  storeys: 1 | 2;
  wall: number;
  trim: number;
  roofColor: number;
  accent: number;
  roof: 'gable' | 'hip' | 'shed' | 'flat';
  veranda: boolean;
  awning: boolean;
  sign: boolean;
  /** Extra skirt below ground level to bridge uneven terrain. */
  foundation?: number;
  /** A more generous hall: bigger eaves, double doors. */
  civic?: boolean;
}

export const WALL_COLORS = [
  0xe9d8b6, 0xdcb79c, 0xcfa982, 0xa9bfa8, 0x8fb9b7, 0xdfc9a6, 0xc9a58c, 0xe4cdb0, 0x9fb6a4,
  0xc47f66,
];

export const ROOF_COLORS = [0x8a5a44, 0x5b6058, 0x5c7462, 0x7a6650, 0x6f5140, 0x8f8b80];

export const ACCENT_COLORS = [0x2f6f68, 0x9a4c3f, 0x3d6478, 0x7a7048, 0x8e5a52, 0x374f4a];

export const TRIM = 0xf2ead8;
const DARK_TRIM = 0x6b6254;
const STONE = 0x9a9184;
const TIMBER = 0x8a6a4a;
const DECK = 0x9c7c57;
const GLASS = 0x27383c;

/* --------------------------------------------------------------- components */

function windowAt(
  b: Buckets,
  m: THREE.Matrix4,
  trim: number,
  accent: number,
  base: THREE.Matrix4,
  glassColor = GLASS,
  shuttered = false,
): void {
  m.premultiply(base);
  const w = 1.02;
  const h = 1.2;
  const reveal = 0x1e2729;

  // A real opening: the wall steps back, then glass sits inside it.
  b.wall.box(w + 0.22, h + 0.22, 0.14, 0, 0, -0.05, reveal, 0, 0, 0, m);
  b.wall.box(w + 0.12, h + 0.12, 0.06, 0, 0, -0.005, 0x39413c, 0, 0, 0, m);
  b.glass.box(w, h, 0.03, 0, 0, 0.022, glassColor, 0, 0, 0, m);

  // projecting frame
  b.wall.box(w + 0.2, 0.1, 0.16, 0, h / 2 + 0.05, 0.05, trim, 0, 0, 0, m);
  b.wall.box(w + 0.2, 0.1, 0.16, 0, -h / 2 - 0.05, 0.05, trim, 0, 0, 0, m);
  b.wall.box(0.11, h + 0.2, 0.16, -w / 2 - 0.05, 0, 0.05, trim, 0, 0, 0, m);
  b.wall.box(0.11, h + 0.2, 0.16, w / 2 + 0.05, 0, 0.05, trim, 0, 0, 0, m);

  // mullion and centre rail
  b.wall.box(0.045, h - 0.06, 0.06, 0, 0, 0.07, trim, 0, 0, 0, m);
  b.wall.box(w - 0.04, 0.045, 0.06, 0, 0.06, 0.07, trim, 0, 0, 0, m);

  // sill with a drip edge, and a lintel above
  b.wall.box(w + 0.34, 0.09, 0.3, 0, -h / 2 - 0.14, 0.11, trim, 0, 0, 0, m);
  b.wall.box(w + 0.3, 0.05, 0.06, 0, -h / 2 - 0.2, 0.24, 0x6a6052, 0, 0, 0, m);
  b.wall.box(w + 0.32, 0.08, 0.12, 0, h / 2 + 0.1, 0.09, trim, 0, 0, 0, m);

  if (shuttered) {
    for (const s of [-1, 1]) {
      const sx = s * (w / 2 + 0.31);
      b.wall.box(0.36, h + 0.18, 0.05, sx, 0, 0.09, accent, 0, s * 0.1, 0, m);
      for (let i = 0; i < 5; i++) {
        b.wall.box(
          0.3,
          0.045,
          0.03,
          sx,
          -h / 2 + 0.13 + i * (h / 5.2),
          0.125,
          0x2b2f2a,
          0.5,
          s * 0.1,
          0,
          m,
        );
      }
      b.wall.box(0.36, 0.05, 0.06, sx, h / 2 + 0.07, 0.1, trim, 0, s * 0.1, 0, m);
      b.wall.box(0.36, 0.05, 0.06, sx, -h / 2 - 0.07, 0.1, trim, 0, s * 0.1, 0, m);
    }
  }
}

function doorAt(
  b: Buckets,
  m: THREE.Matrix4,
  trim: number,
  accent: number,
  base: THREE.Matrix4,
  civic = false,
): void {
  m.premultiply(base);
  const w = civic ? 1.35 : 1.02;
  const h = civic ? 2.4 : 2.14;

  // recessed opening
  b.wall.box(w + 0.3, h + 0.26, 0.12, 0, h / 2 + 0.02, -0.03, 0x1c2426, 0, 0, 0, m);
  // the leaf itself, set back into the reveal
  b.wall.box(w, h, 0.07, 0, h / 2, 0.035, accent, 0, 0, 0, m);
  // panels
  const panel = new THREE.Color(accent).multiplyScalar(0.76).getHex();
  for (const py of [h * 0.7, h * 0.32]) {
    b.wall.box(w * 0.66, h * 0.24, 0.022, 0, py, 0.078, panel, 0, 0, 0, m);
    b.wall.box(w * 0.6, 0.03, 0.026, 0, py + h * 0.13, 0.082, 0x2a2c26, 0, 0, 0, m);
  }
  // casing + head
  b.wall.box(w + 0.24, 0.12, 0.18, 0, h + 0.14, 0.07, trim, 0, 0, 0, m);
  b.wall.box(0.12, h + 0.24, 0.18, -w / 2 - 0.12, h / 2 + 0.02, 0.07, trim, 0, 0, 0, m);
  b.wall.box(0.12, h + 0.24, 0.18, w / 2 + 0.12, h / 2 + 0.02, 0.07, trim, 0, 0, 0, m);

  // handle, hinges and a small porch light
  b.wall.box(0.055, 0.055, 0.11, w / 2 - 0.19, h * 0.48, 0.11, 0xc9b07a, 0, 0, 0, m);
  for (const hy of [h * 0.22, h * 0.76]) {
    b.wall.box(0.05, 0.12, 0.03, -w / 2 + 0.08, hy, 0.08, 0x8a7a5c, 0, 0, 0, m);
  }
  if (!civic) {
    b.wall.box(0.12, 0.18, 0.1, -w / 2 - 0.34, h + 0.02, 0.09, 0x3a3a34, 0, 0, 0, m);
    b.wall.box(0.08, 0.12, 0.06, -w / 2 - 0.34, h + 0.02, 0.14, 0xffd9a0, 0, 0, 0, m);
  }

  // screen door on some houses: a thin frame with a mid rail
  b.wall.box(w - 0.08, h - 0.06, 0.025, 0, h / 2, 0.1, 0x4b4a40, 0, 0, 0, m);
  b.wall.box(w - 0.04, 0.07, 0.04, 0, h - 0.1, 0.105, trim, 0, 0, 0, m);
  b.wall.box(w - 0.04, 0.06, 0.04, 0, 0.28, 0.105, trim, 0, 0, 0, m);

  // threshold and step
  b.wall.box(w + 0.5, 0.09, 0.34, 0, 0.02, 0.24, STONE, 0, 0, 0, m);
  b.wall.box(w + 0.7, 0.12, 0.5, 0, 0.06, 0.42, STONE, 0, 0, 0, m);
}

function gableRoof(
  b: Buckets,
  w: number,
  d: number,
  wallH: number,
  roofColor: number,
  trim: number,
  wallColor: number,
  base: THREE.Matrix4,
  overhang: number,
  pitch: number,
): void {
  const halfD = d / 2 + overhang;
  const rise = halfD * Math.tan(pitch);
  const eaveY = wallH - 0.06;
  const ridgeY = wallH + rise;
  const slopeLen = Math.hypot(halfD, ridgeY - eaveY);
  const angle = Math.atan2(ridgeY - eaveY, halfD);
  const width = w + overhang * 2;
  const ridgeCap = new THREE.Color(roofColor).multiplyScalar(0.82).getHex();

  for (const s of [1, -1]) {
    const cz = (s * halfD) / 2;
    const cy = (ridgeY + eaveY) / 2;
    b.roof.box(width, 0.1, slopeLen, 0, cy, cz, roofColor, s * angle, 0, 0, base);

    // corrugation: thin ribs running up the slope
    const ribs = Math.max(8, Math.floor(width / 0.46));
    const nx = 0;
    const ny = Math.cos(angle) * 0.052;
    const nz = s * Math.sin(angle) * 0.052;
    for (let i = 0; i < ribs; i++) {
      const rx = -width / 2 + (i + 0.5) * (width / ribs);
      b.roof.box(0.055, 0.045, slopeLen - 0.06, rx, cy + ny, cz + nz, roofColor, s * angle, 0, 0, base);
    }

    // eave fascia + gutter
    b.wall.box(width, 0.18, 0.09, 0, eaveY - 0.05, s * (halfD + 0.02), trim, 0, 0, 0, base);
    b.wall.box(width - 0.1, 0.11, 0.16, 0, eaveY - 0.16, s * (halfD + 0.06), trim, 0, 0, 0, base);
    void nx;
  }

  // ridge cap
  b.roof.box(width + 0.12, 0.13, 0.3, 0, ridgeY + 0.02, 0, ridgeCap, 0, 0, 0, base);

  // gable end walls
  for (const s of [-1, 1]) {
    const x = s * (w / 2);
    const a = new THREE.Vector3(x, eaveY, -d / 2);
    const bb = new THREE.Vector3(x, eaveY, d / 2);
    const c = new THREE.Vector3(x, ridgeY, 0);
    b.wall.tri(a, bb, c, wallColor, base);
  }
}

function hipRoof(
  b: Buckets,
  w: number,
  d: number,
  wallH: number,
  roofColor: number,
  trim: number,
  base: THREE.Matrix4,
  overhang: number,
  pitch: number,
): void {
  const halfW = w / 2 + overhang;
  const halfD = d / 2 + overhang;
  const rise = halfD * Math.tan(pitch);
  const eaveY = wallH - 0.06;
  const ridgeY = wallH + rise;
  const rh = halfW * 0.42;

  const A = new THREE.Vector3(-halfW, eaveY, halfD);
  const B = new THREE.Vector3(halfW, eaveY, halfD);
  const C = new THREE.Vector3(rh, ridgeY, 0);
  const D = new THREE.Vector3(-rh, ridgeY, 0);
  b.roof.quad(A, B, C, D, roofColor, base, true);

  const A2 = new THREE.Vector3(halfW, eaveY, -halfD);
  const B2 = new THREE.Vector3(-halfW, eaveY, -halfD);
  b.roof.quad(A2, B2, D, C, roofColor, base, true);

  const E = new THREE.Vector3(halfW, eaveY, halfD);
  const F = new THREE.Vector3(halfW, eaveY, -halfD);
  b.roof.tri(E, F, C, roofColor, base);
  const G = new THREE.Vector3(-halfW, eaveY, -halfD);
  const H = new THREE.Vector3(-halfW, eaveY, halfD);
  b.roof.tri(G, H, D, roofColor, base);

  // eave fascia
  for (const s of [-1, 1]) {
    b.wall.box(w + overhang * 2, 0.16, 0.08, 0, eaveY - 0.04, s * (halfD + 0.02), trim, 0, 0, 0, base);
  }
  for (const s of [-1, 1]) {
    b.wall.box(0.08, 0.16, d + overhang * 2, s * (halfW + 0.02), eaveY - 0.04, 0, trim, 0, 0, 0, base);
  }
  b.roof.box(rh * 2 + 0.2, 0.13, 0.24, 0, ridgeY + 0.01, 0, roofColor, 0, 0, 0, base);
}

function veranda(
  b: Buckets,
  w: number,
  d: number,
  wallH: number,
  trim: number,
  deck: number,
  base: THREE.Matrix4,
  doorX: number,
): void {
  const depth = 2.05;
  const front = d / 2 + depth;
  const floorY = 0.16;

  b.wall.box(w + 0.55, 0.18, depth + 0.2, 0, floorY, d / 2 + depth / 2, DECK, 0, 0, 0, base);
  b.wall.box(w + 0.7, 0.1, depth + 0.35, 0, floorY - 0.1, d / 2 + depth / 2, TIMBER, 0, 0, 0, base);
  // edge board along the open side
  b.wall.box(w + 0.6, 0.16, 0.07, 0, floorY - 0.02, front, 0x7a5c3f, 0, 0, 0, base);

  const posts = Math.max(3, Math.round((w + 0.4) / 2.8) + 1);
  for (let i = 0; i < posts; i++) {
    const px = -w / 2 + (i / (posts - 1)) * w;
    // chamfered post: a core plus a turned capital and a base block
    b.wall.box(0.13, 2.62, 0.13, px, floorY + 1.31, front - 0.12, trim, 0, 0, 0, base);
    b.wall.box(0.1, 2.5, 0.1, px, floorY + 1.31, front - 0.12, trim, 0, Math.PI * 0.25, 0, base);
    b.wall.box(0.21, 0.1, 0.21, px, floorY + 2.6, front - 0.12, trim, 0, 0, 0, base);
    b.wall.box(0.18, 0.22, 0.18, px, floorY + 0.08, front - 0.12, trim, 0, 0, 0, base);
  }

  // exposed rafter tails under the veranda ceiling
  const rafters = Math.max(3, Math.floor((w + 0.5) / 0.72));
  for (let i = 0; i < rafters; i++) {
    const rx = -w / 2 + (i / (rafters - 1)) * w;
    b.wall.box(0.055, 0.1, depth + 0.24, rx, floorY + 2.62, d / 2 + depth / 2, 0x9a7852, 0, 0, 0, base);
  }
  // beam + ceiling
  b.wall.box(w + 0.5, 0.16, 0.16, 0, floorY + 2.66, front - 0.12, trim, 0, 0, 0, base);
  b.wall.box(w + 0.5, 0.12, depth + 0.2, 0, floorY + 2.74, d / 2 + depth / 2, trim, 0, 0, 0, base);

  // rail (leave a gap at the door)
  const railZ = front - 0.16;
  const gapL = doorX - 0.85;
  const gapR = doorX + 0.85;
  const railSegments: Array<[number, number]> = [
    [-w / 2 + 0.1, gapL],
    [gapR, w / 2 - 0.1],
  ];
  for (const [x0, x1] of railSegments) {
    if (x1 - x0 < 0.4) continue;
    const len = x1 - x0;
    const cx = (x0 + x1) / 2;
    b.wall.box(len, 0.09, 0.1, cx, 1.02, railZ, trim, 0, 0, 0, base);
    b.wall.box(len, 0.06, 0.08, cx, 0.34, railZ, trim, 0, 0, 0, base);
    const count = Math.floor(len / 0.24);
    for (let i = 0; i <= count; i++) {
      const bx = x0 + (i / Math.max(1, count)) * len;
      b.wall.box(0.045, 0.65, 0.045, bx, 0.68, railZ, trim, 0, 0, 0, base);
    }
  }

  // steps down to the street, with stringers
  b.wall.box(1.9, 0.12, 0.42, doorX, 0.06, front + 0.24, STONE, 0, 0, 0, base);
  b.wall.box(1.9, 0.12, 0.42, doorX, -0.06, front + 0.62, STONE, 0, 0, 0, base);
  for (const s of [-1, 1]) {
    b.wall.box(0.08, 0.34, 0.85, doorX + s * 0.94, -0.02, front + 0.43, TIMBER, 0, 0, 0, base);
  }
  b.wall.box(0.1, 0.9, 0.1, doorX - 0.95, 0.6, front + 0.02, TIMBER, 0, 0, 0, base);
  b.wall.box(0.1, 0.9, 0.1, doorX + 0.95, 0.6, front + 0.02, TIMBER, 0, 0, 0, base);

  // shade cloth detail: a couple of hanging plants
  b.wall.box(0.26, 0.3, 0.26, -w / 2 + 0.34, 2.1, front - 0.5, 0xa9603f, 0, 0, 0, base);
  b.wall.box(0.46, 0.16, 0.46, -w / 2 + 0.34, 2.28, front - 0.5, 0x5d7d43, 0, 0, 0, base);

  void wallH;
}

function awning(
  b: Buckets,
  w: number,
  y: number,
  z: number,
  colors: [number, number],
  base: THREE.Matrix4,
  depth = 1.0,
): void {
  const strips = 8;
  const drop = 0.42;
  for (let i = 0; i < strips; i++) {
    const x0 = -w / 2 + (i / strips) * w;
    const x1 = -w / 2 + ((i + 1) / strips) * w;
    const color = i % 2 === 0 ? colors[0] : colors[1];
    const a = new THREE.Vector3(x0, y, z);
    const bb = new THREE.Vector3(x1, y, z);
    const c = new THREE.Vector3(x1, y - drop, z + depth);
    const d = new THREE.Vector3(x0, y - drop, z + depth);
    b.cloth.quad(a, bb, c, d, color, base, true);
  }
  // scalloped valance
  for (let i = 0; i < strips; i++) {
    const x0 = -w / 2 + (i / strips) * w;
    const x1 = -w / 2 + ((i + 1) / strips) * w;
    const color = i % 2 === 0 ? colors[0] : colors[1];
    const a = new THREE.Vector3(x0, y - drop, z + depth);
    const bb = new THREE.Vector3(x1, y - drop, z + depth);
    const c = new THREE.Vector3(x1, y - drop - 0.24, z + depth + 0.04);
    const d = new THREE.Vector3(x0, y - drop - 0.24, z + depth + 0.04);
    b.cloth.quad(a, bb, c, d, color, base, true);
  }
}

function signBoard(
  b: Buckets,
  x: number,
  y: number,
  z: number,
  width: number,
  accent: number,
  base: THREE.Matrix4,
  ry = 0,
): void {
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  m.premultiply(base);
  const h = 0.56;
  b.wall.box(width, h, 0.07, 0, 0, 0, 0xf3e9d2, 0, 0, 0, m);
  b.wall.box(width + 0.08, 0.06, 0.1, 0, h / 2, 0, accent, 0, 0, 0, m);
  b.wall.box(width + 0.08, 0.06, 0.1, 0, -h / 2, 0, accent, 0, 0, 0, m);
  b.wall.box(0.06, h, 0.1, -width / 2, 0, 0, accent, 0, 0, 0, m);
  b.wall.box(0.06, h, 0.1, width / 2, 0, 0, accent, 0, 0, 0, m);
  // painted lettering suggested with bars
  const bars = Math.max(3, Math.round(width / 0.42));
  let cursor = -width / 2 + 0.2;
  for (let i = 0; i < bars; i++) {
    const bw = 0.16 + ((i * 37) % 11) * 0.022;
    if (cursor + bw > width / 2 - 0.16) break;
    b.wall.box(bw, 0.2, 0.02, cursor + bw / 2, 0.02, 0.045, 0x2c3a37, 0, 0, 0, m);
    cursor += bw + 0.12;
  }
  // brackets
  b.wall.box(0.05, 0.34, 0.05, -width * 0.34, h / 2 + 0.18, -0.02, DARK_TRIM, 0, 0, 0, m);
  b.wall.box(0.05, 0.34, 0.05, width * 0.34, h / 2 + 0.18, -0.02, DARK_TRIM, 0, 0, 0, m);
}

/* ------------------------------------------------------------------ building */

export function emitBuilding(
  b: Buckets,
  spec: BuildingSpec,
  base: THREE.Matrix4,
  rng: () => number,
): void {
  const { width: w, depth: d, wall, trim, roofColor, accent } = spec;
  const storeys = spec.storeys;
  const wallH = storeys === 1 ? 3.15 : 5.95;
  const foundation = spec.foundation ?? 0.5;

  // foundation skirt
  b.wall.box(w + 0.3, foundation + 0.5, d + 0.3, 0, (foundation - 0.5) / 2 + 0.1, 0, STONE, 0, 0, 0, base);
  // main mass
  b.wall.box(w, wallH, d, 0, wallH / 2 + 0.12, 0, wall, 0, 0, 0, base);
  // base band + belt course
  b.wall.box(w + 0.06, 0.16, d + 0.06, 0, 0.72, 0, 0x7d7361, 0, 0, 0, base);
  if (storeys === 2) {
    b.wall.box(w + 0.1, 0.12, d + 0.1, 0, 3.12, 0, trim, 0, 0, 0, base);
  }
  // corner boards
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.wall.box(0.16, wallH + 0.1, 0.16, sx * (w / 2), wallH / 2 + 0.12, sz * (d / 2), trim, 0, 0, 0, base);
    }
  }
  // clapboard shadow lines on the front
  const bands = Math.floor(wallH / 0.42);
  const joint = new THREE.Color(wall).multiplyScalar(0.84).getHex();
  for (let i = 1; i < bands; i++) {
    b.wall.box(w - 0.12, 0.022, 0.03, 0, 0.2 + i * 0.42, d / 2 + 0.012, joint, 0, 0, 0, base);
  }

  const doorX = spec.civic ? 0 : (rng() < 0.5 ? -1 : 1) * (w / 4);
  const doorM = new THREE.Matrix4().setPosition(doorX, 0.12, d / 2 + 0.02);
  doorAt(b, doorM, trim, accent, base, spec.civic);

  // front windows (ground floor)
  const groundWindows = Math.max(1, Math.floor((w - 2.8) / 2.6));
  const gStart = doorX > 0 ? -w / 2 + 1.35 : -w / 2 + 1.35 + 1.4;
  for (let i = 0; i < groundWindows; i++) {
    const wx = gStart + i * ((w - 2.9) / Math.max(1, groundWindows));
    if (Math.abs(wx - doorX) < 1.25) continue;
    const m = new THREE.Matrix4().setPosition(wx, 1.85, d / 2 + 0.02);
    windowAt(b, m, trim, accent, base, GLASS, rng() < 0.55);
  }
  if (storeys === 2) {
    const upper = Math.max(2, Math.floor((w - 1.4) / 2.4));
    for (let i = 0; i < upper; i++) {
      const wx = -w / 2 + 1.1 + i * ((w - 2.2) / Math.max(1, upper - 1));
      const m = new THREE.Matrix4().setPosition(wx, 4.5, d / 2 + 0.02);
      windowAt(b, m, trim, accent, base, GLASS, rng() < 0.4);
    }
  }
  // side windows
  for (const sx of [-1, 1]) {
    for (let i = 0; i < (storeys === 2 ? 3 : 2); i++) {
      const sz = -d / 2 + 1.6 + i * ((d - 3.2) / Math.max(1, (storeys === 2 ? 3 : 2) - 1));
      const m = new THREE.Matrix4().makeRotationY(sx * Math.PI * 0.5).setPosition(sx * (w / 2 + 0.02), storeys === 2 && i === 2 ? 4.5 : 1.85, sz);
      windowAt(b, m, trim, accent, base, GLASS, rng() < 0.3);
    }
  }

  // veranda + roof
  if (spec.veranda) {
    veranda(b, w, d, wallH, trim, DECK, base, doorX);
  }

  if (spec.roof === 'gable') {
    gableRoof(b, w, d, wallH, roofColor, trim, wall, base, spec.civic ? 0.85 : 0.55, 0.42);
  } else if (spec.roof === 'hip') {
    hipRoof(b, w, d, wallH, roofColor, trim, base, 0.6, 0.38);
  } else if (spec.roof === 'shed') {
    const oh = 0.5;
    const a = new THREE.Vector3(-w / 2 - oh, wallH + 0.55, -d / 2 - oh);
    const bb = new THREE.Vector3(w / 2 + oh, wallH + 0.55, -d / 2 - oh);
    const c = new THREE.Vector3(w / 2 + oh, wallH - 0.15, d / 2 + oh * 2);
    const dd = new THREE.Vector3(-w / 2 - oh, wallH - 0.15, d / 2 + oh * 2);
    b.roof.quad(a, bb, c, dd, roofColor, base, true);
    const ribs = Math.max(8, Math.floor((w + oh * 2) / 0.46));
    for (let i = 0; i < ribs; i++) {
      const rx = -w / 2 - oh + (i + 0.5) * ((w + oh * 2) / ribs);
      const t = 0.5;
      const y = THREE.MathUtils.lerp(wallH + 0.55, wallH - 0.15, t);
      const z = THREE.MathUtils.lerp(-d / 2 - oh, d / 2 + oh * 2, t);
      b.roof.box(0.055, 0.04, 0.9, rx, y + 0.04, z, roofColor, 0.28, 0, 0, base);
    }
  } else {
    b.roof.box(w + 0.5, 0.16, d + 0.5, 0, wallH + 0.18, 0, roofColor, 0, 0, 0, base);
    for (const sx of [-1, 1]) {
      b.wall.box(0.16, 0.5, d + 0.5, sx * (w / 2 + 0.17), wallH + 0.42, 0, trim, 0, 0, 0, base);
    }
    for (const sz of [-1, 1]) {
      b.wall.box(w + 0.5, 0.5, 0.16, 0, wallH + 0.42, sz * (d / 2 + 0.17), trim, 0, 0, 0, base);
    }
  }

  // gutter downpipe
  b.wall.box(0.09, wallH, 0.09, w / 2 - 0.1, wallH / 2, d / 2 + 0.08, DARK_TRIM, 0, 0, 0, base);

  // awning: over the upper windows of a two-storey shop, or a bare shopfront
  if (spec.awning && (storeys === 2 || !spec.veranda)) {
    const awningY = storeys === 2 ? 5.15 : 2.9;
    awning(b, w * 0.82, awningY, d / 2 + 0.05, [accent, 0xf2e6cc], base, storeys === 2 ? 0.85 : 1.15);
  }

  // hanging sign under the veranda beam
  if (spec.sign && !spec.civic) {
    signBoard(b, w / 2 - 1.2, 2.34, d / 2 + 1.72, 1.55, accent, base, 0);
  }

  // little extras: plant pots, a leaning surfboard
  for (let i = 0; i < 2; i++) {
    const px = i === 0 ? -w / 2 + 0.55 : w / 2 - 0.55;
    b.wall.box(0.42, 0.44, 0.42, px, 0.34, d / 2 + 0.55, 0xa9603f, 0, 0, 0, base);
    b.wall.box(0.5, 0.1, 0.5, px, 0.58, d / 2 + 0.55, 0x8a4e34, 0, 0, 0, base);
    for (let l = 0; l < 5; l++) {
      const a = (l / 5) * Math.PI * 2;
      b.wall.box(0.09, 0.62, 0.03, px + Math.cos(a) * 0.14, 0.9, d / 2 + 0.55 + Math.sin(a) * 0.14, 0x4f7a3f, Math.sin(a) * 0.5, a, 0.2, base);
    }
  }

  if (!spec.civic && rng() < 0.45) {
    const bx = -w / 2 + 1.3;
    const m = new THREE.Matrix4().makeRotationY(0.12).setPosition(bx, 0.7, d / 2 + 0.52);
    b.wall.box(0.16, 1.7, 0.05, 0, 0, 0, 0xece0c8, 0, 0, -0.18, m);
    b.wall.box(0.05, 1.5, 0.052, 0, 0, 0.01, accent, 0, 0, -0.18, m);
  }

  // roof vent
  if (rng() < 0.55) {
    b.wall.box(0.24, 0.55, 0.24, w * 0.24, wallH + 0.9, -d * 0.18, DARK_TRIM, 0, 0, 0, base);
    b.wall.box(0.34, 0.08, 0.34, w * 0.24, wallH + 1.2, -d * 0.18, DARK_TRIM, 0, 0, 0, base);
  }

  // A galvanised water tank or a pair of solar panels on some roofs
  if (rng() < 0.34) {
    const tx = w * -0.26;
    const ty = wallH + 0.55;
    const tz = -d * 0.22;
    b.wall.box(0.86, 0.9, 0.86, tx, ty, tz, 0xa9a897, 0, 0, 0, base);
    b.wall.box(0.92, 0.08, 0.92, tx, ty + 0.49, tz, 0x8e8d7e, 0, 0, 0, base);
    b.wall.box(0.06, 0.9, 0.06, tx + 0.5, ty - 0.15, tz, 0x77766a, 0, 0, 0, base);
  } else if (rng() < 0.4) {
    b.wall.box(1.5, 0.05, 0.95, w * 0.2, wallH + 0.72, -d * 0.16, 0x2b3a4a, -0.34, 0, 0, base);
    b.wall.box(1.44, 0.02, 0.12, w * 0.2, wallH + 0.74, -d * 0.16 + 0.2, 0x9fb4c4, -0.34, 0, 0, base);
  }

  // Shopfront: a bulkhead and a big glazed window with mullions, when there is an awning
  if (spec.awning && !spec.veranda && !spec.civic) {
    const sw = Math.min(w - 1.6, 3.6);
    const sx = doorX > 0 ? -w * 0.22 : w * 0.22;
    b.wall.box(sw, 0.62, 0.1, sx, 0.42, d / 2 + 0.03, 0x5c4e3c, 0, 0, 0, base);
    b.glass.box(sw - 0.16, 1.62, 0.04, sx, 1.62, d / 2 + 0.06, 0x22383a, 0, 0, 0, base);
    b.wall.box(sw, 0.1, 0.16, sx, 2.47, d / 2 + 0.07, trim, 0, 0, 0, base);
    b.wall.box(0.09, 1.7, 0.14, sx - sw / 2, 1.62, d / 2 + 0.07, trim, 0, 0, 0, base);
    b.wall.box(0.09, 1.7, 0.14, sx + sw / 2, 1.62, d / 2 + 0.07, trim, 0, 0, 0, base);
    b.wall.box(0.07, 1.62, 0.08, sx, 1.62, d / 2 + 0.08, trim, 0, 0, 0, base);
    b.wall.box(sw - 0.16, 0.06, 0.08, sx, 1.62, d / 2 + 0.08, trim, 0, 0, 0, base);
    b.wall.box(sw, 0.09, 0.16, sx, 0.78, d / 2 + 0.08, trim, 0, 0, 0, base);
  }

  // Stone footing course: a run of irregular blocks rather than one smooth slab
  const blocks = Math.max(4, Math.floor(w / 0.9));
  for (let i = 0; i < blocks; i++) {
    const bx = -w / 2 + 0.26 + (i / (blocks - 1)) * (w - 0.52);
    const tint = new THREE.Color(STONE).multiplyScalar(0.9 + ((i * 37) % 9) * 0.022).getHex();
    b.wall.box(0.74, 0.34, 0.1, bx, 0.4, d / 2 + 0.05, tint, 0, 0, 0, base);
  }

  // second downpipe on the opposite corner
  b.wall.box(0.09, wallH, 0.09, -w / 2 + 0.1, wallH / 2, d / 2 + 0.08, DARK_TRIM, 0, 0, 0, base);
}
