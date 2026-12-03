/**
 * The walker: a stylised Hawaiian surfer built from primitives, rigged with plain
 * groups, and animated procedurally. No external assets, no keyframes — the walk,
 * run, wade and jump cycles are all driven from speed and terrain.
 */
import * as THREE from 'three';
import type { AnimState, CharacterRig } from './types';

const SKIN = 0xc98a63;
const SKIN_SHADE = 0xa96f4d;
const HAIR = 0x2a1a12;
const SHIRT = 0xf6f1e5;
const SHORTS = 0x1d6f68;
const CORD = 0xe3d3b4;

export function buildCharacter(): CharacterRig {
  const root = new THREE.Group();
  root.name = 'player';

  const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.68, metalness: 0 });
  const skinShade = new THREE.MeshStandardMaterial({
    color: SKIN_SHADE,
    roughness: 0.72,
    metalness: 0,
  });
  const hairMat = new THREE.MeshStandardMaterial({ color: HAIR, roughness: 0.58 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: SHIRT, roughness: 0.92 });
  const shortMat = new THREE.MeshStandardMaterial({ color: SHORTS, roughness: 0.8 });
  const cordMat = new THREE.MeshStandardMaterial({ color: CORD, roughness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1d1712, roughness: 0.4 });

  /* ------------------------------------------------------------------ rig */
  const body = new THREE.Group();
  body.position.y = 0;
  root.add(body);

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  body.add(hips);

  const pelvis = mesh(new THREE.SphereGeometry(0.17, 18, 12), skin);
  pelvis.scale.set(1.05, 0.78, 0.72);
  hips.add(pelvis);

  const shorts = mesh(new THREE.CapsuleGeometry(0.185, 0.16, 6, 16), shortMat);
  shorts.scale.set(1.05, 0.9, 0.8);
  shorts.position.y = -0.055;
  hips.add(shorts);

  const torso = new THREE.Group();
  torso.position.y = 0.16;
  hips.add(torso);

  const belly = mesh(new THREE.CapsuleGeometry(0.155, 0.2, 8, 18), shirtMat);
  belly.scale.set(1.02, 1, 0.72);
  belly.position.y = 0.12;
  torso.add(belly);

  const chest = mesh(new THREE.CapsuleGeometry(0.185, 0.2, 8, 18), shirtMat);
  chest.scale.set(1.12, 1, 0.72);
  chest.position.y = 0.33;
  torso.add(chest);

  const hem = mesh(new THREE.TorusGeometry(0.16, 0.013, 6, 20), shirtMat);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.02;
  hem.scale.set(1.05, 1, 0.78);
  torso.add(hem);

  const neck = mesh(new THREE.CylinderGeometry(0.056, 0.062, 0.12, 12), skin);
  neck.position.y = 0.47;
  torso.add(neck);

  const necklace = mesh(new THREE.TorusGeometry(0.078, 0.008, 5, 18), cordMat);
  necklace.rotation.x = Math.PI / 2 - 0.22;
  necklace.position.set(0, 0.44, 0.015);
  torso.add(necklace);

  const head = new THREE.Group();
  head.position.y = 0.56;
  torso.add(head);

  const skull = mesh(new THREE.SphereGeometry(0.115, 22, 18), skin);
  skull.scale.set(0.94, 1.05, 0.98);
  head.add(skull);

  const jaw = mesh(new THREE.SphereGeometry(0.085, 16, 12), skin);
  jaw.scale.set(0.92, 0.8, 0.9);
  jaw.position.set(0, -0.045, 0.03);
  head.add(jaw);

  const nose = mesh(new THREE.ConeGeometry(0.02, 0.05, 7), skinShade);
  nose.rotation.x = Math.PI / 2.2;
  nose.position.set(0, -0.005, 0.108);
  head.add(nose);

  for (const side of [-1, 1]) {
    const eye = mesh(new THREE.SphereGeometry(0.0125, 8, 6), darkMat);
    eye.position.set(side * 0.041, 0.014, 0.097);
    head.add(eye);
    const brow = mesh(new THREE.BoxGeometry(0.052, 0.009, 0.012), hairMat);
    brow.position.set(side * 0.043, 0.042, 0.096);
    brow.rotation.z = side * 0.12;
    head.add(brow);
  }

  // tousled hair: a cap plus swept strands
  const hairCap = mesh(new THREE.SphereGeometry(0.121, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
  hairCap.scale.set(1.02, 1.08, 1.03);
  hairCap.position.y = 0.018;
  head.add(hairCap);
  for (let i = 0; i < 7; i++) {
    const strand = mesh(new THREE.ConeGeometry(0.022, 0.09 + Math.random() * 0.05, 5), hairMat);
    const a = -1.1 + (i / 6) * 2.2;
    strand.position.set(Math.sin(a) * 0.09, 0.075 + Math.random() * 0.02, -0.02 + Math.cos(a) * 0.05);
    strand.rotation.set(-0.6 + Math.random() * 0.4, a, Math.sin(a) * 0.4);
    head.add(strand);
  }

  /* ------------------------------------------------------------------ arms */
  interface Arm {
    shoulder: THREE.Group;
    elbow: THREE.Group;
    baseZ: number;
  }
  const arms: Arm[] = [];

  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.225, 0.4, 0);
    torso.add(shoulder);

    const deltoid = mesh(new THREE.SphereGeometry(0.072, 14, 10), skin);
    deltoid.scale.set(1, 1.05, 0.95);
    shoulder.add(deltoid);

    const upper = mesh(new THREE.CapsuleGeometry(0.052, 0.19, 5, 12), skin);
    upper.position.y = -0.145;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);

    const fore = mesh(new THREE.CapsuleGeometry(0.044, 0.175, 5, 12), skin);
    fore.position.y = -0.115;
    elbow.add(fore);

    const hand = mesh(new THREE.SphereGeometry(0.048, 10, 8), skin);
    hand.scale.set(0.85, 1.1, 0.7);
    hand.position.y = -0.235;
    elbow.add(hand);

    const band = mesh(new THREE.TorusGeometry(0.05, 0.008, 4, 12), cordMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = -0.2;
    elbow.add(band);

    arms.push({ shoulder, elbow, baseZ: side * 0.09 });
    shoulder.rotation.z = side * 0.1;
  }

  /* ------------------------------------------------------------------ legs */
  interface Leg {
    hip: THREE.Group;
    knee: THREE.Group;
    ankle: THREE.Group;
    side: number;
  }
  const legs: Leg[] = [];

  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.03, 0);
    hips.add(hip);

    const thighMesh = mesh(new THREE.CapsuleGeometry(0.082, 0.26, 5, 12), skin);
    thighMesh.position.y = -0.185;
    hip.add(thighMesh);

    const shortLeg = mesh(new THREE.CapsuleGeometry(0.095, 0.12, 5, 12), shortMat);
    shortLeg.position.y = -0.05;
    shortLeg.scale.set(1, 1, 0.95);
    hip.add(shortLeg);

    const knee = new THREE.Group();
    knee.position.y = -0.37;
    hip.add(knee);

    const shin = mesh(new THREE.CapsuleGeometry(0.062, 0.26, 5, 12), skin);
    shin.position.y = -0.16;
    knee.add(shin);

    const ankle = new THREE.Group();
    ankle.position.y = -0.33;
    knee.add(ankle);

    const foot = mesh(new THREE.CapsuleGeometry(0.055, 0.14, 5, 10), skinShade);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(0, -0.02, 0.055);
    foot.scale.set(1.15, 1, 0.72);
    ankle.add(foot);

    const anklet = mesh(new THREE.TorusGeometry(0.062, 0.007, 4, 12), cordMat);
    anklet.rotation.x = Math.PI / 2;
    anklet.position.y = 0.01;
    ankle.add(anklet);

    legs.push({ hip, knee, ankle, side });
  }

  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });

  // soft contact shadow so the feet never look detached from the sand
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.9),
    new THREE.MeshBasicMaterial({
      map: makeBlob(),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      color: 0x2a1d12,
    }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  blob.renderOrder = 3;
  root.add(blob);

  /* ---------------------------------------------------------------- animation */
  let phase = 0;
  let idleTime = 0;
  let lean = 0;
  let bob = 0;

  const rig: CharacterRig = {
    root,
    head,
    update(dt: number, s: AnimState) {
      idleTime += dt;
      const runAmount = THREE.MathUtils.clamp((s.speed - 1.4) / 3.6, 0, 1);
      const moveAmount = THREE.MathUtils.clamp(s.speed / 2.0, 0, 1);
      const wade = THREE.MathUtils.clamp(s.wade, 0, 1);
      const cycleRate = (2.0 + s.speed * 1.05) * (1 - wade * 0.35);

      phase += dt * cycleRate * (moveAmount > 0.05 ? 1 : 0);
      if (moveAmount <= 0.05) phase += dt * 0.25;

      const amp = 0.42 + runAmount * 0.45;
      const stride = Math.sin(phase);
      const strideB = Math.sin(phase + Math.PI);

      // legs
      legs.forEach((leg, i) => {
        const p = i === 0 ? stride : strideB;
        const swing = s.grounded ? p * amp * moveAmount : 0.45;
        const kneeBend = s.grounded
          ? Math.max(0, -(i === 0 ? Math.sin(phase - 0.55) : Math.sin(phase + Math.PI - 0.55))) *
            (0.55 + runAmount * 0.7) *
            moveAmount
          : 1.05;

        leg.hip.rotation.x = THREE.MathUtils.damp(
          leg.hip.rotation.x,
          swing + (s.grounded ? 0 : -0.35),
          14,
          dt,
        );
        leg.knee.rotation.x = THREE.MathUtils.damp(leg.knee.rotation.x, kneeBend, 16, dt);
        leg.ankle.rotation.x = THREE.MathUtils.damp(
          leg.ankle.rotation.x,
          -(leg.hip.rotation.x + leg.knee.rotation.x) * 0.55,
          14,
          dt,
        );
      });

      // arms counter-swing
      arms.forEach((arm, i) => {
        const p = i === 0 ? strideB : stride;
        const swing = s.grounded ? p * (0.55 + runAmount * 0.5) * moveAmount : -0.9;
        arm.shoulder.rotation.x = THREE.MathUtils.damp(arm.shoulder.rotation.x, swing, 12, dt);
        arm.shoulder.rotation.z = THREE.MathUtils.damp(
          arm.shoulder.rotation.z,
          arm.baseZ + wade * 0.35 + runAmount * 0.05,
          8,
          dt,
        );
        arm.elbow.rotation.x = THREE.MathUtils.damp(
          arm.elbow.rotation.x,
          -(0.18 + runAmount * 0.65 + Math.max(0, swing) * 0.4) * moveAmount - 0.05,
          10,
          dt,
        );
      });

      // torso lean and counter-rotation
      const targetLean = -(runAmount * 0.17 + moveAmount * 0.04) - wade * 0.08;
      lean = THREE.MathUtils.damp(lean, targetLean, 6, dt);
      torso.rotation.x = lean;
      torso.rotation.y = Math.sin(phase) * 0.13 * moveAmount * (1 - wade * 0.4);
      torso.rotation.z = THREE.MathUtils.damp(
        torso.rotation.z,
        -s.turnRate * 0.045,
        6,
        dt,
      );

      // head stays level and looks around a little
      head.rotation.y = THREE.MathUtils.damp(head.rotation.y, s.turnRate * 0.3, 4, dt);
      head.rotation.x = THREE.MathUtils.damp(head.rotation.x, -lean * 0.65, 5, dt);
      head.rotation.z = THREE.MathUtils.damp(head.rotation.z, s.turnRate * 0.06, 4, dt);

      // vertical bob + breathing
      const stepBob = s.grounded
        ? Math.abs(Math.sin(phase * 2)) * (0.022 + runAmount * 0.03) * moveAmount
        : 0;
      const breathe = Math.sin(idleTime * 1.55) * 0.006 * (1 - moveAmount);
      bob = THREE.MathUtils.damp(bob, stepBob, 18, dt);
      hips.position.y = 0.92 + bob + breathe;
      chest.scale.set(1.12 + breathe * 2.2, 1, 0.72 + breathe * 1.4);

      // slight hip sway
      hips.rotation.z = THREE.MathUtils.damp(
        hips.rotation.z,
        Math.sin(phase) * 0.035 * moveAmount,
        10,
        dt,
      );

      // wading lifts the whole body
      body.position.y = -wade * 0.06;
    },
    setVisible(v: boolean) {
      root.visible = v;
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
    },
  };

  return rig;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(geo, mat);
}

function makeBlob(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
