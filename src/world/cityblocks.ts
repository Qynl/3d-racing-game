/**
 * Builds every city building from the shared lot plan.
 *
 * Lots are placed deterministically and then collision-resolved against each other,
 * so a plan change can never silently stack two buildings or push a shopfront out
 * over the kerb. Houses win over speculative back-row shops, and the police station
 * wins over everything on its block.
 */
import * as THREE from 'three';
import { CITY_GROUND, CIVIC_LOTS, LOTS, blockAt, type Lot } from './cityplan';
import { Buckets } from './buildings';
import { emitCityBuilding, pickCityPalette, type CityBuildingSpec } from './citybuildings';
import { mulberry32 } from '../engine/noise';
import type { Collider, WorldContext, WorldModule } from './types';

/** World axis-aligned bounds of a rotated footprint. Exact for 90° rotations. */
interface Bounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function boundsOf(x: number, z: number, w: number, d: number, ry: number): Bounds {
  const ca = Math.abs(Math.cos(ry));
  const sa = Math.abs(Math.sin(ry));
  const hx = (w / 2) * ca + (d / 2) * sa;
  const hz = (w / 2) * sa + (d / 2) * ca;
  return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
}

function overlaps(a: Bounds, b: Bounds, pad = 0.12): boolean {
  return a.x0 < b.x1 - pad && a.x1 > b.x0 + pad && a.z0 < b.z1 - pad && a.z1 > b.z0 + pad;
}

function lotBase(lot: Lot, shift = 0): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeRotationY(lot.ry);
  m.setPosition(
    lot.x + Math.sin(lot.ry) * shift,
    CITY_GROUND - 0.06,
    lot.z + Math.cos(lot.ry) * shift,
  );
  return m;
}

function specFor(lot: Lot, rng: () => number): CityBuildingSpec {
  const palette = pickCityPalette(rng, lot.kind);
  const civic = lot.kind === 'civic';
  // Hotels get one extra storey so the downtown skyline steps up toward the sea.
  const floors = civic ? 3 : THREE.MathUtils.clamp(lot.floors + (lot.kind === 'hotel' ? 1 : 0), 1, 10);
  const fireEscape = !civic && lot.kind !== 'house' && rng() < 0.16;
  return {
    ...palette,
    width: lot.w,
    depth: lot.d,
    floors,
    kind: lot.kind,
    // Awnings and balconies would collide with the fire-escape ladders, so a
    // building chooses one language per facade.
    awning: !civic && !fireEscape && rng() < 0.58,
    sign: !civic ? rng() < 0.6 : true,
    fireEscape,
    balcony: !civic && !fireEscape && ((lot.kind === 'hotel' && rng() < 0.7) || rng() < 0.12),
    civic,
  };
}

export function buildCityBlocks(ctx: WorldContext): WorldModule {
  const buckets = new Buckets();
  const placed: Bounds[] = [];
  let count = 0;

  // Houses first so the quiet residential row is never crowded out by back-lane
  // shops; civic buildings next because the police station owns its block.
  const order: Lot[] = [
    ...LOTS.filter((l) => l.kind === 'house'),
    ...CIVIC_LOTS,
    ...LOTS.filter((l) => l.kind !== 'house'),
  ];

  const houses = new Set(order.filter((l) => l.kind === 'house').map((l) => l.id));

  for (const lot of order) {
    // The residential band is zoned for cottages. The generic plan also proposes
    // back-lane shops there, whose service walls would face the street or collide
    // with the gardens, so those are dropped rather than shoehorned in.
    if (lot.kind !== 'house' && blockAt(lot.x, lot.z)?.kind === 'residential') continue;

    const isHouse = houses.has(lot.id);
    // Cottages get pushed back so their verandas stop short of the building line.
    const shift = isHouse ? -0.55 : 0;
    const cx = lot.x + Math.sin(lot.ry) * shift;
    const cz = lot.z + Math.cos(lot.ry) * shift;
    const bounds = boundsOf(cx, cz, lot.w, lot.d, lot.ry);
    if (placed.some((b) => overlaps(bounds, b))) continue;

    const rng = mulberry32(0x51c17a3 + count * 2654435761);
    const spec = specFor(lot, rng);
    emitCityBuilding(buckets, spec, lotBase(lot, shift), rng);
    placed.push(bounds);
    count++;

    // ---- collision
    const height = isHouse ? 8.2 : Math.max(1, spec.floors) * 3.25 + 1.4;
    const collider: Collider = {
      x: cx,
      z: cz,
      r: Math.hypot(lot.w / 2, lot.d / 2),
      // The walker rotates world space into box space with +rot, which matches a
      // mesh rotated by -rot. Keep the sign so a future angled lot stays solid.
      box: { hx: lot.w / 2 + 0.24, hz: lot.d / 2 + 0.24, rot: -lot.ry },
      h: height,
    };
    ctx.colliders.push(collider);

    if (isHouse) {
      // the veranda and its steps stick out past the footprint
      const offZ = lot.d / 2 + 1.35;
      ctx.colliders.push({
        x: cx + Math.sin(lot.ry) * offZ,
        z: cz + Math.cos(lot.ry) * offZ,
        r: Math.hypot(lot.w / 2, 1.3),
        box: { hx: lot.w / 2, hz: 1.3, rot: -lot.ry },
        h: 3.2,
      });
    }
  }

  /* -------------------------------------------------------------- materials */

  const materials: Record<string, THREE.Material> = {
    wall: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.7,
    }),
    roof: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.35,
      envMapIntensity: 1.0,
    }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.12,
      metalness: 0.62,
      envMapIntensity: 1.5,
    }),
    cloth: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    ground: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
    }),
  };

  const group = new THREE.Group();
  group.name = 'city-blocks';
  const meshes: THREE.Mesh[] = [];

  for (const entry of buckets.entries()) {
    const material = materials[entry.key];
    if (!material) continue;
    const mesh = new THREE.Mesh(entry.geometry, material);
    mesh.castShadow = entry.key === 'wall' || entry.key === 'roof' || entry.key === 'cloth';
    mesh.receiveShadow = true;
    mesh.name = `city-${entry.key}`;
    group.add(mesh);
    meshes.push(mesh);
  }

  group.userData.buildingCount = count;

  return {
    group,
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const mat of Object.values(materials)) mat.dispose();
    },
  };
}
