// SPDX-License-Identifier: GPL-3.0-or-later
import type { TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { NOSE_TO_PLATFORM_END_M, platformEnds } from '../sim/berth';

/** Half the width of a coach body over its door leaves. */
export const CAR_HALF_WIDTH_M = 1.45;
export const PLATFORM_TOP_M = 1.1;
export const PLATFORM_WIDTH_M = 4.3;

export interface Zone {
  from: number;
  to: number;
}

/** Where a platform runs (120 m in all). Trains stop at its far end in each direction. */
export function platformZone(st: StationData, spline: TrackSpline): Zone {
  const { from, to } = platformEnds(st);
  return { from: Math.max(6, from), to: Math.min(spline.totalLengthM - 4, to) };
}

/**
 * Distance from a track centre to its platform edge. Coaches are straight, so on a curve their
 * middle and ends swing towards the platform by about 34/R metres; the edge steps back to suit.
 */
export function platformEdgeAt(spline: TrackSpline, s: number): number {
  let need = 0;
  let sum = 0;
  let n = 0;
  for (let k = -15; k <= 15; k += 5) {
    let r = Infinity;
    for (let j = -10; j <= 10; j += 5) r = Math.min(r, spline.sampleAt(s + k + j).radius);
    need = 34 / r;
    sum += need;
    n++;
  }
  return CAR_HALF_WIDTH_M + 0.08 + sum / n;
}

/** Steel through-truss before Thrippunithura Terminal, on a curve over the NH 85 road flyover. */
export const TRUSS_BRIDGE: Zone = { from: 27224, to: 27281 };

/** Smooth concrete box-girder span over the railway beside Ernakulam Junction, on the double curve. */
export const CANTILEVER_SPAN: Zone = { from: 19338, to: 19561 };

/**
 * Its two mint-green piers. The first stands before the tracks; the second, between two of them, is
 * turned to run along the rails (`along` is that bearing, atan2(z, x) in radians).
 */
export const LONG_SPAN_PIERS: ReadonlyArray<{ s: number; along?: number }> = [
  { s: 19386 },
  { s: 19510, along: (85 * Math.PI) / 180 },
];

/** Depth of that girder under the deck slab: slim between piers, deeper over them. */
export function longSpanDepth(s: number): number {
  const [a, b] = LONG_SPAN_PIERS.map((p) => p.s);
  const t = Math.min(1, Math.min(Math.abs(s - a), Math.abs(s - b)) / ((b - a) / 2));
  return 1.5 + 1.5 * (1 - t) ** 3;
}

/** Where the edge wall wears cobalt-blue panels under a white railing; `side` 1 is the right. */
export const BLUE_WALLS: ReadonlyArray<Zone & { side: 1 | -1 }> = [
  { side: 1, from: 19410, to: 19855 },
  { side: -1, from: 19600, to: 19850 },
  // Where the line passes over the Vyttila flyover
  { side: 1, from: 22440, to: 22515 },
  { side: -1, from: 22440, to: 22515 },
];

/** The right-angle turn off M. G. Road on the approach to Ernakulam South. */
export const SOUTH_TURN: Zone = { from: 18610, to: 18830 };

/** Coaches front to back: centre behind the train's nose, and door centres ahead of coach centre. */
export const COACH_LAYOUT = [
  { centre: 11.1, doors: [5.75, 0.73, -4.29, -9.31] },
  { centre: 33.28, doors: [7.95, 2.65, -2.65, -7.95] },
  { centre: 55.45, doors: [9.31, 4.29, -0.73, -5.75] },
] as const;

export const COACH_LENGTH_M = 21.8;
export const HALF_BOGIE_M = 7.4;

/** Distance of every door behind the front of the train. */
export const DOOR_OFFSETS_M = COACH_LAYOUT.flatMap((c) => c.doors.map((d) => c.centre - d));

/**
 * Places painted on the floor for boarding, as distances behind the front of a stopped train: one at
 * every door, then on at the same spacing to the other end of a platform that reaches `backM` behind
 * the front, where the last is as far from the end as the first is from its own.
 */
export function floorMarkOffsets(backM: number): number[] {
  const last = DOOR_OFFSETS_M[DOOR_OFFSETS_M.length - 1];
  const spacing = (last - DOOR_OFFSETS_M[0]) / (DOOR_OFFSETS_M.length - 1);
  const rest = backM - NOSE_TO_PLATFORM_END_M - DOOR_OFFSETS_M[0] - last;
  const n = Math.max(0, Math.round(rest / spacing));
  return [...DOOR_OFFSETS_M, ...Array.from({ length: n }, (_, i) => last + (rest * (i + 1)) / n)];
}
