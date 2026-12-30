// SPDX-License-Identifier: GPL-3.0-or-later
//
// Measures of the street below the Pink Line, shared by everything that stands beside it. No Three.js,
// so the map script and the tests use the same numbers as the game.
import { PINK_CENTRE, PINK_STOPS } from '../sim/pinkLine';

/** The road under the viaduct follows the line itself, with the piers in its median. */
export const PINK_ROAD = {
  from: 640,
  to: 10300,
  medianHalf: 1.9,
  half: 9.4,
  /** Outer edge of the footpath. */
  path: 11.6,
};

/** NH 66 crosses over the road and under Alinchuvadu station. */
export const PINK_FLYOVER_C = 1622;

/**
 * Where the street entrance beside a station stands: metres along the line from the station's middle, forward on
 * the right and back on the left. At Alinchuvadu the flyover moves it along, and it is longer, as the station is higher.
 */
export const entranceSpan = (stationC: number): readonly [number, number] =>
  Math.abs(stationC - PINK_FLYOVER_C) < 5 ? [13, 55] : [0, 32];

/** Metres from the centreline, on one side (1 right, -1 left), in which nothing may be built. */
export function roadClearance(c: number, side: number): number {
  let need = c > PINK_ROAD.from - 60 && c < PINK_ROAD.to + 20 ? PINK_ROAD.path + 0.6 : 8.5;
  for (const st of PINK_STOPS.slice(1)) {
    const along = c - st.c;
    if (Math.abs(along) > 62) continue;
    need = Math.max(need, 12.6);
    const [from, to] = entranceSpan(st.c);
    if (along * side > from - 1 && along * side < to + 1) need = Math.max(need, 17.5);
  }
  return need;
}

/** The Blue Line's houses, roads and trees reach this far from its track. */
export const BLUE_LAND_M = 445;

/**
 * Metres round the first stretch of the line within which the Blue Line builds and plants nothing: the
 * same circles as `exclusionZones` in pinkViaduct.ts. Ground there belongs to the Pink Line.
 */
export const givenUpByBlue = (c: number): number => (c < 640 || c > 1500 ? 0 : Math.min(130, 14 + (c - 640) * 0.8));

const given = Array.from({ length: 108 }, (_, i) => ({ c: 640 + i * 8, p: PINK_CENTRE[150 + 640 + i * 8] }));
let gx0 = Infinity, gx1 = -Infinity, gz0 = Infinity, gz1 = -Infinity;
for (const { p } of given) {
  if (p.x < gx0) gx0 = p.x;
  if (p.x > gx1) gx1 = p.x;
  if (p.z < gz0) gz0 = p.z;
  if (p.z > gz1) gz1 = p.z;
}
const GIVEN_PAD = 140;

/** Whether a spot, with `margin` metres round it, lies on ground the Pink Line dresses. */
export function isPinkLand(x: number, z: number, distToBlue: number, margin = 0): boolean {
  if (distToBlue > BLUE_LAND_M + margin) return true;
  if (x < gx0 - GIVEN_PAD || x > gx1 + GIVEN_PAD || z < gz0 - GIVEN_PAD || z > gz1 + GIVEN_PAD) return false;
  return given.some(({ c, p }) => Math.hypot(p.x - x, p.z - z) < givenUpByBlue(c) - margin);
}

/** Middles of the two lanes each way, from the centre of the road: clear of piers and station columns. */
export const PINK_LANES = [3.35, 5.7] as const;
