// SPDX-License-Identifier: GPL-3.0-or-later
//
// Shared railway turnout, crossover, and track-merge geometry helpers.
// Keeps branch centrelines tangential at junctions, trims/tapers converging rails, concrete plinths,
// ballast shoulders, and sleepers so tracks merge cleanly without blunt protruding ends or overlap.
import type { GeoBatch, PathLike, Profile } from './geoKit';
import { HALF_GAUGE, railTop, railWeb } from './trackShapes';
import type { Line, LinePose } from './yardGeometry';

export interface TangentJoin {
  x: number;
  y: number;
  z: number;
  /** Unit tangent along the branch direction at the junction. */
  tx: number;
  tz: number;
}

export interface SnapResult extends TangentJoin {
  d: number;
  dist: number;
  rx: number;
  rz: number;
}

/** Finds the closest point on `line` to `(x, z)` and returns its pose with unit tangent `(tx, tz)`. */
export function snapPointToLine(line: Line, x: number, z: number, stepM = 1): SnapResult {
  const n = Math.max(2, Math.ceil(line.lengthM / stepM));
  const ds = line.lengthM / n;
  let bestD = 0;
  let bestDist2 = Infinity;
  for (let i = 0; i <= n; i++) {
    const d = i * ds;
    const p = line.at(d);
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestD = d;
    }
  }
  // Local golden-section refinement around bestD
  let lo = Math.max(0, bestD - ds);
  let hi = Math.min(line.lengthM, bestD + ds);
  const phi = (Math.sqrt(5) - 1) / 2;
  let a = hi - phi * (hi - lo);
  let b = lo + phi * (hi - lo);
  const dist2At = (d: number): number => {
    const p = line.at(d);
    return (p.x - x) ** 2 + (p.z - z) ** 2;
  };
  let fa = dist2At(a);
  let fb = dist2At(b);
  for (let k = 0; k < 24; k++) {
    if (fa < fb) {
      hi = b;
      b = a;
      fb = fa;
      a = hi - phi * (hi - lo);
      fa = dist2At(a);
    } else {
      lo = a;
      a = b;
      fa = fb;
      b = lo + phi * (hi - lo);
      fb = dist2At(b);
    }
  }
  const d = (lo + hi) * 0.5;
  const p = line.at(d);
  // Right-hand perpendicular is (rx, rz) = (-tz, tx), so forward tangent is (rz, -rx)
  const tx = p.rz;
  const tz = -p.rx;
  const len = Math.hypot(tx, tz) || 1;
  return {
    d,
    dist: Math.sqrt(dist2At(d)),
    x: p.x,
    y: p.y,
    z: p.z,
    tx: tx / len,
    tz: tz / len,
    rx: p.rx,
    rz: p.rz,
  };
}

/** Unit horizontal tangent of a `LinePose` (since rx = -tz, rz = tx). */
export function lineTangent(p: Pick<LinePose, 'rx' | 'rz'>): { tx: number; tz: number } {
  const len = Math.hypot(p.rz, -p.rx) || 1;
  return { tx: p.rz / len, tz: -p.rx / len };
}

/**
 * Wraps a `Line` so its start and/or end meet parent tracks tangentially using a C1 cubic Hermite
 * turnout lead over `leadM` metres. Preserves exact position and heading at `d = 0` / `lengthM`.
 */
export function hermiteBlendLine(
  base: Line,
  opts: { start?: TangentJoin; end?: TangentJoin; leadM?: number }
): Line {
  const len = base.lengthM;
  if (len < 2 || (!opts.start && !opts.end)) return base;
  const lead = opts.leadM ?? 22;
  const hasBoth = !!(opts.start && opts.end);
  const startLead = opts.start ? Math.min(lead, len * (hasBoth ? 0.42 : 0.6)) : 0;
  const endLead = opts.end ? Math.min(lead, len * (hasBoth ? 0.42 : 0.6)) : 0;

  const evalPose = (dInput: number): LinePose => {
    const d = Math.max(0, Math.min(len, dInput));
    if (opts.start && d <= startLead && startLead > 0.5) {
      const p1 = base.at(startLead);
      const t1 = lineTangent(p1);
      const t = d / startLead;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const dh00 = 6 * t2 - 6 * t;
      const dh10 = 3 * t2 - 4 * t + 1;
      const dh01 = -6 * t2 + 6 * t;
      const dh11 = 3 * t2 - 2 * t;
      const s0 = opts.start;
      const x = h00 * s0.x + h10 * startLead * s0.tx + h01 * p1.x + h11 * startLead * t1.tx;
      const z = h00 * s0.z + h10 * startLead * s0.tz + h01 * p1.z + h11 * startLead * t1.tz;
      const y = s0.y + (p1.y - s0.y) * (3 * t2 - 2 * t3);
      const vx = dh00 * s0.x + dh10 * startLead * s0.tx + dh01 * p1.x + dh11 * startLead * t1.tx;
      const vz = dh00 * s0.z + dh10 * startLead * s0.tz + dh01 * p1.z + dh11 * startLead * t1.tz;
      const vLen = Math.hypot(vx, vz) || 1;
      const tx = vx / vLen;
      const tz = vz / vLen;
      return { x, y, z, rx: -tz, rz: tx, yaw: Math.atan2(tx, tz) };
    }
    if (opts.end && d >= len - endLead && endLead > 0.5) {
      const d0 = len - endLead;
      const p0 = base.at(d0);
      const t0 = lineTangent(p0);
      const t = (d - d0) / endLead;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const dh00 = 6 * t2 - 6 * t;
      const dh10 = 3 * t2 - 4 * t + 1;
      const dh01 = -6 * t2 + 6 * t;
      const dh11 = 3 * t2 - 2 * t;
      const e1 = opts.end;
      const x = h00 * p0.x + h10 * endLead * t0.tx + h01 * e1.x + h11 * endLead * e1.tx;
      const z = h00 * p0.z + h10 * endLead * t0.tz + h01 * e1.z + h11 * endLead * e1.tz;
      const y = p0.y + (e1.y - p0.y) * (3 * t2 - 2 * t3);
      const vx = dh00 * p0.x + dh10 * endLead * t0.tx + dh01 * e1.x + dh11 * endLead * e1.tx;
      const vz = dh00 * p0.z + dh10 * endLead * t0.tz + dh01 * e1.z + dh11 * endLead * e1.tz;
      const vLen = Math.hypot(vx, vz) || 1;
      const tx = vx / vLen;
      const tz = vz / vLen;
      return { x, y, z, rx: -tz, rz: tx, yaw: Math.atan2(tx, tz) };
    }
    return base.at(d);
  };

  return { name: base.name, lengthM: len, at: evalPose };
}

interface Seg {
  id: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  rx: number;
  rz: number;
  tx: number;
  tz: number;
}

/** Spatial grid for fast queries against already-laid tracks and their rails. */
export class TrackProximityIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly segs: Seg[] = [];
  private readonly cellM: number;

  constructor(cellM = 12) {
    this.cellM = cellM;
  }

  private key(cx: number, cz: number): number {
    return (cx + 4096) * 8192 + (cz + 4096);
  }

  addSampled(
    id: number,
    sampleAt: (d: number) => { x: number; z: number; rx: number; rz: number },
    d0: number,
    d1: number,
    stepM = 2
  ): void {
    const n = Math.max(1, Math.ceil((d1 - d0) / stepM));
    let prev = sampleAt(d0);
    for (let i = 1; i <= n; i++) {
      const d = d0 + ((d1 - d0) * i) / n;
      const cur = sampleAt(d);
      const dx = cur.x - prev.x;
      const dz = cur.z - prev.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-4) {
        const tx = dx / len;
        const tz = dz / len;
        const idx = this.segs.length;
        this.segs.push({
          id,
          x0: prev.x,
          z0: prev.z,
          x1: cur.x,
          z1: cur.z,
          rx: (prev.rx + cur.rx) * 0.5,
          rz: (prev.rz + cur.rz) * 0.5,
          tx,
          tz,
        });
        const pad = 6;
        const cx0 = Math.floor((Math.min(prev.x, cur.x) - pad) / this.cellM);
        const cx1 = Math.floor((Math.max(prev.x, cur.x) + pad) / this.cellM);
        const cz0 = Math.floor((Math.min(prev.z, cur.z) - pad) / this.cellM);
        const cz1 = Math.floor((Math.max(prev.z, cur.z) + pad) / this.cellM);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cz = cz0; cz <= cz1; cz++) {
            const k = this.key(cx, cz);
            const arr = this.cells.get(k);
            if (arr) arr.push(idx);
            else this.cells.set(k, [idx]);
          }
        }
      }
      prev = cur;
    }
  }

  private candidates(x: number, z: number): Set<number> {
    const out = new Set<number>();
    const cx = Math.floor(x / this.cellM);
    const cz = Math.floor(z / this.cellM);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const arr = this.cells.get(this.key(cx + dx, cz + dz));
        if (arr) for (const idx of arr) out.add(idx);
      }
    }
    return out;
  }

  /**
   * Nearest earlier track centreline to `(x, z)`.
   * `latInQueryFrame` is positive when `(x, z)` is to the right of the reference track in the query's frame.
   */
  nearestTrack(
    x: number,
    z: number,
    queryRx: number,
    queryRz: number,
    tx: number,
    tz: number,
    skipId = -1
  ): { dist: number; lat: number; sinAngle: number; id: number } | null {
    let bestDist2 = Infinity;
    let bestLat = 0;
    let bestSin = 0;
    let bestId = -1;
    for (const idx of this.candidates(x, z)) {
      const s = this.segs[idx];
      if (s.id === skipId) continue;
      const dx = s.x1 - s.x0;
      const dz = s.z1 - s.z0;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.x0) * dx + (z - s.z0) * dz) / l2));
      const px = s.x0 + dx * t;
      const pz = s.z0 + dz * t;
      const d2 = (x - px) ** 2 + (z - pz) ** 2;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestLat = (x - px) * queryRx + (z - pz) * queryRz;
        bestSin = Math.abs(tx * s.tz - tz * s.tx);
        bestId = s.id;
      }
    }
    return bestId < 0 ? null : { dist: Math.sqrt(bestDist2), lat: bestLat, sinAngle: bestSin, id: bestId };
  }

  /**
   * Nearest rail centreline (left or right `±halfGauge`) of any earlier track to world point `(x, z)`.
   * `latInQueryFrame` is `(x - rxPt) * queryRx + (z - rzPt) * queryRz`: positive means the
   * query point lies to the right (in the query track's own right-vector frame) of the reference rail.
   */
  nearestRail(
    x: number,
    z: number,
    queryRx: number,
    queryRz: number,
    queryTx: number,
    queryTz: number,
    halfGauge: number,
    skipId = -1
  ): { dist: number; lat: number; sinAngle: number } | null {
    let bestDist2 = Infinity;
    let bestLat = 0;
    let bestSin = 0;
    let found = false;
    for (const idx of this.candidates(x, z)) {
      const s = this.segs[idx];
      if (s.id === skipId) continue;
      for (const side of [-1, 1] as const) {
        const ax = s.x0 + s.rx * side * halfGauge;
        const az = s.z0 + s.rz * side * halfGauge;
        const bx = s.x1 + s.rx * side * halfGauge;
        const bz = s.z1 + s.rz * side * halfGauge;
        const dx = bx - ax;
        const dz = bz - az;
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t;
        const pz = az + dz * t;
        const d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (d2 < bestDist2) {
          bestDist2 = d2;
          bestLat = (x - px) * queryRx + (z - pz) * queryRz;
          bestSin = Math.abs(queryTx * s.tz - queryTz * s.tx);
          found = true;
        }
      }
    }
    return found ? { dist: Math.sqrt(bestDist2), lat: bestLat, sinAngle: bestSin } : null;
  }
}

/**
 * Concrete plinth cross-section at rail offset `r`, trimmed so it never overlaps a reference rail's
 * plinth (`[-halfBot, +halfBot]`). Returns `null` when completely inside the reference plinth.
 */
export function clippedPlinthProfile(
  r: number,
  latFromRefRail: number | null,
  halfTop = 0.30,
  halfBot = 0.34,
  yOffset = 0
): Profile | null {
  let lTop = -halfTop;
  let rTop = halfTop;
  let lBot = -halfBot;
  let rBot = halfBot;
  if (latFromRefRail !== null && Math.abs(latFromRefRail) < halfBot * 2) {
    if (Math.abs(latFromRefRail) <= 0.04) return null;
    if (latFromRefRail > 0) {
      // Query rail is to the right of reference rail: clamp left edge flush to ref's right edge
      lBot = Math.max(lBot, halfBot - latFromRefRail);
      lTop = Math.max(lTop, halfTop - latFromRefRail);
    } else {
      // Query rail is to the left of reference rail: clamp right edge flush to ref's left edge
      rBot = Math.min(rBot, -halfBot - latFromRefRail);
      rTop = Math.min(rTop, -halfTop - latFromRefRail);
    }
    if (rBot - lBot < 0.03 || rTop - lTop < 0.02) return null;
  }
  return [
    [r + lTop, -0.12 + yOffset],
    [r + rTop, -0.12 + yOffset],
    [r + rBot, -0.42 + yOffset],
    [r + lBot, -0.42 + yOffset],
  ];
}

export interface MergedRailShape {
  keep: boolean;
  /** Lateral shift in query frame to keep blade tip tucked beside stock rail. */
  shiftR: number;
  /** Horizontal width scale [0.22 .. 1.0] for knife-edge switch blade taper. */
  widthScale: number;
  /** Tiny vertical offset (m) at diamond crossings to prevent coplanar z-fighting. */
  yOffset: number;
}

/**
 * Determines whether a converging/crossing rail should be skipped, tapered as a switch blade,
 * or drawn at full width.
 */
export function evaluateMergedRail(
  latFromRefRail: number | null,
  distToRefRail: number,
  sinAngle: number
): MergedRailShape {
  if (latFromRefRail === null || distToRefRail >= 0.16) {
    return { keep: true, shiftR: 0, widthScale: 1, yOffset: 0 };
  }
  // Steep crossing (frog / diamond): keep full rail through X intersection
  if (sinAngle >= 0.24) {
    return { keep: true, shiftR: 0, widthScale: 1, yOffset: distToRefRail < 0.13 ? -0.0006 : 0 };
  }
  // Tangential switch / merge: hide while superimposed inside stock rail, taper blade as it emerges
  if (distToRefRail < 0.038) {
    return { keep: false, shiftR: 0, widthScale: 0, yOffset: 0 };
  }
  const t = Math.max(0, Math.min(1, (distToRefRail - 0.038) / (0.14 - 0.038)));
  const widthScale = 0.22 + 0.78 * t;
  // Nudge the blade slightly away from the stock rail head at the tip so it doesn't poke through
  const sgn = latFromRefRail >= 0 ? 1 : -1;
  const shiftR = sgn * 0.016 * (1 - t);
  return { keep: true, shiftR, widthScale, yOffset: 0 };
}

/** Scales and shifts a rail profile (`railWeb` or `railTop`) around rail centre `r`. */
export function shapedRailProfile(
  baseAtZero: Profile,
  r: number,
  shape: MergedRailShape
): Profile {
  return baseAtZero.map(([x, u]) => [r + shape.shiftR + x * shape.widthScale, u + shape.yOffset]);
}

/**
 * Non-overlapping sleeper span `[xMin, xMax]` in the track's own right-vector frame.
 * Returns `null` when covered by an earlier track's sleeper or intersecting a crossing rail.
 */
export function trimmedSleeperSpan(
  latInQueryFrame: number | null,
  sinAngle: number,
  halfLen = 1.2
): [number, number] | null {
  if (latInQueryFrame === null) return [-halfLen, halfLen];
  if (sinAngle > 0.22) {
    return Math.abs(latInQueryFrame) < 1.9 ? null : [-halfLen, halfLen];
  }
  const absLat = Math.abs(latInQueryFrame);
  if (absLat < 0.42) return null;
  if (absLat >= halfLen * 2) return [-halfLen, halfLen];
  // Query track is at `latInQueryFrame`? No: `latInQueryFrame` is query centre minus ref centre, projected onto queryRx.
  // So ref centre is at `-latInQueryFrame` in query's frame.
  const refCentreInQuery = -latInQueryFrame;
  if (refCentreInQuery < 0) {
    // Reference track is to the LEFT of query track: clamp query's left end to ref's right edge
    const xMin = Math.max(-halfLen, refCentreInQuery + halfLen);
    return halfLen - xMin >= 0.35 ? [xMin, halfLen] : null;
  } else {
    // Reference track is to the RIGHT of query track: clamp query's right end to ref's left edge
    const xMax = Math.min(halfLen, refCentreInQuery - halfLen);
    return xMax - -halfLen >= 0.35 ? [-halfLen, xMax] : null;
  }
}

/**
 * Ballast cross-section `[ [lToe, bot], [lTop, top], [rTop, top], [rToe, bot] ]` trimmed on the
 * side facing a nearby earlier track so shoulders never z-fight or cut across adjacent sleepers.
 */
export function clippedBallastProfile(
  latInQueryFrame: number | null,
  sinAngle: number,
  halfTop: number,
  halfToe: number,
  topY: number,
  botY: number
): Profile | null {
  if (latInQueryFrame === null) {
    return [[-halfToe, botY], [-halfTop, topY], [halfTop, topY], [halfToe, botY]];
  }
  const absLat = Math.abs(latInQueryFrame);
  if (sinAngle < 0.45 && absLat < 0.45) return null;
  if (absLat >= halfTop + halfToe) {
    return [[-halfToe, botY], [-halfTop, topY], [halfTop, topY], [halfToe, botY]];
  }
  const refCentreInQuery = -latInQueryFrame;
  // Slightly depress inner edge under parent ballast when overlapping shoulders to avoid z-fighting
  const innerDrop = absLat < halfTop * 2 ? -0.015 : 0;
  let lTop = -halfTop;
  let lToe = -halfToe;
  let rTop = halfTop;
  let rToe = halfToe;
  let lY = topY;
  let rY = topY;
  if (refCentreInQuery < 0) {
    // Ref is to the left: keep left shoulder inside ref's footprint depressed and never crossing ref's centreline
    lTop = Math.max(-halfTop, refCentreInQuery + 0.25);
    lToe = Math.max(-halfToe, refCentreInQuery - 0.1);
    lY = topY + innerDrop;
    if (rTop - lTop < 0.15) return null;
  } else {
    rTop = Math.min(halfTop, refCentreInQuery - 0.25);
    rToe = Math.min(halfToe, refCentreInQuery + 0.1);
    rY = topY + innerDrop;
    if (rTop - lTop < 0.15) return null;
  }
  return [[lToe, botY], [lTop, lY], [rTop, rY], [rToe, botY]];
}

/** Splits `steps` into contiguous runs wherever `predicate` holds, inserting tight boundary cuts. */
export function splitActiveRuns(
  steps: number[],
  predicate: (s: number) => boolean
): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const ok = predicate(s);
    if (ok) {
      if (run.length === 0 && i > 0) {
        // Binary refine entry point between steps[i - 1] and s
        let lo = steps[i - 1];
        let hi = s;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) * 0.5;
          if (predicate(mid)) hi = mid;
          else lo = mid;
        }
        if (s - hi > 0.02) run.push(hi);
      }
      run.push(s);
    } else {
      if (run.length > 0) {
        let lo = steps[i - 1];
        let hi = s;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) * 0.5;
          if (predicate(mid)) lo = mid;
          else hi = mid;
        }
        if (lo - run[run.length - 1] > 0.02) run.push(lo);
        if (run.length > 1) out.push(run);
        run = [];
      }
    }
  }
  if (run.length > 1) out.push(run);
  return out;
}

const RAIL_WEB_ZERO = railWeb(0);
const RAIL_TOP_ZERO = railTop(0);

/**
 * Emits plinths, rail webs, and rail heads for a merging/crossing metro track (`path`), clipping
 * plinths against reference tracks in `refIndex` and tapering emerging switch-blade rails cleanly.
 */
export function emitMergedMetroTrack(
  b: GeoBatch,
  path: PathLike,
  steps: number[],
  refIndex: TrackProximityIndex,
  opts: {
    skipZones?: Array<{ r: number; from: number; to: number }>;
    /** Where a rail is laid whole although a reference rail runs there, because that one is a moving blade. */
    stockZones?: Array<{ r: number; from: number; to: number }>;
    yOffset?: number;
    skipId?: number;
  } = {}
): void {
  if (steps.length < 2) return;
  const skipId = opts.skipId ?? -1;
  const yOff = opts.yOffset ?? 0;
  const queryRail = (d: number, r: number) => {
    const p = path.sampleAt(d);
    const len = Math.hypot(p.rz, -p.rx) || 1;
    const tx = p.rz / len;
    const tz = -p.rx / len;
    return refIndex.nearestRail(p.x + p.rx * r, p.z + p.rz * r, p.rx, p.rz, tx, tz, HALF_GAUGE, skipId);
  };
  type RailZones = typeof opts.skipZones;
  const inZone = (zones: RailZones, r: number, d: number): boolean =>
    !!zones?.some((z) => Math.sign(z.r) === Math.sign(r) && d >= z.from && d <= z.to);

  for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
    for (const run of splitActiveRuns(steps, (d) => clippedPlinthProfile(r, queryRail(d, r)?.lat ?? null, 0.30, 0.34, yOff) !== null)) {
      b.ribbon(
        'plinth',
        path,
        run,
        (d) => clippedPlinthProfile(r, queryRail(d, r)?.lat ?? null, 0.30, 0.34, yOff) ?? [
          [r - 0.02, -0.12 + yOff], [r + 0.02, -0.12 + yOff], [r + 0.02, -0.42 + yOff], [r - 0.02, -0.42 + yOff],
        ],
        { closed: true, caps: true }
      );
    }
    const shapeAt = (d: number): MergedRailShape => {
      if (inZone(opts.skipZones, r, d)) return { keep: false, shiftR: 0, widthScale: 0, yOffset: 0 };
      if (inZone(opts.stockZones, r, d)) return { keep: true, shiftR: 0, widthScale: 1, yOffset: 0 };
      const q = queryRail(d, r);
      return evaluateMergedRail(q?.lat ?? null, q?.dist ?? Infinity, q?.sinAngle ?? 0);
    };
    for (const run of splitActiveRuns(steps, (d) => shapeAt(d).keep)) {
      b.ribbon('railWeb', path, run, (d) => shapedRailProfile(RAIL_WEB_ZERO, r, shapeAt(d)), { closed: true, caps: true });
      b.ribbon('railHead', path, run, (d) => shapedRailProfile(RAIL_TOP_ZERO, r, shapeAt(d)));
    }
  }
}

/** True when a rail point `(x, z)` is too close to any track rail in `refIndex` for a Pandrol clip. */
export function nearAnyRail(
  refIndex: TrackProximityIndex,
  x: number,
  z: number,
  halfGauge = HALF_GAUGE,
  clearanceM = 0.44,
  skipId = -1
): boolean {
  const q = refIndex.nearestRail(x, z, 1, 0, 0, 1, halfGauge, skipId);
  return q !== null && q.dist < clearanceM;
}
