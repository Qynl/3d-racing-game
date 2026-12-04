/**
 * Kōlea Bay Police Department.
 *
 * Reckless driving builds heat; heat becomes stars; stars put cruisers on your tail.
 * The pursuit is deliberately readable: cruisers aim ahead of you, refuse to drive
 * through buildings, hold a respectful eight metres when you are on foot, and give up
 * if they lose sight of you for twelve seconds. No weapons, no shooting — you get
 * chased, and if they pin you at walking pace you get busted and fined.
 */
import * as THREE from 'three';
import { buildCarModel } from './carmodels';
import type { CarModel } from './cartypes';
import { addBlip, hud, setWanted, toast, type Blip } from './hudstate';
import { ROADS, nearestRoad } from '../world/cityplan';
import { citySurfaceAt } from '../world/cityroads';
import type { Heightfield } from '../world/heightfield';
import type { Collider } from '../world/types';

export interface PoliceSystem {
  group: THREE.Group;
  update(dt: number, view: { x: number; z: number; inVehicle: boolean; speed: number }): void;
  /** Reckless driving, crashes, speeding past a cruiser. */
  addHeat(amount: number): void;
  clearWanted(): void;
  readonly wanted: number;
  onSiren?: (on: boolean) => void;
  onBusted?: () => void;
  dispose(): void;
}

const MAX_COPS = 3;
const CRUISER_PAINT = 0xf4f2ea;
const BUST_RADIUS = 3.6;
const BUST_TIME = 1.2;
const SEEN_RADIUS = 45;
const ESCAPE_TIME = 12;

interface Pt {
  x: number;
  z: number;
}

interface Cruiser {
  model: CarModel;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  alive: boolean;
  sirenMats: THREE.MeshStandardMaterial[];
  brakeMats: THREE.MeshStandardMaterial[];
  blip: Blip | null;
  releaseBlip: (() => void) | null;
  phase: number;
  stuck: number;
  avoidSign: number;
  route: Pt[];
  routeIndex: number;
  routeT: number;
  goalX: number;
  goalZ: number;
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.damp(current, target, lambda, dt);
}

/** Point-in-collider test, padded by a vehicle radius. */
function blocks(c: Collider, x: number, z: number, pad: number): boolean {
  const dx = x - c.x;
  const dz = z - c.z;
  if (c.box) {
    const ca = Math.cos(c.box.rot);
    const sa = Math.sin(c.box.rot);
    const lx = dx * ca + dz * sa;
    const lz = -dx * sa + dz * ca;
    return Math.abs(lx) < c.box.hx + pad && Math.abs(lz) < c.box.hz + pad;
  }
  return dx * dx + dz * dz < (c.r + pad) * (c.r + pad);
}

/* ------------------------------------------------------- grid navigation */

const NODE_X = ROADS.filter((r) => r.axis === 'z')
  .map((r) => r.center)
  .sort((a, b) => a - b);
const NODE_Z = ROADS.filter((r) => r.axis === 'x')
  .map((r) => r.center)
  .sort((a, b) => a - b);

function nearestIndex(list: number[], v: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const d = Math.abs(list[i] - v);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Route along the street grid: one L-shaped leg through the intersection nodes,
 * then a short final run at the target. Because the nodes sit on real roads this
 * keeps cruisers on asphalt instead of ploughing through shopfronts.
 */
function buildRoute(sx: number, sz: number, syaw: number, tx: number, tz: number): Pt[] {
  let ci = nearestIndex(NODE_X, sx);
  let cj = nearestIndex(NODE_Z, sz);
  const ti = nearestIndex(NODE_X, tx);
  const tj = nearestIndex(NODE_Z, tz);
  const pts: Pt[] = [];

  const alongX = Math.abs(Math.sin(syaw)) >= Math.abs(Math.cos(syaw));
  const stepX = () => {
    while (ci !== ti) {
      ci += Math.sign(ti - ci);
      pts.push({ x: NODE_X[ci], z: NODE_Z[cj] });
    }
  };
  const stepZ = () => {
    while (cj !== tj) {
      cj += Math.sign(tj - cj);
      pts.push({ x: NODE_X[ci], z: NODE_Z[cj] });
    }
  };
  if (alongX) {
    stepX();
    stepZ();
  } else {
    stepZ();
    stepX();
  }

  // Replace the last node with the live target, so they leave the road for the
  // final few metres — that is what makes a GTA chase feel like a chase.
  pts.push({ x: tx, z: tz });
  return pts;
}

function pickSpawn(
  px: number,
  pz: number,
  minDist: number,
  maxDist: number,
  taken: Pt[],
): { x: number; z: number; yaw: number } {
  let best: { x: number; z: number; yaw: number; score: number } | null = null;
  for (const road of ROADS) {
    const step = 14;
    for (let t = 4; t <= road.to - road.from - 4; t += step) {
      const along = road.from + t;
      const sx = road.axis === 'x' ? along : road.center;
      const sz = road.axis === 'x' ? road.center : along;
      const p = nearestRoad(sx, sz);
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < minDist || d > maxDist) continue;
      let clear = true;
      for (const o of taken) {
        if (Math.hypot(o.x - p.x, o.z - p.z) < 22) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      const score = Math.abs(d - 85);
      if (!best || score < best.score) best = { x: p.x, z: p.z, yaw: p.yaw, score };
    }
  }
  if (best) return { x: best.x, z: best.z, yaw: best.yaw };
  const fallback = nearestRoad(px + 70, pz + 60);
  return { x: fallback.x, z: fallback.z, yaw: fallback.yaw };
}

export function createPolice(
  scene: THREE.Scene,
  hf: Heightfield,
  colliders: Collider[],
): PoliceSystem {
  const group = new THREE.Group();
  group.name = 'police';
  scene.add(group);

  const groundAt = (x: number, z: number): number =>
    Math.max(hf.heightAt(x, z), citySurfaceAt(x, z));

  const cruisers: Cruiser[] = [];
  const rng = (() => {
    let s = 0x9e3779b9;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();

  let unseen = 0;
  let bustTimer = 0;
  let sirenState = false;
  let disposed = false;

  function buildCruiser(): Cruiser {
    const model = buildCarModel('police', CRUISER_PAINT, rng);
    model.root.visible = false;
    model.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!(mesh as THREE.Mesh).isMesh) return;
      const mat = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) return;
      if (mat.name !== 'siren-red' && mat.name !== 'siren-blue') return;
      const clone = (mat as THREE.MeshStandardMaterial).clone();
      clone.emissiveIntensity = 0.4;
      mesh.material = clone;
    });
    const sirenMats: THREE.MeshStandardMaterial[] = [];
    model.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!(mesh as THREE.Mesh).isMesh) return;
      const mat = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) return;
      if (mat.name === 'siren-red' || mat.name === 'siren-blue') {
        sirenMats.push(mat as THREE.MeshStandardMaterial);
      }
    });
    const brakeMats = model.brakeLights
      .map((m) => m.material as THREE.Material | THREE.Material[])
      .filter((m): m is THREE.MeshStandardMaterial => !Array.isArray(m))
      .map((m) => m as THREE.MeshStandardMaterial);

    return {
      model,
      x: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      alive: false,
      sirenMats,
      brakeMats,
      blip: null,
      releaseBlip: null,
      phase: rng() * Math.PI * 2,
      stuck: 0,
      avoidSign: rng() < 0.5 ? -1 : 1,
      route: [],
      routeIndex: 0,
      routeT: 0,
      goalX: 0,
      goalZ: 0,
    };
  }

  const pool: Cruiser[] = [];
  for (let i = 0; i < MAX_COPS; i++) pool.push(buildCruiser());

  function spawn(c: Cruiser, px: number, pz: number): void {
    const taken = cruisers.filter((o) => o !== c && o.alive).map((o) => ({ x: o.x, z: o.z }));
    const p = pickSpawn(px, pz, 62, 165, taken);
    c.x = p.x;
    c.z = p.z;
    c.yaw = Math.atan2(px - c.x, pz - c.z);
    c.speed = 6;
    c.alive = true;
    c.stuck = 0;
    c.route = buildRoute(c.x, c.z, c.yaw, px, pz);
    c.routeIndex = 0;
    c.routeT = 0;
    c.goalX = px;
    c.goalZ = pz;
    c.model.root.visible = true;
    c.releaseBlip?.();
    const blip: Blip = { x: c.x, z: c.z, kind: 'police', label: 'Police' };
    c.blip = blip;
    c.releaseBlip = addBlip(blip);
    c.model.root.position.set(c.x, groundAt(c.x, c.z), c.z);
    c.model.root.rotation.y = c.yaw;
    group.add(c.model.root);
  }

  function despawn(c: Cruiser): void {
    c.alive = false;
    c.speed = 0;
    c.model.root.visible = false;
    c.model.root.removeFromParent();
    c.releaseBlip?.();
    c.releaseBlip = null;
    c.blip = null;
  }

  function ensureCount(count: number, px: number, pz: number): void {
    let live = 0;
    for (const c of cruisers) if (c.alive) live++;
    if (live < count) {
      for (const c of pool) {
        if (live >= count) break;
        if (c.alive) continue;
        if (!cruisers.includes(c)) cruisers.push(c);
        spawn(c, px, pz);
        live++;
      }
    } else if (live > count) {
      for (let i = cruisers.length - 1; i >= 0 && live > count; i--) {
        if (cruisers[i].alive) {
          despawn(cruisers[i]);
          live--;
        }
      }
    }
  }

  function drive(c: Cruiser, dt: number, view: { x: number; z: number; inVehicle: boolean }): void {
    const dx = view.x - c.x;
    const dz = view.z - c.z;
    const dist = Math.hypot(dx, dz);

    // Re-plan when the player has moved far from the last goal, or the route ran out.
    c.routeT += dt;
    const goalMoved = Math.hypot(view.x - c.goalX, view.z - c.goalZ);
    if (c.route.length === 0 || c.routeIndex >= c.route.length || (goalMoved > 16 && c.routeT > 1.6)) {
      c.route = buildRoute(c.x, c.z, c.yaw, view.x, view.z);
      c.routeIndex = 0;
      c.routeT = 0;
      c.goalX = view.x;
      c.goalZ = view.z;
    }

    const wp = c.route[Math.min(c.routeIndex, c.route.length - 1)];
    const finalLeg = c.routeIndex >= c.route.length - 1;
    if (!finalLeg && Math.hypot(wp.x - c.x, wp.z - c.z) < 7.5) {
      c.routeIndex++;
    }
    const target = c.route[Math.min(c.routeIndex, c.route.length - 1)];

    const desiredYaw = Math.atan2(target.x - c.x, target.z - c.z);
    let diff = wrapAngle(desiredYaw - c.yaw);

    // Probe the road ahead for walls, and steer away from anything solid.
    const probeDist = 5 + Math.min(7, c.speed * 0.35);
    const probeX = c.x + Math.sin(c.yaw) * probeDist;
    const probeZ = c.z + Math.cos(c.yaw) * probeDist;
    let blocked = false;
    for (const col of colliders) {
      if (col.h !== undefined && col.h < 0.9) continue;
      const bdx = col.x - c.x;
      const bdz = col.z - c.z;
      if (bdx * bdx + bdz * bdz > (col.r + 12) * (col.r + 12)) continue;
      if (blocks(col, probeX, probeZ, 1.2)) {
        blocked = true;
        break;
      }
    }
    if (blocked) diff += c.avoidSign * 1.15;

    const agility = 1.5 + hud.wanted * 0.22;
    const speedFactor = 0.55 + Math.min(1, c.speed / 22) * 0.75;
    const maxTurn = agility * speedFactor;
    c.yaw += clamp(diff, -maxTurn * dt, maxTurn * dt);
    c.yaw = wrapAngle(c.yaw);

    let want = view.inVehicle ? 18 + hud.wanted * 2.8 : 11;
    want *= 1 - Math.min(0.7, Math.abs(diff) * 0.65);
    if (blocked) want *= 0.4;
    // Turning into the final leg or a sharp node: slow down like a real driver.
    if (!finalLeg && Math.hypot(target.x - c.x, target.z - c.z) < 15) want = Math.min(want, 12);
    if (view.inVehicle && dist < 7) want = Math.min(want, 4);
    if (!view.inVehicle && dist < 8) want = 0;

    c.speed = damp(c.speed, want, blocked ? 5 : 2.8, dt);
    const braking = want < c.speed - 1;

    // Integrate and resolve against the world so a cruiser can never enter a shop.
    const nx = c.x + Math.sin(c.yaw) * c.speed * dt;
    const nz = c.z + Math.cos(c.yaw) * c.speed * dt;
    c.x = nx;
    c.z = nz;

    for (const col of colliders) {
      if (col.h !== undefined && col.h < 0.9) continue;
      const ddx = c.x - col.x;
      const ddz = c.z - col.z;
      const broad = col.r + 3.2;
      if (ddx * ddx + ddz * ddz > broad * broad) continue;
      if (!blocks(col, c.x, c.z, 1.25)) continue;

      if (col.box) {
        const ca = Math.cos(col.box.rot);
        const sa = Math.sin(col.box.rot);
        const lx = ddx * ca + ddz * sa;
        const lz = -ddx * sa + ddz * ca;
        const ox = col.box.hx + 1.25 - Math.abs(lx);
        const oz = col.box.hz + 1.25 - Math.abs(lz);
        let nlx = lx;
        let nlz = lz;
        if (ox < oz) nlx = (lx < 0 ? -1 : 1) * (col.box.hx + 1.25);
        else nlz = (lz < 0 ? -1 : 1) * (col.box.hz + 1.25);
        c.x = col.x + nlx * ca - nlz * sa;
        c.z = col.z + nlx * sa + nlz * ca;
      } else {
        const d = Math.hypot(ddx, ddz) || 1;
        c.x = col.x + (ddx / d) * (col.r + 1.25);
        c.z = col.z + (ddz / d) * (col.r + 1.25);
      }
      c.speed *= 0.25;
      c.stuck += dt * 0.6;
    }

    if (c.speed < 1.2 && dist > 24) c.stuck += dt;
    else c.stuck = Math.max(0, c.stuck - dt * 1.5);

    if (c.stuck > 4) {
      spawn(c, view.x, view.z);
      return;
    }

    if (c.blip) {
      c.blip.x = c.x;
      c.blip.z = c.z;
    }

    const y = groundAt(c.x, c.z);
    c.model.root.position.set(c.x, y, c.z);
    c.model.root.rotation.y = c.yaw;

    // Wheels: spin with speed, front pair steers into the turn.
    const radius = c.model.dims.wheelRadius;
    for (const w of c.model.wheels) w.rotation.x += (c.speed * dt) / radius;
    const steer = clamp(diff, -0.5, 0.5);
    for (const w of c.model.frontWheels) w.rotation.y = steer;

    // Weight transfer: nose lifts under power, dips under braking, leans in turns.
    c.model.body.rotation.x = damp(
      c.model.body.rotation.x,
      braking ? 0.028 : -0.012,
      6,
      dt,
    );
    c.model.body.rotation.z = damp(c.model.body.rotation.z, -steer * 0.09, 5, dt);

    const light = braking || c.speed < 1 ? 2.4 : 0.55;
    for (const m of c.brakeMats) m.emissiveIntensity = light;
  }

  function updateSiren(c: Cruiser, dt: number): void {
    const active = hud.wanted > 0 && c.alive;
    if (!active) {
      for (const m of c.sirenMats) m.emissiveIntensity = 0.25;
      return;
    }
    c.phase += dt * 11;
    const flip = Math.sin(c.phase) > 0;
    for (const m of c.sirenMats) {
      const isRed = m.name === 'siren-red';
      m.emissiveIntensity = (isRed ? flip : !flip) ? 4.2 : 0.28;
    }
  }

  const system: PoliceSystem = {
    group,

    get wanted() {
      return hud.wanted;
    },

    addHeat(amount: number) {
      hud.heat = clamp(hud.heat + amount, 0, 5);
      const stars = Math.max(1, Math.ceil(hud.heat - 0.001));
      if (stars > hud.wanted) setWanted(stars);
      unseen = 0;
    },

    clearWanted() {
      hud.heat = 0;
      setWanted(0);
      unseen = 0;
      bustTimer = 0;
      for (const c of cruisers) if (c.alive) despawn(c);
      if (sirenState) {
        sirenState = false;
        system.onSiren?.(false);
      }
    },

    onSiren: undefined,
    onBusted: undefined,

    update(dt, view) {
      if (disposed) return;
      dt = Math.min(dt, 0.05);

      hud.heat = clamp(hud.heat, 0, 5);
      const stars = Math.max(0, Math.min(5, Math.ceil(hud.heat - 0.001)));
      if (stars !== hud.wanted) setWanted(stars);

      const wantedCount = Math.min(MAX_COPS, Math.max(0, stars));
      ensureCount(wantedCount, view.x, view.z);

      let nearest = Infinity;
      let nearestAlive: Cruiser | null = null;
      for (const c of cruisers) {
        if (!c.alive) continue;
        drive(c, dt, view);
        if (!c.alive) continue;
        updateSiren(c, dt);
        const d = Math.hypot(c.x - view.x, c.z - view.z);
        if (d < nearest) {
          nearest = d;
          nearestAlive = c;
        }
        if (d > 280) {
          // Lost beyond the horizon: recycle it closer.
          spawn(c, view.x, view.z);
        }
      }

      // Escape timer: twelve seconds out of sight and the heat starts to fall.
      if (stars > 0) {
        if (nearest < SEEN_RADIUS) unseen = 0;
        else unseen += dt;
        if (unseen > ESCAPE_TIME) {
          hud.heat = Math.max(0, hud.heat - dt * 0.55);
          if (hud.heat <= 0.001) {
            hud.heat = 0;
            setWanted(0);
            toast('You lost them', 2200);
          }
        }
      } else {
        unseen = 0;
      }

      // Busted: pinned at walking pace with a cruiser on your bumper.
      const canBust = view.inVehicle && nearestAlive !== null && nearest < BUST_RADIUS;
      if (canBust && view.speed < 4) bustTimer += dt;
      else bustTimer = Math.max(0, bustTimer - dt * 1.6);

      if (bustTimer >= BUST_TIME) {
        bustTimer = 0;
        hud.cash = Math.max(0, hud.cash - 200);
        toast('BUSTED — $200 fine', 3800);
        system.clearWanted();
        system.onBusted?.();
      }

      const sirenOn = stars > 0 && nearest < 150;
      if (sirenOn !== sirenState) {
        sirenState = sirenOn;
        system.onSiren?.(sirenOn);
      }
    },

    dispose() {
      disposed = true;
      system.clearWanted();
      for (const c of cruisers) {
        c.releaseBlip?.();
        c.releaseBlip = null;
        c.blip = null;
      }
      group.clear();
      group.removeFromParent();
    },
  };

  return system;
}
