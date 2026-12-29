// SPDX-License-Identifier: GPL-3.0-or-later
//
// The two runs of the rescue: out of Muttom Yard against the usual direction, past two stations, to a
// train that has failed at Cochin University (CUSAT), and back into the yard with that train behind.
// Both follow the track that ordinary trains take towards Aluva and into the yard.
import { platformEnds, starterSignalS } from './berth';
import { TRAIN_CONSTANTS } from './physics';
import { TrackSpline, reverseTrack } from './spline';
import type { Trip } from './trips';
import { CROSSOVER_KMH, type YardRoute } from './yardRoute';
import type { StationData, TrackSample } from '../types';

const L = TRAIN_CONSTANTS.lengthM;
/** Between the ends of two coupled trains: each coupler reaches 0.69 m past the train's nominal end. */
export const COUPLED_GAP_M = 1.36;
/** The station where the train has failed: the route has to start from it. */
export const FAILED_AT = 'CCUV';
export const RESCUE_LIMITS = { main: 80, platform: 50, find: 10, touch: 5, towMain: 50, towPlatform: 35, towSpur: 25, towRamp: 15, towRoof: 10 };
/** Where the last, slow stretch towards the failed train begins, and where it gets slower still. */
export const FIND_M = 250;
const TOUCH_M = 40;
/** Both tracks of the Blue Line are closed to other trains here. */
const KEEP_OUT = { from: 4300, to: 8900 };

/** A signal the rescue has to obey, at a place on the way out or on the way back. */
export interface RescueSignal {
  id: string;
  s: number;
  name: string;
}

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
  /** Nose of the failed train where it stands, on the way back. */
  failedS: number;
  signals: { out: RescueSignal[]; tow: RescueSignal[] };
  /** A place on the way back for one on the way out. */
  mirror: (s: number) => number;
}

/** `route` is the way into the yard from Cochin University, `stations` those of the Blue Line. */
export function buildRescueTrack(route: YardRoute, stations: StationData[]): RescueTrack {
  const { track, spline } = route;
  const total = spline.totalLengthM;
  const mirror = (s: number): number => total - s;
  /** Nose of the rescue train at the touch, in the direction of the yard. */
  const failedS = route.stations[0].s;
  const touchS = failedS + COUPLED_GAP_M;
  /** The place on the way back beside a place on the Blue Line. */
  const beside = (fwdS: number): number => track.samples.find((p) => route.worldS(p.s) <= fwdS)!.s;
  const passed = ['KLMT', 'MUTT'].map((code) => stations.find((st) => st.code === code)!);
  const platforms = passed.map((st) => {
    const { from, to } = platformEnds(st);
    return [beside(to), beside(from)] as const;
  });
  const atPlatform = (s: number): boolean => platforms.some(([a, b]) => s > a && s < b);

  // Leaving the yard, the crossover before Muttom counts until the last coach is off its far end
  const onCrossover = (s: number): boolean => s < route.turnoutS && s > route.crossoverFromS - L;
  const outLimit = (p: TrackSample): number =>
    p.s < touchS + TOUCH_M ? RESCUE_LIMITS.touch
    : p.s < touchS + FIND_M ? RESCUE_LIMITS.find
    : p.s < route.turnoutS ? Math.min(p.limitKmh, onCrossover(p.s) ? CROSSOVER_KMH : atPlatform(p.s) ? RESCUE_LIMITS.platform : RESCUE_LIMITS.main)
    : p.limitKmh;
  const towLimit = (p: TrackSample): number =>
    p.s < route.turnoutS ? Math.min(p.limitKmh, atPlatform(p.s) ? RESCUE_LIMITS.towPlatform : RESCUE_LIMITS.towMain)
    : p.s < route.rampTopS - 20 ? RESCUE_LIMITS.towSpur : p.s < route.canopyS ? RESCUE_LIMITS.towRamp : RESCUE_LIMITS.towRoof;

  const outSpline = new TrackSpline(
    reverseTrack({ ...track, samples: track.samples.map((p) => ({ ...p, limitKmh: outLimit(p) })) }, 'Muttom Yard → failed train')
  );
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
    startS, findS: mirror(touchS + FIND_M), contactS, towS: touchS + L, stopS: route.stopS, failedS, mirror,
    signals: {
      out: [
        // Facing the wrong way for ordinary trains: these three stand there for the rescue alone
        { id: 'RS1', s: startS + 9, name: 'the yard' },
        { id: 'RS2', s: mirror(route.turnoutS + 60), name: 'the main line' },
        { id: 'RS3', s: mirror(platforms[0][1] + 40), name: 'Kalamassery Town' },
      ],
      tow: [
        { id: 'KLMT', s: beside(starterSignalS(passed[0], true)), name: 'Kalamassery Town' },
        { id: 'MUTT', s: beside(starterSignalS(passed[1], true)), name: 'Muttom' },
        { id: 'MY1', s: route.rampFootS - 15, name: 'the ramp' },
        { id: 'MY2', s: route.throatS - 22, name: 'the yard' },
      ],
    },
  };
}

/** Nose of the failed train, in the direction of the yard, for the rescue train's place on its trip. */
export const failedNoseS = (track: RescueTrack, trip: Trip, s: number): number =>
  trip.tow ? s - L - COUPLED_GAP_M : track.failedS;

