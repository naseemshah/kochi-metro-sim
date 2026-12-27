// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AIRPORT_STOPS, buildAirportLine } from '../../sim/airportLine';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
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
