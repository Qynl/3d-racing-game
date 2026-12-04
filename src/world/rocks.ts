/**
 * Volcanic stone: weathered basalt boulders clustered on the headlands, in the
 * shallows and along the tide line. Displaced icosahedra, vertex coloured.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Noise, mulberry32, clamp } from '../engine/noise';
import { PALETTE } from '../config';
import type { WorldContext, WorldModule } from './types';
import { isCity } from './cityplan';

export function buildRocks(ctx: WorldContext): WorldModule {
  const { heightfield: hf, quality } = ctx;
  const rng = mulberry32(Math.floor(ctx.rng() * 1e8));
  const noise = new Noise(881);
  const group = new THREE.Group();
  group.name = 'rocks';

  const variants: THREE.BufferGeometry[] = [];
  const variantCount = 7;
  for (let i = 0; i < variantCount; i++) variants.push(makeBoulder(rng, noise, i));

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.55,
  });

  const buckets: number[][] = Array.from({ length: variantCount }, () => []);

  const wanted = quality.rocks;
  const placed: Array<{ x: number; z: number; r: number }> = [];
  let guard = 0;

  while (placed.length < wanted && guard < wanted * 40) {
    guard++;
    const x = (rng() * 2 - 1) * 315;
    const z = (rng() * 2 - 1) * 305;
    if (Math.hypot(x, z - 150) < 18) continue;
    // No boulders in the streets, courtyards or parks — the city dresses itself.
    if (isCity(x, z)) continue;

    const h = hf.heightAt(x, z);
    const slope = hf.slopeAt(x, z);
    const shoreline = h > -1.4 && h < 2.6;
    const steep = slope > 0.3 && h > 2;
    if (!shoreline && !steep && rng() > 0.16) continue;

    // Shoreline stones gather in clusters; cliff stones sit at the toe of the slope.
    const scale = shoreline ? 0.35 + Math.pow(rng(), 2.4) * 2.6 : 0.5 + Math.pow(rng(), 2) * 3.4;
    if (scale < 0.55 && rng() < 0.45) continue;

    let clash = false;
    for (const p of placed) {
      if (Math.hypot(p.x - x, p.z - z) < (p.r + scale) * 0.85) {
        clash = true;
        break;
      }
    }
    if (clash) continue;

    placed.push({ x, z, r: scale });
    buckets[(rng() * variantCount) | 0].push(placed.length - 1);
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const tint = new THREE.Color();
  const normal = new THREE.Vector3();

  for (let v = 0; v < variantCount; v++) {
    const indices = buckets[v];
    if (!indices.length) continue;
    const mesh = new THREE.InstancedMesh(variants[v], material, indices.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `rocks-${v}`;

    indices.forEach((pi, i) => {
      const p = placed[pi];
      const h = hf.heightAt(p.x, p.z);
      hf.normalAt(p.x, p.z, normal);
      e.set(
        Math.atan2(normal.z, 1) * 0.5 + (rng() - 0.5) * 0.3,
        rng() * Math.PI * 2,
        -Math.atan2(normal.x, 1) * 0.5 + (rng() - 0.5) * 0.3,
      );
      q.setFromEuler(e);
      const sx = p.r * (0.8 + rng() * 0.5);
      const sy = p.r * (0.55 + rng() * 0.5);
      const sz = p.r * (0.8 + rng() * 0.5);
      scl.set(sx, sy, sz);
      pos.set(p.x, h - sy * 0.32, p.z);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);

      const t = 0.84 + rng() * 0.3;
      tint.setRGB(t, t * 0.97, t * 0.93);
      mesh.setColorAt(i, tint);

      if (p.r > 0.75) {
        ctx.colliders.push({ x: p.x, z: p.z, r: p.r * 0.85, h: p.r });
      }
    });

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  // ---- sea stacks: a few big offshore teeth for the horizon
  const stackCount = 4;
  for (let i = 0; i < stackCount; i++) {
    const angle = -1.9 + i * 0.42 + rng() * 0.2;
    const dist = 330 + rng() * 130;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const geo = makeBoulder(rng, noise, 3, 1.15);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
      envMapIntensity: 0.5,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, -2, z);
    mesh.scale.set(9 + rng() * 7, 10 + rng() * 12, 9 + rng() * 6);
    mesh.rotation.y = rng() * Math.PI * 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return {
    group,
    dispose() {
      for (const v of variants) v.dispose();
      material.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material !== material) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    },
  };
}

/** A chunky, chipped boulder with basalt colouring. */
function makeBoulder(rng: () => number, noise: Noise, variant: number, detailScale = 1): THREE.BufferGeometry {
  const detail = Math.max(1, Math.round((variant < 2 ? 3 : 2) * detailScale));
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const seedX = rng() * 40;
  const seedY = rng() * 40;

  // Squash the base so stones sit in the sand convincingly.
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const len = v.length();
    const n1 = noise.fbm(v.x * 1.5 + seedX, v.z * 1.5 + seedY, 4);
    const n2 = noise.fbm(v.y * 3.2 - seedY, v.x * 3.2 + seedX, 3);
    const n3 = noise.ridged(v.x * 4.5 + 9, v.z * 4.5 - 3, 3);
    const displace = 1 + n1 * 0.34 + n2 * 0.12 - n3 * 0.1;
    v.multiplyScalar(displace * (len > 0 ? 1 : 1));

    // flatten the underside and rough the top
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.35;
    v.y *= 0.82;
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  const normals = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const dark = new THREE.Color(PALETTE.rockDark);
  const mid = new THREE.Color(PALETTE.rockMid);
  const light = new THREE.Color(PALETTE.rockLight);
  const warm = new THREE.Color(PALETTE.rockWarm);
  const moss = new THREE.Color(0x4d6b38);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = new THREE.Vector3().fromBufferAttribute(normals, i);
    const up = clamp(n.y, 0, 1);
    const grain = noise.fbm(v.x * 5 + 2, v.z * 5 - 4, 3) * 0.5 + 0.5;
    const strata = noise.fbm(v.x * 9, v.y * 14, 2) * 0.5 + 0.5;

    c.copy(dark).lerp(mid, grain * 0.75 + up * 0.25);
    c.lerp(light, Math.pow(up, 2.2) * 0.55 * grain);
    c.lerp(warm, strata * 0.22);
    // a touch of algae where the stone faces up, low down
    const algae = up * clamp(1 - (v.y + 0.2) * 1.4, 0, 1) * 0.5;
    c.lerp(moss, algae * 0.55);

    // crevice darkening
    const crease = Math.pow(1 - up, 2) * 0.35;
    c.multiplyScalar(1 - crease);

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function rocksDebug() {
  return mergeGeometries([]);
}
