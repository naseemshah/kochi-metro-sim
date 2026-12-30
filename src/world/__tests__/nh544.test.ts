// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { DECK_HALF, FLYOVERS, OWN_COURSE, buildHighway, onOwnCourse, portalLegs, wayHeight, wayRight } from '../nh544';
import { CARRIAGEWAY_HALF, ROAD_Y, WAY_MID_M, buildNorthRoad, type NorthData, type Side } from '../northRoad';
import type { RailwayData } from '../railway';
import { roadsBesideBridges } from '../roadBridges';
import { ROAD_CENTRE_M, ROAD_GAPS, hasRoad } from '../roadPlan';
import type { OsmCorridorData } from '../scenery';
import { GIRDER_BOTTOM } from '../trackShapes';
import { PORTAL_BEAM_H, pierSpots } from '../viaduct';

const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')) as T;
const blue = new TrackSpline(read<TrackData>('track_blue_line.json'));
const stations = read<StationData[]>('stations.json');
const osm = read<OsmCorridorData>('osm_corridor.json');
const rails = read<RailwayData>('railway.json').lines;
const highway = buildHighway(blue);
const ground = [...osm.roads.flatMap(roadsBesideBridges(blue)).flatMap(highway.onGround), ...highway.roads];
const spots = pierSpots(blue, stations);
const SIDES = ['south', 'north'] as const;
const COLUMN_R = 0.95;
/** Half a lane pair with a bus at its edge, and how far vehicles stray. */
const LANES_HALF_M = 3.7;

function toLine(f: readonly number[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < f.length; i += 2) {
    const [dx, dz] = [f[i + 2] - f[i], f[i + 3] - f[i + 1]];
    const t = Math.max(0, Math.min(1, ((x - f[i]) * dx + (z - f[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(f[i] + dx * t - x, f[i + 1] + dz * t - z));
  }
  return best;
}

describe('NH 544 between Aluva and Kalamassery', () => {
  it('leaves and joins the road round the viaduct without a step', () => {
    for (const { from, to } of OWN_COURSE) {
      for (const [s, step] of [[from, 0.01], [to, -0.01]]) {
        if (s === 0) continue;
        expect(onOwnCourse(s)).toBe(true);
        for (const side of SIDES) {
          expect(Math.abs(wayRight(side, s + step) - ROAD_CENTRE_M - (side === 'south' ? -WAY_MID_M : WAY_MID_M)), `${side} at ${s}`).toBeLessThan(0.3);
        }
      }
    }
  });

  it('goes on from the carriageways over the Periyar', () => {
    const north = buildNorthRoad(blue, read<NorthData>('aluva_north.json'));
    for (const side of SIDES) {
      const [a, b] = [north.carriageway(side).sampleAt(0), highway.way(side).sampleAt(0)];
      expect(Math.hypot(a.x - b.x, a.z - b.z), side).toBeLessThan(0.6);
    }
  });

  it('bends gently and keeps its two sides apart', () => {
    for (const { from, to } of OWN_COURSE) {
      for (let s = from; s + 10 <= to; s += 5) {
        for (const side of SIDES) expect(Math.abs(wayRight(side, s + 10) - wayRight(side, s)), `${side} at ${s}`).toBeLessThan(2.6);
        expect(wayRight('north', s) - wayRight('south', s), `at ${s}`).toBeGreaterThan(2 * CARRIAGEWAY_HALF + 1);
      }
    }
  });

  it('has no road drawn round the viaduct where it leaves it', () => {
    for (const z of OWN_COURSE.slice(1)) expect(ROAD_GAPS).toContainEqual(z);
    expect(hasRoad(500)).toBe(true);
    expect(hasRoad(1200)).toBe(false);
  });

  it('keeps every column of the metro off its lanes', () => {
    for (const p of spots) {
      if (!onOwnCourse(p.s)) continue;
      const columns = p.legs ?? [-blue.getTrackCentreAt(p.s) / 2];
      for (const r of columns) {
        for (const side of SIDES) {
          // Lanes on a flyover are above the foot of a pier, but its deck is as wide
          expect(Math.abs(r - wayRight(side, p.s)) - COLUMN_R, `${side} by the pier at ${p.s}`).toBeGreaterThan(LANES_HALF_M);
        }
      }
    }
  });

  it('stands on pairs of columns only where the southbound side passes below', () => {
    const portals = spots.filter((p) => p.kind === 'portal');
    expect(portals.length).toBeGreaterThan(20);
    for (const p of portals) {
      expect(portalLegs(p.s)).not.toBeNull();
      expect(Math.abs(wayRight('south', p.s) - ROAD_CENTRE_M)).toBeLessThan(WAY_MID_M);
      const beam = blue.sampleAt(p.s).y + GIRDER_BOTTOM - PORTAL_BEAM_H;
      expect(beam - wayHeight('south', p.s) - ROAD_Y, `beam at ${p.s}`).toBeGreaterThan(4.7);
    }
  });

  it('keeps the walls of its ramps clear of the piers', () => {
    for (const p of spots) {
      for (const f of FLYOVERS) {
        if (p.s < f.from || p.s > f.to) continue;
        for (const side of f.sides) {
          for (const r of p.legs ?? [-blue.getTrackCentreAt(p.s) / 2]) {
            if (wayHeight(side, p.s) > 0.35) expect(Math.abs(r - wayRight(side, p.s)) - COLUMN_R, `${side} at ${p.s}`).toBeGreaterThan(DECK_HALF);
          }
        }
      }
    }
  });

  it('clears the viaduct wherever a flyover comes near it', () => {
    for (const f of FLYOVERS) {
      for (const side of f.sides) {
        for (let s = f.from; s <= f.to; s += 5) {
          if (wayHeight(side, s) < 0.35) continue;
          // Beside the deck, or low enough to pass under its edge
          const beside = Math.abs(wayRight(side, s) - ROAD_CENTRE_M) - DECK_HALF - 4.6;
          if (beside <= 0) expect(blue.sampleAt(s).y + GIRDER_BOTTOM - wayHeight(side, s), `${side} at ${s}`).toBeGreaterThan(4.7);
        }
      }
    }
  });
});

describe('flyovers of NH 544', () => {
  it('climb no steeper than a road can', () => {
    for (const f of FLYOVERS) {
      for (const side of f.sides) for (let s = f.from; s < f.to; s += 2) expect(Math.abs(wayHeight(side, s + 2) - wayHeight(side, s)) / 2).toBeLessThan(0.09);
    }
  });

  it('stand clear of the streets and tracks below', () => {
    const near = rails.filter((l) => toLine(l.p, blue.sampleAt(7250).x, blue.sampleAt(7250).z) < 400);
    for (const f of FLYOVERS) {
      for (const side of f.sides) {
        for (const s of f.piers[side]) {
          expect(s).toBeGreaterThan(f.open[0]);
          expect(s).toBeLessThan(f.open[1]);
          const p = highway.way(side).sampleAt(s);
          for (const r of ground) expect(toLine(r[3], p.x, p.z) - r[1] / 2, `${side} pier at ${s} by a street`).toBeGreaterThan(0.95);
          for (const l of near) expect(toLine(l.p, p.x, p.z), `${side} pier at ${s} by a track`).toBeGreaterThan(4);
        }
      }
    }
  });

  it('leave room for trains with their wires at Kalamassery', () => {
    const f = FLYOVERS[2];
    for (const side of f.sides) {
      for (let s = f.from; s <= f.to; s += 1) {
        const p = highway.way(side as Side).sampleAt(s);
        if (Math.min(...rails.map((l) => toLine(l.p, p.x, p.z))) > DECK_HALF + 2) continue;
        expect(s).toBeGreaterThan(f.open[0]);
        expect(s).toBeLessThan(f.open[1]);
        expect(wayHeight(side, s) - f.depth, `${side} at ${s}`).toBeGreaterThan(5.9);
        expect(highway.ceiling(p.x, p.z)).toBeLessThan(wayHeight(side, s) - f.depth + 0.1);
      }
    }
  });
});

describe('mapped roads beside NH 544', () => {
  it('leaves out the highway itself, which is drawn on its own', () => {
    const ways = SIDES.flatMap((side) => Array.from({ length: 700 }, (_, i) => highway.way(side).sampleAt(700 + i * 10)));
    for (const r of osm.roads.flatMap(highway.onGround)) {
      if (r[1] < 18) continue;
      for (let i = 0; i < r[3].length; i += 2) expect(Math.min(...ways.map((w) => Math.hypot(w.x - r[3][i], w.z - r[3][i + 1])))).toBeGreaterThan(9);
    }
  });

  it('lays no road across the tracks at Kalamassery', () => {
    const c = blue.sampleAt(7250);
    const near = rails.filter((l) => toLine(l.p, c.x, c.z) < 400);
    let seen = 0;
    for (const [, , , f] of ground) {
      for (let i = 0; i + 3 < f.length; i += 2) {
        const n = Math.ceil(Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1])) || 1;
        for (let k = 0; k <= n; k++) {
          const [x, z] = [f[i] + ((f[i + 2] - f[i]) * k) / n, f[i + 1] + ((f[i + 3] - f[i + 1]) * k) / n];
          if (Math.hypot(x - c.x, z - c.z) > 300) continue;
          seen++;
          expect(Math.min(...near.map((l) => toLine(l.p, x, z))), `road at ${Math.round(x)}, ${Math.round(z)}`).toBeGreaterThan(1.5);
        }
      }
    }
    expect(seen).toBeGreaterThan(300);
  });

  it('shows both carriageways on the map', () => {
    const map = highway.withMap(osm);
    for (const s of [500, 1200, 3000, 6000, 7250]) {
      for (const side of SIDES) {
        const p = highway.way(side).sampleAt(s);
        expect(Math.min(...map.roads.map((r) => toLine(r[3], p.x, p.z))), `${side} at ${s}`).toBeLessThan(6);
      }
    }
  });
});
