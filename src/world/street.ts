/**
 * The lived-in layer of Kōlea Bay: lamp posts, benches, hand-painted signs, a bus
 * shelter, a surf-rental rack, market umbrellas, a shave-ice cart and all the small
 * human clutter that makes a village feel walked-through.
 *
 * Everything is generated at runtime, merged by material, and instanced where it
 * repeats, so the whole street costs well under 60 draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';

const UP = new THREE.Vector3(0, 1, 0);

/* ------------------------------------------------------------------ palette */

const C = {
  timberDark: 0x6b5336,
  timber: 0x97764f,
  timberLight: 0xbb9a70,
  metal: 0x34383a,
  metalLight: 0x5a6062,
  glass: 0xffeec8,
  cream: 0xe9dcc1,
  coral: 0xc4674f,
  teal: 0x3c7c76,
  sage: 0x7c8c62,
  terracotta: 0xb2673f,
  soil: 0x3f3024,
  leaf: 0x4c8439,
  leafLight: 0x8dbd55,
  fabricRed: 0xbf5642,
  fabricCream: 0xe7dcc1,
  fabricYellow: 0xd8bb64,
  fruit: 0xcf7a2c,
  rope: 0xc2ab83,
  cat: 0x8a7a63,
  board: 0xefe4cf,
  chalk: 0x2b2b28,
} as const;

/* --------------------------------------------------------------- geometry kit */

const tmpColor = new THREE.Color();
const tmpMatrix = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpScale = new THREE.Vector3(1, 1, 1);
const tmpPos = new THREE.Vector3();

function matrix(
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

/** Strip UVs, bake a flat vertex colour and apply a transform, ready to merge. */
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
  ): this {
    return this.add(
      new THREE.BoxGeometry(w, h, d),
      color,
      matrix(x, y, z, rx, ry, rz),
    );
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
      matrix(x, y, z, rx, ry, rz),
    );
  }

  sphere(r: number, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): this {
    return this.add(
      new THREE.SphereGeometry(r, 12, 9),
      color,
      matrix(x, y, z, 0, 0, 0, sx, sy, sz),
    );
  }

  torus(
    r: number,
    tube: number,
    color: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): this {
    return this.add(
      new THREE.TorusGeometry(r, tube, 5, 14),
      color,
      matrix(x, y, z, rx, ry, rz),
    );
  }

  /** Flat rounded board — used for surfboards and sign faces. */
  board(w: number, h: number, thick: number, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    const geo = new THREE.SphereGeometry(1, 16, 10);
    geo.scale(w / 2, h / 2, thick / 2);
    return this.add(geo, color, matrix(x, y, z, rx, ry, rz));
  }

  merge(): THREE.BufferGeometry | null {
    if (!this.list.length) return null;
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list.length = 0;
    return merged;
  }
}

interface Placement {
  x: number;
  z: number;
  rot?: number;
  scale?: number;
  yOff?: number;
}

function instanced(
  geo: THREE.BufferGeometry | null,
  material: THREE.Material,
  places: Placement[],
  hf: WorldContext['heightfield'],
  group: THREE.Group,
  cast = true,
): void {
  if (!geo || !places.length) return;
  const mesh = new THREE.InstancedMesh(geo, material, places.length);
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    const s = p.scale ?? 1;
    tmpEuler.set(0, p.rot ?? 0, 0);
    tmpQuat.setFromEuler(tmpEuler);
    tmpPos.set(p.x, hf.heightAt(p.x, p.z) + (p.yOff ?? 0), p.z);
    tmpScale.set(s, s, s);
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
    mesh.setMatrixAt(i, tmpMatrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  group.add(mesh);
}

/* --------------------------------------------------------------------- signs */

function signTexture(
  title: string,
  subtitle: string,
  bg: string,
  fg: string,
  accent: string,
): THREE.CanvasTexture {
  const W = 512;
  const H = 160;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  let seed = 7;
  for (let i = 0; i < title.length; i++) seed = (seed * 31 + title.charCodeAt(i)) | 0;
  const rnd = mulberry32(seed);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // painted wood streaks
  for (let i = 0; i < 26; i++) {
    const y = (i / 26) * H + rnd() * 3;
    ctx.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.05})`;
    ctx.fillRect(0, y, W, 1 + rnd() * 2.4);
  }
  // sun-bleached patches
  for (let i = 0; i < 8; i++) {
    const g = ctx.createRadialGradient(
      rnd() * W,
      rnd() * H,
      2,
      rnd() * W,
      rnd() * H,
      90,
    );
    g.addColorStop(0, 'rgba(255,245,220,0.14)');
    g.addColorStop(1, 'rgba(255,245,220,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // frame
  ctx.strokeStyle = accent;
  ctx.lineWidth = 9;
  ctx.strokeRect(7, 7, W - 14, H - 14);
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, W - 32, H - 32);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.font = '600 66px Georgia, "Times New Roman", serif';
  ctx.fillText(title, W / 2, H / 2 - 10);

  if (subtitle) {
    ctx.font = '500 22px Helvetica, Arial, sans-serif';
    ctx.fillStyle = accent;
    ctx.fillText(subtitle.split('').join(' '), W / 2, H - 34);
  }

  // a little weathering over the letters
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(0,0,0,${rnd() * 0.07})`;
    ctx.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 14, 1.4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

interface SignSpec {
  title: string;
  subtitle: string;
  bg: string;
  fg: string;
  accent: string;
  x: number;
  z: number;
  facing: 1 | -1;
  w: number;
  h: number;
  y: number;
}

interface SignBuild {
  mesh: THREE.Mesh;
  frame: THREE.BufferGeometry;
  texture: THREE.CanvasTexture;
  material: THREE.MeshStandardMaterial;
}

function buildSigns(hf: WorldContext['heightfield'], specs: SignSpec[]): SignBuild[] {
  return specs.map((spec) => {
    const tex = signTexture(spec.title, spec.subtitle, spec.bg, spec.fg, spec.accent);
    const material = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.78,
      metalness: 0,
      side: THREE.DoubleSide,
    });

    const board = new THREE.Mesh(new THREE.PlaneGeometry(spec.w, spec.h), material);
    const groundY = hf.heightAt(spec.x, spec.z);
    board.position.set(spec.x, groundY + spec.y, spec.z);
    board.rotation.y = spec.facing > 0 ? 0 : Math.PI;
    board.castShadow = true;
    board.receiveShadow = true;

    const frame = paint(
      new THREE.BoxGeometry(spec.w + 0.12, spec.h + 0.12, 0.07),
      C.timberDark,
      matrix(spec.x, groundY + spec.y, spec.z + -spec.facing * 0.045, 0, spec.facing > 0 ? 0 : Math.PI, 0),
    );

    const posts = new Parts();
    posts.cyl(0.045, 0.05, spec.y + spec.h / 2, 6, C.timberDark, spec.x - spec.w * 0.36, groundY + (spec.y + spec.h / 2) / 2, spec.z + -spec.facing * 0.07);
    posts.cyl(0.045, 0.05, spec.y + spec.h / 2, 6, C.timberDark, spec.x + spec.w * 0.36, groundY + (spec.y + spec.h / 2) / 2, spec.z + -spec.facing * 0.07);
    const postGeo = posts.merge();

    board.userData.posts = postGeo;
    return { mesh: board, frame, texture: tex, material };
  });
}

/* ---------------------------------------------------------------- the module */

export function buildStreet(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const group = new THREE.Group();
  group.name = 'street';

  const furnitureMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    metalness: 0.03,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });

  const colliders = ctx.colliders;

  /* ------------------------------------------------------------- lamp posts */
  const lamp = new Parts();
  lamp.cyl(0.16, 0.22, 0.42, 10, C.timberDark, 0, 0.21, 0);
  lamp.cyl(0.11, 0.14, 0.2, 10, C.timber, 0, 0.47, 0);
  lamp.cyl(0.055, 0.075, 3.0, 8, C.metal, 0, 1.95, 0);
  lamp.cyl(0.07, 0.07, 0.08, 8, C.metalLight, 0, 3.45, 0);
  lamp.box(0.26, 0.3, 0.26, C.glass, 0, 3.7, 0);
  lamp.cyl(0.2, 0.24, 0.09, 4, C.metal, 0, 3.9, 0, 0, Math.PI / 4, 0);
  lamp.sphere(0.045, C.metal, 0, 3.97, 0);
  const lampGeo = lamp.merge();

  const lampXs = [-130, -108, -86, -64, -42, -20, 2, 24, 46, 68, 90, 112, 132];
  const lampPlaces: Placement[] = [];
  const nearLamps: Placement[] = [];
  const farLamps: Placement[] = [];
  lampXs.forEach((x, i) => {
    (i % 2 === 0 ? nearLamps : farLamps).push({ x, z: i % 2 === 0 ? 46.2 : 58.6 });
    colliders.push({ x, z: i % 2 === 0 ? 46.2 : 58.6, r: 0.3, h: 4 });
  });
  // promenade lamps face the water
  for (let i = 0; i < 6; i++) {
    const x = -120 + i * 48;
    lampPlaces.push({ x, z: 103 });
    colliders.push({ x, z: 103, r: 0.3, h: 4 });
  }
  instanced(lampGeo, furnitureMat, [...nearLamps, ...farLamps, ...lampPlaces], hf, group);

  /* ---------------------------------------------------------------- benches */
  const bench = new Parts();
  for (let i = 0; i < 3; i++) {
    bench.box(1.72, 0.055, 0.12, C.timber, 0, 0.47, -0.16 + i * 0.15);
  }
  for (let i = 0; i < 3; i++) {
    bench.box(1.72, 0.12, 0.05, C.timberLight, 0, 0.66 + i * 0.15, -0.24, 0.16);
  }
  for (const side of [-1, 1]) {
    bench.box(0.08, 0.47, 0.06, C.metal, side * 0.74, 0.235, -0.1);
    bench.box(0.08, 0.47, 0.06, C.metal, side * 0.74, 0.235, 0.2);
    bench.box(0.08, 0.05, 0.52, C.metal, side * 0.74, 0.44, 0.05);
  }
  const benchGeo = bench.merge();
  const benchPlaces: Placement[] = [
    { x: -34, z: 103.6, rot: Math.PI },
    { x: 18, z: 103.6, rot: Math.PI },
    { x: 74, z: 103.6, rot: Math.PI },
    { x: -96, z: 44.8, rot: 0.2 },
    { x: 52, z: 60.2, rot: Math.PI - 0.15 },
    { x: 104, z: 44.8, rot: Math.PI },
    { x: -60, z: 60.2, rot: Math.PI },
  ];
  instanced(benchGeo, woodMat, benchPlaces, hf, group);

  /* ---------------------------------------------------------- picnic tables */
  const picnic = new Parts();
  picnic.box(2.0, 0.09, 0.86, C.timber, 0, 0.76, 0);
  for (const side of [-1, 1]) {
    picnic.box(2.0, 0.07, 0.32, C.timberLight, 0, 0.46, side * 0.72);
    for (const end of [-1, 1]) {
      picnic.box(0.09, 0.78, 0.09, C.timberDark, end * 0.82, 0.39, side * 0.42, side * 0.42, 0, 0);
      picnic.box(0.09, 0.09, 1.5, C.timberDark, end * 0.82, 0.44, 0);
    }
  }
  const picnicGeo = picnic.merge();
  instanced(
    picnicGeo,
    woodMat,
    [
      { x: -104, z: 104 },
      { x: 46, z: 104.4 },
      { x: 96, z: 104 },
      { x: 128, z: 60 },
    ],
    hf,
    group,
  );

  /* ------------------------------------------------------------------- bins */
  const bin = new Parts();
  bin.cyl(0.23, 0.2, 0.68, 12, 0x3d4a3a, 0, 0.34, 0);
  bin.cyl(0.25, 0.25, 0.055, 12, 0x2b342a, 0, 0.7, 0);
  bin.cyl(0.055, 0.055, 0.78, 6, C.metal, 0, 0.75, 0.18);
  bin.sphere(0.03, C.metalLight, 0, 0.74, 0);
  const binGeo = bin.merge();
  const binPlaces = [
    { x: -80, z: 46 },
    { x: -12, z: 58.8 },
    { x: 36, z: 46 },
    { x: 88, z: 58.8 },
    { x: 6, z: 103.5 },
    { x: 60, z: 103.5 },
  ];
  binPlaces.forEach((p) => colliders.push({ x: p.x, z: p.z, r: 0.3, h: 0.9 }));
  instanced(binGeo, furnitureMat, binPlaces, hf, group);

  /* --------------------------------------------------------- bus shelter */
  const shelter = new Parts();
  {
    const w = 3.4;
    const d = 1.5;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        shelter.cyl(0.075, 0.09, 2.5, 8, C.timberDark, (sx * w) / 2, 1.25, (sz * d) / 2);
      }
    }
    // roof, slightly pitched
    shelter.box(w + 0.55, 0.1, d + 0.5, C.metalLight, 0, 2.52, 0, 0.06, 0, 0);
    shelter.box(w + 0.2, 0.06, 0.1, C.timber, 0, 2.42, d / 2 + 0.18);
    // back wall of vertical boards
    for (let i = 0; i < 14; i++) {
      shelter.box(0.2, 1.95, 0.045, i % 2 ? C.timber : C.timberLight, -w / 2 + 0.16 + i * 0.235, 1.2, -d / 2 - 0.03);
    }
    // bench inside
    shelter.box(w - 0.5, 0.08, 0.45, C.timber, 0, 0.48, -0.36);
    for (const sx of [-1, 1]) {
      shelter.box(0.08, 0.48, 0.4, C.metal, sx * (w / 2 - 0.35), 0.24, -0.36);
    }
    // timetable panel
    shelter.box(0.62, 0.86, 0.05, C.cream, w / 2 - 0.55, 1.55, -0.74);
  }
  const shelterGeo = shelter.merge();
  const shelterMesh = new THREE.Mesh(shelterGeo!, furnitureMat);
  const shelterX = -74;
  const shelterZ = 44.4;
  shelterMesh.position.set(shelterX, hf.heightAt(shelterX, shelterZ), shelterZ);
  shelterMesh.rotation.y = Math.PI;
  shelterMesh.castShadow = true;
  shelterMesh.receiveShadow = true;
  group.add(shelterMesh);
  colliders.push({ x: shelterX - 1.5, z: shelterZ, r: 1.0, h: 2.6 });
  colliders.push({ x: shelterX + 1.5, z: shelterZ, r: 1.0, h: 2.6 });

  /* ------------------------------------------------------- noticeboard */
  const notice = new Parts();
  {
    const w = 1.9;
    for (const sx of [-1, 1]) {
      notice.cyl(0.06, 0.07, 2.3, 6, C.timberDark, sx * 0.82, 1.15, 0);
    }
    notice.box(w + 0.24, 1.38, 0.1, C.timberDark, 0, 1.65, 0);
    notice.box(w, 1.2, 0.06, 0x6c5638, 0, 1.65, 0.055);
    notice.box(w + 0.5, 0.11, 0.3, C.metalLight, 0, 2.4, 0.03, -0.04, 0, 0);
  }
  const noticeGeo = notice.merge();
  const noticeMesh = new THREE.Mesh(noticeGeo!, furnitureMat);
  const noticeX = 22;
  const noticeZ = 43.6;
  noticeMesh.position.set(noticeX, hf.heightAt(noticeX, noticeZ), noticeZ);
  noticeMesh.rotation.y = Math.PI;
  noticeMesh.castShadow = true;
  noticeMesh.receiveShadow = true;
  group.add(noticeMesh);
  colliders.push({ x: noticeX, z: noticeZ, r: 1.15, h: 2.5 });

  /* ---------------------------------------------------- surf rental rack */
  const rack = new Parts();
  {
    const w = 3.0;
    for (const sx of [-1, 1]) {
      rack.box(0.1, 1.35, 0.1, C.timberDark, sx * w * 0.4, 0.67, -0.3);
      rack.box(0.1, 1.35, 0.1, C.timberDark, sx * w * 0.4, 0.67, 0.3);
      rack.box(0.1, 0.1, 0.8, C.timberDark, sx * w * 0.4, 1.3, 0);
      rack.box(0.1, 0.1, 0.8, C.timberDark, sx * w * 0.4, 0.35, 0);
    }
    rack.box(w, 0.08, 0.12, C.timber, 0, 1.1, 0);
    rack.box(w, 0.08, 0.12, C.timber, 0, 0.42, 0);

    const boardColors = [0xefe4cf, 0xc4674f, 0x4d8f8a, 0xd8bb64];
    boardColors.forEach((color, i) => {
      const x = -w * 0.33 + i * (w * 0.66) / 3;
      rack.board(0.52, 1.85, 0.09, color, x, 1.05, 0.06, -0.14, 0, 0.1 * (i - 1.5));
      rack.board(0.1, 1.6, 0.1, 0x2f4a45, x, 1.02, 0.11, -0.14, 0, 0.1 * (i - 1.5));
    });
  }
  const rackGeo = rack.merge();
  const rackMesh = new THREE.Mesh(rackGeo!, woodMat);
  const rackX = 62;
  const rackZ = 102.4;
  rackMesh.position.set(rackX, hf.heightAt(rackX, rackZ), rackZ);
  rackMesh.rotation.y = Math.PI + 0.1;
  rackMesh.castShadow = true;
  rackMesh.receiveShadow = true;
  group.add(rackMesh);
  colliders.push({ x: rackX, z: rackZ, r: 1.2, h: 1.8 });

  /* ---------------------------------------------------------------- bicycles */
  const bike = new Parts();
  {
    for (const wx of [-0.58, 0.58]) {
      bike.torus(0.34, 0.028, C.metal, wx, 0.34, 0, 0, Math.PI / 2, 0);
      for (let s = 0; s < 6; s++) {
        bike.cyl(0.008, 0.008, 0.62, 3, C.metalLight, wx, 0.34, 0, 0, 0, (s / 6) * Math.PI);
      }
    }
    bike.cyl(0.03, 0.03, 0.98, 5, C.coral, 0, 0.62, 0, 0, 0, 0.9);
    bike.cyl(0.03, 0.03, 0.9, 5, C.coral, 0.1, 0.58, 0, 0, 0, -0.5);
    bike.cyl(0.03, 0.03, 0.78, 5, C.teal, 0.35, 0.5, 0, 0, 0, 1.35);
    bike.cyl(0.035, 0.035, 0.55, 5, C.teal, -0.45, 0.66, 0, 0, 0, 1.1);
    bike.box(0.42, 0.05, 0.06, C.metal, -0.55, 0.86, 0);
    bike.box(0.05, 0.06, 0.4, C.metal, -0.55, 0.86, 0);
    bike.box(0.2, 0.06, 0.1, C.chalk, 0.42, 0.92, 0);
    bike.box(0.26, 0.22, 0.2, C.timberLight, -0.42, 0.9, 0.02);
    bike.cyl(0.012, 0.012, 0.2, 4, C.metal, 0.42, 0.78, 0);
  }
  const bikeGeo = bike.merge();
  const bikeGroup = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(bikeGeo!, furnitureMat);
    m.position.set(-48 + i * 0.72, 0, 60.6);
    m.rotation.y = 1.1 + (i - 1) * 0.08;
    m.position.y = hf.heightAt(m.position.x, m.position.z);
    m.castShadow = true;
    bikeGroup.add(m);
  }
  group.add(bikeGroup);
  colliders.push({ x: -47.3, z: 60.6, r: 1.15, h: 1.2 });

  /* --------------------------------------------------------- potted palms */
  const pot = new Parts();
  pot.cyl(0.28, 0.2, 0.42, 10, C.terracotta, 0, 0.21, 0);
  pot.cyl(0.31, 0.31, 0.07, 10, C.terracotta, 0, 0.42, 0);
  pot.cyl(0.26, 0.26, 0.04, 10, C.soil, 0, 0.44, 0);
  pot.cyl(0.05, 0.075, 0.85, 6, C.timberDark, 0, 0.85, 0, 0, 0, 0.06);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const geo = new THREE.ConeGeometry(0.045, 0.9, 4);
    geo.scale(1, 1, 0.24);
    pot.add(
      geo,
      i % 2 ? C.leaf : C.leafLight,
      matrix(Math.cos(a) * 0.28, 1.32, Math.sin(a) * 0.28, 1.15, -a, 0.35),
    );
  }
  const potGeo = pot.merge();
  const potPlaces = [
    { x: -26, z: 44.6 },
    { x: -20, z: 59.2 },
    { x: 12, z: 44.6 },
    { x: 30, z: 59.2 },
    { x: 80, z: 44.6 },
    { x: 118, z: 59.2 },
    { x: -92, z: 102.8 },
    { x: 40, z: 102.8 },
  ];
  potPlaces.forEach((p) => colliders.push({ x: p.x, z: p.z, r: 0.35, h: 1.6 }));
  instanced(potGeo, woodMat, potPlaces, hf, group);

  /* ------------------------------------------------------ market umbrellas */
  const umbrella = new Parts();
  {
    umbrella.cyl(0.03, 0.03, 2.1, 6, C.metal, 0, 1.05, 0);
    const canopy = new THREE.ConeGeometry(1.25, 0.42, 8, 1, true);
    umbrella.add(canopy, C.fabricCream, matrix(0, 2.15, 0, 0, 0.2, 0));
    // a red skirt around the canopy edge, and eight ribs
    umbrella.add(new THREE.ConeGeometry(1.27, 0.16, 8, 1, true), C.fabricRed, matrix(0, 1.98, 0, 0, 0.2, 0));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      umbrella.cyl(0.012, 0.012, 1.15, 3, C.timberLight, Math.cos(a) * 0.6, 2.06, Math.sin(a) * 0.6, 0.2, -a, 0.1);
    }
    umbrella.cyl(0.035, 0.02, 0.24, 6, C.metalLight, 0, 2.42, 0);
  }
  const umbrellaGeo = umbrella.merge();
  const umbrellaPlaces = [
    { x: -112, z: 61.2 },
    { x: -6, z: 61.4 },
    { x: 44, z: 61.2 },
    { x: 96, z: 61.4 },
  ];
  umbrellaPlaces.forEach((p) => colliders.push({ x: p.x, z: p.z, r: 0.4, h: 2.4 }));
  instanced(umbrellaGeo, woodMat, umbrellaPlaces, hf, group);

  /* ------------------------------------------------------------- crates */
  const crate = new Parts();
  crate.box(0.62, 0.36, 0.44, C.timber, 0, 0.18, 0);
  for (let i = 0; i < 5; i++) {
    crate.box(0.05, 0.38, 0.46, C.timberLight, -0.26 + i * 0.13, 0.19, 0);
  }
  for (let i = 0; i < 6; i++) {
    crate.sphere(0.06, i % 2 ? C.fruit : 0xb8542f, -0.22 + (i % 3) * 0.2, 0.4, -0.1 + Math.floor(i / 3) * 0.2, 1, 0.85, 1);
  }
  const crateGeo = crate.merge();
  const cratePlaces = [
    { x: -111.4, z: 61.2, rot: 0.2 },
    { x: -110.6, z: 61.8, rot: -0.1 },
    { x: -5.2, z: 61.4, rot: 0.3 },
    { x: 44.6, z: 61.2, rot: -0.2 },
    { x: 96.8, z: 61.4, rot: 0.1 },
    { x: 6.4, z: 102.6, rot: 0.6 },
  ];
  instanced(crateGeo, woodMat, cratePlaces, hf, group);

  /* --------------------------------------------------- shave-ice cart */
  const cart = new Parts();
  {
    const x = 10;
    const z = 101.6;
    cart.box(1.35, 0.9, 0.78, 0xe6ddc8, 0, 0.85, 0);
    cart.box(1.4, 0.07, 0.84, C.teal, 0, 1.32, 0);
    cart.box(0.62, 0.5, 0.05, 0xdfe8e6, 0, 1.05, 0.42);
    for (const sx of [-1, 1]) {
      cart.torus(0.26, 0.05, C.metal, sx * 0.55, 0.28, 0.42, Math.PI / 2, 0, 0);
    }
    cart.box(0.08, 0.5, 0.08, C.metal, 0.55, 0.62, -0.42);
    cart.cyl(0.035, 0.035, 1.5, 6, C.metal, 0.6, 1.9, -0.35);
    cart.add(new THREE.ConeGeometry(0.95, 0.38, 8, 1, true), C.fabricRed, matrix(0.6, 2.55, -0.35, 0, 0.3, 0));
    cart.box(0.9, 0.5, 0.02, 0xf6efe0, 0.6, 1.9, -0.35);
    cart.cyl(0.24, 0.24, 0.06, 10, 0xdfe8e6, 0, 1.36, -0.12);
    void x;
    void z;
  }
  const cartGeo = cart.merge();
  const cartMesh = new THREE.Mesh(cartGeo!, furnitureMat);
  cartMesh.position.set(10, hf.heightAt(10, 101.6), 101.6);
  cartMesh.rotation.y = Math.PI - 0.4;
  cartMesh.castShadow = true;
  cartMesh.receiveShadow = true;
  group.add(cartMesh);
  colliders.push({ x: 10, z: 101.6, r: 1.0, h: 2.6 });

  /* ------------------------------------------------------- sandwich board */
  const sandwich = new Parts();
  {
    sandwich.box(0.62, 0.9, 0.04, C.chalk, 0, 0.62, -0.1, -0.22);
    sandwich.box(0.62, 0.9, 0.04, C.chalk, 0, 0.62, 0.1, 0.22);
    sandwich.box(0.64, 0.06, 0.3, C.timberDark, 0, 1.06, 0);
  }
  const sandwichGeo = sandwich.merge();
  const sandwichMesh = new THREE.Mesh(sandwichGeo!, furnitureMat);
  sandwichMesh.position.set(34, hf.heightAt(34, 46.8), 46.8);
  sandwichMesh.rotation.y = Math.PI + 0.3;
  sandwichMesh.castShadow = true;
  group.add(sandwichMesh);

  /* -------------------------------------------------------- small details */
  const details = new Parts();
  {
    // a dropped flip-flop
    const fx = -18.5;
    const fz = 48.4;
    const fg0 = hf.heightAt(fx, fz);
    details.box(0.16, 0.035, 0.34, C.fabricYellow, fx, fg0 + 0.02, fz, 0, 0.7, 0);
    details.torus(0.07, 0.012, C.coral, fx + 0.02, fg0 + 0.05, fz - 0.04, Math.PI / 2, 0.7, 0);

    // a coconut in the gutter
    const cg = hf.heightAt(44.2, 46.4);
    details.sphere(0.13, 0x5c4a2c, 44.2, cg + 0.13, 46.4, 1, 0.9, 1);

    // a sleeping cat on the promenade bench
    const catG = hf.heightAt(-33.6, 103.7);
    details.sphere(0.16, C.cat, -33.6, catG + 0.64, 103.7, 1.35, 0.62, 0.9);
    details.sphere(0.1, C.cat, -33.82, catG + 0.66, 103.62, 1, 0.9, 1);
    details.add(new THREE.ConeGeometry(0.035, 0.07, 4), C.cat, matrix(-33.86, catG + 0.74, 103.6, 0, 0.4, 0.2));
    details.add(new THREE.ConeGeometry(0.035, 0.07, 4), C.cat, matrix(-33.78, catG + 0.74, 103.68, 0, 0.4, -0.2));
    details.torus(0.1, 0.022, C.cat, -33.3, catG + 0.62, 103.76, 0, 0.4, 0.2);

    // a stack of plastic chairs outside the café
    const chairG = hf.heightAt(-58, 47.2);
    for (let i = 0; i < 3; i++) {
      const cx = -58 + i * 0.06;
      details.box(0.44, 0.05, 0.44, i % 2 ? C.cream : C.teal, cx, chairG + 0.44 + i * 0.05, 47.2 + i * 0.03);
      details.box(0.44, 0.42, 0.05, i % 2 ? C.cream : C.teal, cx, chairG + 0.65 + i * 0.05, 47.0);
      for (const sx of [-1, 1]) {
        details.cyl(0.02, 0.02, 0.44, 4, C.metalLight, cx + sx * 0.19, chairG + 0.22, 47.2);
      }
    }
  }
  const detailGeo = details.merge();
  if (detailGeo) {
    const detailMesh = new THREE.Mesh(detailGeo, furnitureMat);
    detailMesh.position.set(0, 0, 0);
    detailMesh.castShadow = true;
    detailMesh.receiveShadow = true;
    group.add(detailMesh);
  }

  /* ------------------------------------------------------------------ signs */
  const signs = buildSigns(hf, [
    { title: 'SURF', subtitle: 'rentals', bg: '#2f6d68', fg: '#f4ead3', accent: '#e7d7b5', x: -12, z: 45.4, facing: 1, w: 1.5, h: 0.62, y: 2.55 },
    { title: 'SHAVE ICE', subtitle: 'since 1987', bg: '#e8dcc2', fg: '#b8493a', accent: '#c4674f', x: 8, z: 59.2, facing: -1, w: 1.9, h: 0.58, y: 2.35 },
    { title: 'FISH', subtitle: 'market', bg: '#efe6d2', fg: '#255a63', accent: '#3c7c76', x: -70, z: 45.6, facing: 1, w: 1.25, h: 0.6, y: 2.5 },
    { title: 'GALLERY', subtitle: 'koa & canvas', bg: '#3c3a35', fg: '#e8dcc2', accent: '#bb9a70', x: 30, z: 59.4, facing: -1, w: 1.7, h: 0.6, y: 2.45 },
    { title: 'ALOHA', subtitle: '', bg: '#c4674f', fg: '#f6ead3', accent: '#f0dcb8', x: 70, z: 45.4, facing: 1, w: 1.3, h: 0.66, y: 2.6 },
    { title: 'KŌLEA BAY', subtitle: 'population 812', bg: '#255a63', fg: '#f4ead3', accent: '#e0c99f', x: -132, z: 59, facing: -1, w: 2.4, h: 0.9, y: 2.7 },
  ]);

  for (const sign of signs) {
    group.add(sign.mesh);
    const frameMesh = new THREE.Mesh(sign.frame, furnitureMat);
    frameMesh.castShadow = true;
    group.add(frameMesh);
    const posts = sign.mesh.userData.posts as THREE.BufferGeometry | undefined;
    if (posts) {
      const postMesh = new THREE.Mesh(posts, furnitureMat);
      postMesh.castShadow = true;
      group.add(postMesh);
    }
    colliders.push({ x: sign.mesh.position.x, z: sign.mesh.position.z, r: 0.5, h: 3 });
  }

  // Noticeboard paper: a small canvas texture with pinned flyers.
  const noticeTex = (() => {
    const W = 256;
    const H = 192;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#6b5638';
    ctx.fillRect(0, 0, W, H);
    const flyers = [
      { x: 18, y: 18, w: 92, h: 70, c: '#efe6d2', t: 'LUAU' },
      { x: 126, y: 14, w: 104, h: 56, c: '#e8cfa4', t: 'FARMERS' },
      { x: 22, y: 104, w: 82, h: 68, c: '#dce8e2', t: 'SURF' },
      { x: 118, y: 86, w: 70, h: 52, c: '#f0d7cf', t: 'LOST CAT' },
      { x: 198, y: 104, w: 46, h: 40, c: '#e5e0c8', t: 'YARD' },
    ];
    for (const f of flyers) {
      ctx.fillStyle = f.c;
      ctx.fillRect(f.x, f.y, f.w, f.h);
      ctx.fillStyle = 'rgba(40,40,40,0.72)';
      ctx.font = '700 11px Helvetica, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(f.t, f.x + 6, f.y + 16);
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = 'rgba(40,40,40,0.22)';
        ctx.fillRect(f.x + 6, f.y + 24 + i * 8, f.w - 12, 2);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  })();

  const noticeFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 1.1),
    new THREE.MeshStandardMaterial({ map: noticeTex, roughness: 0.9, side: THREE.DoubleSide }),
  );
  noticeFace.position.set(noticeX, hf.heightAt(noticeX, noticeZ) + 1.66, noticeZ - 0.12);
  noticeFace.rotation.y = Math.PI;
  group.add(noticeFace);

  /* ----------------------------------------------------------------- dispose */
  const textures: THREE.Texture[] = [noticeTex, ...signs.map((s) => s.texture)];
  const materials: THREE.Material[] = [
    furnitureMat,
    woodMat,
    noticeFace.material as THREE.Material,
    ...signs.map((s) => s.material),
  ];
  const geometries: THREE.BufferGeometry[] = [];
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      if (o.geometry && !geometries.includes(o.geometry)) geometries.push(o.geometry);
    }
  });

  return {
    group,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
