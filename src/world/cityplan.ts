/**
 * The city plan — the single source of truth for Kōlea Bay's streets.
 *
 * Every system reads this: the road mesh, the building lots, the street furniture,
 * the scatter guards that keep palms off the asphalt, the traffic lane loops, the
 * pedestrian paths and the HUD minimap. Nothing is allowed to invent its own
 * coordinates, because that is exactly how a town ends up with a market stall in
 * the middle of a boulevard.
 *
 * Coordinate convention: +X east, +Z south (toward the sea). The city platform is
 * perfectly flat at CITY_GROUND, so roads, cars and kerbs never wobble.
 */

export const CITY_GROUND = 4.3;

/** Extent of the flat platform carved into the terrace. */
export const PLATFORM = { x0: -188, x1: 188, z0: -82, z1: 98 } as const;

/** Walkable city proper: everything inside this rectangle is city-built. */
export const CITY_BOUNDS = { x0: -180, x1: 180, z0: -74, z1: 96 } as const;

/** Sidewalk width from kerb to building line. */
export const SIDEWALK = 3;

export type RoadAxis = 'x' | 'z';

export interface Road {
  id: string;
  name: string;
  /** 'x' roads run east–west; 'z' roads run north–south. */
  axis: RoadAxis;
  /** Cross-axis centre: z for 'x' roads, x for 'z' roads. */
  center: number;
  /** Start and end along the road's own axis. */
  from: number;
  to: number;
  width: number;
  /** Parking lanes are painted and occupied by parked cars. */
  parking: boolean;
  kind: 'ocean' | 'main' | 'avenue' | 'street';
}

const EDGE = CITY_BOUNDS.x0;
const EDGE_E = CITY_BOUNDS.x1;
const COAST = CITY_BOUNDS.z1;
const INLAND = CITY_BOUNDS.z0;

export const ROADS: Road[] = [
  {
    id: 'ocean',
    name: 'Ocean Drive',
    axis: 'x',
    center: 84,
    from: EDGE,
    to: EDGE_E,
    width: 13,
    parking: true,
    kind: 'ocean',
  },
  {
    id: 'main',
    name: 'Main Street',
    axis: 'x',
    center: 48,
    from: EDGE,
    to: EDGE_E,
    width: 11,
    parking: true,
    kind: 'main',
  },
  {
    id: 'koa',
    name: 'Koa Avenue',
    axis: 'x',
    center: 0,
    from: EDGE,
    to: EDGE_E,
    width: 9,
    parking: true,
    kind: 'avenue',
  },
  {
    id: 'hala',
    name: 'Hala Boulevard',
    axis: 'x',
    center: -38,
    from: EDGE,
    to: EDGE_E,
    width: 11,
    parking: true,
    kind: 'avenue',
  },
  {
    id: 'h1',
    name: 'Hibiscus Lane',
    axis: 'z',
    center: -144,
    from: INLAND,
    to: COAST,
    width: 10,
    parking: false,
    kind: 'street',
  },
  {
    id: 'c2',
    name: 'Palms Court',
    axis: 'z',
    center: -96,
    from: INLAND,
    to: COAST,
    width: 9,
    parking: true,
    kind: 'street',
  },
  {
    id: 'c3',
    name: 'Kōlea Road',
    axis: 'z',
    center: -48,
    from: INLAND,
    to: COAST,
    width: 9,
    parking: true,
    kind: 'street',
  },
  {
    id: 'c4',
    name: 'Trade Wind Way',
    axis: 'z',
    center: 0,
    from: INLAND,
    to: COAST,
    width: 10,
    parking: true,
    kind: 'street',
  },
  {
    id: 'c5',
    name: 'Coconut Row',
    axis: 'z',
    center: 48,
    from: INLAND,
    to: COAST,
    width: 9,
    parking: true,
    kind: 'street',
  },
  {
    id: 'c6',
    name: 'Lau Street',
    axis: 'z',
    center: 96,
    from: INLAND,
    to: COAST,
    width: 9,
    parking: false,
    kind: 'street',
  },
  {
    id: 'c7',
    name: 'Coral Way',
    axis: 'z',
    center: 144,
    from: INLAND,
    to: COAST,
    width: 10,
    parking: true,
    kind: 'street',
  },
];

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export function roadSpan(road: Road): Rect {
  const c = road.center;
  const half = road.width / 2;
  if (road.axis === 'x') {
    return { x0: road.from, x1: road.to, z0: c - half, z1: c + half };
  }
  return { x0: c - half, x1: c + half, z0: road.from, z1: road.to };
}

/** Asphalt rectangles, intersections included by construction. */
export const ROAD_RECTS: Rect[] = ROADS.map(roadSpan);

/** Sidewalk rectangles flanking each road, minus the intersections. */
export function sidewalkRects(): Rect[] {
  const out: Rect[] = [];
  for (const road of ROADS) {
    const c = road.center;
    const half = road.width / 2;
    for (const side of [-1, 1] as const) {
      if (road.axis === 'x') {
        out.push({
          x0: road.from,
          x1: road.to,
          z0: c + side * half,
          z1: c + side * (half + SIDEWALK),
        });
      } else {
        out.push({
          x0: c + side * half,
          x1: c + side * (half + SIDEWALK),
          z0: road.from,
          z1: road.to,
        });
      }
    }
  }
  return out;
}

export const SIDEWALK_RECTS = sidewalkRects().map((r) => ({
  x0: Math.min(r.x0, r.x1),
  x1: Math.max(r.x0, r.x1),
  z0: Math.min(r.z0, r.z1),
  z1: Math.max(r.z0, r.z1),
}));

/* ------------------------------------------------------------------- blocks */

export type BlockKind = 'downtown' | 'shops' | 'residential' | 'park' | 'civic';

export interface Block extends Rect {
  id: string;
  kind: BlockKind;
}

const EW = ROADS.filter((r) => r.axis === 'x').sort((a, b) => a.center - b.center);
const NS = ROADS.filter((r) => r.axis === 'z').sort((a, b) => a.center - b.center);

function edgesFromRoads(): { xs: number[]; zs: number[] } {
  const xs: number[] = [CITY_BOUNDS.x0];
  for (const r of NS) {
    xs.push(r.center - r.width / 2 - SIDEWALK);
    xs.push(r.center + r.width / 2 + SIDEWALK);
  }
  xs.push(CITY_BOUNDS.x1);

  const zs: number[] = [CITY_BOUNDS.z0];
  for (const r of EW) {
    zs.push(r.center - r.width / 2 - SIDEWALK);
    zs.push(r.center + r.width / 2 + SIDEWALK);
  }
  zs.push(CITY_BOUNDS.z1);
  return { xs, zs };
}

const EDGES = edgesFromRoads();

export const BLOCKS: Block[] = (() => {
  const list: Block[] = [];
  const zBands: Array<[number, number]> = [];
  for (let i = 0; i < EDGES.zs.length; i += 2) {
    if (EDGES.zs[i + 1] !== undefined) zBands.push([EDGES.zs[i], EDGES.zs[i + 1]]);
  }
  const xBands: Array<[number, number]> = [];
  for (let i = 0; i < EDGES.xs.length; i += 2) xBands.push([EDGES.xs[i], EDGES.xs[i + 1]]);

  for (let row = 0; row < zBands.length; row++) {
    for (let col = 0; col < xBands.length; col++) {
      const [x0, x1] = xBands[col];
      const [z0, z1] = zBands[row];
      // Leave a little breathing room at the platform edge.
      if (x1 - x0 < 8 || z1 - z0 < 6) continue;
      const mid = (z0 + z1) / 2;
      const kind: BlockKind =
        row === 0
          ? 'residential'
          : mid > 0 && mid < 45
            ? 'downtown'
            : 'shops';
      list.push({
        id: `b${row}${col}`,
        x0,
        x1,
        z0,
        z1,
        kind,
      });
    }
  }

  // Two parks and the civic block, chosen by grid position so they stay put when
  // the plan grows: the central park by Kōlea Road, a smaller seaside green west,
  // and the police/civic block just east of downtown.
  const park = list.find((b) => b.id === 'b12');
  if (park) {
    park.kind = 'park';
    park.id = 'park';
  }
  const parkWest = list.find((b) => b.id === 'b31');
  if (parkWest) {
    parkWest.kind = 'park';
    parkWest.id = 'park-west';
  }
  const civic = list.find((b) => b.id === 'b14');
  if (civic) {
    civic.kind = 'civic';
    civic.id = 'civic';
  }
  return list;
})();

/* --------------------------------------------------------------------- lots */

export type LotKind = 'shop' | 'hotel' | 'house' | 'civic' | 'corner';

export interface Lot {
  id: string;
  block: string;
  kind: LotKind;
  /** Footprint centre. */
  x: number;
  z: number;
  /** Width along the street, depth back from it. */
  w: number;
  d: number;
  /** Rotation so the shopfront faces the street. */
  ry: number;
  floors: number;
  /** Which edge of the block it sits on: helps detail passes. */
  edge: 'north' | 'south' | 'east' | 'west';
}

function rngFrom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hasRoadAt(axis: RoadAxis, line: number, lo: number, hi: number): number {
  let best = 0;
  for (const r of ROADS) {
    if (r.axis !== axis) continue;
    if (Math.abs(r.center - line) > 0.5) continue;
    if (r.from <= lo + 0.5 && r.to >= hi - 0.5) best = Math.max(best, r.width);
  }
  return best;
}

export const LOTS: Lot[] = (() => {
  const lots: Lot[] = [];
  let n = 0;

  for (const block of BLOCKS) {
    if (block.kind === 'park' || block.kind === 'civic') continue;
    const row = Number(block.id[1]);
    const downtown = block.kind === 'downtown';
    const coastal = row >= 3;
    const floorLow = downtown ? 4 : 2;
    const floorHigh = downtown ? 9 : coastal ? 5 : 4;
    const frontKinds: LotKind[] = downtown
      ? ['hotel', 'shop', 'hotel', 'corner']
      : coastal
        ? ['hotel', 'shop', 'shop', 'hotel']
        : ['shop', 'shop', 'hotel'];
    const depthLimit = Math.max(7.5, (block.z1 - block.z0 - 2) / 2);
    const xDepthLimit = Math.max(7.5, (block.x1 - block.x0 - 2) / 2);

    const run = (
      edge: Lot['edge'],
      a0: number,
      a1: number,
      depth: number,
      seed: number,
      floors: [number, number],
      kinds: LotKind[],
    ) => {
      const rand = rngFrom(seed);
      let cursor = a0;
      while (cursor < a1 - 5) {
        const maxW = edge === 'north' || edge === 'south' ? 15 : 15;
        const w = Math.min(a1 - cursor, 8 + rand() * (maxW - 8));
        if (w < 6) break;
        const gap = 0.35 + rand() * 0.8;
        const cx = edge === 'north' || edge === 'south' ? cursor + w / 2 : 0;
        const cz = edge === 'north' || edge === 'south' ? 0 : cursor + w / 2;
        const d = Math.min(depth, 10 + rand() * 3);
        const fl = floors[0] + Math.floor(rand() * (floors[1] - floors[0] + 1));

        let x = 0;
        let z = 0;
        let ry = 0;
        if (edge === 'south') {
          x = cx;
          z = block.z1 - d / 2;
          ry = 0;
        } else if (edge === 'north') {
          x = cx;
          z = block.z0 + d / 2;
          ry = Math.PI;
        } else if (edge === 'west') {
          x = block.x0 + d / 2;
          z = cz;
          ry = -Math.PI / 2;
        } else {
          x = block.x1 - d / 2;
          z = cz;
          ry = Math.PI / 2;
        }

        lots.push({
          id: `l${n++}`,
          block: block.id,
          kind: kinds[Math.floor(rand() * kinds.length)],
          x,
          z,
          w,
          d,
          ry,
          floors: fl,
          edge,
        });
        cursor += w + gap;
      }
      return cursor;
    };

    if (block.kind !== 'residential') {
      // South frontage (faces +Z, front doors on the sun side).
      run('south', block.x0 + 0.6, block.x1 - 0.6, Math.min(downtown ? 13 : 12, depthLimit), 11 + n * 7, [floorLow, floorHigh], frontKinds);
      // North frontage.
      run('north', block.x0 + 0.6, block.x1 - 0.6, Math.min(downtown ? 12 : 11, depthLimit), 71 + n * 13, [Math.max(2, floorLow - 1), floorHigh], frontKinds);

      const zPad = Math.min(downtown ? 13 : 12, depthLimit) + 1.2;
      const sideFloors: [number, number] = downtown ? [2, 5] : [1, 3];
      run('west', block.z0 + zPad, block.z1 - zPad, Math.min(12, xDepthLimit), 131 + n * 17, sideFloors, ['shop', 'corner']);
      run('east', block.z0 + zPad, block.z1 - zPad, Math.min(12, xDepthLimit), 191 + n * 19, sideFloors, ['shop', 'corner']);
    }
  }

  // Residential band: cottages on both frontages, wider spacing, gardens between.
  for (const block of BLOCKS) {
    if (block.kind !== 'residential') continue;
    const rand = rngFrom(Math.floor(block.x0 * 3 + block.z0 * 7) + 4001);
    for (const edge of ['south', 'north'] as const) {
      let cursor = block.x0 + 1.5;
      while (cursor < block.x1 - 7) {
        const w = 8 + rand() * 4;
        const d = 8 + rand() * 2.5;
        lots.push({
          id: `l${n++}`,
          block: block.id,
          kind: 'house',
          x: cursor + w / 2,
          z: edge === 'south' ? block.z1 - d / 2 - 1.6 : block.z0 + d / 2 + 1.6,
          w,
          d,
          ry: edge === 'south' ? 0 : Math.PI,
          floors: 2,
          edge,
        });
        cursor += w + 3 + rand() * 3.5;
      }
    }
  }

  return lots;
})();

/** Lots that are civic buildings rather than shops. */
export const CIVIC_LOTS: Lot[] = (() => {
  const out: Lot[] = [];
  const civic = BLOCKS.find((b) => b.kind === 'civic');
  if (!civic) return out;
  const cx = (civic.x0 + civic.x1) / 2;
  const cz = (civic.z0 + civic.z1) / 2;
  out.push({
    id: 'police',
    block: civic.id,
    kind: 'civic',
    x: cx,
    z: cz + 2,
    w: 24,
    d: 14,
    ry: 0,
    floors: 3,
    edge: 'south',
  });
  return out;
})();

/* ------------------------------------------------------------ queries */

export function inRect(x: number, z: number, r: Rect, m = 0): boolean {
  return x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;
}

/** True anywhere on the asphalt, optionally padded by `m`. */
export function onRoad(x: number, z: number, m = 0): boolean {
  for (const r of ROAD_RECTS) if (inRect(x, z, r, m)) return true;
  return false;
}

export function onSidewalk(x: number, z: number, m = 0): boolean {
  for (const r of SIDEWALK_RECTS) if (inRect(x, z, r, m)) return true;
  return false;
}

export function inLot(x: number, z: number, m = 0): boolean {
  for (const l of LOTS) {
    const ca = Math.cos(l.ry);
    const sa = Math.sin(l.ry);
    const dx = x - l.x;
    const dz = z - l.z;
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    if (Math.abs(lx) <= l.w / 2 + m && Math.abs(lz) <= l.d / 2 + m) return true;
  }
  for (const l of CIVIC_LOTS) {
    const ca = Math.cos(l.ry);
    const sa = Math.sin(l.ry);
    const dx = x - l.x;
    const dz = z - l.z;
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    if (Math.abs(lx) <= l.w / 2 + m && Math.abs(lz) <= l.d / 2 + m) return true;
  }
  return false;
}

export function blockAt(x: number, z: number): Block | null {
  for (const b of BLOCKS) if (inRect(x, z, b)) return b;
  return null;
}

/** Everything inside the platform is city ground: no scatter props allowed. */
export function isCity(x: number, z: number): boolean {
  return inRect(x, z, PLATFORM, 2);
}

/** Free space for street furniture: sidewalk or block interior, not asphalt. */
export function isPaving(x: number, z: number): boolean {
  return onSidewalk(x, z) || !!blockAt(x, z);
}

/** Where a car may be spawned: exactly on the asphalt. */
export function nearestRoad(x: number, z: number): { x: number; z: number; yaw: number } {
  let best = { x, z, yaw: 0, dist: Infinity };
  for (const r of ROADS) {
    if (r.axis === 'x') {
      const cx = Math.min(Math.max(x, r.from + 3), r.to - 3);
      const cz = r.center + (z > r.center ? 2.2 : -2.2);
      const dist = Math.hypot(cx - x, cz - z);
      if (dist < best.dist) best = { x: cx, z: cz, yaw: Math.PI / 2, dist };
    } else {
      const cz = Math.min(Math.max(z, r.from + 3), r.to - 3);
      const cx = r.center + (x > r.center ? 2.2 : -2.2);
      const dist = Math.hypot(cx - x, cz - z);
      if (dist < best.dist) best = { x: cx, z: cz, yaw: 0, dist };
    }
  }
  return { x: best.x, z: best.z, yaw: best.yaw };
}

/* --------------------------------------------------------- lane geometry */

/**
 * Clockwise traffic loops around each block, offset into the correct (right-hand)
 * lane of the surrounding streets. This is what the traffic AI and the radar use.
 */
export interface TrafficLoop {
  id: string;
  points: Array<{ x: number; z: number }>;
  length: number;
}

function laneOffsetFor(road: Road): number {
  // Keep the lane centre clear of the parking strip. With 2.2 m of kerbside parking
  // the driving lane is squeezed toward the centreline, otherwise moving cars clip
  // the mirrors off every parked car on the boulevard.
  const parking = road.parking ? 2.2 : 0;
  return SIDEWALK + road.width / 4 + parking / 2;
}

export function adjacentRoads(b: Block): {
  north?: Road;
  south?: Road;
  east?: Road;
  west?: Road;
} {
  return {
    south: ROADS.find(
      (r) => r.axis === 'x' && Math.abs(r.center - (b.z1 + SIDEWALK + r.width / 2)) < 0.6,
    ),
    north: ROADS.find(
      (r) => r.axis === 'x' && Math.abs(r.center - (b.z0 - SIDEWALK - r.width / 2)) < 0.6,
    ),
    east: ROADS.find(
      (r) => r.axis === 'z' && Math.abs(r.center - (b.x1 + SIDEWALK + r.width / 2)) < 0.6,
    ),
    west: ROADS.find(
      (r) => r.axis === 'z' && Math.abs(r.center - (b.x0 - SIDEWALK - r.width / 2)) < 0.6,
    ),
  };
}

export const TRAFFIC_LOOPS: TrafficLoop[] = (() => {
  const loops: TrafficLoop[] = [];
  for (const b of BLOCKS) {
    const { north: northRoad, south: southRoad, east: eastRoad, west: westRoad } = adjacentRoads(b);
    if (!southRoad || !northRoad || !eastRoad || !westRoad) continue;

    const so = laneOffsetFor(southRoad);
    const no = laneOffsetFor(northRoad);
    const eo = laneOffsetFor(eastRoad);
    const wo = laneOffsetFor(westRoad);

    // Clockwise: east along the north kerb, south along the east kerb,
    // west along the south kerb, north along the west kerb.
    const pts = [
      { x: b.x0 - 2, z: b.z0 - no },
      { x: b.x1 + 2, z: b.z0 - no },
      { x: b.x1 + eo, z: b.z0 - 2 },
      { x: b.x1 + eo, z: b.z1 + 2 },
      { x: b.x1 + 2, z: b.z1 + so },
      { x: b.x0 - 2, z: b.z1 + so },
      { x: b.x0 - wo, z: b.z1 + 2 },
      { x: b.x0 - wo, z: b.z0 - 2 },
    ];
    let length = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % pts.length];
      length += Math.hypot(c.x - a.x, c.z - a.z);
    }
    loops.push({ id: `loop-${b.id}`, points: pts, length });
  }
  return loops;
})();

/**
 * Sidewalk loops around each block, inset so pedestrians walk on the paving rather
 * than on the kerb or through a shop window.
 */
export const PED_LOOPS: TrafficLoop[] = (() => {
  const out: TrafficLoop[] = [];
  for (const b of BLOCKS) {
    const roads = adjacentRoads(b);
    if (!roads.north || !roads.south || !roads.east || !roads.west) continue;
    // Offset OUTWARD onto the middle of each sidewalk, never inside the block.
    const o = SIDEWALK / 2;
    const pts = [
      { x: b.x0 - o, z: b.z0 - o },
      { x: b.x1 + o, z: b.z0 - o },
      { x: b.x1 + o, z: b.z1 + o },
      { x: b.x0 - o, z: b.z1 + o },
    ];
    let length = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % 4];
      length += Math.hypot(c.x - a.x, c.z - a.z);
    }
    if (length > 20) out.push({ id: `ped-${b.id}`, points: pts, length });
  }
  return out;
})();

/** Straight sidewalk runs, used for pedestrian streams along the boulevards. */
export const SIDEWALK_PATHS: Array<{ id: string; a: { x: number; z: number }; b: { x: number; z: number }; side: number }> = (() => {
  const out: Array<{ id: string; a: { x: number; z: number }; b: { x: number; z: number }; side: number }> = [];
  for (const road of ROADS) {
    for (const side of [-1, 1] as const) {
      const off = road.width / 2 + SIDEWALK / 2;
      if (road.axis === 'x') {
        out.push({
          id: `${road.id}-${side}`,
          a: { x: road.from + 2, z: road.center + side * off },
          b: { x: road.to - 2, z: road.center + side * off },
          side,
        });
      } else {
        out.push({
          id: `${road.id}-${side}`,
          a: { x: road.center + side * off, z: road.from + 2 },
          b: { x: road.center + side * off, z: road.to - 2 },
          side,
        });
      }
    }
  }
  return out;
})();

/** Kerbside parking bays on every road that has parking, used by parked cars. */
export function parkingBays(): Array<{ x: number; z: number; yaw: number }> {
  const out: Array<{ x: number; z: number; yaw: number }> = [];
  const nearJunction = (axis: RoadAxis, along: number): boolean =>
    ROADS.some(
      (r) =>
        r.axis !== axis &&
        Math.abs(r.center - along) < r.width / 2 + 8 + SIDEWALK,
    );

  for (const road of ROADS) {
    if (!road.parking) continue;
    const off = road.width / 2 - 1.4;
    if (road.axis === 'x') {
      for (let x = road.from + 8; x < road.to - 8; x += 7.6) {
        if (nearJunction('x', x)) continue;
        out.push({ x, z: road.center + off, yaw: Math.PI / 2 });
        out.push({ x, z: road.center - off, yaw: -Math.PI / 2 });
      }
    } else {
      for (let z = road.from + 8; z < road.to - 8; z += 7.6) {
        if (nearJunction('z', z)) continue;
        out.push({ x: road.center + off, z, yaw: 0 });
        out.push({ x: road.center - off, z, yaw: Math.PI });
      }
    }
  }
  return out;
}
