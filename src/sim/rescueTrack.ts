// SPDX-License-Identifier: GPL-3.0-or-later
//
// The two runs of the rescue: out of Muttom Yard against the usual direction to a train that has
// failed south of Muttom, and back into the yard with that train behind. Both follow the track that
// ordinary trains take into the yard.
import { TRAIN_CONSTANTS } from './physics';
import { TrackSpline } from './spline';
import type { Trip } from './trips';
import type { YardRoute } from './yardRoute';
import type { StationData, TrackSample } from '../types';

const L = TRAIN_CONSTANTS.lengthM;
/** Between the ends of two coupled trains: each coupler reaches 0.69 m past the train's nominal end. */
export const COUPLED_GAP_M = 1.36;
/**
 * Nose of the failed train on the way into the yard, on the first of the climb to Muttom. Fifty metres
 * lower the tow is easy; seventy-five higher and P1 no longer moves the two trains.
 */
export const FAILED_NOSE_S = 2100;
export const RESCUE_LIMITS = { main: 35, find: 10, touch: 5, towMain: 25, towSpur: 15, towRoof: 10 };
/** Where the last, slow stretch towards the failed train begins, and where it gets slower still. */
export const FIND_M = 250;
const TOUCH_M = 40;
/** Both tracks of the Blue Line are closed to other trains here. */
const KEEP_OUT = { from: 4300, to: 5500 };

export interface RescueTrack {
  out: Trip;
  tow: Trip;
  /** On the way out: nose of the rescue train at the yard throat, at the slow stretch, and at the touch. */
  startS: number;
  findS: number;
  contactS: number;
  /** On the way back: nose of the rescue train as the tow begins, and at the board. */
  towS: number;
  stopS: number;
  /** A place on the way back for one on the way out. */
  mirror: (s: number) => number;
}

export function buildRescueTrack(route: YardRoute): RescueTrack {
  const { track, spline } = route;
  const total = spline.totalLengthM;
  const mirror = (s: number): number => total - s;
  /** Nose of the rescue train at the touch, in the direction of the yard. */
  const touchS = FAILED_NOSE_S + COUPLED_GAP_M;

  const outLimit = (p: TrackSample): number =>
    p.s < touchS + TOUCH_M ? RESCUE_LIMITS.touch
    : p.s < touchS + FIND_M ? RESCUE_LIMITS.find
    : p.s < route.turnoutS ? RESCUE_LIMITS.main
    : p.limitKmh;
  const towLimit = (p: TrackSample): number =>
    p.s < route.turnoutS ? RESCUE_LIMITS.towMain : p.s < route.canopyS ? RESCUE_LIMITS.towSpur : RESCUE_LIMITS.towRoof;

  // The same rails, run the other way; `buildReversedTrackData` would move over to the other track
  const outSpline = new TrackSpline({
    meta: { ...track.meta, name: 'Muttom Yard → failed train' },
    samples: track.samples.map((p) => ({
      ...p, s: total - p.s, tx: -p.tx, ty: -p.ty, tz: -p.tz, grade: -p.grade, limitKmh: outLimit(p),
    })).reverse(),
  });
  const towSpline = new TrackSpline({
    meta: { ...track.meta, name: 'Failed train → Muttom Yard' },
    samples: track.samples.map((p) => ({ ...p, limitKmh: towLimit(p) })),
  });

  const yard = route.stations[route.stations.length - 1];
  const place = (s: number, index: number, name: string, nameMl: string, code: string): StationData => {
    const p = spline.sampleAt(s);
    return { ...yard, index, name, nameMl, code, s, x: p.x, y: p.y, z: p.z, tx: p.tx, tz: p.tz, schedSec: 0, isYard: true };
  };
  const common = { scope: 'rescue' as const, pinkC: null, north: true, keepOut: KEEP_OUT };
  const startS = mirror(route.throatS);
  const contactS = mirror(touchS);
  return {
    out: {
      ...common, spline: outSpline, blueS: (s) => route.worldS(mirror(s)),
      stations: [
        { ...place(route.throatS, 0, yard.name, yard.nameMl, yard.code), s: startS },
        { ...place(touchS, 1, 'Failed train', 'കേടായ ട്രെയിൻ', 'FAIL'), s: contactS },
      ],
    },
    tow: {
      ...common, spline: towSpline, blueS: route.worldS, tow: { lengthM: 2 * L + COUPLED_GAP_M, share: 0.5 },
      stations: [
        place(touchS + L, 0, 'Failed train', 'കേടായ ട്രെയിൻ', 'FAIL'),
        { ...yard, index: 1, schedSec: 0 },
      ],
    },
    startS, findS: mirror(touchS + FIND_M), contactS, towS: touchS + L, stopS: route.stopS, mirror,
  };
}

/** Nose of the failed train, in the direction of the yard, for the rescue train's place on its trip. */
export const failedNoseS = (trip: Trip, s: number): number =>
  trip.tow ? s - L - COUPLED_GAP_M : FAILED_NOSE_S;

