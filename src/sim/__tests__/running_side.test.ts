// SPDX-License-Identifier: GPL-3.0-or-later
//
// Kochi Metro trains keep left: on every trip the other track is on the train's right.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAirportLine } from '../airportLine';
import { buildPinkLine } from '../pinkLine';
import { TrackSpline, buildNorthboundTrackData, buildReversedStations, buildSouthboundTrackData } from '../spline';
import { createTrips } from '../trips';
import { buildYardExit } from '../yardExit';
import { buildYardRoute } from '../yardRoute';
import type { StationData, TrackData } from '../../types';

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const data = read<TrackData>('track_blue_line.json');
const south = read<StationData[]>('stations.json');
const blue = new TrackSpline(data);
const southbound = new TrackSpline(buildSouthboundTrackData(data));
const northbound = new TrackSpline(buildNorthboundTrackData(data));
const yard = buildYardRoute(blue, south);
const trips = createTrips(
  southbound, northbound, south, buildReversedStations(south, blue.totalLengthM), yard,
  buildPinkLine(blue, south), buildYardExit(blue, south, yard), buildAirportLine(blue, south)
);

/** How far the nearest part of `other` lies to the right of the train at `s`. */
function rightOf(line: TrackSpline, s: number, other: TrackSpline): number {
  const p = line.sampleAt(s);
  let best = Infinity;
  let right = 0;
  for (const q of other.samples) {
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < best) [best, right] = [d, (q.x - p.x) * p.rx + (q.z - p.z) * p.rz];
  }
  return right;
}

describe('Running side', () => {
  it.each([['full', 'return'], ['pink', 'pinkReturn'], ['airport', 'airportReturn']] as const)('keeps left on %s and %s', (there, back) => {
    const [a, b] = [trips.standard(there), trips.standard(back)];
    for (const [trip, other] of [[a, b], [b, a]] as const) {
      for (const st of trip.stations) {
        const gap = rightOf(trip.spline, st.s, other.spline);
        expect(gap, `${trip.scope} ${st.code}`).toBeGreaterThan(3);
        expect(gap, `${trip.scope} ${st.code}`).toBeLessThan(6);
      }
    }
  });

  it('keeps left at Muttom on the way into the yard and out of it', () => {
    const into = trips.standard('yard');
    const out = trips.standard('yardOut');
    const muttom = (list: StationData[]): number => list.find((st) => st.code === 'MUTT')!.s;
    expect(rightOf(into.spline, muttom(into.stations), southbound)).toBeGreaterThan(3);
    expect(rightOf(out.spline, muttom(out.stations), northbound)).toBeGreaterThan(3);
  });
});
