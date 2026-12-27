// SPDX-License-Identifier: GPL-3.0-or-later
//
// Rain can fall by day or by night, so a weather mode answers two separate questions.
import type { WeatherMode } from '../types';

export const isNight = (w: WeatherMode): boolean => w === 'night' || w === 'night-rain';
export const isRain = (w: WeatherMode): boolean => w === 'day-rain' || w === 'night-rain';

export const weatherOf = (night: boolean, rain: boolean): WeatherMode =>
  night ? (rain ? 'night-rain' : 'night') : rain ? 'day-rain' : 'day';

/** Reads a saved or linked mode. Rain by day used to be called "monsoon". */
export function parseWeather(v: unknown): WeatherMode | null {
  if (v === 'monsoon') return 'day-rain';
  return v === 'day' || v === 'night' || v === 'day-rain' || v === 'night-rain' ? v : null;
}
