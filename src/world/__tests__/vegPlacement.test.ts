// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { buildCorridorFootprints, type CorridorFootprintSources } from '../footprints';
import {
  CROWN_R, ChunkFrame, KIND, KINDS, PALM_COMPANY_M, TUFT_STRIDE, planGrassTile, planPlants, type PlacementSource, type Plant,
} from '../vegPlacement';

const load = <T,>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;
const spline = new TrackSpline(load<TrackData>('track_blue_line.json'));
const footprints = buildCorridorFootprints({
  osm: load<NonNullable<CorridorFootprintSources['osm']>>('osm_corridor.json'),
  msBuildings: load<{ buildings: Array<[number, number, number, number, number[]]> }>('ms_buildings.json').buildings,
  spline,
});
const meta = load<{ bounds: Record<string, number>; worldcover: { cols: number; rows: number } }>('geo_meta.json');
const wc = readFileSync('public/data/worldcover_kochi.bin');
const sampleLandCover = (x: number, z: number): number => {
  const { xMin, xMax, zMin, zMax } = meta.bounds;
  const { cols, rows } = meta.worldcover;
  const cx = Math.max(0, Math.min(cols - 1, Math.round(((x - xMin) / (xMax - xMin)) * (cols - 1))));
  const cy = Math.max(0, Math.min(rows - 1, Math.round(((z - zMin) / (zMax - zMin)) * (rows - 1))));
  return wc[cy * cols + cx];
};
const src: PlacementSource = { spline, sampleLandCover, isBlocked: footprints.isBlocked, seed: 1 };

function plan(from: number, to: number): { plants: Plant[]; slowestMs: number; totalMs: number } {
  const t0 = performance.now();
  const job = planPlants(src, new ChunkFrame(spline, from, to));
  let slowestMs = 0;
  for (;;) {
    const a = performance.now();
    const r = job.next();
    slowestMs = Math.max(slowestMs, performance.now() - a);
    if (r.done) return { plants: r.value, slowestMs, totalMs: performance.now() - t0 };
  }
}

describe('vegetation placement on the real corridor', () => {
  const starts = [1500, 3500, 5000, 18500];
  const chunks = starts.map((s) => plan(s, s + 500));

  it('keeps every crown clear of buildings, roads and water', () => {
    for (const { plants } of chunks) {
      for (const p of plants) {
        expect(footprints.isBlocked(p.x, p.z, CROWN_R[KINDS[p.kind]] * p.scale), KINDS[p.kind]).toBe(false);
      }
    }
  });

  it('never leaves a coconut palm on its own', () => {
    for (const { plants } of chunks) {
      const trees = plants.filter((p) => p.kind <= KIND.areca);
      for (const p of trees.filter((t) => t.kind === KIND.coconut)) {
        expect(trees.some((q) => q !== p && Math.hypot(p.x - q.x, p.z - q.z) < PALM_COMPANY_M)).toBe(true);
      }
    }
  });

  it('mixes at least five tree types, denser in the north than in the city', () => {
    const kinds = new Set(chunks.flatMap((c) => c.plants.map((p) => p.kind)));
    expect([...kinds].filter((k) => k <= KIND.areca).length).toBeGreaterThanOrEqual(5);
    const count = chunks.map((c) => c.plants.filter((p) => p.kind <= KIND.areca).length);
    if (process.env.VEG_VERBOSE) {
      chunks.forEach((c, i) => {
        const n = KINDS.map((k, id) => `${k}:${c.plants.filter((p) => p.kind === id).length}`).join(' ');
        console.log(`${starts[i]} m  ${c.totalMs.toFixed(1)} ms, slowest step ${c.slowestMs.toFixed(2)} ms  ${n}`);
      });
    }
    expect(count[1]).toBeGreaterThan(60);
    expect(Math.max(count[0], count[1], count[2])).toBeGreaterThan(count[3]);
  });

  it('is repeatable and gives each plant to one chunk only', () => {
    expect(plan(3500, 4000).plants).toEqual(chunks[1].plants);
    const next = new Set(plan(4000, 4500).plants.map((p) => `${p.x},${p.z}`));
    expect(chunks[1].plants.some((p) => next.has(`${p.x},${p.z}`))).toBe(false);
  });

  it('keeps grass off everything solid, ordered by rank', () => {
    let tufts = 0;
    for (let k = 0; k < 60; k++) {
      const pose = spline.sampleAt(3500 + k * 9);
      const side = (k % 2 ? 1 : -1) * (18 + (k * 13) % 60);
      const t = planGrassTile(src, Math.floor((pose.x + pose.rx * side) / 16), Math.floor((pose.z + pose.rz * side) / 16), 0);
      for (let o = 0; o < t.length; o += TUFT_STRIDE) {
        expect(footprints.isBlocked(t[o], t[o + 1], 0.4)).toBe(false);
        if (o > 0) expect(t[o + 4]).toBeGreaterThan(t[o - TUFT_STRIDE + 4]);
        tufts++;
      }
    }
    expect(tufts).toBeGreaterThan(5000);
  });
});
