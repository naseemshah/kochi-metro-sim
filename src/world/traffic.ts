// SPDX-License-Identifier: GPL-3.0-or-later
//
// Who drives on the road under the viaduct, and how. No Three.js: scenery.ts draws what this decides.
// Every vehicle has its own look, pace and following distance, and takes a new place and pace each
// time it comes back into view, so that no two groups on the road look alike.
import { outerLaneLeft } from './roadPlan';
import type { VehicleKind } from './vehicles';
import { AUTO_LOOKS, BUS_LOOKS, CAR_PAINTS } from './vehicleLooks';

/** Vehicles are on the road this far each way from the train, and enter and leave just beyond it. */
export const TRAFFIC_RANGE_M = 340;
const EDGE_M = 90;
/** Room a vehicle needs in front and behind to join the road at speed. */
const JOIN_M = 22;
/** Vehicles in the lane beside the kerb look for a gap this far before the road narrows to one lane each way. */
const MERGE_M = 110;
/** They wait for it this far before the end of their lane, which leaves room to steer over. */
const WAIT_M = 16;
/** Distance along the line at which vehicles wait for that room, off the map; the sign says at which end. */
const WAITING = 1e9;

export interface TrafficLook {
  kind: VehicleKind;
  colour: number;
}

export interface TrafficCar extends TrafficLook {
  /** Distance along the line. */
  s: number;
  dir: 1 | -1;
  length: number;
  /** Lane it keeps to or is moving to: 0 beside the median, 1 beside the kerb. */
  lane: 0 | 1;
  /** Lane it returns to after passing. */
  home: 0 | 1;
  /** Where it is between the two lanes, and how fast that changes. */
  side: number;
  steer: number;
  /** Metres off the middle of its lane. */
  drift: number;
  speedMs: number;
  /** Speed at this moment, in the queue it is in. */
  nowMs: number;
  /** Gap it leaves to the vehicle in front. */
  gapM: number;
  phase: number;
}

const between = (rand: () => number, lo: number, hi: number): number => lo + rand() * (hi - lo);

function shuffle<T>(list: T[], rand: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** A different look for every vehicle, in random order: about six cars to two or three autos and one or two buses. */
export function pickLooks(count: number, rand: () => number): TrafficLook[] {
  const buses = Math.min(BUS_LOOKS, Math.round(count * 0.15));
  const autos = Math.min(AUTO_LOOKS, Math.round(count * 0.25));
  const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
  // White, silver and grey come up most, as on the real road, but each paint only once per body
  const cars = (['hatchback', 'sedan', 'suv'] as const)
    .flatMap((kind) => CAR_PAINTS.map(([, common], colour) => ({ kind, colour, key: Math.pow(rand(), 1 / common) })))
    .sort((a, b) => b.key - a.key)
    .slice(0, count - buses - autos)
    .map(({ kind, colour }) => ({ kind, colour }));
  return shuffle<TrafficLook>([
    ...cars,
    ...shuffle(range(AUTO_LOOKS), rand).slice(0, autos).map((colour) => ({ kind: 'auto' as const, colour })),
    ...shuffle(range(BUS_LOOKS), rand).slice(0, buses).map((colour) => ({ kind: 'bus' as const, colour })),
  ], rand);
}

export interface TrafficFlow {
  cars: readonly TrafficCar[];
  update: (trainS: number, dt: number) => void;
}

/** `startM` is where the road begins; vehicles before it or past the end of the line are off the map. */
export function createTrafficFlow(count: number, startM: number, rand: () => number = Math.random): TrafficFlow {
  const cars = pickLooks(count, rand).map((look, i): TrafficCar => ({
    ...look, s: 0, dir: i % 2 ? -1 : 1, length: look.kind === 'bus' ? 9.8 : look.kind === 'auto' ? 2.8 : 4.4,
    lane: 1, home: 1, side: 1, steer: 0, drift: 0, speedMs: 10, nowMs: 10, gapM: 7, phase: rand() * 6.28,
  }));
  let lastS = NaN;
  let time = 0;

  const share = (a: TrafficCar, b: TrafficCar): boolean => a.dir === b.dir && (a.lane === b.lane || Math.abs(a.side - b.side) < 0.6);

  /**
   * Puts a vehicle down as if it had just come along, where there is room for it. Without room it waits
   * off the map and tries again, unless it `must` have a place.
   */
  function enter(car: TrafficCar, from: number, to: number, placed: (o: TrafficCar) => boolean, must: boolean): void {
    const slow = car.kind === 'auto' || car.kind === 'bus';
    car.home = rand() < (slow ? 0.92 : 0.42) ? 1 : 0;
    car.steer = 0;
    car.drift = between(rand, -0.28, 0.28) * (car.kind === 'bus' ? 0.4 : 1);
    car.speedMs = car.kind === 'auto' ? between(rand, 7.2, 10.8) : car.kind === 'bus' ? between(rand, 7.8, 11.5) : between(rand, 9.8, 17.5);
    car.gapM = between(rand, 5, 12);
    let best = -Infinity;
    let at = 0;
    for (let n = 0; n < (must ? 90 : 12) && best < JOIN_M; n++) {
      const s = between(rand, from, to);
      car.lane = car.side = outerLaneLeft(s, car.dir) < MERGE_M ? 0 : car.home;
      let room = Infinity;
      for (const o of cars) if (o !== car && placed(o) && share(o, car)) room = Math.min(room, Math.abs(o.s - s) - (o.length + car.length) / 2);
      if (room > best) [best, at] = [room, s];
    }
    car.lane = car.side = outerLaneLeft(at, car.dir) < MERGE_M ? 0 : car.home;
    if (best < JOIN_M && !must) {
      car.s = WAITING * Math.sign(car.s - from);
      return;
    }
    car.s = at;
    const { free, other } = look(car, (o) => placed(o) && share(o, car), 1);
    car.nowMs = other ? Math.min(car.speedMs, other.nowMs + free * 0.15) : car.speedMs;
  }

  /** Clear road ahead (or behind) in a lane, and the vehicle at the end of it. */
  function look(car: TrafficCar, inLane: (o: TrafficCar) => boolean, way: 1 | -1): { free: number; other: TrafficCar | null } {
    let free = Infinity;
    let other: TrafficCar | null = null;
    for (const o of cars) {
      if (o === car || o.dir !== car.dir || !inLane(o)) continue;
      const along = (o.s - car.s) * car.dir * way;
      if (along < 0) continue;
      const d = along - (car.length + o.length) / 2;
      if (d < free) [free, other] = [d, o];
    }
    return { free, other };
  }

  const inInner = (o: TrafficCar): boolean => o.lane === 0 || o.side < 0.6;

  /** Moves out to pass something slow, and back once past it. */
  function chooseLane(car: TrafficCar, free: number, ahead: TrafficCar | null): void {
    if (Math.abs(car.side - car.lane) > 0.08) return;
    const left = outerLaneLeft(car.s, car.dir);
    if (left < MERGE_M) {
      if (car.lane === 0) return;
      const front = look(car, inInner, 1);
      const back = look(car, inInner, -1);
      const closing = Math.max(0, car.nowMs - (front.other?.nowMs ?? Infinity));
      const gain = Math.max(0, (back.other?.nowMs ?? 0) - car.nowMs);
      if (front.free > 2.5 + closing * (1 + closing / 5) && back.free > 2.5 + gain * (1 + gain / 5)) car.lane = 0;
      return;
    }
    const to = car.lane === 1 ? 0 : 1;
    const held = ahead !== null && free < 30 && ahead.nowMs < car.speedMs - 1;
    if (!held && car.lane === car.home) return;
    const inOther = (o: TrafficCar): boolean => o.lane === to || Math.abs(o.side - to) < 0.6;
    const front = look(car, inOther, 1);
    const back = look(car, inOther, -1);
    const safe = back.free > 5 + Math.max(0, (back.other?.nowMs ?? 0) - car.nowMs) * 3;
    const worth = held ? front.free > 24 && (front.free > 60 || front.other!.nowMs > ahead.nowMs + 1) : front.free > 50;
    if (safe && worth) car.lane = to;
  }

  /**
   * Highest speed that lets two lanes run into one before the road narrows: whoever is still in the lane
   * that ends can stop before it does, and those beside them leave room for one of them.
   */
  function mergeSpeed(car: TrafficCar): number {
    const left = outerLaneLeft(car.s, car.dir);
    if (left >= MERGE_M) return Infinity;
    if (car.side > 0.2) {
      const room = left - car.length / 2;
      // One that has its gap and is steering over must be across by the end; it never quite stands
      if (car.lane === 0) return Math.max(1.5, Math.sqrt(3 * Math.max(0, room)));
      // Falls in behind whoever is ahead in the lane that goes on
      const { free, other } = look(car, inInner, 1);
      const behind = other && free < 24 ? Math.max(1, other.nowMs + (free - 5) * 0.35) : Infinity;
      return Math.min(behind, Math.sqrt(3 * Math.max(0, room - WAIT_M)));
    }
    const { free, other } = look(car, (o) => o.lane === 1 && outerLaneLeft(o.s, o.dir) < MERGE_M, 1);
    return other && free < 24 ? Math.max(1, other.nowMs + (free - 7) * 0.35) : Infinity;
  }

  function update(trainS: number, dt: number): void {
    time += dt;
    // Near Aluva the road is in view as far as the river; leaving there, its far end closes up steadily
    const back = trainS < 420 ? startM : Math.min(trainS - TRAFFIC_RANGE_M, startM + (trainS - 420) * 2.5);
    const lo = Math.max(startM, back);
    const hi = trainS + TRAFFIC_RANGE_M;
    if (!(Math.abs(trainS - lastS) < 60)) {
      // The train was put somewhere else: fill the whole road afresh
      const done = new Set<TrafficCar>();
      for (const car of cars) {
        enter(car, lo - EDGE_M, hi + EDGE_M, (o) => done.has(o), true);
        done.add(car);
      }
    }
    lastS = trainS;
    for (const car of cars) {
      if (car.s < lo - EDGE_M) enter(car, hi, hi + EDGE_M, () => true, false);
      else if (car.s > hi + EDGE_M) enter(car, lo - EDGE_M, lo, () => true, false);
      if (dt <= 0 || Math.abs(car.s) === WAITING) continue;
      const { free, other } = look(car, (o) => share(o, car), 1);
      chooseLane(car, free, other);
      // Ease towards the vehicle in front's speed as the gap closes; nobody holds quite the same speed
      const own = car.speedMs * (1 + 0.06 * Math.sin(time * 0.23 + car.phase));
      let want = other && free < 28 ? Math.min(own, Math.max(0, other.nowMs + (free - car.gapM) * 0.35)) : own;
      want = Math.min(want, mergeSpeed(car));
      car.nowMs += Math.max(-4 * dt, Math.min(1.8 * dt, want - car.nowMs));
      car.s += car.dir * car.nowMs * dt;
      const turn = Math.max(-0.3, Math.min(0.3, (car.lane - car.side) * 1.1));
      car.steer += (turn - car.steer) * Math.min(1, dt * 2.5);
      car.side += car.steer * dt;
    }
  }

  return { cars, update };
}
