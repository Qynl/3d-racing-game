/**
 * The people of Kōlea Bay.
 *
 * A crowd that actually walks: every pedestrian is an agent on a navigation graph made
 * of the real sidewalks and the real zebra crossings (both derived from cityplan), so
 * nobody ever stands in a traffic lane unless they are on a crossing. Agents wait at
 * corners, cross at the stripes, window-shop, jog, and dive out of the way of cars.
 *
 * Rendering is fully instanced: each body part is one InstancedMesh shared by the whole
 * crowd, with per-instance colour for skin, shirt, shorts and hair. Animation is written
 * straight into the instance matrices (a few hundred matrix multiplies per frame), which
 * keeps ~95 people to roughly a dozen draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ROADS,
  SIDEWALK,
  blockAt,
  onSidewalk,
  type Road,
} from '../world/cityplan';
import { citySurfaceAt } from '../world/cityroads';
import type { Heightfield } from '../world/heightfield';
import { mulberry32 } from '../engine/noise';

/* ------------------------------------------------------------------- palette */

const SKINS = [0xf2cba6, 0xe0ab7d, 0xc98d5f, 0xa96f45, 0x84512e, 0x5c3720, 0xecc09a] as const;
const SHIRTS = [
  0xf2e7d0, 0xe25b45, 0x2f8f86, 0xe8b23a, 0x3b6fa8, 0xd47a9e, 0x6f9a4a, 0xf0f0ea, 0x8a5fa8,
  0xd85f2a, 0x4fb3c4, 0xf7c6a0, 0x2f3f4f,
] as const;
const SHORTS = [
  0x2f4a63, 0xd8cbb2, 0x8a6a4a, 0x2f6f4f, 0xb2673f, 0x4a4a52, 0xe0d6c0, 0x3d5c8a, 0xc46a52,
] as const;
const HAIR = [0x1b1410, 0x2e1e14, 0x4a3220, 0x6b4a2a, 0xa87a46, 0x241d1a, 0x5a3a22] as const;

const STRAW = 0xd8bf8a;
const CAP_COLOR = 0x3f5a52;
const SHOE = 0x3a2f27;
const BOARD = 0xece0c8;
const BOARD_STRIPE = 0x2f6f6a;
const BAG = 0x6a4a32;

const HIP = 0.93;
const HEAD_OFFSET = 0.58; // neck pivot above the hip
const SHOULDER_OFFSET = 0.48;
const HIP_HALF = 0.09;
const SHOULDER_HALF = 0.205;

/* -------------------------------------------------------------------- kit */

const tmpColor = new THREE.Color();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();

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
): THREE.Matrix4 {
  tmpEuler.set(rx, ry, rz);
  tmpQuat.setFromEuler(tmpEuler);
  tmpPos.set(x, y, z);
  tmpScale.set(sx, sy, sz);
  return new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale);
}

function paint(source: THREE.BufferGeometry, color: number, m?: THREE.Matrix4): THREE.BufferGeometry {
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

class Kit {
  private list: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, color: number, m?: THREE.Matrix4): this {
    this.list.push(paint(g, color, m));
    return this;
  }

  capsule(r: number, len: number, color: number, m?: THREE.Matrix4): this {
    // Two cap rings and seven sides is indistinguishable at any distance a
    // pedestrian is actually seen from, and about a third cheaper than 3x8.
    return this.add(new THREE.CapsuleGeometry(r, len, 2, 7), color, m);
  }

  sphere(r: number, color: number, m?: THREE.Matrix4, w = 10, h = 8): this {
    return this.add(new THREE.SphereGeometry(r, w, h), color, m);
  }

  cyl(rt: number, rb: number, h: number, color: number, m?: THREE.Matrix4, seg = 10): this {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, m);
  }

  box(w: number, h: number, d: number, color: number, m?: THREE.Matrix4): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, m);
  }

  cone(r: number, h: number, color: number, m?: THREE.Matrix4, seg = 7): this {
    return this.add(new THREE.ConeGeometry(r, h, seg), color, m);
  }

  merge(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list.length = 0;
    return merged ?? new THREE.BufferGeometry();
  }
}

const WHITE = 0xffffff;

/**
 * A soft contact shadow per pedestrian: one instanced quad, one draw call, no shadow
 * map cost. The texture is a radial falloff so the edge never reads as a square.
 */
function makeContactShadows(count: number) {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  let map: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
      g.addColorStop(0, 'rgba(0,0,0,0.62)');
      g.addColorStop(0.55, 'rgba(0,0,0,0.34)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
      map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
    }
  }
  const mat = new THREE.MeshBasicMaterial({
    map,
    color: 0x111a16,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
  mesh.name = 'ped-shadows';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  const m = new THREE.Matrix4();
  return {
    mesh,
    place(i: number, x: number, y: number, z: number, scale: number): void {
      m.makeScale(0.92 * scale, 1, 1.18 * scale);
      m.setPosition(x, y, z);
      mesh.setMatrixAt(i, m);
    },
    dispose(): void {
      geo.dispose();
      mat.dispose();
      map?.dispose();
    },
  };
}

/* --------------------------------------------------------------- geometry */

/** Torso, shoulders and collar, authored around the hip. Tinted by shirt colour. */
function torsoGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.188, 0.166, 0.4, WHITE, mat(0, 0.28, 0, 0, 0, 0, 1, 1, 0.72));
  k.cyl(0.19, 0.196, 0.055, WHITE, mat(0, 0.075, 0, 0, 0, 0, 1, 1, 0.74));
  k.cyl(0.07, 0.108, 0.065, WHITE, mat(0, 0.515, 0.005, 0, 0, 0, 1, 1, 0.9));
  for (const s of [-1, 1]) {
    k.sphere(0.083, WHITE, mat(s * 0.183, 0.46, 0, 0, 0, 0, 1.12, 0.88, 0.92), 9, 7);
  }
  // a hint of a placket so plain shirts are not flat
  k.box(0.026, 0.3, 0.02, 0xf4f4f4, mat(0, 0.3, 0.152));
  return k.merge();
}

/** Hips and shorts, authored around the hip. Tinted by shorts colour. */
function shortsGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.sphere(0.168, WHITE, mat(0, 0.03, 0, 0, 0, 0, 1.03, 0.8, 0.9), 10, 8);
  k.cyl(0.172, 0.181, 0.17, WHITE, mat(0, -0.02, 0, 0, 0, 0, 1, 1, 0.87));
  for (const s of [-1, 1]) {
    k.cyl(0.079, 0.083, 0.16, WHITE, mat(s * 0.088, -0.12, 0, 0, 0, 0, 1, 1, 0.92), 8);
  }
  return k.merge();
}

/** One leg, authored around the hip socket. */
function legGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.capsule(0.075, 0.24, WHITE, mat(0, -0.19, 0));
  k.sphere(0.062, WHITE, mat(0, -0.42, 0.005), 8, 6);
  k.capsule(0.056, 0.25, WHITE, mat(0, -0.63, 0.012));
  k.box(0.108, 0.072, 0.235, SHOE, mat(0, -0.885, 0.045));
  k.box(0.112, 0.026, 0.06, 0xf0e8d8, mat(0, -0.925, 0.14));
  return k.merge();
}

/** One arm, authored around the shoulder socket. */
function armGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.sphere(0.062, WHITE, mat(0, 0.005, 0, 0, 0, 0, 1.05, 0.9, 0.95), 8, 6);
  k.capsule(0.055, 0.17, WHITE, mat(0, -0.11, 0));
  k.sphere(0.047, WHITE, mat(0, -0.235, 0.005), 8, 6);
  k.capsule(0.044, 0.17, WHITE, mat(0, -0.34, 0.012));
  k.sphere(0.05, WHITE, mat(0, -0.465, 0.02, 0, 0, 0, 0.8, 1.05, 0.75), 8, 6);
  return k.merge();
}

/** Head and neck, authored around the neck pivot. Tinted by skin tone. */
function headGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.048, 0.058, 0.09, WHITE, mat(0, 0.025, 0));
  k.sphere(0.104, WHITE, mat(0, 0.175, 0, 0, 0, 0, 0.95, 1.06, 1.0), 12, 10);
  k.sphere(0.078, WHITE, mat(0, 0.122, 0.028, 0, 0, 0, 0.9, 0.84, 0.92), 10, 8);
  k.cone(0.017, 0.05, WHITE, mat(0, 0.175, 0.098, Math.PI / 2.1, 0, 0), 6);
  for (const s of [-1, 1]) {
    k.sphere(0.025, WHITE, mat(s * 0.1, 0.168, 0.004, 0, 0, 0, 0.5, 1, 0.8), 6, 5);
  }
  return k.merge();
}

function eyesGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  for (const s of [-1, 1]) {
    k.sphere(0.0125, 0x241c17, mat(s * 0.04, 0.188, 0.092, 0, 0, 0, 1, 1.05, 0.6), 5, 4);
    k.box(0.036, 0.007, 0.012, 0x2c2119, mat(s * 0.043, 0.208, 0.097, 0, 0, s * 0.12));
  }
  return k.merge();
}

function hairGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.add(
    new THREE.SphereGeometry(0.111, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.58),
    WHITE,
    mat(0, 0.178, 0, 0, 0, 0, 1.02, 1.06, 1.02),
  );
  k.sphere(0.058, WHITE, mat(0, 0.215, -0.065, 0, 0, 0, 1.3, 0.9, 1.1), 9, 7);
  return k.merge();
}

function longHairGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.add(
    new THREE.SphereGeometry(0.113, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.6),
    WHITE,
    mat(0, 0.176, 0, 0, 0, 0, 1.03, 1.1, 1.05),
  );
  k.sphere(0.065, WHITE, mat(0, 0.19, -0.06, 0, 0, 0, 1.25, 1.3, 0.9), 10, 8);
  k.capsule(0.05, 0.16, WHITE, mat(0.055, 0.05, -0.075, 0.18, 0, 0.1));
  k.capsule(0.045, 0.13, WHITE, mat(-0.05, 0.06, -0.07, 0.2, 0, -0.08));
  return k.merge();
}

function strawHatGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(0.242, 0.258, 0.016, STRAW, mat(0, 0.268, 0, 0, 0, 0.02), 16);
  k.cyl(0.118, 0.14, 0.1, STRAW, mat(0, 0.32, 0, 0, 0, 0.02), 12);
  k.cyl(0.127, 0.13, 0.022, 0x8a6a45, mat(0, 0.292, 0, 0, 0, 0.02), 12);
  return k.merge();
}

function capGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.add(
    new THREE.SphereGeometry(0.118, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.5),
    CAP_COLOR,
    mat(0, 0.205, 0, 0, 0, 0, 1.03, 0.95, 1.03),
  );
  k.box(0.17, 0.016, 0.12, CAP_COLOR, mat(0, 0.21, 0.11, 0.08, 0, 0));
  return k.merge();
}

function bagGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.box(0.2, 0.22, 0.09, BAG, mat(0.19, 0.02, -0.02, 0, 0.3, 0.06));
  k.box(0.028, 0.46, 0.016, 0x4a3322, mat(0.02, 0.24, 0.03, 0.1, 0, 0.5));
  return k.merge();
}

function boardGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const L = 1.95;
  const W = 0.27;
  shape.moveTo(0, -L / 2);
  shape.quadraticCurveTo(W, -L / 2 + 0.38, W * 0.82, 0);
  shape.quadraticCurveTo(W * 0.48, L / 2 - 0.27, 0, L / 2);
  shape.quadraticCurveTo(-W * 0.48, L / 2 - 0.27, -W * 0.82, 0);
  shape.quadraticCurveTo(-W, -L / 2 + 0.38, 0, -L / 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 1,
    curveSegments: 7,
  });
  geo.center();
  const k = new Kit();
  k.add(geo, BOARD, mat(0.32, 0.22, -0.01, 0.02, 0, 0.1));
  k.box(0.03, 1.6, 0.045, BOARD_STRIPE, mat(0.322, 0.22, 0.0, 0.02, 0, 0.1));
  return k.merge();
}

/* --------------------------------------------------------------- nav graph */

interface NavNode {
  x: number;
  z: number;
  edges: number[];
}

interface NavEdge {
  a: number;
  b: number;
  length: number;
  crossing: boolean;
}

interface Crossing {
  ew: Road;
  ns: Road;
  nw: number;
  ne: number;
  sw: number;
  se: number;
}

function buildGraph(): { nodes: NavNode[]; edges: NavEdge[]; crossings: Crossing[] } {
  const nodes: NavNode[] = [];
  const edges: NavEdge[] = [];
  const key = new Map<string, number>();
  const pair = new Map<string, number>();

  const node = (x: number, z: number): number => {
    const k = `${x.toFixed(2)}|${z.toFixed(2)}`;
    const found = key.get(k);
    if (found !== undefined) return found;
    const id = nodes.length;
    nodes.push({ x, z, edges: [] });
    key.set(k, id);
    return id;
  };

  const edge = (a: number, b: number, crossing: boolean): void => {
    if (a === b) return;
    const k = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (pair.has(k)) return;
    const length = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    if (length < 0.5) return;
    const id = edges.length;
    edges.push({ a, b, length, crossing });
    nodes[a].edges.push(id);
    nodes[b].edges.push(id);
    pair.set(k, id);
  };

  const ew = ROADS.filter((r) => r.axis === 'x').sort((a, b) => a.center - b.center);
  const ns = ROADS.filter((r) => r.axis === 'z').sort((a, b) => a.center - b.center);
  const crossings: Crossing[] = [];

  for (const r of ew) {
    for (const c of ns) {
      const xo = c.width / 2 + SIDEWALK / 2;
      const zo = r.width / 2 + SIDEWALK / 2;
      const nw = node(c.center - xo, r.center - zo);
      const ne = node(c.center + xo, r.center - zo);
      const sw = node(c.center - xo, r.center + zo);
      const se = node(c.center + xo, r.center + zo);
      crossings.push({ ew: r, ns: c, nw, ne, sw, se });
    }
  }

  // Sidewalk runs along every road between adjacent junctions.
  for (const r of ew) {
    const along = crossings.filter((c) => c.ew === r).sort((a, b) => a.ns.center - b.ns.center);
    for (let i = 0; i < along.length - 1; i++) {
      edge(along[i].ne, along[i + 1].nw, false); // north pavement
      edge(along[i].se, along[i + 1].sw, false); // south pavement
    }
  }
  for (const c of ns) {
    const along = crossings.filter((x) => x.ns === c).sort((a, b) => a.ew.center - b.ew.center);
    for (let i = 0; i < along.length - 1; i++) {
      edge(along[i].sw, along[i + 1].nw, false); // west pavement
      edge(along[i].se, along[i + 1].ne, false); // east pavement
    }
  }

  // Zebra crossings: each junction is a square of four crosswalks.
  for (const c of crossings) {
    edge(c.nw, c.sw, true);
    edge(c.ne, c.se, true);
    edge(c.nw, c.ne, true);
    edge(c.sw, c.se, true);
  }

  return { nodes, edges, crossings };
}

/* ------------------------------------------------------------------- people */

type Pose = 'walk' | 'idle' | 'cross';

interface Ped {
  edge: number;
  forward: boolean;
  t: number;
  speed: number;
  phase: number;
  scale: number;
  skin: THREE.Color;
  shirt: THREE.Color;
  shorts: THREE.Color;
  hair: THREE.Color;
  longHair: boolean;
  hat: 0 | 1 | 2;
  bag: boolean;
  board: boolean;
  wait: number;
  pending: number;
  pose: Pose;
  lane: number;
  dive: number;
  diveX: number;
  diveZ: number;
  look: number;
  lean: number;
}

interface Accessory {
  mesh: THREE.InstancedMesh;
  slot: Map<number, number>;
}

export interface PedestrianSystem {
  group: THREE.Group;
  /** Diagnostics: where every agent is and what it is doing. */
  debugState(): Array<{ x: number; z: number; crossing: boolean; diving: boolean; wait: number }>;
  update(
    dt: number,
    elapsed: number,
    camera: THREE.Camera,
    focus: THREE.Vector3,
    cars: Array<{ x: number; z: number; yaw: number; speed: number }>,
  ): void;
  dispose(): void;
}

const COUNT = 96;
const SEED = 0x51ee7;

export function createPedestrians(scene: THREE.Scene, hf: Heightfield): PedestrianSystem {
  const rng = mulberry32(SEED);
  const { nodes, edges } = buildGraph();

  const group = new THREE.Group();
  group.name = 'pedestrians';
  scene.add(group);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.02,
  });

  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];

  const peds: Ped[] = [];
  for (let i = 0; i < COUNT; i++) {
    const edge = Math.floor(rng() * edges.length) % edges.length;
    const p: Ped = {
      edge,
      forward: rng() < 0.5,
      t: rng(),
      speed: 1.0 + rng() * 0.55,
      phase: rng() * Math.PI * 2,
      scale: 0.93 + rng() * 0.14,
      skin: new THREE.Color(pick(SKINS)),
      shirt: new THREE.Color(pick(SHIRTS)),
      shorts: new THREE.Color(pick(SHORTS)),
      hair: new THREE.Color(pick(HAIR)),
      longHair: rng() < 0.34,
      hat: rng() < 0.26 ? 1 : rng() < 0.22 ? 2 : 0,
      bag: rng() < 0.24,
      board: rng() < 0.055,
      wait: rng() < 0.25 ? rng() * 2.5 : 0,
      pending: -1,
      pose: 'walk',
      lane: 0.18 + rng() * 0.5,
      dive: 0,
      diveX: 0,
      diveZ: 0,
      look: (rng() - 0.5) * 0.6,
      lean: 0.03 + rng() * 0.04,
    };
    if (rng() < 0.12) {
      p.speed = 2.0 + rng() * 0.5;
    }
    peds.push(p);
  }

  const geos = {
    torso: torsoGeometry(),
    shorts: shortsGeometry(),
    leg: legGeometry(),
    arm: armGeometry(),
    head: headGeometry(),
    eyes: eyesGeometry(),
    hair: hairGeometry(),
    longHair: longHairGeometry(),
    straw: strawHatGeometry(),
    cap: capGeometry(),
    bag: bagGeometry(),
    board: boardGeometry(),
  };

  function instanced(geo: THREE.BufferGeometry, count: number, cast: boolean): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, material, Math.max(1, count));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = cast;
    m.receiveShadow = true;
    m.frustumCulled = false;
    if (count === 0) m.count = 0;
    group.add(m);
    return m;
  }

  // Pedestrians never write into the shadow map. Ninety-six walkers were costing a
  // full extra copy of their geometry in the shadow pass; a soft contact blob under
  // each one is cheaper, reads better at this shadow-map scale, and keeps them
  // grounded. Their geometry is drawn once, in the colour pass.
  const meshes = {
    torso: instanced(geos.torso, COUNT, false),
    shorts: instanced(geos.shorts, COUNT, false),
    legL: instanced(geos.leg, COUNT, false),
    legR: instanced(geos.leg, COUNT, false),
    armL: instanced(geos.arm, COUNT, false),
    armR: instanced(geos.arm, COUNT, false),
    head: instanced(geos.head, COUNT, false),
    eyes: instanced(geos.eyes, COUNT, false),
    hair: instanced(geos.hair, COUNT, false),
    longHair: instanced(geos.longHair, COUNT, false),
  };

  const shadow = makeContactShadows(COUNT);
  group.add(shadow.mesh);

  const hatStraw = peds.map((p, i) => (p.hat === 1 ? i : -1)).filter((i) => i >= 0);
  const hatCap = peds.map((p, i) => (p.hat === 2 ? i : -1)).filter((i) => i >= 0);
  const bags = peds.map((p, i) => (p.bag ? i : -1)).filter((i) => i >= 0);
  const boards = peds.map((p, i) => (p.board ? i : -1)).filter((i) => i >= 0);

  const accessory = (geo: THREE.BufferGeometry, list: number[], cast: boolean): Accessory => {
    const mesh = instanced(geo, list.length, cast);
    const slot = new Map<number, number>();
    list.forEach((ped, i) => slot.set(ped, i));
    return { mesh, slot };
  };

  const straw = accessory(geos.straw, hatStraw, false);
  const cap = accessory(geos.cap, hatCap, false);
  const bag = accessory(geos.bag, bags, false);
  const board = accessory(geos.board, boards, false);

  // Per-instance colour, set once.
  for (let i = 0; i < peds.length; i++) {
    const p = peds[i];
    meshes.torso.setColorAt(i, p.shirt);
    meshes.shorts.setColorAt(i, p.shorts);
    meshes.legL.setColorAt(i, p.skin);
    meshes.legR.setColorAt(i, p.skin);
    meshes.armL.setColorAt(i, p.skin);
    meshes.armR.setColorAt(i, p.skin);
    meshes.head.setColorAt(i, p.skin);
    meshes.hair.setColorAt(i, p.hair);
    meshes.longHair.setColorAt(i, p.hair);
  }
  for (const m of Object.values(meshes)) {
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  /* ------------------------------------------------------------- simulation */

  const tmpRoot = new THREE.Matrix4();
  const tmpTorso = new THREE.Matrix4();
  const tmpPart = new THREE.Matrix4();
  const tmpRot = new THREE.Matrix4();
  const tmpMove = new THREE.Matrix4();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const scaleV = new THREE.Vector3();

  const nodeOf = (edge: NavEdge, forward: boolean): number => (forward ? edge.a : edge.b);
  const targetOf = (edge: NavEdge, forward: boolean): number => (forward ? edge.b : edge.a);

  function choose(ped: Ped, arrivedAt: number): void {
    const node = nodes[arrivedAt];
    if (!node.edges.length) return;
    // Weight the walk: pavements are cheap, stepping into the road costs extra, so
    // the crowd does not spend its life shuffling back and forth over zebra stripes.
    let total = 0;
    const weights: number[] = [];
    for (const id of node.edges) {
      const w = edges[id].crossing ? 0.34 : 1;
      weights.push(w);
      total += w;
    }
    let pickAt = rng() * total;
    let chosen = node.edges[0];
    for (let i = 0; i < node.edges.length; i++) {
      pickAt -= weights[i];
      if (pickAt <= 0) {
        chosen = node.edges[i];
        break;
      }
    }
    if (node.edges.length > 1 && chosen === ped.edge && rng() < 0.7) {
      let idx = node.edges.indexOf(chosen);
      idx = (idx + 1) % node.edges.length;
      chosen = node.edges[idx];
    }
    const next = edges[chosen];
    const forward = next.a === arrivedAt;
    const crossing = next.crossing;

    ped.edge = chosen;
    ped.forward = forward;
    ped.t = 0;

    if (crossing) {
      // wait for a gap at the kerb, then cross briskly
      ped.pose = 'cross';
      ped.wait = 0.55 + rng() * 1.7;
      ped.speed = 1.25 + rng() * 0.4;
      ped.lane = 0;
    } else {
      ped.pose = 'walk';
      ped.wait = rng() < 0.14 ? 1.6 + rng() * 4.2 : 0;
      ped.speed = rng() < 0.12 ? 2.05 + rng() * 0.5 : 1.0 + rng() * 0.55;
      ped.lane = 0.16 + rng() * 0.52;
    }
    ped.pending = -1;
  }

  function diveFor(ped: Ped, px: number, pz: number, nx: number, nz: number): void {
    // Only dive onto paving that is still pavement.
    for (const d of [1.5, 1.1, 0.75]) {
      for (const s of [1, -1]) {
        const tx = px + nx * d * s;
        const tz = pz + nz * d * s;
        if (onSidewalk(tx, tz) && !blockAt(tx, tz)) {
          ped.dive = 1;
          ped.diveX = nx * d * s;
          ped.diveZ = nz * d * s;
          return;
        }
      }
    }
  }

  function heightAt(x: number, z: number): number {
    return Math.max(hf.heightAt(x, z), citySurfaceAt(x, z));
  }

  function update(
    dt: number,
    elapsed: number,
    camera: THREE.Camera,
    focus: THREE.Vector3,
    cars: Array<{ x: number; z: number; yaw: number; speed: number }>,
  ): void {
    const step = Math.min(dt, 0.06);
    const camX = camera.position.x;
    const camZ = camera.position.z;
    const focusX = focus.x;
    const focusZ = focus.z;

    for (let i = 0; i < peds.length; i++) {
      const ped = peds[i];
      const e = edges[ped.edge];
      let from = nodes[nodeOf(e, ped.forward)];
      let to = nodes[targetOf(e, ped.forward)];

      // Current position along the path, used by the traffic dodge.
      let dxEdge = to.x - from.x;
      let dzEdge = to.z - from.z;
      const edgeLen = Math.hypot(dxEdge, dzEdge) || 1;
      let px = from.x + dxEdge * ped.t;
      let pz = from.z + dzEdge * ped.t;
      if (!e.crossing && ped.lane > 0) {
        const nX = -dzEdge / edgeLen;
        const nZ = dxEdge / edgeLen;
        const side = blockAt(from.x + dxEdge * 0.5 + nX * 1.6, from.z + dzEdge * 0.5 + nZ * 1.6)
          ? 1
          : -1;
        px += nX * ped.lane * side;
        pz += nZ * ped.lane * side;
      }

      // --- dodge cars that are actually heading at this person
      for (let c = 0; c < cars.length; c++) {
        const car = cars[c];
        if (car.speed < 5.5) continue;
        const dx = px - car.x;
        const dz = pz - car.z;
        if (dx * dx + dz * dz > 110) continue;
        if (ped.dive > 0) break;
        const fx = Math.sin(car.yaw);
        const fz = Math.cos(car.yaw);
        const ahead = dx * fx + dz * fz;
        const lateral = dx * -fz + dz * fx;
        if (ahead < -1.2 || ahead > 8.5 || Math.abs(lateral) > 2.6) continue;
        if (Math.abs(lateral) < 0.35 && ahead < 1) continue; // already alongside
        const side = lateral >= 0 ? 1 : -1;
        diveFor(ped, px, pz, -fz * side, fx * side);
      }

      if (ped.dive > 0) {
        ped.dive = Math.max(0, ped.dive - step / 0.72);
      } else if (ped.wait > 0) {
        ped.wait -= step;
        ped.pose = 'idle';
        if (ped.wait <= 0) {
          ped.pose = 'walk';
        }
      } else {
        const len = e.length;
        let advance = ped.speed * step;
        if (e.crossing) {
          // hurry across if a car is bearing down
          for (let c = 0; c < cars.length; c++) {
            const car = cars[c];
            if (car.speed < 4) continue;
            const dx = px - car.x;
            const dz = pz - car.z;
            if (dx * dx + dz * dz > 160) continue;
            const fx = Math.sin(car.yaw);
            const fz = Math.cos(car.yaw);
            const ahead = dx * fx + dz * fz;
            const lateral = dx * -fz + dz * fx;
            if (ahead > 0 && ahead < 12 && Math.abs(lateral) < 5) advance *= 1.9;
          }
        }
        ped.t += advance / len;
        if (ped.t >= 1) {
          const arrived = targetOf(e, ped.forward);
          ped.t = 0;
          ped.wait = 0;
          choose(ped, arrived);
          const ne = edges[ped.edge];
          from = nodes[nodeOf(ne, ped.forward)];
          to = nodes[targetOf(ne, ped.forward)];
        }
      }

      // --- position along the edge, offset toward the building line
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const len = Math.hypot(dx, dz) || 1;
      px = from.x + dx * ped.t;
      pz = from.z + dz * ped.t;
      if (!e.crossing && ped.lane > 0) {
        const nx = -dz / len;
        const nz = dx / len;
        const mx = from.x + dx * 0.5;
        const mz = from.z + dz * 0.5;
        const side = blockAt(mx + nx * 1.6, mz + nz * 1.6) ? 1 : -1;
        px += nx * ped.lane * side;
        pz += nz * ped.lane * side;
      }

      // --- dodge displacement (peaks mid-dive, returns to the path)
      let hop = 0;
      if (ped.dive > 0) {
        hop = Math.sin(Math.PI * (1 - ped.dive)) * 1;
      }
      px += ped.diveX * hop;
      pz += ped.diveZ * hop;

      // --- step around the player so they never stand inside them
      const fd = Math.hypot(px - focusX, pz - focusZ);
      if (fd < 0.62 && fd > 0.001) {
        const push = (0.62 - fd) / 0.62;
        px += ((px - focusX) / fd) * push * 0.5;
        pz += ((pz - focusZ) / fd) * push * 0.5;
      }

      const y = heightAt(px, pz);
      const moving = ped.dive <= 0 && ped.wait <= 0;
      const gait = e.crossing ? 1.25 : ped.speed / 1.25;
      if (moving) ped.phase += step * (4.4 + gait * 2.4);
      else ped.phase += step * 1.1;

      const swing = moving ? Math.sin(ped.phase) * (0.42 + gait * 0.22) : Math.sin(ped.phase * 0.7) * 0.03;
      const bob = moving ? Math.abs(Math.cos(ped.phase)) * 0.028 : Math.sin(elapsed * 1.2 + i) * 0.004;
      const yaw = Math.atan2(dx, dz) + (moving ? 0 : ped.look * 0.4);

      // cull far away; zero-scale instances are free
      const dCam = Math.hypot(px - camX, pz - camZ);
      const visible = dCam < 88 && ped.scale > 0;
      if (!visible) {
        shadow.mesh.setMatrixAt(i, zero);
        for (const m of Object.values(meshes)) m.setMatrixAt(i, zero);
        if (straw.slot.has(i)) straw.mesh.setMatrixAt(straw.slot.get(i)!, zero);
        if (cap.slot.has(i)) cap.mesh.setMatrixAt(cap.slot.get(i)!, zero);
        if (bag.slot.has(i)) bag.mesh.setMatrixAt(bag.slot.get(i)!, zero);
        if (board.slot.has(i)) board.mesh.setMatrixAt(board.slot.get(i)!, zero);
        continue;
      }

      // --- soft contact shadow on the paving
      shadow.place(i, px, y + 0.02, pz, ped.scale);

      // --- root: yaw + scale + position
      const diveLean = ped.dive > 0 ? Math.sin(Math.PI * (1 - ped.dive)) * 0.85 : 0;
      const lean = ped.lean + (ped.dive > 0 ? diveLean : 0) + (moving ? 0.02 : 0);
      euler.set(0, yaw, 0);
      tmpRoot.makeRotationFromEuler(euler);
      tmpRoot.scale(scaleV.setScalar(ped.scale));
      tmpRoot.setPosition(px, y + bob, pz);

      // --- torso
      euler.set(lean, 0, ped.dive > 0 ? diveLean * 0.4 : 0);
      tmpRot.makeRotationFromEuler(euler);
      tmpTorso.copy(tmpRoot).multiply(tmpMove.makeTranslation(0, HIP, 0)).multiply(tmpRot);

      // --- head, hair, hat (turn to look while idle)
      const look = ped.wait > 0 ? ped.look : Math.sin(elapsed * 0.5 + i) * 0.12;
      const nod = Math.sin(elapsed * 0.8 + i * 1.3) * 0.04;
      tmpPart
        .copy(tmpTorso)
        .multiply(tmpMove.makeTranslation(0, HEAD_OFFSET, 0))
        .multiply(tmpRot.makeRotationY(look))
        .multiply(tmpMove.makeRotationX(nod));
      meshes.head.setMatrixAt(i, tmpPart);
      meshes.hair.setMatrixAt(i, tmpPart);
      meshes.longHair.setMatrixAt(i, ped.longHair ? tmpPart : zero);
      tmpPart.multiply(tmpMove.makeRotationX(0));
      const eyeM = tmpPart.clone();
      meshes.eyes.setMatrixAt(i, eyeM);
      if (straw.slot.has(i)) straw.mesh.setMatrixAt(straw.slot.get(i)!, tmpPart);
      if (cap.slot.has(i)) cap.mesh.setMatrixAt(cap.slot.get(i)!, tmpPart);

      // --- arms, counter-swinging
      for (const s of [-1, 1] as const) {
        const armSwing = -swing * s * 0.9 + (ped.dive > 0 ? -0.9 : 0);
        euler.set(armSwing, 0, s * 0.08);
        tmpPart
          .copy(tmpTorso)
          .multiply(tmpMove.makeTranslation(s * SHOULDER_HALF, SHOULDER_OFFSET, 0))
          .multiply(tmpRot.makeRotationFromEuler(euler));
        (s < 0 ? meshes.armL : meshes.armR).setMatrixAt(i, tmpPart);
      }

      // --- legs
      for (const s of [-1, 1] as const) {
        const legSwing = swing * s;
        tmpPart
          .copy(tmpRoot)
          .multiply(tmpMove.makeTranslation(s * HIP_HALF, HIP, 0))
          .multiply(tmpRot.makeRotationX(legSwing));
        (s < 0 ? meshes.legL : meshes.legR).setMatrixAt(i, tmpPart);
      }

      meshes.shorts.setMatrixAt(i, tmpTorso);
      meshes.torso.setMatrixAt(i, tmpTorso);

      if (bag.slot.has(i)) bag.mesh.setMatrixAt(bag.slot.get(i)!, tmpTorso);
      if (board.slot.has(i)) board.mesh.setMatrixAt(board.slot.get(i)!, tmpTorso);
    }

    for (const m of Object.values(meshes)) m.instanceMatrix.needsUpdate = true;
    straw.mesh.instanceMatrix.needsUpdate = true;
    cap.mesh.instanceMatrix.needsUpdate = true;
    bag.mesh.instanceMatrix.needsUpdate = true;
    board.mesh.instanceMatrix.needsUpdate = true;
    shadow.mesh.instanceMatrix.needsUpdate = true;
  }

  function dispose(): void {
    scene.remove(group);
    for (const g of Object.values(geos)) g.dispose();
    for (const m of Object.values(meshes)) m.dispose();
    straw.mesh.dispose();
    cap.mesh.dispose();
    bag.mesh.dispose();
    board.mesh.dispose();
    shadow.mesh.dispose();
    shadow.dispose();
    material.dispose();
  }

  function debugState(): Array<{ x: number; z: number; crossing: boolean; diving: boolean; wait: number }> {
    return peds.map((p) => {
      const e = edges[p.edge];
      const from = nodes[nodeOf(e, p.forward)];
      const to = nodes[targetOf(e, p.forward)];
      return {
        x: from.x + (to.x - from.x) * p.t,
        z: from.z + (to.z - from.z) * p.t,
        crossing: e.crossing,
        diving: p.dive > 0,
        wait: p.wait,
      };
    });
  }

  return { group, update, dispose, debugState };
}
