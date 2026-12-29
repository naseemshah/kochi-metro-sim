// SPDX-License-Identifier: GPL-3.0-or-later
//
// Where the columns of the airport line stand. Past Aluva the line crosses the southbound carriageway of
// NH 544 at a slant, right over the bridge of 2002, on its way to the median. Its columns keep off the
// road and off the bridge: a frame with one leg on either side carries it where a single one has no room.
import type { AirportLine } from '../sim/airportLine';
import { BRIDGE_ENDS, BRIDGE_HALF, CARRIAGEWAY_HALF, type NorthRoad, type Side } from './northRoad';
import { GIRDER_BOTTOM, PIER_SPACING_M } from './trackShapes';

/** The drawn highway past Aluva ends here, and a plain one carries on. */
export const PLAIN_ROAD_FROM_C = 716;
export const COLUMN_R = 0.95;
/** Room between a column and the road or bridge beside it. */
const CLEAR_M = 0.6;
/** Kerb and footpath on the outer side of either carriageway. */
const FOOTPATH_M = 1.9;
/**
 * Columns of the grid that stand elsewhere (m along the line): the last one before the bridge, so that it
 * passes the footway and the foot of the arch, and the first one after it, which then fits in the median.
 */
const MOVED: ReadonlyArray<readonly [number, number]> = [[7, -5.5], [10, 4.5]];

export interface AirportPier {
  c: number;
  /** Columns, right of the middle of the deck. */
  legs: number[];
  /** Beam of a frame, right of the middle of the deck and above the rails; without one it has a hammerhead. */
  beam: { from: number; to: number; top: number; bottom: number } | null;
}

/** How far from the middle of its road a column must stand at `a`, on the median's side or the outer one. */
export function roadRoom(road: NorthRoad, side: Side, a: number, outer: boolean): number {
  const [from, to] = BRIDGE_ENDS[side];
  // The abutments reach a little past the ends
  if (a > from - 4 && a < to + 4) return BRIDGE_HALF[side] + COLUMN_R + CLEAR_M;
  if (outer) return CARRIAGEWAY_HALF + FOOTPATH_M + COLUMN_R + CLEAR_M;
  // Halfway between the two roads where they run close
  return Math.min(CARRIAGEWAY_HALF + COLUMN_R + CLEAR_M, road.halfGap(a));
}

export function planAirportPiers(line: AirportLine, road: NorthRoad | null, startC: number): AirportPier[] {
  const o = road?.line.sampleAt(0);
  /** Legs either side of a carriageway that leaves no room for a column under the deck. */
  const besideRoad = (c: number): number[] | null => {
    if (!road || !o || c > PLAIN_ROAD_FROM_C) return null;
    const p = line.pointAt(c);
    const a = (p.x - o.x) * o.rz - (p.z - o.z) * o.rx;
    for (const side of ['south', 'north'] as const) {
      const q = road.carriageway(side).sampleAt(a);
      // Both looking from the road's middle towards the median
      const inward = side === 'south' ? 1 : -1;
      const off = ((p.x - q.x) * q.rx + (p.z - q.z) * q.rz) * inward;
      const [inner, outer] = [roadRoom(road, side, a, false), roadRoom(road, side, a, true)];
      if (off >= inner || off <= -outer) continue;
      // The line crosses at a slant, and the frame stands square to the line
      const cos = (p.rx * q.rx + p.rz * q.rz) * inward;
      return [(inner - off) / cos, (-outer - off) / cos].sort((u, v) => u - v);
    }
    return null;
  };
  const out: AirportPier[] = [];
  for (let k = 0; ; k++) {
    const c = startC + 20 + k * PIER_SPACING_M + (MOVED.find(([i]) => i === k)?.[1] ?? 0);
    if (c >= line.rampC - 6) return out;
    const legs = besideRoad(c);
    if (!legs) {
      out.push({ c, legs: [0], beam: null });
      continue;
    }
    // The girders end in the frame's beam, which hangs hardly lower than they do: the arches need the height
    out.push({
      c,
      legs,
      beam: { from: Math.min(legs[0], -3.6) - 1.1, to: Math.max(legs[1], 3.6) + 1.1, top: -0.9, bottom: GIRDER_BOTTOM - 0.3 },
    });
  }
}
