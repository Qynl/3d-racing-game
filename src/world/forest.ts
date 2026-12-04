/**
 * Forest: the green mass behind the village.
 *
 * Three broadleaf species grown procedurally — a wide monkeypod, a dark drooping
 * ironwood, a flowering plumeria — plus two scrub species for the dunes. Every
 * species is merged into a single vertex-coloured geometry and drawn once per
 * species with an InstancedMesh, so hundreds of trees cost five draw calls.
 *
 * Leaf colours vary per vertex and per instance, so a canopy never reads as one
 * flat green. A small vertex-shader sway gives the whole island a trade wind.
 */
import * as THREE from 'three';
import type { WorldContext, WorldModule } from './types';
import { isCity } from './cityplan';

/* -------------------------------------------------------------------- colour */

const BARK_DARK = new THREE.Color(0x4d3d2c);
const BARK_MID = new THREE.Color(0x6b5540);
const BARK_LIGHT = new THREE.Color(0x8e7656);

const MONKEY_LEAF = [0x2f5c2a, 0x3d7132, 0x4f8a38, 0x6d9c3e, 0x88a84a].map(
  (h) => new THREE.Color(h),
);
const IRON_NEEDLE = [0x263a28, 0x2f4a2e, 0x3b5b38, 0x4c6d42, 0x5f7a4a].map(
  (h) => new THREE.Color(h),
);
const PLUM_LEAF = [0x2b6636, 0x3c7f42, 0x4f9a4c, 0x69ad58].map((h) => new THREE.Color(h));
const PLUM_FLOWER = [0xf6e8d8, 0xf3cdd4, 0xf7dcb8, 0xf2b9c4].map((h) => new THREE.Color(h));
const FLOWER_CENTRE = new THREE.Color(0xf5c95a);

const NAUPAKA_LEAF = [0x2f6b38, 0x3d7f40, 0x4f9449, 0x63a655].map((h) => new THREE.Color(h));
const HELIO_LEAF = [0x6f8259, 0x89996d, 0xa2ae86, 0xb7c09c].map((h) => new THREE.Color(h));

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

/* ------------------------------------------------------------------- builder */

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  sway: number[] = [];
  idx: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  vertex(p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, s: number): number {
    const i = this.count;
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    this.col.push(c.r, c.g, c.b);
    this.sway.push(s);
    return i;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Tapered tube between two points, with outward normals and bark colour blend. */
function addLimb(
  b: Builder,
  a: THREE.Vector3,
  c: THREE.Vector3,
  r0: number,
  r1: number,
  seg: number,
  colA: THREE.Color,
  colB: THREE.Color,
  swayA: number,
  swayB: number,
  rings = 4,
): void {
  const axis = new THREE.Vector3().subVectors(c, a);
  const len = axis.length();
  if (len < 1e-4) return;
  axis.multiplyScalar(1 / len);
  const ref = Math.abs(axis.y) > 0.9 ? X_AXIS : Y_AXIS;
  const u = new THREE.Vector3().crossVectors(ref, axis).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u).normalize();

  const base = b.count;
  const col = new THREE.Color();
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const centre = a.clone().addScaledVector(axis, len * t);
    const rad = r0 + (r1 - r0) * t;
    col.copy(colA).lerp(colB, t);
    const sway = swayA + (swayB - swayA) * t;
    for (let i = 0; i < seg; i++) {
      const ang = (i / seg) * Math.PI * 2;
      n.copy(u).multiplyScalar(Math.cos(ang)).addScaledVector(v, Math.sin(ang));
      p.copy(centre).addScaledVector(n, rad);
      b.vertex(p, n, col, sway);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let i = 0; i < seg; i++) {
      const i0 = base + r * seg + i;
      const i1 = base + r * seg + ((i + 1) % seg);
      const i2 = base + (r + 1) * seg + i;
      const i3 = base + (r + 1) * seg + ((i + 1) % seg);
      b.quad(i0, i2, i3, i1);
    }
  }
}

/** A single leaf card: a diamond with its own normal, shaded from base to tip. */
function addLeaf(
  b: Builder,
  centre: THREE.Vector3,
  normal: THREE.Vector3,
  size: number,
  colBase: THREE.Color,
  colTip: THREE.Color,
  sway: number,
  width = 0.58,
): void {
  const n = normal.clone().normalize();
  const ref = Math.abs(n.y) > 0.9 ? X_AXIS : Y_AXIS;
  const t1 = new THREE.Vector3().crossVectors(n, ref).normalize();
  const t2 = new THREE.Vector3().crossVectors(n, t1).normalize();
  const w = size * width * 0.5;
  const l = size * 0.5;

  const p0 = centre.clone().addScaledVector(t1, w);
  const p1 = centre.clone().addScaledVector(t2, l);
  const p2 = centre.clone().addScaledVector(t1, -w);
  const p3 = centre.clone().addScaledVector(t2, -l);

  const v0 = b.vertex(p0, n, colBase, sway);
  const v1 = b.vertex(p1, n, colTip, sway);
  const v2 = b.vertex(p2, n, colBase, sway);
  const v3 = b.vertex(p3, n, colBase, sway);
  b.quad(v0, v1, v2, v3);
}

/** A thin drooping needle, used for the ironwood canopy. */
function addNeedle(
  b: Builder,
  start: THREE.Vector3,
  dir: THREE.Vector3,
  length: number,
  width: number,
  col: THREE.Color,
  sway: number,
): void {
  const d = dir.clone().normalize();
  const ref = Math.abs(d.y) > 0.9 ? X_AXIS : Y_AXIS;
  const side = new THREE.Vector3().crossVectors(d, ref).normalize().multiplyScalar(width * 0.5);
  const n = new THREE.Vector3().crossVectors(side, d).normalize();
  const end = start.clone().addScaledVector(d, length);

  const v0 = b.vertex(start.clone().addScaledVector(side, 1), n, col, sway);
  const v1 = b.vertex(end.clone().addScaledVector(side, 0.25), n, col, sway);
  const v2 = b.vertex(start.clone().addScaledVector(side, -1), n, col, sway);
  const v3 = b.vertex(end.clone().addScaledVector(side, -0.25), n, col, sway);
  b.quad(v0, v1, v3, v2);
}

/** A cluster of flower petals, used on the plumeria. */
function addBlossom(
  b: Builder,
  centre: THREE.Vector3,
  size: number,
  rng: () => number,
  sway: number,
): void {
  const petal = PLUM_FLOWER[Math.floor(rng() * PLUM_FLOWER.length) % PLUM_FLOWER.length];
  const normal = new THREE.Vector3((rng() - 0.5) * 0.8, 0.7 + rng() * 0.5, (rng() - 0.5) * 0.8)
    .normalize();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng() * 0.4;
    const off = new THREE.Vector3(Math.cos(a) * size * 0.45, 0, Math.sin(a) * size * 0.45);
    addLeaf(b, centre.clone().add(off), normal, size * 0.75, petal, FLOWER_CENTRE, sway, 0.9);
  }
}

/* ------------------------------------------------------------------ species */

function randomDirection(rng: () => number): THREE.Vector3 {
  const z = rng() * 2 - 1;
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a));
}

function pick<T>(rng: () => number, list: T[]): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/** Wide umbrella monkeypod. */
function makeMonkeypod(rng: () => number): THREE.BufferGeometry {
  const b = new Builder();
  const trunkH = 2.9 + rng() * 1.1;
  const leanX = (rng() - 0.5) * 0.7;
  const leanZ = (rng() - 0.5) * 0.7;
  const top = new THREE.Vector3(leanX, trunkH, leanZ);

  addLimb(
    b,
    new THREE.Vector3(0, -0.35, 0),
    top,
    0.36,
    0.21,
    9,
    BARK_DARK,
    BARK_MID,
    0,
    0.1,
    5,
  );

  // buttress roots
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng() * 0.5;
    const out = new THREE.Vector3(Math.cos(a) * 0.75, 0.05, Math.sin(a) * 0.75);
    addLimb(b, new THREE.Vector3(0, 0.75, 0), out, 0.17, 0.05, 6, BARK_DARK, BARK_MID, 0, 0, 2);
  }

  const lobes: THREE.Vector3[] = [];
  const branches = 6;
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + rng() * 0.55;
    const reach = 2.1 + rng() * 1.7;
    const end = new THREE.Vector3(
      top.x + Math.cos(a) * reach,
      trunkH + 0.75 + rng() * 1.15,
      top.z + Math.sin(a) * reach,
    );
    addLimb(b, top, end, 0.17, 0.06, 6, BARK_MID, BARK_LIGHT, 0.08, 0.55, 4);

    for (let j = 0; j < 2; j++) {
      const from = top.clone().lerp(end, 0.55 + rng() * 0.2);
      const tip = end
        .clone()
        .add(new THREE.Vector3((rng() - 0.5) * 1.8, 0.25 + rng() * 0.8, (rng() - 0.5) * 1.8));
      addLimb(b, from, tip, 0.07, 0.025, 5, BARK_MID, BARK_LIGHT, 0.5, 0.85, 3);
    }
    lobes.push(end);
  }

  const leafCol = new THREE.Color();
  const tipCol = new THREE.Color();
  const leaves = 330;
  for (let i = 0; i < leaves; i++) {
    const lobe = lobes[Math.floor(rng() * lobes.length) % lobes.length];
    const dir = randomDirection(rng);
    const radius = 0.7 + rng() * 1.25;
    const centre = lobe
      .clone()
      .addScaledVector(dir, radius)
      .add(new THREE.Vector3(0, rng() * 0.55, 0));
    if (centre.y < 3.1) centre.y = 3.1 + rng() * 0.4;

    const normal = dir.clone().add(new THREE.Vector3(0, 0.55, 0)).normalize();
    leafCol.copy(pick(rng, MONKEY_LEAF));
    tipCol.copy(leafCol).multiplyScalar(1.18 + rng() * 0.16);
    const size = 0.46 + rng() * 0.34;
    addLeaf(b, centre, normal, size, leafCol, tipCol, 0.85 + rng() * 0.2);
  }

  return b.build();
}

/** Narrow, dark, wind-bent ironwood. */
function makeIronwood(rng: () => number): THREE.BufferGeometry {
  const b = new Builder();
  const trunkH = 2.4 + rng() * 1.4;
  const lean = new THREE.Vector3((rng() - 0.5) * 0.9, 0, (rng() - 0.5) * 0.9);
  const top = new THREE.Vector3(lean.x, trunkH, lean.z);

  addLimb(
    b,
    new THREE.Vector3(0, -0.3, 0),
    top,
    0.19,
    0.1,
    7,
    BARK_DARK,
    BARK_MID,
    0,
    0.08,
    4,
  );

  const branches: Array<{ start: THREE.Vector3; end: THREE.Vector3 }> = [];
  const count = 10;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.7;
    const reach = 0.9 + rng() * 1.5;
    const start = top.clone().add(new THREE.Vector3(0, -rng() * 0.8, 0));
    const end = new THREE.Vector3(
      start.x + Math.cos(a) * reach,
      trunkH + 0.9 + rng() * 2.4,
      start.z + Math.sin(a) * reach,
    );
    addLimb(b, start, end, 0.06, 0.018, 5, BARK_DARK, BARK_MID, 0.25, 0.9, 3);

    for (let j = 0; j < 2; j++) {
      const from = start.clone().lerp(end, 0.4 + rng() * 0.4);
      const tip = end.clone().add(
        new THREE.Vector3((rng() - 0.5) * 1.2, 0.2 + rng() * 0.9, (rng() - 0.5) * 1.2),
      );
      addLimb(b, from, tip, 0.03, 0.01, 4, BARK_DARK, BARK_MID, 0.8, 1, 2);
      branches.push({ start: from, end: tip });
    }
    branches.push({ start: top.clone().lerp(end, 0.35), end });
  }

  const needleCol = new THREE.Color();
  const needles = 520;
  for (let i = 0; i < needles; i++) {
    const br = branches[Math.floor(rng() * branches.length) % branches.length];
    const t = 0.25 + rng() * 0.85;
    const base = br.start.clone().lerp(br.end, t);
    const dir = br.end
      .clone()
      .sub(br.start)
      .normalize()
      .add(new THREE.Vector3((rng() - 0.5) * 1.5, -0.55 - rng() * 0.7, (rng() - 0.5) * 1.5))
      .normalize();

    needleCol.copy(pick(rng, IRON_NEEDLE)).multiplyScalar(0.9 + rng() * 0.25);
    addNeedle(b, base, dir, 0.38 + rng() * 0.42, 0.045, needleCol, 0.9 + rng() * 0.1);
  }

  return b.build();
}

/** Stubby, flowering plumeria. */
function makePlumeria(rng: () => number): THREE.BufferGeometry {
  const b = new Builder();
  const trunkH = 1.15 + rng() * 0.5;
  const top = new THREE.Vector3((rng() - 0.5) * 0.2, trunkH, (rng() - 0.5) * 0.2);

  addLimb(
    b,
    new THREE.Vector3(0, -0.3, 0),
    top,
    0.25,
    0.19,
    9,
    BARK_DARK,
    BARK_LIGHT,
    0,
    0.06,
    4,
  );

  const tips: THREE.Vector3[] = [];
  const branches = 5;
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + rng() * 0.6;
    const reach = 0.85 + rng() * 0.75;
    const end = new THREE.Vector3(
      Math.cos(a) * reach,
      trunkH + 1.0 + rng() * 0.9,
      Math.sin(a) * reach,
    );
    addLimb(b, top, end, 0.14, 0.075, 8, BARK_MID, BARK_LIGHT, 0.08, 0.4, 4);
    tips.push(end);
  }

  const leafCol = new THREE.Color();
  const tipCol = new THREE.Color();
  for (const tip of tips) {
    // rosette of large leaves
    for (let i = 0; i < 22; i++) {
      const dir = randomDirection(rng);
      dir.y = Math.abs(dir.y) * 0.8 + 0.2;
      dir.normalize();
      const centre = tip.clone().addScaledVector(dir, 0.25 + rng() * 0.55);
      const normal = dir.clone().add(new THREE.Vector3(0, 0.4, 0)).normalize();
      leafCol.copy(pick(rng, PLUM_LEAF)).multiplyScalar(0.92 + rng() * 0.2);
      tipCol.copy(leafCol).multiplyScalar(1.2);
      addLeaf(b, centre, normal, 0.5 + rng() * 0.3, leafCol, tipCol, 0.9, 0.5);
    }
    // blossoms
    const clusters = 3;
    for (let c = 0; c < clusters; c++) {
      const centre = tip.clone().add(
        new THREE.Vector3((rng() - 0.5) * 1.0, 0.15 + rng() * 0.55, (rng() - 0.5) * 1.0),
      );
      for (let f = 0; f < 3; f++) {
        addBlossom(
          b,
          centre.clone().add(new THREE.Vector3((rng() - 0.5) * 0.35, 0, (rng() - 0.5) * 0.35)),
          0.17 + rng() * 0.09,
          rng,
          1,
        );
      }
    }
  }

  return b.build();
}

/** Dense naupaka dome for the backshore. */
function makeNaupaka(rng: () => number): THREE.BufferGeometry {
  const b = new Builder();
  const height = 0.55 + rng() * 0.45;
  const radius = 0.75 + rng() * 0.55;

  const stems = 5;
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2;
    addLimb(
      b,
      new THREE.Vector3(0, -0.15, 0),
      new THREE.Vector3(Math.cos(a) * radius * 0.45, height * 0.7, Math.sin(a) * radius * 0.45),
      0.045,
      0.02,
      4,
      BARK_DARK,
      BARK_MID,
      0,
      0.25,
      2,
    );
  }

  const col = new THREE.Color();
  const tip = new THREE.Color();
  for (let i = 0; i < 90; i++) {
    const dir = randomDirection(rng);
    if (dir.y < -0.15) dir.y = Math.abs(dir.y) * 0.4;
    dir.normalize();
    const p = new THREE.Vector3(
      dir.x * radius,
      height * 0.55 + Math.max(0, dir.y) * height * 0.55,
      dir.z * radius,
    );
    const normal = dir.clone().add(new THREE.Vector3(0, 0.7, 0)).normalize();
    col.copy(pick(rng, NAUPAKA_LEAF)).multiplyScalar(0.9 + rng() * 0.22);
    tip.copy(col).multiplyScalar(1.16);
    addLeaf(b, p, normal, 0.2 + rng() * 0.12, col, tip, 0.5 + rng() * 0.3, 0.85);
  }

  return b.build();
}

/** Low, silvery beach heliotrope. */
function makeHeliotrope(rng: () => number): THREE.BufferGeometry {
  const b = new Builder();
  const radius = 0.9 + rng() * 0.6;
  const height = 0.26 + rng() * 0.2;

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rng();
    addLimb(
      b,
      new THREE.Vector3(0, -0.1, 0),
      new THREE.Vector3(Math.cos(a) * radius * 0.7, height * 0.8, Math.sin(a) * radius * 0.7),
      0.03,
      0.012,
      4,
      BARK_DARK,
      BARK_MID,
      0,
      0.2,
      2,
    );
  }

  const col = new THREE.Color();
  const tip = new THREE.Color();
  for (let i = 0; i < 130; i++) {
    const dir = randomDirection(rng);
    const p = new THREE.Vector3(
      dir.x * radius,
      height * (0.35 + Math.abs(dir.y) * 0.65),
      dir.z * radius,
    );
    const normal = new THREE.Vector3(dir.x * 0.4, 0.9, dir.z * 0.4).normalize();
    col.copy(pick(rng, HELIO_LEAF)).multiplyScalar(0.9 + rng() * 0.2);
    tip.copy(col).multiplyScalar(1.12);
    addLeaf(b, p, normal, 0.13 + rng() * 0.08, col, tip, 0.4 + rng() * 0.3, 0.95);
  }

  return b.build();
}

/* ----------------------------------------------------------------- material */

function makeFoliageMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.7,
  });
  const uniform = { value: 0 };
  foliageTime = uniform;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uForestTime = uniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aSway;\nuniform float uForestTime;',
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        {
          float phase = instanceMatrix[3][0] * 0.14 + instanceMatrix[3][2] * 0.11;
          float t = uForestTime * 0.95 + phase;
          float amp = aSway * 0.085;
          transformed.x += sin(t + position.y * 0.55) * amp;
          transformed.z += cos(t * 0.83 + position.y * 0.47) * amp * 0.8;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'kolea-forest-foliage';
  return material;
}

let foliageTime: { value: number } | null = null;

/* ----------------------------------------------------------------- placement */

interface Placement {
  x: number;
  z: number;
  y: number;
  scale: number;
  rot: number;
  tint: THREE.Color;
}

function cellKey(ix: number, iz: number): number {
  return (ix + 2048) * 8192 + (iz + 2048);
}

class SpacingGrid {
  private cell: number;
  private map = new Map<number, Placement[]>();

  constructor(cell: number) {
    this.cell = cell;
  }

  add(p: Placement): void {
    const key = cellKey(Math.floor(p.x / this.cell), Math.floor(p.z / this.cell));
    const list = this.map.get(key);
    if (list) list.push(p);
    else this.map.set(key, [p]);
  }

  free(x: number, z: number, minDist: number): boolean {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    const d2 = minDist * minDist;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.map.get(cellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (const p of list) {
          const ex = p.x - x;
          const ez = p.z - z;
          if (ex * ex + ez * ez < d2) return false;
        }
      }
    }
    return true;
  }
}

function tintFor(rng: () => number): THREE.Color {
  return new THREE.Color(
    0.86 + rng() * 0.24,
    0.9 + rng() * 0.2,
    0.8 + rng() * 0.24,
  );
}

/* -------------------------------------------------------------------- build */

export function buildForest(ctx: WorldContext): WorldModule {
  const { heightfield: hf, quality, rng } = ctx;
  const group = new THREE.Group();
  group.name = 'forest';

  const material = makeFoliageMaterial();

  const monkeypod = makeMonkeypod(rng);
  const ironwood = makeIronwood(rng);
  const plumeria = makePlumeria(rng);
  const naupaka = makeNaupaka(rng);
  const heliotrope = makeHeliotrope(rng);

  const treeTarget = quality.name === 'high' ? 235 : 150;
  const bushTarget = quality.name === 'high' ? 700 : 420;

  const grid = new SpacingGrid(4);
  const monkeys: Placement[] = [];
  const irons: Placement[] = [];
  const plums: Placement[] = [];

  const inTown = (x: number, z: number) => hf.townMask(x, z) > 0.02;

  const tryPlaceTree = (): Placement | null => {
    for (let attempt = 0; attempt < 14; attempt++) {
      const x = (rng() * 2 - 1) * 330;
      const z = (rng() * 2 - 1) * 330;
      if (inTown(x, z)) continue;
      if (isCity(x, z)) continue;
      if (Math.abs(x) < 152 && z > -20 && z < 112) continue;

      const h = hf.heightAt(x, z);
      if (h < 4.5 || h > 68) continue;
      if (hf.slopeAt(x, z) > 0.55) continue;

      const biome = hf.biomeAt(x, z);
      if (biome !== 'grass' && biome !== 'scrub') continue;

      // broad density clumps rather than an orchard grid
      const density = 0.5 + 0.5 * Math.sin(x * 0.021 + 1.7) * Math.cos(z * 0.017 - 0.6);
      if (rng() > 0.34 + density * 0.72) continue;

      if (!grid.free(x, z, 4)) continue;

      return {
        x,
        z,
        y: h,
        scale: 0.82 + rng() * 0.55,
        rot: rng() * Math.PI * 2,
        tint: tintFor(rng),
      };
    }
    return null;
  };

  // species by elevation band
  const speciesFor = (h: number): 'monkey' | 'iron' | 'plum' => {
    const r = rng();
    if (h < 14) return r < 0.48 ? 'plum' : r < 0.78 ? 'monkey' : 'iron';
    if (h < 34) return r < 0.44 ? 'monkey' : r < 0.78 ? 'iron' : 'plum';
    return r < 0.7 ? 'iron' : 'monkey';
  };

  for (let i = 0; i < treeTarget * 3 && monkeys.length + irons.length + plums.length < treeTarget; i++) {
    const p = tryPlaceTree();
    if (!p) continue;
    grid.add(p);
    const s = speciesFor(p.y);
    if (s === 'monkey') monkeys.push(p);
    else if (s === 'iron') irons.push(p);
    else plums.push(p);
  }

  // A windbreak of ironwoods along the back of the beach.
  for (let x = -200; x <= 200; x += 11 + rng() * 5) {
    const px = x + (rng() - 0.5) * 3;
    const pz = 110 + rng() * 10;
    if (inTown(px, pz)) continue;
    if (isCity(px, pz)) continue;
    const h = hf.heightAt(px, pz);
    if (h < 1.1 || h > 12) continue;
    if (hf.slopeAt(px, pz) > 0.5) continue;
    if (!grid.free(px, pz, 4)) continue;
    const p: Placement = {
      x: px,
      z: pz,
      y: h,
      scale: 0.9 + rng() * 0.35,
      rot: rng() * Math.PI * 2,
      tint: tintFor(rng),
    };
    grid.add(p);
    irons.push(p);
  }

  const addInstances = (
    geometry: THREE.BufferGeometry,
    list: Placement[],
    castShadow: boolean,
    receiveShadow: boolean,
  ): THREE.InstancedMesh | null => {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      dummy.position.set(p.x, p.y - 0.05, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, p.tint);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };

  addInstances(monkeypod, monkeys, true, true);
  addInstances(ironwood, irons, true, true);
  addInstances(plumeria, plums, true, true);

  // ---- colliders for trunks near the village
  const allTrees = [...monkeys, ...irons, ...plums];
  for (const p of allTrees) {
    const dx = p.x;
    const dz = p.z - 52;
    if (dx * dx + dz * dz > 120 * 120) continue;
    const r = 0.3 * p.scale;
    if (r <= 0.25) continue;
    ctx.colliders.push({ x: p.x, z: p.z, r, h: 8 * p.scale });
  }

  // ---- scrub
  const bushGrid = new SpacingGrid(2);
  const nau = [] as Placement[];
  const helio = [] as Placement[];

  for (let i = 0; i < bushTarget * 4 && nau.length + helio.length < bushTarget; i++) {
    const x = (rng() * 2 - 1) * 300;
    const z = (rng() * 2 - 1) * 300;
    if (inTown(x, z)) continue;
    const h = hf.heightAt(x, z);
    if (h < 0.7 || h > 26) continue;
    if (hf.slopeAt(x, z) > 0.52) continue;
    const biome = hf.biomeAt(x, z);
    if (biome === 'water') continue;

    const wantsNaupaka = biome === 'grass' || biome === 'scrub' || h > 3.5;
    if (wantsNaupaka) {
      if (biome !== 'grass' && biome !== 'scrub' && biome !== 'sand') continue;
    } else if (biome !== 'sand') {
      continue;
    }
    if (!bushGrid.free(x, z, 2.1)) continue;

    const p: Placement = {
      x,
      z,
      y: h,
      scale: 0.7 + rng() * 0.7,
      rot: rng() * Math.PI * 2,
      tint: tintFor(rng),
    };
    bushGrid.add(p);
    if (wantsNaupaka) nau.push(p);
    else helio.push(p);
  }

  addInstances(naupaka, nau, false, false);
  addInstances(heliotrope, helio, false, false);

  return {
    group,
    update(dt: number) {
      if (foliageTime) foliageTime.value = Math.min(foliageTime.value + dt, 100000);
    },
    dispose() {
      for (const geo of [monkeypod, ironwood, plumeria, naupaka, heliotrope]) geo.dispose();
      material.dispose();
    },
  };
}
