/**
 * The working waterfront: a timber pier with a pavilion, moored outrigger canoes and
 * a small sloop, a boathouse full of gear, and the headland lighthouse with its
 * keeper's shed.
 *
 * Everything is placed relative to whatever the heightfield says at build time, so
 * the harbour follows the coast instead of fighting it. Static pieces are merged per
 * material; only the boats are separate groups, because they move.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config';
import type { Heightfield } from './heightfield';
import type { WorldContext, WorldModule } from './types';

const SEA = 0;

/* ------------------------------------------------------------------ helpers */

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function trs(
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
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

/** Collects geometry into per-material buckets and merges them into few meshes. */
class Kit {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, matrix?: THREE.Matrix4): void {
    if (matrix) geo.applyMatrix4(matrix);
    let arr = this.buckets.get(mat);
    if (!arr) {
      arr = [];
      this.buckets.set(mat, arr);
    }
    arr.push(geo);
  }

  box(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.add(new THREE.BoxGeometry(w, h, d), mat, trs(x, y, z, rx, ry, rz));
  }

  cyl(
    rTop: number,
    rBot: number,
    h: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    seg = 12,
    rx = 0,
    ry = 0,
    rz = 0,
    open = false,
  ): void {
    this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open), mat, trs(x, y, z, rx, ry, rz));
  }

  sphere(r: number, mat: THREE.Material, x: number, y: number, z: number, seg = 12): void {
    this.add(new THREE.SphereGeometry(r, seg, Math.max(6, (seg * 0.66) | 0)), mat, trs(x, y, z));
  }

  cone(r: number, h: number, mat: THREE.Material, x: number, y: number, z: number, seg = 16, ry = 0): void {
    this.add(new THREE.ConeGeometry(r, h, seg), mat, trs(x, y, z, 0, ry, 0));
  }

  torus(
    r: number,
    tube: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = Math.PI / 2,
    ry = 0,
    rz = 0,
  ): void {
    this.add(new THREE.TorusGeometry(r, tube, 6, 16), mat, trs(x, y, z, rx, ry, rz));
  }

  /** A cylinder spanning two points — rigging, braces, hanging rope. */
  strut(a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material, seg = 5): void {
    const delta = b.clone().sub(a);
    const len = delta.length();
    if (len < 0.001) return;
    const geo = new THREE.CylinderGeometry(radius, radius, len, seg, 1, true);
    const mid = a.clone().addScaledVector(delta, 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, delta.clone().normalize());
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    this.add(geo, mat);
  }

  build(shadows: boolean): THREE.Group {
    const group = new THREE.Group();
    for (const [mat, geos] of this.buckets) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      group.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.buckets.clear();
    return group;
  }
}

/** Bake a built group down to one mesh per material so a boat costs 3-5 draws. */
function flatten(source: THREE.Group): THREE.Group {
  source.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  source.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    const mat = o.material as THREE.Material;
    const arr = buckets.get(mat);
    if (arr) arr.push(geo);
    else buckets.set(mat, [geo]);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.add(mesh);
    for (const g of geos) g.dispose();
  }
  return out;
}

/** March south until the ground goes under the sea. */
function findShore(hf: Heightfield, x: number, zStart = -30, zEnd = 260): number {
  let z = zStart;
  for (; z <= zEnd; z += 0.5) {
    if (hf.heightAt(x, z) < 0.04) return z;
  }
  return zEnd;
}

/** Highest reasonably flat spot in a rectangle — the lighthouse wants a view. */
function findHighGround(hf: Heightfield, x0: number, x1: number, z0: number, z1: number): THREE.Vector3 {
  let best = new THREE.Vector3((x0 + x1) * 0.5, -1e9, (z0 + z1) * 0.5);
  for (let x = x0; x <= x1; x += 4) {
    for (let z = z0; z <= z1; z += 4) {
      const h = hf.heightAt(x, z);
      if (h < 6) continue;
      if (hf.slopeAt(x, z) > 0.26) continue;
      if (h > best.y) best.set(x, h, z);
    }
  }
  if (best.y < 0) {
    best.set((x0 + x1) * 0.5, hf.heightAt((x0 + x1) * 0.5, (z0 + z1) * 0.5), (z0 + z1) * 0.5);
  }
  return best;
}

/* ------------------------------------------------------------------ module */

export function buildHarbor(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = ctx.rng;
  const group = new THREE.Group();
  group.name = 'harbor';

  /* ------------------------------------------------------------- materials */
  const materials: THREE.Material[] = [];
  const make = (color: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
    materials.push(m);
    return m;
  };

  const wood = make(0x8d7457, 0.94);
  const woodDark = make(0x5c4632, 0.95);
  const woodPale = make(0xb59a78, 0.9);
  const roof = make(0x7a4f3a, 0.85, { metalness: 0.25 });
  const metal = make(0x3c3d3b, 0.55, { metalness: 0.55 });
  const rope = make(PALETTE.rope, 0.96);
  const canvas = make(0xd8cbac, 0.9);
  const white = make(0xe9e2d2, 0.82);
  const coral = make(0xc9614e, 0.8);
  const stone = make(0x6a6154, 0.97, { flatShading: true });
  const netMat = make(0x3d4438, 0.95, { transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  const glass = make(0xffe9b8, 0.12, {
    metalness: 0.1,
    transparent: true,
    opacity: 0.55,
    emissive: 0xffb95e,
    emissiveIntensity: 0.35,
  });

  const kit = new Kit();

  /* ----------------------------------------------------------------- pier */
  const pierX = -95;
  const shoreZ = findShore(hf, pierX);
  const deckY = SEA + 1.3;
  const pierStart = shoreZ + 1.2;
  const pierLength = 58;
  const pierEnd = pierStart + pierLength;
  const halfW = 1.7;

  // deck planks
  const plankStep = 0.34;
  for (let z = pierStart; z < pierEnd; z += plankStep) {
    const y = deckY + (rng() - 0.5) * 0.012;
    kit.box(
      3.5 + (rng() - 0.5) * 0.08,
      0.075,
      0.27,
      rng() > 0.82 ? woodPale : wood,
      pierX + (rng() - 0.5) * 0.05,
      y,
      z,
      (rng() - 0.5) * 0.006,
      (rng() - 0.5) * 0.012,
      0,
    );
  }

  // stringers under the deck
  for (const sx of [-1.15, 0, 1.15]) {
    kit.box(0.16, 0.26, pierLength + 0.4, woodDark, pierX + sx, deckY - 0.2, pierStart + pierLength / 2);
  }

  // piles, cross bracing and railing posts
  const pileZs: number[] = [];
  for (let z = pierStart + 1.6; z <= pierEnd - 0.2; z += 4.1) pileZs.push(z);

  for (const z of pileZs) {
    for (const side of [-1, 1]) {
      const px = pierX + side * (halfW + 0.12);
      const bed = Math.min(hf.heightAt(px, z), SEA) - 0.9;
      const top = deckY + 1.15;
      kit.cyl(0.155, 0.185, top - bed, woodDark, px, (top + bed) * 0.5, z, 9);
      // rope-wrapped top
      kit.torus(0.2, 0.028, rope, px, deckY - 0.02, z, Math.PI / 2, 0, 0);
    }
    // X brace between the pair, near the waterline
    if (((z - pierStart) | 0) % 8 < 4) {
      kit.strut(
        new THREE.Vector3(pierX - halfW, deckY - 0.25, z),
        new THREE.Vector3(pierX + halfW, deckY - 1.15, z + 3.6),
        0.05,
        woodDark,
      );
      kit.strut(
        new THREE.Vector3(pierX + halfW, deckY - 0.25, z),
        new THREE.Vector3(pierX - halfW, deckY - 1.15, z + 3.6),
        0.05,
        woodDark,
      );
    }
  }

  // hand rails: posts + two rails per side
  for (const side of [-1, 1]) {
    const rx = pierX + side * (halfW + 0.05);
    for (let z = pierStart; z <= pierEnd; z += 2.9) {
      kit.cyl(0.055, 0.065, 1.12, woodPale, rx, deckY + 0.56, z, 6);
    }
    kit.box(0.1, 0.1, pierLength, woodPale, rx, deckY + 1.09, pierStart + pierLength / 2);
    kit.box(0.07, 0.07, pierLength, wood, rx, deckY + 0.62, pierStart + pierLength / 2);
    // rope swags along the top rail
    for (let z = pierStart; z < pierEnd; z += 2.9) {
      kit.strut(
        new THREE.Vector3(rx, deckY + 1.06, z),
        new THREE.Vector3(rx, deckY + 0.93, z + 1.45),
        0.022,
        rope,
      );
      kit.strut(
        new THREE.Vector3(rx, deckY + 0.93, z + 1.45),
        new THREE.Vector3(rx, deckY + 1.06, z + 2.9),
        0.022,
        rope,
      );
    }
  }
  // end rail
  kit.box(3.6, 0.1, 0.1, woodPale, pierX, deckY + 1.09, pierEnd);
  kit.box(3.6, 0.07, 0.07, wood, pierX, deckY + 0.62, pierEnd);
  for (const x of [-1.7, -0.55, 0.55, 1.7]) {
    kit.cyl(0.055, 0.065, 1.12, woodPale, pierX + x, deckY + 0.56, pierEnd, 6);
  }

  // shore steps up onto the deck
  for (let i = 0; i < 3; i++) {
    kit.box(3.4, 0.16, 0.42, woodDark, pierX, deckY - 0.18 - i * 0.3, pierStart + 0.2 + i * 0.42);
  }

  // twin lamp posts
  for (const lz of [pierStart + 16, pierStart + 42]) {
    const side = lz < pierStart + 30 ? -1 : 1;
    const lx = pierX + side * (halfW - 0.02);
    kit.cyl(0.075, 0.095, 3.1, woodDark, lx, deckY + 1.55, lz, 8);
    kit.box(0.34, 0.42, 0.34, metal, lx, deckY + 3.18, lz);
    kit.box(0.28, 0.3, 0.28, glass, lx, deckY + 3.19, lz);
    kit.cone(0.3, 0.24, metal, lx, deckY + 3.48, lz, 4, Math.PI / 4);
  }

  // pavilion at the end
  const pavZ = pierEnd - 3.2;
  for (const px of [-1.45, 1.45]) {
    for (const pz of [-2.0, 2.0]) {
      kit.cyl(0.09, 0.11, 2.9, woodDark, pierX + px, deckY + 1.45, pavZ + pz, 8);
    }
  }
  kit.box(3.9, 0.18, 4.8, woodPale, pierX, deckY + 2.92, pavZ);
  kit.cone(3.5, 1.35, roof, pierX, deckY + 3.68, pavZ, 4, Math.PI / 4);
  kit.cone(0.12, 0.4, metal, pierX, deckY + 4.5, pavZ, 6);
  // bench under the pavilion
  kit.box(2.4, 0.1, 0.42, woodPale, pierX, deckY + 0.55, pavZ + 0.6);
  for (const bx of [-0.95, 0.95]) {
    kit.box(0.1, 0.5, 0.34, woodDark, pierX + bx, deckY + 0.28, pavZ + 0.6);
  }

  // ladder and tyre fenders
  kit.box(0.06, 1.9, 0.06, woodPale, pierX + halfW + 0.12, deckY - 0.35, pierStart + 22);
  kit.box(0.06, 1.9, 0.06, woodPale, pierX + halfW + 0.12, deckY - 0.35, pierStart + 22.55);
  for (let i = 0; i < 6; i++) {
    kit.box(0.5, 0.05, 0.05, woodPale, pierX + halfW + 0.12, deckY - 0.9 + i * 0.3, pierStart + 22.27);
  }
  for (const fz of [pierStart + 26, pierStart + 47]) {
    for (const side of [-1, 1]) {
      const fx = pierX + side * (halfW + 0.1);
      kit.strut(
        new THREE.Vector3(fx, deckY - 0.05, fz),
        new THREE.Vector3(fx, deckY - 1.05, fz),
        0.018,
        rope,
      );
      kit.torus(0.34, 0.12, metal, fx, deckY - 1.35, fz, Math.PI / 2, 0, 0);
    }
  }

  // a couple of barrels and a crate stack on the deck
  kit.cyl(0.28, 0.3, 0.72, woodPale, pierX + 1.0, deckY + 0.4, pierStart + 8.4, 10);
  kit.cyl(0.28, 0.3, 0.72, woodPale, pierX + 1.0, deckY + 0.4, pierStart + 9.1, 10);
  for (let i = 0; i < 2; i++) {
    kit.box(0.6, 0.45, 0.55, woodPale, pierX - 1.05, deckY + 0.26 + i * 0.46, pierStart + 34.2, 0, rng() * 0.3, 0);
  }

  /* ------------------------------------------------------------ boathouse */
  const bhX = pierX + 9.5;
  const bhZ = shoreZ - 3.5;
  const bhY = hf.heightAt(bhX, bhZ);
  const bw = 8.2;
  const bd = 6.0;
  const wallH = 3.2;

  // floor + stone footings
  kit.box(bw + 0.4, 0.22, bd + 0.4, woodDark, bhX, bhY + 0.1, bhZ);
  kit.box(bw + 0.7, 0.35, bd + 0.7, stone, bhX, bhY - 0.08, bhZ);

  // walls: front (+Z) has a wide open door
  const doorW = 3.0;
  const sidePanel = (bw - doorW) * 0.5;
  kit.box(bw, wallH, 0.16, wood, bhX, bhY + wallH / 2 + 0.1, bhZ - bd / 2);
  kit.box(0.16, wallH, bd, wood, bhX - bw / 2, bhY + wallH / 2 + 0.1, bhZ);
  kit.box(0.16, wallH, bd, wood, bhX + bw / 2, bhY + wallH / 2 + 0.1, bhZ);
  kit.box(sidePanel, wallH, 0.16, wood, bhX - (doorW + sidePanel) / 2, bhY + wallH / 2 + 0.1, bhZ + bd / 2);
  kit.box(sidePanel, wallH, 0.16, wood, bhX + (doorW + sidePanel) / 2, bhY + wallH / 2 + 0.1, bhZ + bd / 2);
  kit.box(doorW, 0.85, 0.16, wood, bhX, bhY + wallH - 0.32, bhZ + bd / 2);

  // door frame
  for (const dx of [-doorW / 2, doorW / 2]) {
    kit.box(0.14, 2.55, 0.22, woodDark, bhX + dx, bhY + 1.3, bhZ + bd / 2);
  }
  kit.box(doorW + 0.3, 0.16, 0.22, woodDark, bhX, bhY + 2.6, bhZ + bd / 2);

  // gable roof
  const pitch = 0.62;
  const roofLen = bd * 0.62 + 0.7;
  for (const side of [-1, 1]) {
    kit.box(bw + 0.9, 0.14, roofLen, roof, bhX, bhY + wallH + 0.72, bhZ + side * (bd * 0.26), side * pitch, 0, 0);
  }
  kit.box(bw + 1.0, 0.12, 0.2, metal, bhX, bhY + wallH + 1.25, bhZ);
  // gable infill
  for (const side of [-1, 1]) {
    kit.box(bw, 0.9, 0.14, wood, bhX, bhY + wallH + 0.1, bhZ + side * (bd / 2));
  }

  // windows
  for (const side of [-1, 1]) {
    for (const wz of [-1.2, 1.2]) {
      kit.box(0.1, 0.75, 0.95, woodDark, bhX + side * (bw / 2 + 0.02), bhY + 2.0, bhZ + wz);
      kit.box(0.06, 0.62, 0.8, glass, bhX + side * (bw / 2 + 0.06), bhY + 2.0, bhZ + wz);
    }
  }

  // interior floor boards
  for (let i = 0; i < 16; i++) {
    kit.box(bw - 0.3, 0.06, bd / 16 - 0.04, i % 3 === 0 ? woodPale : wood, bhX, bhY + 0.23, bhZ - bd / 2 + 0.2 + (i + 0.5) * (bd / 16));
  }

  // workbench along the back wall
  kit.box(3.6, 0.12, 0.78, woodPale, bhX - 1.2, bhY + 1.0, bhZ - bd / 2 + 0.6);
  for (const lx of [-1.6, -0.8]) {
    kit.box(0.1, 0.95, 0.1, woodDark, bhX + lx, bhY + 0.5, bhZ - bd / 2 + 0.25);
    kit.box(0.1, 0.95, 0.1, woodDark, bhX + lx, bhY + 0.5, bhZ - bd / 2 + 0.95);
  }
  // tools on the bench
  kit.box(0.5, 0.04, 0.08, metal, bhX - 1.6, bhY + 1.08, bhZ - bd / 2 + 0.55, 0, 0.3, 0);
  kit.box(0.22, 0.12, 0.22, metal, bhX - 0.7, bhY + 1.12, bhZ - bd / 2 + 0.62);
  kit.cyl(0.09, 0.09, 0.32, metal, bhX - 2.2, bhY + 1.22, bhZ - bd / 2 + 0.6, 8);

  // hanging nets: criss-crossed rope panels
  for (let i = 0; i < 9; i++) {
    const ny = bhY + 2.55 - i * 0.06;
    kit.strut(
      new THREE.Vector3(bhX - 2.6 + i * 0.34, ny, bhZ + 0.1),
      new THREE.Vector3(bhX - 2.2 + i * 0.34, bhY + 0.7, bhZ + 0.35),
      0.012,
      netMat,
    );
    kit.strut(
      new THREE.Vector3(bhX + 2.6 - i * 0.34, ny, bhZ + 0.1),
      new THREE.Vector3(bhX + 2.2 - i * 0.34, bhY + 0.7, bhZ + 0.35),
      0.012,
      netMat,
    );
  }
  for (let i = 0; i < 7; i++) {
    kit.strut(
      new THREE.Vector3(bhX - 2.7, bhY + 2.4 - i * 0.05, bhZ - 0.2 + i * 0.16),
      new THREE.Vector3(bhX + 2.7, bhY + 2.4 - i * 0.05, bhZ - 0.2 + i * 0.16),
      0.01,
      netMat,
    );
  }

  // buoys on the wall
  for (let i = 0; i < 4; i++) {
    kit.sphere(0.2, i % 2 === 0 ? coral : white, bhX + 2.2 - i * 0.5, bhY + 2.35, bhZ - bd / 2 + 0.22, 10);
    kit.sphere(0.07, rope, bhX + 2.2 - i * 0.5, bhY + 2.55, bhZ - bd / 2 + 0.22, 6);
  }

  // crates and traps
  const crate = (cx: number, cy: number, cz: number, s: number, rot: number) => {
    kit.box(s, s, s, woodPale, cx, cy, cz, 0, rot, 0);
    kit.box(s + 0.03, 0.06, s + 0.03, woodDark, cx, cy + s * 0.34, cz, 0, rot, 0);
    kit.box(s + 0.03, 0.06, s + 0.03, woodDark, cx, cy - s * 0.34, cz, 0, rot, 0);
  };
  crate(bhX + 2.4, bhY + 0.55, bhZ - 1.4, 0.66, 0.2);
  crate(bhX + 2.4, bhY + 1.2, bhZ - 1.4, 0.6, -0.15);
  crate(bhX + 1.7, bhY + 0.55, bhZ - 1.9, 0.6, 0.5);

  // fish table just inside the door
  kit.box(1.5, 0.1, 0.75, woodPale, bhX - 2.3, bhY + 0.95, bhZ + 1.35);
  for (const fx of [-0.6, 0.6]) {
    for (const fz of [-0.28, 0.28]) {
      kit.box(0.08, 0.9, 0.08, woodDark, bhX - 2.3 + fx, bhY + 0.48, bhZ + 1.35 + fz);
    }
  }
  kit.box(0.34, 0.02, 0.1, metal, bhX - 2.35, bhY + 1.02, bhZ + 1.35, 0, 0.4, 0);

  // trap stack outside
  for (let i = 0; i < 3; i++) {
    const tx = bhX + bw / 2 + 1.1;
    const tz = bhZ + 1.2 + i * 0.55;
    kit.box(0.75, 0.5, 0.55, woodPale, tx, bhY + 0.3 + i * 0.02, tz, 0, 0.15 * i, 0);
    for (let s = 0; s < 4; s++) {
      kit.box(0.78, 0.03, 0.58, woodDark, tx, bhY + 0.16 + s * 0.12, tz, 0, 0.15 * i, 0);
    }
  }

  // coiled rope by the door
  kit.torus(0.32, 0.07, rope, bhX + 1.1, bhY + 0.3, bhZ + 2.1, Math.PI / 2, 0, 0);
  kit.torus(0.28, 0.07, rope, bhX + 1.1, bhY + 0.4, bhZ + 2.1, Math.PI / 2, 0, 0);

  // plank ramp down to the sand
  for (let i = 0; i < 4; i++) {
    kit.box(3.0, 0.06, 0.5, i % 2 ? wood : woodPale, bhX - 1.6, bhY + 0.18 - i * 0.05, bhZ + bd / 2 + 0.3 + i * 0.5);
  }

  ctx.colliders.push({ x: bhX, z: bhZ - bd / 2 + 0.4, r: 3.6, h: wallH });
  ctx.colliders.push({ x: bhX - bw / 2 + 0.6, z: bhZ, r: 2.2, h: wallH });
  ctx.colliders.push({ x: bhX + bw / 2 - 0.6, z: bhZ, r: 2.2, h: wallH });

  /* ------------------------------------------------------------ lighthouse */
  const lightSpot = findHighGround(hf, -205, -145, 35, 145);
  const lx = lightSpot.x;
  const lz = lightSpot.z;
  const ly = lightSpot.y;
  const towerH = 12;

  // plinth
  kit.cyl(3.1, 3.5, 2.2, stone, lx, ly - 0.7, lz, 12);
  kit.cyl(2.85, 3.0, 0.35, stone, lx, ly + 0.55, lz, 12);

  // banded tower
  kit.cyl(2.15, 2.4, 4.6, white, lx, ly + 0.7 + 2.3, lz, 18);
  kit.cyl(2.02, 2.15, 2.0, coral, lx, ly + 5.3 + 1.0, lz, 18);
  kit.cyl(1.82, 2.02, 4.4, white, lx, ly + 7.3 + 2.2, lz, 18);

  // door + windows
  kit.box(0.95, 2.0, 0.28, woodDark, lx, ly + 1.7, lz + 2.25);
  kit.box(0.85, 1.85, 0.1, wood, lx, ly + 1.68, lz + 2.38);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    kit.box(0.55, 0.8, 0.16, metal, lx + Math.sin(a) * 2.0, ly + 3.4 + i * 2.6, lz + Math.cos(a) * 2.0, 0, a, 0);
    kit.box(0.44, 0.68, 0.06, glass, lx + Math.sin(a) * 2.1, ly + 3.4 + i * 2.6, lz + Math.cos(a) * 2.1, 0, a, 0);
  }

  // gallery
  kit.cyl(2.5, 2.5, 0.18, metal, lx, ly + 11.85, lz, 20);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    kit.cyl(0.03, 0.03, 0.9, metal, lx + Math.sin(a) * 2.35, ly + 12.4, lz + Math.cos(a) * 2.35, 5);
  }
  kit.torus(2.36, 0.045, metal, lx, ly + 12.86, lz, Math.PI / 2, 0, 0);

  // lantern room
  kit.cyl(1.28, 1.28, 1.7, glass, lx, ly + 12.95, lz, 14, 0, 0, 0, true);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    kit.cyl(0.045, 0.045, 1.75, metal, lx + Math.sin(a) * 1.28, ly + 12.95, lz + Math.cos(a) * 1.28, 5);
  }
  kit.cyl(1.5, 1.5, 0.16, metal, lx, ly + 13.88, lz, 14);
  kit.cone(1.55, 1.05, metal, lx, ly + 14.45, lz, 14);
  kit.sphere(0.17, metal, lx, ly + 15.05, lz, 8);
  kit.cyl(0.02, 0.02, 1.2, metal, lx, ly + 15.7, lz, 4);

  // keeper's shed
  const sx = lx + 4.4;
  const sz = lz - 0.8;
  const sy = hf.heightAt(sx, sz);
  kit.box(4.4, 0.3, 3.2, stone, sx, sy + 0.1, sz);
  kit.box(4.0, 2.6, 2.9, wood, sx, sy + 1.45, sz);
  for (const side of [-1, 1]) {
    kit.box(4.5, 0.12, 1.9, roof, sx, sy + 2.95, sz + side * 0.68, side * 0.55, 0, 0);
  }
  kit.box(0.9, 1.9, 0.14, woodDark, sx - 0.6, sy + 1.1, sz + 1.48);
  kit.box(0.7, 0.55, 0.14, glass, sx + 1.1, sy + 1.6, sz + 1.48);
  // chimney
  kit.box(0.4, 1.1, 0.4, stone, sx + 1.5, sy + 3.3, sz - 0.6);
  // washing line
  kit.strut(
    new THREE.Vector3(sx - 1.9, sy + 2.6, sz + 1.4),
    new THREE.Vector3(sx - 3.4, sy + 2.3, sz + 2.4),
    0.012,
    rope,
  );

  ctx.colliders.push({ x: lx, z: lz, r: 2.5, h: 15 });
  ctx.colliders.push({ x: sx, z: sz, r: 2.6, h: 4 });

  /* ---------------------------------------------------------------- boats */
  const boatRoot = new THREE.Group();
  boatRoot.name = 'boats';
  group.add(boatRoot);

  const boats: Array<{ node: THREE.Object3D; baseY: number; phase: number; amp: number }> = [];

  const registerBoat = (node: THREE.Object3D, x: number, z: number, phase: number) => {
    node.position.set(x, SEA + 0.06, z);
    boatRoot.add(node);
    boats.push({ node, baseY: node.position.y, phase, amp: 0.055 });
  };

  const makeCanoe = (): THREE.Group => {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 3.6, 6, 12), woodDark);
    hull.rotation.z = Math.PI / 2;
    hull.scale.set(0.62, 1, 0.8);
    g.add(hull);

    const inside = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.32, 3.3, 5, 10),
      new THREE.MeshStandardMaterial({ color: 0x3f2f22, roughness: 1 }),
    );
    inside.rotation.z = Math.PI / 2;
    inside.scale.set(1, 0.55, 0.7);
    inside.position.y = 0.08;
    g.add(inside);

    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.07, 0.09), woodPale);
      rim.position.set(0, 0.24, side * 0.3);
      g.add(rim);
    }

    for (const bx of [-0.9, 0.85]) {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.1, 5), woodPale);
      boom.rotation.x = Math.PI / 2;
      boom.position.set(bx, 0.34, 1.0);
      g.add(boom);
    }
    const ama = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 3.0, 4, 8), woodDark);
    ama.rotation.z = Math.PI / 2;
    ama.position.set(0, 0.05, 2.0);
    g.add(ama);

    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.025, 1.5), woodPale);
    paddle.position.set(0.4, 0.32, 0.1);
    paddle.rotation.y = 0.35;
    g.add(paddle);

    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return g;
  };

  const makeSloop = (): THREE.Group => {
    const g = new THREE.Group();

    // hull: capsule body plus a raked bow
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.72, 4.4, 8, 16), white);
    hull.rotation.z = Math.PI / 2;
    hull.scale.set(0.62, 1, 0.66);
    g.add(hull);

    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.5, 12), white);
    bow.rotation.z = -Math.PI / 2;
    bow.scale.set(1, 1, 0.68);
    bow.position.set(2.9, 0.05, 0);
    g.add(bow);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.16, 0.06), coral);
    stripe.position.set(-0.1, 0.06, 0.47);
    g.add(stripe);

    // deck + cabin
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.1, 1.05), woodPale);
    deck.position.y = 0.42;
    g.add(deck);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 0.85), white);
    cabin.position.set(-0.9, 0.74, 0);
    g.add(cabin);
    const cabinGlass = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.22, 0.88), glass);
    cabinGlass.position.set(-0.9, 0.82, 0);
    g.add(cabinGlass);

    // mast, boom, furled sail
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 7.4, 7), metal);
    mast.position.set(0.55, 4.0, 0);
    g.add(mast);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 3.0, 6), metal);
    boom.rotation.z = Math.PI / 2;
    boom.position.set(-0.85, 2.1, 0);
    g.add(boom);
    const sail = new THREE.Mesh(new THREE.ConeGeometry(0.19, 2.9, 8), canvas);
    sail.rotation.z = Math.PI / 2;
    sail.position.set(-0.9, 2.24, 0);
    g.add(sail);

    // rigging
    const rig = (a: THREE.Vector3, b: THREE.Vector3, r = 0.012) => {
      const d = b.clone().sub(a);
      const len = d.length();
      const geo = new THREE.CylinderGeometry(r, r, len, 4, 1, true);
      const q = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize());
      const m = new THREE.Matrix4().compose(a.clone().addScaledVector(d, len * 0.5), q, new THREE.Vector3(1, 1, 1));
      geo.applyMatrix4(m);
      const mesh = new THREE.Mesh(geo, metal);
      g.add(mesh);
    };
    rig(new THREE.Vector3(0.55, 7.65, 0), new THREE.Vector3(3.1, 0.42, 0));
    rig(new THREE.Vector3(0.55, 7.65, 0), new THREE.Vector3(-2.6, 0.42, 0));
    rig(new THREE.Vector3(0.55, 2.1, 0), new THREE.Vector3(0.55, 7.5, 0), 0.008);

    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return g;
  };

  const canoeA = flatten(makeCanoe());
  canoeA.rotation.y = 0.24;
  registerBoat(canoeA, pierX - 4.2, pierStart + 25.5, 1.1);

  const canoeB = flatten(makeCanoe());
  canoeB.rotation.y = -0.5;
  registerBoat(canoeB, pierX + 4.0, pierStart + 37.5, 2.7);

  const sloop = flatten(makeSloop());
  sloop.rotation.y = 0.12;
  registerBoat(sloop, pierX - 6.6, pierStart + 50.5, 0.4);

  // a canoe hauled up on the sand, not animated
  const beached = flatten(makeCanoe());
  beached.rotation.y = 1.15;
  beached.rotation.z = 0.05;
  const beadX = pierX - 14;
  const beadZ = shoreZ - 1.4;
  beached.position.set(beadX, hf.heightAt(beadX, beadZ) + 0.22, beadZ);
  group.add(beached);
  ctx.colliders.push({ x: beadX, z: beadZ, r: 2.0, h: 0.6 });

  // mooring piles + buoys around the pier
  for (const [mx, mz] of [
    [pierX - 3.2, pierStart + 18],
    [pierX + 3.4, pierStart + 30],
    [pierX - 3.0, pierStart + 44],
  ]) {
    const bed = Math.min(hf.heightAt(mx, mz), SEA) - 0.5;
    kit.cyl(0.16, 0.19, SEA + 1.0 - bed, woodDark, mx, (SEA + 1.0 + bed) * 0.5, mz, 8);
    ctx.colliders.push({ x: mx, z: mz, r: 0.35 });
  }

  /* --------------------------------------------------------- merge statics */
  const statics = kit.build(true);
  group.add(statics);

  // pier piles as colliders (a sparse subset so the walk grid stays light)
  for (let i = 0; i < pileZs.length; i += 2) {
    ctx.colliders.push({ x: pierX - halfW, z: pileZs[i], r: 0.3 });
    ctx.colliders.push({ x: pierX + halfW, z: pileZs[i], r: 0.3 });
  }

  /* ------------------------------------------------------------- animation */
  const update = (dt: number, elapsed: number): void => {
    void dt;
    for (const b of boats) {
      const t = elapsed * 0.72 + b.phase;
      b.node.position.y = b.baseY + Math.sin(t) * b.amp + Math.sin(t * 2.7 + 1.4) * 0.012;
      b.node.rotation.z = Math.sin(t * 0.9) * 0.022;
      b.node.rotation.x = Math.cos(t * 0.63 + 0.7) * 0.015;
      b.node.rotation.y += Math.sin(t * 0.21) * 0.0004;
    }
  };

  return {
    group,
    update,
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
      for (const m of materials) m.dispose();
      group.clear();
    },
  };
}

