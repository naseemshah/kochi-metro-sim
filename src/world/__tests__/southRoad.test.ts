// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { INNER_LANE_M, MEDIAN_HALF_M, NO_ROAD, ROAD_CENTRE_M, hasRoad, isTwoLane, roadHalfAt } from '../roadPlan';
import type { RailwayData } from '../railway';
import type { OsmCorridorData } from '../scenery';
import { DECK_DEPTH_M, DETOUR, NO_MEDIAN, OVERBRIDGE, OVERBRIDGE_PIERS, buildSouthRoad, overbridge, overbridgeCeiling } from '../southRoad';
import { pierSpots } from '../viaduct';
import type { StationData } from '../../types';

const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')) as T;
const blue = new TrackSpline(read<TrackData>('track_blue_line.json'));
const osm = read<OsmCorridorData>('osm_corridor.json');
const rails = read<RailwayData>('railway.json').lines;
const south = buildSouthRoad(blue);

function toLine(f: readonly number[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < f.length; i += 2) {
    const [dx, dz] = [f[i + 2] - f[i], f[i + 3] - f[i + 1]];
    const t = Math.max(0, Math.min(1, ((x - f[i]) * dx + (z - f[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(f[i] + dx * t - x, f[i + 1] + dz * t - z));
  }
  return best;
}
const toRail = (x: number, z: number): number => Math.min(...rails.map((l) => toLine(l.p, x, z)));
/** Half the ballast of a track. */
const TRACK_M = 3;

describe('road beside Ernakulam Junction', () => {
  it('keeps the road under the metro off the railway', () => {
    for (let s = 18700; s < 19880; s += 2) {
      if (!hasRoad(s)) continue;
      const p = blue.sampleAt(s);
      expect(toRail(p.x + p.rx * ROAD_CENTRE_M, p.z + p.rz * ROAD_CENTRE_M), `road at ${s}`).toBeGreaterThan(roadHalfAt(s) + TRACK_M);
    }
  });

  it('never takes vehicles over a track except on the bridge', () => {
    let over = 0;
    for (const dir of [1, -1] as const) {
      const lane = south.lane(dir);
      for (let s = DETOUR.from; s <= DETOUR.to; s += 0.5) {
        const p = lane.sampleAt(s);
        if (toRail(p.x, p.z) > TRACK_M + 1.5) continue;
        over++;
        // Room for a locomotive with its pantograph up, 5.61 m, below the girders
        expect(p.y - DECK_DEPTH_M, `${dir} at ${s}`).toBeGreaterThan(5.9);
      }
    }
    expect(over).toBeGreaterThan(20);
  });

  it('joins the lanes of the road under the metro at both ends', () => {
    for (const dir of [1, -1] as const) {
      const lane = south.lane(dir);
      for (const s of [DETOUR.from, DETOUR.to]) {
        const p = blue.sampleAt(s);
        const right = ROAD_CENTRE_M - dir * INNER_LANE_M;
        const q = lane.sampleAt(s);
        // The far end is a sample or two short of the last metre
        expect(Math.hypot(p.x + p.rx * right - q.x, p.z + p.rz * right - q.z), `${dir} at ${s}`).toBeLessThan(4);
        expect(Math.abs((q.x - p.x) * p.rx + (q.z - p.z) * p.rz - right)).toBeLessThan(0.25);
      }
      // One lane each way all along, as the traffic expects of it
      for (let s = DETOUR.from; s <= DETOUR.to; s += 10) expect(isTwoLane(s)).toBe(true);
    }
  });

  it('runs without a jump, but for the change of street far from the metro', () => {
    for (const dir of [1, -1] as const) {
      const lane = south.lane(dir);
      let last = lane.sampleAt(DETOUR.from);
      for (let s = DETOUR.from + 1; s <= DETOUR.to; s += 1) {
        const p = lane.sampleAt(s);
        const changes = s - 1 < south.changeS && s >= south.changeS;
        if (changes) for (const q of [last, p]) {
          let off = Infinity;
          for (let m = 18800; m < 20000; m += 5) off = Math.min(off, Math.hypot(blue.sampleAt(m).x - q.x, blue.sampleAt(m).z - q.z));
          expect(off).toBeGreaterThan(180);
        } else {
          expect(Math.hypot(p.x - last.x, p.z - last.z), `${dir} at ${s}`).toBeLessThan(1.6);
          expect(Math.abs(p.y - last.y)).toBeLessThan(0.12);
        }
        last = p;
      }
    }
  });

  it('passes between the piers of the metro', () => {
    const piers = pierSpots(blue, read<StationData[]>('stations.json')).filter((p) => p.s > 19000 && p.s < 19900).map((p) => blue.sampleAt(p.s));
    for (const dir of [1, -1] as const) {
      for (let s = DETOUR.from; s <= DETOUR.to; s += 0.5) {
        const q = south.lane(dir).sampleAt(s);
        const room = Math.min(...piers.map((p) => Math.hypot(p.x + p.rx * ROAD_CENTRE_M - q.x, p.z + p.rz * ROAD_CENTRE_M - q.z)));
        // Half a pier's shaft and half a bus
        expect(room, `${dir} at ${s}`).toBeGreaterThan(1 + 1.25 + 0.25);
      }
    }
  });

  it('ends the median before vehicles cross it', () => {
    const ways = ([1, -1] as const).flatMap((dir) => {
      const lane = south.lane(dir);
      return Array.from({ length: DETOUR.to - DETOUR.from + 1 }, (_, i) => lane.sampleAt(DETOUR.from + i));
    });
    for (let m = 19000; m < 19950; m += 2) {
      if (m > NO_MEDIAN.from && m < NO_MEDIAN.to) continue;
      const p = blue.sampleAt(m);
      const [x, z] = [p.x + p.rx * ROAD_CENTRE_M, p.z + p.rz * ROAD_CENTRE_M];
      expect(Math.min(...ways.map((q) => Math.hypot(q.x - x, q.z - z))), `median at ${m}`).toBeGreaterThan(MEDIAN_HALF_M + 1.25);
    }
  });

  it('stands its own piers beside the tracks and the streets below', () => {
    const [cut] = osm.roads.filter((r) => south.onGround(r).length === 2);
    expect(cut).toBeDefined();
    for (const d of OVERBRIDGE_PIERS) {
      const p = overbridge.sampleAt(d);
      expect(toRail(p.x, p.z), `pier at ${d}`).toBeGreaterThan(TRACK_M + 1);
      for (const r of osm.roads) if (r !== cut) expect(toLine(r[3], p.x, p.z), `pier at ${d}`).toBeGreaterThan(r[1] / 2 + 0.7);
    }
  });

  it('leaves no road on the ground where S. A. Road is on its bridge', () => {
    for (const r of osm.roads) {
      for (const [, , , f] of south.onGround(r)) {
        for (let d = 20; d < OVERBRIDGE.length - 20; d += 4) {
          const p = overbridge.sampleAt(d);
          if (south.onGround(r).length === 2) expect(toLine(f, p.x, p.z)).toBeGreaterThan(15);
        }
      }
    }
    expect(overbridgeCeiling(-6283, 16134.8)).toBeLessThan(6.2);
    expect(overbridgeCeiling(-6283, 15900)).toBe(Infinity);
    expect(NO_ROAD.from).toBeGreaterThan(DETOUR.from);
    expect(NO_ROAD.to).toBeLessThan(DETOUR.to);
  });
});
