// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Where people may be on a platform. Everyone stays behind the yellow line, and crosses it only
 * straight through an open train door. At the doors the floor marking says who goes where: people
 * getting off come out through the middle, people boarding wait at the sides and go in along them.
 * Distances are metres from the platform edge.
 */
export const YELLOW_LINE_M = { from: 0.66, to: 0.82 };
/** Half the width of the exit lane in front of each door. */
export const EXIT_LANE_HALF_M = 0.75;
/** Where a queue stands, to either side of the door's centre. */
export const QUEUE_M = 1.35;
/** How far off the door's centre boarders go in. */
const BOARD_SIDE_M = 0.32;
/** People getting off walk straight out past the queues before turning along the platform. */
const EXIT_CLEAR_M = 2.35;
/** Nearest anyone stands or walks to the edge: behind the line by a body's depth and a foot. */
export const STAND_BACK_M = 1.2;
/** Far enough into the coach to be out of sight. */
export const ABOARD_M = -1.1;
const WALK_MS = 1.15;
const HURRY_MS = 2.6;
/** Doors open at least this far before anyone sets off through them. */
const DOORS_CLEAR = 0.85;
const DOORS_SHUT = 0.15;

export interface PathPoint {
  s: number;
  d: number;
}

export interface WalkPlan {
  alighting: boolean;
  /** Seconds after the doors open before this person sets off. */
  delay: number;
  /** 0 to 1: how far behind the line a boarder waits. */
  start: number;
  /** Which way along the platform, and how far; for boarders, which side of the door they queue. */
  drift: number;
}

export function walkPath(p: WalkPlan, doorS: number): PathPoint[] {
  if (p.alighting) {
    return [
      { s: doorS, d: ABOARD_M },
      { s: doorS, d: STAND_BACK_M },
      { s: doorS, d: EXIT_CLEAR_M },
      // Along the glass around the stairs and escalators, not over it
      { s: doorS + p.drift * 2, d: 2.3 },
    ];
  }
  const side = p.drift > 0 ? 1 : -1;
  const s = doorS + side * BOARD_SIDE_M;
  return [{ s: doorS + side * QUEUE_M, d: STAND_BACK_M + p.start * 0.45 }, { s, d: STAND_BACK_M }, { s, d: ABOARD_M }];
}

const lengths = (path: PathPoint[]) => path.slice(1).map((q, i) => Math.hypot(q.s - path[i].s, q.d - path[i].d));

/** The point `walked` metres along the path, and the leg it is on. */
export function pointOn(path: PathPoint[], walked: number): PathPoint & { leg: number } {
  const lens = lengths(path);
  let left = walked;
  let i = 0;
  while (i < lens.length - 1 && left > lens[i]) left -= lens[i++];
  const t = lens[i] > 0 ? Math.min(1, left / lens[i]) : 1;
  return { s: path[i].s + (path[i + 1].s - path[i].s) * t, d: path[i].d + (path[i + 1].d - path[i].d) * t, leg: i };
}

/** Distance walked after `dt`. `openFor` is how long the doors have been open. */
export function stepWalk(p: WalkPlan, path: PathPoint[], walked: number, dt: number, openFor: number, doors: number): number {
  const lens = lengths(path);
  const total = lens.reduce((x, y) => x + y, 0);
  if (walked >= total) return total;
  // The doorway is the first leg when getting off and the last when boarding
  const enter = p.alighting ? 0 : total - lens[lens.length - 1];
  const leave = p.alighting ? lens[0] : total;
  const open = doors > DOORS_CLEAR && openFor > p.delay;
  const inDoorway = walked > enter && walked < leave;
  if (inDoorway) {
    // Never left standing past the line: clear the doorway before the leaves meet
    if (doors < DOORS_SHUT) return leave;
    return Math.min(total, walked + dt * (doors > DOORS_CLEAR ? WALK_MS : HURRY_MS));
  }
  if (walked >= leave) return Math.min(total, walked + dt * WALK_MS);
  if (!open) return walked;
  return walked + dt * WALK_MS;
}
