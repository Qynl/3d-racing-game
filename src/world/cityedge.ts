/**
 * The edge of the city: the seawall and promenade along Ocean Drive, the beach
 * stairs, the low retaining curb that keeps traffic on the plateau, and the road-end
 * barriers where the grid stops. Everything samples the terrain, so nothing floats
 * and nothing is buried half a metre into a dune.
 */
import * as THREE from 'three';
import { GeoBuilder } from './buildings';
import { CITY_BOUNDS, CITY_GROUND, PLATFORM, ROADS } from './cityplan';
import type { WorldContext, WorldModule } from './types';

/* ------------------------------------------------------------------ palette */

const C = {
  stone: 0xcbbfa8,
  stoneLight: 0xdfd3ba,
  stoneDark: 0xa2957f,
  coping: 0xe8dcc2,
  kerb: 0xb3a78f,
  paving: 0xcdc0a6,
  pavingAlt: 0xc2b499,
  soil: 0x4a3a2b,
  rock: 0x7d7062,
  rockDark: 0x5f5549,
  metal: 0x39474a,
  metalDark: 0x272f31,
  concrete: 0xc9c2b2,
  chevronRed: 0xa8402f,
  chevronWhite: 0xeee6d4,
  signYellow: 0xd9b03c,
  signDark: 0x2b2b26,
  asphalt: 0x4a4640,
  wood: 0x9a7a52,
  woodDark: 0x6b5336,
  shower: 0x8f9a97,
} as const;

const scratch = new THREE.Color();
function shade(hex: number, d: number): number {
  scratch.setHex(hex).offsetHSL(0, 0, d);
  return scratch.getHex();
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/* -------------------------------------------------------------------- build */

export function buildCityEdge(ctx: WorldContext): WorldModule {
  const hf = ctx.heightfield;
  const rng = ctx.rng;
  const stone = new GeoBuilder();
  const metal = new GeoBuilder();

  const ground = (x: number, z: number) => hf.heightAt(x, z);

  /** Oriented-box collider helper (all of ours are axis-aligned except barriers). */
  const solid = (x: number, z: number, hx: number, hz: number, h: number, rot = 0) => {
    ctx.colliders.push({ x, z, r: Math.hypot(hx, hz), h, box: { hx, hz, rot } });
  };

  /* --------------------------------------------------------- slab paving */
  // Promenade deck between the Ocean Drive sidewalk and the seawall.
  const PROM_Z0 = 93.5;
  const PROM_Z1 = 97.7;
  for (let x = CITY_BOUNDS.x0; x < CITY_BOUNDS.x1; x += 2.2) {
    for (let z = PROM_Z0; z < PROM_Z1; z += 1.35) {
      const w = Math.min(2.2 - 0.06, CITY_BOUNDS.x1 - x);
      const d = Math.min(1.35 - 0.06, PROM_Z1 - z);
      const tint = (rng() - 0.5) * 0.05 + ((Math.floor(x / 2.2) + Math.floor(z / 1.35)) % 3) * 0.012;
      stone.quad(
        v3(x + 0.03, 4.36, z + 0.03),
        v3(x + 0.03, 4.36, z + d),
        v3(x + w, 4.36, z + d),
        v3(x + w, 4.36, z + 0.03),
        shade(C.paving, tint),
      );
    }
  }
  // Paved border along the road side of the promenade.
  for (let x = CITY_BOUNDS.x0; x < CITY_BOUNDS.x1; x += 2.0) {
    stone.box(2.0, 0.14, 0.34, x + 1.0, 4.36, PROM_Z0 + 0.17, shade(C.kerb, 0.01), 0, 0, 0);
  }

  /* -------------------------------------------------------------- seawall */
  const WALL_Z = 97.9;
  const WALL_HALF = 0.55;
  const WALL_TOP = CITY_GROUND + 0.64;
  const STAIRS = [-70, -10, 55, 105];
  const GAP = 2.1;

  const wallRuns: Array<[number, number]> = [];
  let runStart = CITY_BOUNDS.x0;
  for (const sx of STAIRS) {
    wallRuns.push([runStart, sx - GAP]);
    runStart = sx + GAP;
  }
  wallRuns.push([runStart, CITY_BOUNDS.x1]);

  for (const [a, b] of wallRuns) {
    if (b - a < 1) continue;
    // Segment the run so the wall follows the ground and gets a buttress rhythm.
    const seg = 4.0;
    for (let x = a; x < b - 0.01; x += seg) {
      const x1 = Math.min(b, x + seg);
      const cx = (x + x1) / 2;
      const outer = ground(cx, WALL_Z + WALL_HALF + 0.8);
      const base = Math.min(CITY_GROUND, outer) - 0.85;
      const top = WALL_TOP;
      const h = top - base;
      stone.box(x1 - x, h, WALL_HALF * 2, cx, base + h / 2, WALL_Z, shade(C.stone, (rng() - 0.5) * 0.05));
      // coping
      stone.box(x1 - x + 0.04, 0.14, WALL_HALF * 2 + 0.22, cx, top + 0.07, WALL_Z, C.coping);
      // buttress on the seaward face
      stone.box(0.42, h * 0.9, 0.3, cx, base + (h * 0.9) / 2, WALL_Z + WALL_HALF + 0.13, C.stoneDark);
      // drainage staining, small and irregular
      if (rng() < 0.45) {
        stone.box(0.1 + rng() * 0.1, h * (0.3 + rng() * 0.4), 0.04, cx + (rng() - 0.5) * 2.4, top - h * 0.25, WALL_Z + WALL_HALF + 0.29, C.stoneDark);
      }
    }
    solid((a + b) / 2, WALL_Z, (b - a) / 2 + 0.1, WALL_HALF + 0.3, 1.35);

    // Railing on the coping: posts, top rail and two thin rails.
    const railTop = WALL_TOP + 1.08;
    for (let x = a + 0.4; x <= b - 0.2; x += 2.4) {
      metal.box(0.075, 0.96, 0.075, x, WALL_TOP + 0.6, WALL_Z - 0.08, C.metal);
      metal.box(0.12, 0.05, 0.14, x, WALL_TOP + 0.1, WALL_Z - 0.08, C.metalDark);
    }
    const span = b - a;
    metal.box(span, 0.075, 0.1, (a + b) / 2, railTop, WALL_Z - 0.08, C.metal);
    metal.box(span, 0.05, 0.07, (a + b) / 2, railTop - 0.32, WALL_Z - 0.08, C.metal);
    metal.box(span, 0.05, 0.07, (a + b) / 2, railTop - 0.62, WALL_Z - 0.08, C.metal);
  }

  /* ---------------------------------------------------------- end returns */
  // The promenade runs the full width of the bay now, so the seawall has to turn
  // the corner at both ends instead of stopping in mid-air above the water.
  for (const side of [-1, 1] as const) {
    const x = side * (CITY_BOUNDS.x1 - 0.6);
    const base = Math.min(CITY_GROUND, ground(x + side * 1.4, 95.2)) - 0.85;
    const h = WALL_TOP - base;
    stone.box(1.2, h, 5.4, x, base + h / 2, 95.3, C.stone);
    stone.box(1.4, 0.14, 5.6, x, WALL_TOP + 0.07, 95.3, C.coping);
    stone.box(0.36, h * 0.9, 0.3, x + side * 0.62, base + h * 0.45, 97.9, C.stoneDark);
    for (let z = 93.1; z <= 97.6; z += 1.1) {
      metal.box(0.075, 0.92, 0.075, x - side * 0.1, WALL_TOP + 0.5, z, C.metal);
    }
    metal.box(0.09, 0.07, 4.7, x - side * 0.1, WALL_TOP + 0.99, 95.35, C.metal);
    metal.box(0.07, 0.05, 4.7, x - side * 0.1, WALL_TOP + 0.67, 95.35, C.metal);
    solid(x, 95.3, 0.6, 2.7, 1.35);
  }

  /* ------------------------------------------------------- beach stairways */
  for (const sx of STAIRS) {
    const width = 3.2;
    const treads = 9;
    const tread = 0.78;
    // The platform blends into the sand over the first few metres, so the flight
    // starts out where the ground actually falls away and a paved path leads to it.
    const z0 = 103.4;
    const flight = treads * tread;

    // landing at the wall, then a paved path out to the head of the stairs
    stone.box(width + 0.5, 0.18, 0.9, sx, CITY_GROUND + 0.09, 97.6, C.coping);
    for (let z = 98.4; z < z0; z += 0.7) {
      const g = ground(sx, z + 0.35);
      stone.box(width - 0.2, 0.12, 0.66, sx, g + 0.05, z + 0.35, shade(C.stone, (rng() - 0.5) * 0.04));
      stone.box(0.18, 0.16, 0.68, sx - width / 2, g + 0.07, z + 0.35, C.kerb);
      stone.box(0.18, 0.16, 0.68, sx + width / 2, g + 0.07, z + 0.35, C.kerb);
    }

    // Stone flight, each step set a little into the fall of the beach.
    let prevTop = ground(sx, z0) + 0.1;
    for (let i = 0; i < treads; i++) {
      const zc = z0 + i * tread + tread / 2;
      const sand = ground(sx, zc + tread * 0.5);
      const top = Math.min(prevTop - 0.02, Math.max(sand + 0.055, prevTop - 0.17));
      const base = Math.min(sand, top) - 0.55;
      const h = top - base;
      stone.box(width, h, tread + 0.02, sx, base + h / 2, zc, shade(i % 2 ? C.stoneLight : C.stone, 0));
      stone.box(width, 0.05, 0.1, sx, top + 0.02, zc - tread / 2 + 0.05, C.coping);
      prevTop = top;
    }

    // cheek walls either side of the flight
    for (const side of [-1, 1]) {
      const cx = sx + side * (width / 2 + 0.16);
      for (let i = 0; i < treads; i += 2) {
        const zc = z0 + i * tread + tread;
        const sand = ground(sx, zc);
        const top = sand + 0.62;
        const base = sand - 0.45;
        stone.box(0.32, top - base, tread * 2.1, cx, (top + base) / 2, zc, C.stoneDark);
      }
      // guide rail following the sand down
      let lastY = ground(sx, z0) + 0.95;
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const zc = z0 + t * flight;
        const y = ground(sx, zc) + 0.95;
        metal.box(0.06, Math.max(0.2, lastY - y + 0.85), 0.06, cx, (lastY + y) / 2 + 0.42, zc, C.metal);
        lastY = y;
      }
      const railMidZ = z0 + flight / 2;
      metal.box(0.06, 0.06, flight * 1.02, cx, ground(sx, railMidZ) + 0.98, railMidZ, C.metal, -0.16, 0, 0);
    }

    // Sign at the promenade: a small blue beach-access board.
    metal.box(0.06, 1.9, 0.06, sx - width / 2 - 0.9, CITY_GROUND + 0.95, 95.6, C.metalDark);
    stone.box(0.9, 0.55, 0.06, sx - width / 2 - 0.9, CITY_GROUND + 1.85, 95.6, C.coping);
    stone.box(0.5, 0.08, 0.02, sx - width / 2 - 0.9, CITY_GROUND + 1.9, 95.64, C.metal);
    stone.box(0.34, 0.08, 0.02, sx - width / 2 - 0.9, CITY_GROUND + 1.76, 95.64, C.metal);
  }

  /* ------------------------------------------------------- planted sea beds */
  const beds = [-112, -88, -64, -40, -14, 14, 38, 64, 88, 112];
  for (const bx of beds) {
    if (STAIRS.some((s) => Math.abs(s - bx) < 5.2)) continue;
    const w = 3.6;
    const d = 1.5;
    const z = 96.55;
    stone.box(w, 0.22, 0.18, bx, CITY_GROUND + 0.11, z - d / 2, C.kerb);
    stone.box(w, 0.22, 0.18, bx, CITY_GROUND + 0.11, z + d / 2, C.kerb);
    stone.box(0.18, 0.22, d, bx - w / 2, CITY_GROUND + 0.11, z, C.kerb);
    stone.box(0.18, 0.22, d, bx + w / 2, CITY_GROUND + 0.11, z, C.kerb);
    stone.box(w - 0.3, 0.08, d - 0.3, bx, CITY_GROUND + 0.06, z, C.soil);
    solid(bx, z, w / 2, d / 2, 0.3);
  }

  /* -------------------------------------------------------------- benches */
  const benchAt = (bx: number) => {
    const y = CITY_GROUND + 0.12;
    // seat slats
    for (let i = 0; i < 3; i++) {
      stone.box(1.9, 0.06, 0.14, bx, y + 0.45, 95.75 - i * 0.17, shade(C.wood, i * 0.02));
    }
    // back slats, tilted
    for (let i = 0; i < 3; i++) {
      stone.box(1.9, 0.12, 0.06, bx, y + 0.68 + i * 0.16, 96.18, shade(C.wood, i * 0.02), -0.16, 0, 0);
    }
    for (const side of [-1, 1]) {
      metal.box(0.07, 0.45, 0.5, bx + side * 0.82, y + 0.22, 95.85, C.metalDark);
      metal.box(0.06, 0.55, 0.06, bx + side * 0.82, y + 0.72, 96.15, C.metalDark, -0.16, 0, 0);
    }
    solid(bx, 95.95, 1.0, 0.35, 0.9);
  };
  for (const bx of [-100, -76, -52, -28, -4, 20, 44, 68, 92, 116]) {
    if (STAIRS.some((s) => Math.abs(s - bx) < 4)) continue;
    benchAt(bx);
  }

  /* ------------------------------------------------------------- showers */
  for (const sx of STAIRS) {
    const px = sx + 3.0;
    stone.box(1.1, 0.1, 1.1, px, CITY_GROUND + 0.05, 96.2, C.stoneDark);
    metal.box(0.1, 2.15, 0.1, px, CITY_GROUND + 1.1, 96.2, C.shower);
    metal.box(0.34, 0.08, 0.34, px - 0.14, CITY_GROUND + 2.2, 96.2, C.shower);
    metal.box(0.12, 0.06, 0.16, px - 0.32, CITY_GROUND + 2.14, 96.2, C.metal);
    solid(px, 96.2, 0.2, 0.2, 2.2);
  }

  /* -------------------------------------------------------- perimeter kerbs */
  // East and west: a low granite curb with piers, so nobody drives off the shelf.
  for (const side of [-1, 1]) {
    const x = side * (CITY_BOUNDS.x1 + 5.2);
    let pier = 0;
    for (let z = CITY_BOUNDS.z0 + 4; z < 92; z += 3) {
      const h = 0.42;
      stone.box(0.55, h, 2.94, x, CITY_GROUND + h / 2 - 0.06, z + 1.5, shade(C.kerb, (rng() - 0.5) * 0.05));
      stone.box(0.68, 0.1, 2.94, x, CITY_GROUND + h - 0.02, z + 1.5, C.stoneLight);
      if (pier++ % 3 === 0) {
        stone.box(0.8, 0.9, 0.8, x, CITY_GROUND + 0.42, z + 1.5, C.stone);
        stone.box(0.92, 0.12, 0.92, x, CITY_GROUND + 0.9, z + 1.5, C.coping);
      }
    }
    solid(x, (CITY_BOUNDS.z0 + 4 + 92) / 2, 0.45, (92 - CITY_BOUNDS.z0 - 4) / 2, 0.9);
  }

  // North edge: same treatment, broken where the cross streets leave the grid.
  const northZ = PLATFORM.z0 + 0.6;
  const gaps: Array<[number, number]> = [];
  for (const r of ROADS) {
    if (r.axis !== 'z') continue;
    gaps.push([r.center - r.width / 2 - 1.2, r.center + r.width / 2 + 1.2]);
  }
  let nx: number = CITY_BOUNDS.x0;
  for (const [g0, g1] of gaps) {
    buildNorthCurb(nx, g0);
    nx = g1;
  }
  buildNorthCurb(nx, CITY_BOUNDS.x1);

  function buildNorthCurb(a: number, b: number): void {
    if (b - a < 2) return;
    for (let x = a; x < b - 0.05; x += 3) {
      const x1 = Math.min(b, x + 3);
      const cx = (x + x1) / 2;
      const natural = ground(cx, northZ - 2.4);
      const top = Math.max(CITY_GROUND + 0.46, natural + 0.14);
      const base = CITY_GROUND - 0.4;
      const h = top - base;
      stone.box(x1 - x, h, 0.5, cx, base + h / 2, northZ, shade(C.kerb, (rng() - 0.5) * 0.05));
      stone.box(x1 - x, 0.1, 0.66, cx, top, northZ, C.stoneLight);
    }
    // A clipped hedge on the bank behind the curb softens the platform skirt and
    // hides the seam where the flat shelf meets the hillside.
    for (let x = a + 0.5; x < b - 0.5; x += 2.0) {
      const hh = 0.85 + rng() * 0.4;
      const gy = Math.min(CITY_GROUND, ground(x + 1.0, northZ - 1.0));
      stone.box(
        2.0,
        hh,
        1.25,
        x + 1.0,
        gy + hh / 2 + 0.02,
        northZ - 1.0,
        rng() < 0.5 ? 0x4c6b3f : 0x567645,
      );
    }
    solid((a + b) / 2, northZ, (b - a) / 2, 0.42, 1.0);
  }

  /* ----------------------------------------------------------- road ends */
  /** across: the axis the barrier spans, i.e. the direction of the road's width. */
  const chevron = (
    cx: number,
    cz: number,
    half: number,
    across: 'x' | 'z',
    facing: number,
  ) => {
    const w = across === 'x' ? half * 2 : 0.55;
    const d = across === 'x' ? 0.55 : half * 2;
    stone.box(w, 0.55, d, cx, CITY_GROUND + 0.275, cz, C.concrete);
    stone.box(w + 0.08, 0.18, d + 0.08, cx, CITY_GROUND + 0.5, cz, shade(C.concrete, -0.06));
    // red/white chevron panels on the face toward the city
    const panels = Math.max(4, Math.round(half * 1.4));
    for (let i = 0; i < panels; i++) {
      const t = (i + 0.5) / panels;
      const color = i % 2 === 0 ? C.chevronRed : C.chevronWhite;
      if (across === 'x') {
        stone.box((half * 2) / panels - 0.06, 0.34, 0.05, cx - half + t * half * 2, CITY_GROUND + 0.3, cz + facing * 0.29, color);
      } else {
        stone.box(0.05, 0.34, (half * 2) / panels - 0.06, cx + facing * 0.29, CITY_GROUND + 0.3, cz - half + t * half * 2, color);
      }
    }
    // reflective strip on the traffic side
    if (across === 'x') metal.box(half * 2 - 0.2, 0.07, 0.04, cx, CITY_GROUND + 0.44, cz + facing * 0.29, 0xd8d2c4);
    else metal.box(0.04, 0.07, half * 2 - 0.2, cx + facing * 0.29, CITY_GROUND + 0.44, cz, 0xd8d2c4);

    // Warning sign on a post, just off the shoulder of the road.
    const sx = across === 'x' ? cx + half + 0.9 : cx + facing * 0.9;
    const sz = across === 'x' ? cz + facing * 0.9 : cz + half + 0.9;
    metal.box(0.06, 2.0, 0.06, sx, CITY_GROUND + 1.0, sz, C.metalDark);
    stone.box(0.62, 0.62, 0.06, sx, CITY_GROUND + 2.05, sz, C.signYellow, 0, 0, Math.PI / 4);
    stone.box(0.24, 0.09, 0.03, sx, CITY_GROUND + 2.05, sz + 0.05, C.signDark, 0, 0, Math.PI / 4);
  };

  for (const road of ROADS) {
    if (road.axis === 'x') {
      for (const end of [road.from, road.to]) {
        const s = Math.sign(end) || 1;
        const bx = end + s * 3.4;
        const half = road.width / 2 + 0.9;
        chevron(bx, road.center, half, 'z', -s);
        solid(bx, road.center, 0.4, half, 1.0);
        // paved apron between the asphalt and the barrier
        for (let z = road.center - half; z < road.center + half; z += 2) {
          stone.quad(
            v3(Math.min(end, bx), 4.315, z),
            v3(Math.min(end, bx), 4.315, Math.min(z + 2, road.center + half)),
            v3(Math.max(end, bx), 4.315, Math.min(z + 2, road.center + half)),
            v3(Math.max(end, bx), 4.315, z),
            C.asphalt,
          );
        }
      }
    } else {
      // North ends get a barrier; the seaward ends get bollards so the promenade
      // stays walkable and the seawall does the stopping.
      const end = road.from;
      const bz = end - 1.7;
      const half = road.width / 2 + 0.9;
      chevron(road.center, bz, half, 'x', 1);
      solid(road.center, bz, half, 0.4, 1.0);
      for (let x = road.center - road.width / 2 + 0.4; x <= road.center + road.width / 2 - 0.3; x += 1.5) {
        stone.box(0.28, 0.85, 0.28, x, CITY_GROUND + 0.42, 96.5, C.stone);
        stone.box(0.34, 0.1, 0.34, x, CITY_GROUND + 0.88, 96.5, C.coping);
        solid(x, 96.5, 0.2, 0.2, 0.9);
      }
    }
  }

  /* --------------------------------------------------------------- assemble */
  const stoneMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.75,
    envMapIntensity: 1.0,
  });

  const group = new THREE.Group();
  group.name = 'city-edge';
  const meshes: THREE.Mesh[] = [];
  for (const [builder, mat, name] of [
    [stone, stoneMat, 'city-edge-stone'],
    [metal, metalMat, 'city-edge-metal'],
  ] as const) {
    const geo = builder.build();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    meshes.push(mesh);
  }

  return {
    group,
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      stoneMat.dispose();
      metalMat.dispose();
    },
  };
}
