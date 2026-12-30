// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { approachFlightAt } from '../approachPlanes';

describe('Phase 3 approach flight schedule', () => {
  it('leaves a three-minute interval between arrivals and does not overlap approaches', () => {
    expect(approachFlightAt(0)).toEqual({ aircraftIndex: 0, flightElapsedSec: 0 });
    expect(approachFlightAt(131.24)?.aircraftIndex).toBe(0);
    expect(approachFlightAt(131.25)).toBeNull();
    expect(approachFlightAt(179.99)).toBeNull();
    expect(approachFlightAt(180)).toEqual({ aircraftIndex: 1, flightElapsedSec: 0 });
  });

  it('cycles aircraft through the fleet without placing them on approach together', () => {
    expect(approachFlightAt(720)?.aircraftIndex).toBe(4);
    expect(approachFlightAt(900)?.aircraftIndex).toBe(0);
    expect(approachFlightAt(-1)).toBeNull();
    expect(approachFlightAt(Number.NaN)).toBeNull();
  });
});
