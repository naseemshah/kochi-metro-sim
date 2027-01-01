// SPDX-License-Identifier: GPL-3.0-or-later
//
// What the train describers over the platforms show: where the next two trains go, and in how many minutes they come.
import type { StationData } from '../types';
import { noseStopS } from './berth';
import { DWELL_SEC } from './trips';

/** The player's train, as the platforms on its way announce it. */
export interface PlayerTrain {
  dest: StationData;
  /** Codes of the stations on its way, those it runs through on a non-stop trip included. */
  codes: ReadonlySet<string>;
}

export interface DueTrain {
  dest: StationData;
  min: number;
}

/** A train on its way to a platform. `sec` is less than 0 once it has left. */
export interface Approach {
  dest: StationData;
  sec: number;
}

/** From one train to the next, where no real one is on its way. */
export const HEADWAY_SEC = 7 * 60;
/** A train this far past its stopping point still stands at the platform. */
const AT_PLATFORM_M = 30;
/** Speed to and from the ends of the line, where there is no booked time. */
const YARD_MS = 12;
/** The train runs in along the platform. */
const ARRIVING_SEC = 15;
/** A train that nobody will see come is never announced as nearer than this. */
const UNSEEN_SEC = 30;

/** Null for a trip into the yard or a turnback, which takes no passengers. */
export function playerTrain(trip: { stations: StationData[]; routeStations?: StationData[] }): PlayerTrain | null {
  const list = trip.routeStations ?? trip.stations;
  const dest = list[list.length - 1];
  return !dest || dest.isYard ? null : { dest, codes: new Set(list.map((st) => st.code)) };
}

/** The booked running times of a line for one direction, to tell how far off a train is from where it is now. */
export class LineClock {
  private readonly stops: { code: string; at: number; sec: number }[] = [];
  private readonly dir: 1 | -1;

  constructor(stations: readonly Pick<StationData, 'code' | 's' | 'schedSec'>[], reversed: boolean) {
    this.dir = reversed ? -1 : 1;
    const list = reversed ? stations.slice().reverse() : stations;
    for (const st of list) {
      this.stops.push({ code: st.code, at: this.dir * noseStopS(st, reversed), sec: Math.abs(st.schedSec - list[0].schedSec) });
    }
  }

  /** Seconds until a train with its nose at `s` reaches a station: 0 while it stands there, less once it has left. */
  secTo(code: string, s: number): number {
    return this.bookedAt(code) - this.timeAt(this.dir * s);
  }

  /** Booked time from the first station. */
  bookedAt(code: string): number {
    return this.stops.find((st) => st.code === code)?.sec ?? 0;
  }

  /** The booked time at which a train is at this place. */
  private timeAt(at: number): number {
    const next = this.stops.findIndex((st) => at <= st.at + AT_PLATFORM_M);
    if (next === 0) return Math.min(0, at - this.stops[0].at) / YARD_MS;
    const last = this.stops[next < 0 ? this.stops.length - 1 : next - 1];
    if (next < 0) return last.sec + DWELL_SEC + (at - last.at) / YARD_MS;
    const to = this.stops[next];
    const run = Math.max(1, to.sec - last.sec - DWELL_SEC);
    return to.sec - run * Math.max(0, (to.at - at) / (to.at - last.at));
  }
}

/** Whole minutes as a board gives them: 0 once the train runs in. */
export const boardMinutes = (sec: number): number => (sec < ARRIVING_SEC ? 0 : Math.ceil(sec / 60));

/**
 * The next two trains at one platform. The real ones on the track come first. After them others follow at the usual
 * interval to the end of the line, and where there is none at all they keep to the clock.
 */
export function nextTrains(trains: readonly Approach[], usualDest: StationData, clockSec: number): [DueTrain, DueTrain] {
  const due = trains.filter((t) => t.sec >= 0).sort((a, b) => a.sec - b.sec).slice(0, 2);
  if (!due.length) {
    // The last one to leave, or a train that left as the clock started
    const gone = trains.length ? Math.max(...trains.map((t) => t.sec)) : -clockSec;
    const behind = (((gone - UNSEEN_SEC) % HEADWAY_SEC) + HEADWAY_SEC) % HEADWAY_SEC;
    due.push({ dest: usualDest, sec: behind + UNSEEN_SEC });
  }
  if (due.length < 2) due.push({ dest: usualDest, sec: due[0].sec + HEADWAY_SEC });
  const [a, b] = due.map((t) => ({ dest: t.dest, min: boardMinutes(t.sec) }));
  return [a, b];
}
