/**
 * The cove itself: a baked heightfield, its shoreline, and the colour/biome rules
 * that every other system references.
 *
 * Layout: an island roughly 600 m across. A wide sandy cove opens to the south (+Z),
 * a volcanic headland reaches west, a second point closes the east, and green ridges
 * climb behind the beach. Beyond the island the seabed falls away to deep water.
 */
import * as THREE from 'three';
import { Noise, clamp, lerp, smoothstep, smootherstep } from '../engine/noise';
import { PALETTE, SEA_LEVEL, WORLD_SEED, WORLD_SIZE } from '../config';
import { CITY_GROUND, PLATFORM } from './cityplan';

export type Biome = 'water' | 'wetSand' | 'sand' | 'grass' | 'scrub' | 'rock';

export class Heightfield {
  readonly size = WORLD_SIZE;
  readonly half = WORLD_SIZE / 2;
  readonly res: number;
  readonly stride: number;
  readonly step: number;
  /** Row-major grid of heights, (res + 1)^2 samples. */
  readonly data: Float32Array;

  private noise: Noise;

  constructor(res = 512, seed = WORLD_SEED) {
    this.res = res;
    this.stride = res + 1;
    this.step = WORLD_SIZE / res;
    this.data = new Float32Array(this.stride * this.stride);
    this.noise = new Noise(seed ^ 0x9e3779b9);

    for (let iz = 0; iz <= res; iz++) {
      const z = -this.half + iz * this.step;
      const row = iz * this.stride;
      for (let ix = 0; ix <= res; ix++) {
        const x = -this.half + ix * this.step;
        this.data[row + ix] = this.heightRaw(x, z);
      }
    }
  }

  /** Analytic terrain height before baking. Keep it deterministic. */
  heightRaw(x: number, z: number): number {
    const n = this.noise;
    const R = 300;
    const px = x / R;
    const pz = z / R;

    // Coastline wobble
    const wob =
      0.105 * n.fbm(px * 1.15 + 4.7, pz * 1.15 - 2.3, 3) +
      0.04 * n.fbm(px * 3.4 - 1.2, pz * 3.4 + 5.1, 3);

    // Slightly wider than it is long
    const r = Math.hypot(px * 0.93, pz * 1.04);
    let land = 1 - r - wob;

    // The cove: a bay bitten out of the south
    const bx = px * 0.56;
    const bz = (pz - 0.95) * 0.92;
    const bay = Math.exp(-(bx * bx + bz * bz) * 1.42);
    land -= 0.7 * bay;

    // Headland reaching west, and a smaller eastern point
    const hx = px + 0.94;
    const hz = pz - 0.05;
    land += 0.6 * Math.exp(-(hx * hx * 2.6 + hz * hz * 8.5));
    const ex = px - 1.0;
    const ez = pz + 0.12;
    land += 0.42 * Math.exp(-(ex * ex * 3.4 + ez * ez * 10.0));

    // A low sand spit stretching into the bay from the west beach
    const sx = px + 0.28;
    const sz = pz - 0.78;
    land += 0.2 * Math.exp(-(sx * sx * 9.0 + sz * sz * 3.0));

    let h: number;

    if (land >= 0) {
      // Beach: 3.4 m of rise over ~90 m, then dunes, then ridges
      const beach = smoothstep(0, 0.3, land) * 3.4;
      const dunes = smoothstep(0.24, 0.58, land) * 2.6;
      const inland = smoothstep(0.33, 1.15, land);
      const ridge = n.ridged(px * 1.85 + 7.1, pz * 1.85 - 4.3, 5);
      const mass = 14 + 38 * ridge * ridge;
      h = beach + dunes + Math.pow(inland, 1.55) * mass;

      // wind-cut dune detail, kept off the wet sand
      h += n.fbm(px * 11.0, pz * 11.0, 3) * 0.42 * smoothstep(0.02, 0.22, land);
      // broad dune mounds near the back of the beach
      h += (n.fbm(px * 4.3 + 12, pz * 4.3, 2) + 0.5) * 1.1 * smoothstep(0.1, 0.34, land);
      // rock strata on the high ground
      h += n.ridged(px * 5.6, pz * 5.6, 4) * 1.5 * smoothstep(0.62, 0.95, land);
    } else {
      const d = -land;
      h = -0.35 - 15 * smoothstep(0, 0.52, d) - 15 * smoothstep(0.38, 1.25, d);
      // The bay keeps a broad, bright turquoise shelf
      const shelf = lerp(h, -4.6 - n.fbm(px * 6.0, pz * 6.0, 2) * 1.4, clamp(bay * 0.95, 0, 1));
      h = shelf;
      // rocky fingers and reef heads
      h += n.ridged(px * 9.0 + 3, pz * 9.0 - 8, 3) * 1.6 * smoothstep(0.02, 0.65, d);
    }

    // The city platform: a dead-flat shelf behind the beach. Roads, kerbs and car
    // suspension all assume exactly this height, so the flattening has to be total;
    // the edge blends out over eighteen metres into the natural terrace.
    const plat = platformMask(x, z);
    if (plat > 0.001) {
      h = lerp(h, CITY_GROUND, plat);
    }

    // A sea stack outside the cove: a small island the eye can rest on
    const stackX = px - 0.42;
    const stackZ = pz - 1.02;
    const stack = Math.exp(-(stackX * stackX * 90 + stackZ * stackZ * 90));
    if (stack > 0.02) h = Math.max(h, lerp(-9, 9.5, stack));

    // Far offshore: keep falling away
    const offshore = smoothstep(1.15, 1.9, Math.hypot(px, pz));
    h = lerp(h, -26, offshore);

    return h;
  }

  /** 1 inside the city terrace, 0 outside. Used for placement decisions. */
  townMask(x: number, z: number, land = Number.NaN): number {
    const l = Number.isFinite(land)
      ? land
      : 1 - Math.hypot(x / 300, z / 300);
    const mx = smoothstep(PLATFORM.x1 + 24, PLATFORM.x1 - 12, Math.abs(x));
    const mz =
      smoothstep(PLATFORM.z0 - 24, PLATFORM.z0 - 2, z) *
      smoothstep(PLATFORM.z1 + 24, PLATFORM.z1 + 4, z);
    return mx * mz * smoothstep(0.02, 0.14, l);
  }

  isTown(x: number, z: number): boolean {
    return this.townMask(x, z) > 0.55;
  }

  /** Bilinear height sample in world space. */
  heightAt(x: number, z: number): number {
    const gx = (x + this.half) / this.step;
    const gz = (z + this.half) / this.step;
    if (gx < 0 || gz < 0 || gx >= this.res || gz >= this.res) return -26;
    const ix = gx | 0;
    const iz = gz | 0;
    const fx = gx - ix;
    const fz = gz - iz;
    const i = iz * this.stride + ix;
    const h00 = this.data[i];
    const h10 = this.data[i + 1];
    const h01 = this.data[i + this.stride];
    const h11 = this.data[i + this.stride + 1];
    return lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz);
  }

  /** Surface normal from central differences. */
  normalAt(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.65;
    const hl = this.heightAt(x - e, z);
    const hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e);
    const hu = this.heightAt(x, z + e);
    return target.set(hl - hr, 2 * e, hd - hu).normalize();
  }

  /** 0 = flat, 1 = vertical. */
  slopeAt(x: number, z: number): number {
    const n = this.normalAt(x, z, TMP_NORMAL);
    return 1 - clamp(n.y, 0, 1);
  }

  biomeAt(x: number, z: number): Biome {
    const h = this.heightAt(x, z);
    if (h < SEA_LEVEL - 0.25) return 'water';
    if (h < SEA_LEVEL + 0.55) return 'wetSand';
    const slope = this.slopeAt(x, z);
    if (slope > 0.52 && h > 1.2) return 'rock';
    if (h > 22 + this.noise.noise2(x * 0.02, z * 0.02) * 6) return 'scrub';
    if (h > 3.1 + this.noise.noise2(x * 0.03 + 4, z * 0.03) * 1.6) return 'grass';
    if (slope > 0.34) return 'rock';
    return 'sand';
  }

  /** Vertex colour for the terrain mesh — warm sand, sunlit grass, dark volcanic rock. */
  colorAt(x: number, z: number, target = new THREE.Color()): THREE.Color {
    const n = this.noise;
    const h = this.heightAt(x, z);
    const slope = this.slopeAt(x, z);

    const grain = n.fbm(x * 0.09, z * 0.09, 3);
    const fine = n.fbm(x * 0.42 + 9, z * 0.42 - 3, 2);

    const dry = tmpA.setHex(PALETTE.sandDry);
    const bright = tmpB.setHex(PALETTE.sandBright);
    target.copy(dry).lerp(bright, clamp(0.5 + grain * 0.55, 0, 1));

    // damp, darker sand at the waterline
    const wet = 1 - smoothstep(0.1, 1.15, h + fine * 0.2);
    target.lerp(tmpC.setHex(PALETTE.sandWet), wet * 0.92);
    target.lerp(tmpC.setHex(PALETTE.sandUnder), smoothstep(-0.4, -2.2, h) * 0.8);

    // grass and scrub inland — never on the beach itself, which stays gold
    const beachZone = smoothstep(95, 102, z);
    const grassMix =
      smoothstep(2.4, 5.4, h + grain * 1.5) *
      (1 - smoothstep(0.4, 0.78, slope)) *
      (1 - beachZone);
    if (grassMix > 0.001) {
      const g1 = tmpA.setHex(PALETTE.grassSun);
      const g2 = tmpB.setHex(PALETTE.grassMid);
      const g3 = tmpC.setHex(PALETTE.grassShade);
      const shade = clamp(0.5 + n.fbm(x * 0.07 - 5, z * 0.07 + 2, 3) * 0.9, 0, 1);
      g1.lerp(g2, shade).lerp(g3, smoothstep(0.45, 0.95, shade) * 0.8);
      // sun-dried golden patches, so the hills are not one flat green
      const dry = smoothstep(
        0.42,
        0.86,
        n.fbm(x * 0.019 + 13, z * 0.019 - 7, 3) * 0.5 + 0.5,
      );
      g1.lerp(tmpD.setHex(0xa8a05c), dry * 0.6);
      target.lerp(g1, grassMix * 0.95);
    }

    // volcanic rock on the steep stuff and high ridges
    const rockMix = Math.max(
      smoothstep(0.42, 0.72, slope),
      smoothstep(30, 48, h + grain * 6) * 0.55,
    );
    if (rockMix > 0.001) {
      const r1 = tmpA.setHex(PALETTE.rockMid);
      const r2 = tmpB.setHex(PALETTE.rockDark);
      const r3 = tmpC.setHex(PALETTE.rockWarm);
      const strata = n.fbm(x * 0.28, z * 0.28, 3);
      r1.lerp(r2, clamp(0.5 + strata * 0.7, 0, 1)).lerp(r3, clamp(fine * 0.6 + 0.3, 0, 1) * 0.4);
      target.lerp(r1, rockMix);
    }

    // fine mottling so large areas never read as a single flat fill
    target.offsetHSL(0, 0, (grain * 0.5 + fine * 0.5) * 0.035);
    return target;
  }

  /** Convenience: is this point above water? */
  isLand(x: number, z: number): boolean {
    return this.heightAt(x, z) > SEA_LEVEL;
  }

  /** Walkable ground height, treating deep water as the seabed. */
  groundAt(x: number, z: number): number {
    return this.heightAt(x, z);
  }

  /** Depth of water at a point (0 when dry). */
  waterDepthAt(x: number, z: number): number {
    return Math.max(0, SEA_LEVEL - this.heightAt(x, z));
  }
}

/**
 * 1 on the flat city platform, easing to 0 outside it. The seaward edge drops away
 * quickly (five metres) so the promenade reads as a real seawall above the sand;
 * the landward edges get a long eighteen-metre skirt into the hillside.
 */
function platformMask(x: number, z: number): number {
  const dx = Math.max(PLATFORM.x0 - x, 0, x - PLATFORM.x1);
  const dz = Math.max(PLATFORM.z0 - z, 0, z - PLATFORM.z1);
  const d = Math.hypot(dx, dz);
  const skirt = z > PLATFORM.z1 ? 5 : dz > 0 ? 14 : 18;
  return 1 - smoothstep(0, skirt, d);
}

const TMP_NORMAL = new THREE.Vector3();
const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
const tmpC = new THREE.Color();
const tmpD = new THREE.Color();

export const smoother = smootherstep;

/** Shared singleton heightfield — baked once, sampled by every world system. */
let shared: Heightfield | null = null;
export function getHeightfield(res = 512): Heightfield {
  if (!shared) shared = new Heightfield(res);
  return shared;
}
