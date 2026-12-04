/**
 * Beach detail: the wet sand at the tide line, the seaweed wrack, pebbles and shells,
 * dense dune grass, tide pools and two half-buried human traces. All instanced or
 * merged so the whole layer costs a handful of draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config';
import { mulberry32 } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';
import { isCity } from './cityplan';

export function buildBeachDetail(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = mulberry32(Math.floor(ctx.rng() * 1e9));
  const group = new THREE.Group();
  group.name = 'beachdetail';
  const disposables: Array<{ dispose(): void }> = [];

  const ground = (x: number, z: number) => hf.heightAt(x, z);

  /** March down the beach to find where the sand meets the water at this x. */
  const waterline = (x: number): number => {
    for (let z = 176; z > 80; z -= 1) {
      if (hf.heightAt(x, z) <= 0.12) return z;
    }
    return Number.NaN;
  };

  /* --------------------------------------------------------- wet sand band */
  {
    const halfWidth = 8.5;
    const positions: number[] = [];
    const indices: number[] = [];
    const xs: number[] = [];
    for (let x = -230; x <= 230; x += 3) {
      const zLine = waterline(x);
      if (!Number.isFinite(zLine)) continue;
      xs.push(x);
      const zSea = zLine + 1.5;
      const zLand = zLine - halfWidth;
      const ySea = Math.max(ground(x, zSea), -0.5) + 0.015;
      const yLand = Math.max(ground(x, zLand), -0.5) + 0.02;
      positions.push(x, ySea, zSea, x, yLand, zLand);
    }
    for (let i = 0; i < xs.length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: PALETTE.sandWet,
      roughness: 0.16,
      metalness: 0.04,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      envMapIntensity: 1.4,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    group.add(mesh);
    disposables.push(geo, mat);
  }

  /* ------------------------------------------------------------- wrack line */
  {
    const strands: THREE.BufferGeometry[] = [];
    const segs = 5;
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 4; i++) {
        const q = i / 4;
        pts.push(
          new THREE.Vector3(
            (q - 0.5) * 0.9,
            Math.sin(q * 5 + s) * 0.02,
            (q - 0.5) * 0.22 + Math.sin(q * 9 + s * 2) * 0.06,
          ),
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      strands.push(new THREE.TubeGeometry(curve, 6, 0.008 + (s % 3) * 0.004, 3, false));
    }
    const geo = mergeGeometries(strands);
    strands.forEach((g) => g.dispose());
    const mat = new THREE.MeshStandardMaterial({
      color: 0x4a4a2a,
      roughness: 0.92,
      metalness: 0,
    });
    const count = 170;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.name = 'wrack';
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let placed = 0;
    let guard = 0;
    while (placed < count && guard < count * 40) {
      guard++;
      const x = -220 + rng() * 440;
      const zLine = waterline(x);
      if (!Number.isFinite(zLine)) continue;
      const z = zLine - 6.5 - rng() * 6;
      if (isCity(x, z)) continue;
      const y = ground(x, z);
      if (y < 0.2 || y > 1.6) continue;
      dummy.position.set(x, y + 0.015, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, (rng() - 0.5) * 0.2);
      dummy.scale.setScalar(0.6 + rng() * 1.1);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      tint.setHSL(0.17 + rng() * 0.06, 0.24 + rng() * 0.15, 0.16 + rng() * 0.12);
      mesh.setColorAt(placed, tint);
      placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    group.add(mesh);
    disposables.push(geo, mat);
  }

  /* --------------------------------------------------------- pebbles + shells */
  {
    const pebble = new THREE.DodecahedronGeometry(0.055, 0);
    pebble.scale(1, 0.55, 0.8);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: false,
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
    });
    const count = 460;
    const mesh = new THREE.InstancedMesh(pebble, mat, count);
    mesh.name = 'pebbles';
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let placed = 0;
    let guard = 0;
    while (placed < count && guard < count * 30) {
      guard++;
      const x = -220 + rng() * 440;
      const zLine = waterline(x);
      if (!Number.isFinite(zLine)) continue;
      const z = zLine - 4 - rng() * 12;
      if (isCity(x, z)) continue;
      const y = ground(x, z);
      if (y < 0.12 || y > 2.0) continue;
      const s = 0.4 + rng() * 1.6;
      dummy.position.set(x, y + 0.01, z);
      dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      dummy.scale.set(s, s * 0.7, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      const shell = rng() < 0.22;
      if (shell) tint.setHSL(0.09, 0.16, 0.78 + rng() * 0.14);
      else tint.setHSL(0.08 + rng() * 0.05, 0.1 + rng() * 0.12, 0.3 + rng() * 0.28);
      mesh.setColorAt(placed, tint);
      placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    disposables.push(pebble, mat);
  }

  /* ------------------------------------------------------------- dune grass */
  {
    const blades: THREE.BufferGeometry[] = [];
    for (let b = 0; b < 7; b++) {
      const h = 0.32 + (b % 3) * 0.1;
      const blade = new THREE.BufferGeometry();
      const w = 0.018;
      const a = (b / 7) * Math.PI * 2;
      const lean = 0.18 + (b % 2) * 0.12;
      const pos = new Float32Array([
        -w, 0, 0,
        w, 0, 0,
        Math.cos(a) * lean * h, h, Math.sin(a) * lean * h,
      ]);
      blade.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      blade.setIndex([0, 1, 2]);
      blade.computeVertexNormals();
      blades.push(blade);
    }
    const geo = mergeGeometries(blades);
    blades.forEach((g) => g.dispose());
    const mat = new THREE.MeshStandardMaterial({
      color: 0xa9a068,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    const count = 620;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.name = 'dunegrass';
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let placed = 0;
    let guard = 0;
    while (placed < count && guard < count * 30) {
      guard++;
      const x = -210 + rng() * 420;
      const zLine = waterline(x);
      if (!Number.isFinite(zLine)) continue;
      const z = zLine - 9 - rng() * 16;
      if (isCity(x, z)) continue;
      const y = ground(x, z);
      if (y < 0.8 || y > 3.4) continue;
      if (hf.slopeAt(x, z) > 0.3) continue;
      const s = 0.7 + rng() * 0.9;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(s, s * (0.8 + rng() * 0.5), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      tint.setHSL(0.16 + rng() * 0.05, 0.22 + rng() * 0.18, 0.42 + rng() * 0.16);
      mesh.setColorAt(placed, tint);
      placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    disposables.push(geo, mat);
  }

  /* -------------------------------------------------------------- tide pools */
  {
    const stoneGeo = new THREE.DodecahedronGeometry(0.22, 0);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: PALETTE.rockMid,
      roughness: 0.9,
      flatShading: true,
    });
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x1e6f74,
      roughness: 0.06,
      metalness: 0.1,
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 1.6,
    });
    const pools: Array<[number, number]> = [];
    for (let i = 0; i < 3; i++) {
      for (let tries = 0; tries < 40; tries++) {
        const side = i === 1 ? -1 : 1;
        const x = side * (120 + rng() * 70);
        const zLine = waterline(x);
        if (!Number.isFinite(zLine)) continue;
        const z = zLine - 3 - rng() * 4;
        const y = ground(x, z);
        if (y < 0.1 || y > 0.9) continue;
        pools.push([x, z]);
        break;
      }
    }
    for (const [x, z] of pools) {
      const y = ground(x, z);
      const r = 1.1 + rng() * 0.8;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 20), waterMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(x, y + 0.035, z);
      group.add(disc);
      disposables.push(disc.geometry);

      for (let s = 0; s < 14; s++) {
        const a = (s / 14) * Math.PI * 2 + rng() * 0.2;
        const stone = new THREE.Mesh(stoneGeo, stoneMat);
        const sx = x + Math.cos(a) * (r + 0.1);
        const sz = z + Math.sin(a) * (r + 0.1);
        stone.position.set(sx, ground(sx, sz) + 0.02, sz);
        stone.scale.set(0.7 + rng() * 0.7, 0.5 + rng() * 0.5, 0.7 + rng() * 0.6);
        stone.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        stone.castShadow = true;
        group.add(stone);
      }
    }
    disposables.push(stoneGeo, stoneMat, waterMat);
  }

  /* --------------------------------------------------------- half-buried boat */
  {
    const parts: THREE.BufferGeometry[] = [];
    const hull = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    hull.scale(2.4, 0.62, 0.72);
    hull.rotateX(Math.PI);
    parts.push(hull);
    const rim = new THREE.TorusGeometry(1, 0.045, 5, 22);
    rim.scale(2.4, 0.72, 1);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, 0.08, 0);
    parts.push(rim);
    const seat = new THREE.BoxGeometry(0.32, 0.05, 1.1);
    seat.translate(0, 0.12, 0);
    parts.push(seat);
    const seat2 = seat.clone();
    seat2.translate(0.9, 0, 0);
    parts.push(seat2);
    const boatGeo = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    const boatMat = new THREE.MeshStandardMaterial({
      color: 0x9a8a70,
      roughness: 0.88,
    });

    let bx = -74;
    let bz = 128;
    for (let tries = 0; tries < 50; tries++) {
      const x = -110 + rng() * 60;
      const zLine = waterline(x);
      if (!Number.isFinite(zLine)) continue;
      const z = zLine - 6 - rng() * 8;
      const y = ground(x, z);
      if (y < 0.6 || y > 1.8) continue;
      bx = x;
      bz = z;
      break;
    }
    const boat = new THREE.Mesh(boatGeo, boatMat);
    boat.position.set(bx, ground(bx, bz) + 0.12, bz);
    boat.rotation.set(0.24, rng() * Math.PI, 0.1);
    boat.castShadow = true;
    boat.receiveShadow = true;
    group.add(boat);
    ctx.colliders.push({ x: bx, z: bz, r: 2.1, h: 0.9 });
    disposables.push(boatGeo, boatMat);

    // an oar lying beside it
    const oar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.034, 2.1, 6),
      new THREE.MeshStandardMaterial({ color: 0xb0a086, roughness: 0.85 }),
    );
    oar.position.set(bx + 1.6, ground(bx + 1.6, bz + 0.8) + 0.05, bz + 0.8);
    oar.rotation.set(Math.PI / 2, 0, 0.6);
    oar.castShadow = true;
    group.add(oar);
    disposables.push(oar.geometry, oar.material as THREE.Material);
  }

  /* ------------------------------------------------------------ driftwood arch */
  {
    const pts = [
      new THREE.Vector3(-1.6, 0, 0),
      new THREE.Vector3(-0.9, 0.75, 0.12),
      new THREE.Vector3(-0.1, 1.15, -0.08),
      new THREE.Vector3(0.7, 0.86, 0.1),
      new THREE.Vector3(1.5, 0.08, 0.02),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 16, 0.11, 6, false);
    const mat = new THREE.MeshStandardMaterial({ color: 0xa89678, roughness: 0.92 });
    let ax = 52;
    let az = 132;
    for (let tries = 0; tries < 40; tries++) {
      const x = 20 + rng() * 90;
      const zLine = waterline(x);
      if (!Number.isFinite(zLine)) continue;
      const z = zLine - 4 - rng() * 8;
      const y = ground(x, z);
      if (y < 0.3 || y > 1.4) continue;
      ax = x;
      az = z;
      break;
    }
    const arch = new THREE.Mesh(geo, mat);
    arch.position.set(ax, ground(ax, az), az);
    arch.rotation.y = rng() * Math.PI;
    arch.castShadow = true;
    group.add(arch);
    ctx.colliders.push({ x: ax, z: az, r: 1.2, h: 1.2 });
    disposables.push(geo, mat);

    const branchPts = [
      new THREE.Vector3(0.2, 1.1, 0),
      new THREE.Vector3(0.55, 1.45, 0.1),
      new THREE.Vector3(0.95, 1.5, 0.2),
    ];
    const branchGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(branchPts), 8, 0.05, 5, false);
    const branch = new THREE.Mesh(branchGeo, mat);
    branch.position.copy(arch.position);
    branch.rotation.y = arch.rotation.y;
    branch.castShadow = true;
    group.add(branch);
    disposables.push(branchGeo);
  }

  return {
    group,
    dispose() {
      for (const d of disposables) d.dispose();
      group.clear();
    },
  };
}
