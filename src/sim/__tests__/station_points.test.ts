// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { platformEnds, starterSignalS } from '../berth';
import { TRAIN_CONSTANTS } from '../physics';
import { TrackSpline, buildSouthboundTrackData } from '../spline';
import { HOME_TO_SWITCH_M, STATION_POINTS, homeIsRed, homeSignals, layStationPoints, placePoints } from '../stationPoints';
import type { StationData, TrackData } from '../../types';

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const data = read<TrackData>('track_blue_line.json');
const stations = read<StationData[]>('stations.json');
const surveyed = new TrackSpline(data);
const southbound = new TrackSpline(buildSouthboundTrackData(data));
const geo = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/raw/export.geojson'), 'utf8')) as {
  features: Array<{ properties: { railway?: string }; geometry: { coordinates: [number, number] } }>;
};

/** Chainages of every mapped switch within 9 m of the line. */
const switches = geo.features.filter((f) => f.properties.railway === 'switch').flatMap((f) => {
  const rad = Math.PI / 180;
  const o = data.meta.aluvaOrigin;
  const x = (f.geometry.coordinates[0] - o.lon) * rad * 6371000 * Math.cos(o.lat * rad);
  const z = -(f.geometry.coordinates[1] - o.lat) * rad * 6371000;
  let best = Infinity;
  let s = 0;
  for (const p of surveyed.samples) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best) [best, s] = [d, p.s];
  }
  return best < 9 ? [s] : [];
});

describe('Points beside stations', () => {
  it('are where the map has switches', () => {
    for (const p of STATION_POINTS) {
      for (const s of [p.mapped.from, p.mapped.to]) expect(Math.min(...switches.map((q) => Math.abs(q - s))), `${p.code} ${s}`).toBeLessThan(4);
    }
  });

  it('keep their mapped length, clear of every platform and starter signal, and near their place', () => {
    for (const p of STATION_POINTS) {
      const z = placePoints(p, stations);
      expect(z.to - z.from).toBeCloseTo(p.mapped.to - p.mapped.from, 6);
      expect(Math.abs(z.from - p.mapped.from)).toBeLessThan(60);
      for (const st of stations) {
        const e = platformEnds(st);
        expect(z.to < e.from || z.from > e.to, `${p.code} ${p.end} at ${st.code}`).toBe(true);
        for (const reversed of [false, true]) {
          const s = starterSignalS(st, reversed);
          expect(s < z.from - 5 || s > z.to + 5, `${p.code} ${p.end} signal ${st.code}`).toBe(true);
        }
      }
    }
  });

  it('run from one track to the other', () => {
    layStationPoints(southbound, stations).forEach((x, i) => {
      const right = (s: number): number => {
        const [a, b] = [southbound.sampleAt(s), x.path.sampleAt(s)];
        return (b.x - a.x) * a.rx + (b.z - a.z) * a.rz;
      };
      const gap = southbound.getTrackCentreAt(x.from);
      const [start, end] = STATION_POINTS[i].how === 'leave' ? [0, gap] : [gap, 0];
      expect(Math.abs(right(x.from) - start)).toBeLessThan(0.15);
      expect(Math.abs(right(x.to) - end)).toBeLessThan(0.15);
    });
  });
});

describe('Signals ahead of points', () => {
  const homes = homeSignals(stations);

  it('stand before the first switch a train comes to, and not at a platform', () => {
    expect(homes.map((h) => h.reversed)).toEqual([false, true, false]);
    homes.forEach((h, i) => {
      const z = placePoints(STATION_POINTS[i], stations);
      expect(h.reversed ? h.s - z.to : z.from - h.s).toBe(HOME_TO_SWITCH_M);
      for (const st of stations) {
        const e = platformEnds(st);
        expect(h.s < e.from || h.s > e.to).toBe(true);
      }
    });
  });

  it('are green ahead of a train, red until its tail is off the points, then green again', () => {
    const L = TRAIN_CONSTANTS.lengthM;
    for (const h of homes) {
      const way = h.reversed ? -1 : 1;
      expect(homeIsRed(h, h.s - way * 5, L)).toBe(false);
      expect(homeIsRed(h, h.s + way * 1, L)).toBe(true);
      expect(homeIsRed(h, h.clearS + way * (L - 1), L)).toBe(true);
      expect(homeIsRed(h, h.clearS + way * (L + 1), L)).toBe(false);
    }
  });
});
