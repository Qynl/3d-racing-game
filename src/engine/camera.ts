/**
 * Third-person camera with a spring follow, look-ahead, sprint FOV, gentle roll and
 * terrain-aware pull-in. Also drives the slow opening dolly over the cove.
 */
import * as THREE from 'three';
import type { Heightfield } from '../world/heightfield';
import type { InputState } from './input';
import type { Collider } from '../world/types';

export interface PlayerFrame {
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  grounded: boolean;
  verticalVel: number;
  head: THREE.Vector3;
}

export interface CarView {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
}

export interface CameraRig {
  camera: THREE.PerspectiveCamera;
  yaw: number;
  pitch: number;
  mode: 'third' | 'first';
  update(dt: number, player: PlayerFrame, input: InputState): void;
  /** Low chase camera for driving. Pass snap on the frame the player gets in. */
  updateCar(dt: number, car: CarView, input: InputState, snap?: boolean): void;
  /** The camera has its own orbit offset in a car; clear it on exit. */
  resetCarCam(): void;
  /** Jump straight to the framed third-person view, for scripted shots. */
  snapTo(player: PlayerFrame): void;
  intro(dt: number, elapsed: number): void;
  setMode(mode: 'third' | 'first'): void;
  addTrauma(amount: number): void;
  setAspect(aspect: number): void;
  readonly fov: number;
}

const BASE_FOV = 56;
const SPRINT_FOV = 67;
const PITCH_MIN = -0.55;
const PITCH_MAX = 1.02;

export function createCameraRig(aspect: number, hf: Heightfield, colliders: Collider[] = []): CameraRig {
  const camera = new THREE.PerspectiveCamera(BASE_FOV, aspect, 0.08, 5200);
  camera.position.set(24, 7, 118);

  let yaw = 0.42;
  let pitch = 0.06;
  let mode: 'third' | 'first' = 'third';
  let trauma = 0;
  let bob = 0;
  let introBlend = 0;
  let introSnapped = false;
  let fov = 32;
  let carOrbit = 0;
  let carPitch = 0.09;

  const pivot = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const currentLook = new THREE.Vector3(4, 4, 168);
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();

  const clampPitch = () => {
    pitch = THREE.MathUtils.clamp(pitch, mode === 'first' ? -0.95 : PITCH_MIN, PITCH_MAX);
  };

  const rig: CameraRig = {
    camera,
    get yaw() {
      return yaw;
    },
    set yaw(v: number) {
      yaw = v;
    },
    get pitch() {
      return pitch;
    },
    set pitch(v: number) {
      pitch = v;
      clampPitch();
    },
    get mode() {
      return mode;
    },
    set mode(v: 'third' | 'first') {
      mode = v;
      clampPitch();
    },
    get fov() {
      return fov;
    },
    setMode(m: 'third' | 'first') {
      mode = m;
      clampPitch();
    },
    addTrauma(amount: number) {
      trauma = Math.min(1, trauma + amount);
    },
    setAspect(a: number) {
      camera.aspect = a;
      camera.updateProjectionMatrix();
    },
    update(dt: number, player: PlayerFrame, input: InputState) {
      dt = Math.min(dt, 0.05);
      yaw -= input.lookX;
      pitch += input.lookY;
      clampPitch();
      introBlend = Math.min(1, introBlend + dt * 0.55);

      forward.set(Math.sin(yaw), 0, Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));

      const speedT = THREE.MathUtils.clamp(player.speed / 5.7, 0, 1);
      bob += dt * (5 + speedT * 4);
      const bobAmount = player.grounded
        ? Math.sin(bob) * (0.012 + speedT * 0.02) * Math.min(1, player.speed / 1.5)
        : 0;

      if (mode === 'first') {
        pivot.copy(player.head);
        pivot.y += bobAmount;
        camera.position.copy(pivot).addScaledVector(forward, 0.06);
        lookTarget.copy(pivot).addScaledVector(forward, 8);
        lookTarget.y += Math.sin(pitch) * 8;
        lookTarget.addScaledVector(right, 0);
        currentLook.lerp(lookTarget, 1 - Math.exp(-30 * dt));
        camera.lookAt(currentLook);
      } else {
        const headY = Math.max(player.head.y, player.position.y + 1.45);
        pivot.set(player.position.x, headY + 0.1 + bobAmount, player.position.z);

        const distance = 6.0 + speedT * 0.8;
        const height = Math.sin(pitch) * distance;
        const horizontal = Math.cos(pitch) * distance;

        desired.copy(pivot).addScaledVector(forward, -horizontal);
        desired.y += height + 0.95;

        // keep the camera out of the sand, the dunes and the sea
        const groundAtCam = hf.heightAt(desired.x, desired.z) + 0.7;
        if (desired.y < groundAtCam) desired.y = groundAtCam;
        if (desired.y < 0.85) desired.y = 0.85;
        for (let i = 1; i <= 5; i++) {
          const t = i / 5;
          const sx = THREE.MathUtils.lerp(pivot.x, desired.x, t);
          const sz = THREE.MathUtils.lerp(pivot.z, desired.z, t);
          const sy = THREE.MathUtils.lerp(pivot.y, desired.y, t);
          if (sy < hf.heightAt(sx, sz) + 0.45) {
            desired.set(sx, hf.heightAt(sx, sz) + 0.5, sz);
            break;
          }
        }

        // pull the camera in when a building or a trunk would block the view
        const pvx = desired.x - pivot.x;
        const pvz = desired.z - pivot.z;
        const span = Math.hypot(pvx, pvz) || 1;
        let cover = 1;

        for (const c of colliders) {
          // Palm trunks, lamp posts and bollards are thinner than the character: letting
          // them pull the camera into the player's hat was worse than clipping a trunk.
          if (!c.box && c.r < 0.55) continue;
          if (c.box && c.box.hx < 0.7 && c.box.hz < 0.7) continue;
          let hit: number | null = null;
          if (c.box) {
            // 2D ray vs oriented box (slab test, in box space)
            const ca = Math.cos(c.box.rot);
            const sa = Math.sin(c.box.rot);
            const lx = (pivot.x - c.x) * ca + (pivot.z - c.z) * sa;
            const lz = -(pivot.x - c.x) * sa + (pivot.z - c.z) * ca;
            const ldx = pvx * ca + pvz * sa;
            const ldz = -pvx * sa + pvz * ca;
            const hx = c.box.hx + 0.35;
            const hz = c.box.hz + 0.35;
            let tmin = 0;
            let tmax = 1;
            let ok = true;
            if (Math.abs(ldx) < 1e-5) {
              if (Math.abs(lx) > hx) ok = false;
            } else {
              const t1 = (-hx - lx) / ldx;
              const t2 = (hx - lx) / ldx;
              tmin = Math.max(tmin, Math.min(t1, t2));
              tmax = Math.min(tmax, Math.max(t1, t2));
            }
            if (ok && Math.abs(ldz) < 1e-5) {
              if (Math.abs(lz) > hz) ok = false;
            } else if (ok) {
              const t1 = (-hz - lz) / ldz;
              const t2 = (hz - lz) / ldz;
              tmin = Math.max(tmin, Math.min(t1, t2));
              tmax = Math.min(tmax, Math.max(t1, t2));
            }
            if (ok && tmax >= tmin && tmin > 0.02) hit = tmin;
          } else {
            const r = c.r + 0.3;
            const ox = pivot.x - c.x;
            const oz = pivot.z - c.z;
            const b = 2 * (pvx * ox + pvz * oz);
            const cc = ox * ox + oz * oz - r * r;
            const disc = b * b - 4 * span * span * cc;
            if (disc > 0 && cc > 0) {
              const t = (-b - Math.sqrt(disc)) / (2 * span * span);
              if (t > 0.02 && t < 1) hit = t;
            }
          }
          if (hit !== null && hit < cover) cover = hit;
        }

        if (cover < 1) {
          // never collapse onto the walker's head
          const minT = 2.4 / span;
          const safe = Math.max(minT, cover * 0.92);
          desired.x = pivot.x + pvx * safe;
          desired.z = pivot.z + pvz * safe;
          desired.y = pivot.y + (desired.y - pivot.y) * Math.max(0.6, safe) + 0.1;
        }

        const k = introBlend < 1 ? 5.4 : 9.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, desired.x, k, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, desired.y, k + 1.6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, desired.z, k, dt);

        const lookAhead = 2.2 + Math.min(1, player.speed / 3.4) * 3.4;
        lookTarget
          .copy(pivot)
          .addScaledVector(forward, lookAhead)
          .addScaledVector(right, input.lookX * 6);
        lookTarget.y -= 0.3;

        const lookK = 8;
        currentLook.x = THREE.MathUtils.damp(currentLook.x, lookTarget.x, lookK, dt);
        currentLook.y = THREE.MathUtils.damp(currentLook.y, lookTarget.y, lookK, dt);
        currentLook.z = THREE.MathUtils.damp(currentLook.z, lookTarget.z, lookK, dt);
        camera.lookAt(currentLook);
      }

      // Hard floor: during the hand-off from the opening dolly the camera travels a
      // long way, so never let it end up buried in a dune or under the sea.
      const floorY = Math.max(hf.heightAt(camera.position.x, camera.position.z) + 0.6, 0.95);
      if (camera.position.y < floorY) camera.position.y = floorY;

      // roll into turns, tiny and post-lookAt so it survives
      const targetRoll = -input.lookX * 6 + (player.grounded ? 0 : -0.015);
      camera.rotateZ(THREE.MathUtils.damp(0, targetRoll, 6, dt));

      // trauma shake
      if (trauma > 0.001) {
        const s = trauma * trauma;
        camera.position.x += (Math.random() * 2 - 1) * s * 0.14;
        camera.position.y += (Math.random() * 2 - 1) * s * 0.14;
        camera.position.z += (Math.random() * 2 - 1) * s * 0.14;
        trauma = Math.max(0, trauma - dt * 2.2);
      }

      const targetFov = BASE_FOV + speedT * (SPRINT_FOV - BASE_FOV) * 0.85;
      fov = THREE.MathUtils.damp(camera.fov, targetFov, 3.2, dt);
      camera.fov = fov;
      camera.updateProjectionMatrix();
    },
    snapTo(player: PlayerFrame) {
      const f = forward.set(Math.sin(yaw), 0, Math.cos(yaw));
      const px = player.position.x;
      const pz = player.position.z;
      const pivotY = Math.max(player.head.y, player.position.y + 1.45) + 0.1;
      const distance = 4.35;
      camera.position.set(
        px - f.x * Math.cos(pitch) * distance,
        pivotY + Math.sin(pitch) * distance + 0.6,
        pz - f.z * Math.cos(pitch) * distance,
      );
      const groundAtCam = hf.heightAt(camera.position.x, camera.position.z) + 0.7;
      if (camera.position.y < groundAtCam) camera.position.y = groundAtCam;
      currentLook.set(px + f.x * 3.2, pivotY - 0.35, pz + f.z * 3.2);
      camera.lookAt(currentLook);
      introBlend = 1;
    },
    resetCarCam() {
      carOrbit = 0;
      carPitch = 0.09;
    },
    updateCar(dt: number, car: CarView, input: InputState, snap = false) {
      dt = Math.min(dt, 0.05);
      carOrbit -= input.lookX * 1.35;
      carPitch = THREE.MathUtils.clamp(carPitch + input.lookY * 0.9, -0.28, 0.62);
      const moving = Math.abs(car.speed) > 2.5;
      carOrbit = THREE.MathUtils.damp(carOrbit, 0, moving ? 1.35 : 0.25, dt);

      const lookYaw = car.yaw + carOrbit;
      const speedT = THREE.MathUtils.clamp(Math.abs(car.speed) / 32, 0, 1);
      const distance = 8.5 + speedT * 2.4;
      const horizontal = Math.cos(carPitch) * distance;
      const height = 3.0 + Math.sin(carPitch) * distance;

      desired.set(
        car.x - Math.sin(lookYaw) * horizontal,
        car.y + height,
        car.z - Math.cos(lookYaw) * horizontal,
      );

      // Never let the chase camera sink into the road, a dune or a shop.
      const floor = Math.max(hf.heightAt(desired.x, desired.z) + 0.75, 1.1);
      if (desired.y < floor) desired.y = floor;

      let cover = 1;
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        const px = car.x + (desired.x - car.x) * t;
        const pz = car.z + (desired.z - car.z) * t;
        const py = car.y + (desired.y - car.y) * t + 0.4;
        if (py < hf.heightAt(px, pz) + 0.35) {
          cover = Math.max(0.18, (i - 1) / 6);
          break;
        }
        let blocked = false;
        for (const c of colliders) {
          if (!c.box) continue;
          if (c.h !== undefined && py > hf.heightAt(c.x, c.z) + c.h + 0.3) continue;
          const ca = Math.cos(c.box.rot);
          const sa = Math.sin(c.box.rot);
          const dx = px - c.x;
          const dz = pz - c.z;
          const lx = dx * ca + dz * sa;
          const lz = -dx * sa + dz * ca;
          if (Math.abs(lx) < c.box.hx + 0.25 && Math.abs(lz) < c.box.hz + 0.25) {
            blocked = true;
            break;
          }
        }
        if (blocked) {
          cover = Math.max(0.18, (i - 1) / 6);
          break;
        }
      }

      desired.x = car.x + (desired.x - car.x) * cover;
      desired.z = car.z + (desired.z - car.z) * cover;
      desired.y = car.y + (desired.y - car.y) * Math.max(0.5, cover) + 0.3;

      if (snap) camera.position.copy(desired);
      const k = snap ? 30 : 8.5;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, desired.x, k, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, desired.y, k + 1.5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, desired.z, k, dt);

      const ahead = 3.6 + speedT * 2.4;
      lookTarget.set(
        car.x + Math.sin(lookYaw) * ahead,
        car.y + 1.25 + Math.sin(carPitch) * 1.2,
        car.z + Math.cos(lookYaw) * ahead,
      );
      currentLook.lerp(lookTarget, 1 - Math.exp(-(snap ? 40 : 12) * dt));
      camera.lookAt(currentLook);

      const targetFov = 62 + speedT * 20;
      fov = THREE.MathUtils.damp(camera.fov, targetFov, 3.4, dt);
      camera.fov = fov;
      camera.updateProjectionMatrix();

      const bank = -car.steer * THREE.MathUtils.clamp(Math.abs(car.speed) / 16, 0, 1) * 0.09;
      camera.rotateZ(THREE.MathUtils.damp(0, bank, 5, dt));

      if (trauma > 0.001) {
        const s = trauma * trauma;
        camera.position.x += (Math.random() * 2 - 1) * s * 0.11;
        camera.position.y += (Math.random() * 2 - 1) * s * 0.11;
        trauma = Math.max(0, trauma - dt * 2.2);
      }
    },
    intro(dt: number, elapsed: number) {
      dt = Math.min(dt, 0.05);
      introBlend = 0;
      // Establishing shot: out over the bay, drifting across the waterfront and up
      // Ocean Drive to the downtown skyline.
      // High enough to clear the palms along the beach road, far enough that the
      // whole bay front and the downtown towers sit in frame.
      const cx = 24 + Math.sin(elapsed * 0.05) * 30;
      const cz = 252 - Math.sin(elapsed * 0.035) * 12;
      const cy = 54 + Math.sin(elapsed * 0.08) * 2.4;

      lookTarget.set(
        -4 + Math.sin(elapsed * 0.04) * 22,
        19 + Math.sin(elapsed * 0.05) * 1.6,
        46 + Math.sin(elapsed * 0.03) * 7,
      );

      // First frame of the shot goes straight to the establishing position. Damping
      // in from the player's head meant the opening seconds were spent inside the
      // beach palms, and on a slow machine the whole intro could play there.
      if (!introSnapped) {
        camera.position.set(cx, cy, cz);
        currentLook.copy(lookTarget);
        introSnapped = true;
      }

      camera.position.set(
        THREE.MathUtils.damp(camera.position.x, cx, 1.1, dt),
        THREE.MathUtils.damp(camera.position.y, cy, 1.1, dt),
        THREE.MathUtils.damp(camera.position.z, cz, 1.1, dt),
      );
      currentLook.lerp(lookTarget, 1 - Math.exp(-1.6 * dt));
      camera.lookAt(currentLook);
      camera.rotateZ(Math.sin(elapsed * 0.35) * 0.006);

      fov = THREE.MathUtils.damp(camera.fov, 52, 1.1, dt);
      camera.fov = fov;
      camera.updateProjectionMatrix();
    },
  };

  return rig;
}
