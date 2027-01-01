// SPDX-License-Identifier: GPL-3.0-or-later
//
// Coach 2 Calling: where the people who help on a platform are at any moment. They come from the lift, wait
// beside the door, go in, and come out again with whoever needed them.
// `s` is metres along the train from the middle of the door, towards its nose; `d` is metres from the edge of
// the platform, below zero inside the coach.
import type { TeamKind } from '../challenges/rules/coach2';

export type Role =
  | 'nurse' | 'bearer' | 'trolley' | 'guard1' | 'guard2' | 'man1' | 'man2'
  | 'rampman' | 'plate' | 'pusher' | 'chair' | 'woman' | 'girl' | 'crew1' | 'crew2';
export type Hold = 'push' | 'pull' | 'hand' | 'carry' | 'grip';

export interface Spot {
  s: number;
  d: number;
  /** Which way it points; left out, the way it goes. */
  face?: [number, number];
  hold?: Hold;
  /** Inside the coach, and so moving with the train. */
  aboard?: boolean;
  /** The sick man lies on the trolley. */
  loaded?: boolean;
  /** How far the plate has been laid down, 0 to 1. */
  down?: number;
}

type Point = [number, number];
/** People walk past the queues here, clear of the glass round the stairs. */
const LANE = 2.15;
/** The middle of the coach. */
const AISLE = -1.45;
const WALK = 1.15;
const BRISK = 1.5;
/** Half the length of the trolley with somebody at each end. */
const END = 1.3;
/** Where the chair waits by the next window, and how far into the coach the trolley goes. */
const INSIDE = 2.6;

/** Seconds after the doors open at which the sick man is on the trolley, and at which each party turns back. */
export const LOADED_SEC = 8.6;
const MEDICAL_OUT = 9.6;
const GUARDS_OUT = 5.2;
const CHAIR_OUT = 6.6;
/** The plate goes down at once, and up again behind the chair. */
const PLATE_UP = 13;

/** The place `u` metres along a path; beyond its ends it goes straight on. */
export function along(path: readonly Point[], u: number): Spot {
  let left = u;
  for (let i = 1; ; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= len || i === path.length - 1) {
      const [x, y] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      return { s: a[0] + x * left, d: a[1] + y * left, face: [x, y] };
    }
    left -= len;
  }
}

const length = (path: readonly Point[]): number => path.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - path[i][0], p[1] - path[i][1]), 0);
/** A long thing between two places on a path cuts its corners. */
function span(path: readonly Point[], u: number, half: number): Spot {
  const [a, b] = [along(path, u - half), along(path, u + half)];
  const len = Math.hypot(b.s - a.s, b.d - a.d) || 1;
  return { s: (a.s + b.s) / 2, d: (a.d + b.d) / 2, face: [(b.s - a.s) / len, (b.d - a.d) / len] };
}
const to01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * Where everybody of a team is. `t` is seconds since they got there, below zero while they are on the way,
 * `h` seconds since they set to work, and `lift` where the lift stands from the door. Who is left out is not in sight.
 */
export function teamAt(kind: TeamKind, t: number, h: number, lift: number): Partial<Record<Role, Spot>> {
  const back = Math.sign(lift) || -1;
  const fromLift: Point[] = [[lift, 3.5], [lift, LANE]];
  const toLift = (p: Point[]): Point[] => [...p, [0, LANE], [lift, LANE], [lift, 3.5]];
  const out: Partial<Record<Role, Spot>> = {};
  const put = (role: Role, spot: Spot, more: Partial<Spot> = {}): void => void (out[role] = { ...spot, ...more });
  const aboard = (spot: Spot): boolean => spot.d < -0.1;

  /** Walks from the lift to a place and waits there, facing the train; `ahead` metres before the last one. */
  const arrive = (role: Role, place: Point, ahead: number, hold?: Hold): void => {
    const path: Point[] = [...fromLift, [place[0], LANE], place];
    const u = length(path) + Math.min(0, t * BRISK + ahead);
    if (u < 0) return;
    const there = u >= length(path);
    put(role, along(path, u), there ? { s: place[0], d: place[1], face: [-place[0] * 0.25, -1], hold } : { hold });
  };
  /** Goes from where it waited in through the door and a little way along the coach. */
  const enter = (place: Point, u: number, deep: number): Spot => {
    const path: Point[] = [place, [place[0] * 0.25, 1.0], [0, -0.4], [0, AISLE], [deep, AISLE]];
    return along(path, Math.min(u, length(path)));
  };
  const leave = (from: number, u: number): Spot | null => {
    const path = toLift([[from, AISLE], [0, AISLE]]);
    return u > length(path) ? null : along(path, Math.max(u, -3));
  };

  switch (kind) {
    case 'medical': {
      const inward: Point[] = [...fromLift, [0, LANE], [0, AISLE], [INSIDE, AISLE]];
      const wait = length(inward.slice(0, 3)) - 2.1;
      if (h < MEDICAL_OUT) {
        const u = Math.min(length(inward), wait + Math.min(0, t) * BRISK + Math.max(0, h - 0.5) * WALK);
        if (u < -END) break;
        put('trolley', span(inward, u, 0.8), { loaded: h > LOADED_SEC });
        put('nurse', along(inward, u + END), { hold: 'pull' });
        put('bearer', along(inward, u - END), { hold: 'push' });
      } else {
        const u = (h - MEDICAL_OUT) * WALK;
        const path = toLift([[INSIDE, AISLE], [0, AISLE]]);
        if (u > length(path) + END) break;
        put('trolley', span(path, u, 0.8), { loaded: true });
        put('bearer', along(path, u + END), { hold: 'pull' });
        put('nurse', along(path, u - END), { hold: 'push' });
      }
      break;
    }
    case 'security': {
      const places: Point[] = [[1.1, 1.5], [-1.1, 1.5]];
      const sides = [0.95, -0.95];
      places.forEach((place, i) => {
        const guard = (['guard1', 'guard2'] as const)[i];
        const man = (['man1', 'man2'] as const)[i];
        const deep = i ? 2.3 : 1.2;
        if (h <= 0) arrive(guard, place, 0.9 - i * 0.9);
        else if (h < GUARDS_OUT) put(guard, enter(place, Math.max(0, h - 0.3 - i * 0.6) * BRISK, deep + 0.72));
        const u = (h - GUARDS_OUT) * WALK;
        // The second pair lets the first go ahead
        const gone = Math.max(0, u - i * 0.9);
        const freed = leave(deep, gone);
        if (!freed) return;
        if (u > 0) {
          put(man, freed);
          // A hand on the shoulder, half a step behind
          const g = leave(deep, gone - 0.72);
          if (g) put(guard, g, { hold: 'grip' });
        } else put(man, { s: deep, d: AISLE, face: [0, -sides[i]] }, { aboard: true });
      });
      break;
    }
    case 'ramp': {
      const stand: Point = [-0.95, 1.3];
      const wait: Point = [-0.25, 2.45];
      const down = to01((h - 0.3) / 1.4) * (1 - to01((h - PLATE_UP) / 1.3));
      const gone = h - PLATE_UP - 1.6;
      if (gone > 0) {
        const path: Point[] = [stand, [stand[0] + back * 0.5, LANE], [lift, LANE], [lift, 3.5]];
        const u = gone * WALK;
        if (u < length(path)) {
          put('rampman', along(path, u), { hold: 'carry' });
          put('plate', along(path, u), { down: 0 });
        }
      } else {
        arrive('rampman', stand, 1, 'carry');
        const man = out.rampman;
        if (man) {
          man.face = h > 0 ? [0.5, -0.85] : man.face;
          put('plate', man, { down });
        }
      }
      if (h < CHAIR_OUT) {
        if (h < 1.9) arrive('pusher', wait, 0);
        else put('pusher', enter(wait, (h - 1.9) * BRISK, 2.72));
        put('chair', { s: 2, d: AISLE, face: [-1, 0] }, { aboard: true });
      } else {
        const u = (h - CHAIR_OUT) * WALK;
        const path = toLift([[2, AISLE], [0, AISLE]]);
        if (u < length(path)) {
          put('chair', span(path, u, 0.3));
          put('pusher', along(path, u - 0.72), { hold: 'push' });
        }
      }
      break;
    }
    case 'staff': {
      const wait: Point = [0.75, 1.4];
      const path: Point[] = [[0, -0.5], [0, 1.35], [0, LANE - 0.3], [lift, LANE - 0.3], [lift, 3.5]];
      const met = 3.4;
      const walked = h < met ? Math.min(1.85, Math.max(0, h - 0.5) * 0.95) : 1.85 + (h - met) * 1.05;
      if (walked < length(path)) {
        const girl = along(path, walked);
        if (walked <= 0) put('girl', { ...girl, face: [0, 1] }, { aboard: true });
        else put('girl', h < met && walked >= 1.85 ? { ...girl, face: [0.9, 0.3] } : girl, { hold: h >= met ? 'hand' : undefined, aboard: aboard(girl) });
      }
      if (h < met) {
        arrive('woman', wait, 0);
        if (out.woman && walked >= 1.5) out.woman.face = [-1, 0];
      } else {
        const beside: Point[] = [wait, [0.35, LANE + 0.2], [lift, LANE + 0.2], [lift, 3.5]];
        const u = (h - met) * 1.15;
        if (u < length(beside)) put('woman', along(beside, u), { hold: 'hand' });
      }
      break;
    }
    case 'crew': {
      ([[1.1, 1.5], [-1.1, 1.5]] as Point[]).forEach((place, i) => {
        const role = (['crew1', 'crew2'] as const)[i];
        if (h <= 0) arrive(role, place, 0.9 - i * 0.9, 'carry');
        else put(role, enter(place, Math.max(0, h - 0.2 - i * 0.8) * BRISK, i ? -1.6 : 1.6), { hold: 'carry' });
      });
      break;
    }
  }
  for (const spot of Object.values(out)) spot.aboard ??= aboard(spot) || undefined;
  return out;
}
