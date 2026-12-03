/**
 * People of Kōlea Bay.
 *
 * Fourteen villagers built from one small humanoid kit, posed by hand and merged into
 * two meshes each (body + head) so the whole cast costs under 30 draw calls. Nobody
 * walks anywhere: they stand, sit, lean and breathe, which is all a beach town needs.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEA_LEVEL } from '../config';
import type { WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ palette */

const C = {
  skin: [0xb9805a, 0x8f5d3f, 0xd29a70, 0x9c6a48, 0x6b4630, 0xc28a5f] as const,
  shirt: [0xc4674f, 0x2f6f6a, 0xc9a24f, 0x7c8c62, 0xd8cbb2, 0x8f5f52, 0x4d7d8c] as const,
  shorts: [0x3d5a63, 0x8a6a4a, 0x2f4a45, 0xb2673f, 0x5b6b7a] as const,
  hair: [0x2a1a12, 0x4a3320, 0x1d1712, 0x604428] as const,
  straw: 0xcdb283,
  cap: 0x46564f,
  dark: 0x241d18,
  eye: 0x2b211b,
  rope: 0xc2ab83,
  board: 0xe8dcc6,
  boardStripe: 0x2f6f6a,
} as const;

/* --------------------------------------------------------------- geometry kit */

const tmpColor = new THREE.Color();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();

function mat(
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

function paint(source: THREE.BufferGeometry, color: number, m?: THREE.Matrix4): THREE.BufferGeometry {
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

  cap(r: number, len: number, color: number, m?: THREE.Matrix4, seg = 8): this {
    return this.add(new THREE.CapsuleGeometry(r, len, 2, seg), color, m);
  }

  sphere(r: number, color: number, m?: THREE.Matrix4, w = 12, h = 9): this {
    return this.add(new THREE.SphereGeometry(r, w, h), color, m);
  }

  cyl(rt: number, rb: number, h: number, color: number, m?: THREE.Matrix4, seg = 10): this {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, m);
  }

  box(w: number, h: number, d: number, color: number, m?: THREE.Matrix4): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, m);
  }

  cone(r: number, h: number, color: number, m?: THREE.Matrix4, seg = 8): this {
    return this.add(new THREE.ConeGeometry(r, h, seg), color, m);
  }

  merge(): THREE.BufferGeometry | null {
    if (!this.list.length) return null;
    const merged = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list.length = 0;
    return merged;
  }
}

/* ------------------------------------------------------------------- poses */

interface Pose {
  hipY: number;
  thigh: [number, number];
  knee: [number, number];
  arm: [number, number];
  elbow: [number, number];
  lean: number;
}

const POSES: Record<'stand' | 'walk' | 'sit' | 'lean', Pose> = {
  stand: {
    hipY: 0.94,
    thigh: [0.02, -0.04],
    knee: [0.05, 0.07],
    arm: [-0.05, 0.07],
    elbow: [0.2, 0.22],
    lean: 0.03,
  },
  walk: {
    hipY: 0.95,
    thigh: [-0.55, 0.44],
    knee: [0.4, 0.12],
    arm: [0.52, -0.46],
    elbow: [0.45, 0.32],
    lean: 0.08,
  },
  sit: {
    hipY: 0.52,
    thigh: [-1.5, -1.48],
    knee: [1.45, 1.43],
    arm: [-0.5, -0.52],
    elbow: [0.95, 0.9],
    lean: -0.04,
  },
  lean: {
    hipY: 0.94,
    thigh: [0.1, -0.14],
    knee: [0.12, 0.1],
    arm: [-1.15, -1.2],
    elbow: [0.35, 0.3],
    lean: 0.24,
  },
};

interface PersonCfg {
  x: number;
  z: number;
  y?: number;
  yaw: number;
  pose: keyof typeof POSES;
  skin: number;
  shirt: number;
  shorts: number;
  hair: number;
  hat?: 'straw' | 'cap';
  longHair?: boolean;
  surfboard?: boolean;
  scale?: number;
  scarf?: boolean;
}

interface BuiltPerson {
  group: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Mesh;
  scarf: THREE.Mesh | null;
  phase: number;
}

const UP = new THREE.Vector3(0, -1, 0);

function dirFrom(angleX: number, angleZ = 0): THREE.Vector3 {
  return UP.clone()
    .applyEuler(tmpEuler.set(angleX, 0, angleZ))
    .normalize();
}

function addLeg(
  parts: Parts,
  side: number,
  hip: THREE.Vector3,
  thighAng: number,
  kneeAng: number,
  skin: number,
  shorts: number,
  shoe = 0x3a2d22,
): void {
  const thighLen = 0.4;
  const shinLen = 0.4;
  const thighDir = dirFrom(thighAng);
  const knee = hip.clone().addScaledVector(thighDir, thighLen);
  const shinAng = thighAng + kneeAng;
  const shinDir = dirFrom(shinAng);
  const ankle = knee.clone().addScaledVector(shinDir, shinLen);

  // thigh, with a shorts sleeve over the top third
  const thighMid = hip.clone().lerp(knee, 0.5);
  parts.cap(0.082, 0.24, skin, mat(thighMid.x, thighMid.y, thighMid.z, thighAng, 0, 0), 8);
  const sleeve = hip.clone().lerp(knee, 0.26);
  parts.cap(0.098, 0.12, shorts, mat(sleeve.x, sleeve.y, sleeve.z, thighAng, 0, 0), 8);

  const shinMid = knee.clone().lerp(ankle, 0.5);
  parts.cap(0.06, 0.26, skin, mat(shinMid.x, shinMid.y, shinMid.z, shinAng, 0, 0), 8);

  // foot: a flattened capsule pointing forward
  parts.add(
    new THREE.CapsuleGeometry(0.052, 0.13, 3, 7),
    shoe,
    mat(ankle.x, ankle.y - 0.015, ankle.z + 0.065, Math.PI / 2, 0, 0, 1.12, 1, 0.66),
  );
  void side;
}

function addArm(
  parts: Parts,
  side: number,
  shoulder: THREE.Vector3,
  upperAng: number,
  foreAng: number,
  skin: number,
  sleeve: number,
  shortSleeve: boolean,
): void {
  const upperLen = 0.27;
  const foreLen = 0.25;
  const shoulderZ = side * -0.12;
  const upperDir = dirFrom(upperAng, shoulderZ);
  const elbow = shoulder.clone().addScaledVector(upperDir, upperLen);
  const foreDir = dirFrom(upperAng + foreAng, shoulderZ * 0.8);
  const wrist = elbow.clone().addScaledVector(foreDir, foreLen);

  parts.sphere(0.068, sleeve, mat(shoulder.x, shoulder.y, shoulder.z, 0, 0, 0, 1, 1.05, 0.95), 10, 8);
  const upperMid = shoulder.clone().lerp(elbow, 0.5);
  parts.cap(
    0.052,
    0.17,
    shortSleeve ? sleeve : skin,
    mat(upperMid.x, upperMid.y, upperMid.z, upperAng, 0, shoulderZ),
    7,
  );
  if (shortSleeve) {
    const hem = shoulder.clone().lerp(elbow, 0.62);
    parts.cap(0.056, 0.03, sleeve, mat(hem.x, hem.y, hem.z, upperAng, 0, shoulderZ), 7);
  }
  const foreMid = elbow.clone().lerp(wrist, 0.48);
  parts.cap(0.042, 0.15, skin, mat(foreMid.x, foreMid.y, foreMid.z, upperAng + foreAng, 0, shoulderZ * 0.8), 7);
  parts.sphere(0.048, skin, mat(wrist.x, wrist.y, wrist.z, 0, 0, 0, 0.82, 1.08, 0.7), 8, 6);
}

function buildHead(parts: Parts, cfg: PersonCfg): void {
  const skin = cfg.skin;
  const hair = cfg.hair;

  // skull
  parts.sphere(0.112, skin, mat(0, 0.13, 0, 0, 0, 0, 0.93, 1.04, 0.97), 13, 10);
  // jaw
  parts.sphere(0.082, skin, mat(0, 0.085, 0.025, 0, 0, 0, 0.9, 0.82, 0.9), 10, 8);
  // nose
  parts.cone(0.018, 0.045, skin, mat(0, 0.128, 0.104, Math.PI / 2.1, 0, 0), 6);
  // ears
  for (const side of [-1, 1]) {
    parts.sphere(0.026, skin, mat(side * 0.103, 0.125, 0.005, 0, 0, 0, 0.55, 1, 0.8), 6, 5);
  }
  // eyes and brows
  for (const side of [-1, 1]) {
    parts.sphere(0.013, C.eye, mat(side * 0.04, 0.142, 0.096, 0, 0, 0, 1, 1, 0.7), 5, 4);
    parts.box(0.048, 0.008, 0.01, hair, mat(side * 0.042, 0.166, 0.098, 0, 0, side * 0.1));
  }

  // hair: a swept cap plus a few strand clumps
  const cap = new THREE.SphereGeometry(0.119, 13, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
  parts.add(cap, hair, mat(0, 0.135, 0, 0, 0, 0, 1.02, 1.05, 1.02));
  parts.sphere(0.06, hair, mat(0, 0.175, -0.07, 0, 0, 0, 1.25, 0.9, 1.1), 10, 8);
  if (cfg.longHair) {
    parts.cap(0.045, 0.16, hair, mat(0.03, 0.07, -0.095, 0.28, 0, 0.12), 7);
    parts.cap(0.04, 0.13, hair, mat(-0.05, 0.08, -0.085, 0.3, 0, -0.1), 7);
  }

  if (cfg.hat === 'straw') {
    parts.cyl(0.125, 0.14, 0.1, C.straw, mat(0, 0.235, 0, 0.04, 0, 0), 12);
    parts.cyl(0.235, 0.255, 0.018, C.straw, mat(0, 0.195, 0, 0.04, 0, 0), 16);
    parts.cyl(0.128, 0.13, 0.022, 0x8a6a45, mat(0, 0.215, 0, 0.04, 0, 0), 12);
  } else if (cfg.hat === 'cap') {
    const dome = new THREE.SphereGeometry(0.124, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    parts.add(dome, C.cap, mat(0, 0.155, 0, 0, 0, 0, 1.01, 0.94, 1.01));
    parts.box(0.18, 0.018, 0.13, C.cap, mat(0, 0.16, 0.115, 0.08, 0, 0));
  }

}

function buildPerson(cfg: PersonCfg): BuiltPerson {
  const pose = POSES[cfg.pose];
  const scale = cfg.scale ?? 1 + 0;

  const bodyParts = new Parts();
  const headParts = new Parts();

  const hipY = pose.hipY;
  const shoulderY = hipY + 0.55;
  const leanM = new THREE.Matrix4()
    .makeTranslation(0, hipY, 0)
    .multiply(new THREE.Matrix4().makeRotationX(pose.lean))
    .multiply(new THREE.Matrix4().makeTranslation(0, -hipY, 0));

  const torso = (geo: THREE.BufferGeometry, color: number, m?: THREE.Matrix4) => {
    bodyParts.add(geo, color, m ? new THREE.Matrix4().multiplyMatrices(leanM, m) : leanM.clone());
  };

  // hips and shorts
  torso(new THREE.SphereGeometry(0.16, 10, 7), cfg.shorts, mat(0, hipY, 0, 0, 0, 0, 1.02, 0.78, 0.86));
  torso(new THREE.CylinderGeometry(0.175, 0.178, 0.2, 12), cfg.shorts, mat(0, hipY + 0.02, 0, 0, 0, 0, 1, 1, 0.84));
  torso(new THREE.TorusGeometry(0.168, 0.012, 5, 14), 0x2c2420, mat(0, hipY + 0.12, 0, Math.PI / 2, 0, 0, 1, 1, 0.86));

  // torso: tapered shirt
  const torsoH = 0.46;
  torso(
    new THREE.CylinderGeometry(0.2, 0.168, torsoH, 12),
    cfg.shirt,
    mat(0, hipY + 0.3, 0, 0, 0, 0, 1, 1, 0.74),
  );
  // hem, collar and a placket
  torso(new THREE.CylinderGeometry(0.2, 0.202, 0.055, 12), cfg.shirt, mat(0, hipY + 0.075, 0, 0, 0, 0, 1, 1, 0.76));
  torso(new THREE.CylinderGeometry(0.075, 0.11, 0.07, 10), cfg.shirt, mat(0, shoulderY + 0.045, 0.01, 0, 0, 0, 1, 1, 0.85));
  torso(new THREE.BoxGeometry(0.022, 0.3, 0.018), 0x6b4a3a, mat(0, hipY + 0.31, 0.148));
  // shoulders
  torso(new THREE.SphereGeometry(0.09, 8, 6), cfg.shirt, mat(-0.17, shoulderY - 0.01, 0, 0, 0, 0, 1.1, 0.86, 0.86));
  torso(new THREE.SphereGeometry(0.09, 8, 6), cfg.shirt, mat(0.17, shoulderY - 0.01, 0, 0, 0, 0, 1.1, 0.86, 0.86));

  // neck (skin) sits above the collar
  torso(new THREE.CylinderGeometry(0.048, 0.056, 0.1, 9), cfg.skin, mat(0, shoulderY + 0.075, 0, 0, 0, 0));

  // limbs
  const hipL = new THREE.Vector3(-0.085, hipY - 0.02, 0);
  const hipR = new THREE.Vector3(0.085, hipY - 0.02, 0);
  addLeg(bodyParts, -1, hipL, pose.thigh[0], pose.knee[0], cfg.skin, cfg.shorts);
  addLeg(bodyParts, 1, hipR, pose.thigh[1], pose.knee[1], cfg.skin, cfg.shorts);

  const shL = new THREE.Vector3(-0.205, shoulderY - 0.02, 0);
  const shR = new THREE.Vector3(0.205, shoulderY - 0.02, 0);
  addArm(bodyParts, -1, shL, pose.arm[0], pose.elbow[0], cfg.skin, cfg.shirt, true);
  addArm(bodyParts, 1, shR, pose.arm[1], pose.elbow[1], cfg.skin, cfg.shirt, true);

  // head
  const neckY = shoulderY + 0.11;
  buildHead(headParts, cfg);

  // surfboard held under one arm
  if (cfg.surfboard) {
    const board = new THREE.Shape();
    const L = 2.1;
    const W = 0.29;
    board.moveTo(0, -L / 2);
    board.quadraticCurveTo(W, -L / 2 + 0.4, W * 0.84, 0);
    board.quadraticCurveTo(W * 0.5, L / 2 - 0.3, 0, L / 2);
    board.quadraticCurveTo(-W * 0.5, L / 2 - 0.3, -W * 0.84, 0);
    board.quadraticCurveTo(-W, -L / 2 + 0.4, 0, -L / 2);
    const geo = new THREE.ExtrudeGeometry(board, {
      depth: 0.03,
      bevelEnabled: true,
      bevelSize: 0.01,
      bevelThickness: 0.01,
      bevelSegments: 1,
      curveSegments: 8,
    });
    geo.center();
    partsBoard(bodyParts, geo);
  }

  const bodyGeo = bodyParts.merge();
  const headGeo = headParts.merge();

  const material = sharedMaterial();
  const group = new THREE.Group();
  group.name = 'person';

  const body = new THREE.Mesh(bodyGeo!, material);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const head = new THREE.Mesh(headGeo!, material);
  head.position.y = neckY;
  head.castShadow = true;
  group.add(head);

  let scarf: THREE.Mesh | null = null;
  if (cfg.scarf) {
    const sg = new THREE.PlaneGeometry(0.26, 0.34, 4, 3);
    sg.translate(0, -0.17, 0);
    const sm = new THREE.MeshStandardMaterial({
      color: 0xc9a24f,
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    scarf = new THREE.Mesh(sg, sm);
    scarf.position.set(0.14, shoulderY + 0.02, 0.1);
    scarf.castShadow = true;
    group.add(scarf);
  }

  group.position.set(cfg.x, cfg.y ?? 0, cfg.z);
  group.rotation.y = cfg.yaw;
  group.scale.setScalar(scale);

  return { group, body, head, scarf, phase: (cfg.x * 0.37 + cfg.z * 0.11) % (Math.PI * 2) };
}

function partsBoard(parts: Parts, geo: THREE.BufferGeometry): void {
  // board held vertically alongside the body, right hand
  parts.add(geo, C.board, mat(0.34, 1.02, -0.02, 0.02, 0, 0.09, 1, 1, 1));
  parts.box(0.05, 1.5, 0.045, C.boardStripe, mat(0.335, 1.02, 0.005, 0.02, 0, 0.09));
}

/* --------------------------------------------------------------- materials */

let material: THREE.MeshStandardMaterial | null = null;
function sharedMaterial(): THREE.MeshStandardMaterial {
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.87,
      metalness: 0,
    });
  }
  return material;
}

/* ------------------------------------------------------------ ground helps */

/** Matches the harbour's pier: march south from the town until the sand ends. */
function findShore(hf: WorldContext['heightfield'], x: number): number {
  let z = -30;
  for (; z <= 260; z += 0.5) {
    if (hf.heightAt(x, z) < 0.04) return z;
  }
  return 260;
}

function streetZ(x: number): number {
  return 52 + 5.5 * Math.sin(x / 72) - 2.2 * Math.cos(x / 34);
}

/* -------------------------------------------------------------------- build */

export function buildPeople(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = ctx.rng;
  const group = new THREE.Group();
  group.name = 'people';

  const pierX = -95;
  const pierZ = findShore(hf, pierX) + 1.2;
  const deckY = SEA_LEVEL + 1.3;

  const people: BuiltPerson[] = [];

  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length) % list.length];

  const add = (cfg: Omit<PersonCfg, 'skin' | 'shirt' | 'shorts' | 'hair'> & Partial<PersonCfg>) => {
    const y = cfg.y ?? hf.heightAt(cfg.x, cfg.z);
    const person = buildPerson({
      skin: pick(C.skin),
      shirt: pick(C.shirt),
      shorts: pick(C.shorts),
      hair: pick(C.hair),
      ...cfg,
      y,
    } as PersonCfg);
    people.push(person);
    group.add(person.group);
  };

  /* ------------------------------------------------------------- the market */
  add({
    x: -6.4,
    z: streetZ(-6) + 8.4,
    yaw: Math.PI,
    pose: 'stand',
    hat: 'straw',
    shirt: 0xd8cbb2,
    shorts: 0x8a6a4a,
    scarf: true,
  });
  add({ x: 44.4, z: streetZ(44) + 8.8, yaw: Math.PI + 0.35, pose: 'stand' });
  add({ x: 95.6, z: streetZ(96) + 8.5, yaw: Math.PI - 0.4, pose: 'lean' });

  /* ---------------------------------------------------------------- the cafe */
  const cafeX = 31;
  add({ x: cafeX, z: streetZ(cafeX) + 6.2, yaw: 0.5, pose: 'sit' });
  add({ x: cafeX + 1.5, z: streetZ(cafeX) + 5.0, yaw: Math.PI + 0.2, pose: 'stand', hat: 'cap' });

  /* ------------------------------------------------------------------ pier */
  add({
    x: pierX + 0.5,
    z: pierZ + 16,
    y: deckY,
    yaw: Math.PI * 0.52,
    pose: 'lean',
    hat: 'cap',
    longHair: false,
  });
  add({ x: pierX - 0.6, z: pierZ + 33, y: deckY, yaw: 0.05, pose: 'walk', longHair: true });

  /* ----------------------------------------------------------------- beach */
  add({
    x: 15,
    z: 117.5,
    yaw: 2.3,
    pose: 'walk',
    surfboard: true,
    shirt: 0xc4674f,
    longHair: true,
    scale: 0.98,
  });
  add({ x: -17, z: 120.5, yaw: -0.9, pose: 'stand', hat: 'straw', shirt: 0x4d7d8c });

  /* ------------------------------------------------------------ bus shelter */
  add({ x: -74.2, z: 44.86, yaw: Math.PI, pose: 'sit', shirt: 0x7c8c62 });

  /* ----------------------------------------------------------- noticeboard */
  add({ x: 22.6, z: 44.9, yaw: -0.3, pose: 'stand', longHair: true, shirt: 0xc9a24f });

  /* ------------------------------------------------------- promenade bench */
  add({ x: -33.2, z: 103.78, yaw: 0.08, pose: 'sit', hat: 'cap', shirt: 0x2f6f6a });

  /* ------------------------------------------------------ fisherman on sand */
  add({
    x: -120,
    z: 110,
    yaw: 0.15,
    pose: 'lean',
    hat: 'straw',
    shirt: 0x8f5f52,
    scale: 1.03,
  });

  /* --------------------------------------------------- kid by the surf rack */
  add({ x: 63.6, z: 103.5, yaw: -0.6, pose: 'stand', shirt: 0x4d7d8c, scale: 0.82 });

  /* --------------------------------------------------------------- animate */
  let time = 0;
  return {
    group,
    update(dt: number) {
      time += dt;
      for (const p of people) {
        const breathe = Math.sin(time * 1.15 + p.phase) * 0.0035;
        p.body.scale.y = 1 + breathe;
        p.head.rotation.y = Math.sin(time * 0.27 + p.phase * 1.7) * 0.14;
        p.head.rotation.x = Math.sin(time * 0.19 + p.phase) * 0.03;
        if (p.scarf) {
          p.scarf.rotation.x = Math.sin(time * 1.9 + p.phase) * 0.16;
          p.scarf.rotation.z = Math.sin(time * 1.3 + p.phase) * 0.08;
        }
      }
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          if (Array.isArray(m)) {
            // shared material, disposed once below
          } else if (m !== material) {
            m.dispose();
          }
        }
      });
      material?.dispose();
      material = null;
    },
  };
}
