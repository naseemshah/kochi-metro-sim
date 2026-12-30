// SPDX-License-Identifier: GPL-3.0-or-later
//
// The road below the Blue Line: how wide it is, and where its lanes, median and kerbs lie. No Three.js,
// so the traffic, the drawing and the tests all use the same numbers. Everything is measured from the
// middle of the road, which is the middle of the viaduct: its piers stand in the median.
import { smoothstep } from './vegRandom';

/** Middle of the road, to the right of the driving track. */
export const ROAD_CENTRE_M = -1.85;
export const MEDIAN_HALF_M = 1.5;
export const LANE_M = 3.5;
/** Inner edge of the lane beside the median, which leaves a strip beside the kerb of the median. */
export const LANES_FROM_M = 2.25;
/** Middle of the lane beside the median. The next one lies a lane further out. */
export const INNER_LANE_M = LANES_FROM_M + LANE_M / 2;
/** From the middle of the road to the kerb: two lanes each way and a shoulder, or one lane each way. */
export const FOUR_LANE_HALF_M = 10.8;
export const TWO_LANE_HALF_M = 6.8;
/** The road narrows and widens over this length, inside the two-lane stretch. */
export const TAPER_M = 40;

export interface RoadStretch {
  from: number;
  to: number;
}

/**
 * Where the line leaves the divided highways (NH 544, Banerji Road, M. G. Road, S. A. Road and the road to
 * Thrippunithura) and OpenStreetMap has only a small road under it, or none. One lane each way there.
 */
export const TWO_LANE: readonly RoadStretch[] = [
  // The side road under Aluva station, as far as the highway's junction; the highway itself runs beside it
  { from: -45, to: 1100 },
  // From M. G. Road past Ernakulam South, and beyond the railway
  { from: 18700, to: 19880 },
  // Vyttila hub to Thykoodam
  { from: 22430, to: 23700 },
  // Thrippunithura Terminal
  { from: 27180, to: 28000 },
];

export function isTwoLane(s: number): boolean {
  return TWO_LANE.some((z) => s >= z.from && s <= z.to);
}

/** Beside Ernakulam Junction the line stands among the railway's tracks, with no road under it; see southRoad.ts. */
export const NO_ROAD: RoadStretch = { from: 19168, to: 19748 };

/**
 * Where NH 544 swings out from under the viaduct, each carriageway on a course of its own: to the junction
 * south of Aluva's flyover, round the Container Road junction past Muttom, and over the railway at
 * Kalamassery. nh544.ts has that course; nothing is drawn round the viaduct here.
 */
export const HIGHWAY_APART: readonly RoadStretch[] = [{ from: 1060, to: 1400 }, { from: 5420, to: 6560 }, { from: 6880, to: 7720 }];

/** All stretches without a road under the viaduct. */
export const ROAD_GAPS: readonly RoadStretch[] = [...HIGHWAY_APART, NO_ROAD];

export function hasRoad(s: number): boolean {
  return ROAD_GAPS.every((z) => s <= z.from || s >= z.to);
}

/**
 * Where the road goes over the railway on a bridge below the metro: its middle, how far each way it is
 * level, and the length of its ramps. Beside Ernakulam Town; see roadBridges.ts. The track profile in
 * scripts/build-track-data.ts rises to leave room above it. At Kalamassery the highway crosses the railway
 * beside the metro instead; see nh544.ts.
 */
export interface RoadBridge {
  mid: number;
  level: number;
  ramp: number;
}
export const ROAD_BRIDGES: readonly RoadBridge[] = [
  { mid: 16048, level: 8, ramp: 130 },
];
/** Height of the carriageway on it above the road at ground level. */
export const BRIDGE_RISE_M = 7.4;

/** Height of the road above ground level: 0 but for the bridges. */
export function roadRiseAt(s: number): number {
  const b = ROAD_BRIDGES.find((q) => Math.abs(s - q.mid) < q.level + q.ramp);
  return b ? BRIDGE_RISE_M * (1 - smoothstep(0, 1, (Math.abs(s - b.mid) - b.level) / b.ramp)) : 0;
}

/** Whether the road stands on a bridge or its ramps, with parapets for kerbs and no footpath beside it. */
export function onRoadBridge(s: number): boolean {
  return roadRiseAt(s) > 0.12;
}

/** From the middle of the road to its kerb. */
export function roadHalfAt(s: number): number {
  const z = TWO_LANE.find((r) => s >= r.from && s <= r.to);
  if (!z) return FOUR_LANE_HALF_M;
  const t = smoothstep(0, 1, Math.min(s - z.from, z.to - s) / TAPER_M);
  return FOUR_LANE_HALF_M + (TWO_LANE_HALF_M - FOUR_LANE_HALF_M) * t;
}

/** The stretches where traffic runs into one lane. Beside Aluva's side road it is on the highway, with two. */
export const ONE_LANE: readonly RoadStretch[] = TWO_LANE.slice(1);

/** Metres that a vehicle has left of the lane beside the kerb: 0 on a one-lane stretch, else to the next one. */
export function outerLaneLeft(s: number, dir: 1 | -1): number {
  let left = Infinity;
  for (const z of ONE_LANE) {
    if (s >= z.from && s <= z.to) return 0;
    const d = dir === 1 ? z.from - s : s - z.to;
    if (d > 0 && d < left) left = d;
  }
  return left;
}
