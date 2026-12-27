// SPDX-License-Identifier: GPL-3.0-or-later
//
// Whole drives take seconds each, so they are in files of their own that run side by side.
import { expect, it } from 'vitest';
import { CorridorRules } from '../rules/corridor';
import { DRIVERS, driveCorridor, world } from './driver';

const go = (d: Parameters<typeof driveCorridor>[1]) => driveCorridor(new CorridorRules(world.trip), d);

it('gives silver to a careful driver, and bronze to a novice who does not sound the horn', () => {
  const careful = go({ ...DRIVERS.careful, feelsGrip: true, horn: true });
  expect(careful.protectedAt).toEqual([]);
  expect(careful.result.medal).toBe('silver');
  const novice = go({ ...DRIVERS.novice, feelsGrip: true });
  expect(novice.protectedAt).toEqual([]);
  expect(novice.result.medal).toBe('bronze');
}, 20_000);
