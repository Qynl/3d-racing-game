/**
 * Human traces, sparse and weathered: driftwood, a surfboard, an outrigger canoe,
 * a fire ring, coconuts and shells. Enough story that the beach feels lived on.
 */
import * as THREE from 'three';
import { mulberry32 } from '../engine/noise';
import { PALETTE } from '../config';
import type { WorldContext, WorldModule } from './types';
import { isCity } from './cityplan';

export function buildProps(ctx: WorldContext): WorldModule {
  const { heightfield: hf } = ctx;
  const rng = mulberry32(Math.floor(ctx.rng() * 1e8));
  const group = new THREE.Group();
  group.name = 'props';

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9d8b72, roughness: 0.94 });
  const paleWood = new THREE.MeshStandardMaterial({ color: 0xb9a487, roughness: 0.9 });
  const darkWood = new THREE.MeshStandardMaterial({ color: PALETTE.timber, roughness: 0.85 });
  const charcoal = new THREE.MeshStandardMaterial({ color: 0x2b2521, roughness: 1 });

  const put = (obj: THREE.Object3D, x: number, z: number, yOff = 0) => {
    const h = hf.heightAt(x, z);
    obj.position.set(x, h + yOff, z);
    const n = hf.normalAt(x, z);
    obj.rotation.z += -n.x * 0.35;
    obj.rotation.x += n.z * 0.35;
    group.add(obj);
    return obj;
  };

  /* ------------------------------------------------------------- driftwood */
  for (let i = 0; i < 7; i++) {
    const log = new THREE.Group();
    const len = 1.4 + rng() * 2.8;
    const radius = 0.09 + rng() * 0.14;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.6, radius, len, 7), woodMat);
    trunk.rotation.z = Math.PI / 2;
    log.add(trunk);

    for (let b = 0; b < 2; b++) {
      const branch = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.22, radius * 0.42, len * 0.35, 5),
        paleWood,
      );
      branch.position.set((rng() - 0.5) * len * 0.7, 0, 0);
      branch.rotation.set((rng() - 0.5) * 1.6, 0, Math.PI / 2 + (rng() - 0.5) * 1.1);
      log.add(branch);
    }

    log.rotation.y = rng() * Math.PI;
    const angle = 1.9 + rng() * 2.4;
    const dist = 26 + rng() * 55;
    const x = Math.cos(angle) * dist;
    const z = 150 + Math.sin(angle) * dist * 0.55;
    put(log, x, z, -radius * 0.4);
  }

  /* ------------------------------------------------------------- surfboard */
  const board = new THREE.Group();
  {
    const shape = new THREE.Shape();
    const L = 2.35;
    const W = 0.31;
    shape.moveTo(0, -L / 2);
    shape.quadraticCurveTo(W, -L / 2 + 0.45, W * 0.82, 0);
    shape.quadraticCurveTo(W * 0.55, L / 2 - 0.35, 0, L / 2);
    shape.quadraticCurveTo(-W * 0.55, L / 2 - 0.35, -W * 0.82, 0);
    shape.quadraticCurveTo(-W, -L / 2 + 0.45, 0, -L / 2);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.035,
      bevelEnabled: true,
      bevelSize: 0.012,
      bevelThickness: 0.012,
      bevelSegments: 2,
      curveSegments: 12,
    });
    geo.center();
    const foam = new THREE.MeshStandardMaterial({
      color: 0xf6ecd8,
      roughness: 0.32,
      metalness: 0,
      envMapIntensity: 1.1,
    });
    const deck = new THREE.Mesh(geo, foam);
    deck.castShadow = true;
    board.add(deck);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, L * 0.82, 0.045),
      new THREE.MeshStandardMaterial({ color: 0x2f6f6a, roughness: 0.5 }),
    );
    stripe.position.z = 0.026;
    board.add(stripe);

    const leash = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.008, 4, 10, Math.PI * 1.2),
      new THREE.MeshStandardMaterial({ color: 0xd9cbb2, roughness: 0.8 }),
    );
    leash.position.set(0, -L / 2 + 0.12, 0.03);
    board.add(leash);
  }
  board.position.set(6.2, 0, 161);
  board.rotation.set(0.06, 0.5, -0.16);
  board.position.y = hf.heightAt(6.2, 161) + 0.95;
  group.add(board);
  ctx.colliders.push({ x: 6.2, z: 161, r: 0.4, h: 1.6 });

  /* ------------------------------------------------------------- outrigger canoe */
  {
    const canoe = new THREE.Group();
    const hullGeo = new THREE.CapsuleGeometry(0.42, 3.9, 6, 12);
    hullGeo.rotateZ(Math.PI / 2);
    const hull = new THREE.Mesh(hullGeo, darkWood);
    hull.scale.set(1, 0.72, 0.85);
    canoe.add(hull);

    const interior = new THREE.Mesh(hullGeo.clone(), new THREE.MeshStandardMaterial({ color: 0x4e3a28, roughness: 0.95 }));
    interior.scale.set(0.94, 0.58, 0.7);
    interior.position.y = 0.1;
    canoe.add(interior);

    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.06, 0.06), paleWood);
      rim.position.set(0, 0.24, side * 0.34);
      canoe.add(rim);
    }

    // outrigger booms and float
    const boomGeo = new THREE.CylinderGeometry(0.045, 0.045, 2.2, 5);
    for (const bx of [-0.9, 0.9]) {
      const boom = new THREE.Mesh(boomGeo, paleWood);
      boom.rotation.x = Math.PI / 2;
      boom.position.set(bx, 0.32, 1.05);
      canoe.add(boom);
    }
    const floatGeo = new THREE.CapsuleGeometry(0.16, 3.1, 4, 8);
    floatGeo.rotateZ(Math.PI / 2);
    const float = new THREE.Mesh(floatGeo, darkWood);
    float.position.set(0, 0.05, 2.05);
    canoe.add(float);

    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 1.5), paleWood);
    paddle.position.set(0.5, 0.3, 0.1);
    paddle.rotation.y = 0.4;
    canoe.add(paddle);

    canoe.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    canoe.rotation.y = -0.55;
    const x = -9.5;
    const z = 166;
    canoe.position.set(x, hf.heightAt(x, z) + 0.32, z);
    canoe.rotation.z = -hf.normalAt(x, z).x * 0.3;
    group.add(canoe);
    ctx.colliders.push({ x, z, r: 2.0, h: 0.8 });
  }

  /* ------------------------------------------------------------- fire ring */
  {
    const ring = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const stone = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.16 + rng() * 0.08, 0),
        new THREE.MeshStandardMaterial({ color: 0x6b6459, roughness: 0.95, flatShading: true }),
      );
      stone.position.set(Math.cos(a) * 0.62, 0.06, Math.sin(a) * 0.62);
      stone.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      stone.castShadow = true;
      ring.add(stone);
    }
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.85, 5), charcoal);
      log.rotation.set(Math.PI / 2, (i / 3) * Math.PI, 0.2);
      log.position.y = 0.1;
      ring.add(log);
    }
    ring.position.set(-2.5, hf.heightAt(-2.5, 156), 156);
    group.add(ring);
    ctx.colliders.push({ x: -2.5, z: 156, r: 0.85 });
  }

  /* ------------------------------------------------------------- coconuts + shells */
  const nutGeo = new THREE.SphereGeometry(0.12, 8, 6);
  const nutMat = new THREE.MeshStandardMaterial({ color: 0x5c4a2c, roughness: 0.85 });
  for (let i = 0; i < 14; i++) {
    const x = 10 + (rng() - 0.5) * 45;
    const z = 120 + (rng() - 0.5) * 45;
    if (isCity(x, z)) continue;
    if (hf.heightAt(x, z) < 0.4) continue;
    const nut = new THREE.Mesh(nutGeo, nutMat);
    nut.position.set(x, hf.heightAt(x, z) + 0.1, z);
    nut.scale.set(1, 0.85, 1);
    nut.castShadow = true;
    group.add(nut);
  }

  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xf6e7d2,
    roughness: 0.42,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 40; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 4 + rng() * 70;
    const x = Math.cos(angle) * dist;
    const z = 150 + Math.sin(angle) * dist * 0.5;
    if (isCity(x, z)) continue;
    const h = hf.heightAt(x, z);
    if (h < -0.3 || h > 2.2) continue;
    const shell = new THREE.Mesh(new THREE.ConeGeometry(0.05 + rng() * 0.04, 0.09, 5), shellMat);
    shell.position.set(x, h + 0.02, z);
    shell.rotation.set(Math.PI / 2 + (rng() - 0.5) * 0.6, rng() * 6, 0);
    group.add(shell);
  }

  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return {
    group,
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      for (const m of [woodMat, paleWood, darkWood, charcoal, nutMat, shellMat]) m.dispose();
    },
  };
}
