// SPDX-License-Identifier: GPL-3.0-or-later
//
// Every way a trip can run: which track the train follows, where it stops, and how a place on that
// track relates to the Blue Line and the pink line that the world is built along. The line change at
// JLN Stadium and the track changes at the ends of the lines are made here too.
import type { AirportLine, AirportRoute } from './airportLine';
import {
  ALUVA_CROSSOVER,
  TRIPUNITHURA_CROSSOVER,
  buildCrossoverTrack,
  type PinkLine,
  type PinkRoute,
} from './pinkLine';
import { TRAIN_CONSTANTS } from './physics';
import type { TrackSpline } from './spline';
import type { YardExit } from './yardExit';
import { YARD_STATION_CODE, muttomCrossover, type YardRoute } from './yardRoute';
import type { RouteScope, StationData } from '../types';

export const POINTS_SEC = 5;
/** Time booked at each platform. */
export const DWELL_SEC = 30;

export interface Trip {
  scope: RouteScope;
  spline: TrackSpline;
  stations: StationData[];
  /** Full route shown on the cab display when `stations` contains only non-stop endpoints. */
  routeStations?: StationData[];
  /** Position on the forward Blue Line; held at the junction once a pink train has left it. */
  blueS: (s: number) => number;
  /** Chainage from JLN Stadium on the pink line; null on a Blue Line trip. */
  pinkC: ((s: number) => number) | null;
  /** Chainage from Aluva on the proposed line to the airport; absent on every other trip. */
  airC?: (s: number) => number;
  /** On the track towards Aluva, or beyond it on the one towards Infopark or the airport. */
  north: boolean;
  /** The first stop is where the trip begins to count: the train arrives there empty. */
  positioning?: boolean;
  /** The other track is closed to trains over this stretch of the Blue Line, until the nose has passed `openS`. */
  keepOut?: { from: number; to: number; openS?: number };
  /** What the driver is told about a track change at the start of the trip. */
  crossing?: { text: string; clearS: number };
  /** A dead train is coupled on behind: length of the two together, and what is left of each notch. */
  tow?: { lengthM: number; share: number };
  /** Where the driver asked to end on each line, to go back to after a change of line at JLN Stadium. */
  ends?: Partial<Record<JlnLine, string>>;
}

export interface StartedTrip {
  trip: Trip;
  /** Nose of the train as the trip begins. */
  s: number;
  targetIdx: number;
}

export type JlnLine = 'blue' | 'pink';

const reindex = (list: StationData[]): StationData[] => list.map((st, index) => ({ ...st, index }));

/**
 * Reduces a station list from `startIdx` onward to `[origin, destination]` for Non-stop
 * (free drive) mode, subtracting skipped intermediate station dwells from the destination time.
 */
export function toNonStopStations(stations: StationData[], startIdx = 0): StationData[] {
  const from = Math.max(0, Math.min(stations.length - 2, startIdx));
  const origin = stations[from];
  const dest = stations[stations.length - 1];
  const skipped = Math.max(0, stations.length - 1 - from - 1);
  const t0 = from > 0 ? origin.schedSec + DWELL_SEC : origin.schedSec;
  const destSched = Math.max(30, dest.schedSec - t0 - skipped * DWELL_SEC);
  return [
    { ...origin, index: 0, schedSec: 0, isDemoEnd: false, isTerminal: true },
    { ...dest, index: 1, schedSec: destSched, isTerminal: true },
  ];
}

/** The same trip, ending at an earlier one of its stations. */
export function endTripAt(trip: Trip, code: string): Trip {
  const i = trip.stations.findIndex((st) => st.code === code);
  if (i < 1 || i === trip.stations.length - 1) return trip;
  return { ...trip, stations: trip.stations.slice(0, i + 1).map((st) => (st.index === i ? { ...st, isTerminal: true } : st)) };
}

/** `southbound` and `northbound` are the tracks of the Blue Line, each in the direction its trains run. */
export function createTrips(
  southbound: TrackSpline,
  northbound: TrackSpline,
  south: StationData[],
  north: StationData[],
  yard: YardRoute,
  pink: PinkLine,
  yardOut: YardExit,
  air?: AirportLine
) {
  const total = southbound.totalLengthM;
  const L = TRAIN_CONSTANTS.lengthM;
  const flip = (s: number): number => total - s;
  const same = (s: number): number => s;
  const onPink = (scope: RouteScope, r: PinkRoute, isNorth: boolean, stations = r.stations): Trip => ({
    scope, spline: r.spline, stations, blueS: r.blueS, pinkC: r.cAt, north: isNorth,
  });

  const onAir = (scope: RouteScope, r: AirportRoute, isNorth: boolean): Trip => ({
    scope, spline: r.spline, stations: r.stations, blueS: r.blueS, pinkC: null, airC: r.cAt, north: isNorth,
  });

  /** From the arrival platform at Aluva across to the other track. */
  const fromAluva = buildCrossoverTrack(southbound, ALUVA_CROSSOVER.from, ALUVA_CROSSOVER.to, 'join');
  const fromTripunithura = buildCrossoverTrack(northbound, flip(TRIPUNITHURA_CROSSOVER.to), flip(TRIPUNITHURA_CROSSOVER.from), 'join');
  /** Taken by trains into the yard, the other way: from the track towards Aluva to the one the spur leaves from. */
  const muttomPoints = muttomCrossover(yard);
  const muttom = buildCrossoverTrack(southbound, muttomPoints.from, muttomPoints.to, 'leave');

  function standard(scope: RouteScope): Trip {
    switch (scope) {
      case 'return':
        return { scope, spline: northbound, stations: north, blueS: flip, pinkC: null, north: true };
      case 'yard':
        return {
          scope, spline: yard.spline, stations: yard.stations, blueS: yard.worldS, pinkC: null, north: true,
          // The train changes over to the other track just before the spur
          keepOut: { from: yard.turnoutFwdS - 60, to: muttomPoints.to + 60, openS: yard.crossoverClearS },
        };
      case 'yardOut':
        return { scope, spline: yardOut.spline, stations: yardOut.stations, blueS: yardOut.worldS, pinkC: null, north: false };
      case 'pink':
        return onPink(scope, pink.out, true);
      case 'pinkReturn':
        return onPink(scope, pink.back, false);
      case 'airport':
        if (air) return onAir(scope, air.out, true);
        break;
      case 'airportReturn':
        if (air) return onAir(scope, air.back, false);
        break;
    }
    return { scope, spline: southbound, stations: scope === 'demo' ? south.slice(0, 6) : south, blueS: same, pinkC: null, north: false };
  }

  /** The stretch of a trip between two of its stations, timed from its first departure; null if it does not run that way. */
  function part(trip: Trip, from: string, to: string): Trip | null {
    const i = trip.stations.findIndex((st) => st.code === from);
    const j = trip.stations.findIndex((st) => st.code === to);
    if (i < 0 || j <= i) return null;
    const t0 = i > 0 ? trip.stations[i].schedSec + DWELL_SEC : 0;
    const slice = trip.stations.slice(i, j + 1);
    return {
      ...trip,
      stations: reindex(
        slice.map((st, idx) => ({
          ...st,
          schedSec: Math.max(0, st.schedSec - t0),
          isTerminal: idx === 0 || idx === slice.length - 1,
        }))
      ),
      ends: trip.airC ? undefined : { [trip.pinkC ? 'pink' : 'blue']: to },
    };
  }

  /** The trip between two stations, given by code, or null if no train runs between them. */
  function between(from: string, to: string, nonStop = false): Trip | null {
    const finish = (trip: Trip | null): Trip | null =>
      trip && nonStop && trip.stations.length > 2
        ? { ...trip, routeStations: trip.routeStations ?? trip.stations, stations: toNonStopStations(trip.stations, 0) }
        : trip;
    if (from === YARD_STATION_CODE) return finish(part(standard('yardOut'), from, to));
    if (to === YARD_STATION_CODE) return from === 'MUTT' ? finish(part(standard('yard'), from, to)) : null;
    for (const scope of ['full', 'return', 'pink', 'pinkReturn', ...(air ? (['airport', 'airportReturn'] as const) : [])] as const) {
      const trip = part(standard(scope), from, to);
      if (trip) return finish(trip);
    }
    return null;
  }

  const jr = north.findIndex((st) => st.code === 'JLSD');

  /** Index of JLN Stadium if this trip can still choose its line there, else -1. */
  function jlnIndex(trip: Trip): number {
    if (!trip.north || trip.scope === 'yard') return -1;
    const j = trip.stations.findIndex((st) => st.code === 'JLSD');
    return j === trip.stations.length - 1 ? -1 : j;
  }

  const lineAtJln = (trip: Trip): JlnLine => (trip.pinkC ? 'pink' : 'blue');

  /**
   * Switches between Blue Line and Pink Line on a non-stop run while approaching or crossing
   * JLN Stadium, keeping the train at the exact same physical position on the shared track.
   */
  function switchLineNonStop(trip: Trip, line: JlnLine, s: number): StartedTrip {
    const jlnBlueS = north[jr].s;
    const jlnPinkS = pink.out.stations[0].s;
    const shift = line === 'pink' ? jlnPinkS - jlnBlueS : jlnBlueS - jlnPinkS;
    const all = line === 'pink' ? pink.out.stations : north;
    const endIdx = all.findIndex((st) => st.code === trip.ends?.[line]);
    const dest = endIdx >= 0 ? all[endIdx] : all[all.length - 1];
    const base = standard(line === 'pink' ? 'pink' : 'return');
    const origin = trip.stations[0];
    const oldRoute = trip.routeStations ?? trip.stations;
    const oldJlnIdx = oldRoute.findIndex((st) => st.code === 'JLSD');
    const newJlnIdx = all.findIndex((st) => st.code === 'JLSD');
    const routeStations =
      oldJlnIdx >= 0 && newJlnIdx >= 0
        ? reindex([
            ...oldRoute.slice(0, oldJlnIdx).map((st) => ({ ...st, s: st.s + shift })),
            ...all.slice(newJlnIdx, endIdx >= newJlnIdx ? endIdx + 1 : undefined),
          ])
        : oldRoute;
    const destSched = Math.max(60, Math.round((dest.s - (s + shift)) / 12));
    return {
      trip: {
        ...base,
        ends: trip.ends,
        routeStations,
        stations: [
          { ...origin, index: 0, schedSec: 0, isDemoEnd: false, isTerminal: true },
          { ...dest, index: 1, schedSec: destSched, isTerminal: true },
        ],
      },
      s: s + shift,
      targetIdx: 1,
    };
  }

  /**
   * The same trip with the other line set at JLN Stadium. Stops already made are kept, with their
   * places in the list, and later ones are booked on from this one. `s` is the nose of the train.
   */
  function changeLine(trip: Trip, line: JlnLine, s: number): StartedTrip {
    const j = jlnIndex(trip);
    const here = trip.stations[j];
    const all = line === 'pink' ? pink.out.stations : north;
    const end = all.findIndex((st) => st.code === trip.ends?.[line]);
    const to = end < 0 ? all : all.slice(0, end + 1);
    const k = to.findIndex((st) => st.code === 'JLSD');
    const shift = to[k].s - here.s;
    // A trip that starts here is booked from its departure, a passing one from its arrival
    const wait = here.schedSec > 0 ? DWELL_SEC : 0;
    const booked = (st: StationData): number => {
      const run = st.schedSec - to[k].schedSec - (k > 0 ? DWELL_SEC : 0);
      return here.schedSec + run + wait;
    };
    const tail = to.slice(k + 1);
    const stations = reindex([
      ...trip.stations.slice(0, j + 1).map((st) => ({ ...st, s: st.s + shift, isTerminal: st.index === 0 && st.isTerminal })),
      ...tail.map((st, idx) => ({ ...st, schedSec: booked(st), isTerminal: idx === tail.length - 1 })),
    ]);
    const base = standard(line === 'pink' ? 'pink' : 'return');
    return { trip: { ...base, stations, ends: trip.ends }, s: s + shift, targetIdx: j };
  }

  /** What a train that has ended its trip at `code` can do next, if anything. */
  function trackChangeAt(trip: Trip): { label: string; start: (s: number) => StartedTrip } | null {
    const code = trip.stations[trip.stations.length - 1].code;
    if (code === 'ALVA' && trip.airC) {
      return {
        label: 'Continue to Thrippunithura',
        // Already on the right track, standing where Blue Line trains begin
        start: (s) => ({ s: trip.blueS(s), targetIdx: 1, trip: standard('full') }),
      };
    }
    if (code === 'ALVA' && trip.north) {
      return {
        label: 'Change track and drive to Thrippunithura',
        // The old rear cab leads, so the nose of the new trip is where the last coach stood
        start: (s) => ({
          s: flip(s) + L,
          targetIdx: 1,
          trip: {
            ...standard('full'),
            spline: fromAluva,
            keepOut: { from: 0, to: ALUVA_CROSSOVER.to + 60, openS: ALUVA_CROSSOVER.to + L },
            crossing: { text: 'Crossing to the track towards Thrippunithura', clearS: ALUVA_CROSSOVER.to + L },
          },
        }),
      };
    }
    if (code === 'TRPT' && !trip.north) {
      return {
        label: 'Change track and drive to Aluva',
        start: (s) => ({
          s: flip(s) + L,
          targetIdx: 1,
          trip: {
            ...standard('return'),
            spline: fromTripunithura,
            keepOut: { from: TRIPUNITHURA_CROSSOVER.from - 60, to: total, openS: flip(TRIPUNITHURA_CROSSOVER.from) + L },
            crossing: { text: 'Crossing to the track towards Aluva', clearS: flip(TRIPUNITHURA_CROSSOVER.from) + L },
          },
        }),
      };
    }
    if (code === 'INFO') {
      return {
        label: 'Change track and drive to JLN Stadium',
        start: (s) => ({
          s,
          targetIdx: 1,
          trip: {
            ...onPink('pink', pink.turn, true),
            crossing: { text: 'Crossing in the turnback beyond Infopark', clearS: pink.turn.stations[1].s },
          },
        }),
      };
    }
    if (code === 'AIRP' && air) {
      return {
        label: 'Change track and drive to Aluva',
        start: (s) => ({
          s,
          targetIdx: 1,
          trip: {
            ...onAir('airport', air.turn, true),
            crossing: { text: 'Crossing in the turnback beyond the airport', clearS: air.turn.stations[1].s },
          },
        }),
      };
    }
    return null;
  }

  /** Back from the turnback a trip has ended in, once the driver has changed cabs. `s` is where the old nose stood. */
  function fromTurnback(trip: Trip, s: number): StartedTrip {
    const [turn, back, scope] = trip.airC && air
      ? ([air.turn, air.back, 'airportReturn'] as const)
      : ([pink.turn, pink.back, 'pinkReturn'] as const);
    return { trip: { ...standard(scope), positioning: true }, s: back.sAt(turn.cAt(s) - L), targetIdx: 0 };
  }

  return { standard, between, jlnIndex, lineAtJln, changeLine, switchLineNonStop, trackChangeAt, fromTurnback, crossovers: { fromAluva, fromTripunithura, muttom } };
}

export type Trips = ReturnType<typeof createTrips>;

/** Is the train standing at this station? */
export const standingAt = (st: StationData, s: number, speedMs: number): boolean =>
  speedMs < 0.05 && Math.abs(s - st.s) < 20;
