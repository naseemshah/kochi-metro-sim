// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AIRPORT_STOPS, buildAirportLine } from '../../sim/airportLine';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { COLUMN_R, planAirportPiers } from '../airportPiers';
import { planAirportLineSteps, type AirportCorridorData, type AirportPlan } from '../airportPlan';
import { ENTRANCE_M, HIGHWAY_HALF_M, HIGHWAY_ON, airportRoadHalf, airportStationHalf, leavesHighwayC } from '../airportRoad';
import { createFootprintIndex } from '../footprints';
import { Batch, buildFrontBuilding, buildFrontEdge, buildFrontThing, type FrontBatches } from '../frontageModels';
import type { FrontageData } from '../frontagePlan';
import { infillCorners, planInfill } from '../infillPlan';
import { boxCorners } from '../pinkPlan';

const load = <T,>(name: string): T => JSON.parse(readFileSync(name, 'utf8')) as T;
const blue = new TrackSpline(load<TrackData>('data/processed/track_blue_line.json'));
const line = buildAirportLine(blue, load<StationData[]>('data/processed/stations.json'));
const corridor = load<AirportCorridorData>('public/data/airport_corridor.json');
const notes = load<FrontageData>('public/data/airport_frontage.json');
const planWith = (frontage: FrontageData | null): AirportPlan => {
  const g = planAirportLineSteps({ data: corridor, line, blue, frontage });
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const plan = planWith(notes);
const front = plan.front!;

/** The Blue Line's scenery reaches this far past Aluva, and the line leaves the last street here. */
const [FROM, TO] = [770, 8480];
const points = Array.from({ length: Math.floor(line.endC) }, (_, c) => line.pointAt(c));
/** Chainage and metres to the right of the line, for a spot near chainage `c`. */
function onLine(x: number, z: number, c: number): { c: number; off: number } {
  let [best, d] = [0, Infinity];
  for (let i = Math.max(0, Math.round(c) - 160); i < Math.min(points.length, c + 160); i++) {
    const q = (points[i].x - x) ** 2 + (points[i].z - z) ** 2;
    if (q < d) [d, best] = [q, i];
  }
  const p = points[best];
  return { c: best, off: Math.sign((x - p.x) * p.rx + (z - p.z) * p.rz) * Math.sqrt(d) };
}
const hand = createFootprintIndex();
for (const b of plan.sites) hand.addPolygon(boxCorners(b));

describe('front row of the airport line', () => {
  it('covers both sides of the street from Aluva to past Kariyad without long gaps', () => {
    for (const d of ['L', 'R']) {
      const spans = [...notes.buildings, ...notes.edges, ...notes.grounds].filter((n) => n.d === d).map((n) => [n.a, n.b]).sort((p, q) => p[0] - q[0]);
      let reach = FROM;
      const gaps: string[] = [];
      const drawn = (c: number): boolean => {
        const p = line.pointAt(c);
        return [14, 24, 40, 60].some((r) => hand.isBlocked(p.x + p.rx * (d === 'L' ? -r : r), p.z + p.rz * (d === 'L' ? -r : r), 2));
      };
      for (const [a, b] of [...spans, [TO, TO]]) {
        if (a - reach > 45 && !drawn((a + reach) / 2)) gaps.push(`${d} ${Math.round(reach)}-${Math.round(a)}`);
        reach = Math.max(reach, b);
      }
      expect(gaps).toEqual([]);
    }
  });

  it('notes nothing where another line draws the street or where there is none', () => {
    for (const n of [...notes.buildings, ...notes.edges, ...notes.grounds]) expect(n.a >= FROM && n.b <= TO, `${n.a}-${n.b}`).toBe(true);
    for (const n of [...notes.trees, ...notes.things]) expect(n.s >= FROM && n.s <= TO, `${n.s}`).toBe(true);
  });

  it('finds a place for nearly every building that was noted', () => {
    expect(front.buildings.length).toBeGreaterThan(notes.buildings.length * 0.9);
  });

  it('keeps every wall off the road and the stations', () => {
    const wrong = new Set<string>();
    for (const b of front.buildings) {
      for (let i = 0; i < b.flat.length; i += 2) {
        const j = (i + 2) % b.flat.length;
        for (let t = 0; t < 1; t += 0.1) {
          const at = onLine(b.flat[i] + (b.flat[j] - b.flat[i]) * t, b.flat[i + 1] + (b.flat[j + 1] - b.flat[i + 1]) * t, b.s);
          const need = Math.max(airportRoadHalf(line, at.c, b.side), airportStationHalf(line, at.c, b.side)) - 0.7;
          if (at.off * b.side < need) wrong.add(`${b.side} ${Math.round(b.s)} ${b.look.t} by ${(need - at.off * b.side).toFixed(1)}`);
        }
      }
    }
    expect([...wrong]).toEqual([]);
  });

  it('puts nothing on side roads, the highway to the north, water, landmarks or the columns', () => {
    const solid = createFootprintIndex();
    for (const b of plan.sites) solid.addPolygon(boxCorners(b));
    for (const r of corridor.roads) solid.addPolyline(r[3], r[1] / 2);
    for (const w of corridor.waters) solid.addPolygon(w[1]);
    solid.addPolyline(HIGHWAY_ON.flat(), HIGHWAY_HALF_M);
    const legs = createFootprintIndex();
    for (const pier of planAirportPiers(line, null, 0)) {
      const p = line.pointAt(pier.c);
      for (const r of pier.legs) legs.addCircle(p.x + p.rx * r, p.z + p.rz * r, COLUMN_R);
    }
    const built = createFootprintIndex();
    for (const b of front.buildings) built.addPolygon(b.flat);
    for (const b of front.buildings) {
      for (let i = 0; i < b.flat.length; i += 2) expect(legs.isBlocked(b.flat[i], b.flat[i + 1], 0.5)).toBe(false);
      if (b.mapped) continue;
      const [x, z] = [(b.flat[0] + b.flat[4]) / 2, (b.flat[1] + b.flat[5]) / 2];
      expect(solid.isBlocked(x, z, 0.5), `${b.side} ${b.s}`).toBe(false);
    }
    for (const t of [...front.trees, ...front.things, ...front.parked]) {
      expect(solid.isBlocked(t.x, t.z, 0) || legs.isBlocked(t.x, t.z, 0.3) || built.isBlocked(t.x, t.z, 0.1)).toBe(false);
    }
    for (const e of front.edges) for (let i = 0; i < e.line.length; i += 2) expect(solid.isBlocked(e.line[i], e.line[i + 1], 0)).toBe(false);
  });

  it('lets nothing grow on the highway past Kariyad', () => {
    const open: string[] = [];
    HIGHWAY_ON.slice(1).forEach(([x1, z1], i) => {
      const [x0, z0] = HIGHWAY_ON[i];
      const l = Math.hypot(x1 - x0, z1 - z0);
      for (let t = 0; t <= 1; t += 0.25) {
        for (const r of [-HIGHWAY_HALF_M, -5, 0, 5, HIGHWAY_HALF_M]) {
          const [x, z] = [x0 + (x1 - x0) * t - ((z1 - z0) / l) * r, z0 + (z1 - z0) * t + ((x1 - x0) / l) * r];
          if (!plan.isBlocked(x, z, 0.5)) open.push(`${Math.round(x)}, ${Math.round(z)}`);
        }
      }
    });
    expect(open).toEqual([]);
  });

  it('leaves the road and the way into every station free', () => {
    const stops = AIRPORT_STOPS.slice(1).filter((st) => !st.underground).map((st) => ({ name: st.name, c: line.stationC(st.code) }));
    const check = (x: number, z: number, c: number, what: string): void => {
      const at = onLine(x, z, c);
      if (at.c < leavesHighwayC(line)) expect(Math.abs(at.off), `${what} ${at.c}`).toBeGreaterThan(HIGHWAY_HALF_M);
      for (const st of stops) {
        const along = (at.c - st.c) * Math.sign(at.off);
        const inHall = along > ENTRANCE_M[0] && along < ENTRANCE_M[1] && Math.abs(at.off) < 16;
        expect(inHall, `${what} at ${st.name}`).toBe(false);
      }
    };
    for (const e of front.edges) for (let i = 0; i < e.line.length; i += 2) check(e.line[i], e.line[i + 1], e.s + (i / 2) * 2.5, e.t);
    for (const t of [...front.things, ...front.parked]) check(t.x, t.z, t.s, 'thing');
    for (const n of front.trees) {
      let near = 0;
      for (let c = 0; c < points.length; c += 100) if (Math.hypot(points[c].x - n.x, points[c].z - n.z) < Math.hypot(points[near].x - n.x, points[near].z - n.z)) near = c;
      check(n.x, n.z, near, n.kind);
    }
  });

  it('draws no mapped building twice and invents none in the noted strip', () => {
    const own = createFootprintIndex();
    for (const b of front.buildings) own.addPolygon(b.flat);
    for (const b of plan.buildings) expect(front.takesOutline(b[3])).toBe(false);
    for (const b of planInfill(plan.infill)) {
      expect(own.isBlocked(b.x, b.z, 0), `infill at ${b.s}`).toBe(false);
      expect(front.isFront(b.x, b.z), `infill at ${b.s}`).toBe(false);
      const p = infillCorners(b);
      for (let i = 0; i < p.length; i += 2) expect(own.isBlocked(p[i], p[i + 1], 0)).toBe(false);
    }
  });

  it('gives sound geometry for everything on it', () => {
    const letters = { texture: null as never, find: () => ({ u0: 0, v0: 0, u1: 1, v1: 1, aspect: 5 }) };
    const out: FrontBatches = { mass: new Batch(), trim: new Batch(), boards: new Batch() };
    for (const b of front.buildings) buildFrontBuilding(out, b, letters);
    for (const e of front.edges) buildFrontEdge(out, e);
    for (const t of front.things) buildFrontThing(out, t);
    for (const b of [out.mass, out.trim, out.boards]) expect(b.pos.every(Number.isFinite)).toBe(true);
    expect(out.mass.pos.length).toBeGreaterThan(1000);
  });

  it('keeps the mapped and invented surroundings without the notes', () => {
    const bare = planWith(null);
    expect(bare.front).toBeNull();
    expect(bare.sites).toEqual(plan.sites);
    expect(bare.buildings.length).toBeGreaterThan(plan.buildings.length);
    expect(bare.infill.isNoted).toBeUndefined();
  });
});
