// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { noseStopS, starterSignalS } from '../../sim/berth';
import { TRAIN_CONSTANTS } from '../../sim/physics';
import { scoreMissedStop } from '../../sim/scoring';
import { TrackSpline, buildReversedStations } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { DOOR_OFFSETS_M, platformZone } from '../corridor';

const load = <T,>(f: string): T => JSON.parse(readFileSync(new URL(`../../../public/data/${f}`, import.meta.url), 'utf8')) as T;
const spline = new TrackSpline(load<TrackData>('track_blue_line.json'));
const stations = load<StationData[]>('stations.json');

describe('Stopping point', () => {
  it('is the far end of all 25 platforms in both directions, with the signal just past it', () => {
    const back = buildReversedStations(stations, spline.totalLengthM);
    expect(stations).toHaveLength(25);
    stations.forEach((st, i) => {
      const z = platformZone(st, spline);
      for (const reversed of [false, true]) {
        const way = reversed ? -1 : 1;
        const end = reversed ? z.from : z.to;
        const nose = noseStopS(st, reversed);
        const gap = (end - nose) * way;
        expect(gap).toBeGreaterThan(0.5);
        expect(gap).toBeLessThan(2.5);
        // Every door, and the tail, stand at the platform
        for (const d of [...DOOR_OFFSETS_M, TRAIN_CONSTANTS.lengthM]) {
          expect(nose - way * d).toBeGreaterThan(z.from);
          expect(nose - way * d).toBeLessThan(z.to);
        }
        const signal = (starterSignalS(st, reversed) - end) * way;
        expect(signal).toBeGreaterThan(0.5);
        expect(signal).toBeLessThan(5);
      }
      expect(spline.totalLengthM - back[24 - i].s).toBeCloseTo(noseStopS(st, true), 3);
    });
  });

  it('scores a station the train ran through as nothing', () => {
    const s = scoreMissedStop(stations[3], 400);
    expect(s.missed).toBe(true);
    expect(s.totalPts).toBe(0);
  });
});
