/**
 * The walker: a stylised Hawaiian surfer, built from lathed silhouettes and rounded
 * primitives, rigged with plain groups and animated procedurally. No external assets.
 *
 * Everything is tuned around one rule: nothing on the character may be pure white.
 * The linen top is deliberately dull (#d8cbb2) so it never blooms into a glowing blob
 * under the low sun, and every material is rough and non-metallic.
 */
import * as THREE from 'three';
import type { AnimState, CharacterRig } from './types';

const SKIN = 0xb9805a;
const SKIN_SHADE = 0xa06c4a;
const SKIN_DEEP = 0x8a5a3c;
const HAIR = 0x2a1c14;
const HAIR_LIGHT = 0x3a281c;
const SHIRT = 0xd8cbb2;
const SHIRT_SHADE = 0xc3b598;
const SHORTS = 0x1f6f68;
const SHORTS_DARK = 0x1a5a55;
const CORD = 0xe0d2b6;
const SHELL = 0xeadcc0;
const NAIL = 0xc9a183;

const HIP_Y = 0.94;
const THIGH = 0.4;
const SHIN = 0.4;

export function buildCharacter(): CharacterRig {
  const root = new THREE.Group();
  root.name = 'player';

  /* ------------------------------------------------------------- materials */
  const skinMat = new THREE.MeshStandardMaterial({
    color: SKIN,
    roughness: 0.72,
    metalness: 0,
    envMapIntensity: 0.55,
  });
  const skinShade = new THREE.MeshStandardMaterial({
    color: SKIN_SHADE,
    roughness: 0.76,
    metalness: 0,
    envMapIntensity: 0.5,
  });
  const skinDeep = new THREE.MeshStandardMaterial({
    color: SKIN_DEEP,
    roughness: 0.8,
    metalness: 0,
    envMapIntensity: 0.45,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: HAIR,
    roughness: 0.62,
    metalness: 0,
    envMapIntensity: 0.35,
  });
  const hairLight = new THREE.MeshStandardMaterial({
    color: HAIR_LIGHT,
    roughness: 0.66,
    metalness: 0,
    envMapIntensity: 0.35,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: SHIRT,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.4,
  });
  const shirtShade = new THREE.MeshStandardMaterial({
    color: SHIRT_SHADE,
    roughness: 0.96,
    metalness: 0,
    envMapIntensity: 0.35,
  });
  const shortMat = new THREE.MeshStandardMaterial({
    color: SHORTS,
    roughness: 0.88,
    metalness: 0,
    envMapIntensity: 0.4,
  });
  const shortDark = new THREE.MeshStandardMaterial({
    color: SHORTS_DARK,
    roughness: 0.9,
    metalness: 0,
    envMapIntensity: 0.35,
  });
  const cordMat = new THREE.MeshStandardMaterial({
    color: CORD,
    roughness: 0.85,
    metalness: 0,
  });
  const shellMat = new THREE.MeshStandardMaterial({
    color: SHELL,
    roughness: 0.42,
    metalness: 0.03,
    envMapIntensity: 0.8,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x1b1410,
    roughness: 0.28,
    metalness: 0,
  });
  const nailMat = new THREE.MeshStandardMaterial({
    color: NAIL,
    roughness: 0.55,
    metalness: 0,
  });

  /* ------------------------------------------------------------------ rig */
  const body = new THREE.Group();
  root.add(body);

  const hips = new THREE.Group();
  hips.position.y = HIP_Y;
  body.add(hips);

  // pelvis under the shorts
  const pelvis = mesh(new THREE.SphereGeometry(0.155, 22, 16), skinMat);
  pelvis.scale.set(1.04, 0.8, 0.74);
  pelvis.position.y = 0.015;
  hips.add(pelvis);

  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);

  /* ------------------------------------------------------------- torso skin */
  const torsoProfile = [
    new THREE.Vector2(0.126, 0.0),
    new THREE.Vector2(0.137, 0.055),
    new THREE.Vector2(0.152, 0.125),
    new THREE.Vector2(0.173, 0.2),
    new THREE.Vector2(0.19, 0.27),
    new THREE.Vector2(0.193, 0.325),
    new THREE.Vector2(0.174, 0.385),
    new THREE.Vector2(0.126, 0.425),
    new THREE.Vector2(0.074, 0.455),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 30);
  const torsoMesh = mesh(torsoGeo, skinMat);
  torsoMesh.scale.set(1, 1, 0.74);
  torso.add(torsoMesh);

  // collarbone / chest plane, a subtle raised form
  const collar = mesh(new THREE.SphereGeometry(0.095, 18, 12), skinMat);
  collar.scale.set(1.25, 0.55, 0.55);
  collar.position.set(0, 0.395, 0.055);
  torso.add(collar);

  /* ----------------------------------------------------------------- shirt */
  const shirtProfile = [
    new THREE.Vector2(0.136, 0.004),
    new THREE.Vector2(0.147, 0.062),
    new THREE.Vector2(0.163, 0.13),
    new THREE.Vector2(0.184, 0.205),
    new THREE.Vector2(0.2, 0.275),
    new THREE.Vector2(0.199, 0.33),
    new THREE.Vector2(0.172, 0.382),
  ];
  const shirtGeo = new THREE.LatheGeometry(shirtProfile, 30);
  const shirt = mesh(shirtGeo, shirtMat);
  shirt.scale.set(1, 1, 0.765);
  torso.add(shirt);

  // hem, rolled
  const hem = mesh(new THREE.TorusGeometry(0.137, 0.0095, 6, 30), shirtShade);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.006;
  hem.scale.set(1, 0.765, 1);
  torso.add(hem);

  // neckline trim
  const neckTrim = mesh(new THREE.TorusGeometry(0.172, 0.008, 6, 30), shirtShade);
  neckTrim.rotation.x = Math.PI / 2;
  neckTrim.position.y = 0.382;
  neckTrim.scale.set(1, 0.765, 1);
  torso.add(neckTrim);

  // a soft chest seam and hem stitching
  const seam = mesh(new THREE.BoxGeometry(0.006, 0.2, 0.004), shirtShade);
  seam.position.set(0, 0.16, 0.148);
  torso.add(seam);

  // tank-top straps over each shoulder
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.115, 0.36, 0.115),
      new THREE.Vector3(side * 0.152, 0.425, 0.045),
      new THREE.Vector3(side * 0.15, 0.428, -0.05),
      new THREE.Vector3(side * 0.1, 0.37, -0.105),
    ]);
    const strap = mesh(new THREE.TubeGeometry(curve, 12, 0.021, 7, false), shirtMat);
    strap.scale.z = 1;
    torso.add(strap);
  }

  /* --------------------------------------------------------------- neck/head */
  const neck = mesh(new THREE.CylinderGeometry(0.054, 0.062, 0.115, 16), skinMat);
  neck.position.y = 0.49;
  torso.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.6;
  torso.add(head);

  const skull = mesh(new THREE.SphereGeometry(0.113, 26, 20), skinMat);
  skull.scale.set(0.93, 1.06, 0.99);
  head.add(skull);

  const jaw = mesh(new THREE.SphereGeometry(0.083, 20, 14), skinMat);
  jaw.scale.set(0.94, 0.82, 0.92);
  jaw.position.set(0, -0.048, 0.025);
  head.add(jaw);

  const chin = mesh(new THREE.SphereGeometry(0.043, 14, 10), skinMat);
  chin.scale.set(1.05, 0.8, 0.9);
  chin.position.set(0, -0.085, 0.062);
  head.add(chin);

  // nose bridge + tip
  const nose = mesh(new THREE.CapsuleGeometry(0.017, 0.035, 4, 10), skinShade);
  nose.rotation.x = Math.PI / 2.3;
  nose.position.set(0, 0.004, 0.104);
  head.add(nose);
  const noseTip = mesh(new THREE.SphereGeometry(0.019, 12, 10), skinMat);
  noseTip.position.set(0, -0.012, 0.113);
  head.add(noseTip);

  // eyes: socket shadow, white, iris, brow
  for (const side of [-1, 1]) {
    const socket = mesh(new THREE.SphereGeometry(0.023, 12, 10), skinShade);
    socket.scale.set(1.1, 0.72, 0.55);
    socket.position.set(side * 0.042, 0.017, 0.091);
    head.add(socket);

    const white = mesh(new THREE.SphereGeometry(0.0145, 12, 10), shellMat);
    white.scale.set(1.05, 0.9, 0.7);
    white.position.set(side * 0.042, 0.016, 0.104);
    head.add(white);

    const iris = mesh(new THREE.SphereGeometry(0.0072, 10, 8), eyeMat);
    iris.position.set(side * 0.042, 0.016, 0.115);
    head.add(iris);

    const brow = mesh(new THREE.BoxGeometry(0.045, 0.009, 0.011), hairMat);
    brow.position.set(side * 0.044, 0.045, 0.098);
    brow.rotation.z = side * 0.12;
    head.add(brow);

    const ear = mesh(new THREE.SphereGeometry(0.022, 12, 10), skinShade);
    ear.scale.set(0.4, 1, 0.62);
    ear.position.set(side * 0.104, -0.005, -0.004);
    head.add(ear);
  }

  // mouth
  const lip = mesh(new THREE.SphereGeometry(0.028, 12, 8), skinDeep);
  lip.scale.set(1.25, 0.28, 0.45);
  lip.position.set(0, -0.058, 0.1);
  head.add(lip);

  /* ------------------------------------------------------------------ hair */
  const hairCap = mesh(
    new THREE.SphereGeometry(0.119, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCap.scale.set(1.0, 1.07, 1.03);
  hairCap.position.y = 0.02;
  head.add(hairCap);

  // swept strand clumps: back and to the right, like it just dried in the wind
  for (let i = 0; i < 16; i++) {
    const a = -2.4 + (i / 15) * 4.8;
    const crown = 0.06 + Math.random() * 0.03;
    const len = 0.085 + Math.random() * 0.06;
    const strand = mesh(new THREE.CapsuleGeometry(0.015, len, 3, 6), i % 3 === 0 ? hairLight : hairMat);
    strand.position.set(
      Math.sin(a) * (0.075 + Math.random() * 0.03),
      crown + 0.035 - Math.random() * 0.02,
      Math.cos(a) * (0.06 + Math.random() * 0.03) - 0.01,
    );
    strand.rotation.set(
      -0.9 + Math.random() * 0.5,
      a + Math.PI / 2,
      Math.sin(a) * 0.55 + (Math.random() - 0.5) * 0.25,
    );
    strand.scale.set(1, 1, 0.8);
    head.add(strand);
  }

  // a few curls at the nape
  for (let i = 0; i < 4; i++) {
    const curl = mesh(new THREE.SphereGeometry(0.024, 10, 8), hairMat);
    curl.position.set(-0.04 + i * 0.028, -0.045 - Math.random() * 0.02, -0.088);
    curl.scale.set(1, 0.8, 0.7);
    head.add(curl);
  }

  /* ------------------------------------------------------------- necklace */
  const necklace = mesh(new THREE.TorusGeometry(0.078, 0.0055, 6, 24), cordMat);
  necklace.rotation.x = Math.PI / 2 - 0.24;
  necklace.position.set(0, 0.445, 0.012);
  torso.add(necklace);
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const a = Math.PI * (0.18 + t * 0.64);
    const shell = mesh(new THREE.SphereGeometry(0.0085, 8, 6), shellMat);
    shell.scale.set(1, 1.25, 0.55);
    shell.position.set(
      Math.cos(a) * 0.077,
      0.443 - Math.sin(a) * 0.077 * 0.28,
      0.012 + Math.sin(a) * 0.077 * 1.02,
    );
    torso.add(shell);
  }

  /* ------------------------------------------------------------------ arms */
  interface Arm {
    shoulder: THREE.Group;
    elbow: THREE.Group;
    side: number;
  }
  const arms: Arm[] = [];

  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.204, 0.395, 0);
    torso.add(shoulder);

    const deltoid = mesh(new THREE.SphereGeometry(0.068, 18, 14), skinMat);
    deltoid.scale.set(1.05, 1.1, 0.95);
    deltoid.position.y = -0.01;
    shoulder.add(deltoid);

    const upper = mesh(new THREE.CapsuleGeometry(0.049, 0.17, 6, 14), skinMat);
    upper.position.y = -0.135;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.275;
    shoulder.add(elbow);

    const elbowCap = mesh(new THREE.SphereGeometry(0.049, 14, 10), skinMat);
    elbow.add(elbowCap);

    const fore = mesh(new THREE.CapsuleGeometry(0.041, 0.155, 6, 14), skinMat);
    fore.position.y = -0.105;
    elbow.add(fore);

    const wrist = mesh(new THREE.SphereGeometry(0.036, 12, 10), skinMat);
    wrist.position.y = -0.2;
    wrist.scale.set(0.9, 0.8, 0.85);
    elbow.add(wrist);

    const hand = new THREE.Group();
    hand.position.y = -0.225;
    elbow.add(hand);

    const palm = mesh(new THREE.SphereGeometry(0.043, 14, 12), skinMat);
    palm.scale.set(0.85, 1.15, 0.55);
    hand.add(palm);

    for (let f = 0; f < 4; f++) {
      const finger = mesh(new THREE.CapsuleGeometry(0.0085, 0.032, 2, 6), skinShade);
      finger.position.set((f - 1.5) * 0.019, -0.048, 0.004);
      finger.rotation.x = -0.12;
      hand.add(finger);
    }

    const thumb = mesh(new THREE.CapsuleGeometry(0.011, 0.028, 2, 6), skinShade);
    thumb.position.set(side * -0.036, -0.02, 0.012);
    thumb.rotation.z = side * 0.7;
    hand.add(thumb);

    if (side > 0) {
      const band = mesh(new THREE.TorusGeometry(0.042, 0.0075, 5, 16), cordMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = -0.195;
      band.scale.set(1, 0.95, 1);
      elbow.add(band);
    }

    arms.push({ shoulder, elbow, side });
    shoulder.rotation.z = side * 0.08;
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
    hip.position.set(side * 0.088, -0.045, 0);
    hips.add(hip);

    const thighMesh = mesh(new THREE.CapsuleGeometry(0.079, THIGH - 0.16, 6, 14), skinMat);
    thighMesh.position.y = -THIGH / 2;
    hip.add(thighMesh);

    // board-short leg follows the thigh
    const shortLeg = mesh(new THREE.CapsuleGeometry(0.099, 0.11, 6, 16), shortMat);
    shortLeg.position.y = -0.115;
    shortLeg.scale.set(1.03, 1, 0.92);
    hip.add(shortLeg);

    const cuff = mesh(new THREE.TorusGeometry(0.097, 0.008, 5, 18), shortDark);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.175;
    cuff.scale.set(1.03, 0.92, 1);
    hip.add(cuff);

    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    hip.add(knee);

    const kneeCap = mesh(new THREE.SphereGeometry(0.064, 16, 12), skinMat);
    kneeCap.scale.set(1, 1, 0.88);
    knee.add(kneeCap);

    const shin = mesh(new THREE.CapsuleGeometry(0.057, SHIN - 0.15, 6, 14), skinMat);
    shin.position.y = -SHIN / 2;
    shin.scale.set(1, 1, 0.92);
    knee.add(shin);

    const calf = mesh(new THREE.SphereGeometry(0.062, 14, 10), skinMat);
    calf.scale.set(0.95, 1.35, 0.9);
    calf.position.set(0, -0.115, -0.012);
    knee.add(calf);

    const ankle = new THREE.Group();
    ankle.position.y = -SHIN;
    knee.add(ankle);

    const ankleMesh = mesh(new THREE.SphereGeometry(0.037, 12, 10), skinShade);
    ankleMesh.scale.set(0.95, 0.9, 0.95);
    ankle.add(ankleMesh);

    const foot = new THREE.Group();
    ankle.add(foot);

    const sole = mesh(new THREE.CapsuleGeometry(0.05, 0.115, 5, 12), skinShade);
    sole.rotation.x = Math.PI / 2;
    sole.position.set(0, -0.048, 0.055);
    sole.scale.set(1.18, 1, 0.62);
    foot.add(sole);

    // toes
    for (let t = 0; t < 4; t++) {
      const toe = mesh(new THREE.SphereGeometry(0.0145 - t * 0.0015, 8, 6), nailMat);
      toe.scale.set(1, 0.8, 1.1);
      toe.position.set((t - 1.5) * 0.023, -0.045, 0.132);
      foot.add(toe);
    }

    if (side < 0) {
      const anklet = mesh(new THREE.TorusGeometry(0.058, 0.006, 4, 16), cordMat);
      anklet.rotation.x = Math.PI / 2;
      anklet.position.y = 0.012;
      ankle.add(anklet);
    }

    legs.push({ hip, knee, ankle, side });
  }

  /* ---------------------------------------------------------------- shorts */
  const shortsProfile = [
    new THREE.Vector2(0.148, 0.0),
    new THREE.Vector2(0.166, -0.04),
    new THREE.Vector2(0.183, -0.085),
    new THREE.Vector2(0.188, -0.125),
    new THREE.Vector2(0.178, -0.16),
  ];
  const shortsGeo = new THREE.LatheGeometry(shortsProfile, 26);
  const shortsMesh = mesh(shortsGeo, shortMat);
  shortsMesh.position.y = 0.075;
  shortsMesh.scale.set(1, 1, 0.8);
  hips.add(shortsMesh);

  const waistband = mesh(new THREE.TorusGeometry(0.15, 0.012, 5, 28), shortDark);
  waistband.rotation.x = Math.PI / 2;
  waistband.position.y = 0.075;
  waistband.scale.set(1, 0.8, 1);
  hips.add(waistband);

  // drawstring
  for (const side of [-1, 1]) {
    const string = mesh(new THREE.CylinderGeometry(0.005, 0.004, 0.08, 5), cordMat);
    string.position.set(side * 0.022, 0.02, 0.128);
    string.rotation.z = side * 0.28;
    hips.add(string);
  }

  // side stripe + back pocket
  for (const side of [-1, 1]) {
    const stripe = mesh(new THREE.BoxGeometry(0.008, 0.15, 0.035), cordMat);
    stripe.position.set(side * 0.182, -0.02, 0.02);
    hips.add(stripe);
  }
  const pocket = mesh(new THREE.BoxGeometry(0.085, 0.06, 0.006), shortDark);
  pocket.position.set(0.055, -0.02, -0.148);
  hips.add(pocket);

  /* --------------------------------------------------------------- shadows */
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });

  // soft contact shadow
  const blobTex = makeBlob();
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.95),
    new THREE.MeshBasicMaterial({
      map: blobTex,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      color: 0x2a1d12,
      toneMapped: false,
    }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.018;
  blob.renderOrder = 3;
  root.add(blob);

  /* ------------------------------------------------------------- animation */
  let phase = 0;
  let idleTime = Math.random() * 10;
  let lean = 0;
  let squash = 0;
  let wasGrounded = true;
  let wadeBlend = 0;

  const damp = THREE.MathUtils.damp;
  const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-6)));
    return t * t * (3 - 2 * t);
  };

  const updateLeg = (
    leg: Leg,
    cyc: number,
    amplitude: number,
    run: number,
    move: number,
    dt: number,
  ) => {
    let hipAngle: number;
    let kneeAngle: number;
    let ankleAngle: number;

    if (cyc < 0.52) {
      // stance: heel strike -> flat -> toe off
      const u = cyc / 0.52;
      const s = u * u * (3 - 2 * u);
      hipAngle = -amplitude + 2 * amplitude * s;
      kneeAngle = 0.05 + 0.15 * Math.sin(u * Math.PI) + run * 0.12;
      const roll = -0.16 * (1 - smoothstep(0, 0.3, u)) + 0.42 * smoothstep(0.55, 1, u);
      ankleAngle = -(hipAngle + kneeAngle) * 0.85 + roll;
    } else {
      // swing: knee lifts, foot hangs, leg returns forward
      const u = (cyc - 0.52) / 0.48;
      const s = u * u * u * (u * (u * 6 - 15) + 10);
      hipAngle = amplitude - 2 * amplitude * s - run * 0.08;
      kneeAngle = Math.sin(u * Math.PI) * (0.52 + run * 0.9) + 0.06;
      ankleAngle = 0.28 * (1 - u) - 0.14 * Math.sin(u * Math.PI) + kneeAngle * 0.22;
    }

    hipAngle *= move;
    kneeAngle *= move;
    ankleAngle *= move;

    leg.hip.rotation.x = damp(leg.hip.rotation.x, hipAngle, 18, dt);
    leg.knee.rotation.x = damp(leg.knee.rotation.x, kneeAngle, 20, dt);
    leg.ankle.rotation.x = damp(leg.ankle.rotation.x, ankleAngle, 16, dt);
    leg.hip.rotation.z = damp(leg.hip.rotation.z, leg.side * 0.018 + 0.012 * move, 8, dt);
  };

  const rig: CharacterRig = {
    root,
    head,
    update(dt: number, s: AnimState) {
      const step = Math.min(dt, 0.05);
      idleTime += step;

      const speed = Math.max(0, s.speed);
      const run = Math.min(1, Math.max(0, (speed - 2.5) / 3.1));
      const move = Math.min(1, speed / 1.5);
      wadeBlend = damp(wadeBlend, Math.min(1, Math.max(0, s.wade)), 5, step);

      const freq = 1.85 + speed * 1.02;
      if (move > 0.02) phase += step * freq * (1 - wadeBlend * 0.3);
      else phase += step * 0.3;

      const amplitude = 0.4 * move + 0.3 * run;

      // ---- legs
      for (const leg of legs) {
        const offset = leg.side < 0 ? 0 : 0.5;
        const cyc = (((phase / (Math.PI * 2) + offset) % 1) + 1) % 1;
        updateLeg(leg, cyc, amplitude, run, move, step);
      }

      // ---- arms counter-swing
      for (const arm of arms) {
        const legPhase = phase + (arm.side < 0 ? 0 : Math.PI);
        const swing = Math.cos(legPhase);
        const armTarget = s.grounded
          ? swing * amplitude * 0.95 * move
          : -0.55 - run * 0.2;
        const elbowTarget = s.grounded
          ? -(0.16 + run * 0.85 + Math.max(0, swing) * 0.42) * move - 0.04
          : -0.95;

        arm.shoulder.rotation.x = damp(arm.shoulder.rotation.x, armTarget, 13, step);
        arm.shoulder.rotation.z = damp(
          arm.shoulder.rotation.z,
          arm.side * (0.09 + move * 0.03 + wadeBlend * 0.22),
          8,
          step,
        );
        arm.elbow.rotation.x = damp(arm.elbow.rotation.x, elbowTarget, 11, step);
      }

      // ---- landing squash
      if (!wasGrounded && s.grounded) squash = Math.min(0.085, Math.abs(s.verticalVel) * 0.012);
      wasGrounded = s.grounded;
      squash = damp(squash, 0, 8, step);

      // ---- spine
      const targetLean =
        (s.grounded ? 0.03 * move + 0.17 * run : -0.05) + wadeBlend * 0.06;
      lean = damp(lean, targetLean, 6, step);
      torso.rotation.x = lean;

      const sway = Math.sin(phase) * 0.1 * move;
      torso.rotation.y = damp(torso.rotation.y, sway, 10, step);
      torso.rotation.z = damp(torso.rotation.z, -s.turnRate * 0.05, 6, step);

      hips.rotation.y = damp(hips.rotation.y, -sway * 0.7, 10, step);
      hips.rotation.z = damp(
        hips.rotation.z,
        Math.sin(idleTime * 0.45) * 0.018 * (1 - move) + Math.sin(phase) * 0.03 * move,
        8,
        step,
      );

      // ---- head stabilisation
      head.rotation.x = damp(head.rotation.x, -lean * 0.8, 6, step);
      head.rotation.y = damp(
        head.rotation.y,
        s.turnRate * 0.22 + Math.sin(idleTime * 0.28) * 0.1 * (1 - move),
        4,
        step,
      );
      head.rotation.z = damp(head.rotation.z, s.turnRate * 0.05, 4, step);

      // ---- bounce, breathing, buoyancy
      const stepBob = s.grounded
        ? Math.abs(Math.sin(phase * 2)) * (0.016 + run * 0.032) * move
        : 0;
      const breathe = Math.sin(idleTime * 1.45) * 0.005 * (1 - move);
      hips.position.y = HIP_Y + stepBob + breathe - squash;

      const chestScale = 1 + breathe * 1.6;
      collar.scale.set(1.25 * chestScale, 0.55, 0.55 * chestScale);

      body.position.y = wadeBlend * 0.1;

      // arms float a little in the water
      if (wadeBlend > 0.01) {
        for (const arm of arms) {
          arm.shoulder.rotation.z += arm.side * wadeBlend * 0.12;
        }
      }

      // shadow blob tracks the ground under the feet, and fades when airborne
      const airborne = s.grounded ? 1 : Math.max(0.3, 1 - Math.abs(s.verticalVel) * 0.12);
      (blob.material as THREE.MeshBasicMaterial).opacity = 0.34 * airborne;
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
      blobTex.dispose();
      for (const m of [
        skinMat,
        skinShade,
        skinDeep,
        hairMat,
        hairLight,
        shirtMat,
        shirtShade,
        shortMat,
        shortDark,
        cordMat,
        shellMat,
        eyeMat,
        nailMat,
      ]) {
        m.dispose();
      }
    },
  };

  // put the feet on the ground when the rig is stood up
  root.position.y = 0;
  rig.update(0, {
    speed: 0,
    grounded: true,
    verticalVel: 0,
    turnRate: 0,
    wade: 0,
    running: false,
  });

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
  const g = ctx.createRadialGradient(size / 2, size / 2, 3, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
