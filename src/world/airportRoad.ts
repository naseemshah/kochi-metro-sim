// SPDX-License-Identifier: GPL-3.0-or-later
//
// Measures of the street along the Phase 3 line, shared by everything that stands beside it. No Three.js,
// so the tests use the same numbers as the game.
import { AIRPORT_STOPS, type AirportLine } from '../sim/airportLine';

/** From the middle of the line to the outer edge of either carriageway of the plain highway. */
export const HIGHWAY_HALF_M = 10.4;

/** The highway has no footpath: forecourts, railings and walls start this far from its edge. */
export const ROAD_EDGE_M = 0.4;

/** Where the highway goes once the line has left it past Kariyad, as [x, z]. It starts in the road below the line, just before that one's end. */
export const HIGHWAY_ON: ReadonlyArray<readonly [number, number]> = [
  [2044, -5787.8], [2060, -5788.6], [2075, -5791], [2092, -5796], [2115, -5804], [2150, -5820], [2182, -5840], [2206, -5860], [2227, -5884], [2243, -5906],
  [2256, -5932], [2262, -5966], [2262, -5984], [2260, -6031], [2260, -6052], [2262, -6080], [2268, -6106], [2281, -6140],
  [2292, -6164], [2306, -6188], [2314, -6206],
];

/** The line leaves the highway this far past the middle of Kariyad station. */
export const leavesHighwayC = (line: AirportLine): number => line.stationC('KRYD') + 66;

/**
 * Past the highway the line runs over the right-hand edge of the road to the airport: the road's far kerb is this
 * far to the left, and on the right only the columns need room.
 */
const AIRPORT_ROAD = { left: 12.3, right: 7 } as const;
const TAPER_M = 45;

/** From the middle of the line to the edge of the road on one side (1 right, -1 left). */
export function airportRoadHalf(line: AirportLine, c: number, side: number): number {
  const past = Math.max(0, Math.min(1, (c - leavesHighwayC(line) - 20) / TAPER_M));
  const after = side < 0 ? AIRPORT_ROAD.left : AIRPORT_ROAD.right;
  return HIGHWAY_HALF_M + (after - HIGHWAY_HALF_M) * past;
}

/** An entrance beside a station: this far along from its middle, forward on the right and back on the left. */
export const ENTRANCE_M = [0, 32] as const;

/** Metres from the middle of the line that a station and its entrances take on one side; 0 between stations. */
export function airportStationHalf(line: AirportLine, c: number, side: number): number {
  let need = 0;
  for (const st of AIRPORT_STOPS.slice(1)) {
    if (st.underground) continue;
    const along = c - line.stationC(st.code);
    if (Math.abs(along) > 62) continue;
    need = Math.max(need, 12.6);
    if (along * side > ENTRANCE_M[0] - 1 && along * side < ENTRANCE_M[1] + 1) need = 17.5;
  }
  return need;
}
