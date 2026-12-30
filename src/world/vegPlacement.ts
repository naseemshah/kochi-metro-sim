// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Decides what grows where. Pure and seeded: the same chainage always gives the same plants, and
 * nothing here needs a canvas or WebGL. The planners are generators, so that the caller can
 * spread the work over several frames.
 */
import type { TrackSpline } from '../sim/spline';
import { hashCell, smoothstep, valueNoise } from './vegRandom';

export const KINDS = ['rainTree', 'mango', 'jackfruit', 'gulmohar', 'coconut', 'areca', 'shrub', 'banana', 'grove'] as const;
export type PlantKind = (typeof KINDS)[number];
export const KIND = Object.fromEntries(KINDS.map((k, i) => [k, i])) as Record<PlantKind, number>;

/** Clearance radius at scale 1, in metres. */
export const CROWN_R: Record<PlantKind, number> = {
  rainTree: 8.6, mango: 5.4, jackfruit: 4.1, gulmohar: 6.2, coconut: 4.4, areca: 1.7, shrub: 1.4, banana: 1.9, grove: 11,
};

export interface Plant {
  kind: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** Height relative to width. */
  stretch: number;
  /** Lean, as horizontal metres per metre of height. */
  lean: number;
  /** Two independent tint values in [0, 1). */
  shade: number;
  hue: number;
  /** Plants with a rank above the density setting are left out. */
  rank: number;
}

/** A tree that belongs to a drawn place and stands where it is told. */
export interface FixedPlant {
  kind: PlantKind;
  x: number;
  z: number;
  scale: number;
  /** Height relative to width; varied by default. */
  stretch?: number;
}

export interface PlacementSource {
  spline: TrackSpline;
  sampleLandCover?: (x: number, z: number) => number;
  isBlocked: (x: number, z: number, margin: number) => boolean;
  seed: number;
  /** Trees placed by hand; the others make room for them. */
  fixed?: readonly FixedPlant[];
  /** Height of the ground. Level without it. */
  heightAt?: (x: number, z: number) => number;
  /** Plant growth by chainage; the Blue Line's own without it. */
  lush?: (s: number) => number;
  /** Where every plant was noted by eye, so that nothing else grows there. */
  isNoted?: (x: number, z: number) => boolean;
  /** How grassy the ground was noted to be, 0 to 1, or null to go by the land cover. */
  notedGreen?: (x: number, z: number) => number | null;
}

export interface MedianSpec {
  /** Centre of the strip, in metres to the right of the track. */
  centreOffset: number;
  halfWidth: number;
  /** Height of the planted surface. */
  topY: number;
  /** False where a pier or a crossing interrupts the strip. */
  isClear?: (s: number) => boolean;
  /** Stretches without a planted median, in order. */
  gaps?: ReadonlyArray<{ from: number; to: number }>;
}

/** Trees are placed one by one up to this distance from the track, and as whole stands beyond. */
export const NEAR_BELT_M = 165;
export const FAR_BELT_M = 430;
const TREE_CELL = 6;
const GROVE_CELL = 24;

/** Track points that decide which chunk owns a spot on the ground. */
export class ChunkFrame {
  readonly s: number[] = [];
  readonly x: number[] = [];
  readonly z: number[] = [];
  private lo = 0;
  private hi = 0;

  constructor(spline: TrackSpline, readonly from: number, readonly to: number) {
    const step = 20;
    const first = Math.max(spline.startM, from - 320);
    const last = Math.min(spline.totalLengthM, to + 320);
    for (let s = first; ; s += step) {
      const c = Math.min(s, last);
      const p = spline.sampleAt(c);
      this.s.push(c);
      this.x.push(p.x);
      this.z.push(p.z);
      if (c >= last) break;
    }
    this.endsHere = to >= spline.totalLengthM - 0.01;
    this.widen();
  }

  private readonly endsHere: boolean;

  private widen(): void {
    this.lo = 0;
    this.hi = this.s.length - 1;
  }

  private nearest(x: number, z: number): number {
    let best = this.lo;
    let bestD = Infinity;
    for (let i = this.lo; i <= this.hi; i++) {
      const dx = x - this.x[i];
      const dz = z - this.z[i];
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** Distance from the track, or -1 where another chunk is nearer. */
  lateral(x: number, z: number): number {
    const i = this.nearest(x, z);
    const s = this.s[i];
    if (s < this.from || (s >= this.to && !this.endsHere)) return -1;
    let best = Infinity;
    for (let k = Math.max(0, i - 1); k < Math.min(this.s.length - 1, i + 1); k++) {
      const dx = this.x[k + 1] - this.x[k];
      const dz = this.z[k + 1] - this.z[k];
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - this.x[k]) * dx + (z - this.z[k]) * dz) / len2));
      best = Math.min(best, Math.hypot(x - this.x[k] - dx * t, z - this.z[k] - dz * t));
    }
    return best;
  }

  /** Visits the world-aligned squares of side `size` that reach within `reach` m of this chunk. */
  *blocks(size: number, reach: number): Generator<[number, number]> {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < this.s.length; i++) {
      if (this.s[i] < this.from || this.s[i] > this.to) continue;
      minX = Math.min(minX, this.x[i]);
      maxX = Math.max(maxX, this.x[i]);
      minZ = Math.min(minZ, this.z[i]);
      maxZ = Math.max(maxZ, this.z[i]);
    }
    const half = size * 0.71;
    for (let bx = Math.floor((minX - reach) / size); bx <= Math.floor((maxX + reach) / size); bx++) {
      for (let bz = Math.floor((minZ - reach) / size); bz <= Math.floor((maxZ + reach) / size); bz++) {
        this.widen();
        const cx = (bx + 0.5) * size;
        const cz = (bz + 0.5) * size;
        const i = this.nearest(cx, cz);
        if (Math.hypot(cx - this.x[i], cz - this.z[i]) > reach + half) continue;
        // Inside the square only track points about as near as this one can win.
        const span = Math.ceil((size * 3) / 20) + 2;
        this.lo = Math.max(0, i - span);
        this.hi = Math.min(this.s.length - 1, i + span);
        if (this.s[this.hi] >= this.from && this.s[this.lo] <= this.to) yield [bx, bz];
      }
    }
    this.widen();
  }
}

/**
 * Land-cover class, except that a small wooded patch among built-up squares counts as built-up:
 * along this corridor those are gardens between houses and shops, not woods.
 */
function siteClass(sample: (x: number, z: number) => number, x: number, z: number): number {
  const c = sample(x, z);
  if (c !== 10) return c;
  let built = 0;
  for (const [ox, oz] of [[72, 0], [-72, 0], [0, 72], [0, -72]]) if (sample(x + ox, z + oz) === 50) built++;
  return built >= 2 ? 50 : c;
}

/** Land-cover class at a spot, with the 70 m squares of the source broken up by noise. */
export function coverClass(src: PlacementSource, x: number, z: number): number {
  if (!src.sampleLandCover) return 30;
  const jx = (valueNoise(x / 19, z / 19, src.seed + 5) - 0.5) * 64;
  const jz = (valueNoise(x / 19, z / 19, src.seed + 6) - 0.5) * 64;
  return siteClass(src.sampleLandCover, x + jx, z + jz);
}

/**
 * Built-up land counts as mostly bare. Aerial and street photos of the corridor show roofs, shop
 * forecourts and swept yards there, with grass only in leftover strips, and the map data lacks
 * many of those buildings, so grass would claim plots that are not empty.
 */
const GREEN: Record<number, number> = { 10: 0.95, 20: 0.92, 30: 1, 40: 0.95, 50: 0.33, 60: 0.3, 80: 0.55, 90: 0.95, 95: 0.9 };

/** How grassy the ground is, 0 to 1, averaged over a few samples so that classes blend. */
export function greenAt(src: PlacementSource, x: number, z: number): number {
  const noted = src.notedGreen?.(x, z);
  if (noted !== undefined && noted !== null) return noted;
  if (!src.sampleLandCover) return 1;
  let sum = 0;
  for (const [ox, oz] of [[-24, -9], [9, -24], [24, 9], [-9, 24]]) sum += GREEN[siteClass(src.sampleLandCover, x + ox, z + oz)] ?? 0.7;
  return sum / 4;
}

/** Greener towards Aluva, Ambattukavu and Muttom; thinner through the city core. */
export function lushness(s: number): number {
  const core = smoothstep(12000, 13500, s) * (1 - smoothstep(21500, 23000, s));
  const north = 1 - smoothstep(6000, 8000, s);
  return 1 + 0.25 * north - 0.35 * core;
}

const isTree = (kind: number): boolean => kind <= KIND.areca;
const isPalm = (kind: number): boolean => kind === KIND.coconut || kind === KIND.areca;
/** A coconut palm must have company within this distance. */
export const PALM_COMPANY_M = 15;

/** Trees and bushes of one chunk. Yields between small batches of work. */
export function* planPlants(src: PlacementSource, frame: ChunkFrame, median?: MedianSpec): Generator<void, Plant[]> {
  const { seed, isBlocked } = src;
  const plants: Plant[] = [];
  const grid = new Map<number, Plant[]>();
  const key = (gx: number, gz: number): number => gx * 100003 + gz;
  const lush = (src.lush ?? lushness)((frame.from + frame.to) / 2);

  const neighbours = function* (x: number, z: number): Generator<Plant> {
    const gx = Math.floor(x / 16);
    const gz = Math.floor(z / 16);
    for (let ix = gx - 1; ix <= gx + 1; ix++) {
      for (let iz = gz - 1; iz <= gz + 1; iz++) yield* grid.get(key(ix, iz)) ?? [];
    }
  };
  const place = (kind: PlantKind, x: number, z: number, scale: number, ix: number, iz: number): void => {
    const palm = kind === 'coconut' || kind === 'areca';
    const p: Plant = {
      kind: KIND[kind], x, y: src.heightAt?.(x, z) ?? 0, z, scale,
      yaw: hashCell(ix, iz, seed + 21) * Math.PI * 2,
      stretch: 0.88 + hashCell(ix, iz, seed + 22) * (palm ? 0.42 : 0.26),
      lean: (hashCell(ix, iz, seed + 23) - 0.5) * (kind === 'coconut' ? 0.2 : 0.06),
      shade: hashCell(ix, iz, seed + 24),
      hue: hashCell(ix, iz, seed + 25),
      rank: hashCell(ix, iz, seed + 26),
    };
    plants.push(p);
    const k = key(Math.floor(x / 16), Math.floor(z / 16));
    const cell = grid.get(k);
    if (cell) cell.push(p);
    else grid.set(k, [p]);
  };
  const crowded = (kind: PlantKind, x: number, z: number, scale: number): boolean => {
    const r = CROWN_R[kind] * scale;
    const palm = isPalm(KIND[kind]);
    for (const q of neighbours(x, z)) {
      const both = palm && isPalm(q.kind);
      const gap = (r + CROWN_R[KINDS[q.kind]] * q.scale) * (both ? 0.42 : isTree(q.kind) ? 0.6 : 0.35);
      if ((x - q.x) ** 2 + (z - q.z) ** 2 < gap * gap) return true;
    }
    return false;
  };
  /** Plants the largest size of `kind` that fits, or nothing. */
  const fit = (kind: PlantKind, x: number, z: number, want: number, ix: number, iz: number): boolean => {
    for (const k of [1, 0.74, 0.55]) {
      const scale = want * k;
      if (scale < 0.42) return false;
      if (isBlocked(x, z, CROWN_R[kind] * scale) || crowded(kind, x, z, scale)) continue;
      place(kind, x, z, scale, ix, iz);
      return true;
    }
    return false;
  };

  for (const f of src.fixed ?? []) {
    if (frame.lateral(f.x, f.z) < 0) continue;
    place(f.kind, f.x, f.z, f.scale, Math.round(f.x), Math.round(f.z));
    const p = plants[plants.length - 1];
    p.rank = 0;
    p.lean = 0;
    p.stretch = f.stretch ?? p.stretch;
  }
  const handPlaced = plants.length;

  const per = 8;
  for (const [bx, bz] of frame.blocks(TREE_CELL * per, NEAR_BELT_M)) {
    for (let k = 0; k < per * per; k++) {
      const ix = bx * per + (k % per);
      const iz = bz * per + Math.floor(k / per);
      const x = (ix + hashCell(ix, iz, seed + 1)) * TREE_CELL;
      const z = (iz + hashCell(ix, iz, seed + 2)) * TREE_CELL;
      const u = hashCell(ix, iz, seed + 3);
      if (u > 0.95) continue;
      const lat = frame.lateral(x, z);
      if (lat < 8 || lat > NEAR_BELT_M || (lat < 70 && src.isNoted?.(x, z))) continue;
      const lc = coverClass(src, x, z);
      if (lc === 80) continue;
      const clump = smoothstep(0.46, 0.7, valueNoise(x / 44, z / 44, seed + 7) * 0.7 + valueNoise(x / 15, z / 15, seed + 8) * 0.3);
      const wooded = lc === 10 || lc === 95;
      const built = lc === 50;
      const density = wooded ? 0.06 + 0.5 * clump : lc === 20 ? 0.03 + 0.15 * clump : built ? 0.022 + 0.2 * clump : lc === 90 ? 0.02 : lc === 60 ? 0.01 : 0.008 + 0.16 * clump;
      const h = hashCell(ix, iz, seed + 9);
      // Garden trees stay small enough to stand between houses.
      const size = (built ? 0.5 : 0.62) + (built ? 0.28 : 0.55) * Math.pow(hashCell(ix, iz, seed + 10), 1.3);
      if (u < density * lush) {
        const palms = valueNoise(x / 62, z / 62, seed + 11);
        let kind: PlantKind;
        if (palms > 0.6 && h < 0.78) kind = h < 0.62 ? 'coconut' : 'areca';
        else if (clump > 0.45 && h < 0.16) kind = h < 0.1 ? 'coconut' : 'areca';
        else {
          const pick = (h * 7.13 + valueNoise(x / 80, z / 80, seed + 12) * 0.8) % 1;
          kind = pick < (built ? 0.06 : 0.22) ? 'rainTree' : pick < 0.56 ? 'mango' : pick < 0.82 ? 'jackfruit' : 'gulmohar';
        }
        if (fit(kind, x, z, size, ix, iz)) continue;
        // A small tree still fits many garden plots.
        if (kind !== 'areca' && fit(kind === 'coconut' ? 'areca' : 'jackfruit', x, z, 0.72, ix, iz)) continue;
      }
      // Bushes: under and around trees, in clusters, and above all along walls and road edges.
      const banana = h > 0.86 && lc !== 95;
      const kind: PlantKind = banana ? 'banana' : 'shrub';
      const scale = (banana ? 0.75 : 0.55) + 0.65 * hashCell(ix, iz, seed + 13);
      const r = CROWN_R[kind] * scale;
      const v = hashCell(ix, iz, seed + 14);
      const open = (wooded ? 0.12 : built ? 0.02 : 0.04) + (built ? 0.14 : 0.3) * clump;
      if (v > 0.62 || isBlocked(x, z, r)) continue;
      if (v < open || (v < (built ? 0.22 : 0.62) && lat < 120 && isBlocked(x, z, r + 2.4))) {
        if (!crowded(kind, x, z, scale)) place(kind, x, z, scale, ix, iz);
      }
    }
    yield;
  }

  // No lone palms: one without company becomes a broadleaf tree, or goes.
  for (let i = plants.length - 1; i >= handPlaced; i--) {
    const p = plants[i];
    if (!isPalm(p.kind)) continue;
    let company = false;
    for (const q of neighbours(p.x, p.z)) {
      if (q !== p && q.kind >= 0 && isTree(q.kind) && (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < PALM_COMPANY_M ** 2) company = true;
    }
    if (company) continue;
    const scale = Math.min(p.scale, 0.8);
    if (!isBlocked(p.x, p.z, CROWN_R.mango * scale)) {
      p.kind = KIND.mango;
      p.scale = scale;
      p.lean = 0;
    } else {
      p.kind = -1;
    }
  }
  yield;

  for (const [bx, bz] of frame.blocks(GROVE_CELL * 4, FAR_BELT_M)) {
    for (let k = 0; k < 16; k++) {
      const ix = bx * 4 + (k % 4);
      const iz = bz * 4 + (k >> 2);
      const x = (ix + 0.1 + 0.8 * hashCell(ix, iz, seed + 31)) * GROVE_CELL;
      const z = (iz + 0.1 + 0.8 * hashCell(ix, iz, seed + 32)) * GROVE_CELL;
      const lat = frame.lateral(x, z);
      if (lat < NEAR_BELT_M + 8 || lat > FAR_BELT_M) continue;
      const lc = coverClass(src, x, z);
      const clump = smoothstep(0.3, 0.7, valueNoise(x / 90, z / 90, seed + 33));
      const p = lc === 10 || lc === 95 ? 0.42 + 0.4 * clump : lc === 50 ? 0.04 + 0.2 * clump : lc === 80 ? 0 : 0.04 + 0.2 * clump;
      const scale = 0.7 + 0.45 * hashCell(ix, iz, seed + 34);
      if (hashCell(ix, iz, seed + 35) < p * lush && !isBlocked(x, z, CROWN_R.grove * scale)) place('grove', x, z, scale, ix, iz);
    }
    yield;
  }

  if (median && frame.from >= 0) {
    const n0 = Math.ceil(frame.from / 1.15);
    for (let i = n0; i * 1.15 < frame.to; i++) {
      const s = i * 1.15;
      if (median.isClear && !median.isClear(s)) continue;
      if (hashCell(i, 7, seed + 41) > 0.45 + 0.6 * valueNoise(s / 23, 0.5, seed + 42)) continue;
      const pose = src.spline.sampleAt(s);
      const scale = 0.3 + 0.2 * hashCell(i, 8, seed + 43);
      const room = Math.max(0, median.halfWidth - CROWN_R.shrub * scale);
      const o = median.centreOffset + (hashCell(i, 9, seed + 44) * 2 - 1) * room;
      place('shrub', pose.x + pose.rx * o, pose.z + pose.rz * o, scale, i, 10);
      plants[plants.length - 1].y += median.topY;
    }
  }
  return plants.filter((p) => p.kind >= 0);
}

export const TILE_M = 16;
const TUFT_SIDE = 26;
export const TUFTS_PER_TILE = TUFT_SIDE * TUFT_SIDE;
/** Per tuft: x, z, yaw, size, rank, column of the grass texture, greenness, y. */
export const TUFT_STRIDE = 8;

/** Fixed shuffle, so that any leading part of a tile's tufts covers the tile evenly. */
const TUFT_ORDER = ((): Uint16Array => {
  const order = Uint16Array.from({ length: TUFTS_PER_TILE }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(hashCell(i, 3, 77) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
})();

/** Grass of one 16 m tile, ordered by rank. */
export function planGrassTile(src: PlacementSource, tx: number, tz: number, y: number): Float32Array {
  const { seed, isBlocked } = src;
  const x0 = tx * TILE_M;
  const z0 = tz * TILE_M;
  const corner = [greenAt(src, x0, z0), greenAt(src, x0 + TILE_M, z0), greenAt(src, x0, z0 + TILE_M), greenAt(src, x0 + TILE_M, z0 + TILE_M)];
  // Test 4 m squares first; only squares near an edge need a test for each tuft.
  const free = new Uint8Array(16);
  for (let i = 0; i < 16; i++) free[i] = isBlocked(x0 + ((i % 4) + 0.5) * 4, z0 + ((i >> 2) + 0.5) * 4, 3.5) ? 0 : 1;
  const cell = TILE_M / TUFT_SIDE;
  const out = new Float32Array(TUFTS_PER_TILE * TUFT_STRIDE);
  let n = 0;
  for (let k = 0; k < TUFTS_PER_TILE; k++) {
    const id = TUFT_ORDER[k];
    const ix = tx * TUFT_SIDE + (id % TUFT_SIDE);
    const iz = tz * TUFT_SIDE + Math.floor(id / TUFT_SIDE);
    const fx = Math.min(0.9999, ((id % TUFT_SIDE) + hashCell(ix, iz, seed + 51)) / TUFT_SIDE);
    const fz = Math.min(0.9999, (Math.floor(id / TUFT_SIDE) + hashCell(ix, iz, seed + 52)) / TUFT_SIDE);
    const x = x0 + fx * TILE_M;
    const z = z0 + fz * TILE_M;
    const nearEdge = !free[Math.floor(fx * 4) + Math.floor(fz * 4) * 4];
    if (nearEdge && isBlocked(x, z, 0.45)) continue;
    const green = (corner[0] * (1 - fx) + corner[1] * fx) * (1 - fz) + (corner[2] * (1 - fx) + corner[3] * fx) * fz;
    const patch = valueNoise(x / 9, z / 9, seed + 53);
    const h = hashCell(ix, iz, seed + 54);
    // Weeds and seeding grass come in patches, and along edges that nobody mows.
    const rough = patch + (nearEdge ? 0.16 : 0);
    const col = h < 0.1 ? 2 : rough > 0.7 ? (h < 0.6 ? 3 : 1) : rough > 0.52 ? (h < 0.6 ? 1 : 0) : h > 0.9 ? 3 : 0;
    const o = n * TUFT_STRIDE;
    out[o] = x;
    out[o + 1] = z;
    out[o + 2] = hashCell(ix, iz, seed + 55) * Math.PI * 2;
    out[o + 3] = (0.62 + 0.5 * patch + 0.35 * h * h) * (col === 0 ? 0.85 : 1.1) * cell * 1.45;
    out[o + 4] = k / TUFTS_PER_TILE;
    out[o + 5] = col;
    out[o + 6] = green;
    out[o + 7] = src.heightAt ? src.heightAt(x, z) + y : y;
    n++;
  }
  return out.slice(0, n * TUFT_STRIDE);
}
