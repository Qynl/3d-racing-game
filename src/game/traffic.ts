/**
 * Traffic: the town's moving and parked cars.
 *
 * Moving cars follow the clockwise lane loops baked into `cityplan.ts`, so they keep
 * to the right-hand lane, turn at junctions and never cut across a sidewalk. They
 * brake for each other, brake for the player's car, and slow for tight corners.
 * Parked cars fill the Ocean Drive bays and the police forecourt, and register real
 * colliders so nobody walks or drives through them.
 *
 * Rendering is deliberately cheap: traffic never uses the high-detail `buildCarModel`
 * kit (that is for the player's car and the police). Each moving car is one merged
 * vertex-coloured body plus four wheels, only drawn within 70 m, and every parked car
 * is baked into a single static mesh for the whole town.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../engine/noise';
import type { Heightfield } from '../world/heightfield';
import type { Collider } from '../world/types';
import {
  CIVIC_LOTS,
  TRAFFIC_LOOPS,
  inLot,
  parkingBays,
  type TrafficLoop,
} from '../world/cityplan';
import { citySurfaceAt } from '../world/cityroads';
import { CAR_COLORS, CAR_DIMS, type CarKind } from './cartypes';
import { createSignals } from './signals';

export interface TrafficBody {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  halfLength: number;
  halfWidth: number;
  kind: CarKind;
  /** True once this parked car has been stolen; collision code should ignore it. */
  hidden?: boolean;
}

/** A kerbside car the player can walk up to and take. */
export interface ParkedCar {
  x: number;
  z: number;
  yaw: number;
  kind: CarKind;
  color: number;
}

export interface TrafficSystem {
  group: THREE.Group;
  update(dt: number, player: { x: number; z: number; inVehicle: boolean; speed: number }): void;
  readonly bodies: TrafficBody[];
  /** Every parked slot, in a stable order. Stolen entries stay in the array. */
  readonly parked: ParkedCar[];
  /** Index of the closest parked car whose body is within `maxDist`, or -1. */
  parkedIndexNear(x: number, z: number, maxDist: number): number;
  /** Remove a parked car from the world (mesh, collider, collision body). */
  stealParked(index: number): ParkedCar | null;
  bump(index: number, nx: number, nz: number): void;
  dispose(): void;
}

interface Path {
  points: Array<{ x: number; z: number }>;
  cum: number[];
  length: number;
}

interface Car {
  body: TrafficBody;
  bodyIndex: number;
  /** Moving traffic only: the merged body and its four wheels. */
  mesh: THREE.Mesh | null;
  wheels: THREE.Mesh[];
  loop: number;
  s: number;
  speed: number;
  cruise: number;
  steer: number;
  pushX: number;
  pushZ: number;
  hit: number;
  spin: number;
  moving: boolean;
  stuck: number;
  priority: number;
  patience: number;
}

const ACCEL = 3.4;
const BRAKE = 8.5;

/** Moving cars live in memory at 30; only those within drawRange are rendered. */
const MOVING_TARGET = 30;
const DRAW_RANGE = 70;
const WHEEL_RANGE = 25;

/* --------------------------------------------------------------- geometries */

const COL = {
  glass: 0x1b272b,
  tyre: 0x171719,
  rim: 0xa9aca8,
  trim: 0x2b3033,
  chrome: 0xc9cec9,
  head: 0xfff2cf,
  tail: 0xcf3a2c,
  plate: 0xe6e0cf,
} as const;

const tmpColor = new THREE.Color();

class Geo {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];

  tri(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    nx: number,
    ny: number,
    nz: number,
    color: number,
  ): void {
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    tmpColor.setHex(color);
    for (let i = 0; i < 3; i++) this.col.push(tmpColor.r, tmpColor.g, tmpColor.b);
  }

  /** Axis-aligned box, optionally yawed about its own centre. */
  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: number,
    ry = 0,
  ): void {
    const hw = w / 2;
    const hh = h / 2;
    const hd = d / 2;
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const p = (lx: number, ly: number, lz: number): [number, number, number] => [
      x + lx * c + lz * s,
      y + ly,
      z - lx * s + lz * c,
    ];
    const n = (lx: number, ly: number, lz: number): [number, number, number] => [
      lx * c + lz * s,
      ly,
      -lx * s + lz * c,
    ];

    const faces: Array<{
      n: [number, number, number];
      v: Array<[number, number, number]>;
    }> = [
      { n: [0, 0, 1], v: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
      { n: [0, 0, -1], v: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] },
      { n: [1, 0, 0], v: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },
      { n: [-1, 0, 0], v: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
      { n: [0, 1, 0], v: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },
      { n: [0, -1, 0], v: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
    ];

    for (const face of faces) {
      const nn = n(face.n[0], face.n[1], face.n[2]);
      const a = p(...face.v[0]);
      const b = p(...face.v[1]);
      const cc = p(...face.v[2]);
      const dd = p(...face.v[3]);
      this.tri(a[0], a[1], a[2], b[0], b[1], b[2], cc[0], cc[1], cc[2], nn[0], nn[1], nn[2], color);
      this.tri(a[0], a[1], a[2], cc[0], cc[1], cc[2], dd[0], dd[1], dd[2], nn[0], nn[1], nn[2], color);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** One wheel: tyre and a lighter rim, axis along local X so it can spin. */
function wheelGeometry(radius: number): THREE.BufferGeometry {
  const g = new Geo();
  const segs = 10;
  const width = 0.24;
  const inner = radius * 0.62;
  const hw = width / 2;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const y0 = Math.cos(a0) * radius;
    const z0 = Math.sin(a0) * radius;
    const y1 = Math.cos(a1) * radius;
    const z1 = Math.sin(a1) * radius;
    const nx = 0;
    const ny = Math.cos((a0 + a1) / 2);
    const nz = Math.sin((a0 + a1) / 2);

    g.tri(-hw, y0, z0, -hw, y1, z1, hw, y1, z1, nx, ny, nz, COL.tyre);
    g.tri(-hw, y0, z0, hw, y1, z1, hw, y0, z0, nx, ny, nz, COL.tyre);

    // rim disc on the outer face
    const rx = hw + 0.005;
    g.tri(
      rx,
      Math.cos(a0) * inner,
      Math.sin(a0) * inner,
      rx,
      Math.cos(a1) * inner,
      Math.sin(a1) * inner,
      rx,
      0,
      0,
      1,
      0,
      0,
      COL.rim,
    );
  }
  return g.build();
}

const wheelCache = new Map<CarKind, THREE.BufferGeometry>();
function wheelsFor(kind: CarKind): THREE.BufferGeometry {
  let g = wheelCache.get(kind);
  if (!g) {
    g = wheelGeometry(CAR_DIMS[kind].wheelRadius);
    wheelCache.set(kind, g);
  }
  return g;
}

function wheelOffsets(kind: CarKind): Array<[number, number, number]> {
  const d = CAR_DIMS[kind];
  const x = d.track / 2 - 0.03;
  const z = d.wheelBase / 2;
  return [
    [-x, d.wheelRadius, z],
    [x, d.wheelRadius, z],
    [-x, d.wheelRadius, -z],
    [x, d.wheelRadius, -z],
  ];
}

/**
 * A traffic-grade car: enough silhouette to read as a sedan, hatch, pickup, sports
 * car, taxi or van at ten metres, for roughly 500 triangles and one draw call.
 * Local space: +Z forward, origin on the ground between the axles.
 */
function carBody(kind: CarKind, color: number): THREE.BufferGeometry {
  const g = new Geo();
  const d = CAR_DIMS[kind];
  const w = d.width;
  const l = d.length;
  const h = d.height;
  const clearance = 0.15;
  const sill = clearance + 0.16;
  const beltline = h * 0.62;
  const roof = h * 0.95;

  const paint = color;
  const darkPaint = new THREE.Color(color).multiplyScalar(0.72).getHex();

  // lower body / sills
  g.box(w, beltline - sill, l * 0.97, 0, (beltline + sill) / 2, 0, paint);
  g.box(w * 0.99, 0.12, l * 0.98, 0, sill, 0, darkPaint);

  // bumpers
  g.box(w * 0.94, 0.2, 0.22, 0, sill + 0.16, l / 2 - 0.02, COL.trim);
  g.box(w * 0.94, 0.2, 0.2, 0, sill + 0.16, -l / 2 + 0.02, COL.trim);

  if (kind === 'van') {
    // one tall volume with a windscreen band
    g.box(w * 0.97, roof - beltline, l * 0.9, 0, (roof + beltline) / 2, -l * 0.03, paint);
    g.box(w * 0.9, 0.46, 0.06, 0, beltline + 0.42, l * 0.44, COL.glass);
    for (const sx of [-1, 1]) {
      g.box(0.04, 0.42, l * 0.32, sx * (w / 2 - 0.01), beltline + 0.38, l * 0.16, COL.glass);
      g.box(0.04, 0.42, l * 0.18, sx * (w / 2 - 0.01), beltline + 0.38, -l * 0.26, COL.glass);
    }
    g.box(w * 0.96, 0.06, l * 0.9, 0, roof + 0.03, -l * 0.03, darkPaint);
  } else if (kind === 'pickup') {
    // cab forward, open bed aft
    g.box(w * 0.94, roof - beltline, l * 0.34, 0, (roof + beltline) / 2, l * 0.08, paint);
    g.box(w * 0.86, 0.42, 0.05, 0, beltline + 0.3, l * 0.25, COL.glass);
    g.box(w * 0.84, 0.34, l * 0.4, 0, beltline + 0.06, -l * 0.27, 0x2a2724);
    for (const sx of [-1, 1]) {
      g.box(0.1, 0.34, l * 0.44, sx * (w / 2 - 0.05), beltline - 0.02, -l * 0.27, paint);
      g.box(0.03, 0.34, l * 0.16, sx * (w / 2 - 0.02), beltline + 0.28, l * 0.04, COL.glass);
    }
    g.box(w * 0.94, 0.32, 0.08, 0, beltline + 0.02, -l / 2 + 0.06, paint);
  } else {
    // cabin
    const cabinLen = kind === 'hatch' ? l * 0.46 : kind === 'sports' ? l * 0.34 : l * 0.4;
    const cabinZ = kind === 'hatch' ? -l * 0.13 : kind === 'sports' ? -l * 0.02 : -l * 0.05;
    const cabinRoof = kind === 'sports' ? h * 0.88 : roof;
    g.box(w * 0.84, cabinRoof - beltline, cabinLen, 0, (cabinRoof + beltline) / 2, cabinZ, paint);
    // roof
    g.box(w * 0.8, 0.06, cabinLen * 0.86, 0, cabinRoof + 0.01, cabinZ, darkPaint);
    // windscreen (front), rear glass, side glass
    const wLen = kind === 'sports' ? 0.52 : 0.44;
    g.box(w * 0.76, wLen, 0.05, 0, beltline + wLen / 2 - 0.04, cabinZ + cabinLen / 2 + 0.01, COL.glass);
    g.box(w * 0.76, wLen * 0.82, 0.05, 0, beltline + wLen * 0.41 - 0.02, cabinZ - cabinLen / 2 - 0.01, COL.glass);
    for (const sx of [-1, 1]) {
      g.box(0.035, wLen * 0.8, cabinLen * 0.78, sx * (w * 0.42), beltline + wLen * 0.36, cabinZ, COL.glass);
    }
    // bonnet and boot
    g.box(w * 0.88, 0.1, l * 0.26, 0, beltline + 0.03, l * 0.31, paint);
    if (kind !== 'hatch') {
      g.box(w * 0.86, 0.09, l * 0.2, 0, beltline + 0.02, -l * 0.34, paint);
    }
    if (kind === 'sports') {
      g.box(w * 0.8, 0.07, 0.22, 0, beltline + 0.16, -l * 0.43, darkPaint);
      for (const sx of [-1, 1]) {
        g.box(0.06, 0.18, 0.16, sx * w * 0.3, beltline + 0.08, -l * 0.42, darkPaint);
      }
    }
  }

  // lights + plates, always visible thanks to the emissive-bright palette
  for (const sx of [-1, 1]) {
    g.box(w * 0.2, 0.13, 0.05, sx * w * 0.31, beltline - 0.03, l / 2 + 0.005, COL.head);
    g.box(w * 0.2, 0.12, 0.05, sx * w * 0.31, beltline - 0.03, -l / 2 - 0.005, COL.tail);
  }
  g.box(w * 0.34, 0.11, 0.03, 0, sill + 0.16, l / 2 + 0.1, COL.plate);
  g.box(w * 0.34, 0.11, 0.03, 0, sill + 0.16, -l / 2 - 0.1, COL.plate);
  g.box(w * 0.42, 0.1, 0.04, 0, sill + 0.28, l / 2 + 0.02, COL.trim);

  // mirrors
  for (const sx of [-1, 1]) {
    g.box(0.16, 0.09, 0.1, sx * (w * 0.46), beltline + 0.34, l * 0.14, darkPaint);
  }

  if (kind === 'taxi') {
    g.box(0.62, 0.2, 0.3, 0, roof + 0.14, -0.05, 0xf2c33c);
    g.box(0.5, 0.12, 0.02, 0, roof + 0.14, 0.16, 0x2a2a28);
  }

  return g.build();
}

/* ------------------------------------------------------------------- paths */

function buildPath(loop: TrafficLoop): Path {
  const points = loop.points.map((p) => ({ x: p.x, z: p.z }));
  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(b.x - a.x, b.z - a.z);
    cum.push(total);
  }
  return { points, cum, length: total };
}

function pointAt(path: Path, s: number, out: { x: number; z: number }): void {
  const L = path.length;
  let d = s % L;
  if (d < 0) d += L;
  let i = 0;
  while (i < path.points.length - 1 && path.cum[i + 1] < d) i++;
  const a = path.points[i];
  const b = path.points[(i + 1) % path.points.length];
  const segLen = path.cum[i + 1] - path.cum[i] || 1;
  const t = (d - path.cum[i]) / segLen;
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.z + (b.z - a.z) * t;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

/* ------------------------------------------------------------------ system */

export function createTraffic(
  scene: THREE.Scene,
  hf: Heightfield,
  colliders: Collider[],
): TrafficSystem {
  const group = new THREE.Group();
  group.name = 'traffic';
  scene.add(group);

  // The signal controller owns the junction phases and the lens glow; traffic reads
  // its stop lines, so the lights and the cars can never disagree.
  const signals = createSignals();
  group.add(signals.group);

  const rng = mulberry32(0x7a1c0de);
  const paths = TRAFFIC_LOOPS.map(buildPath);
  const cars: Car[] = [];
  const bodies: TrafficBody[] = [];
  const tmp = { x: 0, z: 0 };
  const tmp2 = { x: 0, z: 0 };

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.34,
    envMapIntensity: 0.95,
  });
  material.name = 'traffic-paint';

  const surface = (x: number, z: number): number =>
    Math.max(hf.heightAt(x, z), citySurfaceAt(x, z));

  const movingKinds: CarKind[] = [
    'sedan',
    'sedan',
    'sedan',
    'hatch',
    'hatch',
    'pickup',
    'sports',
    'taxi',
    'van',
  ];

  // Parked cars are baked in small batches rather than one giant mesh: stealing a
  // car only re-merges its own batch of two dozen, which costs a millisecond instead
  // of rebuilding the whole town's parking.
  const parked: ParkedCar[] = [];
  const parkedBody: TrafficBody[] = [];
  const parkedGeo: Array<THREE.BufferGeometry | null> = [];
  const parkedCollider: Array<Collider | null> = [];
  const parkedStolen: boolean[] = [];
  const batchMeshes: THREE.Mesh[] = [];
  const BATCH = 24;

  function addBody(
    kind: CarKind,
    x: number,
    z: number,
    yaw: number,
    moving: boolean,
    loopIndex = -1,
    s = 0,
  ): Car {
    const dims = CAR_DIMS[kind];
    const body: TrafficBody = {
      x,
      z,
      yaw,
      speed: 0,
      halfLength: dims.length / 2,
      halfWidth: dims.width / 2,
      kind,
    };
    const car: Car = {
      body,
      bodyIndex: bodies.length,
      mesh: null,
      wheels: [],
      loop: loopIndex,
      s,
      speed: 0,
      cruise: 8 + rng() * 4.6,
      steer: 0,
      pushX: 0,
      pushZ: 0,
      hit: 0,
      spin: 0,
      moving,
      stuck: 0,
      priority: 0,
      patience: 1.6 + rng() * 1.4,
    };
    bodies.push(body);
    cars.push(car);
    return car;
  }

  /* ---------------------------------------------------------- moving traffic */

  const perLoop: number[] = paths.map((p) => clamp(Math.round(p.length / 80), 1, 4));
  let placed = perLoop.reduce((a, b) => a + b, 0);
  while (placed < MOVING_TARGET) {
    let best = -1;
    let bestLen = -1;
    for (let i = 0; i < paths.length; i++) {
      if (perLoop[i] >= 4) continue;
      const density = paths[i].length / perLoop[i];
      if (density > bestLen) {
        bestLen = density;
        best = i;
      }
    }
    if (best < 0) break;
    perLoop[best]++;
    placed++;
  }

  const movingGeometryCache = new Map<string, THREE.BufferGeometry>();
  function movingGeometry(kind: CarKind, color: number): THREE.BufferGeometry {
    const key = `${kind}:${color}`;
    let geo = movingGeometryCache.get(key);
    if (!geo) {
      geo = carBody(kind, color);
      movingGeometryCache.set(key, geo);
    }
    return geo;
  }

  for (let i = 0; i < paths.length; i++) {
    const count = perLoop[i];
    if (count === 0) continue;
    const spacing = paths[i].length / count;
    for (let k = 0; k < count; k++) {
      const s = k * spacing + rng() * spacing * 0.25;
      pointAt(paths[i], s, tmp);
      const ahead = pointAt(paths[i], s + 2, tmp2);
      const yaw = Math.atan2(tmp2.x - tmp.x, tmp2.z - tmp.z);
      const kind = movingKinds[Math.floor(rng() * movingKinds.length)];
      const color = CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];

      const car = addBody(kind, tmp.x, tmp.z, yaw, true, i, s);
      const mesh = new THREE.Mesh(movingGeometry(kind, color), material);
      mesh.name = 'traffic-car';
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.position.set(tmp.x, surface(tmp.x, tmp.z), tmp.z);
      mesh.rotation.y = yaw;
      group.add(mesh);
      car.mesh = mesh;

      for (const [ox, oy, oz] of wheelOffsets(kind)) {
        const wheel = new THREE.Mesh(wheelsFor(kind), material);
        wheel.name = 'traffic-wheel';
        wheel.castShadow = true;
        wheel.position.set(ox, oy, oz);
        wheel.rotation.order = 'YXZ';
        mesh.add(wheel);
        car.wheels.push(wheel);
      }

      car.speed = car.cruise * 0.7;
      car.body.speed = car.speed;
    }
  }

  /* --------------------------------------------------------- parked traffic */

  const bays = parkingBays();
  const parkedKinds: CarKind[] = ['sedan', 'hatch', 'pickup', 'sports', 'van', 'taxi'];
  const forecourt: Array<{ x: number; z: number; yaw: number }> = [];

  for (const lot of CIVIC_LOTS) {
    for (let i = 0; i < 4; i++) {
      const x = lot.x - 8 + i * 5.4;
      const z = lot.z + lot.d / 2 + 5.2;
      if (!inLot(x, z, 1.8)) forecourt.push({ x, z, yaw: Math.PI / 2 });
    }
  }

  const slots = [...bays, ...forecourt];
  const matrix = new THREE.Matrix4();
  const wheelMatrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (const slot of slots) {
    const kind = parkedKinds[Math.floor(rng() * parkedKinds.length)];
    const color = CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
    // Nudge kerbside cars 15 cm outward so passing traffic clears their mirrors.
    const outward = Math.abs(slot.z - 84) < 7 ? Math.sign(slot.z - 84) * 0.15 : 0;
    const px = slot.x;
    const pz = slot.z + outward;
    const car = addBody(kind, px, pz, slot.yaw, false);
    car.body.speed = 0;

    const dims = CAR_DIMS[kind];
    const collider: Collider = {
      x: px,
      z: pz,
      r: Math.hypot(dims.width / 2, dims.length / 2),
      h: dims.height,
      box: { hx: dims.width / 2 + 0.05, hz: dims.length / 2 + 0.05, rot: -slot.yaw },
    };
    colliders.push(collider);

    // Bake this car, wheels included, into one geometry we can merge and unmerge.
    const y = surface(px, pz);
    quat.setFromAxisAngle(yAxis, slot.yaw);
    pos.set(px, y, pz);
    matrix.compose(pos, quat, one);

    const bodyGeo = carBody(kind, color);
    bodyGeo.applyMatrix4(matrix);
    const pieces: THREE.BufferGeometry[] = [bodyGeo];
    const wheelGeo = wheelsFor(kind);
    for (const [ox, oy, oz] of wheelOffsets(kind)) {
      wheelMatrix.makeTranslation(ox, oy, oz);
      wheelMatrix.premultiply(matrix);
      const wg = wheelGeo.clone();
      wg.applyMatrix4(wheelMatrix);
      pieces.push(wg);
    }
    const whole = mergeGeometries(pieces, false);
    for (const piece of pieces) piece.dispose();

    parked.push({ x: px, z: pz, yaw: slot.yaw, kind, color });
    parkedBody.push(car.body);
    parkedGeo.push(whole);
    parkedCollider.push(collider);
    parkedStolen.push(false);
  }

  function rebuildBatch(batch: number): void {
    const mesh = batchMeshes[batch];
    if (!mesh) return;
    const start = batch * BATCH;
    const end = Math.min(parked.length, start + BATCH);
    const geos: THREE.BufferGeometry[] = [];
    for (let i = start; i < end; i++) {
      const g = parkedGeo[i];
      if (g && !parkedStolen[i]) geos.push(g);
    }
    mesh.geometry.dispose();
    if (geos.length === 0) {
      mesh.geometry = new THREE.BufferGeometry();
      mesh.visible = false;
      return;
    }
    const merged = mergeGeometries(geos, false);
    if (!merged) {
      mesh.geometry = new THREE.BufferGeometry();
      mesh.visible = false;
      return;
    }
    merged.computeBoundingSphere();
    mesh.geometry = merged;
    mesh.visible = true;
  }

  for (let b = 0; b < Math.ceil(parked.length / BATCH); b++) {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.name = 'traffic-parked';
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.visible = false;
    group.add(mesh);
    batchMeshes.push(mesh);
    rebuildBatch(b);
  }

  /* --------------------------------------------------------- parked queries */

  function parkedIndexNear(x: number, z: number, maxDist: number): number {
    let best = maxDist * maxDist;
    let index = -1;
    for (let i = 0; i < parked.length; i++) {
      if (parkedStolen[i]) continue;
      const p = parked[i];
      const dx = p.x - x;
      const dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        index = i;
      }
    }
    return index;
  }

  function stealParked(index: number): ParkedCar | null {
    const p = parked[index];
    if (!p || parkedStolen[index]) return null;
    parkedStolen[index] = true;

    // Parked bodies are still in `bodies` for the player's collision pass; park them
    // far away rather than splicing the array, which would invalidate every index.
    const body = parkedBody[index];
    if (body) {
      body.hidden = true;
      body.x = 1e6;
      body.z = 1e6;
      body.speed = 0;
    }
    const collider = parkedCollider[index];
    if (collider) {
      const ci = colliders.indexOf(collider);
      if (ci >= 0) colliders.splice(ci, 1);
      parkedCollider[index] = null;
    }
    const g = parkedGeo[index];
    if (g) {
      g.dispose();
      parkedGeo[index] = null;
    }
    rebuildBatch(Math.floor(index / BATCH));
    return { ...p };
  }

  /* ------------------------------------------------------------------ update */

  const look = { x: 0, z: 0 };

  function update(
    dt: number,
    player: { x: number; z: number; inVehicle: boolean; speed: number },
  ): void {
    dt = Math.min(dt, 0.05);

    signals.update(dt);

    for (const car of cars) {
      if (!car.moving) continue;
      const b = car.body;
      const path = paths[car.loop];
      const fx = Math.sin(b.yaw);
      const fz = Math.cos(b.yaw);

      /* ---- steering toward a look-ahead point */
      pointAt(path, car.s + 5.5 + car.speed * 0.42, look);
      const desired = Math.atan2(look.x - b.x, look.z - b.z);
      const delta = wrapAngle(desired - b.yaw);
      car.steer = clamp(delta, -0.6, 0.6);
      const maxTurn = Math.min(3.0, 1.5 + 8 / Math.max(4, car.speed)) * dt;
      b.yaw += clamp(delta, -maxTurn, maxTurn);

      /* ---- speed targets */
      let target = car.cruise;
      target *= 1 - Math.min(0.55, Math.abs(delta) * 1.15);
      if (Math.abs(delta) > 0.5) target = Math.min(target, 4.2);

      for (const other of cars) {
        if (other === car || other.loop !== car.loop || !other.moving) continue;
        let gap = other.s - car.s;
        gap = ((gap % path.length) + path.length) % path.length;
        if (gap > 0 && gap < 14) {
          target = Math.min(target, gap < 2.4 ? 0 : Math.max(1.4, gap * 0.8));
        }
      }

      if (car.speed < 0.6) {
        car.stuck += dt;
        if (car.stuck > car.patience) {
          car.priority = 2.8;
          car.stuck = 0;
          car.patience = 1.8 + (car.cruise % 1.3);
        }
      } else {
        car.stuck = Math.max(0, car.stuck - dt * 1.5);
      }
      if (car.priority > 0) car.priority = Math.max(0, car.priority - dt);

      if (car.priority <= 0) {
        for (const other of cars) {
          if (other === car || other.loop === car.loop) continue;
          const ox = other.body.x - b.x;
          const oz = other.body.z - b.z;
          const d2 = ox * ox + oz * oz;
          if (d2 > 64) continue;
          const dist = Math.sqrt(d2) || 1;
          const ahead = (ox * fx + oz * fz) / dist;
          // Cross traffic only matters when it is practically inside our nose; the
          // signals now own junction priority, so braking for a car twenty metres
          // away on the cross street just makes the whole grid crawl.
          if (ahead > 0.88 && dist < 5.4) {
            target = Math.min(target, dist < 4.2 ? 0 : 3.4);
          }
        }
      }

      if (player.inVehicle) {
        const ox = player.x - b.x;
        const oz = player.z - b.z;
        const dist = Math.hypot(ox, oz) || 1;
        const ahead = (ox * fx + oz * fz) / dist;
        if (ahead > 0.55 && dist < 13) {
          target = Math.min(target, Math.max(0, (dist - 6.2) * 0.75));
        }
      }

      if (car.hit > 0) {
        car.hit = Math.max(0, car.hit - dt);
        target = Math.min(target, 2.6);
      }

      // Red and amber lights: brake on a real deceleration curve so the car settles
      // just short of the stop line instead of parking twenty metres back.
      const alongX = Math.abs(fx) >= Math.abs(fz);
      const stop = signals.nextStop(alongX ? 'x' : 'z', b.x, b.z, fx, fz);
      // Only brake while the stop line is still ahead. `nextStop` returns <= 0 once
      // the car is past it, and braking on that parked cars inside the box.
      if (stop > 0.9 && stop < 24) {
        // Keep the whole car behind the line, not just its centre: the stop line sits
        // at the near edge of the crosswalk, so leave half a car length plus a nose.
        const room = Math.max(0, stop - 2.4);
        const brakeTarget = Math.sqrt(2 * 5.5 * room);
        target = brakeTarget < 0.4 ? 0 : Math.min(target, brakeTarget);
      }

      if (car.speed < target) {
        car.speed = Math.min(target, car.speed + ACCEL * dt);
      } else {
        car.speed = Math.max(target, car.speed - BRAKE * dt);
      }
      car.speed = Math.max(0, car.speed);

      const slip = car.speed * dt;
      car.s += slip;
      b.x += Math.sin(b.yaw) * slip;
      b.z += Math.cos(b.yaw) * slip;
      b.speed = car.speed;

      pointAt(path, car.s, tmp);
      pointAt(path, car.s + 1.2, tmp2);
      let tx = tmp2.x - tmp.x;
      let tz = tmp2.z - tmp.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const nx = -tz;
      const nz = tx;
      const off = (b.x - tmp.x) * nx + (b.z - tmp.z) * nz;
      if (Math.abs(off) > 0.55) {
        const clamped = clamp(off, -0.55, 0.55);
        b.x += (clamped - off) * nx;
        b.z += (clamped - off) * nz;
      }

      if (Math.abs(car.pushX) > 0.001 || Math.abs(car.pushZ) > 0.001) {
        b.x += car.pushX * dt * 6;
        b.z += car.pushZ * dt * 6;
        car.pushX *= Math.exp(-3.4 * dt);
        car.pushZ *= Math.exp(-3.4 * dt);
      }
    }

    // Pose and cull: bodies simulate everywhere, but only seven-odd cars are drawn.
    for (const car of cars) {
      if (!car.moving || !car.mesh) continue;
      const b = car.body;
      const dx = b.x - player.x;
      const dz = b.z - player.z;
      const d2 = dx * dx + dz * dz;
      const visible = d2 < DRAW_RANGE * DRAW_RANGE;
      car.mesh.visible = visible;
      if (!visible) {
        for (const w of car.wheels) w.visible = false;
        continue;
      }

      car.mesh.position.set(b.x, surface(b.x, b.z), b.z);
      car.mesh.rotation.y = b.yaw;

      const near = d2 < WHEEL_RANGE * WHEEL_RANGE;
      for (const w of car.wheels) w.visible = near;
      if (near) {
        const dims = CAR_DIMS[b.kind];
        car.spin -= (car.speed / Math.max(0.2, dims.wheelRadius)) * dt;
        car.wheels[0].rotation.x = car.spin;
        car.wheels[1].rotation.x = car.spin;
        car.wheels[2].rotation.x = car.spin;
        car.wheels[3].rotation.x = car.spin;
        car.wheels[0].rotation.y = car.steer * 0.9;
        car.wheels[1].rotation.y = car.steer * 0.9;
      }
    }
  }

  function bump(index: number, nx: number, nz: number): void {
    const body = bodies[index];
    if (!body) return;
    const car = cars.find((c) => c.body === body);
    if (!car || !car.moving) return;
    car.hit = 1.1;
    car.pushX += nx * 1.15;
    car.pushZ += nz * 1.15;
    car.speed *= 0.55;
  }

  function dispose(): void {
    group.removeFromParent();
    const seen = new Set<THREE.BufferGeometry>();
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry && !seen.has(mesh.geometry)) {
        seen.add(mesh.geometry);
        mesh.geometry.dispose();
      }
    });
    for (const g of movingGeometryCache.values()) g.dispose();
    for (const g of wheelCache.values()) g.dispose();
    movingGeometryCache.clear();
    wheelCache.clear();
    material.dispose();
  }

  return { group, update, bodies, parked, parkedIndexNear, stealParked, bump, dispose };
}
