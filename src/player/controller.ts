/**
 * Walking: acceleration, running, jumping, slope limits, wading and collision with
 * trunks and boulders. Deliberately simple and predictable — it should feel like
 * being on holiday, not like operating a vehicle.
 */
import * as THREE from 'three';
import { clamp } from '../engine/noise';
import type { Heightfield } from '../world/heightfield';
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

export function createController(hf: Heightfield, colliders: Collider[]): WalkController {
  const position = new THREE.Vector3(11, 0, 152);
  position.y = Math.max(hf.heightAt(position.x, position.z), 0.04);

  const velocity = new THREE.Vector3();
  let yaw = 0.42;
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

      const ground = hf.heightAt(position.x, position.z);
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

      // water deeper than the chest stops you
      if (waterDepth > 1.55) wish.multiplyScalar(0);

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

      // ---- terrain
      const newGround = hf.heightAt(position.x, position.z);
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

      // ---- obstacles
      for (const c of colliders) {
        const dx = position.x - c.x;
        const dz = position.z - c.z;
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
      position.set(x, Math.max(hf.heightAt(x, z), 0.05), z);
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
