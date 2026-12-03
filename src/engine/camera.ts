/**
 * Third-person camera with a spring follow, look-ahead, sprint FOV, gentle roll and
 * terrain-aware pull-in. Also drives the slow opening dolly over the cove.
 */
import * as THREE from 'three';
import type { Heightfield } from '../world/heightfield';
import type { InputState } from './input';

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

export function createCameraRig(aspect: number, hf: Heightfield): CameraRig {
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

        // keep the camera out of the sand and out of the dunes
        const groundAtCam = hf.heightAt(desired.x, desired.z) + 0.7;
        if (desired.y < groundAtCam) desired.y = groundAtCam;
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

        const k = introBlend < 1 ? 3.2 : 9.5;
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
    intro(dt: number, elapsed: number) {
      dt = Math.min(dt, 0.05);
      introBlend = 0;
      const angle = -0.62 + Math.sin(elapsed * 0.05) * 0.2;
      const radius = 17 + Math.sin(elapsed * 0.07) * 2.2;
      const cx = 16 + Math.cos(angle) * radius;
      const cz = 150 + Math.sin(angle) * radius;
      const cy = Math.max(hf.heightAt(cx, cz) + 2.5, 2.4) + Math.sin(elapsed * 0.15) * 0.2;

      camera.position.set(
        THREE.MathUtils.damp(camera.position.x, cx, 2.0, dt),
        THREE.MathUtils.damp(camera.position.y, cy, 2.0, dt),
        THREE.MathUtils.damp(camera.position.z, cz, 2.0, dt),
      );

      lookTarget.set(4 + Math.sin(elapsed * 0.08) * 3, 3.2, 182);
      currentLook.lerp(lookTarget, 1 - Math.exp(-1.6 * dt));
      camera.lookAt(currentLook);
      camera.rotateZ(Math.sin(elapsed * 0.35) * 0.006);

      fov = THREE.MathUtils.damp(camera.fov, 46, 1.1, dt);
      camera.fov = fov;
      camera.updateProjectionMatrix();
    },
  };

  return rig;
}
