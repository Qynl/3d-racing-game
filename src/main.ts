import './style.css';
import * as THREE from 'three';
import { pickQuality } from './config';
import { createWorld, type World } from './world/world';
import { buildCharacter } from './player/character';
import { createController, type WalkController } from './player/controller';
import { createCameraRig, type CameraRig, type PlayerFrame } from './engine/camera';
import { Input } from './engine/input';
import { createPostFX, type PostStack } from './engine/postfx';
import { AmbientFX } from './fx/particles';
import { Ambience } from './audio/audio';
import { Soundscape } from './audio/soundscape';
import { clamp } from './engine/noise';
import { citySurfaceAt } from './world/cityroads';
import { createCar, type DriveableCar } from './game/vehicle';
import type { CarKind } from './game/cartypes';
import { createTraffic, type TrafficSystem } from './game/traffic';
import { createPedestrians, type PedestrianSystem } from './game/pedestrians';
import { createPolice, type PoliceSystem } from './game/police';
import { createMissions, type MissionSystem } from './game/missions';
import { createHud, type Hud } from './game/hud';
import { hud, toast } from './game/hudstate';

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
const appEl = $<HTMLDivElement>('app');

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
let soundscape: Soundscape;
let traffic: TrafficSystem;
let peds: PedestrianSystem;
let police: PoliceSystem;
let missions: MissionSystem;
let hudUi: Hud;
let car: DriveableCar;
let playerShadow: THREE.Mesh;
/** Cars the player can get into: the active one plus any left parked around town. */
const fleet: DriveableCar[] = [
];

const input = new Input(canvas);
const clock = new THREE.Clock();

let entered = false;
let elapsed = 0;
let firstPerson = false;
let hadLock = false;
let inCar = false;
let carSnapFrame = false;
let sirenActive = false;

const playerFrame: PlayerFrame = {
  position: new THREE.Vector3(),
  yaw: 0,
  speed: 0,
  grounded: true,
  verticalVel: 0,
  head: new THREE.Vector3(),
};

// Parked in the kerbside bay, not in the driving lane, and a short walk from the
// player's start so the first thing you see is a car you can get into.
const CAR_SPAWN = { x: -26, z: 52.4, yaw: Math.PI / 2 };

function groundHeight(x: number, z: number): number {
  return Math.max(world.heightfield.heightAt(x, z), citySurfaceAt(x, z));
}

/** A soft contact shadow under the walker, matching the pedestrians' blobs. */
function makeBlobShadow(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.3)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const geometry = new THREE.PlaneGeometry(1.15, 1.5);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    color: 0x0a1210,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'player-shadow';
  mesh.renderOrder = 2;
  return mesh;
}

/** Shared crash/skid wiring, so a car taken off the street reacts like the first one. */
function rigCar(c: DriveableCar): void {
  c.onImpact = (intensity) => {
    soundscape.crash(intensity);
    cameraRig.addTrauma(intensity * 0.4);
    if (intensity > 0.25) hud.health = Math.max(0, hud.health - intensity * 5);
    if (intensity > 0.18) police.addHeat(intensity * 0.9);
  };
  c.onSkid = (on) => soundscape.skid(on);
}

const CAR_LABELS: Record<CarKind, string> = {
  sedan: 'Islander Sedan',
  hatch: 'Kei Hatch',
  pickup: 'Kōlea Pickup',
  sports: 'Kōlea GT',
  taxi: 'Bay Taxi',
  police: 'Police Cruiser',
  van: 'Shuttle Van',
};

/** How many cars can be collected before the oldest undriven one is retired. */
const MAX_FLEET = 12;

function addDriveable(kind: CarKind, color: number, x: number, z: number, yaw: number): DriveableCar {
  const made = createCar(kind, color);
  made.reset(x, z, yaw);
  made.model.root.position.y = groundHeight(x, z);
  rigCar(made);
  world.scene.add(made.model.root);
  fleet.push(made);
  while (fleet.length > MAX_FLEET) {
    const idx = fleet.findIndex((f) => f !== car);
    if (idx < 0) break;
    const old = fleet.splice(idx, 1)[0];
    old.model.root.removeFromParent();
  }
  return made;
}

/** Take a car from the kerb: the baked parked mesh and its collider are removed. */
function stealParkedNear(): boolean {
  const idx = traffic.parkedIndexNear(controller.position.x, controller.position.z, 3.8);
  if (idx < 0) return false;
  const slot = traffic.stealParked(idx);
  if (!slot) return false;
  const stolen = addDriveable(slot.kind, slot.color, slot.x, slot.z, slot.yaw);
  car = stolen;
  flashHint('Hot-wired — nice ride', 1200);
  return true;
}

async function boot() {
  audio = new Ambience();
  soundscape = new Soundscape();

  world = await createWorld(renderer, quality, (p) => {
    loadingBar.style.width = `${Math.round(p * 100)}%`;
  });

  cameraRig = createCameraRig(
    window.innerWidth / window.innerHeight,
    world.heightfield,
    world.colliders,
  );
  cameraRig.pitch = 0.05;

  controller = createController(world.heightfield, world.colliders);
  controller.teleport(-34, 55.4);
  controller.yaw = Math.PI / 2;
  cameraRig.yaw = controller.yaw;

  character = buildCharacter();
  character.root.position.copy(controller.position);
  character.root.rotation.y = controller.yaw;
  world.scene.add(character.root);

  playerShadow = makeBlobShadow();
  world.scene.add(playerShadow);

  fx = new AmbientFX(world.heightfield, cameraRig.camera);
  world.scene.add(fx.group);

  postfx = createPostFX(renderer, world.scene, cameraRig.camera, quality);

  /* ------------------------------------------------------------- the city */
  traffic = createTraffic(world.scene, world.heightfield, world.colliders);
  peds = createPedestrians(world.scene, world.heightfield);
  police = createPolice(world.scene, world.heightfield, world.colliders);
  missions = createMissions(world.scene, world.heightfield);
  hudUi = createHud(appEl);

  car = createCar('sports', 0xb63a2f);
  car.reset(CAR_SPAWN.x, CAR_SPAWN.z, CAR_SPAWN.yaw);
  fleet.push(car);

  // Two more cars parked around the bay, so the town feels like somewhere you can
  // help yourself rather than a single-car demo.
  const pickup = createCar('pickup', 0x2f6f7a);
  pickup.reset(12, 78.9, -Math.PI / 2);
  fleet.push(pickup);
  const taxi = createCar('taxi', 0xd9a53c);
  taxi.reset(72, 89.1, Math.PI / 2);
  fleet.push(taxi);

  for (const c of fleet) {
    c.model.root.position.set(c.position.x, groundHeight(c.position.x, c.position.z), c.position.z);
    world.scene.add(c.model.root);
  }

  for (const c of fleet) rigCar(c);

  police.onSiren = (on) => {
    sirenActive = on;
    soundscape.siren(on);
  };
  police.onBusted = () => {
    soundscape.reward();
    car.reset(CAR_SPAWN.x, CAR_SPAWN.z, CAR_SPAWN.yaw);
    if (inCar) carSnapFrame = true;
    police.clearWanted();
  };

  /* --------------------------------------------------------------- audio */
  controller.onStep = (kind) => {
    fx.footstep(controller.position.x, controller.position.y, controller.position.z, kind);
    audio.footstep(kind, clamp(controller.speed / 4, 0.5, 1.2));
    if (kind === 'water') cameraRig.addTrauma(0.05);
  };

  input.onKeyAction = (code) => {
    if (!entered) return;
    if (code === 'KeyV') setFirstPerson(!firstPerson);
    if (code === 'KeyM') {
      const muted = !soundscape.isMuted;
      soundscape.setMuted(muted);
      audio.setMuted(muted);
      flashHint(muted ? 'Sound off' : 'Sound on', 1400);
    }
    if (code === 'KeyR' && inCar) {
      soundscape.nextStation();
      flashHint(soundscape.radioName, 2200);
    }
    if (code === 'KeyE') handleAction();
    if (code === 'KeyH') {
      if (inCar) soundscape.horn();
      else flashHint('Get in a car to honk', 1200);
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
      if (hadLock) {
        pauseEl.hidden = false;
        input.enabled = false;
      }
    }
  });

  if (isTouch) setupTouch();
  setupEnter();
  setupPause();

  // Development hook: lets a script place the walker, spawn a car or frame a shot.
  (window as unknown as Record<string, unknown>).__cove = {
    player: controller.position,
    controller,
    renderer,
    scene: world.scene,
    hide(name: string) {
      let n = 0;
      world.scene.traverse((o) => {
        if (o.name === name) {
          o.visible = false;
          n++;
        }
      });
      return n;
    },
    show(name: string) {
      let n = 0;
      world.scene.traverse((o) => {
        if (o.name === name) {
          o.visible = true;
          n++;
        }
      });
      return n;
    },
    cameraRig,
    character,
    world,
    car,
    traffic,
    police,
    missions,
    hud,
    hudUi,
    place(x: number, z: number, yaw = 0, pitch = 0.02) {
      leaveCar(false);
      controller.teleport(x, z);
      controller.yaw = yaw;
      cameraRig.yaw = yaw;
      cameraRig.pitch = pitch;
      character.root.position.copy(controller.position);
      character.root.rotation.y = controller.yaw;
      playerFrame.position.copy(controller.position);
      playerFrame.yaw = controller.yaw;
      playerFrame.speed = 0;
      playerFrame.grounded = true;
      playerFrame.verticalVel = 0;
      character.head.getWorldPosition(playerFrame.head);
      cameraRig.snapTo(playerFrame);
    },
    spawnCar(kind: CarKind = 'sports', x = CAR_SPAWN.x, z = CAR_SPAWN.z, yaw = CAR_SPAWN.yaw) {
      car.reset(x, z, yaw);
      car.model.root.position.y = groundHeight(x, z);
    },
    getIn() {
      enterCar(true);
    },
    steal() {
      return stealParkedNear();
    },
    fleet: () => fleet.map((f) => ({ kind: f.kind, x: f.position.x, z: f.position.z })),
    placeCar(x: number, z: number, yaw: number) {
      car.reset(x, z, yaw);
      carSnapFrame = true;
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
    addHeat(n: number) {
      police.addHeat(n);
    },
    /** Raycast the scene at normalised screen coords; used to identify stray geometry. */
    pick(nx: number, ny: number) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(nx, ny), cameraRig.camera);
      return ray.intersectObjects(world.scene.children, true).slice(0, 5).map((h) => ({
        name: h.object.name || h.object.type,
        dist: Math.round(h.distance * 10) / 10,
        p: h.point.toArray().map((v) => Math.round(v * 10) / 10),
        face: h.faceIndex,
      }));
    },
    info() {
      return {
        player: controller.position.toArray(),
        car: car.position.toArray(),
        inCar,
        carSpeed: car.speed,
        yaw: inCar ? car.yaw : controller.yaw,
        cam: cameraRig.camera.position.toArray(),
        wanted: police.wanted,
        cash: hud.cash,
        bodies: traffic.bodies.length,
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

/* --------------------------------------------------------------- interact */

function nearestCar(): { car: DriveableCar; dist: number } {
  let best = { car, dist: Infinity };
  for (const c of fleet) {
    const d = Math.hypot(controller.position.x - c.position.x, controller.position.z - c.position.z);
    if (d < best.dist) best = { car: c, dist: d };
  }
  return best;
}

function nearestCarDistance(): number {
  return nearestCar().dist;
}

function handleAction(): void {
  if (missions.interact()) return;
  if (inCar) {
    leaveCar(true);
    return;
  }
  if (nearestCarDistance() <= 3.6) {
    enterCar();
    return;
  }
  if (stealParkedNear()) {
    enterCar(true);
    flashHint('Engine running — drive', 1300);
  }
}

function enterCar(force = false): void {
  if (inCar) return;
  const target = nearestCar();
  if (!force && target.dist > 3.6) return;
  car = target.car;
  car.setDriver(true);
  inCar = true;
  hud.inVehicle = true;
  hud.vehicleName = CAR_LABELS[car.kind] ?? 'Kōlea GT';
  carSnapFrame = true;
  character.root.visible = false;
  if (playerShadow) playerShadow.visible = false;
  cameraRig.setMode('third');
  cameraRig.resetCarCam();
  if (soundscape) soundscape.door();
}

function leaveCar(announce = false): void {
  if (!inCar) return;
  const side = new THREE.Vector3(Math.cos(car.yaw), 0, -Math.sin(car.yaw));
  let placed = false;
  for (const offset of [1.95, -1.95, -2.7, 2.7]) {
    const x = car.position.x + side.x * offset;
    const z = car.position.z + side.z * offset;
    if (world.heightfield.waterDepthAt(x, z) < 0.15 && !blockedAt(x, z)) {
      controller.teleport(x, z);
      placed = true;
      break;
    }
  }
  if (!placed) controller.teleport(car.position.x, car.position.z);
  controller.yaw = car.yaw;
  cameraRig.yaw = car.yaw;
  inCar = false;
  car.setDriver(false);
  hud.inVehicle = false;
  character.root.visible = !firstPerson;
  if (playerShadow) playerShadow.visible = true;
  character.root.position.copy(controller.position);
  character.root.rotation.y = controller.yaw;
  if (soundscape) soundscape.door();
  if (announce) flashHint('On foot', 1100);
}

function blockedAt(x: number, z: number): boolean {
  for (const c of world.colliders) {
    const dx = x - c.x;
    const dz = z - c.z;
    const r = c.r + 0.4;
    if (dx * dx + dz * dz > r * r) continue;
    if (!c.box) return true;
    const ca = Math.cos(c.box.rot);
    const sa = Math.sin(c.box.rot);
    const lx = dx * ca + dz * sa;
    const lz = -dx * sa + dz * ca;
    if (Math.abs(lx) < c.box.hx && Math.abs(lz) < c.box.hz) return true;
  }
  return false;
}

/* ------------------------------------------------------------------- loop */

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
      const h = groundHeight(controller.position.x, controller.position.z);
      controller.position.y = h;
      character.root.position.copy(controller.position);
      fx.update(dt, elapsed, controller.position);
      world.update(dt, elapsed, controller.position, cameraRig.camera);
      postfx.render(dt);
      return;
    }

    const state = input.sample(dt);
    hud.prompt = '';
    let frameX = controller.position.x;
    let frameZ = controller.position.z;
    let frameYaw = controller.yaw;

    if (inCar) {
      car.update(
        dt,
        {
          throttle: state.forward,
          steer: state.right,
          handbrake: state.handbrake,
        },
        world.heightfield,
        world.colliders,
      );
      resolveTrafficContacts();
      frameX = car.position.x;
      frameZ = car.position.z;
      frameYaw = car.yaw;

      cameraRig.updateCar(
        dt,
        {
          x: car.position.x,
          y: car.position.y,
          z: car.position.z,
          yaw: car.yaw,
          speed: car.speed,
          steer: car.steer,
        },
        state,
        carSnapFrame,
      );
      carSnapFrame = false;

    } else {
      const wasGrounded = controller.grounded;
      const wasWading = controller.wade;

      controller.update(dt, state, cameraRig.yaw);
      character.root.position.copy(controller.position);
      character.root.rotation.y = controller.yaw;
      playerShadow.position.set(
        controller.position.x,
        groundHeight(controller.position.x, controller.position.z) + 0.025,
        controller.position.z,
      );
      playerShadow.rotation.y = controller.yaw;
      playerShadow.visible = !firstPerson;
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
    }

    /* ------------------------------------------------------------- systems */
    const focus = inCar ? car.position : controller.position;

    traffic.update(dt, {
      x: focus.x,
      z: focus.z,
      inVehicle: inCar,
      speed: inCar ? Math.abs(car.speed) : 0,
    });

    const bodies: Array<{ x: number; z: number; yaw: number; speed: number }> = [];
    for (const b of traffic.bodies) bodies.push({ x: b.x, z: b.z, yaw: b.yaw, speed: b.speed });
    if (inCar) {
      bodies.push({ x: car.position.x, z: car.position.z, yaw: car.yaw, speed: Math.abs(car.speed) });
    }
    peds.update(dt, elapsed, cameraRig.camera, focus, bodies);

    police.update(dt, {
      x: focus.x,
      z: focus.z,
      inVehicle: inCar,
      speed: inCar ? Math.abs(car.speed) : 0,
    });

    missions.update(dt, {
      x: focus.x,
      z: focus.z,
      inVehicle: inCar,
      speed: inCar ? Math.abs(car.speed) : 0,
    });

    if (!inCar && !missions.active && !hud.prompt) {
      const near = nearestCar();
      if (near.dist < 3.6) hud.prompt = near.car === car ? 'E — get in' : 'E — take this car';
    }
    if (hud.health <= 0) {
      hud.health = 100;
      toast('WRECKED — back on Main Street', 3600);
      car.reset(CAR_SPAWN.x, CAR_SPAWN.z, CAR_SPAWN.yaw);
      car.setDriver(inCar);
      if (inCar) carSnapFrame = true;
      else controller.teleport(-34, 55.4);
    } else if (hud.health < 100) {
      hud.health = Math.min(100, hud.health + dt * 3.5);
    }

    /* ---------------------------------------------------------------- HUD */
    hud.speedKmh = inCar ? Math.abs(car.speed) * 3.6 : 0;
    hud.radio = soundscape.radioName;
    hud.inVehicle = inCar;
    hud.health = Math.max(hud.health, 0);
    if (inCar) hud.vehicleName = CAR_LABELS[car.kind] ?? 'Kōlea GT';
    hudUi.update(dt, {
      x: frameX,
      z: frameZ,
      yaw: frameYaw,
      inVehicle: inCar,
      speedKmh: hud.speedKmh,
    });

    soundscape.update(dt, {
      speed: inCar ? Math.abs(car.speed) : 0,
      inVehicle: inCar,
      vehicleKind: car.kind,
      siren: sirenActive,
      nearTraffic: clamp(traffic.bodies.length / 60, 0, 1),
      onFoot: !inCar,
      skid: inCar && (state.handbrake || car.steer !== 0),
    });

    const depth = Math.max(0, -world.heightfield.heightAt(focus.x, focus.z));
    fx.update(dt, elapsed, focus);
    audio.update(dt, clamp(1 - depth / 2.2, 0, 1) * 0.5 + 0.4);
    world.update(dt, elapsed, focus, cameraRig.camera);

    if (freeCam) {
      cameraRig.camera.position.set(freeCam.p[0], freeCam.p[1], freeCam.p[2]);
      cameraRig.camera.lookAt(freeCam.l[0], freeCam.l[1], freeCam.l[2]);
      cameraRig.camera.updateProjectionMatrix();
    }

    postfx.render(dt);
  };
  requestAnimationFrame(tick);
}

/* ---------------------------------------------------- player-car contacts */

function resolveTrafficContacts(): void {
  for (let i = 0; i < traffic.bodies.length; i++) {
    const b = traffic.bodies[i];
    if (b.speed === 0) continue; // parked cars are real colliders
    const dx = car.position.x - b.x;
    const dz = car.position.z - b.z;
    const minDist = Math.max(1.85, car.width * 0.55) + 1.32;
    const d = Math.hypot(dx, dz);
    if (d >= minDist || d < 1e-4) continue;

    const nX = dx / d;
    const nZ = dz / d;
    const push = minDist - d;
    car.position.x += nX * push;
    car.position.z += nZ * push;
    car.velocity.x *= 0.5;
    car.velocity.z *= 0.5;
    traffic.bump(i, nX, nZ);
    if (car.onImpact) car.onImpact(clamp(Math.abs(car.speed) / 22, 0.1, 0.9));
    police.addHeat(0.35);
    cameraRig.addTrauma(0.3);
    soundscape.crash(clamp(Math.abs(car.speed) / 20, 0.2, 1));
    return;
  }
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

/* ---------------------------------------------------------------- controls */

function setupEnter() {
  const go = async () => {
    if (entered) return;
    entered = true;
    hud.live = true;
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
    await soundscape.start();
    locEl.classList.add('visible');
    setTimeout(() => locEl.classList.remove('visible'), 7200);

    if (isTouch) {
      flashHint('Stick to walk · drag to look · tap E to drive', 5000);
    } else {
      input.requestLock();
      flashHint('W A S D move · E get in the car · Shift run / handbrake', 6200);
    }
    toast('Welcome to Kōlea Bay. Your car is on Main Street.', 4200);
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

function setFirstPerson(on: boolean): void {
  if (on && inCar) return;
  firstPerson = on;
  cameraRig.setMode(on ? 'first' : 'third');
  character.setVisible(!on && !inCar);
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

/* ------------------------------------------------------------------- touch */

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

  const action = document.createElement('button');
  action.className = 'touch__run';
  action.type = 'button';
  action.textContent = 'enter';
  action.style.bottom = '86px';
  action.style.right = '24px';

  root.append(stick, run, jump, action);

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
  action.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handleAction();
  });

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
