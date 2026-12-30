// SPDX-License-Identifier: GPL-3.0-or-later
//
// Beside Ernakulam Junction the metro leaves the streets and stands in the railway's yard, so there is no
// road under it. Traffic goes round as it does in the city: at one end it turns off by the station into
// Station Road, at the other it comes over the railway on S. A. Road's overbridge. No Three.js, so that the
// drawing, the traffic, the railway's wires and the tests all use the same line.
import type { TrackSpline } from '../sim/spline';
import type { PathLike } from './geoKit';
import { INNER_LANE_M, NO_ROAD, ROAD_CENTRE_M } from './roadPlan';
import type { OsmCorridorData } from './scenery';
import { smoothstep } from './vegRandom';

type Point = readonly [number, number];
type MapRoad = OsmCorridorData['roads'][number];

/** As OpenStreetMap has them: from the junction by the station northwards, and from west to east. */
const STATION_ROAD: readonly Point[] = [[-6466.3, 15736.1], [-6473.2, 15690], [-6483.1, 15644.8], [-6503.4, 15531.7], [-6515.3, 15471]];
const SA_ROAD: readonly Point[] = [
  [-6529.4, 16165.1], [-6494.6, 16161.6], [-6434, 16154.1], [-6344.9, 16143.4], [-6280.7, 16134.5], [-6255.5, 16129.8], [-6139.2, 16103.5],
  [-6092.5, 16094.1], [-6036.1, 16082.2],
];
/** Where traffic leaves S. A. Road for the road under the metro. */
const TURN_OFF: Point = [-6106, 16096.8];

/** Traffic is off the road under the metro between these distances. */
export const DETOUR = { from: 19130, to: 19792 } as const;

/** There is no median where the lanes turn off and between; a little longer than `NO_ROAD`. */
export const NO_MEDIAN = { from: 19140, to: 19772 } as const;

/** The overbridge: its middle, how far each way it is level, and the length of its ramps. */
const MIDDLE: Point = [-6283, 16134.8];
const LEVEL_M = 16;
const RAMP_M = 145;
const DECK_M = 7.5;
const GROUND_M = 0.12;
/** Underside of its girders, below the deck. */
export const DECK_DEPTH_M = 1.3;
export const OVERBRIDGE = { length: 2 * (LEVEL_M + RAMP_M), half: 5.6 } as const;
/** Its piers, along it: clear of the tracks and of the streets that pass below. */
export const OVERBRIDGE_PIERS: readonly number[] = [-63.5, -39.5, -15.5, 14, 38, 62].map((d) => OVERBRIDGE.length / 2 + d);

/** Points a metre apart along a line, with its corners rounded over `round` metres each way. */
function trace(line: readonly Point[], round: number): Point[] {
  const raw: Point[] = [];
  let carry = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (; carry < len; carry += 1) raw.push([a[0] + ((b[0] - a[0]) * carry) / len, a[1] + ((b[1] - a[1]) * carry) / len]);
    carry -= len;
  }
  return raw.map((_, i) => {
    const w = Math.min(round, i, raw.length - 1 - i);
    let [x, z] = [0, 0];
    for (let k = i - w; k <= i + w; k++) {
      x += raw[k][0];
      z += raw[k][1];
    }
    return [x / (2 * w + 1), z / (2 * w + 1)];
  });
}

const fromMiddle = (x: number, z: number): number => Math.hypot(x - MIDDLE[0], z - MIDDLE[1]);

/** Height of the carriageway on S. A. Road, which is as good as straight here. */
function heightAt(x: number, z: number): number {
  return GROUND_M + (DECK_M - GROUND_M) * (1 - smoothstep(0, 1, (fromMiddle(x, z) - LEVEL_M) / RAMP_M));
}

/** A place on a traced line, `right` metres to its right. */
function along(line: readonly Point[], u: number, right = 0): { x: number; z: number; rx: number; rz: number } {
  const f = Math.max(0, Math.min(line.length - 1.001, u));
  const i = Math.floor(f);
  const [a, b] = [line[i], line[i + 1]];
  const [p, q] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 2)]];
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [rx, rz] = [-(q[1] - p[1]) / len, (q[0] - p[0]) / len];
  return { x: a[0] + (b[0] - a[0]) * (f - i) + rx * right, z: a[1] + (b[1] - a[1]) * (f - i) + rz * right, rx, rz };
}

const saRoad = trace(SA_ROAD, 10);
const middleAt = saRoad.reduce((best, p, i) => (fromMiddle(p[0], p[1]) < fromMiddle(saRoad[best][0], saRoad[best][1]) ? i : best), 0);

/** The overbridge from the foot of its western ramp to the foot of its eastern one. */
export const overbridge: PathLike = {
  sampleAt: (d) => {
    const p = along(saRoad, middleAt - OVERBRIDGE.length / 2 + d);
    return { ...p, y: heightAt(p.x, p.z) };
  },
};

const deckPoints = Array.from({ length: Math.ceil(OVERBRIDGE.length / 4) + 1 }, (_, i) => overbridge.sampleAt(i * 4));

/** Highest that wires may hang under the overbridge; they slope back up on both sides of it. */
export function overbridgeCeiling(x: number, z: number): number {
  if (fromMiddle(x, z) > 60) return Infinity;
  const near = deckPoints.reduce((a, b) => (Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z) ? a : b));
  return near.y - DECK_DEPTH_M - 0.12 + Math.max(0, Math.hypot(near.x - x, near.z - z) - OVERBRIDGE.half - 2) * 0.1;
}

export interface SouthRoad {
  /** The way of vehicles in the lane beside the middle, by distance along the metro inside `DETOUR`. */
  lane(dir: 1 | -1): PathLike;
  /** Distance at which it changes from Station Road to S. A. Road, out of sight of the line. */
  readonly changeS: number;
  /** Short pieces of road that join the two streets to the road under the metro. */
  readonly joints: MapRoad[];
  /** What to draw on the ground of a mapped road: S. A. Road has a gap where it is on the bridge. */
  onGround(road: MapRoad): MapRoad[];
  /** Whether a building's outline stands in the way of the traffic. */
  isBlocking(flat: readonly number[]): boolean;
}

export function buildSouthRoad(metro: TrackSpline): SouthRoad {
  const under = (from: number, to: number): Point[] => {
    const out: Point[] = [];
    for (let s = from; s <= to; s += 4) {
      const p = metro.sampleAt(s);
      out.push([p.x + p.rx * ROAD_CENTRE_M, p.z + p.rz * ROAD_CENTRE_M]);
    }
    return out;
  };
  const station = trace([...under(DETOUR.from, 19154), ...STATION_ROAD.slice(1)], 9);
  const east = trace([...SA_ROAD.filter(([x]) => x < TURN_OFF[0]), TURN_OFF, ...under(NO_ROAD.to + 12, DETOUR.to)], 9);
  // Both streets together are a little longer than the way under the metro
  const scale = (station.length + east.length - 2) / (DETOUR.to - DETOUR.from);

  /** From the middle of the road to the lane: as under the metro at the ends, closer in on the streets. */
  const laneAt = (u: number): number => {
    const isStation = u < station.length - 1;
    const left = isStation ? u : station.length + east.length - 2 - u;
    const own = isStation ? 1.9 : 3;
    return own + (INNER_LANE_M - own) * (1 - smoothstep(0, 1, (left - 12) / 30));
  };

  const thin = (line: Point[]): number[] => line.filter((_, i) => i % 3 === 0 || i === line.length - 1).flat();
  const turnOff = east.findIndex(([x]) => x > TURN_OFF[0] - 14);
  const joints: MapRoad[] = [
    [Math.round(NO_ROAD.from), 7.5, 0, thin(station.slice(12, 80))],
    [Math.round(NO_ROAD.to), 11.2, 1, thin(east.slice(turnOff, -18))],
  ];

  return {
    lane: (dir) => ({
      sampleAt: (s) => {
        const u = (s - DETOUR.from) * scale;
        const onStation = u < station.length - 1;
        const p = along(onStation ? station : east, onStation ? u : u - station.length + 1, -dir * laneAt(u));
        return { ...p, y: onStation ? GROUND_M : heightAt(p.x, p.z) };
      },
    }),
    changeS: DETOUR.from + (station.length - 1) / scale,
    joints,
    onGround: (road) => {
      const f = road[3];
      if (f[0] !== SA_ROAD[0][0] || f[1] !== SA_ROAD[0][1] || f.length !== SA_ROAD.length * 2) return [road];
      const foot = OVERBRIDGE.length / 2;
      return [saRoad.slice(0, middleAt - foot + 2), saRoad.slice(middleAt + foot - 2)].map((p) => [road[0], road[1], road[2], thin(p)]);
    },
    isBlocking: (flat) => {
      const n = flat.length >> 1;
      const hits = (line: Point[], room: number): boolean => {
        for (let k = 0; k < line.length; k += 2) {
          const [x, z] = line[k];
          if (Math.abs(flat[0] - x) > 150 || Math.abs(flat[1] - z) > 150) continue;
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            const [ax, az, dx, dz] = [flat[i * 2], flat[i * 2 + 1], flat[j * 2] - flat[i * 2], flat[j * 2 + 1] - flat[i * 2 + 1]];
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            if (Math.hypot(ax + dx * t - x, az + dz * t - z) < room) return true;
          }
        }
        return false;
      };
      return hits(station, 3.6) || hits(east, 5.7);
    },
  };
}
