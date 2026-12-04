/**
 * Traffic signals: the state machine behind the mast heads, and the lens glow that
 * tells the player (and the traffic AI) who has the right of way.
 *
 * The masts themselves are built by `cityfurniture` from the city plan, which records
 * every lens position in `SIGNAL_HEADS`. This module reads that registry, owns the
 * timing cycle, and paints an instanced set of lens discs in front of the baked ones
 * so the lights actually change colour. `nextStop()` is what the traffic AI uses to
 * find its stop line.
 *
 * Cycle: 11 s green, 2.5 s amber, 1.5 s all-red, alternating between the east–west
 * and north–south movements. Each junction gets a deterministic offset so the grid
 * runs as a wave rather than blinking in unison.
 */
import * as THREE from 'three';
import { ROADS } from '../world/cityplan';
import { SIGNAL_HEADS } from '../world/cityfurniture';

export interface Signals {
  group: THREE.Group;
  update(dt: number): void;
  /** True when a vehicle inside this junction box may proceed on that axis. */
  allows(axis: 'x' | 'z', x: number, z: number): boolean;
  /**
   * Distance from (x, z) to the stop line of the next junction ahead on this heading,
   * or Infinity when the way is clear. Returns 0 or a negative value once the vehicle
   * is already inside the box.
   */
  nextStop(axis: 'x' | 'z', x: number, z: number, dirX: number, dirZ: number): number;
}

type Lamp = 'green' | 'amber' | 'red';

const GREEN = 6.5;
const AMBER = 1.4;
const ALL_RED = 0.6;
const HALF = GREEN + AMBER + ALL_RED;
const CYCLE = HALF * 2;

const LENS_RED = 0xff2a1a;
const LENS_AMBER = 0xffab26;
const LENS_GREEN = 0x36f27c;
const LENS_OFF = 0x0b0e0c;

const UP = new THREE.Vector3(0, 1, 0);

interface Junction {
  x: number;
  z: number;
  nsHalf: number;
  ewHalf: number;
  offset: number;
}

function lampFor(j: Junction, axis: 'x' | 'z', clock: number): Lamp {
  const t = (clock + j.offset) % CYCLE;
  const nsFirst = t < HALF;
  const local = t % HALF;
  const own: Lamp = local < GREEN ? 'green' : local < GREEN + AMBER ? 'amber' : 'red';
  const mine = axis === 'z' ? nsFirst : !nsFirst;
  return mine ? own : 'red';
}

export function createSignals(): Signals {
  const group = new THREE.Group();
  group.name = 'traffic-signals';

  const ew = ROADS.filter((r) => r.axis === 'x');
  const ns = ROADS.filter((r) => r.axis === 'z');
  const junctions: Junction[] = [];
  for (const n of ns) {
    for (const e of ew) {
      // Green wave along the east–west streets: a car doing ~29 km/h meets the next
      // light just as it turns green. Each row gets a small extra offset so the grid
      // still feels independent rather than mechanical.
      const wave = ((-n.center / 8) % CYCLE + CYCLE) % CYCLE;
      junctions.push({
        x: n.center,
        z: e.center,
        nsHalf: n.width / 2,
        ewHalf: e.width / 2,
        offset: (wave + Math.abs(e.center) * 0.09) % CYCLE,
      });
    }
  }

  /* --------------------------------------------------------- lens overlay */

  const headCount = SIGNAL_HEADS.length;
  const headJunction: Array<Junction | null> = new Array(headCount).fill(null);
  let lens: THREE.InstancedMesh | null = null;

  if (headCount > 0) {
    const geo = new THREE.CircleGeometry(0.126, 12);
    const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
    mat.name = 'signal-lens';
    lens = new THREE.InstancedMesh(geo, mat, headCount * 3);
    lens.name = 'signal-lenses';
    lens.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    lens.frustumCulled = false;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const color = new THREE.Color();

    for (let i = 0; i < headCount; i++) {
      const h = SIGNAL_HEADS[i];
      let best = 900;
      let found: Junction | null = null;
      for (const j of junctions) {
        const d = (h.x - j.x) * (h.x - j.x) + (h.z - j.z) * (h.z - j.z);
        if (d < best) {
          best = d;
          found = j;
        }
      }
      headJunction[i] = found;

      q.setFromAxisAngle(UP, h.yaw);
      const nx = Math.sin(h.yaw);
      const nz = Math.cos(h.yaw);
      for (let l = 0; l < 3; l++) {
        p.set(h.x + nx * 0.172, h.y + 0.31 - l * 0.31, h.z + nz * 0.172);
        m.compose(p, q, one);
        lens.setMatrixAt(i * 3 + l, m);
        lens.setColorAt(i * 3 + l, color.setHex(LENS_OFF));
      }
    }
    lens.instanceMatrix.needsUpdate = true;
    if (lens.instanceColor) lens.instanceColor.needsUpdate = true;
    group.add(lens);
  }

  const tmpColor = new THREE.Color();

  function updateLenses(): void {
    if (!lens) return;
    for (let i = 0; i < headCount; i++) {
      const j = headJunction[i];
      if (!j) continue;
      const h = SIGNAL_HEADS[i];
      const lamp = lampFor(j, h.phase === 0 ? 'x' : 'z', clock);
      const on = lamp === 'green' ? LENS_GREEN : lamp === 'amber' ? LENS_AMBER : LENS_RED;
      for (let l = 0; l < 3; l++) {
        const lit =
          (l === 0 && lamp === 'red') ||
          (l === 1 && lamp === 'amber') ||
          (l === 2 && lamp === 'green');
        lens.setColorAt(i * 3 + l, tmpColor.setHex(lit ? on : LENS_OFF));
      }
    }
    if (lens.instanceColor) lens.instanceColor.needsUpdate = true;
  }

  /* -------------------------------------------------------------- controller */

  let clock = 0;
  let lastStep = -1;

  function allows(axis: 'x' | 'z', x: number, z: number): boolean {
    for (const j of junctions) {
      if (Math.abs(x - j.x) <= j.nsHalf + 1.2 && Math.abs(z - j.z) <= j.ewHalf + 1.2) {
        return lampFor(j, axis, clock) === 'green';
      }
    }
    return true;
  }

  function nextStop(
    axis: 'x' | 'z',
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
  ): number {
    let best = Infinity;
    if (axis === 'x') {
      const dir = dirX >= 0 ? 1 : -1;
      for (const j of junctions) {
        if (Math.abs(z - j.z) > j.ewHalf + 3) continue;
        const line = j.x - dir * (j.nsHalf + 0.8);
        const d = (line - x) * dir;
        if (d < -0.4 || d > 32) continue;
        if (lampFor(j, 'x', clock) === 'green') continue;
        if (d < best) best = d;
      }
    } else {
      const dir = dirZ >= 0 ? 1 : -1;
      for (const j of junctions) {
        if (Math.abs(x - j.x) > j.nsHalf + 3) continue;
        const line = j.z - dir * (j.ewHalf + 0.8);
        const d = (line - z) * dir;
        if (d < -0.4 || d > 32) continue;
        if (lampFor(j, 'z', clock) === 'green') continue;
        if (d < best) best = d;
      }
    }
    return best;
  }

  return {
    group,
    update(dt: number) {
      clock += dt;
      // The lamp colours only change four times a second; repainting 500 instances
      // every frame would be pure waste.
      const step = Math.floor(clock * 8);
      if (step !== lastStep) {
        lastStep = step;
        updateLenses();
      }
    },
    allows,
    nextStop,
  };
}
