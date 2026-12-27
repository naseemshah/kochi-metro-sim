// SPDX-License-Identifier: GPL-3.0-or-later
//
// Whole drives take seconds each, so they are in files of their own that run side by side.
import { expect, it } from 'vitest';
import { CorridorRules } from '../rules/corridor';
import { driveCorridor, world } from './driver';

const go = (d: Parameters<typeof driveCorridor>[1]) => driveCorridor(new CorridorRules(world.trip), d);

it('is won by a fast driver who respects the wet slopes', () => {
  const r = go({ delay: 0.35, margin: 1, brake: 0.8, power: 3, brakes: 3, feelsGrip: true, horn: true });
  expect(r.status).toBe('done');
  expect(r.protectedAt).toEqual([]);
  expect(r.result.medal).toBe('gold');
}, 20_000);

it('is lost by one who drives into every limit', () => {
  const r = go({ delay: 0.35, margin: 0, brake: 1, power: 3, brakes: 3, reckless: 12 });
  expect(r.protectedAt.length).toBeGreaterThan(8);
  expect(r.result.medal).toBeNull();
}, 20_000);
