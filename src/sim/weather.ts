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

/** Reads a saved or linked mode. Rain by day used to be called "monsoon". */
export function parseWeather(v: unknown): WeatherMode | null {
  if (v === 'monsoon') return 'day-rain';
  return v === 'day' || v === 'night' || v === 'day-rain' || v === 'night-rain' ? v : null;
}
