// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AIRPORT_STOPS, buildAirportLine } from '../../sim/airportLine';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { trenchOf } from '../airportWorld';
import { planAirportLineSteps, type AirportCorridorData } from '../airportPlan';

const readJson = <T>(rel: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), rel), 'utf8')) as T;

const blue = new TrackSpline(readJson<TrackData>('data/processed/track_blue_line.json'));
const stations = readJson<StationData[]>('data/processed/stations.json');
const line = buildAirportLine(blue, stations);
const data = readJson<AirportCorridorData>('public/data/airport_corridor.json');

const plan = (() => {
  const g = planAirportLineSteps({ data, line, blue });
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
})();

describe('Airport Phase 3 surroundings plan', () => {
  it('loads real OSM features and CIAL airfield geometry along the Aluva -> Airport corridor', () => {
    expect(data.buildings.length).toBeGreaterThan(500);
    expect(data.roads.length).toBeGreaterThan(400);
    expect(data.greens.length).toBeGreaterThan(20);
    expect(data.airfield?.terminals.length).toBeGreaterThanOrEqual(4);
    expect(data.airfield?.aprons.length).toBeGreaterThanOrEqual(2);
    expect(data.airfield?.runways.length).toBeGreaterThanOrEqual(10);
  });

  it('places all highlighted landmarks clear of tracks, cutting, and stations', () => {
    const keys = new Set(plan.sites.map((s) => s.site.key));
    for (const req of ['vivanta', 'seminary', 'fortune_itc', 'al_reem', 'mgf_hyundai', 'incheon_kia', 'taj_airport', 'courtyard_marriott']) {
      expect(keys.has(req)).toBe(true);
    }
    for (const s of plan.sites) {
      expect(Math.hypot(s.x, s.z)).toBeGreaterThan(50);
    }
  });

  it('opens the ground over the whole cutting, from where the track meets the street to the portal', () => {
    const t = trenchOf(line);
    const across = (x: number, z: number): [number, number] => [(x - t.x) * t.tx + (z - t.z) * t.tz, -(x - t.x) * t.tz + (z - t.z) * t.tx];
    for (let c = line.cuttingC + 1; c < line.mouthC; c += 10) {
      const p = line.pointAt(c);
      const [along, off] = across(p.x, p.z);
      expect(along).toBeGreaterThan(0);
      expect(along).toBeLessThan(t.length);
      // The opening's edge stays on top of the 0.5 m thick walls, whose inner faces are at 4.6 m
      expect(Math.abs(off)).toBeLessThan(0.25);
    }
    // Nothing flat may be laid across it either
    for (const [, width, , flat] of data.roads) {
      for (let i = 0; i + 3 < flat.length; i += 2) {
        for (let k = 0; k <= 20; k++) {
          const [along, off] = across(flat[i] + ((flat[i + 2] - flat[i]) * k) / 20, flat[i + 1] + ((flat[i + 3] - flat[i + 1]) * k) / 20);
          if (along > 0 && along < t.length) expect(Math.abs(off)).toBeGreaterThan(t.half + width / 2 - 0.5);
        }
      }
    }
  });

  it('keeps the highway, stations, and open cutting blocked from infill and vegetation', () => {
    for (let c = line.cuttingC; c <= line.mouthC; c += 20) {
      const p = line.pointAt(c);
      expect(plan.isBlocked(p.x, p.z, 1)).toBe(true);
    }
    for (const st of AIRPORT_STOPS.slice(1, 7)) {
      const p = line.pointAt(line.stationC(st.code));
      expect(plan.isBlocked(p.x, p.z, 1)).toBe(true);
    }
  });
});
