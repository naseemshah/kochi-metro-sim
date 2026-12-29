// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PINK_CENTRE, PINK_STOPS } from '../../sim/pinkLine';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { createFootprintIndex } from '../footprints';
import { standOn } from '../frontage';
import { Batch, buildFrontBuilding, buildFrontEdge, buildFrontThing, type FrontBatches } from '../frontageModels';
import type { FrontageData } from '../frontagePlan';
import { infillCorners, planInfill } from '../infillPlan';
import { buildPinkGround } from '../pinkGround';
import { blueDistance, boxCorners, planPinkLine, type PinkCorridorData } from '../pinkPlan';
import { PINK_ROAD, entranceSpan, isPinkLand, roadClearance } from '../pinkRoad';

const load = <T,>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;
const blue = new TrackSpline(load<TrackData>('track_blue_line.json'));
const toBlue = blueDistance(blue);
const { heightAt } = buildPinkGround(toBlue);
const corridor = load<PinkCorridorData>('pink_corridor.json');
const notes = load<FrontageData>('pink_frontage.json');
const plan = planPinkLine({ data: corridor, blue, heightAt, frontage: notes });
const front = plan.front!;

/** Chainage and metres to the right of the middle of the road, for a spot near chainage `c`. */
function onLine(x: number, z: number, c: number): { c: number; off: number } {
  let [best, d] = [0, Infinity];
  for (let i = Math.max(0, Math.round(c) + 150 - 160); i < Math.min(PINK_CENTRE.length, c + 150 + 160); i++) {
    const q = (PINK_CENTRE[i].x - x) ** 2 + (PINK_CENTRE[i].z - z) ** 2;
    if (q < d) [d, best] = [q, i];
  }
  const p = PINK_CENTRE[best];
  return { c: best - 150, off: Math.sign((x - p.x) * p.rx + (z - p.z) * p.rz) * Math.sqrt(d) };
}
const hand = createFootprintIndex();
for (const b of plan.sites) hand.addPolygon(boxCorners(b));

describe('front row of the Pink Line', () => {
  it('covers both sides of the road from Palarivattom to Infopark without long gaps', () => {
    for (const d of ['L', 'R']) {
      const spans = [...notes.buildings, ...notes.edges, ...notes.grounds].filter((n) => n.d === d).map((n) => [n.a, n.b]).sort((p, q) => p[0] - q[0]);
      let reach = PINK_ROAD.from + 20;
      const gaps: string[] = [];
      const drawn = (c: number): boolean => {
        const p = PINK_CENTRE[150 + Math.round(c)];
        return [14, 24, 40, 60].some((r) => plan.sites.length && hand.isBlocked(p.x + p.rx * (d === 'L' ? -r : r), p.z + p.rz * (d === 'L' ? -r : r), 2));
      };
      for (const [a, b] of [...spans, [9660, 9660]]) {
        if (a > 9660) break;
        if (a - reach > 45 && !drawn((a + reach) / 2)) gaps.push(`${d} ${Math.round(reach)}-${Math.round(a)}`);
        reach = Math.max(reach, b);
      }
      expect(gaps).toEqual([]);
    }
  });

  it('finds a place for nearly every building that was noted', () => {
    expect(front.buildings.length).toBeGreaterThan(notes.buildings.length * 0.9);
  });

  it('keeps every wall off the road, the footpath and the stations', () => {
    const wrong = new Set<string>();
    for (const b of front.buildings) {
      for (let i = 0; i < b.flat.length; i += 2) {
        const j = (i + 2) % b.flat.length;
        for (let t = 0; t < 1; t += 0.1) {
          const at = onLine(b.flat[i] + (b.flat[j] - b.flat[i]) * t, b.flat[i + 1] + (b.flat[j + 1] - b.flat[i + 1]) * t, b.s);
          let need = PINK_ROAD.path - 0.1;
          for (const st of PINK_STOPS.slice(1)) {
            if (Math.abs(at.c - st.c) < 48) need = Math.max(need, 11.8);
            const [from, to] = entranceSpan(st.c);
            const along = (at.c - st.c) * b.side;
            if (along > from + 1 && along < to - 2) need = 17;
          }
          if (at.off * b.side < need) wrong.add(`${b.side} ${Math.round(b.s)} ${b.look.t} by ${(need - at.off * b.side).toFixed(1)}`);
        }
      }
    }
    expect([...wrong]).toEqual([]);
  });

  it('puts nothing on side roads, water, landmarks, the flyover or the ground of the Blue Line', () => {
    const solid = createFootprintIndex();
    for (const b of plan.sites) solid.addPolygon(boxCorners(b));
    for (const r of corridor.roads) solid.addPolyline(r[3], r[1] / 2);
    for (const w of corridor.waters) solid.addPolygon(w[1]);
    for (let d = 0; d < plan.flyover.length; d += 8) {
      const p = plan.flyover.sampleAt(d);
      solid.addCircle(p.x, p.z, plan.flyover.half);
    }
    const built = createFootprintIndex();
    for (const b of front.buildings) built.addPolygon(b.flat);
    for (const b of front.buildings) {
      if (b.mapped) continue;
      const [x, z] = [(b.flat[0] + b.flat[4]) / 2, (b.flat[1] + b.flat[5]) / 2];
      expect(solid.isBlocked(x, z, 0.5), `${b.side} ${b.s}`).toBe(false);
      expect(isPinkLand(x, z, toBlue(x, z))).toBe(true);
    }
    for (const t of [...front.trees, ...front.things, ...front.parked]) expect(solid.isBlocked(t.x, t.z, 0) || built.isBlocked(t.x, t.z, 0.1)).toBe(false);
    for (const e of front.edges) for (let i = 0; i < e.line.length; i += 2) expect(solid.isBlocked(e.line[i], e.line[i + 1], 0)).toBe(false);
  });

  it('leaves the way into every station free', () => {
    for (const st of PINK_STOPS.slice(1)) {
      const [from, to] = entranceSpan(st.c);
      const inHall = (x: number, z: number): boolean => {
        const at = onLine(x, z, st.c);
        const along = (at.c - st.c) * Math.sign(at.off);
        return along > from && along < to && Math.abs(at.off) > 10 && Math.abs(at.off) < 16.5;
      };
      const near = <T extends { s: number }>(list: T[]): T[] => list.filter((e) => Math.abs(e.s - st.c) < 120);
      for (const e of near(front.edges)) for (let i = 0; i < e.line.length; i += 2) expect(inHall(e.line[i], e.line[i + 1]), st.name).toBe(false);
      for (const t of [...near(front.things), ...near(front.parked)]) expect(inHall(t.x, t.z), st.name).toBe(false);
      for (const t of front.trees) if (Math.hypot(t.x - PINK_CENTRE[150 + st.c].x, t.z - PINK_CENTRE[150 + st.c].z) < 90) expect(inHall(t.x, t.z), st.name).toBe(false);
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

  it('stands everything on the slope of the street', () => {
    const letters = { texture: null as never, find: () => ({ u0: 0, v0: 0, u1: 1, v1: 1, aspect: 5 }) };
    for (const b of front.buildings) {
      const out: FrontBatches = { mass: new Batch(), trim: new Batch(), boards: new Batch() };
      buildFrontBuilding(out, b, letters);
      const { floor, low } = standOn(b.flat, b.toRoad, heightAt);
      out.mass.raise(() => floor, low);
      let foot = Infinity;
      for (let i = 1; i < out.mass.pos.length; i += 3) foot = Math.min(foot, out.mass.pos[i]);
      expect(out.mass.pos.every(Number.isFinite), `${b.look.t} ${b.s}`).toBe(true);
      expect(out.mass.foot.length).toBe(out.mass.pos.length / 3);
      for (let i = 0; i < b.flat.length; i += 2) expect(foot).toBeLessThan(heightAt(b.flat[i], b.flat[i + 1]));
      // A step up from the street at most, unless the plot itself falls away
      expect(floor - low).toBeLessThan(6);
    }
    const out: FrontBatches = { mass: new Batch(), trim: new Batch(), boards: new Batch() };
    for (const e of front.edges) buildFrontEdge(out, e);
    for (const t of front.things) buildFrontThing(out, t);
    out.mass.raise(heightAt);
    expect(out.mass.pos.every(Number.isFinite)).toBe(true);
  });

  it('keeps the walls clear of the road where the map has the outline', () => {
    for (const b of front.buildings) {
      if (!b.mapped) continue;
      for (let i = 0; i < b.flat.length; i += 2) {
        const at = onLine(b.flat[i], b.flat[i + 1], b.s);
        expect(at.off * b.side, `${b.side} ${b.s}`).toBeGreaterThan(roadClearance(at.c, b.side) - 0.7);
      }
    }
  });
});
