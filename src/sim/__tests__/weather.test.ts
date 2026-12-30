// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CLEAR_SIGHT_M, byWeather, rainOf, skyBetween, wetnessIn } from '../weather';

describe('weather on its way', () => {
  it('leaves ordinary weather as it was: one value each for day, rain and night', () => {
    expect((['day', 'day-rain', 'night', 'night-rain'] as const).map((w) => byWeather(w, rainOf(w), 1, 2, 3))).toEqual([1, 2, 3, 3]);
    expect(byWeather('day-rain', 0.5, 1, 2, 3)).toBe(1.5);
  });

  it('only half wets the ground in a drizzle', () => {
    expect(wetnessIn(0)).toBe(0);
    expect(wetnessIn(0.22)).toBeCloseTo(0.48);
    expect(wetnessIn(0.5)).toBe(1);
  });

  it('starts and ends in the two skies, and closes the view from as far as ever', () => {
    const dry = { rain: 0, sightM: null };
    const drizzle = { rain: 0.22, sightM: 400 };
    expect(skyBetween(dry, drizzle, -1)).toBe(dry);
    expect(skyBetween(dry, drizzle, 2)).toBe(drizzle);
    const half = skyBetween(dry, drizzle, 0.5);
    expect(half.rain).toBeCloseTo(0.11);
    expect(half.sightM).toBeCloseTo(Math.sqrt(CLEAR_SIGHT_M * 400));
  });
});
