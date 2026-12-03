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

export interface CameraRig {
  camera: THREE.PerspectiveCamera;
  yaw: number;
  pitch: number;
  mode: 'third' | 'first';
  update(dt: number, player: PlayerFrame, input: InputState): void;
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
  let fov = 32;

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

        const distance = 4.35 + speedT * 0.75;
        const height = Math.sin(pitch) * distance;
        const horizontal = Math.cos(pitch) * distance;

        desired.copy(pivot).addScaledVector(forward, -horizontal);
        desired.y += height + 0.6;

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
          const minT = 1.55 / span;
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
    intro(dt: number, elapsed: number) {
      dt = Math.min(dt, 0.05);
      introBlend = 0;
      // Establishing shot: low over the bay, looking back at the beach, the palms and
      // the village on its terrace, with a slow lateral drift.
      const cx = 30 + Math.sin(elapsed * 0.06) * 9;
      const cz = 196 - Math.sin(elapsed * 0.04) * 5;
      const cy = 10.5 + Math.sin(elapsed * 0.09) * 0.5;

      camera.position.set(
        THREE.MathUtils.damp(camera.position.x, cx, 1.1, dt),
        THREE.MathUtils.damp(camera.position.y, cy, 1.1, dt),
        THREE.MathUtils.damp(camera.position.z, cz, 1.1, dt),
      );

      lookTarget.set(
        -8 + Math.sin(elapsed * 0.045) * 4,
        8.5,
        104 + Math.sin(elapsed * 0.03) * 3,
      );
      currentLook.lerp(lookTarget, 1 - Math.exp(-1.6 * dt));
      camera.lookAt(currentLook);
      camera.rotateZ(Math.sin(elapsed * 0.35) * 0.006);

      fov = THREE.MathUtils.damp(camera.fov, 47, 1.1, dt);
      camera.fov = fov;
      camera.updateProjectionMatrix();
    },
  };

  return rig;
}
