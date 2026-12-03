import './style.css';
import * as THREE from 'three';
import { pickQuality } from './config';
import { createWorld, type World } from './world/world';
import { buildCharacter } from './player/character';
import { createController, findBeachSpawn, type WalkController } from './player/controller';
import { createCameraRig, type CameraRig, type PlayerFrame } from './engine/camera';
import { Input } from './engine/input';
import { createPostFX, type PostStack } from './engine/postfx';
import { AmbientFX } from './fx/particles';
import { Ambience } from './audio/audio';
import { clamp } from './engine/noise';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('scene');
const loadingEl = $<HTMLDivElement>('loading');
const loadingBar = document.querySelector<HTMLDivElement>('.loading__bar')!;
const introEl = $<HTMLElement>('intro');
const enterBtn = $<HTMLButtonElement>('enter');
const locEl = $<HTMLDivElement>('loc');
const hintEl = $<HTMLDivElement>('hint');
const hintText = $<HTMLSpanElement>('hint-text');
const pauseEl = $<HTMLDivElement>('pause');
const fatalEl = $<HTMLDivElement>('fatal');
const crosshair = $<HTMLDivElement>('crosshair');

const isTouch = window.matchMedia('(pointer: coarse)').matches;

let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
    alpha: false,
  });
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 unavailable');
} catch (err) {
  console.error(err);
  fatalEl.hidden = false;
  loadingEl.classList.add('hidden');
  throw err;
}

const quality = pickQuality();
// `?fast=1` is a preview mode for software-rendered browsers and screenshots.
const forceFast =
  new URLSearchParams(location.search).has('fast') ||
  location.href.includes('fast=1') ||
  (() => {
    try {
      return localStorage.getItem('cove-fast') === '1';
    } catch {
      return false;
    }
  })();
if (forceFast) {
  quality.name = 'medium';
  quality.terrainSegments = 256;
  quality.pixelRatio = 1;
  quality.shadowMapSize = 1024;
  quality.bloom = false;
  quality.grassClumps = 3500;
  quality.palms = 70;
  quality.shrubs = 240;
  quality.rocks = 90;
  quality.msaa = 0;
}
renderer.setPixelRatio(quality.pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = quality.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

let world: World;
let cameraRig: CameraRig;
let controller: WalkController;
let character: ReturnType<typeof buildCharacter>;
let fx: AmbientFX;
let postfx: PostStack;
let audio: Ambience;
const input = new Input(canvas);
const clock = new THREE.Clock();

let entered = false;
let elapsed = 0;
let firstPerson = false;
let hadLock = false;

const playerFrame: PlayerFrame = {
  position: new THREE.Vector3(),
  yaw: 0,
  speed: 0,
  grounded: true,
  verticalVel: 0,
  head: new THREE.Vector3(),
};

async function boot() {
  audio = new Ambience();

  world = await createWorld(renderer, quality, (p) => {
    loadingBar.style.width = `${Math.round(p * 100)}%`;
  });

  cameraRig = createCameraRig(
    window.innerWidth / window.innerHeight,
    world.heightfield,
    world.colliders,
  );
  cameraRig.pitch = 0.05;

  const spot = findBeachSpawn(world.heightfield);
  const spawn = new THREE.Vector3(spot.x, 0, spot.z);
  spawn.y = world.heightfield.heightAt(spawn.x, spawn.z);
  controller = createController(world.heightfield, world.colliders);
  controller.teleport(spawn.x, spawn.z);
  controller.yaw = 0.12;
  cameraRig.yaw = controller.yaw;

  character = buildCharacter();
  character.root.position.copy(controller.position);
  character.root.rotation.y = controller.yaw;
  world.scene.add(character.root);

  fx = new AmbientFX(world.heightfield, cameraRig.camera);
  world.scene.add(fx.group);

  postfx = createPostFX(renderer, world.scene, cameraRig.camera, quality);

  // footsteps drive sound, dust and a touch of camera shake
  controller.onStep = (kind) => {
    fx.footstep(controller.position.x, controller.position.y, controller.position.z, kind);
    audio.footstep(kind, clamp(controller.speed / 4, 0.5, 1.2));
    if (kind === 'water') cameraRig.addTrauma(0.05);
  };

  input.onKeyAction = (code) => {
    if (code === 'KeyV') setFirstPerson(!firstPerson);
    if (code === 'KeyM') {
      audio.setMuted(!audio.isMuted);
      flashHint(audio.isMuted ? 'Sound off' : 'Sound on', 1400);
    }
  };

  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clock.getDelta();
  });

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (!entered || isTouch) return;
    if (locked) {
      hadLock = true;
      pauseEl.hidden = true;
      input.enabled = true;
      hintEl.classList.remove('visible');
    } else {
      canvas.classList.remove('locked');
      // only pause when the player actually had mouse capture and lost it
      if (hadLock) {
        pauseEl.hidden = false;
        input.enabled = false;
      }
    }
  });

  if (isTouch) setupTouch();
  setupEnter();
  setupPause();

  // Development hook: lets a script place the walker and frame a shot.
  (window as unknown as Record<string, unknown>).__cove = {
    player: controller.position,
    controller,
    cameraRig,
    character,
    world,
    place(x: number, z: number, yaw = 0, pitch = 0.02) {
      controller.teleport(x, z);
      controller.yaw = yaw;
      cameraRig.yaw = yaw;
      cameraRig.pitch = pitch;
      character.root.position.copy(controller.position);
      character.root.rotation.y = controller.yaw;
      // snap the camera so a screenshot taken this frame is already framed
      playerFrame.position.copy(controller.position);
      playerFrame.yaw = controller.yaw;
      playerFrame.speed = 0;
      playerFrame.grounded = true;
      playerFrame.verticalVel = 0;
      character.head.getWorldPosition(playerFrame.head);
      cameraRig.snapTo(playerFrame);
    },
    look(yaw: number, pitch: number) {
      cameraRig.yaw = yaw;
      cameraRig.pitch = pitch;
    },
    freecam(p: [number, number, number], l: [number, number, number]) {
      freeCam = { p, l };
    },
    releaseCam() {
      freeCam = null;
    },
    info() {
      return {
        player: controller.position.toArray(),
        yaw: controller.yaw,
        cam: cameraRig.camera.position.toArray(),
        camYaw: cameraRig.yaw,
        facing: character.root.rotation.y,
        ground: world.heightfield.heightAt(controller.position.x, controller.position.z),
      };
    },
  };

  loadingBar.style.width = '100%';
  setTimeout(() => {
    loadingEl.classList.add('hidden');
    introEl.classList.add('visible');
    if (isTouch) enterBtn.querySelector('.enter__key')!.textContent = 'tap';
    startLoop();
  }, 420);
}

function startLoop() {
  const tick = () => {
    requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    if (!entered) {
      cameraRig.intro(dt, elapsed);
      character.update(dt, {
        speed: 0,
        grounded: true,
        verticalVel: 0,
        turnRate: 0,
        wade: 0,
        running: false,
      });
      const h = world.heightfield.heightAt(controller.position.x, controller.position.z);
      controller.position.y = h;
      character.root.position.copy(controller.position);
      fx.update(dt, elapsed, controller.position);
      world.update(dt, elapsed, controller.position, cameraRig.camera);
    } else {
      const state = input.sample(dt);
      const wasGrounded = controller.grounded;
      const wasWading = controller.wade;

      controller.update(dt, state, cameraRig.yaw);

      character.root.position.copy(controller.position);
      character.root.rotation.y = controller.yaw;
      character.update(dt, {
        speed: controller.speed,
        grounded: controller.grounded,
        verticalVel: controller.velocity.y,
        turnRate: yawRate(controller.yaw),
        wade: controller.wade,
        running: controller.running,
      });

      if (!wasGrounded && controller.grounded && wasWading > 0.15) {
        fx.splash(controller.position.x, controller.position.y, controller.position.z, wasWading);
        audio.footstep('water', 1.3);
        cameraRig.addTrauma(0.12);
      }

      playerFrame.position.copy(controller.position);
      playerFrame.yaw = controller.yaw;
      playerFrame.speed = controller.speed;
      playerFrame.grounded = controller.grounded;
      playerFrame.verticalVel = controller.velocity.y;
      character.head.getWorldPosition(playerFrame.head);

      cameraRig.update(dt, playerFrame, state);

      const depth = Math.max(0, -world.heightfield.heightAt(controller.position.x, controller.position.z));
      fx.update(dt, elapsed, controller.position);
      audio.update(dt, clamp(1 - depth / 2.2, 0, 1) * 0.5 + 0.4);
      world.update(dt, elapsed, controller.position, cameraRig.camera);
      void depth;
    }

    if (freeCam) {
      cameraRig.camera.position.set(freeCam.p[0], freeCam.p[1], freeCam.p[2]);
      cameraRig.camera.lookAt(freeCam.l[0], freeCam.l[1], freeCam.l[2]);
      cameraRig.camera.updateProjectionMatrix();
    }

    postfx.render(dt);
  };
  requestAnimationFrame(tick);
}

let freeCam: { p: [number, number, number]; l: [number, number, number] } | null = null;

let lastYaw = 0;
function yawRate(yaw: number): number {
  let d = yaw - lastYaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  lastYaw = yaw;
  return d;
}

/* ------------------------------------------------------------------ controls */

function setupEnter() {
  const go = async () => {
    if (entered) return;
    entered = true;
    lastYaw = controller.yaw;
    introEl.classList.add('leaving');
    setTimeout(() => {
      introEl.classList.remove('visible');
      introEl.classList.remove('leaving');
    }, 1050);

    input.enabled = true;
    cameraRig.yaw = controller.yaw;
    cameraRig.pitch = 0.06;

    await audio.start();
    locEl.classList.add('visible');
    setTimeout(() => locEl.classList.remove('visible'), 7200);

    if (isTouch) {
      flashHint('Drag to look · stick to walk', 4200);
    } else {
      input.requestLock();
      flashHint('W A S D walk · Shift run · Space jump · V first person', 5200);
    }
  };

  enterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    void go();
  });

  window.addEventListener('keydown', (e) => {
    if (!entered && (e.code === 'Enter' || e.code === 'Space')) void go();
  });

  canvas.addEventListener('pointerdown', () => {
    if (entered && !isTouch) input.requestLock();
  });
}

function setupPause() {
  const resume = () => {
    pauseEl.hidden = true;
    input.enabled = true;
    if (!isTouch) input.requestLock();
  };
  pauseEl.addEventListener('pointerdown', resume);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && entered && !pauseEl.hidden) resume();
  });
}

function setFirstPerson(on: boolean) {
  firstPerson = on;
  cameraRig.setMode(on ? 'first' : 'third');
  character.setVisible(!on);
  crosshair.classList.toggle('visible', on);
  flashHint(on ? 'First person' : 'Third person', 1300);
}

let hintTimer = 0;
function flashHint(text: string, ms: number) {
  hintText.textContent = text;
  hintEl.classList.add('visible');
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => hintEl.classList.remove('visible'), ms);
}

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setSize(w, h, false);
  cameraRig.setAspect(w / h);
  postfx.setSize(w, h);
}

/* --------------------------------------------------------------------- touch */

function setupTouch() {
  document.body.classList.add('is-touch');
  const root = $<HTMLDivElement>('touch');
  const stick = document.createElement('div');
  stick.className = 'touch__stick';
  const knob = document.createElement('div');
  knob.className = 'touch__knob';
  stick.appendChild(knob);

  const run = document.createElement('button');
  run.className = 'touch__run';
  run.type = 'button';
  run.textContent = 'run';

  const jump = document.createElement('button');
  jump.className = 'touch__run';
  jump.type = 'button';
  jump.textContent = 'jump';
  jump.style.bottom = '150px';

  root.append(stick, run, jump);

  let stickId: number | null = null;
  const center = () => {
    const r = stick.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, radius: r.width / 2 };
  };

  const moveStick = (clientX: number, clientY: number) => {
    const c = center();
    let dx = (clientX - c.x) / (c.radius * 0.85);
    let dy = (clientY - c.y) / (c.radius * 0.85);
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    input.setTouchMove(dx, dy);
    knob.style.transform = `translate(${dx * c.radius * 0.62}px, ${dy * c.radius * 0.62}px)`;
  };

  stick.addEventListener('pointerdown', (e) => {
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e.clientX, e.clientY);
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) moveStick(e.clientX, e.clientY);
  });
  const release = () => {
    stickId = null;
    input.setTouchMove(0, 0);
    knob.style.transform = 'translate(0px, 0px)';
  };
  stick.addEventListener('pointerup', release);
  stick.addEventListener('pointercancel', release);

  run.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    run.classList.toggle('on');
    input.setTouchSprint(run.classList.contains('on'));
  });
  jump.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    input.queueJump();
  });

  // drag anywhere else to look
  let lookId: number | null = null;
  let lx = 0;
  let ly = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    lookId = e.pointerId;
    lx = e.clientX;
    ly = e.clientY;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId) return;
    input.setTouchLook(e.clientX - lx, e.clientY - ly);
    lx = e.clientX;
    ly = e.clientY;
  });
  const endLook = (e: PointerEvent) => {
    if (e.pointerId === lookId) lookId = null;
  };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);
}

void boot().catch((err) => {
  console.error(err);
  fatalEl.hidden = false;
  loadingEl.classList.add('hidden');
});

