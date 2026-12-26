// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { buildCorridorFootprints, type CorridorFootprintSources, type FootprintIndex } from '../footprints';
import {
  INFILL_KIND, INFILL_KINDS, INFILL_REACH_M, forecourtRect, infillCorners, planInfill, type InfillBuilding, type InfillSource,
} from '../infillPlan';
import { CROWN_R, ChunkFrame, KINDS, planPlants } from '../vegPlacement';

const load = <T,>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;
const spline = new TrackSpline(load<TrackData>('track_blue_line.json'));
const stations = load<StationData[]>('stations.json');
const osm = load<NonNullable<InfillSource['osm']>>('osm_corridor.json');
const msBuildings = load<{ buildings: Array<[number, number, number, number, number[]]> }>('ms_buildings.json').buildings;
const meta = load<{ bounds: Record<string, number>; worldcover: { cols: number; rows: number } }>('geo_meta.json');
const wc = readFileSync('public/data/worldcover_kochi.bin');
const sampleLandCover = (x: number, z: number): number => {
  const { xMin, xMax, zMin, zMax } = meta.bounds;
  const { cols, rows } = meta.worldcover;
  const cx = Math.max(0, Math.min(cols - 1, Math.round(((x - xMin) / (xMax - xMin)) * (cols - 1))));
  const cy = Math.max(0, Math.min(rows - 1, Math.round(((z - zMin) / (zMax - zMin)) * (rows - 1))));
  return wc[cy * cols + cx];
};
const mapped = (extra: Partial<CorridorFootprintSources> = {}): FootprintIndex =>
  buildCorridorFootprints({ osm, msBuildings, spline, ...extra });

const footprints = mapped();
const t0 = performance.now();
const all = planInfill({ spline, sampleLandCover, footprints, osm, msBuildings });
const planMs = performance.now() - t0;

type Rect = { x: number; z: number; yaw: number; w: number; d: number };
/** Tests a rectangle against the index with discs 0.5 m apart that leave no gap between them. */
function overlaps(index: FootprintIndex, b: Rect): boolean {
  const nw = Math.ceil(b.w / 0.5);
  const nd = Math.ceil(b.d / 0.5);
  const r = Math.hypot(b.w / nw, b.d / nd) / 2;
  const [fx, fz] = [Math.sin(b.yaw), Math.cos(b.yaw)];
  for (let i = 0; i < nw; i++) {
    for (let k = 0; k < nd; k++) {
      const a = ((i + 0.5) / nw - 0.5) * b.w;
      const c = ((k + 0.5) / nd - 0.5) * b.d;
      if (index.isBlocked(b.x + fz * a + fx * c, b.z - fx * a + fz * c, r)) return true;
    }
  }
  return false;
}
/** Separating-axis test. */
function intersect(a: Rect, b: Rect): boolean {
  const pa = infillCorners(a);
  const pb = infillCorners(b);
  for (const yaw of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) {
    const span = (p: number[]): [number, number] => {
      const v = [0, 2, 4, 6].map((i) => p[i] * Math.sin(yaw) + p[i + 1] * Math.cos(yaw));
      return [Math.min(...v), Math.max(...v)];
    };
    const [a0, a1] = span(pa);
    const [b0, b1] = span(pb);
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}
const isShop = (b: InfillBuilding): boolean => b.kind >= INFILL_KIND.shopRow1 && b.kind <= INFILL_KIND.showroom;
const around = (s: number, r = 250): InfillBuilding[] => {
  const p = spline.sampleAt(s);
  return all.filter((b) => Math.hypot(b.x - p.x, b.z - p.z) < r);
};

describe('infill buildings on the real corridor', () => {
  it('stands clear of mapped buildings, roads, water, the viaduct and stations', () => {
    const solid = mapped({ stations });
    const bad = all.filter((b) => overlaps(solid, b));
    expect(bad.map((b) => `${INFILL_KINDS[b.kind]} at ${b.s.toFixed(0)} m`)).toEqual([]);
  });

  it('keeps forecourts off buildings, roads and water', () => {
    const solid = mapped();
    const courts = all.filter((b) => b.forecourt > 0);
    expect(courts.length).toBeGreaterThan(200);
    expect(courts.filter((b) => overlaps(solid, forecourtRect(b))).length).toBe(0);
  });

  it('never puts two of them on the same spot', () => {
    const cells = new Map<string, InfillBuilding[]>();
    let clashes = 0;
    for (const b of all) {
      const [cx, cz] = [Math.floor(b.x / 40), Math.floor(b.z / 40)];
      for (let ix = cx - 1; ix <= cx + 1; ix++) {
        for (let iz = cz - 1; iz <= cz + 1; iz++) {
          for (const o of cells.get(`${ix},${iz}`) ?? []) {
            if (intersect(b, o) || (o.forecourt > 0 && intersect(b, forecourtRect(o)))) clashes++;
          }
        }
      }
      const k = `${cx},${cz}`;
      cells.set(k, [...(cells.get(k) ?? []), b]);
    }
    expect(clashes).toBe(0);
  });

  it('uses only town land near the line, and leaves fields and wetland open', () => {
    for (const b of all) {
      const c = infillCorners(b);
      for (let i = 0; i < 8; i += 2) expect([10, 50]).toContain(sampleLandCover(c[i], c[i + 1]));
    }
    const far = all.filter((b) => {
      let d = Infinity;
      for (let s = b.s - 60; s <= b.s + 60; s += 5) {
        const p = spline.sampleAt(s);
        d = Math.min(d, Math.hypot(b.x - p.x, b.z - p.z));
      }
      return d > INFILL_REACH_M + 12;
    });
    expect(far.length).toBe(0);
    // South-east of the line at 5000 m lies open wetland.
    const p = spline.sampleAt(5000);
    const wet = around(5000, 300).filter((b) => (b.x - p.x) * p.rx + (b.z - p.z) * p.rz < -120);
    expect(wet.length).toBe(0);
  });

  it('turns shops to the highway, with a forecourt in front', () => {
    for (const b of all.filter(isShop)) {
      const p = spline.sampleAt(b.s);
      const lateral = (b.x - p.x) * p.rx + (b.z - p.z) * p.rz;
      const facing = Math.sin(b.yaw) * p.rx + Math.cos(b.yaw) * p.rz;
      expect(facing * -Math.sign(lateral)).toBeGreaterThan(0.99);
      expect(b.forecourt).toBeGreaterThanOrEqual(3);
    }
  });

  it('fills the empty stretches and hardly touches the dense one', () => {
    const count = (s: number) => {
      const list = around(s);
      return { shops: list.filter(isShop).length, all: list.length };
    };
    if (process.env.INFILL_VERBOSE) {
      console.log(`${all.length} buildings planned in ${planMs.toFixed(0)} ms`);
      for (const s of [1500, 3500, 5000, 18700]) {
        console.log(s, INFILL_KINDS.map((k, i) => `${k}:${around(s).filter((b) => b.kind === i).length}`).join(' '));
      }
    }
    expect(count(1500).all).toBeGreaterThan(40);
    expect(count(3500).all).toBeGreaterThan(40);
    expect(count(5000).all).toBeGreaterThan(30);
    expect(count(3500).shops).toBeGreaterThan(6);
    expect(count(5000).shops).toBeGreaterThan(6);
    expect(count(3500).shops).toBeGreaterThan(count(1500).shops);
    expect(count(18700).all).toBeLessThan(25);
  });

  it('is repeatable, and does nothing without land cover', () => {
    expect(planInfill({ spline, sampleLandCover, footprints: mapped(), osm, msBuildings })).toEqual(all);
    expect(planInfill({ spline, footprints: mapped(), osm, msBuildings })).toEqual([]);
  });

  it('keeps plants out of the new buildings', () => {
    for (const from of [1500, 3500, 5000]) {
      const near = all.filter((b) => b.s > from - 100 && b.s < from + 600);
      expect(near.every((b) => footprints.isBlocked(b.x, b.z, 0))).toBe(true);
      const job = planPlants({ spline, sampleLandCover, isBlocked: footprints.isBlocked, seed: 1 }, new ChunkFrame(spline, from, from + 500));
      let r = job.next();
      while (!r.done) r = job.next();
      expect(r.value.length).toBeGreaterThan(60);
      for (const p of r.value) {
        const size = 2 * CROWN_R[KINDS[p.kind]] * p.scale * Math.SQRT1_2;
        expect(near.some((b) => intersect(b, { x: p.x, z: p.z, yaw: 0, w: size, d: size }))).toBe(false);
      }
    }
  });
});
