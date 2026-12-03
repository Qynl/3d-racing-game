/**
 * The contract every world system implements. Systems are independent three.js
 * builders; they never talk to each other directly — they all read the same
 * Heightfield and the same seeded RNG, and they register circle colliders so the
 * player cannot walk through their trunks and boulders.
 */
import type * as THREE from 'three';
import type { Heightfield } from './heightfield';
import type { QualityTier } from '../config';

export interface Collider {
  x: number;
  z: number;
  /** Bounding radius in metres, used for broad-phase checks. */
  r: number;
  /** Height of the obstacle above ground; used only for camera collision. */
  h?: number;
  /** When present the collider is an oriented box instead of a circle. */
  box?: { hx: number; hz: number; rot: number };
}

export interface WorldContext {
  heightfield: Heightfield;
  quality: QualityTier;
  /** Deterministic random source for this system. */
  rng: () => number;
  sunDir: THREE.Vector3;
  /** Push colliders here during build. */
  colliders: Collider[];
}

export interface WorldModule {
  group: THREE.Group;
  update?: (dt: number, elapsed: number, camera?: THREE.Camera) => void;
  dispose?: () => void;
}

export const SEA = 0;
