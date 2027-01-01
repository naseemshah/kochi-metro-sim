// SPDX-License-Identifier: GPL-3.0-or-later
//
// Rain can fall by day or by night, so a weather mode answers two separate questions.
import type { WeatherMode } from '../types';

export const isNight = (w: WeatherMode): boolean => w === 'night' || w === 'night-rain';
export const isRain = (w: WeatherMode): boolean => w === 'day-rain' || w === 'night-rain';

export const weatherOf = (night: boolean, rain: boolean): WeatherMode =>
  night ? (rain ? 'night-rain' : 'night') : rain ? 'day-rain' : 'day';

/** How wet the world looks in a weather that is not on its way to another: 0 dry, 1 soaked. */
export const rainOf = (w: WeatherMode): number => (isRain(w) ? 1 : 0);

export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** A value that differs by night, on a dry day and in the rain, with every step between the last two. */
export const byWeather = (w: WeatherMode, wet: number, day: number, rain: number, night: number): number =>
  isNight(w) ? night : mix(day, rain, wet);

/** How wet a rain of 0 to 1 leaves the ground: a drizzle only half, a steady rain altogether. */
export const wetnessIn = (rain: number): number => Math.min(1, rain * 2.2);

/** Metres one sees when nothing hides the view, for a sky that closes in. */
export const CLEAR_SIGHT_M = 2200;

export interface Sky {
  /** 0 dry, 1 a cloudburst. */
  rain: number;
  /** How far one can see, metres; null for as far as ever. */
  sightM: number | null;
  /** Smoke from a fire, on a dry day: 1 brown and dark, 0 almost gone. Left out where there is none. */
  smoke?: number;
}

/**
 * A sky on its way from one to another, at `k` from 0 to 1. The rain sets in evenly, so that the first drops
 * come early. The view closes by share, slowly at both ends: the last hundred metres take as long as the
 * first thousand.
 */
export function skyBetween(from: Sky, to: Sky, k: number): Sky {
  if (k <= 0) return from;
  if (k >= 1) return to;
  const a = from.sightM ?? CLEAR_SIGHT_M;
  const b = to.sightM ?? CLEAR_SIGHT_M;
  return { rain: mix(from.rain, to.rain, k), sightM: a * (b / a) ** (k * k * (3 - 2 * k)) };
}

/** Nearer than this everything is drawn, however thick the smoke: lamps shine further than walls show. */
const LEAST_REACH_M = 160;

/**
 * How far the world has to be drawn in smoke. At twice the sight nothing is left of a wall, but where the smoke
 * is thin the sky shows above it, and a tower would still stand out against that: so it goes further there.
 */
export function reachInSmoke(sightM: number, smoke: number): number {
  return Math.max(LEAST_REACH_M, sightM * Math.max(2, 1.15 / skyShare(smoke)));
}

/** How much of the smoke lies between the eye and the sky: thin smoke lies low. */
export const skyShare = (smoke: number): number => mix(0.12, 1, smoke);

/** Reads a saved or linked mode. Rain by day used to be called "monsoon". */
export function parseWeather(v: unknown): WeatherMode | null {
  if (v === 'monsoon') return 'day-rain';
  return v === 'day' || v === 'night' || v === 'day-rain' || v === 'night-rain' ? v : null;
}
