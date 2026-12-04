/**
 * Walking: acceleration, running, jumping, slope limits, wading and collision with
 * trunks and boulders. Deliberately simple and predictable — it should feel like
 * being on holiday, not like operating a vehicle.
 */
import * as THREE from 'three';
import { clamp } from '../engine/noise';
import type { Heightfield } from '../world/heightfield';
import { citySurfaceAt } from '../world/cityroads';
import type { Collider } from '../world/types';
import type { InputState } from '../engine/input';
import type { PlayerController } from './types';

export interface WalkController extends PlayerController {
  onStep?: (kind: 'sand' | 'grass' | 'water') => void;
  jump: () => void;
  lastStep: number;
}

const WALK = 2.55;
const RUN = 5.7;
const ACCEL = 16;
const AIR_ACCEL = 4.5;
const GRAVITY = 22;
const JUMP = 5.5;
const RADIUS = 0.34;

/**
 * Finds a good place to start walking: dry, gently sloping sand with the water a
 * short stroll away and the village behind you. Scans instead of hardcoding a point
 * so reshaping the island can never drop the player into the sea again.
 */
export function findBeachSpawn(hf: Heightfield): { x: number; z: number } {
  let best = { x: 0, z: 126 };
  let bestScore = -Infinity;

  for (let x = -90; x <= 90; x += 2) {
    for (let z = 100; z <= 150; z += 2) {
      const h = hf.heightAt(x, z);
      if (h < 0.65 || h > 2.3) continue;
      if (hf.slopeAt(x, z) > 0.17) continue;
      if (hf.biomeAt(x, z) === 'water') continue;

      let shore = -1;
      for (let d = 5; d < 45; d += 1) {
        if (hf.heightAt(x, z + d) < -0.35) {
          shore = d;
          break;
        }
      }
      if (shore < 9 || shore > 38) continue;

      // flat, near the middle of the cove, with a clean view of the bay
      const score =
        h * 0.4 - Math.abs(x) * 0.03 - Math.abs(shore - 20) * 0.12 - hf.slopeAt(x, z) * 8;
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
    }
  }
  return best;
}

export function createController(hf: Heightfield, colliders: Collider[]): WalkController {
  const start = findBeachSpawn(hf);
  const position = new THREE.Vector3(start.x, 0, start.z);
  position.y = Math.max(hf.heightAt(position.x, position.z), 0.04);

  const velocity = new THREE.Vector3();
  let yaw = 0.1;
  let grounded = true;
  let speed = 0;
  let wade = 0;
  let running = false;
  let stepAccum = 0;
  let lastStep = 0;
  let jumpQueued = false;

  const wish = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  /** Terrain, or the paved city surface when that is higher. */
  const groundAt = (x: number, z: number): number =>
    Math.max(hf.heightAt(x, z), citySurfaceAt(x, z));

  const api: WalkController = {
    position,
    velocity,
    get yaw() {
      return yaw;
    },
    get grounded() {
      return grounded;
    },
    get speed() {
      return speed;
    },
    get wade() {
      return wade;
    },
    get running() {
      return running;
    },
    get lastStep() {
      return lastStep;
    },
    jump() {
      if (grounded) jumpQueued = true;
    },
    update(dt: number, input: InputState, cameraYaw: number) {
      dt = Math.min(dt, 0.05);

      const ground = groundAt(position.x, position.z);
      const waterDepth = Math.max(0, -ground);
      wade = clamp(waterDepth / 1.2, 0, 1);

      const speedScale = 1 - wade * 0.62;
      const targetMax = (input.sprint ? RUN : WALK) * speedScale;

      forward.set(Math.sin(cameraYaw), 0, Math.cos(cameraYaw));
      right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      wish
        .set(0, 0, 0)
        .addScaledVector(forward, input.forward)
        .addScaledVector(right, input.right);
      if (wish.lengthSq() > 1) wish.normalize();

      // Chest-deep is as far as you go: ease back toward the shallows instead of
      // freezing in place, so the sea can never trap the player.
      if (waterDepth > 1.15) {
        const n = hf.normalAt(position.x, position.z);
        wish.x += n.x * 2.4;
        wish.z += n.z * 2.4;
        if (wish.lengthSq() > 1) wish.normalize();
        wish.multiplyScalar(0.55);
      }

      const accel = grounded ? ACCEL : AIR_ACCEL;
      const desiredX = wish.x * targetMax;
      const desiredZ = wish.z * targetMax;
      velocity.x = THREE.MathUtils.damp(velocity.x, desiredX, accel, dt);
      velocity.z = THREE.MathUtils.damp(velocity.z, desiredZ, accel, dt);

      // uphill drag
      if (grounded && wish.lengthSq() > 0.01) {
        const n = hf.normalAt(position.x, position.z);
        const uphill = Math.max(0, -n.z * wish.z - n.x * wish.x);
        if (n.y < 0.62) {
          velocity.x *= 1 - uphill * 1.4 * dt * 6;
          velocity.z *= 1 - uphill * 1.4 * dt * 6;
        }
      }

      if (input.jump && grounded) jumpQueued = true;
      if (jumpQueued) {
        velocity.y = JUMP;
        grounded = false;
        jumpQueued = false;
      }

      velocity.y -= GRAVITY * dt;
      position.addScaledVector(velocity, dt);

      // ---- terrain and pavement
      const newGround = groundAt(position.x, position.z);
      if (position.y <= newGround) {
        position.y = newGround;
        velocity.y = 0;
        grounded = true;
      } else if (grounded && velocity.y <= 0.01 && position.y - newGround < 0.42) {
        // stay glued walking downhill
        position.y = newGround;
        velocity.y = 0;
      } else if (position.y - newGround > 0.06) {
        grounded = false;
      }

      // ---- obstacles: circles for trunks and boulders, boxes for buildings
      for (const c of colliders) {
        const dx = position.x - c.x;
        const dz = position.z - c.z;
        const broad = c.r + RADIUS + 0.1;
        if (dx * dx + dz * dz > broad * broad) continue;

        if (c.box) {
          const ca = Math.cos(c.box.rot);
          const sa = Math.sin(c.box.rot);
          const lx = dx * ca + dz * sa;
          const lz = -dx * sa + dz * ca;
          const ox = c.box.hx + RADIUS - Math.abs(lx);
          const oz = c.box.hz + RADIUS - Math.abs(lz);
          if (ox > 0 && oz > 0) {
            let nlx = lx;
            let nlz = lz;
            if (ox < oz) nlx = (lx < 0 ? -1 : 1) * (c.box.hx + RADIUS);
            else nlz = (lz < 0 ? -1 : 1) * (c.box.hz + RADIUS);
            position.x = c.x + nlx * ca - nlz * sa;
            position.z = c.z + nlx * sa + nlz * ca;
            const outward = velocity.x * dx + velocity.z * dz;
            if (outward < 0) {
              velocity.x *= 0.2;
              velocity.z *= 0.2;
            }
          }
          continue;
        }

        const minDist = c.r + RADIUS;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDist * minDist && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const nz = dz / d;
          position.x = c.x + nx * minDist;
          position.z = c.z + nz * minDist;
          const outward = velocity.x * nx + velocity.z * nz;
          if (outward < 0) {
            velocity.x -= outward * nx;
            velocity.z -= outward * nz;
          }
        }
      }

      position.x = clamp(position.x, -345, 345);
      position.z = clamp(position.z, -345, 345);

      // ---- facing
      const horiz = Math.hypot(velocity.x, velocity.z);
      speed = horiz;
      running = input.sprint && horiz > WALK * 1.1;
      if (horiz > 0.35) {
        const targetYaw = Math.atan2(velocity.x, velocity.z);
        let delta = targetYaw - yaw;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        yaw += delta * Math.min(1, dt * 11);
      }

      // ---- footsteps
      stepAccum += horiz * dt;
      const stride = 0.78 + Math.min(horiz, RUN) * 0.11;
      if (grounded && stepAccum > stride) {
        stepAccum = 0;
        lastStep = performance.now();
        const biome = hf.biomeAt(position.x, position.z);
        api.onStep?.(waterDepth > 0.05 ? 'water' : biome === 'grass' ? 'grass' : 'sand');
      }
    },
    teleport(x: number, z: number) {
      position.set(x, Math.max(groundAt(x, z), 0.05), z);
      velocity.set(0, 0, 0);
    },
  } as WalkController;

  // expose the private jump hook through the public interface
  Object.defineProperty(api, 'yaw', {
    set(v: number) {
      yaw = v;
    },
    get() {
      return yaw;
    },
  });

  return api;
}
