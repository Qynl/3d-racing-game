/**
 * Distant geography: layered volcanic islands, sea stacks and a sailboat, painted
 * toward the haze colour so the horizon has depth instead of ending at the water.
 */
import * as THREE from 'three';
import { mulberry32 } from '../engine/noise';
import { PALETTE } from '../config';
import type { WorldContext, WorldModule } from './types';

export function buildBackdrop(ctx: WorldContext): WorldModule {
  const rng = mulberry32(Math.floor(ctx.rng() * 1e8));
  const group = new THREE.Group();
  group.name = 'backdrop';

  const haze = new THREE.Color(PALETTE.haze);

  const islands = [
    { dist: 1650, angle: -0.62, width: 1900, height: 190, fade: 0.34 },
    { dist: 2350, angle: 0.24, width: 2400, height: 150, fade: 0.5 },
    { dist: 3100, angle: 1.35, width: 2900, height: 120, fade: 0.64 },
    { dist: 1300, angle: 2.45, width: 1500, height: 130, fade: 0.26 },
  ];

  for (const spec of islands) {
    const geo = makeRidgeStrip(rng, spec.width, spec.height);
    const color = new THREE.Color(0x5b7f7a).lerp(haze, spec.fade);
    const mat = new THREE.MeshBasicMaterial({
      color,
      fog: false,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const x = Math.cos(spec.angle) * spec.dist;
    const z = Math.sin(spec.angle) * spec.dist;
    mesh.position.set(x, -6, z);
    mesh.lookAt(0, -6, 0);
    mesh.renderOrder = -900;
    group.add(mesh);
  }

  // ---- sea stacks closer in, with a dusting of green
  for (let i = 0; i < 3; i++) {
    const angle = 2.1 + i * 0.35 + rng() * 0.2;
    const dist = 460 + rng() * 220;
    const h = 26 + rng() * 30;
    const geo = new THREE.CylinderGeometry(4 + rng() * 4, 16 + rng() * 12, h, 7, 3);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v);
      const z = pos.getZ(v);
      const y = pos.getY(v);
      const wob = Math.sin(x * 0.8 + y * 0.4) * 2 + Math.cos(z * 0.9 - y * 0.3) * 2;
      pos.setX(v, x + wob * 0.4);
      pos.setZ(v, z + wob * 0.3);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x4d4a42).lerp(haze, 0.3),
      roughness: 0.95,
      metalness: 0,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(Math.cos(angle) * dist, h / 2 - 8, Math.sin(angle) * dist);
    mesh.castShadow = true;
    group.add(mesh);

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(12 + rng() * 8, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: 0x4a6b40, roughness: 0.9, flatShading: true }),
    );
    cap.position.copy(mesh.position);
    cap.position.y += h / 2 - 4;
    cap.scale.set(1, 0.35, 1);
    group.add(cap);
  }

  // ---- sailboat
  const boat = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.CapsuleGeometry(1.5, 6, 4, 10),
    new THREE.MeshStandardMaterial({ color: 0xf1e8d8, roughness: 0.5 }),
  );
  hull.rotation.z = Math.PI / 2;
  hull.scale.set(1, 1, 0.55);
  boat.add(hull);

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 11, 5),
    new THREE.MeshStandardMaterial({ color: 0xdcd2c0, roughness: 0.5 }),
  );
  mast.position.set(0.5, 5.5, 0);
  boat.add(mast);

  const sailShape = new THREE.BufferGeometry();
  sailShape.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0.6, 1.2, 0, 0.6, 10.6, 0, 4.6, 1.4, 0], 3),
  );
  sailShape.computeVertexNormals();
  const sail = new THREE.Mesh(
    sailShape,
    new THREE.MeshStandardMaterial({
      color: 0xfff6e6,
      roughness: 0.85,
      side: THREE.DoubleSide,
      emissive: 0x2a2015,
      emissiveIntensity: 0.12,
    }),
  );
  boat.add(sail);
  boat.position.set(Math.cos(0.9) * 760, 0.4, Math.sin(0.9) * 760);
  boat.scale.setScalar(2.6);
  group.add(boat);

  // ---- a slow reef line on the water
  const reef = new THREE.Group();
  const reefMat = new THREE.MeshBasicMaterial({
    color: 0xf4fbfa,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    fog: false,
  });
  for (let i = 0; i < 26; i++) {
    const a = -2.3 + (i / 26) * 1.9;
    const d = 520 + rng() * 380;
    const geo = new THREE.PlaneGeometry(30 + rng() * 60, 2 + rng() * 3);
    const m = new THREE.Mesh(geo, reefMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = a;
    m.position.set(Math.cos(a) * d, 0.16, Math.sin(a) * d);
    reef.add(m);
  }
  group.add(reef);

  return {
    group,
    update(_dt, elapsed) {
      boat.position.y = 0.4 + Math.sin(elapsed * 0.9) * 0.22;
      boat.rotation.z = Math.sin(elapsed * 0.7) * 0.02;
      boat.rotation.y = Math.sin(elapsed * 0.05) * 0.1;
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    },
  };
}

/** A jagged ridge silhouette strip for a distant island. */
function makeRidgeStrip(rng: () => number, width: number, height: number): THREE.BufferGeometry {
  const segs = 48;
  const positions: number[] = [];
  const indices: number[] = [];
  const peaks: number[] = [];

  let base = 0.35 + rng() * 0.3;
  for (let i = 0; i <= segs; i++) {
    base += (rng() - 0.5) * 0.16;
    base = Math.max(0.12, Math.min(1, base));
    const envelope = Math.sin((i / segs) * Math.PI) ** 1.6;
    peaks.push(envelope * base);
  }

  for (let i = 0; i <= segs; i++) {
    const x = (i / segs - 0.5) * width;
    const y = peaks[i] * height;
    positions.push(x, -30, 0, x, y, 0);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
