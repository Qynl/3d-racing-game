/**
 * Shadow proxies for the city.
 *
 * The detailed building mesh is ~1.4 M triangles, and every one of them was drawn a
 * second time into the shadow map, 46 m around the player. At that distance a tower's
 * shadow is its silhouette, so a box of the same footprint and height casts a shadow
 * the eye cannot tell apart — for about two thousand triangles instead of a million
 * and a half. The proxy never reaches the colour buffer (colour and depth writes off),
 * it exists only inside the shadow pass.
 */
import * as THREE from 'three';
import { CITY_GROUND, CIVIC_LOTS, LOTS } from './cityplan';
import { GeoBuilder } from './buildings';
import type { WorldContext, WorldModule } from './types';

/** Storey height used by citybuildings, plus the parapet. */
const FLOOR = 3.16;
const PARAPET = 1.1;

export function buildCityShadows(ctx: WorldContext): WorldModule {
  const geo = new GeoBuilder();
  const add = (x: number, z: number, w: number, d: number, ry: number, floors: number): void => {
    const h = floors * FLOOR + PARAPET;
    geo.box(w + 0.1, h, d + 0.1, x, CITY_GROUND + h / 2, z, 0x000000, ry);
  };

  for (const lot of LOTS) {
    const floors = Math.min(10, lot.floors + (lot.kind === 'hotel' ? 1 : 0));
    add(lot.x, lot.z, lot.w, lot.d, lot.ry, floors);
  }
  for (const lot of CIVIC_LOTS) add(lot.x, lot.z, lot.w, lot.d, lot.ry, lot.floors);

  const geometry = geo.build();
  const group = new THREE.Group();
  group.name = 'city-shadows';
  if (geometry) {
    const material = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      transparent: false,
      toneMapped: false,
    });
    material.name = 'city-shadow-proxy';
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'city-shadow-proxy';
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    group.add(mesh);
  }

  void ctx;
  return { group };
}
