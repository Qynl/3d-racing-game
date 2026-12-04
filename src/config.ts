/**
 * Shared art direction + world constants.
 * Every module in the project reads its palette and light direction from here so the
 * cove stays one coherent place.
 */
import * as THREE from 'three';

export const WORLD_SIZE = 760; // metres, square terrain centred on the origin
export const SEA_LEVEL = 0;

/** Warm late-afternoon sun, ~25° above the horizon, out over the bay. */
export const SUN_DIR = new THREE.Vector3(0.46, 0.33, 0.82).normalize();

export const PALETTE = {
  /* ground */
  sandDry: 0xecd7ae,
  sandBright: 0xf7e7c4,
  sandWet: 0xbfa077,
  sandUnder: 0x9c815e,
  sandShadow: 0xab8f69,

  grassSun: 0x86b84e,
  grassMid: 0x5d9a40,
  grassShade: 0x366a3a,
  scrub: 0x748648,

  rockDark: 0x4a423b,
  rockMid: 0x6e6054,
  rockLight: 0x9d8d7a,
  rockWarm: 0x8a6f57,

  /* water */
  waterShallow: 0x4fdfd2,
  waterMid: 0x12a5b2,
  waterDeep: 0x07506f,
  waterAbyss: 0x04344f,
  foam: 0xffffff,

  /* sky + light */
  skyZenith: 0x1f74b8,
  skyMid: 0x4aa3d6,
  skyHorizon: 0xffd9a2,
  sunDisc: 0xfff6dc,
  sunLight: 0xffd9a2,
  skyFill: 0x86c0e0,
  bounce: 0xe8c79a,
  haze: 0xffd2a0,

  /* foliage */
  trunk: 0x8b6a4b,
  trunkLight: 0xb99a75,
  frondDark: 0x3f7f37,
  frondMid: 0x69a844,
  frondLight: 0xa8cf62,
  palmNut: 0x6b5a2e,
  flower: 0xe0574f,

  /* props */
  timber: 0x7a5b3e,
  timberLight: 0xa8845c,
  rope: 0xc9b184,
  board: 0xf2e6cf,
} as const;

/** Golden-hour grade used by the post stack and fog. */
export const GRADE = {
  exposure: 0.98,
  bloomStrength: 0.22,
  bloomThreshold: 1.05,
  bloomRadius: 0.55,
  fogNear: 260,
  fogFar: 1900,
  grain: 0.014,
  vignette: 0.24,
  saturation: 1.12,
  contrast: 1.03,
} as const;

export type QualityName = 'low' | 'medium' | 'high';

export interface QualityTier {
  name: QualityName;
  terrainSegments: number;
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  bloom: boolean;
  grassClumps: number;
  palms: number;
  shrubs: number;
  rocks: number;
  msaa: number;
}

export function pickQuality(): QualityTier {
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const cores = navigator.hardwareConcurrency || 4;
  const lowPower = mobile || cores <= 4;

  if (lowPower) {
    return {
      name: 'medium',
      terrainSegments: 224,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      shadows: true,
      shadowMapSize: 2048,
      bloom: true,
      grassClumps: 7000,
      palms: 70,
      shrubs: 260,
      rocks: 90,
      msaa: 2,
    };
  }

  return {
    name: 'high',
    // 256² still samples the heightfield every 3 m; the old 320² spent another
    // 74k triangles on a surface whose detail comes from its textures.
    terrainSegments: 256,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    grassClumps: 14000,
    palms: 120,
    shrubs: 700,
    rocks: 180,
    msaa: 2,
  };
}

/** Deterministic helpers shared by every procedural system. */
export const WORLD_SEED = 20260417;
