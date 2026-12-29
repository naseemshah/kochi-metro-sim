// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAirportLine } from '../../sim/airportLine';
import { buildPinkLine } from '../../sim/pinkLine';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { DEAD_END_M, extendedLine } from '../aluva';
import { COLUMN_R, planAirportPiers } from '../airportPiers';
import { platformZone } from '../corridor';
import { buildNorthRoad, type NorthData } from '../northRoad';
import { PINK_OVER_PIERS, columnsBesideBlue } from '../pinkViaduct';
import {
  FOUR_LANE_HALF_M, INNER_LANE_M, LANES_FROM_M, LANE_M, ROAD_CENTRE_M, TWO_LANE, TWO_LANE_HALF_M, isTwoLane, outerLaneLeft, roadHalfAt, spreadAt,
} from '../roadPlan';
import { HIGHWAY_START } from '../periyar';
import { STATION_PIER_HALF_M } from '../stations';
import { bridgeRoadLine } from '../streetscape';
import { LONG_PIER_HALF, pierSpots } from '../viaduct';

const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')) as T;
const blue = new TrackSpline(read<TrackData>('track_blue_line.json'));
const stations = read<StationData[]>('stations.json');
/** Half a bus, and how far vehicles stray from the middle of their lane. */
const VEHICLE_M = 1.25 + 0.28;
/** Half the footing of a round pier. */
const FOOTING_M = 1.7;

/** Room between the lanes beside the median, each side of the middle of the road. */
const free = (s: number): number => LANES_FROM_M + spreadAt(s);

describe('road under the viaduct', () => {
  it('fits its lanes between the median and the kerb', () => {
    expect(LANES_FROM_M + 2 * LANE_M).toBeLessThan(FOUR_LANE_HALF_M);
    expect(LANES_FROM_M + LANE_M).toBeLessThan(TWO_LANE_HALF_M);
    for (let s = 0; s < blue.totalLengthM; s += 5) {
      const lanes = outerLaneLeft(s, 1) === 0 ? 1 : 2;
      expect(roadHalfAt(s) - spreadAt(s), `kerb at ${s}`).toBeGreaterThan(INNER_LANE_M + (lanes - 1) * LANE_M + VEHICLE_M);
    }
  });

  it('changes width without a step', () => {
    for (let s = -100; s < blue.totalLengthM; s += 1) expect(Math.abs(roadHalfAt(s + 1) - roadHalfAt(s))).toBeLessThan(0.2);
  });

  it('tells each direction how far its second lane goes on', () => {
    const z = TWO_LANE[1];
    expect(outerLaneLeft(z.from - 50, 1)).toBe(50);
    expect(outerLaneLeft(z.to + 50, -1)).toBe(50);
    expect(outerLaneLeft(z.to + 50, 1)).toBe(TWO_LANE[2].from - z.to - 50);
    expect(outerLaneLeft((z.from + z.to) / 2, 1)).toBe(0);
    expect(isTwoLane(12000)).toBe(false);
  });
});

describe('metro pillars and the lanes', () => {
  const middle = (s: number): number => Math.abs(-blue.getTrackCentreAt(s) / 2 - ROAD_CENTRE_M);

  it('keeps the piers of the viaduct in the median', () => {
    const line = extendedLine(blue);
    for (const p of pierSpots(blue, stations)) {
      let half = FOOTING_M;
      if (p.kind === 'long') {
        half = LONG_PIER_HALF[p.along === undefined ? 0 : 1];
        if (p.along !== undefined) {
          const q = line.sampleAt(p.s);
          const across = Math.abs(Math.cos(p.along) * q.rx + Math.sin(p.along) * q.rz);
          half = half * across + 1.5 * Math.sqrt(1 - across * across);
        }
      }
      expect(middle(p.s) + half, `pier at ${p.s}`).toBeLessThan(free(p.s));
    }
  });

  it('keeps the piers of every station in the median', () => {
    for (const st of stations) {
      const z = platformZone(st, blue);
      // Planted cladding stands out 0.1 m
      for (let s = z.from; s <= z.to; s += 5) expect(middle(s) + STATION_PIER_HALF_M + 0.1, `${st.code} at ${s}`).toBeLessThan(free(s));
    }
  });

  it('stands the Pink Line past the kerbs of the road by JLN Stadium', () => {
    const { axis: low, out: over } = buildPinkLine(blue, stations);
    const deck = Array.from({ length: 700 }, (_, i) => {
      const s = 13500 + i;
      return { s, p: blue.sampleAt(s) };
    });
    const nearest = (x: number, z: number) => deck.reduce((a, b) => (Math.hypot(b.p.x - x, b.p.z - z) < Math.hypot(a.p.x - x, a.p.z - z) ? b : a));
    const lowAt = Array.from({ length: 700 }, (_, c) => low.spline.sampleAt(low.sAt(c)));
    let seen = 0;
    const check = (isLow: boolean, c: number): void => {
      const p = isLow ? lowAt[c] : over.spline.sampleAt(over.sAt(c));
      const { s, p: q } = nearest(p.x, p.z);
      const mid = -blue.getTrackCentreAt(s) / 2;
      const lat = (p.x - q.x) * q.rx + (p.z - q.z) * q.rz - mid;
      const columns = Math.abs(lat) >= 13.5 ? [lat] : columnsBesideBlue(lat, isLow).columns;
      for (const r of columns) {
        seen++;
        expect(Math.abs(r + mid - ROAD_CENTRE_M) - COLUMN_R, `column at ${c}`).toBeGreaterThan(roadHalfAt(s) + 0.15);
        // The low track runs below the other one here; no column passes through its girder
        if (isLow) continue;
        const [x, z] = [q.x + q.rx * (r + mid), q.z + q.rz * (r + mid)];
        expect(Math.min(...lowAt.map((o) => Math.hypot(o.x - x, o.z - z))) - COLUMN_R, `column at ${c} and the other track`).toBeGreaterThan(2.9);
      }
    };
    for (let c = 172; c < 600; c += 24) check(true, c);
    for (const c of PINK_OVER_PIERS) check(false, c);
    expect(seen).toBeGreaterThan(34);
  });

  it('keeps the piers past Aluva off the slip roads', () => {
    const road = buildNorthRoad(blue, read<NorthData>('aluva_north.json'));
    const line = buildAirportLine(blue, stations);
    const spots = planAirportPiers(line, road, line.joinC + DEAD_END_M).flatMap((p) => p.legs.map((r) => line.pointAt(p.c, r)));
    const dead = road.line.sampleAt(5 - DEAD_END_M);
    spots.push({ ...line.pointAt(line.joinC), x: dead.x + dead.rx * ROAD_CENTRE_M, z: dead.z + dead.rz * ROAD_CENTRE_M });
    for (const dir of [1, -1] as const) {
      for (const k of [0, 1]) {
        const lane = road.lane(dir, ROAD_CENTRE_M - dir * (INNER_LANE_M + LANE_M * k));
        // Two lanes only where the road is that wide, as far as the highway is drawn
        for (let a = k === 0 ? 0 : -45; a > HIGHWAY_START; a -= 1) {
          const q = lane.sampleAt(a);
          const room = Math.min(...spots.map((p) => Math.hypot(p.x - q.x, p.z - q.z))) - COLUMN_R;
          expect(room, `lane ${dir * (k + 1)} at ${a}`).toBeGreaterThan(VEHICLE_M);
        }
      }
    }
  });
});

describe('road flyover before Thrippunithura', () => {
  it('comes down beside the road under the viaduct, not on it', () => {
    for (const p of bridgeRoadLine().slice(0, 14)) {
      let off = Infinity;
      for (let s = 26950; s < 27250; s += 1) {
        const q = blue.sampleAt(s);
        const half = roadHalfAt(s);
        off = Math.min(off, Math.hypot(q.x + q.rx * ROAD_CENTRE_M - p.x, q.z + q.rz * ROAD_CENTRE_M - p.z) - half);
      }
      // Half its own width
      expect(off).toBeGreaterThan(5.6);
    }
  });
});
