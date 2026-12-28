// SPDX-License-Identifier: GPL-3.0-or-later
//
// Whole drives take seconds each, so they are in files of their own that run side by side.
import { expect, it } from 'vitest';
import { CorridorRules } from '../rules/corridor';
import { DRIVERS, driveCorridor, world } from './driver';

const go = (d: Parameters<typeof driveCorridor>[1]) => driveCorridor(new CorridorRules(world.trip), d);

it('gives gold to a good driver, but no silver to the same one who brakes as if the rail were dry', () => {
  const good = go({ ...DRIVERS.good, feelsGrip: true, horn: true });
  expect(good.status).toBe('done');
  expect(good.result.medal).toBe('gold');
  const dry = go({ ...DRIVERS.good, horn: true });
  expect(dry.status).toBe('done');
  expect(['bronze', null]).toContain(dry.result.medal);
}, 20_000);
