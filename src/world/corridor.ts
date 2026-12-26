// SPDX-License-Identifier: GPL-3.0-or-later
import type { TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { TRAIN_CONSTANTS } from '../sim/physics';

/** Half the width of a coach body over its door leaves. */
export const CAR_HALF_WIDTH_M = 1.45;
export const PLATFORM_TOP_M = 1.1;
export const PLATFORM_WIDTH_M = 4.3;
const PLATFORM_OVERRUN_M = 27;

export interface Zone {
  from: number;
  to: number;
}

/** Where a platform runs: the berthed train plus the same run-out at both ends (120 m in all). */
export function platformZone(st: StationData, spline: TrackSpline): Zone {
  return {
    from: Math.max(6, st.s - TRAIN_CONSTANTS.lengthM - PLATFORM_OVERRUN_M),
    to: Math.min(spline.totalLengthM - 4, st.s + PLATFORM_OVERRUN_M),
  };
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

/** Concrete balanced-cantilever span over the railway beside Ernakulam South. */
export const CANTILEVER_SPAN: Zone = { from: 19110, to: 19260 };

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
