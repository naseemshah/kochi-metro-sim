// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAirportLine } from '../../sim/airportLine';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { DEAD_END_M } from '../aluva';
import { COLUMN_R, PLAIN_ROAD_FROM_C, planAirportPiers } from '../airportPiers';
import { BRIDGE_ENDS, BRIDGE_HALF, CARRIAGEWAY_HALF, DECK_Y, buildNorthRoad, type NorthData, type Side } from '../northRoad';

const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')) as T;
const blue = new TrackSpline(read<TrackData>('track_blue_line.json'));
const line = buildAirportLine(blue, read<StationData[]>('stations.json'));
const road = buildNorthRoad(blue, read<NorthData>('aluva_north.json'));
const startC = line.joinC + DEAD_END_M;
const all = planAirportPiers(line, road, startC);
const piers = all.filter((p) => p.c <= PLAIN_ROAD_FROM_C);
const o = road.line.sampleAt(0);

/** Distance along the highway, and from the middle of one of its roads. */
function onRoad(c: number, r: number, side: Side): { a: number; off: number } {
  const p = line.pointAt(c, r);
  const a = (p.x - o.x) * o.rz - (p.z - o.z) * o.rx;
  const q = road.carriageway(side).sampleAt(a);
  return { a, off: Math.abs((p.x - q.x) * q.rx + (p.z - q.z) * q.rz) };
}

describe('columns of the airport line past Aluva', () => {
  it('stand off the bridges, their arches and their footways', () => {
    let near = 0;
    for (const p of piers) {
      for (const r of p.legs) {
        for (const side of ['south', 'north'] as const) {
          const { a, off } = onRoad(p.c, r, side);
          if (a < BRIDGE_ENDS[side][0] - 4 || a > BRIDGE_ENDS[side][1] + 4) continue;
          near++;
          expect(off - COLUMN_R, `${side} bridge, column at ${p.c}`).toBeGreaterThan(BRIDGE_HALF[side] + 0.4);
        }
      }
    }
    expect(near).toBeGreaterThan(8);
  });

  it('stand off the road', () => {
    for (const p of piers) {
      for (const r of p.legs) {
        // The median is as narrow as a column just before the drawn highway ends
        for (const side of ['south', 'north'] as const) {
          expect(onRoad(p.c, r, side).off - COLUMN_R, `${side} road, column at ${p.c}`).toBeGreaterThan(CARRIAGEWAY_HALF - 0.25);
        }
      }
    }
  });

  it('carry their beams well above the arches', () => {
    const archTop = DECK_Y + 9.4 + 0.625;
    const [from, to] = BRIDGE_ENDS.south;
    const frames = piers.filter((p) => p.beam && p.legs.some((r) => onRoad(p.c, r, 'south').a > from - 4 && onRoad(p.c, r, 'south').a < to + 4));
    expect(frames.length).toBeGreaterThan(0);
    for (const p of frames) {
      expect(p.legs).toHaveLength(2);
      expect(line.railAt(p.c) + p.beam!.bottom - archTop).toBeGreaterThan(2.5);
    }
  });

  it('leave no gap that the girders could not span', () => {
    for (let i = 1; i < all.length; i++) {
      const span = all[i].c - all[i - 1].c;
      expect(span).toBeGreaterThan(18);
      expect(span).toBeLessThan(31);
    }
  });
});
