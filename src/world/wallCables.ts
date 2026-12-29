// SPDX-License-Identifier: GPL-3.0-or-later
//
// The cables along the edge walls. Where a wall ends they go into a steel box on it, and from there
// down a duct into the deck, so that no cut end hangs in the air.
import type { TrackSpline } from '../sim/spline';
import { frameAt, type GeoBatch, type PathLike } from './geoKit';
import { tube } from './trackShapes';

/** A stretch of the Blue Line's edge wall that is left out, where another track leaves the deck. */
export interface WallOpening {
  /** 1 is the right-hand wall, seen with growing chainage. */
  side: 1 | -1;
  from: number;
  to: number;
  /** End where the other track's wall carries straight on, and the cables with it. */
  joined: 'from' | 'to';
}

export interface CableRun {
  path: PathLike;
  steps: number[];
  side: 1 | -1;
  /** From the path to the face of the wall. */
  wall: number | ((s: number) => number);
  /** Heights of the cables above the rails. */
  ups: number[] | ((s: number) => number[]);
  /** Does the wall end at the first and at the last step? Elsewhere the cables carry on in the next piece. */
  ends: [boolean, boolean];
  offset?: (s: number) => number;
  /** From the face of the wall to the middle of a cable. */
  standoff?: number;
  thick?: number;
}

export const CABLE_BOX_LENGTH_M = 0.5;
/** From the end of the wall to the middle of the box; the cables stop there, inside it. */
export const CABLE_BOX_AT_M = 0.35;
const DECK_UP = -0.42;

export function addWallCables(b: GeoBatch, run: CableRun): void {
  const { path, steps, side, ends, standoff = 0.05, thick = 0.07 } = run;
  const wall = typeof run.wall === 'function' ? run.wall : () => run.wall as number;
  const ups = typeof run.ups === 'function' ? run.ups : () => run.ups as number[];
  const shift = run.offset ?? (() => 0);
  const from = steps[0] + (ends[0] ? CABLE_BOX_AT_M : 0);
  const to = steps[steps.length - 1] - (ends[1] ? CABLE_BOX_AT_M : 0);
  // Too short a wall for a box at each end
  if (to - from < CABLE_BOX_LENGTH_M && (ends[0] || ends[1])) return;
  const cs = [from, ...steps.filter((s) => s > from + 0.01 && s < to - 0.01), to];
  for (let k = 0; k < ups(from).length; k++) {
    b.ribbon('cable', path, cs, (s) => tube(side * (wall(s) - standoff), ups(s)[k], thick), { closed: true, offset: run.offset });
  }
  for (const [s, end] of [[from, ends[0]], [to, ends[1]]] as const) {
    if (!end) continue;
    const us = ups(s);
    const [lo, hi] = [Math.min(...us) - 0.12, Math.max(...us) + 0.12];
    const deep = standoff + thick / 2 + 0.05;
    const right = (r: number): number => shift(s) + side * r;
    b.box('galv', deep + 0.04, hi - lo, CABLE_BOX_LENGTH_M, frameAt(path, s, right(wall(s) + 0.04 - (deep + 0.04) / 2), (lo + hi) / 2));
    b.box('galv', 0.1, lo - DECK_UP, 0.16, frameAt(path, s, right(wall(s) - 0.05), (lo + DECK_UP) / 2));
  }
}

/** Chainage of the point of a line that lies straight beside (x, z), looked for between two others. */
export function chainageBeside(spline: TrackSpline, x: number, z: number, from: number, to: number): number {
  let s = from;
  let best = Infinity;
  for (let k = from; k <= to; k += 1) {
    const p = spline.sampleAt(k);
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d2 < best) {
      best = d2;
      s = k;
    }
  }
  for (let i = 0; i < 3; i++) {
    const p = spline.sampleAt(s);
    s += (x - p.x) * p.tx + (z - p.z) * p.tz;
  }
  return s;
}
