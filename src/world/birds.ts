/**
 * Life in the air.
 *
 * Three flocks of seabirds wheel over the bay and the headland, flapping in bursts
 * and gliding between them; a few gulls stand on the pier rail and the wet sand,
 * and butterflies drift through the village gardens.
 *
 * All of it is instanced — three draw calls for the birds, one for the butterflies —
 * and every motion is a pure function of elapsed time, so it stays deterministic and
 * allocation-free per frame.
 */
import * as THREE from 'three';
import { mulberry32 } from '../engine/noise';
import type { WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ palette */

const BODY = new THREE.Color(0xe9e7df);
const MANTLE = new THREE.Color(0xb2bcc3);
const TIP = new THREE.Color(0x2a3036);
const BEAK = new THREE.Color(0xe0a04a);
const EYE = new THREE.Color(0x1b1f22);
const BUTTER_ORANGE = new THREE.Color(0xe8a24a);
const BUTTER_CREAM = new THREE.Color(0xf0ddb0);

/* --------------------------------------------------------------- geometry */

interface GeoParts {
  positions: number[];
  colors: number[];
  wings: number[];
  spans: number[];
  indices: number[];
}

function emptyParts(): GeoParts {
  return { positions: [], colors: [], wings: [], spans: [], indices: [] };
}

function vert(
  p: GeoParts,
  x: number,
  y: number,
  z: number,
  c: THREE.Color,
  wing: number,
  span: number,
): number {
  const i = p.positions.length / 3;
  p.positions.push(x, y, z);
  p.colors.push(c.r, c.g, c.b);
  p.wings.push(wing);
  p.spans.push(span);
  return i;
}

function face(p: GeoParts, a: number, b: number, c: number): void {
  p.indices.push(a, b, c);
}

function toGeometry(p: GeoParts): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(p.colors, 3));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(p.wings, 1));
  geo.setAttribute('aSpan', new THREE.Float32BufferAttribute(p.spans, 1));
  geo.setIndex(p.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** A gull in flight, nose along +Z, wings along ±X. */
function buildBirdGeometry(): THREE.BufferGeometry {
  const p = emptyParts();

  // body: a slim diamond section
  const nose = vert(p, 0, 0.005, 0.36, BODY, 0, 0);
  const tail = vert(p, 0, 0.015, -0.44, MANTLE, 0, 0);
  const top = vert(p, 0, 0.085, 0.0, MANTLE, 0, 0);
  const bottom = vert(p, 0, -0.06, 0.0, BODY, 0, 0);
  const left = vert(p, 0.085, 0.0, 0.0, BODY, 0, 0);
  const right = vert(p, -0.085, 0.0, 0.0, BODY, 0, 0);

  face(p, nose, top, left);
  face(p, nose, left, bottom);
  face(p, nose, bottom, right);
  face(p, nose, right, top);
  face(p, tail, left, top);
  face(p, tail, bottom, left);
  face(p, tail, right, bottom);
  face(p, tail, top, right);

  // a small orange beak
  const beakTip = vert(p, 0, 0.0, 0.47, BEAK, 0, 0);
  const beakL = vert(p, 0.018, 0.0, 0.35, BEAK, 0, 0);
  const beakR = vert(p, -0.018, 0.0, 0.35, BEAK, 0, 0);
  face(p, nose, beakL, beakTip);
  face(p, nose, beakTip, beakR);
  face(p, nose, beakTip, beakL);

  // eyes, tiny dark dots on the head sides
  for (const side of [-1, 1]) {
    const e = vert(p, side * 0.055, 0.03, 0.24, EYE, 0, 0);
    const a = vert(p, side * 0.045, 0.045, 0.27, EYE, 0, 0);
    const b = vert(p, side * 0.045, 0.018, 0.26, EYE, 0, 0);
    face(p, e, a, b);
  }

  // wings: two quads per side, sweeping back from the shoulder
  for (const side of [1, -1]) {
    const rf = vert(p, side * 0.05, 0.02, 0.13, BODY, side, 0);
    const rb = vert(p, side * 0.05, 0.02, -0.2, MANTLE, side, 0);
    const mf = vert(p, side * 0.38, 0.012, 0.11, MANTLE, side, 0.55);
    const mb = vert(p, side * 0.38, 0.012, -0.29, MANTLE, side, 0.55);
    const tip = vert(p, side * 0.7, 0.0, -0.1, TIP, side, 1);
    face(p, rf, mf, rb);
    face(p, rb, mf, mb);
    face(p, mf, tip, mb);
  }

  return toGeometry(p);
}

/** A gull at rest: wings folded along the flanks, standing on the sand or a rail. */
function buildPerchedGeometry(): THREE.BufferGeometry {
  const p = emptyParts();

  const nose = vert(p, 0, 0.055, 0.23, BODY, 0, 0);
  const chest = vert(p, 0, 0.005, 0.1, BODY, 0, 0);
  const belly = vert(p, 0, 0.0, -0.08, BODY, 0, 0);
  const tail = vert(p, 0, 0.03, -0.22, MANTLE, 0, 0);
  const top = vert(p, 0, 0.11, 0.02, MANTLE, 0, 0);
  const left = vert(p, 0.075, 0.04, 0.0, BODY, 0, 0);
  const right = vert(p, -0.075, 0.04, 0.0, BODY, 0, 0);

  face(p, nose, top, left);
  face(p, nose, left, chest);
  face(p, nose, chest, right);
  face(p, nose, right, top);
  face(p, chest, belly, left);
  face(p, chest, right, belly);
  face(p, belly, tail, left);
  face(p, belly, right, tail);
  face(p, top, tail, left);
  face(p, top, right, tail);

  // small legs
  for (const side of [-1, 1]) {
    const a = vert(p, side * 0.03, 0.0, -0.02, BEAK, 0, 0);
    const b = vert(p, side * 0.03, -0.09, 0.0, BEAK, 0, 0);
    const c = vert(p, side * 0.03, -0.09, 0.07, BEAK, 0, 0);
    face(p, a, b, c);
  }

  // folded wings, tucked and crossed over the back
  for (const side of [1, -1]) {
    const a = vert(p, side * 0.07, 0.06, 0.08, MANTLE, side, 0);
    const b = vert(p, side * 0.07, 0.03, -0.2, MANTLE, side, 0.5);
    const c = vert(p, side * 0.05, 0.1, -0.16, TIP, side, 1);
    face(p, a, b, c);
    face(p, a, c, b);
  }

  // beak and eyes
  const beakTip = vert(p, 0, 0.05, 0.32, BEAK, 0, 0);
  const beakBase = vert(p, 0, 0.045, 0.22, BEAK, 0, 0);
  const beakDown = vert(p, 0, 0.02, 0.23, BEAK, 0, 0);
  face(p, beakBase, beakTip, beakDown);
  for (const side of [-1, 1]) {
    const e = vert(p, side * 0.05, 0.085, 0.16, EYE, 0, 0);
    const f = vert(p, side * 0.04, 0.095, 0.18, EYE, 0, 0);
    const g = vert(p, side * 0.04, 0.07, 0.18, EYE, 0, 0);
    face(p, e, f, g);
  }

  return toGeometry(p);
}

/** Two flat wing triangles for a butterfly. */
function buildButterflyGeometry(): THREE.BufferGeometry {
  const p = emptyParts();
  for (const side of [1, -1]) {
    const rootF = vert(p, 0.01 * side, 0.0, 0.03, BUTTER_CREAM, side, 0);
    const tipF = vert(p, 0.115 * side, 0.0, 0.08, BUTTER_ORANGE, side, 1);
    const midB = vert(p, 0.085 * side, 0.0, -0.06, BUTTER_ORANGE, side, 1);
    const rootB = vert(p, 0.01 * side, 0.0, -0.04, BUTTER_CREAM, side, 0);
    face(p, rootF, tipF, midB);
    face(p, rootB, rootF, midB);
    face(p, rootB, midB, midFake(p, side));
  }
  return toGeometry(p);
}

/** A wink of a hindwing so the silhouette is not a plain bow-tie. */
function midFake(p: GeoParts, side: number): number {
  return vert(p, 0.04 * side, 0.0, -0.115, BUTTER_CREAM, side, 0.6);
}

/* ------------------------------------------------------------------ build */

interface Flock {
  cx: number;
  cz: number;
  cy: number;
  radius: number;
  speed: number;
  count: number;
}

interface BirdOrbit {
  angle: number;
  radius: number;
  speed: number;
  phase: number;
  wobble: number;
  yWobble: number;
  yOffset: number;
  scale: number;
}

export function buildBirds(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = mulberry32(Math.floor(ctx.rng() * 1e9));
  const group = new THREE.Group();
  group.name = 'birds';

  const timeUniform = { value: 0 };

  /* --------------------------------------------------------------- flying */

  const flocks: Flock[] = [
    { cx: 18, cz: 205, cy: 46, radius: 66, speed: 0.085, count: 12 },
    { cx: -130, cz: 150, cy: 58, radius: 52, speed: -0.105, count: 10 },
    { cx: 70, cz: 118, cy: 34, radius: 40, speed: 0.125, count: 10 },
  ];

  const orbits: BirdOrbit[] = [];
  for (const f of flocks) {
    for (let i = 0; i < f.count; i++) {
      orbits.push({
        angle: rng() * Math.PI * 2,
        radius: f.radius * (0.72 + rng() * 0.55),
        speed: f.speed * (0.85 + rng() * 0.3),
        phase: rng() * Math.PI * 2,
        wobble: 3 + rng() * 7,
        yWobble: 2.5 + rng() * 4,
        yOffset: (rng() - 0.5) * 12,
        scale: 0.85 + rng() * 0.5,
      });
    }
  }

  const birdGeo = buildBirdGeometry();
  const phaseArray = new Float32Array(orbits.length);
  orbits.forEach((o, i) => {
    phaseArray[i] = o.phase;
  });
  birdGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phaseArray, 1));

  const birdMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
    side: THREE.DoubleSide,
    dithering: true,
  });
  birdMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBirdTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uBirdTime;\nattribute float aPhase;\nattribute float aSpan;\nattribute float aWing;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // flap in bursts: a slow gate opens and closes the wingbeat
        float gate = smoothstep(0.05, 0.6, sin(uBirdTime * 0.23 + aPhase * 1.7));
        float beat = sin(uBirdTime * 3.15 + aPhase);
        float flap = beat * (0.18 + 0.82 * gate);
        transformed.y += flap * aSpan * 0.36;
        transformed.x *= 1.0 - abs(flap) * 0.1 * aSpan;`,
      );
  };
  birdMat.customProgramCacheKey = () => 'kolea-birds-flight';

  const flyMesh = new THREE.InstancedMesh(birdGeo, birdMat, orbits.length);
  flyMesh.name = 'birds-flock';
  flyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flyMesh.castShadow = false;
  flyMesh.receiveShadow = false;
  flyMesh.frustumCulled = false;
  group.add(flyMesh);

  // deterministic per-instance tint, kept subtle
  const tint = new THREE.Color();
  for (let i = 0; i < orbits.length; i++) {
    tint.setHSL(0.58, 0.04, 0.86 + (rng() - 0.5) * 0.08, THREE.SRGBColorSpace);
    flyMesh.setColorAt(i, tint);
  }
  if (flyMesh.instanceColor) flyMesh.instanceColor.needsUpdate = true;

  /* -------------------------------------------------------------- perched */

  interface Perch {
    x: number;
    z: number;
    y: number;
    yaw: number;
    scale: number;
  }
  const perches: Perch[] = [];

  // stand on the pier rail: find where the water starts at the pier's x
  let pierShore = 168;
  for (let z = 80; z < 280; z += 1) {
    if (hf.heightAt(-95, z) < -0.4) {
      pierShore = z;
      break;
    }
  }
  for (let i = 0; i < 6; i++) {
    perches.push({
      x: -95 + (i % 2 === 0 ? 1.05 : -1.05),
      z: pierShore + 10 + i * 6.5,
      y: 2.42,
      yaw: (i % 2 === 0 ? -1 : 1) * (Math.PI / 2) + (rng() - 0.5) * 0.5,
      scale: 0.9 + rng() * 0.2,
    });
  }

  // and three on the wet sand at the waterline
  const gullXs = [-34, 8, 47];
  for (const gx of gullXs) {
    let gz = 140;
    for (let z = 120; z < 210; z += 1) {
      if (hf.heightAt(gx, z) < 0.12) {
        gz = z;
        break;
      }
    }
    perches.push({
      x: gx,
      z: gz - 1.2,
      y: hf.heightAt(gx, gz - 1.2) + 0.02,
      yaw: rng() * Math.PI * 2,
      scale: 0.85 + rng() * 0.25,
    });
  }

  const perchGeo = buildPerchedGeometry();
  const perchMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const perchMesh = new THREE.InstancedMesh(perchGeo, perchMat, perches.length);
  perchMesh.name = 'birds-perched';
  perchMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  perchMesh.castShadow = true;
  perchMesh.receiveShadow = false;
  perchMesh.frustumCulled = false;
  group.add(perchMesh);

  /* ------------------------------------------------------------ butterflies */

  const butterflies: Array<{
    cx: number;
    cz: number;
    cy: number;
    phase: number;
    speed: number;
    ax: number;
    az: number;
  }> = [];

  for (let i = 0; i < 10; i++) {
    // around the garden hedges that run along the village street
    const zLine = i % 2 === 0 ? 44.5 : 61.5;
    const x = -118 + (i / 9) * 230 + (rng() - 0.5) * 6;
    const z = zLine + (rng() - 0.5) * 2.4;
    butterflies.push({
      cx: x,
      cz: z,
      cy: Math.max(hf.heightAt(x, z) + 0.75, 0.9),
      phase: rng() * Math.PI * 2,
      speed: 0.55 + rng() * 0.5,
      ax: 1.1 + rng() * 1.6,
      az: 0.8 + rng() * 1.4,
    });
  }

  const butterGeo = buildButterflyGeometry();
  const butterPhase = new Float32Array(butterflies.length);
  butterflies.forEach((b, i) => {
    butterPhase[i] = b.phase;
  });
  butterGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(butterPhase, 1));

  const butterMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide,
    emissive: new THREE.Color(0x2a1404),
    emissiveIntensity: 0.25,
  });
  butterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uButterTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uButterTime;\nattribute float aPhase;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float fold = sin(uButterTime * 15.0 + aPhase) * 1.15;
        float k = abs(position.x) / 0.115;
        float ca = cos(fold * k);
        float sa = sin(fold * k);
        transformed.x = position.x * ca;
        transformed.y += position.x * sa;`,
      );
  };
  butterMat.customProgramCacheKey = () => 'kolea-butterflies';

  const butterMesh = new THREE.InstancedMesh(butterGeo, butterMat, butterflies.length);
  butterMesh.name = 'butterflies';
  butterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  butterMesh.castShadow = false;
  butterMesh.receiveShadow = false;
  butterMesh.frustumCulled = false;
  group.add(butterMesh);

  /* ------------------------------------------------------------------ loop */

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const scale = new THREE.Vector3(1, 1, 1);
  const tintB = new THREE.Color();

  let flockIndex = 0;
  for (let f = 0; f < flocks.length; f++) {
    const flock = flocks[f];
    for (let i = 0; i < flock.count; i++) {
      const o = orbits[flockIndex];
      tintB.setHSL(0.58, 0.04, 0.86 + (o.phase % 1) * 0.06, THREE.SRGBColorSpace);
      void tintB;

      const a = o.angle + timeUniform.value * o.speed;
      const r = o.radius + Math.sin(a * 2 + o.phase) * o.wobble;
      const x = flock.cx + Math.cos(a) * r;
      const z = flock.cz + Math.sin(a) * r * 0.82;
      let y = flock.cy + o.yOffset + Math.sin(a * 1.7 + o.phase) * o.yWobble;
      const floor = hf.heightAt(x, z) + 9;
      if (y < floor) y = floor;

      const heading = Math.atan2(-Math.sin(a) * o.speed, Math.cos(a) * 0.82 * o.speed);
      const bank = (o.speed >= 0 ? -1 : 1) * 0.52 + Math.sin(a * 1.3 + o.phase) * 0.14;
      const pitch = Math.sin(a * 0.9 + o.phase) * 0.07;

      euler.set(pitch, heading, bank, 'YXZ');
      quat.setFromEuler(euler);
      position.set(x, y, z);
      scale.setScalar(o.scale);
      matrix.compose(position, quat, scale);
      flyMesh.setMatrixAt(flockIndex, matrix);
      flockIndex++;
    }
  }
  flyMesh.instanceMatrix.needsUpdate = true;

  // perched birds: fixed poses, with a slow head-turn seeded per bird
  const perchBase = perches.map((p) => p.yaw);
  function writePerches(t: number): void {
    for (let i = 0; i < perches.length; i++) {
      const p = perches[i];
      const turn = Math.sin(t * 0.35 + i * 1.9) * 0.28;
      euler.set(0, perchBase[i] + turn, 0, 'YXZ');
      quat.setFromEuler(euler);
      position.set(p.x, p.y, p.z);
      scale.setScalar(p.scale);
      matrix.compose(position, quat, scale);
      perchMesh.setMatrixAt(i, matrix);
    }
    perchMesh.instanceMatrix.needsUpdate = true;
  }
  writePerches(0);

  return {
    group,
    update(_dt: number, elapsed: number) {
      timeUniform.value = elapsed;

      flockIndex = 0;
      for (let f = 0; f < flocks.length; f++) {
        const flock = flocks[f];
        for (let i = 0; i < flock.count; i++) {
          const o = orbits[flockIndex];
          const a = o.angle + elapsed * o.speed;
          const r = o.radius + Math.sin(a * 2 + o.phase) * o.wobble;
          const x = flock.cx + Math.cos(a) * r;
          const z = flock.cz + Math.sin(a) * r * 0.82;
          let y = flock.cy + o.yOffset + Math.sin(a * 1.7 + o.phase) * o.yWobble;
          const floor = hf.heightAt(x, z) + 9;
          if (y < floor) y = floor;

          const heading = Math.atan2(-Math.sin(a) * o.speed, Math.cos(a) * 0.82 * o.speed);
          const bank = (o.speed >= 0 ? -1 : 1) * 0.52 + Math.sin(a * 1.3 + o.phase) * 0.14;
          const pitch = Math.sin(a * 0.9 + o.phase) * 0.07;

          euler.set(pitch, heading, bank, 'YXZ');
          quat.setFromEuler(euler);
          position.set(x, y, z);
          scale.setScalar(o.scale);
          matrix.compose(position, quat, scale);
          flyMesh.setMatrixAt(flockIndex, matrix);
          flockIndex++;
        }
      }
      flyMesh.instanceMatrix.needsUpdate = true;

      writePerches(elapsed);

      for (let i = 0; i < butterflies.length; i++) {
        const b = butterflies[i];
        const t = elapsed * b.speed + b.phase;
        const x = b.cx + Math.sin(t * 0.63) * b.ax + Math.sin(t * 1.9 + 2) * 0.16;
        const z = b.cz + Math.cos(t * 0.51 + 1.2) * b.az + Math.cos(t * 2.2) * 0.14;
        let y = b.cy + Math.sin(t * 1.4) * 0.32 + Math.sin(t * 3.1) * 0.06;
        const floor = hf.heightAt(x, z) + 0.28;
        if (y < floor) y = floor;
        const heading = Math.atan2(
          Math.cos(t * 0.63) * b.ax * 0.63,
          -Math.sin(t * 0.51 + 1.2) * b.az * 0.51,
        );
        const roll = Math.sin(t * 2.6) * 0.35;
        euler.set(0, heading, roll, 'YXZ');
        quat.setFromEuler(euler);
        position.set(x, y, z);
        scale.setScalar(1);
        matrix.compose(position, quat, scale);
        butterMesh.setMatrixAt(i, matrix);
      }
      butterMesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      birdGeo.dispose();
      birdMat.dispose();
      perchGeo.dispose();
      perchMat.dispose();
      butterGeo.dispose();
      butterMat.dispose();
      flyMesh.dispose();
      perchMesh.dispose();
      butterMesh.dispose();
    },
  };
}
