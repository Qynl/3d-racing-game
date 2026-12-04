/**
 * Shared vehicle contract. Every car in Kōlea Bay — parked, traffic, police, taxi or
 * the one you steal — is built by `carmodels.ts` and handed back in this shape, so
 * the driving physics never has to care what it is driving.
 *
 * Local space: +Z is forward, +Y is up, origin on the ground between the axles.
 */
import type * as THREE from 'three';

export type CarKind = 'sedan' | 'hatch' | 'pickup' | 'sports' | 'taxi' | 'police' | 'van';

export interface CarDims {
  length: number;
  width: number;
  height: number;
  wheelBase: number;
  track: number;
  wheelRadius: number;
}

export interface CarModel {
  root: THREE.Group;
  /** Body shell; the physics tilts and squats this, not the root. */
  body: THREE.Group;
  /** Four wheels, origin at the hub, local +Z forward. */
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  brakeLights: THREE.Mesh[];
  /** Headlight glass, already emissive. */
  headlights: THREE.Mesh[];
  dims: CarDims;
  kind: CarKind;
}

export const CAR_DIMS: Record<CarKind, CarDims> = {
  sedan: { length: 4.66, width: 1.86, height: 1.46, wheelBase: 2.72, track: 1.58, wheelRadius: 0.34 },
  hatch: { length: 3.94, width: 1.74, height: 1.5, wheelBase: 2.42, track: 1.48, wheelRadius: 0.31 },
  pickup: { length: 5.32, width: 1.98, height: 1.78, wheelBase: 3.16, track: 1.66, wheelRadius: 0.38 },
  sports: { length: 4.42, width: 1.94, height: 1.18, wheelBase: 2.58, track: 1.62, wheelRadius: 0.33 },
  taxi: { length: 4.72, width: 1.88, height: 1.52, wheelBase: 2.76, track: 1.6, wheelRadius: 0.34 },
  police: { length: 4.9, width: 1.94, height: 1.54, wheelBase: 2.86, track: 1.62, wheelRadius: 0.35 },
  van: { length: 5.1, width: 2.02, height: 2.24, wheelBase: 3.1, track: 1.7, wheelRadius: 0.36 },
};

/** Paint colours used across traffic and parked cars. */
export const CAR_COLORS = [
  0xd8d3c4, 0x2f3a42, 0xb63a2f, 0x2f6f7a, 0xd9a53c, 0x7d8f6b, 0xe7e2d6, 0x8a5c3f, 0x3d5c8a,
  0xc9784f, 0x4b4f52, 0xa8c2c4,
] as const;
