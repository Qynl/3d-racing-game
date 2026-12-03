/**
 * Shared art direction + world constants.
 * Every module in the project reads its palette and light direction from here so the
 * cove stays one coherent place.
 */
import * as THREE from 'three';

export const WORLD_SIZE = 760; // metres, square terrain centred on the origin
export const SEA_LEVEL = 0;

/** Warm late-afternoon sun, ~25° above the horizon, out over the bay. */
export const SUN_DIR = new THREE.Vector3(0.52, 0.44, 0.73).normalize();

export const PALETTE = {
  /* ground */
  sandDry: 0xf4e3c3,
  sandBright: 0xfbf0da,
  sandWet: 0xc8ab84,
  sandUnder: 0xa98f6c,
  sandShadow: 0xb89c78,

  grassSun: 0x93c257,
  grassMid: 0x6ba54a,
  grassShade: 0x3f7742,
  scrub: 0x7d8f4c,

  rockDark: 0x4a423b,
  rockMid: 0x6e6054,
  rockLight: 0x9d8d7a,
  rockWarm: 0x8a6f57,

  /* water */
  waterShallow: 0x7ff0dd,
  waterMid: 0x2ec6c4,
  waterDeep: 0x0b5a7c,
  waterAbyss: 0x063c5c,
  foam: 0xffffff,

  /* sky + light */
  skyZenith: 0x3a95cf,
  skyMid: 0x7cc3e2,
  skyHorizon: 0xffe6bd,
  sunDisc: 0xfff6dc,
  sunLight: 0xffe3b4,
  skyFill: 0x9fd0e8,
  bounce: 0xe8c79a,
  haze: 0xffd9ae,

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
  exposure: 1.06,
  bloomStrength: 0.42,
  bloomThreshold: 0.92,
  bloomRadius: 0.55,
  fogNear: 90,
  fogFar: 780,
  grain: 0.028,
  vignette: 0.34,
  saturation: 1.06,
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
      terrainSegments: 320,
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
    terrainSegments: 512,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    shadows: true,
    shadowMapSize: 4096,
    bloom: true,
    grassClumps: 26000,
    palms: 170,
    shrubs: 900,
    rocks: 220,
    msaa: 4,
  };
}

/** Deterministic helpers shared by every procedural system. */
export const WORLD_SEED = 20260417;
