/**
 * The walker: a stylised Hawaiian surfer, built from lathed silhouettes and tapered
 * limbs, rigged with plain groups and animated procedurally. No external assets.
 *
 * Silhouette rules:
 *  - every limb is a tapered form whose end radius matches the joint sphere exactly,
 *    so no ball ever pops out of the arm or leg;
 *  - 1.78 m tall, 0.44 m across the shoulders, 0.92 m of leg;
 *  - nothing on the character is pure white — the linen top is dull cream so it never
 *    blooms into a glowing blob under a low sun.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AnimState, CharacterRig } from './types';

/* ---------------------------------------------------------------- palette */

const SKIN = 0xb9805a;
const SKIN_SHADE = 0xa26f4b;
const SKIN_DEEP = 0x89583a;
const SKIN_KNUCKLE = 0xa96f4e;
const HAIR = 0x2b1c14;
const HAIR_LIGHT = 0x412a1b;
const SHIRT = 0xd8cbb2;
const SHIRT_SHADE = 0xbfb092;
const SHORTS = 0x1f6f68;
const SHORTS_DARK = 0x185852;
const CORD = 0xd9c9aa;
const SHELL = 0xe4d4b6;
const NAIL = 0xc59d7c;
const EYE_WHITE = 0xd9cdb8;
const EYE = 0x241a12;
const HIBISCUS = 0xc94f45;
const HIBISCUS_CENTRE = 0xe0b34a;

/* ------------------------------------------------------------------ rig */

const HIP_Y = 0.95;
const THIGH = 0.43;
const SHIN = 0.42;
const ANKLE_Y = 0.08;

export function buildCharacter(): CharacterRig {
  const root = new THREE.Group();
  root.name = 'player';

  /* ------------------------------------------------------------ materials */

  const skinMat = mat(SKIN, 0.7, 0.5);
  const skinShade = mat(SKIN_SHADE, 0.74, 0.45);
  const skinDeep = mat(SKIN_DEEP, 0.78, 0.4);
  const knuckleMat = mat(SKIN_KNUCKLE, 0.72, 0.42);
  const hairMat = mat(HAIR, 0.6, 0.3);
  const hairLight = mat(HAIR_LIGHT, 0.64, 0.3);
  const shirtMat = mat(SHIRT, 0.95, 0.35);
  const shirtShade = mat(SHIRT_SHADE, 0.96, 0.3);
  const shortMat = mat(SHORTS, 0.88, 0.38);
  const shortDark = mat(SHORTS_DARK, 0.9, 0.34);
  const cordMat = mat(CORD, 0.85, 0.3);
  const shellMat = new THREE.MeshStandardMaterial({
    color: SHELL,
    roughness: 0.38,
    metalness: 0.04,
    envMapIntensity: 0.85,
  });
  const eyeWhiteMat = mat(EYE_WHITE, 0.35, 0.5);
  const eyeMat = mat(EYE, 0.25, 0.5);
  const nailMat = mat(NAIL, 0.5, 0.4);
  const flowerMat = mat(HIBISCUS, 0.62, 0.4);
  const flowerCentre = mat(HIBISCUS_CENTRE, 0.55, 0.5);

  /* ---------------------------------------------------------------- body */

  const body = new THREE.Group();
  root.add(body);

  const hips = new THREE.Group();
  hips.position.y = HIP_Y;
  body.add(hips);

  // pelvis, hidden under the shorts but filling the silhouette
  const pelvis = mesh(new THREE.SphereGeometry(0.152, 24, 16), skinMat);
  pelvis.scale.set(1.03, 0.82, 0.76);
  pelvis.position.y = 0.018;
  hips.add(pelvis);

  const torso = new THREE.Group();
  torso.position.y = 0.03;
  hips.add(torso);

  /* ---------------------------------------------------------- torso shape */

  const torsoProfile = [
    new THREE.Vector2(0.125, 0.0),
    new THREE.Vector2(0.134, 0.05),
    new THREE.Vector2(0.146, 0.115),
    new THREE.Vector2(0.166, 0.185),
    new THREE.Vector2(0.192, 0.255),
    new THREE.Vector2(0.2, 0.315),
    new THREE.Vector2(0.186, 0.365),
    new THREE.Vector2(0.138, 0.415),
    new THREE.Vector2(0.082, 0.452),
  ];
  const torsoMesh = mesh(new THREE.LatheGeometry(torsoProfile, 32), skinMat);
  torsoMesh.scale.set(1, 1, 0.72);
  torso.add(torsoMesh);

  // pectoral plane and collarbones
  const chest = mesh(new THREE.SphereGeometry(0.102, 20, 14), skinMat);
  chest.scale.set(1.42, 0.56, 0.6);
  chest.position.set(0, 0.335, 0.052);
  torso.add(chest);

  for (const side of [-1, 1]) {
    const clavicle = mesh(new THREE.CapsuleGeometry(0.012, 0.1, 3, 8), skinShade);
    clavicle.rotation.z = Math.PI / 2;
    clavicle.rotation.y = side * 0.22;
    clavicle.position.set(side * 0.075, 0.4, 0.055);
    torso.add(clavicle);
  }

  // a soft belly plane so the lathe never looks like a vase
  const abs = mesh(new THREE.SphereGeometry(0.125, 18, 12), skinShade);
  abs.scale.set(1.0, 0.6, 0.42);
  abs.position.set(0, 0.1, 0.075);
  torso.add(abs);

  /* --------------------------------------------------------------- shirt */

  const shirtProfile = [
    new THREE.Vector2(0.133, 0.006),
    new THREE.Vector2(0.142, 0.062),
    new THREE.Vector2(0.155, 0.128),
    new THREE.Vector2(0.175, 0.2),
    new THREE.Vector2(0.2, 0.268),
    new THREE.Vector2(0.202, 0.318),
    new THREE.Vector2(0.184, 0.352),
  ];
  const shirt = mesh(new THREE.LatheGeometry(shirtProfile, 32), shirtMat);
  shirt.scale.set(1, 1, 0.745);
  torso.add(shirt);

  // rolled hem
  const hem = mesh(new THREE.TorusGeometry(0.134, 0.0095, 6, 32), shirtShade);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.008;
  hem.scale.set(1, 0.745, 1);
  torso.add(hem);

  // scooped neckline: a skin-coloured chest opening sitting just proud of the shirt,
  // then a rolled trim around its edge, so it reads as a real cut rather than a bib
  const chestOpening = mesh(new THREE.SphereGeometry(0.086, 20, 14), skinMat);
  chestOpening.scale.set(1.0, 0.66, 0.3);
  chestOpening.position.set(0, 0.336, 0.133);
  torso.add(chestOpening);

  for (const side of [-1, 1]) {
    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.096, 0.358, 0.088),
      new THREE.Vector3(side * 0.074, 0.34, 0.128),
      new THREE.Vector3(side * 0.032, 0.318, 0.148),
      new THREE.Vector3(0, 0.312, 0.15),
    ]);
    const trim = mesh(new THREE.TubeGeometry(neckCurve, 16, 0.0072, 6, false), shirtShade);
    torso.add(trim);
  }

  // straps over the shoulders, front to back
  for (const side of [-1, 1]) {
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.105, 0.348, 0.1),
      new THREE.Vector3(side * 0.145, 0.4, 0.05),
      new THREE.Vector3(side * 0.152, 0.418, -0.005),
      new THREE.Vector3(side * 0.12, 0.39, -0.075),
      new THREE.Vector3(side * 0.095, 0.345, -0.105),
    ]);
    const strap = mesh(new THREE.TubeGeometry(strapCurve, 16, 0.0195, 7, false), shirtMat);
    torso.add(strap);
  }

  // fabric folds: two soft creases down the front and one at the side
  for (const [x, y, z, len, twist] of [
    [-0.062, 0.25, 0.139, 0.15, 0.18],
    [0.074, 0.22, 0.132, 0.12, -0.25],
    [0.155, 0.19, 0.045, 0.1, 0.5],
  ]) {
    const fold = mesh(new THREE.CapsuleGeometry(0.0045, len, 3, 6), shirtShade);
    fold.position.set(x, y, z);
    fold.rotation.z = twist;
    fold.rotation.x = -0.08;
    torso.add(fold);
  }

  /* ------------------------------------------------------------- neck/head */

  const neck = mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.15, 16), skinMat);
  neck.position.y = 0.5;
  torso.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.655;
  torso.add(head);

  const skull = mesh(new THREE.SphereGeometry(0.113, 24, 18), skinMat);
  skull.scale.set(0.94, 1.06, 0.99);
  head.add(skull);

  const jaw = mesh(new THREE.SphereGeometry(0.084, 18, 14), skinMat);
  jaw.scale.set(0.95, 0.84, 0.94);
  jaw.position.set(0, -0.046, 0.022);
  head.add(jaw);

  const chin = mesh(new THREE.SphereGeometry(0.042, 16, 12), skinMat);
  chin.scale.set(1.05, 0.78, 0.86);
  chin.position.set(0, -0.084, 0.058);
  head.add(chin);

  for (const side of [-1, 1]) {
    const cheek = mesh(new THREE.SphereGeometry(0.043, 14, 12), skinShade);
    cheek.scale.set(1, 0.78, 0.7);
    cheek.position.set(side * 0.062, -0.018, 0.062);
    head.add(cheek);
  }

  // nose: bridge, tip and two small nostril shadows
  const bridge = mesh(new THREE.CapsuleGeometry(0.0145, 0.036, 4, 10), skinMat);
  bridge.rotation.x = Math.PI / 2.25;
  bridge.position.set(0, 0.008, 0.103);
  head.add(bridge);
  const noseTip = mesh(new THREE.SphereGeometry(0.019, 14, 12), skinMat);
  noseTip.scale.set(1, 0.86, 1.05);
  noseTip.position.set(0, -0.014, 0.113);
  head.add(noseTip);
  for (const side of [-1, 1]) {
    const nostril = mesh(new THREE.SphereGeometry(0.0055, 8, 6), skinDeep);
    nostril.scale.set(1, 0.7, 0.6);
    nostril.position.set(side * 0.0115, -0.024, 0.111);
    head.add(nostril);
  }

  // eyes with lids so they do not read as googly balls
  for (const side of [-1, 1]) {
    const socket = mesh(new THREE.SphereGeometry(0.024, 14, 12), skinShade);
    socket.scale.set(1.15, 0.78, 0.5);
    socket.position.set(side * 0.043, 0.016, 0.09);
    head.add(socket);

    const white = mesh(new THREE.SphereGeometry(0.0145, 14, 12), eyeWhiteMat);
    white.scale.set(1.05, 0.92, 0.7);
    white.position.set(side * 0.043, 0.016, 0.104);
    head.add(white);

    const iris = mesh(new THREE.SphereGeometry(0.0072, 12, 10), eyeMat);
    iris.position.set(side * 0.043, 0.015, 0.114);
    head.add(iris);

    // upper lid, a skin-toned shell over the top third of the eye
    const lid = mesh(
      new THREE.SphereGeometry(0.0156, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.46),
      skinMat,
    );
    lid.scale.set(1.06, 0.95, 0.74);
    lid.position.set(side * 0.043, 0.02, 0.105);
    lid.rotation.x = 0.18;
    head.add(lid);

    const brow = mesh(new THREE.CapsuleGeometry(0.0055, 0.04, 3, 8), hairMat);
    brow.rotation.z = Math.PI / 2 + side * -0.14;
    brow.position.set(side * 0.045, 0.045, 0.1);
    head.add(brow);

    const ear = mesh(new THREE.SphereGeometry(0.023, 14, 12), skinShade);
    ear.scale.set(0.38, 1, 0.66);
    ear.position.set(side * 0.105, -0.004, -0.004);
    head.add(ear);
  }

  // mouth: two soft lips
  const upperLip = mesh(new THREE.SphereGeometry(0.023, 14, 8), skinDeep);
  upperLip.scale.set(1.5, 0.22, 0.42);
  upperLip.position.set(0, -0.055, 0.1);
  head.add(upperLip);
  const lowerLip = mesh(new THREE.SphereGeometry(0.023, 14, 8), knuckleMat);
  lowerLip.scale.set(1.35, 0.26, 0.45);
  lowerLip.position.set(0, -0.064, 0.099);
  head.add(lowerLip);

  /* ----------------------------------------------------------------- hair */

  const hairCap = mesh(
    new THREE.SphereGeometry(0.119, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCap.scale.set(1.01, 1.08, 1.04);
  hairCap.position.y = 0.018;
  head.add(hairCap);

  // swept clumps — seeded so the cut is stable between reloads
  let seed = 817;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 22; i++) {
    const a = -2.5 + (i / 21) * 5.0;
    const len = 0.075 + rnd() * 0.075;
    const strand = mesh(
      new THREE.CapsuleGeometry(0.012 + rnd() * 0.008, len, 2, 5),
      i % 4 === 0 ? hairLight : hairMat,
    );
    strand.position.set(
      Math.sin(a) * (0.072 + rnd() * 0.034),
      0.062 + rnd() * 0.04,
      Math.cos(a) * (0.058 + rnd() * 0.034) - 0.012,
    );
    strand.rotation.set(-0.85 + rnd() * 0.55, a + Math.PI / 2, Math.sin(a) * 0.6 + (rnd() - 0.5) * 0.3);
    strand.scale.set(1, 1, 0.78);
    head.add(strand);
  }

  for (let i = 0; i < 6; i++) {
    const curl = mesh(new THREE.SphereGeometry(0.022, 10, 8), i % 3 === 0 ? hairLight : hairMat);
    curl.position.set(-0.05 + i * 0.021, -0.044 - rnd() * 0.024, -0.086);
    curl.scale.set(1, 0.8, 0.72);
    head.add(curl);
  }

  // a hibiscus tucked behind the left ear
  const flower = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const petal = mesh(new THREE.SphereGeometry(0.021, 10, 8), flowerMat);
    petal.scale.set(1, 0.28, 1.35);
    petal.position.set(Math.cos(a) * 0.021, 0, Math.sin(a) * 0.021);
    petal.rotation.y = -a;
    flower.add(petal);
  }
  const centre = mesh(new THREE.SphereGeometry(0.008, 8, 6), flowerCentre);
  centre.scale.y = 0.7;
  flower.add(centre);
  const stamen = mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.03, 5), flowerCentre);
  stamen.position.set(0, 0.014, 0.014);
  stamen.rotation.x = 0.5;
  flower.add(stamen);
  flower.position.set(0.092, 0.03, -0.032);
  flower.rotation.set(-0.4, 0.5, 0.3);
  flower.scale.setScalar(1.15);
  head.add(flower);

  /* ------------------------------------------------------------------ hat */

  const strawMat = new THREE.MeshStandardMaterial({
    color: 0xd9bd88,
    roughness: 0.96,
    metalness: 0,
  });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x25464f, roughness: 0.8 });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x14181a,
    roughness: 0.22,
    metalness: 0.28,
  });

  const hat = new THREE.Group();
  hat.position.set(0, 0.078, -0.004);
  hat.rotation.x = -0.07;

  const brim = mesh(new THREE.CylinderGeometry(0.325, 0.34, 0.012, 36), strawMat);
  brim.scale.z = 0.94;
  brim.castShadow = true;
  hat.add(brim);

  const crown = mesh(new THREE.CylinderGeometry(0.125, 0.158, 0.115, 28), strawMat);
  crown.position.y = 0.058;
  crown.castShadow = true;
  hat.add(crown);

  const crownTop = mesh(new THREE.SphereGeometry(0.126, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), strawMat);
  crownTop.scale.set(1, 0.34, 1);
  crownTop.position.y = 0.112;
  hat.add(crownTop);

  const band = mesh(new THREE.CylinderGeometry(0.16, 0.163, 0.032, 28), bandMat);
  band.position.y = 0.018;
  hat.add(band);

  // a loose ribbon tail at the back
  const tail = mesh(new THREE.BoxGeometry(0.05, 0.14, 0.008), bandMat);
  tail.position.set(0.02, -0.03, -0.155);
  tail.rotation.set(0.2, 0, 0.16);
  hat.add(tail);

  head.add(hat);

  /* ----------------------------------------------------------- sunglasses */

  for (const side of [-1, 1]) {
    const lens = mesh(new THREE.CircleGeometry(0.026, 20), lensMat);
    lens.position.set(side * 0.043, 0.016, 0.118);
    lens.rotation.y = side * -0.22;
    head.add(lens);

    const frame = mesh(new THREE.TorusGeometry(0.0265, 0.0035, 4, 20), lensMat);
    frame.position.set(side * 0.043, 0.016, 0.1175);
    frame.rotation.y = side * -0.22;
    head.add(frame);

    const arm = mesh(new THREE.BoxGeometry(0.006, 0.005, 0.085), lensMat);
    arm.position.set(side * 0.068, 0.02, 0.075);
    arm.rotation.y = side * 0.32;
    head.add(arm);
  }
  const glassesBridge = mesh(new THREE.BoxGeometry(0.022, 0.004, 0.005), lensMat);
  glassesBridge.position.set(0, 0.02, 0.119);
  head.add(glassesBridge);

  /* ------------------------------------------------------------- necklace */

  const necklace = mesh(new THREE.TorusGeometry(0.077, 0.0055, 6, 26), cordMat);
  necklace.rotation.x = Math.PI / 2 - 0.3;
  necklace.position.set(0, 0.437, 0.018);
  torso.add(necklace);

  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const a = Math.PI * (0.13 + t * 0.74);
    const shell = mesh(new THREE.SphereGeometry(0.0082, 8, 6), shellMat);
    shell.scale.set(1, 1.3, 0.5);
    shell.position.set(
      Math.cos(a) * 0.077,
      0.435 - Math.sin(a) * 0.077 * 0.3,
      0.018 + Math.sin(a) * 0.077,
    );
    shell.rotation.z = a;
    torso.add(shell);
  }

  /* ----------------------------------------------------------------- arms */

  interface Arm {
    shoulder: THREE.Group;
    elbow: THREE.Group;
    side: number;
    restZ: number;
  }
  const arms: Arm[] = [];

  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.146, 0.383, 0);
    torso.add(shoulder);

    // deltoid shell, overlapping the torso so the socket reads as muscle, not a ball
    const deltoid = mesh(new THREE.SphereGeometry(0.065, 20, 16), skinMat);
    deltoid.scale.set(1.1, 1.16, 1.0);
    deltoid.position.set(side * -0.006, 0.004, 0);
    shoulder.add(deltoid);

    // upper arm: 0.048 at the shoulder, 0.045 at the elbow
    const upper = tapered(0.05, 0.043, 0.255, skinMat, 14);
    upper.position.y = -0.02;
    shoulder.add(upper);

    // bicep swelling, kept inside the silhouette
    const bicep = mesh(new THREE.SphereGeometry(0.045, 14, 12), skinMat);
    bicep.scale.set(0.95, 1.5, 1);
    bicep.position.set(0, -0.13, 0.008);
    shoulder.add(bicep);

    const elbow = new THREE.Group();
    elbow.position.y = -0.275;
    shoulder.add(elbow);

    // elbow joint matches both limb ends exactly
    const elbowJoint = mesh(new THREE.SphereGeometry(0.0435, 16, 12), skinMat);
    elbowJoint.scale.set(1, 0.95, 0.98);
    elbow.add(elbowJoint);

    const fore = tapered(0.043, 0.033, 0.225, skinMat, 14);
    fore.position.y = -0.01;
    elbow.add(fore);

    // forearm taper towards the wrist
    const forearmShape = mesh(new THREE.SphereGeometry(0.037, 14, 12), skinMat);
    forearmShape.scale.set(1, 1.5, 0.95);
    forearmShape.position.set(0, -0.09, 0.004);
    elbow.add(forearmShape);

    const wrist = new THREE.Group();
    wrist.position.y = -0.25;
    elbow.add(wrist);

    const wristJoint = mesh(new THREE.SphereGeometry(0.031, 14, 10), skinShade);
    wristJoint.scale.set(0.95, 0.85, 0.9);
    wrist.add(wristJoint);

    const hand = new THREE.Group();
    hand.position.y = -0.035;
    wrist.add(hand);

    const palm = mesh(new THREE.SphereGeometry(0.043, 16, 12), skinMat);
    palm.scale.set(0.92, 1.1, 0.55);
    palm.position.y = -0.028;
    hand.add(palm);

    // knuckle ridge
    const knuckles = mesh(new THREE.SphereGeometry(0.04, 14, 10), knuckleMat);
    knuckles.scale.set(0.95, 0.34, 0.5);
    knuckles.position.set(0, -0.07, 0.004);
    hand.add(knuckles);

    for (let f = 0; f < 4; f++) {
      const finger = mesh(new THREE.CapsuleGeometry(0.0085 - f * 0.0006, 0.036, 2, 5), skinMat);
      finger.position.set((f - 1.5) * 0.0195, -0.098 + Math.abs(f - 1.5) * 0.004, 0.002);
      finger.rotation.x = -0.14 - Math.abs(f - 1.5) * 0.02;
      hand.add(finger);

      const tip = mesh(new THREE.SphereGeometry(0.0088 - f * 0.0006, 6, 5), knuckleMat);
      tip.position.set((f - 1.5) * 0.0195, -0.118 + Math.abs(f - 1.5) * 0.004, 0.008);
      hand.add(tip);
    }

    const thumb = mesh(new THREE.CapsuleGeometry(0.011, 0.032, 3, 7), skinMat);
    thumb.position.set(side * -0.036, -0.045, 0.016);
    thumb.rotation.set(0.2, 0, side * 0.85);
    hand.add(thumb);

    if (side > 0) {
      const band = mesh(new THREE.TorusGeometry(0.034, 0.0065, 4, 16), cordMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = -0.012;
      wrist.add(band);
    }

    const restZ = side * 0.115;
    shoulder.rotation.z = restZ;
    arms.push({ shoulder, elbow, side, restZ });
  }

  /* ----------------------------------------------------------------- legs */

  interface Leg {
    hip: THREE.Group;
    knee: THREE.Group;
    ankle: THREE.Group;
    side: number;
  }
  const legs: Leg[] = [];

  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.092, -0.02, 0);
    hips.add(hip);

    // thigh: 0.078 at the hip, 0.062 at the knee
    const thighMesh = tapered(0.078, 0.06, THIGH - 0.02, skinMat, 16);
    thighMesh.position.y = -0.01;
    hip.add(thighMesh);

    // quad shape on the front
    const quad = mesh(new THREE.SphereGeometry(0.062, 14, 12), skinMat);
    quad.scale.set(0.98, 1.7, 0.92);
    quad.position.set(0, -0.2, 0.012);
    hip.add(quad);

    // board-short leg
    const shortLeg = mesh(new THREE.CapsuleGeometry(0.1, 0.145, 6, 18), shortMat);
    shortLeg.position.y = -0.128;
    shortLeg.scale.set(1.02, 1, 0.9);
    hip.add(shortLeg);

    const cuff = mesh(new THREE.TorusGeometry(0.094, 0.0085, 5, 20), shortDark);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.208;
    cuff.scale.set(1.02, 0.9, 1);
    hip.add(cuff);

    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    hip.add(knee);

    const kneeJoint = mesh(new THREE.SphereGeometry(0.061, 18, 14), skinMat);
    kneeJoint.scale.set(1, 1.05, 0.9);
    knee.add(kneeJoint);

    const shin = tapered(0.058, 0.036, SHIN - 0.02, skinMat, 16);
    shin.position.y = -0.01;
    knee.add(shin);

    // calf
    const calf = mesh(new THREE.SphereGeometry(0.058, 14, 12), skinMat);
    calf.scale.set(0.95, 1.7, 0.9);
    calf.position.set(0, -0.13, -0.014);
    knee.add(calf);

    const shinBone = mesh(new THREE.SphereGeometry(0.034, 12, 10), skinShade);
    shinBone.scale.set(0.7, 2.1, 0.55);
    shinBone.position.set(0, -0.16, 0.032);
    knee.add(shinBone);

    const ankle = new THREE.Group();
    ankle.position.y = -SHIN;
    knee.add(ankle);

    const ankleJoint = mesh(new THREE.SphereGeometry(0.0365, 14, 12), skinShade);
    ankleJoint.scale.set(0.95, 0.9, 0.95);
    ankle.add(ankleJoint);

    const foot = new THREE.Group();
    ankle.add(foot);

    // heel
    const heel = mesh(new THREE.SphereGeometry(0.042, 14, 12), skinShade);
    heel.scale.set(1, 0.95, 1.05);
    heel.position.set(0, -0.038, -0.038);
    foot.add(heel);

    // arch and top of the foot
    const arch = mesh(new THREE.CapsuleGeometry(0.036, 0.075, 4, 12), skinMat);
    arch.rotation.x = Math.PI / 2;
    arch.position.set(0, -0.052, 0.018);
    arch.scale.set(1.18, 1, 0.78);
    foot.add(arch);

    const instep = mesh(new THREE.SphereGeometry(0.04, 14, 12), skinMat);
    instep.scale.set(1.05, 0.7, 1.15);
    instep.position.set(0, -0.032, 0.025);
    foot.add(instep);

    // ball of the foot
    const ball = mesh(new THREE.SphereGeometry(0.041, 14, 12), skinShade);
    ball.scale.set(1.2, 0.66, 1.02);
    ball.position.set(0, -0.058, 0.098);
    foot.add(ball);

    // five toes, biggest on the inside
    for (let t = 0; t < 5; t++) {
      const s = 1 - t * 0.13;
      const toe = mesh(new THREE.SphereGeometry(0.0135 * s, 8, 6), skinMat);
      toe.scale.set(1, 0.82, 1.35);
      toe.position.set((t - 1.8) * 0.0175, -0.062, 0.135 + (4 - t) * 0.002);
      foot.add(toe);

      const nail = mesh(new THREE.SphereGeometry(0.0072 * s, 6, 4), nailMat);
      nail.scale.set(1.1, 0.35, 1.0);
      nail.position.set((t - 1.8) * 0.0175, -0.054, 0.147 + (4 - t) * 0.002);
      foot.add(nail);
    }

    if (side < 0) {
      const anklet = mesh(new THREE.TorusGeometry(0.038, 0.0055, 4, 16), cordMat);
      anklet.rotation.x = Math.PI / 2;
      anklet.position.y = 0.004;
      ankle.add(anklet);
    }

    legs.push({ hip, knee, ankle, side });
  }

  /* --------------------------------------------------------------- shorts */

  const shortsProfile = [
    new THREE.Vector2(0.142, 0.0),
    new THREE.Vector2(0.163, -0.035),
    new THREE.Vector2(0.181, -0.08),
    new THREE.Vector2(0.186, -0.13),
    new THREE.Vector2(0.176, -0.175),
  ];
  const shortsMesh = mesh(new THREE.LatheGeometry(shortsProfile, 28), shortMat);
  shortsMesh.position.y = 0.078;
  shortsMesh.scale.set(1, 1, 0.82);
  hips.add(shortsMesh);

  const waistband = mesh(new THREE.TorusGeometry(0.145, 0.013, 5, 30), shortDark);
  waistband.rotation.x = Math.PI / 2;
  waistband.position.y = 0.078;
  waistband.scale.set(1, 0.82, 1);
  hips.add(waistband);

  // drawstring with a small knot and two hanging ends
  const knot = mesh(new THREE.SphereGeometry(0.011, 8, 6), cordMat);
  knot.position.set(0.012, 0.058, 0.126);
  hips.add(knot);
  for (const side of [-1, 1]) {
    const string = mesh(new THREE.CylinderGeometry(0.0042, 0.0034, 0.085, 5), cordMat);
    string.position.set(side * 0.02, 0.014, 0.128);
    string.rotation.z = side * 0.24;
    hips.add(string);
  }

  // side stripe and back pocket
  for (const side of [-1, 1]) {
    const stripe = mesh(new THREE.BoxGeometry(0.007, 0.145, 0.03), cordMat);
    stripe.position.set(side * 0.178, -0.025, 0.018);
    hr(stripe, 0.02);
    hips.add(stripe);
  }
  const pocket = mesh(new THREE.BoxGeometry(0.08, 0.055, 0.006), shortDark);
  pocket.position.set(0.052, -0.018, -0.142);
  pocket.rotation.x = 0.1;
  hips.add(pocket);

  // fly seam
  const fly = mesh(new THREE.BoxGeometry(0.004, 0.09, 0.006), shortDark);
  fly.position.set(0, 0.01, 0.146);
  hips.add(fly);

  /* ------------------------------------------------------------ merge rig */
  // Collapse each rigid segment into one mesh per material. The joint hierarchy is
  // untouched, but the character drops from ~200 draw calls to roughly 30.
  mergeRecursive(body);

  /* -------------------------------------------------------------- shadows */

  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });

  const blobTex = makeBlob();
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 0.92),
    new THREE.MeshBasicMaterial({
      map: blobTex,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      color: 0x2a1d12,
      toneMapped: false,
    }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.018;
  blob.renderOrder = 3;
  root.add(blob);

  /* ------------------------------------------------------------ animation */

  let phase = 0;
  let idle = Math.random() * 10;
  let lean = 0;
  let squash = 0;
  let wasGrounded = true;
  let wadeBlend = 0;

  const damp = THREE.MathUtils.damp;
  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (a: number, b: number, x: number) => {
    const t = clamp01((x - a) / (b - a || 1e-6));
    return t * t * (3 - 2 * t);
  };

  const stride = (leg: Leg, cyc: number, amp: number, run: number, move: number, dt: number) => {
    let hipAngle: number;
    let kneeAngle: number;
    let ankleAngle: number;

    if (cyc < 0.54) {
      // stance — the foot is on the ground: hip sweeps back at a constant rate
      const u = cyc / 0.54;
      hipAngle = amp - 2 * amp * u;
      kneeAngle = 0.06 + 0.28 * Math.sin(u * Math.PI) * (0.5 + run * 0.7);
      const heel = -0.28 * (1 - smooth(0, 0.34, u));
      const toe = 0.5 * smooth(0.58, 1, u);
      ankleAngle = -(hipAngle + kneeAngle) * 0.9 + heel + toe;
    } else {
      // swing — knee lifts, foot hangs, leg reaches forward again
      const u = (cyc - 0.54) / 0.46;
      const s = u * u * u * (u * (u * 6 - 15) + 10);
      hipAngle = -amp + 2 * amp * s + run * 0.06;
      kneeAngle = Math.sin(u * Math.PI) * (0.62 + run * 1.0) + 0.05;
      ankleAngle = 0.24 * (1 - u) - 0.16 * Math.sin(u * Math.PI) + kneeAngle * 0.18;
    }

    hipAngle *= move;
    kneeAngle *= move;
    ankleAngle *= move;

    leg.hip.rotation.x = damp(leg.hip.rotation.x, hipAngle, 22, dt);
    leg.knee.rotation.x = damp(leg.knee.rotation.x, kneeAngle, 24, dt);
    leg.ankle.rotation.x = damp(leg.ankle.rotation.x, ankleAngle, 20, dt);
    leg.hip.rotation.z = damp(leg.hip.rotation.z, leg.side * 0.014, 8, dt);
  };

  const rig: CharacterRig = {
    root,
    head,
    update(dt: number, s: AnimState) {
      const step = Math.min(dt, 0.05);
      idle += step;

      const speed = Math.max(0, s.speed);
      const run = clamp01((speed - 2.5) / 3.1);
      const move = clamp01(speed / 1.5);
      wadeBlend = damp(wadeBlend, clamp01(s.wade), 6, step);

      const cadence = 1.8 + speed * 1.0;
      if (move > 0.02) phase += step * cadence * (1 - wadeBlend * 0.28);
      else phase += step * 0.3;

      const amp = 0.4 * move + 0.3 * run;

      for (const leg of legs) {
        const offset = leg.side < 0 ? 0 : 0.5;
        const cyc = (((phase / (Math.PI * 2) + offset) % 1) + 1) % 1;
        stride(leg, cyc, amp, run, move, step);
      }

      // arms counter-swing, held slightly away from the ribs
      for (const arm of arms) {
        const legPhase = phase + (arm.side < 0 ? 0 : Math.PI);
        const swing = Math.cos(legPhase);
        const armTarget = s.grounded ? swing * amp * 0.9 * move : -0.6 - run * 0.15;
        const elbowTarget = s.grounded
          ? -(0.14 + run * 0.8 + Math.max(0, -swing) * 0.45) * move - 0.06
          : -1.05;

        arm.shoulder.rotation.x = damp(arm.shoulder.rotation.x, armTarget, 14, step);
        arm.shoulder.rotation.z = damp(
          arm.shoulder.rotation.z,
          arm.side * (0.105 + move * 0.02 + wadeBlend * 0.2),
          9,
          step,
        );
        arm.elbow.rotation.x = damp(arm.elbow.rotation.x, elbowTarget, 12, step);
      }

      if (!wasGrounded && s.grounded) squash = Math.min(0.075, Math.abs(s.verticalVel) * 0.011);
      wasGrounded = s.grounded;
      squash = damp(squash, 0, 9, step);

      // spine
      const targetLean = (s.grounded ? 0.025 * move + 0.16 * run : -0.04) + wadeBlend * 0.05;
      lean = damp(lean, targetLean, 6, step);
      torso.rotation.x = lean;

      const sway = Math.sin(phase) * 0.085 * move;
      torso.rotation.y = damp(torso.rotation.y, sway, 11, step);
      torso.rotation.z = damp(torso.rotation.z, -s.turnRate * 0.045, 6, step);

      hips.rotation.y = damp(hips.rotation.y, -sway * 0.8, 11, step);
      hips.rotation.z = damp(
        hips.rotation.z,
        Math.sin(idle * 0.42) * 0.014 * (1 - move) + Math.sin(phase) * 0.026 * move,
        8,
        step,
      );

      // head stays level and glances around when idle
      head.rotation.x = damp(head.rotation.x, -lean * 0.8, 6, step);
      head.rotation.y = damp(
        head.rotation.y,
        s.turnRate * 0.2 + Math.sin(idle * 0.27) * 0.09 * (1 - move),
        4,
        step,
      );
      head.rotation.z = damp(head.rotation.z, s.turnRate * 0.04, 4, step);

      const stepBob = s.grounded
        ? Math.abs(Math.sin(phase * 2)) * (0.014 + run * 0.03) * move
        : 0;
      const breathe = Math.sin(idle * 1.4) * 0.0045 * (1 - move);
      hips.position.y = HIP_Y + stepBob + breathe - squash;

      body.position.y = wadeBlend * 0.09;

      const airborne = s.grounded ? 1 : Math.max(0.32, 1 - Math.abs(s.verticalVel) * 0.11);
      (blob.material as THREE.MeshBasicMaterial).opacity = 0.33 * airborne;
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
        knuckleMat,
        hairMat,
        hairLight,
        shirtMat,
        shirtShade,
        shortMat,
        shortDark,
        cordMat,
        shellMat,
        eyeWhiteMat,
        eyeMat,
        nailMat,
        flowerMat,
        flowerCentre,
      ]) {
        m.dispose();
      }
    },
  };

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

/* ---------------------------------------------------------------- helpers */

/** Recurse into groups, then merge a group's direct mesh children per material. */
function mergeRecursive(node: THREE.Object3D): void {
  for (const child of [...node.children]) {
    if (child instanceof THREE.Group) mergeRecursive(child);
  }

  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const consumed: THREE.Mesh[] = [];

  for (const child of node.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    const material = child.material as THREE.Material;
    child.updateMatrix();
    const geo = child.geometry.clone();
    geo.applyMatrix4(child.matrix);
    const list = buckets.get(material);
    if (list) list.push(geo);
    else buckets.set(material, [geo]);
    consumed.push(child);
  }

  if (consumed.length < 2) return;

  for (const child of consumed) node.remove(child);

  for (const [material, geometries] of buckets) {
    const merged = mergeGeometries(geometries, false);
    if (merged) node.add(new THREE.Mesh(merged, material));
    for (const g of geometries) g.dispose();
  }
}

function mat(color: number, roughness: number, env: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0,
    envMapIntensity: env,
  });
}

function mesh(geo: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(geo, material);
}

/** A tapered limb hanging down -Y, with rounded caps at both joints. */
function tapered(
  rTop: number,
  rBottom: number,
  length: number,
  material: THREE.Material,
  radial: number,
): THREE.Group {
  const group = new THREE.Group();

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(rTop, rBottom, length, radial, 1, true),
    material,
  );
  shaft.position.y = -length / 2;
  group.add(shaft);

  const top = new THREE.Mesh(new THREE.SphereGeometry(rTop, radial, 10), material);
  group.add(top);

  const bottom = new THREE.Mesh(new THREE.SphereGeometry(rBottom, radial, 10), material);
  bottom.position.y = -length;
  group.add(bottom);

  return group;
}

/** Tiny quaternion helper so stripe boxes sit flush against a curved hip. */
function hr(object: THREE.Object3D, angle: number): void {
  object.rotation.y = angle;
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
