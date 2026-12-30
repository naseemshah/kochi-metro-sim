// SPDX-License-Identifier: GPL-3.0-or-later
//
// Beside Ernakulam Town the railway crosses the road under the metro. The road goes over it on a bridge
// there, as Banerji Road does, and the metro goes over both. At Kalamassery the highway passes beside the
// metro on bridges of its own (nh544.ts); only the start of HMT Road is dealt with here.
// No Three.js, so that the drawing, the railway's wires and the tests all use the same numbers.
import type { TrackSpline } from '../sim/spline';
import type { PathLike } from './geoKit';
import { ROAD_CENTRE_M, onRoadBridge, roadHalfAt, roadRiseAt } from './roadPlan';
import type { OsmCorridorData } from './scenery';

type MapRoad = OsmCorridorData['roads'][number];

/** Underside of the girders, below the carriageway. */
export const BRIDGE_DEPTH_M = 1.4;
/** From the middle of the road to the outer face of the parapet, past the kerb. */
export const PARAPET_M = 0.55;
/** Columns stand under the middle of each carriageway. */
export const COLUMN_RIGHT_M = 6.5;

/** Columns of the bridges by distance along the line, left and right: clear of the tracks and of the streets below. */
export const BRIDGE_COLUMNS: ReadonlyArray<{ left: readonly number[]; right: readonly number[] }> = [
  { left: [15996, 16012, 16028, 16078, 16104], right: [15997, 16016, 16066, 16080, 16099] },
];

/** Middle of the road under the metro at the height of its carriageway, less `below`. */
export function bridgeRoad(metro: TrackSpline, below = 0): PathLike {
  return {
    sampleAt: (s) => {
      const p = metro.sampleAt(s);
      return { x: p.x + p.rx * ROAD_CENTRE_M, y: 0.14 + roadRiseAt(s) - below, z: p.z + p.rz * ROAD_CENTRE_M, rx: p.rx, rz: p.rz };
    },
  };
}

/** Highest that wires may hang below a bridge, `off` metres from the middle of the road; they slope back up beside it. */
export function bridgeCeiling(s: number, off: number): number {
  const rise = roadRiseAt(s);
  if (rise < 4) return Infinity;
  return 0.14 + rise - BRIDGE_DEPTH_M - 0.12 + Math.max(0, off - roadHalfAt(s) - PARAPET_M - 2) * 0.1;
}

/**
 * Mapped main roads that are not drawn on the ground, by distance along the line and metres to the right: the
 * start of HMT Road at Kalamassery, and both carriageways of Banerji Road, which the road under the metro
 * stands for. The map does not say that they are on bridges, so they would lie across the tracks.
 */
const NOT_ON_GROUND: ReadonlyArray<{ from: number; to: number; left: number; right: number }> = [
  { from: 7030, to: 7425, left: -40, right: 46 },
  { from: 15900, to: 16196, left: -13, right: 13 },
];

/** Cuts from the mapped roads what the bridges take the place of. A road that nothing is cut from comes back as it is. */
export function roadsBesideBridges(metro: TrackSpline): (road: MapRoad) => MapRoad[] {
  const zones = NOT_ON_GROUND.map((q) => {
    const line = [];
    for (let s = q.from; s <= q.to; s += 3) line.push(metro.sampleAt(s));
    const c = metro.sampleAt((q.from + q.to) / 2);
    return { ...q, line, x: c.x, z: c.z };
  });

  /** Whether a piece of road from one point to the next is gone. */
  const isGone = (major: boolean, x: number, z: number, dx: number, dz: number): boolean => {
    for (const zone of zones) {
      if (Math.hypot(x - zone.x, z - zone.z) > 330) continue;
      const p = zone.line.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
      const right = (x - p.x) * p.rx + (z - p.z) * p.rz;
      const ahead = Math.abs((x - p.x) * p.rz - (z - p.z) * p.rx);
      if (ahead > 3) continue;
      if (major && right > zone.left && right < zone.right) return true;
      // Small streets end at the foot of the ramps, and pass below where the bridge is open
      if (!onRoadBridge(p.s) || Math.abs(right - ROAD_CENTRE_M) > roadHalfAt(p.s) + PARAPET_M + 0.6) continue;
      const across = Math.abs(dx * p.rx + dz * p.rz) / (Math.hypot(dx, dz) || 1);
      if (across < 0.6 || roadRiseAt(p.s) < 4.7) return true;
    }
    return false;
  };

  return (road) => {
    const f = road[3];
    if (!zones.some((q) => f.some((_, i) => i % 2 === 0 && Math.hypot(f[i] - q.x, f[i + 1] - q.z) < 330))) return [road];
    const runs: number[][] = [];
    let run: number[] = [];
    let cut = false;
    const flush = (): void => {
      if (run.length >= 4) runs.push(run);
      run = [];
    };
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [dx, dz] = [f[i + 2] - f[i], f[i + 3] - f[i + 1]];
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 3));
      const gone = Array.from({ length: n }, (_, k) => isGone(road[2] === 1, f[i] + (dx * (k + 0.5)) / n, f[i + 1] + (dz * (k + 0.5)) / n, dx, dz));
      for (let k = 0; k < n; k++) {
        if (gone[k]) {
          cut = true;
          flush();
          continue;
        }
        if (run.length === 0) run.push(f[i] + (dx * k) / n, f[i + 1] + (dz * k) / n);
        // Only the ends of a piece need a point
        if (k === n - 1 || gone[k + 1]) run.push(f[i] + (dx * (k + 1)) / n, f[i + 1] + (dz * (k + 1)) / n);
      }
    }
    flush();
    return cut ? runs.map((p): MapRoad => [road[0], road[1], road[2], p]) : [road];
  };
}
