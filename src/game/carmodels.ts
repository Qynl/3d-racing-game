/**
 * The cars of Kōlea Bay.
 *
 * Every vehicle is procedural: a lofted body shell, a glazed cabin and a layer of
 * trim (bumpers, lamps, mirrors, arches, badges). Static parts are merged per
 * material so a whole car costs about a dozen draw calls; only the wheels and the
 * brake lights stay separate so the physics can spin, steer and light them.
 *
 * Local space: +Z forward, origin on the ground between the axles.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_DIMS, type CarKind, type CarModel } from './cartypes';

/* ------------------------------------------------------------------ materials */

const paints = new Map<number, THREE.MeshStandardMaterial>();

function paint(color: number): THREE.MeshStandardMaterial {
  let m = paints.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.3,
      metalness: 0.5,
      envMapIntensity: 1.15,
    });
    m.name = 'paint';
    paints.set(color, m);
  }
  return m;
}

const MAT = {
  chrome: (() => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xcdd4d3,
      roughness: 0.2,
      metalness: 1,
      envMapIntensity: 1.5,
    });
    m.name = 'chrome';
    return m;
  })(),
  glass: new THREE.MeshStandardMaterial({
    name: 'glass',
    color: 0x182a30,
    roughness: 0.06,
    metalness: 0.45,
    envMapIntensity: 1.9,
    // Tinted, but not opaque: at this opacity the seats and dash read as shapes
    // through the glass and the cabin stops looking like a solid black lump.
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  }),
  rubber: new THREE.MeshStandardMaterial({ name: 'rubber', color: 0x141416, roughness: 0.94, metalness: 0 }),
  trim: new THREE.MeshStandardMaterial({ name: 'trim', color: 0x1e2122, roughness: 0.55, metalness: 0.25 }),
  // A touch lighter than a real cabin: it has to survive 84%-opaque tinted glass.
  interior: new THREE.MeshStandardMaterial({ name: 'interior', color: 0x4a4034, roughness: 0.86, metalness: 0.02 }),
  white: (() => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xfff6e2,
      emissive: 0xfff0c8,
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0,
    });
    m.name = 'head';
    return m;
  })(),
  red: (() => {
    const m = new THREE.MeshStandardMaterial({
      color: 0x9c1409,
      emissive: 0xff2a12,
      emissiveIntensity: 1.1,
      roughness: 0.28,
      metalness: 0.1,
    });
    m.name = 'tail';
    return m;
  })(),
  amber: new THREE.MeshStandardMaterial({
    name: 'amber',
    color: 0xd08a15,
    emissive: 0xffb027,
    emissiveIntensity: 1.0,
    roughness: 0.3,
    metalness: 0,
  }),
  blue: new THREE.MeshStandardMaterial({
    color: 0x173a8c,
    emissive: 0x2f6bff,
    emissiveIntensity: 1.1,
    roughness: 0.25,
    metalness: 0,
  }),
  sirenRed: (() => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xd21c10,
      emissive: 0xff2412,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0,
    });
    m.name = 'siren-red';
    return m;
  })(),
  sirenBlue: (() => {
    const m = new THREE.MeshStandardMaterial({
      color: 0x2046c8,
      emissive: 0x2f6bff,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0,
    });
    m.name = 'siren-blue';
    return m;
  })(),
  black: new THREE.MeshStandardMaterial({ name: 'black', color: 0x161818, roughness: 0.45, metalness: 0.2 }),
} as const;

/* ------------------------------------------------------------------- geometry */

const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);

function xf(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Matrix4 {
  _euler.set(rx, ry, rz);
  _quat.setFromEuler(_euler);
  _pos.set(x, y, z);
  return new THREE.Matrix4().compose(_pos, _quat, _scale);
}

interface Station {
  z: number;
  hw: number;
  y0: number;
  y1: number;
}

/** Rounded superellipse cross-section points for one station. */
function ring(s: Station, segments: number, power: number): Array<[number, number]> {
  const mid = (s.y0 + s.y1) / 2;
  const hh = (s.y1 - s.y0) / 2;
  const e = 2 / power;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const x = s.hw * Math.sign(c) * Math.pow(Math.abs(c), e);
    const y = mid + hh * Math.sign(sn) * Math.pow(Math.abs(sn), e);
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Lofts a car body through longitudinal stations. Indexed while the normals are
 * computed so the shell shades smoothly, then flattened for the merge step.
 */
function loft(stations: Station[], segments = 18, power = 4): THREE.BufferGeometry {
  const rings = stations.map((s) => ring(s, segments, power));
  const positions: number[] = [];
  const indices: number[] = [];

  for (const r of rings) {
    for (const [x, y] of r) positions.push(x, y, 0);
  }
  // Place each ring at its station's z.
  for (let i = 0; i < rings.length; i++) {
    for (let j = 0; j < segments; j++) {
      const k = (i * segments + j) * 3;
      positions[k + 2] = stations[i].z;
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const j2 = (j + 1) % segments;
      const a = i * segments + j;
      const b = i * segments + j2;
      const c = (i + 1) * segments + j2;
      const d = (i + 1) * segments + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  // caps
  const rear = stations[0];
  const front = stations[stations.length - 1];
  const rearMid = positions.length / 3;
  positions.push(0, (rear.y0 + rear.y1) / 2, rear.z);
  const frontMid = positions.length / 3 - 0;
  positions.push(0, (front.y0 + front.y1) / 2, front.z);
  for (let j = 0; j < segments; j++) {
    const j2 = (j + 1) % segments;
    indices.push(rearMid, j2, j);
    const base = (rings.length - 1) * segments;
    indices.push(frontMid, base + j, base + j2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const flat = geo.toNonIndexed();
  geo.dispose();
  return flat;
}

/** Collects geometry per material, then merges each bucket into one mesh. */
class Parts {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, material: THREE.Material, m?: THREE.Matrix4): void {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    if (flat !== geo) geo.dispose();
    flat.deleteAttribute('uv');
    flat.deleteAttribute('uv1');
    flat.deleteAttribute('uv2');
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    if (m) flat.applyMatrix4(m);
    let list = this.buckets.get(material);
    if (!list) {
      list = [];
      this.buckets.set(material, list);
    }
    list.push(flat);
  }

  box(
    material: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.add(new THREE.BoxGeometry(w, h, d), material, xf(x, y, z, rx, ry, rz));
  }

  cyl(
    material: THREE.Material,
    rTop: number,
    rBot: number,
    h: number,
    seg: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg), material, xf(x, y, z, rx, ry, rz));
  }

  /** Merges into `parent`, optionally swapping a material per bucket. */
  build(parent: THREE.Object3D, swap?: Map<THREE.Material, THREE.Material>): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    for (const [material, list] of this.buckets) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, swap?.get(material) ?? material);
      mesh.castShadow = true;
      mesh.name = `car-${material.name || 'part'}`;
      parent.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  }
}

/* --------------------------------------------------------------------- wheels */

function buildWheel(radius: number, width: number): THREE.Group {
  const g = new THREE.Group();
  const parts = new Parts();
  const rimR = radius * 0.61;
  const half = width / 2;

  // Tyre carcass plus a pair of sidewall steps, so the wheel has a shoulder
  // profile instead of reading as a sliced cylinder.
  parts.cyl(MAT.rubber, radius, radius, width, 22, 0, 0, 0, 0, 0, Math.PI / 2);
  for (const sx of [-1, 1]) {
    parts.cyl(
      MAT.rubber,
      radius * 0.955,
      radius * 0.955,
      width * 0.14,
      22,
      sx * (half - width * 0.07),
      0,
      0,
      0,
      0,
      Math.PI / 2,
    );
  }

  // Dark rim barrel, then a recessed face the spokes sit in front of.
  parts.cyl(MAT.trim, rimR, rimR, width * 0.92, 18, 0, 0, 0, 0, 0, Math.PI / 2);
  parts.cyl(MAT.trim, rimR * 0.96, rimR * 0.96, 0.025, 18, half * 0.82, 0, 0, 0, 0, Math.PI / 2);

  // Five tapered spokes over that face.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.box(
      MAT.chrome,
      0.03,
      rimR * 0.92,
      0.09,
      half * 0.88,
      Math.cos(a) * rimR * 0.47,
      Math.sin(a) * rimR * 0.47,
      a,
      0,
      0,
    );
  }

  // Chrome rim lip and hub cap.
  parts.add(
    new THREE.TorusGeometry(rimR * 1.01, 0.032, 6, 20),
    MAT.chrome,
    xf(half * 0.88, 0, 0, 0, Math.PI / 2, 0),
  );
  parts.cyl(MAT.chrome, 0.08, 0.08, 0.05, 12, half * 0.94, 0, 0, 0, 0, Math.PI / 2);
  parts.cyl(MAT.trim, 0.042, 0.042, 0.02, 10, half * 0.975, 0, 0, 0, 0, Math.PI / 2);

  parts.build(g);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

/* ------------------------------------------------------------------- profiles */

const SEDAN_BODY: Station[] = [
  { z: -2.33, hw: 0.79, y0: 0.37, y1: 0.78 },
  { z: -2.1, hw: 0.9, y0: 0.31, y1: 0.86 },
  { z: -1.55, hw: 0.93, y0: 0.29, y1: 0.92 },
  { z: -0.85, hw: 0.94, y0: 0.28, y1: 0.94 },
  { z: 0.35, hw: 0.94, y0: 0.28, y1: 0.95 },
  { z: 1.45, hw: 0.93, y0: 0.29, y1: 0.9 },
  { z: 2.05, hw: 0.89, y0: 0.31, y1: 0.84 },
  { z: 2.33, hw: 0.78, y0: 0.37, y1: 0.73 },
];

const SEDAN_CABIN: Station[] = [
  { z: 1.05, hw: 0.7, y0: 0.93, y1: 1.0 },
  { z: 0.55, hw: 0.76, y0: 0.94, y1: 1.3 },
  { z: 0.05, hw: 0.78, y0: 0.95, y1: 1.43 },
  { z: -0.75, hw: 0.78, y0: 0.95, y1: 1.44 },
  { z: -1.25, hw: 0.75, y0: 0.94, y1: 1.36 },
  { z: -1.55, hw: 0.69, y0: 0.93, y1: 1.15 },
];

function scaleZ(stations: Station[], f: number, lift = 0): Station[] {
  return stations.map((s) => ({ ...s, z: s.z * f, y0: s.y0 + lift, y1: s.y1 + lift }));
}

/* -------------------------------------------------------------------- details */

/**
 * A flat ring sector in local XY, facing +Z. Used for the wheel-arch eyebrow and the
 * dark recess inside it: an actual cut-looking arch instead of a tube hoop stuck to
 * the door.
 */
function arcBand(inner: number, outer: number, segments: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI;
    const c = Math.cos(a);
    const s = Math.sin(a);
    pos.push(c * inner, s * inner, 0, c * outer, s * outer, 0);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function addArches(parts: Parts, hw: number, wheelZ: number, radius: number, color: number): void {
  const recess = arcBand(radius + 0.005, radius + 0.075, 14);
  const lip = arcBand(radius + 0.075, radius + 0.125, 14);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Rotating about Y turns the band to face ±X: a proper fender opening.
      const face = sx * (Math.PI / 2);
      parts.add(recess.clone(), MAT.trim, xf(sx * (hw + 0.002), radius, sz * wheelZ, 0, face, 0));
      parts.add(lip.clone(), paint(color), xf(sx * (hw + 0.007), radius, sz * wheelZ, 0, face, 0));
    }
  }
  recess.dispose();
  lip.dispose();
}

function addLamps(
  parts: Parts,
  hw: number,
  frontZ: number,
  rearZ: number,
  y: number,
  wide = 1,
): void {
  for (const sx of [-1, 1]) {
    // Headlamp: dark housing, bright lens, chrome brow, amber corner indicator.
    parts.box(MAT.black, 0.42 * wide, 0.2, 0.07, sx * hw * 0.64, y, frontZ + 0.012);
    parts.box(MAT.white, 0.33 * wide, 0.12, 0.035, sx * hw * 0.64, y, frontZ + 0.055);
    parts.box(MAT.chrome, 0.36 * wide, 0.025, 0.03, sx * hw * 0.64, y + 0.078, frontZ + 0.045);
    parts.box(MAT.amber, 0.09 * wide, 0.06, 0.03, sx * hw * 0.84, y - 0.08, frontZ + 0.03);
    // Tail lamp: dark housing with a red lens and chrome cap.
    parts.box(MAT.black, 0.38 * wide, 0.19, 0.07, sx * hw * 0.66, y, rearZ - 0.012);
    parts.box(MAT.red, 0.31 * wide, 0.12, 0.035, sx * hw * 0.66, y, rearZ - 0.055);
    parts.box(MAT.chrome, 0.33 * wide, 0.022, 0.028, sx * hw * 0.66, y + 0.075, rearZ - 0.045);
  }
}

function addBumpers(parts: Parts, hw: number, frontZ: number, rearZ: number, color: number): void {
  const p = paint(color);
  for (const [z, dir] of [
    [frontZ, 1],
    [rearZ, -1],
  ] as Array<[number, number]>) {
    // Centre bar tucked into the nose, then two corner pieces angled back into the
    // fenders: the bumper wraps, and the car's footprint stays close to CAR_DIMS.
    parts.box(p, hw * 1.42, 0.17, 0.13, 0, 0.41, z + dir * 0.005);
    for (const sx of [-1, 1]) {
      parts.box(p, hw * 0.52, 0.18, 0.13, sx * hw * 0.73, 0.41, z - dir * 0.055, 0, sx * dir * 0.45, 0);
      parts.box(MAT.trim, hw * 0.4, 0.07, 0.12, sx * hw * 0.73, 0.29, z - dir * 0.05, 0, sx * dir * 0.45, 0);
    }
    // Lower valance with a dark intake behind it.
    parts.box(MAT.trim, hw * 1.12, 0.09, 0.12, 0, 0.27, z - dir * 0.02);
    parts.box(MAT.black, hw * 0.6, 0.07, 0.04, 0, 0.275, z + dir * 0.055);
  }
  // Number plates, set into the bumper face.
  parts.box(paint(0xe8dfc8), 0.42, 0.13, 0.02, 0, 0.47, frontZ + 0.075);
  parts.box(MAT.trim, 0.42, 0.03, 0.012, 0, 0.47, frontZ + 0.087);
  parts.box(paint(0xe8dfc8), 0.42, 0.13, 0.02, 0, 0.48, rearZ - 0.075);
  parts.box(MAT.trim, 0.42, 0.03, 0.012, 0, 0.48, rearZ - 0.087);
  // Grille: a recessed dark mouth with bright slats.
  parts.box(MAT.black, hw * 1.06, 0.15, 0.04, 0, 0.62, frontZ + 0.01);
  for (let i = 0; i < 3; i++) {
    parts.box(MAT.chrome, hw * 0.98, 0.018, 0.02, 0, 0.57 + i * 0.05, frontZ + 0.032);
  }
}

function addMirrors(parts: Parts, hw: number, y: number, z: number, color: number): void {
  for (const sx of [-1, 1]) {
    // Stalk out of the door, then a small aerodynamic head with a glass face.
    parts.box(MAT.trim, 0.07, 0.035, 0.08, sx * (hw + 0.03), y - 0.01, z);
    parts.box(paint(color), 0.055, 0.1, 0.15, sx * (hw + 0.072), y + 0.015, z - 0.01, 0, 0, sx * -0.12);
    parts.add(
      new THREE.PlaneGeometry(0.1, 0.085),
      MAT.glass,
      xf(sx * (hw + 0.1), y + 0.015, z - 0.01, 0, sx * (Math.PI / 2), 0),
    );
  }
}

/** Seats, dash and wheel so the cabin reads as an interior through the glass. */
function addInterior(
  parts: Parts,
  hw: number,
  seatY: number,
  z: number,
  backH: number,
): void {
  const seatW = 0.42;
  for (const sx of [-1, 1]) {
    parts.box(MAT.interior, seatW, 0.1, 0.46, sx * 0.34, seatY, z);
    parts.box(MAT.interior, seatW, backH, 0.11, sx * 0.34, seatY + backH * 0.5 + 0.03, z - 0.26, 0.1, 0, 0);
    parts.box(MAT.trim, seatW * 0.58, 0.075, 0.075, sx * 0.34, seatY + backH + 0.075, z - 0.29, 0.1, 0, 0);
  }
  // dashboard, wheel and rear bench
  parts.box(MAT.trim, hw * 1.42, 0.13, 0.2, 0, seatY + 0.04, z + 0.58, 0.16, 0, 0);
  parts.cyl(MAT.trim, 0.14, 0.14, 0.03, 12, -0.31, seatY + 0.1, z + 0.38, Math.PI / 2 - 0.3, 0, 0);
  parts.box(MAT.interior, hw * 1.3, 0.1, 0.36, 0, seatY - 0.02, z - 1.02);
  parts.box(MAT.interior, hw * 1.3, backH * 0.78, 0.09, 0, seatY + backH * 0.36, z - 1.19, 0.1, 0, 0);
}

/** A dark plate under the car: cheap ambient occlusion that grounds it on the road. */
function addUnderbody(parts: Parts, hw: number, wheelBase: number): void {
  parts.box(MAT.black, hw * 1.55, 0.03, wheelBase + 0.75, 0, 0.165, 0);
  for (const sx of [-1, 1]) {
    parts.box(MAT.black, hw * 1.2, 0.05, 0.5, 0, 0.18, sx * (wheelBase / 2));
  }
}

function addSeams(parts: Parts, hw: number, beltY: number, zFront: number, zRear: number): void {
  for (const sx of [-1, 1]) {
    // fuel flap on the rear quarter
    parts.box(MAT.trim, 0.022, 0.17, 0.17, sx * (hw + 0.003), beltY - 0.26, zRear + 0.62);
    // door seams
    parts.box(MAT.trim, 0.012, 0.5, 0.03, sx * (hw + 0.002), beltY - 0.28, zFront);
    parts.box(MAT.trim, 0.012, 0.5, 0.03, sx * (hw + 0.002), beltY - 0.28, zRear);
    // beltline chrome
    parts.box(MAT.chrome, 0.02, 0.028, Math.abs(zFront - zRear) + 1.5, sx * (hw + 0.003), beltY, (zFront + zRear) / 2);
    // handles
    parts.box(MAT.chrome, 0.024, 0.045, 0.19, sx * (hw + 0.012), beltY - 0.07, zFront + 0.12);
    parts.box(MAT.chrome, 0.024, 0.045, 0.19, sx * (hw + 0.012), beltY - 0.07, zRear - 0.3);
    // rocker
    parts.box(MAT.trim, 0.04, 0.09, Math.abs(zFront - zRear) + 2.1, sx * (hw - 0.02), 0.3, (zFront + zRear) / 2);
  }
}

function addWipers(parts: Parts, hw: number, y: number, z: number): void {
  for (const sx of [-1, 1]) {
    parts.box(MAT.trim, 0.5, 0.02, 0.03, sx * hw * 0.4, y, z, 0, 0, sx * 0.12);
  }
}

/* ------------------------------------------------------------------- builders */

interface Shell {
  parts: Parts;
  bodyColor: number;
  dims: { hw: number; frontZ: number; rearZ: number; beltY: number };
}

function saloonShell(bodyColor: number, lengthScale: number, roofLift: number): Shell {
  const parts = new Parts();
  const body = scaleZ(SEDAN_BODY, lengthScale);
  const cabin = scaleZ(SEDAN_CABIN, lengthScale, roofLift);
  parts.add(loft(body, 20, 3.2), paint(bodyColor));
  parts.add(loft(cabin, 20, 3.8), MAT.glass);
  return {
    parts,
    bodyColor,
    dims: {
      hw: 0.94,
      frontZ: body[body.length - 1].z,
      rearZ: body[0].z,
      beltY: 0.94 + roofLift,
    },
  };
}

function saloonCommon(shell: Shell, wheelBase: number): void {
  const { parts, bodyColor, dims } = shell;
  const hw = dims.hw;
  addInterior(parts, 0.74, 1.0, 0.34, 0.24);
  addUnderbody(parts, hw, wheelBase);
  addBumpers(parts, hw, dims.frontZ, dims.rearZ, bodyColor);
  addLamps(parts, hw, dims.frontZ, dims.rearZ, 0.74);
  addMirrors(parts, hw, 1.02, 0.72, bodyColor);
  addSeams(parts, hw, 0.93, 0.62, -0.55);
  addWipers(parts, hw, 1.0, 0.86);
  // cabin pillars, kept slim so the glasshouse reads as glazing, not a black box
  for (const sx of [-1, 1]) {
    parts.box(paint(bodyColor), 0.05, 0.52, 0.1, sx * 0.74, 1.16, 0.66, 0, 0, sx * 0.5);
    parts.box(paint(bodyColor), 0.05, 0.5, 0.1, sx * 0.76, 1.16, -0.22, 0, 0, 0);
    parts.box(paint(bodyColor), 0.06, 0.46, 0.14, sx * 0.73, 1.15, -1.22, 0, 0, sx * -0.35);
  }
  // roof panel
  parts.box(paint(bodyColor), 1.46, 0.05, 1.24, 0, 1.445, -0.3);
  parts.box(MAT.trim, 1.3, 0.012, 1.1, 0, 1.42, -0.3);
  // exhaust
  parts.cyl(MAT.chrome, 0.045, 0.045, 0.16, 10, -hw * 0.55, 0.3, dims.rearZ - 0.04, Math.PI / 2, 0, 0);
}

function buildSaloon(kind: CarKind, color: number, rng: () => number): CarModel {
  const dims = CAR_DIMS[kind];
  const isPolice = kind === 'police';
  const isTaxi = kind === 'taxi';
  const base = isPolice ? 0xe9e6dc : isTaxi ? 0xd9a53c : color;
  const shell = saloonShell(base, kind === 'police' ? 1.05 : 1.0, isPolice ? 0.06 : 0);
  saloonCommon(shell, dims.wheelBase);
  const { parts } = shell;

  if (isPolice) {
    // black-and-white livery: dark hood, boot, roof edge and fenders
    const black = paint(0x17191a);
    parts.box(black, 1.34, 0.02, 1.1, 0, 0.955, 1.6);
    parts.box(black, 1.4, 0.02, 0.62, 0, 0.94, -1.98);
    parts.box(black, 1.4, 0.02, 0.6, 0, 1.472, -0.3);
    for (const sx of [-1, 1]) {
      parts.box(black, 0.02, 0.3, 1.3, sx * 0.951, 0.72, 1.35);
      parts.box(paint(0xf1eee4), 0.03, 0.34, 0.9, sx * 0.952, 0.7, -0.1);
      parts.box(black, 0.035, 0.1, 0.7, sx * 0.952, 0.83, -0.1);
    }
    // push bar
    for (const sx of [-1, 1]) {
      parts.cyl(MAT.trim, 0.035, 0.035, 0.58, 8, sx * 0.52, 0.5, shell.dims.frontZ + 0.13);
    }
    parts.cyl(MAT.trim, 0.035, 0.035, 1.14, 8, 0, 0.63, shell.dims.frontZ + 0.13, 0, 0, Math.PI / 2);
    parts.cyl(MAT.trim, 0.03, 0.03, 1.14, 8, 0, 0.36, shell.dims.frontZ + 0.13, 0, 0, Math.PI / 2);
    // light bar
    parts.box(MAT.chrome, 1.16, 0.05, 0.28, 0, 1.5, -0.12);
    parts.box(MAT.trim, 0.2, 0.1, 0.24, 0, 1.55, -0.12);
    parts.box(MAT.sirenRed, 0.42, 0.1, 0.24, -0.32, 1.56, -0.12);
    parts.box(MAT.sirenBlue, 0.42, 0.1, 0.24, 0.32, 1.56, -0.12);
    // spotlight + antenna
    parts.cyl(MAT.chrome, 0.1, 0.11, 0.16, 12, -0.72, 1.05, 0.95, 0, 0, Math.PI / 2);
    parts.cyl(MAT.trim, 0.012, 0.012, 0.62, 6, 0.62, 1.2, -1.7);
  } else if (isTaxi) {
    const black = paint(0x181a1a);
    const cream = paint(0xefe6cf);
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        parts.box(i % 2 === 0 ? black : cream, 0.022, 0.1, 0.26, sx * 0.951, 0.72, -1.3 + i * 0.3);
      }
    }
    // roof sign
    parts.box(MAT.trim, 0.66, 0.13, 0.24, 0, 1.56, -0.28);
    parts.box(MAT.amber, 0.52, 0.11, 0.2, 0, 1.58, -0.28);
    parts.box(MAT.amber, 0.5, 0.04, 0.02, 0, 1.58, -0.155);
    // door decal panel
    for (const sx of [-1, 1]) {
      parts.box(paint(0x2a2b28), 0.02, 0.26, 0.72, sx * 0.952, 0.66, 0.02);
    }
  }

  const root = new THREE.Group();
  root.name = `car-${kind}`;
  const body = new THREE.Group();
  body.name = 'body';
  body.position.y = 0.55;
  const shellGroup = new THREE.Group();
  shellGroup.position.y = -0.55;
  body.add(shellGroup);
  root.add(body);

  const brake = MAT.red.clone();
  brake.emissiveIntensity = 0.25;
  const swap = new Map<THREE.Material, THREE.Material>([[MAT.red, brake]]);
  addArches(parts, shell.dims.hw, dims.wheelBase / 2, dims.wheelRadius, base);
  const meshes = parts.build(shellGroup, swap);
  const brakeLights = meshes.filter((m) => m.material === brake);
  const headlights = meshes.filter((m) => m.material === MAT.white);

  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  for (const [sx, sz, front] of [
    [-1, 1, true],
    [1, 1, true],
    [-1, -1, false],
    [1, -1, false],
  ] as Array<[number, number, boolean]>) {
    const w = buildWheel(dims.wheelRadius, kind === 'van' ? 0.28 : 0.24);
    w.position.set(sx * (dims.track / 2), dims.wheelRadius, sz * (dims.wheelBase / 2));
    root.add(w);
    wheels.push(w);
    if (front) frontWheels.push(w);
  }

  void rng;
  return {
    root,
    body,
    wheels,
    frontWheels,
    brakeLights,
    headlights,
    dims,
    kind,
  };
}

function buildHatch(kind: CarKind, color: number, rng: () => number): CarModel {
  const dims = CAR_DIMS[kind];
  const parts = new Parts();
  const body: Station[] = [
    { z: -1.97, hw: 0.74, y0: 0.37, y1: 0.84 },
    { z: -1.78, hw: 0.85, y0: 0.32, y1: 0.96 },
    { z: -1.1, hw: 0.87, y0: 0.29, y1: 1.03 },
    { z: 0.3, hw: 0.87, y0: 0.28, y1: 1.04 },
    { z: 1.25, hw: 0.86, y0: 0.29, y1: 0.98 },
    { z: 1.78, hw: 0.82, y0: 0.31, y1: 0.87 },
    { z: 1.97, hw: 0.72, y0: 0.37, y1: 0.77 },
  ];
  const cabin: Station[] = [
    { z: 0.86, hw: 0.66, y0: 1.0, y1: 1.07 },
    { z: 0.4, hw: 0.73, y0: 1.02, y1: 1.37 },
    { z: -0.35, hw: 0.75, y0: 1.03, y1: 1.49 },
    { z: -1.05, hw: 0.73, y0: 1.02, y1: 1.46 },
    { z: -1.58, hw: 0.68, y0: 1.0, y1: 1.2 },
    { z: -1.8, hw: 0.62, y0: 0.98, y1: 1.02 },
  ];
  parts.add(loft(body, 20, 3.2), paint(color));
  parts.add(loft(cabin, 20, 3.8), MAT.glass);
  addInterior(parts, 0.7, 1.05, 0.28, 0.26);
  addUnderbody(parts, 0.87, dims.wheelBase);
  addBumpers(parts, 0.87, 1.97, -1.97, color);
  addLamps(parts, 0.87, 1.97, -1.97, 0.78);
  addMirrors(parts, 0.87, 1.06, 0.6, color);
  addSeams(parts, 0.87, 1.0, 0.55, -0.55);
  addWipers(parts, 0.87, 1.06, 0.7);
  for (const sx of [-1, 1]) {
    parts.box(paint(color), 0.05, 0.42, 0.1, sx * 0.71, 1.2, 0.62, 0, 0, sx * 0.48);
    parts.box(paint(color), 0.05, 0.46, 0.1, sx * 0.72, 1.24, -0.2, 0, 0, 0);
    parts.box(paint(color), 0.06, 0.44, 0.12, sx * 0.7, 1.22, -1.42, 0, 0, sx * -0.3);
  }
  parts.box(paint(color), 1.38, 0.045, 0.9, 0, 1.495, -0.38);
  // roof spoiler: a slim lip over the hatch, not a shelf
  parts.box(paint(color), 1.12, 0.04, 0.16, 0, 1.53, -1.64, -0.2, 0, 0);
  for (const sx of [-1, 1]) {
    parts.box(paint(color), 0.016, 0.07, 0.13, sx * 0.56, 1.5, -1.66, -0.2, 0, 0);
  }
  parts.cyl(MAT.chrome, 0.04, 0.04, 0.14, 8, -0.5, 0.3, -1.99, Math.PI / 2, 0, 0);

  const root = new THREE.Group();
  root.name = `car-${kind}`;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.55;
  const shell = new THREE.Group();
  shell.position.y = -0.55;
  bodyGroup.add(shell);
  root.add(bodyGroup);
  const brake = MAT.red.clone();
  brake.emissiveIntensity = 0.25;
  const swapH = new Map<THREE.Material, THREE.Material>([[MAT.red, brake]]);
  addArches(parts, 0.87, dims.wheelBase / 2, dims.wheelRadius, color);
  const meshes = parts.build(shell, swapH);

  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  for (const [sx, sz, front] of [
    [-1, 1, true],
    [1, 1, true],
    [-1, -1, false],
    [1, -1, false],
  ] as Array<[number, number, boolean]>) {
    const w = buildWheel(dims.wheelRadius, 0.22);
    w.position.set(sx * (dims.track / 2), dims.wheelRadius, sz * (dims.wheelBase / 2));
    root.add(w);
    wheels.push(w);
    if (front) frontWheels.push(w);
  }
  void rng;
  return {
    root,
    body: bodyGroup,
    wheels,
    frontWheels,
    brakeLights: meshes.filter((m) => m.material === brake),
    headlights: meshes.filter((m) => m.material === MAT.white),
    dims,
    kind,
  };
}

function buildPickup(kind: CarKind, color: number, rng: () => number): CarModel {
  const dims = CAR_DIMS[kind];
  const parts = new Parts();
  const body: Station[] = [
    { z: -2.66, hw: 0.86, y0: 0.45, y1: 0.96 },
    { z: -2.46, hw: 0.97, y0: 0.38, y1: 1.03 },
    { z: -0.55, hw: 1.0, y0: 0.36, y1: 1.04 },
    { z: 0.1, hw: 1.0, y0: 0.35, y1: 1.06 },
    { z: 0.95, hw: 0.99, y0: 0.35, y1: 1.06 },
    { z: 1.95, hw: 0.95, y0: 0.36, y1: 1.0 },
    { z: 2.45, hw: 0.9, y0: 0.38, y1: 0.94 },
    { z: 2.66, hw: 0.8, y0: 0.45, y1: 0.84 },
  ];
  const cabin: Station[] = [
    { z: 1.55, hw: 0.8, y0: 1.04, y1: 1.3 },
    { z: 1.3, hw: 0.86, y0: 1.05, y1: 1.62 },
    { z: 0.55, hw: 0.88, y0: 1.05, y1: 1.74 },
    { z: 0.12, hw: 0.86, y0: 1.04, y1: 1.72 },
  ];
  parts.add(loft(body, 20, 3.2), paint(color));
  parts.add(loft(cabin, 20, 3.8), MAT.glass);
  addInterior(parts, 0.78, 1.12, 0.72, 0.28);
  addUnderbody(parts, 0.99, dims.wheelBase);
  addBumpers(parts, 0.99, 2.66, -2.66, color);
  addLamps(parts, 0.99, 2.66, -2.66, 0.82);
  addMirrors(parts, 0.99, 1.16, 0.95, color);
  addSeams(parts, 0.99, 1.04, 0.75, -0.2);
  for (const sx of [-1, 1]) {
    parts.box(paint(color), 0.06, 0.52, 0.12, sx * 0.85, 1.32, 1.24, 0, 0, sx * 0.35);
    parts.box(paint(color), 0.06, 0.5, 0.12, sx * 0.87, 1.32, 0.2, 0, 0, 0);
  }
  parts.box(paint(color), 1.66, 0.05, 1.1, 0, 1.76, 0.72);
  // bed: dark floor, painted rails, ribs
  parts.box(MAT.interior, 1.72, 0.03, 2.0, 0, 1.03, -1.55);
  for (const sx of [-1, 1]) {
    parts.box(paint(color), 0.09, 0.16, 2.1, sx * 0.9, 1.12, -1.55);
  }
  parts.box(paint(color), 1.9, 0.16, 0.09, 0, 1.12, -2.55);
  parts.box(paint(color), 1.9, 0.16, 0.09, 0, 1.12, -0.58);
  for (let i = 0; i < 7; i++) {
    parts.box(MAT.trim, 1.66, 0.02, 0.04, 0, 1.05, -2.3 + i * 0.28);
  }
  parts.box(MAT.chrome, 0.06, 0.3, 0.06, 0, 1.02, -2.6);
  parts.cyl(MAT.chrome, 0.045, 0.045, 0.16, 10, -0.6, 0.32, -2.68, Math.PI / 2, 0, 0);

  const root = new THREE.Group();
  root.name = `car-${kind}`;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.6;
  const shell = new THREE.Group();
  shell.position.y = -0.6;
  bodyGroup.add(shell);
  root.add(bodyGroup);
  const brake = MAT.red.clone();
  brake.emissiveIntensity = 0.25;
  const swap = new Map<THREE.Material, THREE.Material>([[MAT.red, brake]]);
  addArches(parts, 0.99, dims.wheelBase / 2, dims.wheelRadius, color);
  const meshes = parts.build(shell, swap);

  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  for (const [sx, sz, front] of [
    [-1, 1, true],
    [1, 1, true],
    [-1, -1, false],
    [1, -1, false],
  ] as Array<[number, number, boolean]>) {
    const w = buildWheel(dims.wheelRadius, 0.28);
    w.position.set(sx * (dims.track / 2), dims.wheelRadius, sz * (dims.wheelBase / 2));
    root.add(w);
    wheels.push(w);
    if (front) frontWheels.push(w);
  }
  void rng;
  return {
    root,
    body: bodyGroup,
    wheels,
    frontWheels,
    brakeLights: meshes.filter((m) => m.material === brake),
    headlights: meshes.filter((m) => m.material === MAT.white),
    dims,
    kind,
  };
}

function buildSports(kind: CarKind, color: number, rng: () => number): CarModel {
  const dims = CAR_DIMS[kind];
  const parts = new Parts();
  const body: Station[] = [
    { z: -2.21, hw: 0.86, y0: 0.3, y1: 0.66 },
    { z: -2.02, hw: 0.95, y0: 0.25, y1: 0.77 },
    { z: -1.3, hw: 0.97, y0: 0.22, y1: 0.85 },
    { z: -0.4, hw: 0.97, y0: 0.21, y1: 0.89 },
    { z: 0.7, hw: 0.96, y0: 0.21, y1: 0.83 },
    { z: 1.55, hw: 0.93, y0: 0.22, y1: 0.72 },
    { z: 2.05, hw: 0.88, y0: 0.24, y1: 0.61 },
    { z: 2.21, hw: 0.8, y0: 0.28, y1: 0.52 },
  ];
  const cabin: Station[] = [
    { z: 0.95, hw: 0.66, y0: 0.86, y1: 0.92 },
    { z: 0.35, hw: 0.74, y0: 0.88, y1: 1.12 },
    { z: -0.35, hw: 0.76, y0: 0.88, y1: 1.17 },
    { z: -0.95, hw: 0.72, y0: 0.86, y1: 1.12 },
    { z: -1.35, hw: 0.64, y0: 0.84, y1: 0.94 },
  ];
  parts.add(loft(body, 20, 3.2), paint(color));
  parts.add(loft(cabin, 20, 3.8), MAT.glass);
  addInterior(parts, 0.68, 0.86, 0.28, 0.18);
  addUnderbody(parts, 0.97, dims.wheelBase);
  addBumpers(parts, 0.97, 2.21, -2.21, color);
  addLamps(parts, 0.97, 2.21, -2.21, 0.55, 1.1);
  addMirrors(parts, 0.97, 0.92, 0.68, color);
  addSeams(parts, 0.97, 0.82, 0.6, -0.5);
  for (const sx of [-1, 1]) {
    parts.box(paint(color), 0.045, 0.3, 0.09, sx * 0.71, 0.98, 0.56, 0, 0, sx * 0.6);
    parts.box(paint(color), 0.045, 0.3, 0.09, sx * 0.72, 0.98, -0.2, 0, 0, 0);
    parts.box(paint(color), 0.05, 0.28, 0.1, sx * 0.68, 0.96, -1.1, 0, 0, sx * -0.4);
    // side skirt
    parts.box(MAT.trim, 0.08, 0.08, 1.82, sx * 0.94, 0.25, 0);
  }
  parts.box(paint(color), 1.32, 0.045, 0.84, 0, 1.175, -0.32);
  // ducktail spoiler: narrow, thin, with end plates and a Gurney lip
  parts.box(paint(color), 1.2, 0.035, 0.19, 0, 1.0, -1.96, -0.14, 0, 0);
  parts.box(paint(color), 1.2, 0.04, 0.025, 0, 1.035, -2.05, -0.14, 0, 0);
  for (const sx of [-1, 1]) {
    parts.box(paint(color), 0.016, 0.1, 0.17, sx * 0.6, 0.985, -1.99, -0.14, 0, 0);
    parts.box(MAT.trim, 0.05, 0.12, 0.1, sx * 0.47, 0.92, -1.92);
  }
  // splitter with corner canards
  parts.box(MAT.trim, 1.66, 0.035, 0.22, 0, 0.185, 2.16);
  for (const sx of [-1, 1]) {
    parts.box(MAT.trim, 0.14, 0.02, 0.18, sx * 0.82, 0.26, 2.02, 0, sx * 0.4, 0.12);
  }
  // twin exhaust
  for (const sx of [-1, 1]) {
    parts.cyl(MAT.chrome, 0.055, 0.055, 0.16, 10, sx * 0.42, 0.31, -2.23, Math.PI / 2, 0, 0);
  }
  // bonnet scoop
  parts.box(MAT.trim, 0.62, 0.05, 0.34, 0, 0.9, 1.35, -0.1, 0, 0);

  const root = new THREE.Group();
  root.name = `car-${kind}`;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.45;
  const shell = new THREE.Group();
  shell.position.y = -0.45;
  bodyGroup.add(shell);
  root.add(bodyGroup);
  const brake = MAT.red.clone();
  brake.emissiveIntensity = 0.25;
  const swap = new Map<THREE.Material, THREE.Material>([[MAT.red, brake]]);
  addArches(parts, 0.97, dims.wheelBase / 2, dims.wheelRadius, color);
  const meshes = parts.build(shell, swap);

  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  for (const [sx, sz, front] of [
    [-1, 1, true],
    [1, 1, true],
    [-1, -1, false],
    [1, -1, false],
  ] as Array<[number, number, boolean]>) {
    const w = buildWheel(dims.wheelRadius, 0.29);
    w.position.set(sx * (dims.track / 2), dims.wheelRadius, sz * (dims.wheelBase / 2));
    root.add(w);
    wheels.push(w);
    if (front) frontWheels.push(w);
  }
  void rng;
  return {
    root,
    body: bodyGroup,
    wheels,
    frontWheels,
    brakeLights: meshes.filter((m) => m.material === brake),
    headlights: meshes.filter((m) => m.material === MAT.white),
    dims,
    kind,
  };
}

function buildVan(kind: CarKind, color: number, rng: () => number): CarModel {
  const dims = CAR_DIMS[kind];
  const parts = new Parts();
  const body: Station[] = [
    { z: -2.55, hw: 0.92, y0: 0.42, y1: 2.14 },
    { z: -2.35, hw: 1.0, y0: 0.36, y1: 2.2 },
    { z: 0.0, hw: 1.01, y0: 0.34, y1: 2.22 },
    { z: 1.7, hw: 1.0, y0: 0.34, y1: 2.16 },
    { z: 2.25, hw: 0.96, y0: 0.36, y1: 2.0 },
    { z: 2.55, hw: 0.86, y0: 0.44, y1: 1.7 },
  ];
  parts.add(loft(body, 20, 3.2), paint(color));
  addUnderbody(parts, 1.01, dims.wheelBase);
  addBumpers(parts, 1.01, 2.55, -2.55, color);
  addLamps(parts, 1.01, 2.55, -2.55, 0.9, 1.05);
  addMirrors(parts, 1.01, 1.55, 1.85, color);
  // windscreen + side glazing
  parts.box(MAT.glass, 1.66, 0.78, 0.06, 0, 1.72, 2.02, -0.28, 0, 0);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      parts.box(MAT.glass, 0.04, 0.52, 1.14, sx * 1.012, 1.72, 1.15 - i * 1.28);
      parts.box(MAT.trim, 0.05, 0.04, 1.2, sx * 1.014, 1.46, 1.15 - i * 1.28);
    }
    // sliding door seam
    parts.box(MAT.trim, 0.02, 1.2, 0.03, sx * 1.014, 1.1, -0.15);
  }
  // rear doors + window
  parts.box(MAT.glass, 1.5, 0.5, 0.05, 0, 1.72, -2.56);
  parts.box(MAT.trim, 0.04, 1.7, 0.05, 0, 1.15, -2.565);
  // roof rack
  for (const sx of [-1, 1]) {
    parts.box(MAT.trim, 0.06, 0.07, 3.6, sx * 0.66, 2.28, -0.35);
  }
  for (let i = 0; i < 4; i++) {
    parts.box(MAT.trim, 1.36, 0.05, 0.05, 0, 2.28, 1.2 - i * 1.05);
  }
  parts.cyl(MAT.chrome, 0.04, 0.04, 0.16, 8, -0.55, 0.32, -2.58, Math.PI / 2, 0, 0);

  const root = new THREE.Group();
  root.name = `car-${kind}`;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.7;
  const shell = new THREE.Group();
  shell.position.y = -0.7;
  bodyGroup.add(shell);
  root.add(bodyGroup);
  const brake = MAT.red.clone();
  brake.emissiveIntensity = 0.25;
  const swap = new Map<THREE.Material, THREE.Material>([[MAT.red, brake]]);
  addArches(parts, 1.01, dims.wheelBase / 2, dims.wheelRadius, color);
  const meshes = parts.build(shell, swap);

  const wheels: THREE.Object3D[] = [];
  const frontWheels: THREE.Object3D[] = [];
  for (const [sx, sz, front] of [
    [-1, 1, true],
    [1, 1, true],
    [-1, -1, false],
    [1, -1, false],
  ] as Array<[number, number, boolean]>) {
    const w = buildWheel(dims.wheelRadius, 0.28);
    w.position.set(sx * (dims.track / 2), dims.wheelRadius, sz * (dims.wheelBase / 2));
    root.add(w);
    wheels.push(w);
    if (front) frontWheels.push(w);
  }
  void rng;
  return {
    root,
    body: bodyGroup,
    wheels,
    frontWheels,
    brakeLights: meshes.filter((m) => m.material === brake),
    headlights: meshes.filter((m) => m.material === MAT.white),
    dims,
    kind,
  };
}

/* -------------------------------------------------------------------- factory */

export function buildCarModel(kind: CarKind, color: number, rng: () => number = Math.random): CarModel {
  switch (kind) {
    case 'sedan':
    case 'taxi':
    case 'police':
      return buildSaloon(kind, color, rng);
    case 'hatch':
      return buildHatch(kind, color, rng);
    case 'pickup':
      return buildPickup(kind, color, rng);
    case 'sports':
      return buildSports(kind, color, rng);
    case 'van':
      return buildVan(kind, color, rng);
  }
}
