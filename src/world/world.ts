/**
 * Builds the cove: heightfield, lights, sky, ocean, terrain and everything growing
 * on it. Owns the shared collider list the player walks against.
 */
import * as THREE from 'three';
import { PALETTE, SUN_DIR, WORLD_SEED, type QualityTier } from '../config';
import { mulberry32 } from '../engine/noise';
import { Heightfield } from './heightfield';
import type { Collider, WorldContext, WorldModule } from './types';
import { buildTerrain } from './terrain';
import { buildSky, SKY_HAZE_COLOR } from './sky';
import { buildOcean } from './ocean';
import { buildPalms } from './palms';
import { buildRocks } from './rocks';
import { buildFlora } from './flora';
import { buildProps } from './props';
import { buildBackdrop } from './backdrop';
import { buildGrass } from './grass';
import { buildGardens } from './gardens';
import { buildTown } from './town';
import { buildHillside } from './hillside';
import { buildBeachfront } from './beachfront';
import { buildForest } from './forest';
import { buildPeople } from './people';
import { buildStreet } from './street';
import { buildHarbor } from './harbor';
import { buildTownYard } from './townyard';
import { buildBirds } from './birds';
import { buildBeachDetail } from './beachdetail';
import { buildTownBack } from './townback';

export interface World {
  scene: THREE.Scene;
  heightfield: Heightfield;
  colliders: Collider[];
  update(dt: number, elapsed: number, playerPos: THREE.Vector3, camera: THREE.Camera): void;
  dispose(): void;
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export async function createWorld(
  renderer: THREE.WebGLRenderer,
  quality: QualityTier,
  onProgress: (progress: number) => void,
): Promise<World> {
  const heightfield = new Heightfield(512, WORLD_SEED);
  onProgress(0.14);
  await frame();

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(new THREE.Color(SKY_HAZE_COLOR), 170, 1600);
  scene.background = new THREE.Color(PALETTE.skyHorizon);

  const colliders: Collider[] = [];
  const modules: WorldModule[] = [];

  const makeCtx = (seedOffset: number): WorldContext => ({
    heightfield,
    quality,
    rng: mulberry32(WORLD_SEED + seedOffset * 7919),
    sunDir: SUN_DIR.clone(),
    colliders,
  });

  const steps: Array<{ label: string; build: () => WorldModule }> = [
    { label: 'terrain', build: () => buildTerrain(makeCtx(1)) },
    { label: 'sky', build: () => buildSky(makeCtx(2)) },
    { label: 'ocean', build: () => buildOcean(makeCtx(3)) },
    { label: 'palms', build: () => buildPalms(makeCtx(4)) },
    { label: 'rocks', build: () => buildRocks(makeCtx(5)) },
    { label: 'flora', build: () => buildFlora(makeCtx(6)) },
    { label: 'props', build: () => buildProps(makeCtx(7)) },
    { label: 'backdrop', build: () => buildBackdrop(makeCtx(8)) },
    { label: 'grass', build: () => buildGrass(makeCtx(9)) },
    { label: 'town', build: () => buildTown(makeCtx(10)) },
    { label: 'hillside', build: () => buildHillside(makeCtx(15)) },
    { label: 'beachfront', build: () => buildBeachfront(makeCtx(16)) },
    { label: 'forest', build: () => buildForest(makeCtx(17)) },
    { label: 'people', build: () => buildPeople(makeCtx(18)) },
    { label: 'gardens', build: () => buildGardens(makeCtx(11)) },
    { label: 'street', build: () => buildStreet(makeCtx(12)) },
    { label: 'harbor', build: () => buildHarbor(makeCtx(13)) },
    { label: 'beachdetail', build: () => buildBeachDetail(makeCtx(19)) },
    { label: 'townback', build: () => buildTownBack(makeCtx(20)) },
    { label: 'townyard', build: () => buildTownYard(makeCtx(21)) },
    { label: 'birds', build: () => buildBirds(makeCtx(22)) },
  ];

  for (let i = 0; i < steps.length; i++) {
    const module = steps[i].build();
    scene.add(module.group);
    modules.push(module);
    onProgress(0.14 + ((i + 1) / steps.length) * 0.72);
    await frame();
  }

  /* --------------------------------------------------------------- lighting */
  const sun = new THREE.DirectionalLight(PALETTE.sunLight, 3.1);
  sun.castShadow = quality.shadows;
  sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 420;
  sun.shadow.camera.left = -62;
  sun.shadow.camera.right = 62;
  sun.shadow.camera.top = 62;
  sun.shadow.camera.bottom = -62;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 2.2;
  sun.target.position.set(0, 0, 150);
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0xb9dff2, 0xcf9f6e, 0.42);
  scene.add(hemi);

  const ambient = new THREE.AmbientLight(0x9dc6dd, 0.08);
  scene.add(ambient);

  // A soft warm bounce off the sand, kept cheap.
  const bounce = new THREE.DirectionalLight(0xffd9a8, 0.1);
  bounce.position.set(-0.4, -0.5, -0.7);
  scene.add(bounce);

  /* ------------------------------------------------------- environment probe */
  onProgress(0.9);
  await frame();
  let envTexture: THREE.Texture | null = null;
  try {
    const envScene = new THREE.Scene();
    const envSky = buildSky(makeCtx(99));
    envScene.add(envSky.group);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(envScene, 0.04, 1, 20000);
    envTexture = target.texture;
    scene.environment = envTexture;
    scene.environmentIntensity = 0.42;
    envSky.dispose?.();
    pmrem.dispose();
  } catch {
    // environment probe is a bonus; the scene still lights correctly without it
  }

  onProgress(0.96);
  await frame();

  const sunOffset = SUN_DIR.clone().multiplyScalar(170);

  return {
    scene,
    heightfield,
    colliders,
    update(dt, elapsed, playerPos, camera) {
      sun.position.copy(playerPos).add(sunOffset);
      sun.target.position.copy(playerPos);
      sun.target.updateMatrixWorld();
      for (const m of modules) m.update?.(dt, elapsed, camera);
    },
    dispose() {
      for (const m of modules) m.dispose?.();
      envTexture?.dispose();
      scene.clear();
    },
  };
}
