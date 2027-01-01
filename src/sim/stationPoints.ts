// SPDX-License-Identifier: GPL-3.0-or-later
//
// Crossovers beside stations along the Blue Line that ordinary trains run straight over, and the
// signals that protect them. OpenStreetMap maps the switches at Pathadipalam and Palarivattom.
import { platformEnds, SIGNAL_PAST_PLATFORM_M } from './berth';
import { buildCrossoverTrack } from './pinkLine';
import type { TrackSpline } from './spline';
import type { StationData } from '../types';

export interface StationPoints {
  code: string;
  /** Which end of the platforms it is at. */
  end: 'aluva' | 'thrippunithura';
  /** Forward chainages of its two switches on the map. */
  mapped: { from: number; to: number };
  /** Coming from Aluva: off the track towards Thrippunithura, or onto it. */
  how: 'leave' | 'join';
}

export const STATION_POINTS: readonly StationPoints[] = [
  { code: 'PDPM', end: 'aluva', mapped: { from: 9350.5, to: 9411.5 }, how: 'leave' },
  { code: 'PDPM', end: 'thrippunithura', mapped: { from: 9527, to: 9588 }, how: 'join' },
  { code: 'PARV', end: 'aluva', mapped: { from: 13054, to: 13129 }, how: 'leave' },
];

/** A signal ahead of points that no platform stands before. Those at a platform have its starter signal. */
export interface HomeSignal {
  s: number;
  /** For trains towards Aluva. */
  reversed: boolean;
  /** Stays at red behind a train until its tail has passed here. */
  clearS: number;
}

/** Kept between the starter signal and the nearest switch. */
const SWITCH_PAST_SIGNAL_M = 6;
/** A home signal to the first switch. */
export const HOME_TO_SWITCH_M = 20;

/**
 * Where the points lie in the game. Its platforms are longer than the real ones, so a crossover that
 * would reach into them is moved out, at its mapped length, until it is clear of the starter signal.
 */
export function placePoints(p: StationPoints, stations: readonly StationData[]): { from: number; to: number } {
  const st = stations.find((q) => q.code === p.code);
  if (!st) throw new Error(`No station ${p.code}`);
  const ends = platformEnds(st);
  const room = SIGNAL_PAST_PLATFORM_M + SWITCH_PAST_SIGNAL_M;
  const { from, to } = p.mapped;
  const move = p.end === 'aluva' ? Math.min(0, ends.from - room - to) : Math.max(0, ends.to + room - from);
  return { from: from + move, to: to + move };
}

/** The crossovers as tracks to lay, by forward chainage. */
export function layStationPoints(
  southbound: TrackSpline,
  stations: readonly StationData[]
): Array<{ from: number; to: number; path: TrackSpline }> {
  return STATION_POINTS.map((p) => {
    const { from, to } = placePoints(p, stations);
    return { from, to, path: buildCrossoverTrack(southbound, from, to, p.how) };
  });
}

export function homeSignals(stations: readonly StationData[]): HomeSignal[] {
  return STATION_POINTS.map((p) => {
    const { from, to } = placePoints(p, stations);
    return p.end === 'aluva'
      ? { s: from - HOME_TO_SWITCH_M, reversed: false, clearS: to }
      : { s: to + HOME_TO_SWITCH_M, reversed: true, clearS: from };
  });
}

/** Red from the moment the nose passes until the tail is off the points, for a train going the signal's way. */
export function homeIsRed(sig: HomeSignal, noseS: number, trainLengthM: number): boolean {
  const way = sig.reversed ? -1 : 1;
  return (noseS - sig.s) * way > 0 && (noseS - sig.clearS) * way < trainLengthM;
}
