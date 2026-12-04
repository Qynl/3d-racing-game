/**
 * Arcade driving. A bicycle model with real lateral grip, a handbrake that actually
 * slides, two-point collision against the world, and enough weight transfer that the
 * body squats, rolls and pitches. Tuned to feel good with a keyboard, not to simulate
 * a tyre model.
 */
import * as THREE from 'three';
import { buildCarModel } from './carmodels';
import type { CarKind, CarModel } from './cartypes';
import { citySurfaceAt } from '../world/cityroads';
import { CITY_GROUND } from '../world/cityplan';
import type { Heightfield } from '../world/heightfield';
import type { Collider } from '../world/types';
import { clamp } from '../engine/noise';

export interface CarControls {
  /** +1 throttle, -1 brake/reverse. */
  throttle: number;
  /** -1 left, +1 right. */
  steer: number;
  handbrake: boolean;
}

export interface DriveableCar {
  model: CarModel;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  /** Signed forward speed, m/s. */
  speed: number;
  steer: number;
  handbrake: boolean;
  readonly kind: CarKind;
  readonly length: number;
  readonly width: number;
  update(dt: number, controls: CarControls, hf: Heightfield, colliders: Collider[]): void;
  reset(x: number, z: number, yaw: number): void;
  /** Show a simple seated driver while the player is at the wheel. */
  setDriver(on: boolean): void;
  /** Push out of a collision with another car. */
  shove(nx: number, nz: number, force: number): void;
  onImpact?: (intensity: number) => void;
  onSkid?: (skidding: boolean) => void;
}

const TOP_SPEED: Record<CarKind, number> = {
  sedan: 33,
  hatch: 31,
  pickup: 30,
  sports: 40,
  taxi: 33,
  police: 38,
  van: 27,
};

const ACCEL: Record<CarKind, number> = {
  sedan: 11,
  hatch: 10.5,
  pickup: 9.5,
  sports: 15.5,
  taxi: 11,
  police: 14,
  van: 8,
};

const RADIUS = 0.86;

export function createCar(kind: CarKind, color: number): DriveableCar {
  const model = buildCarModel(kind, color);
  const { dims } = model;
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();

  // A seated driver, shown only while the player is in the car. Without it the
  // chase camera looks straight into an empty cockpit.
  const driver = new THREE.Group();
  {
    const skin = new THREE.MeshStandardMaterial({ color: 0xb9805a, roughness: 0.85 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xf1e4c8, roughness: 0.9 });
    const straw = new THREE.MeshStandardMaterial({ color: 0xcdb283, roughness: 0.95 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.108, 12, 9), skin);
    head.position.y = 0.2;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.36, 0.24), shirt);
    torso.position.y = -0.02;
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.12), skin);
    armL.position.set(-0.23, 0.02, 0.12);
    armL.rotation.x = -0.5;
    const armR = armL.clone();
    armR.position.x = 0.23;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14), straw);
    brim.position.y = 0.28;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.115, 0.1, 12), straw);
    crown.position.y = 0.33;
    driver.add(head, torso, armL, armR, brim, crown);
    driver.position.set(-dims.width * 0.16, dims.height * 0.6, 0.04);
    driver.visible = false;
    model.root.add(driver);
  }

  let yaw = 0;
  let steer = 0;
  let speed = 0;
  let handbrake = false;
  let pitch = 0;
  let roll = 0;
  let skidding = false;
  let impactCooldown = 0;

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const groundAt = (x: number, z: number): number =>
    Math.max(hfHeight(x, z), citySurfaceAt(x, z));

  // `hf` is only known at update time; this closure lets groundAt stay cheap.
  let hfHeight: (x: number, z: number) => number = () => 4.3;

  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmp = new THREE.Vector3();

  const car: DriveableCar = {
    model,
    position,
    velocity,
    get yaw() {
      return yaw;
    },
    set yaw(v: number) {
      yaw = v;
    },
    get speed() {
      return speed;
    },
    get steer() {
      return steer;
    },
    get handbrake() {
      return handbrake;
    },
    kind,
    length: dims.length,
    width: dims.width,
    setDriver(on) {
      driver.visible = on;
    },
    update(dt, controls, hf, colliders) {
      dt = Math.min(dt, 0.05);
      hfHeight = (x, z) => hf.heightAt(x, z);
      impactCooldown = Math.max(0, impactCooldown - dt);

      forward.set(Math.sin(yaw), 0, Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));

      let vF = velocity.x * forward.x + velocity.z * forward.z;
      let vL = velocity.x * right.x + velocity.z * right.z;

      /* ------------------------------------------------------------ steering */
      const absSpeed = Math.abs(vF);
      const steerRange = THREE.MathUtils.lerp(0.52, 0.13, clamp(absSpeed / 30, 0, 1));
      steer = THREE.MathUtils.damp(steer, controls.steer * steerRange, 8.5, dt);

      // Lateral acceleration ceiling keeps high-speed turns sane.
      let yawRate = (vF / dims.wheelBase) * Math.tan(steer);
      const maxYaw = 8.5 / Math.max(4, absSpeed);
      yawRate = clamp(yawRate, -maxYaw, maxYaw);
      if (handbrake) yawRate *= 1.65;

      /* ------------------------------------------------------------- engine */
      const top = TOP_SPEED[kind];
      const accel = ACCEL[kind];
      const throttle = controls.throttle;

      if (throttle > 0.02) {
        if (vF < -0.6) {
          vF += 20 * throttle * dt; // braking out of reverse
        } else {
          const falloff = 1 - clamp(vF / top, 0, 1) * 0.82;
          vF += accel * throttle * falloff * dt;
        }
      } else if (throttle < -0.02) {
        if (vF > 0.6) {
          vF += 22 * throttle * dt; // brake
        } else {
          const falloff = 1 - clamp(-vF / 9, 0, 1) * 0.9;
          vF += accel * 0.62 * throttle * falloff * dt;
        }
      }

      // rolling resistance + aero drag
      const drag = 0.32 + Math.abs(vF) * 0.012;
      vF *= Math.exp(-(throttle === 0 ? 0.55 : drag) * dt);
      vF = clamp(vF, -9, top * 1.04);

      /* ------------------------------------------------------------- grip */
      const grip = handbrake ? 1.9 : 9.5;
      vL *= Math.exp(-grip * dt);
      // A little of the yaw rate turns into slide, which is what makes drifting feel
      // like drifting rather than like turning on rails.
      if (absSpeed > 4) vL -= yawRate * absSpeed * (handbrake ? 0.22 : 0.045) * dt * 8;

      const wasSkidding = skidding;
      skidding = (handbrake && absSpeed > 4) || Math.abs(vL) > 2.6;
      if (skidding !== wasSkidding) car.onSkid?.(skidding);

      yaw += yawRate * dt;

      /* ------------------------------------------------------------- water */
      const here = groundAt(position.x, position.z);
      if (here < 0.12) {
        const n = hf.normalAt(position.x, position.z);
        vF *= Math.exp(-2.2 * dt);
        velocity.x -= n.x * 6 * dt;
        velocity.z -= n.z * 6 * dt;
      }

      /* -------------------------------------------------------------- move */
      forward.set(Math.sin(yaw), 0, Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      velocity.set(forward.x * vF + right.x * vL, 0, forward.z * vF + right.z * vL);

      // Substep the sweep: at 40 m/s a single 50 ms step covers two metres, which is
      // enough to tunnel straight through a kerb wall or a railing.
      const travel = Math.hypot(velocity.x, velocity.z) * dt;
      const steps = Math.min(6, Math.max(1, Math.ceil(travel / 0.42)));
      let hit = 0;
      for (let step = 0; step < steps; step++) {
        position.x += (velocity.x * dt) / steps;
        position.z += (velocity.z * dt) / steps;
        for (const axial of [1.02, -1.02]) {
        const cx = position.x + forward.x * axial;
        const cz = position.z + forward.z * axial;
        for (const c of colliders) {
          const dx = cx - c.x;
          const dz = cz - c.z;
          const broad = c.r + RADIUS + 0.2;
          if (dx * dx + dz * dz > broad * broad) continue;
          if (c.h !== undefined && c.h < 0.35) continue;

          let nx = 0;
          let nz = 0;
          let depth = 0;
          if (c.box) {
            const ca = Math.cos(c.box.rot);
            const sa = Math.sin(c.box.rot);
            const lx = dx * ca + dz * sa;
            const lz = -dx * sa + dz * ca;
            const ox = c.box.hx + RADIUS - Math.abs(lx);
            const oz = c.box.hz + RADIUS - Math.abs(lz);
            if (ox <= 0 || oz <= 0) continue;
            if (ox < oz) {
              const s = lx < 0 ? -1 : 1;
              nx = s * ca;
              nz = s * sa;
              depth = ox;
            } else {
              const s = lz < 0 ? -1 : 1;
              nx = -s * sa;
              nz = s * ca;
              depth = oz;
            }
          } else {
            const d = Math.hypot(dx, dz);
            const min = c.r + RADIUS;
            if (d >= min || d < 1e-5) continue;
            nx = dx / d;
            nz = dz / d;
            depth = min - d;
          }
          position.x += nx * depth;
          position.z += nz * depth;
          const into = velocity.x * nx + velocity.z * nz;
          if (into < 0) {
            velocity.x -= into * nx * 1.15;
            velocity.z -= into * nz * 1.15;
            hit = Math.max(hit, Math.min(1, -into / 14));
          }
        }
        }
      }

      const after = velocity.x * forward.x + velocity.z * forward.z;
      speed = after;
      if (hit > 0.05 && impactCooldown <= 0) {
        impactCooldown = 0.35;
        car.onImpact?.(hit);
      }
      // Scrub speed on contact so you cannot grind along a wall at full throttle.
      if (hit > 0) {
        velocity.x *= 0.86;
        velocity.z *= 0.86;
      }

      /* ----------------------------------------------------------- placement */
      const gy = groundAt(position.x, position.z);
      const ahead = groundAt(position.x + forward.x * 1.5, position.z + forward.z * 1.5);
      const behind = groundAt(position.x - forward.x * 1.5, position.z - forward.z * 1.5);
      const left = groundAt(position.x - right.x * 1.0, position.z - right.z * 1.0);
      const rightH = groundAt(position.x + right.x * 1.0, position.z + right.z * 1.0);

      const targetPitch = clamp(Math.atan2(ahead - behind, 3.0), -0.22, 0.22);
      const targetRoll = clamp(Math.atan2(left - rightH, 2.0), -0.18, 0.18);
      pitch = THREE.MathUtils.damp(pitch, targetPitch, 9, dt);
      roll = THREE.MathUtils.damp(roll, targetRoll, 9, dt);

      position.y = gy;
      euler.set(pitch, yaw, roll, 'YXZ');
      model.root.quaternion.setFromEuler(euler);
      model.root.position.copy(position);

      /* --------------------------------------------------------------- body */
      const accelFeel = clamp((controls.throttle > 0 ? -1 : 0) * 0.02 + vF * 0.0006, -0.05, 0.05);
      model.body.rotation.x = THREE.MathUtils.damp(model.body.rotation.x, accelFeel, 6, dt);
      const bodyRoll = clamp(-(yawRate * vF) * 0.006 - vL * 0.02, -0.09, 0.09);
      model.body.rotation.z = THREE.MathUtils.damp(model.body.rotation.z, bodyRoll, 7, dt);
      model.body.position.y =
        0.55 + Math.sin(performance.now() * 0.012) * Math.min(0.012, absSpeed * 0.0008);

      /* -------------------------------------------------------------- wheels */
      const spin = (vF * dt) / Math.max(0.2, dims.wheelRadius);
      for (let i = 0; i < model.wheels.length; i++) {
        const w = model.wheels[i];
        w.rotation.x -= spin;
        w.rotation.z = 0;
        if (model.frontWheels.includes(w)) w.rotation.y = steer;
      }

      /* -------------------------------------------------------------- lights */
      const braking = controls.throttle < -0.05 || handbrake;
      for (const lamp of model.brakeLights) {
        const mat = lamp.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = THREE.MathUtils.damp(
          mat.emissiveIntensity,
          braking ? 3.2 : 0.35,
          14,
          dt,
        );
      }
      handbrake = controls.handbrake;

      void tmp;
    },
    reset(x, z, yawValue) {
      position.set(x, CITY_GROUND, z);
      velocity.set(0, 0, 0);
      yaw = yawValue;
      steer = 0;
      speed = 0;
      handbrake = false;
      pitch = 0;
      roll = 0;
      model.root.position.copy(position);
      model.root.rotation.set(0, yawValue, 0);
      driver.visible = false;
    },
    shove(nx, nz, force) {
      velocity.x += nx * force;
      velocity.z += nz * force;
    },
  };

  return car;
}
