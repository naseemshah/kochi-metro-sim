// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PINK_CENTRE, PINK_END_C, PINK_STOPS } from '../../sim/pinkLine';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { GeoBatch } from '../geoKit';
import { infillCorners, planInfill } from '../infillPlan';
import { addPinkFlyover } from '../pinkFlyover';
import { buildPinkGround } from '../pinkGround';
import { buildPinkLandmarks } from '../pinkLandmarks';
import { blueDistance, boxCorners, overlap, planPinkLine, type PinkCorridorData } from '../pinkPlan';
import { PINK_FLYOVER_C, PINK_LANES, PINK_ROAD, entranceSpan } from '../pinkRoad';
import { CROWN_R, ChunkFrame, KINDS, planPlants, type PlacementSource, type Plant } from '../vegPlacement';

const load = <T,>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;
const blue = new TrackSpline(load<TrackData>('track_blue_line.json'));
const meta = load<{ bounds: Record<string, number>; worldcover: { cols: number; rows: number } }>('geo_meta.json');
const wc = readFileSync('public/data/worldcover_kochi.bin');
const sampleLandCover = (x: number, z: number): number => {
  const { xMin, xMax, zMin, zMax } = meta.bounds;
  const { cols, rows } = meta.worldcover;
  const cx = Math.max(0, Math.min(cols - 1, Math.round(((x - xMin) / (xMax - xMin)) * (cols - 1))));
  const cy = Math.max(0, Math.min(rows - 1, Math.round(((z - zMin) / (zMax - zMin)) * (rows - 1))));
  return wc[cy * cols + cx];
};
const { heightAt } = buildPinkGround(blueDistance(blue));
const data = load<PinkCorridorData>('pink_corridor.json');
const plan = planPinkLine({ data, blue, heightAt, sampleLandCover });

/** Chainage and signed distance from the middle of the line, positive to the right. */
function onLine(x: number, z: number): { c: number; off: number } {
  let best = 0;
  let d = Infinity;
  for (let i = 0; i < PINK_CENTRE.length; i += 32) {
    const q = (PINK_CENTRE[i].x - x) ** 2 + (PINK_CENTRE[i].z - z) ** 2;
    if (q < d) [d, best] = [q, i];
  }
  d = Math.sqrt(d);
  // Points lie a metre apart, so one that is too far away rules out as many steps as it is too far
  for (let i = 0; i < PINK_CENTRE.length; ) {
    const q = Math.sqrt((PINK_CENTRE[i].x - x) ** 2 + (PINK_CENTRE[i].z - z) ** 2);
    if (q < d) [d, best] = [q, i];
    i += Math.max(1, Math.floor((q - d) / 1.05));
  }
  const p = PINK_CENTRE[best];
  return { c: best - 150, off: Math.sign((x - p.x) * p.rx + (z - p.z) * p.rz) * d };
}

/** Half the width that trains, girder, piers, road and stations take at a chainage; entrance halls included. */
function taken(c: number, off: number): number {
  let half = c > PINK_ROAD.from && c < PINK_ROAD.to ? PINK_ROAD.half : 5.5;
  for (const st of PINK_STOPS.slice(1)) {
    const d = c - st.c;
    if (Math.abs(d) < 48) half = Math.max(half, 11.8);
    const [from, to] = entranceSpan(st.c);
    const along = d * Math.sign(off);
    if (along > from + 1 && along < to - 2) half = Math.max(half, 17);
  }
  return half;
}

/** Points along the edges of an outline, two metres apart. */
function* edgePoints(p: readonly number[]): Generator<[number, number]> {
  for (let i = 0; i < p.length; i += 2) {
    const [ax, az, bx, bz] = [p[i], p[i + 1], p[(i + 2) % p.length], p[(i + 3) % p.length]];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) yield [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
  }
}
/** Middle of an outline, and its farthest corner from there. */
function around(p: readonly number[]): { x: number; z: number; reach: number } {
  let [x, z, reach] = [0, 0, 0];
  for (let i = 0; i < p.length; i += 2) [x, z] = [x + (p[i] * 2) / p.length, z + (p[i + 1] * 2) / p.length];
  for (let i = 0; i < p.length; i += 2) reach = Math.max(reach, Math.hypot(p[i] - x, p[i + 1] - z));
  return { x, z, reach };
}
/** The deepest that an outline reaches into the room of the line, in metres. */
function intrusion(p: readonly number[]): number {
  let worst = -Infinity;
  // Nothing needs more than 17 m on a side: an outline too far off to come that close is settled by its first corner
  const { reach } = around(p);
  const first = Math.abs(onLine(p[0], p[1]).off);
  if (first - 2 * reach > 20) return 20 + 2 * reach - first;
  for (const [x, z] of edgePoints(p)) {
    const { c, off } = onLine(x, z);
    worst = Math.max(worst, taken(c, off) - Math.abs(off));
  }
  return worst;
}

const infill = planInfill(plan.infill);
const plants: Plant[] = [];
{
  const src: PlacementSource = { spline: plan.land, sampleLandCover: plan.plantCover!, isBlocked: plan.isBlocked, seed: 5, heightAt, lush: () => 1.3 };
  for (const c of [500, 1000, 1500, 3000, 4000, 5000, 7000, 8000, 9500]) {
    const job = planPlants(src, new ChunkFrame(plan.land, c, c + 500));
    for (;;) {
      const r = job.next();
      if (!r.done) continue;
      plants.push(...r.value);
      break;
    }
  }
}

describe('surroundings of the Pink Line', () => {
  it('has a believable amount of everything', () => {
    expect(plan.buildings.length).toBeGreaterThan(1700);
    expect(infill.length).toBeGreaterThan(500);
    expect(plants.length).toBeGreaterThan(1500);
  });

  it('keeps every building out of the room of the trains, piers, stations and road', () => {
    for (const b of plan.buildings) expect(intrusion(b[3]), `way ${b[4]} at ${b[0]}`).toBeLessThan(0);
    for (const b of infill) expect(intrusion(infillCorners(b)), `infill at ${b.s}`).toBeLessThan(0);
    for (const b of plan.sites) expect(intrusion(boxCorners(b)), b.site.key).toBeLessThan(0);
  });

  it('puts no two buildings on the same ground', () => {
    const item = (name: string, p: number[]) => ({ name, p, ...around(p) });
    const sites = plan.sites.map((b) => item(b.site.key, boxCorners(b)));
    const others = [
      ...plan.buildings.map((b) => item(`way ${b[4]}`, b[3])),
      ...infill.map((b) => item(`infill at ${b.s}`, infillCorners(b))),
    ];
    sites.forEach((a, i) => {
      for (const b of [...sites.slice(i + 1), ...others]) {
        if (Math.hypot(a.x - b.x, a.z - b.z) > a.reach + b.reach) continue;
        expect(overlap(a.p, b.p), `${a.name} and ${b.name}`).toBe(false);
      }
    });
  });

  it('plants no tree in a building, on a road or in the room of the line', () => {
    for (const p of plants) {
      const r = CROWN_R[KINDS[p.kind]] * p.scale;
      expect(plan.isBlocked(p.x, p.z, r), KINDS[p.kind]).toBe(false);
      const { c, off } = onLine(p.x, p.z);
      expect(taken(c, off) - Math.abs(off) + r, `${KINDS[p.kind]} at ${c}`).toBeLessThan(0);
    }
  });

  it('stands plants and houses on the ground', () => {
    for (const p of plants.slice(0, 400)) expect(Math.abs(p.y - heightAt(p.x, p.z))).toBeLessThan(0.6);
  });

  it('leaves the ground of the Blue Line alone', () => {
    const dist = blueDistance(blue);
    for (const p of plants) {
      const d = dist(p.x, p.z);
      if (d < 400) expect(Math.abs(onLine(p.x, p.z).off), `plant ${d.toFixed(0)} m from the Blue Line`).toBeLessThan(135);
    }
    for (const b of plan.buildings) expect(dist(b[3][0], b[3][1])).toBeGreaterThan(60);
  });

  it('keeps the road under the line level across', () => {
    for (let c = PINK_ROAD.from; c < PINK_ROAD.to; c += 25) {
      const p = PINK_CENTRE[150 + c];
      const [l, r] = [-1, 1].map((s) => heightAt(p.x + p.rx * s * PINK_ROAD.half, p.z + p.rz * s * PINK_ROAD.half));
      expect(Math.abs(l - r), `at ${c}`).toBeLessThan(1.2);
    }
  });

  it('keeps traffic lanes between the piers and the kerb', () => {
    expect(PINK_LANES[0] - 1.3).toBeGreaterThan(1.9);
    expect(PINK_LANES[1] + 1.3).toBeLessThan(7.6 - 0.45);
  });
});

describe('Palarivattom flyover', () => {
  const f = plan.flyover;
  const verts = (b: GeoBatch): THREE.Vector3[] => [...b.geometries().values()].flatMap((g) => {
    const p = g.attributes.position;
    return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
  });
  const batch = new GeoBatch();
  addPinkFlyover(batch, f, heightAt);
  const all = verts(batch);

  it('crosses the line squarely near the middle of Alinchuvadu station', () => {
    const p = f.sampleAt(f.crossing);
    const { c, off } = onLine(p.x, p.z);
    expect(Math.abs(c - PINK_FLYOVER_C)).toBeLessThan(6);
    expect(Math.abs(off)).toBeLessThan(1);
    const q = PINK_CENTRE[150 + c];
    expect(Math.abs(p.rx * q.rx + p.rz * q.rz)).toBeLessThan(0.35);
  });

  it('leaves room for lorries under the station and under itself', () => {
    const ground = heightAt(PINK_CENTRE[150 + PINK_FLYOVER_C].x, PINK_CENTRE[150 + PINK_FLYOVER_C].z);
    let high = -Infinity;
    let low = Infinity;
    for (const v of all) {
      const { off } = onLine(v.x, v.z);
      if (Math.abs(off) < 13) high = Math.max(high, v.y);
      // Only the deck may be above the road, never a pier in it
      if (Math.abs(off) < PINK_ROAD.half) low = Math.min(low, v.y);
    }
    // Lowest beam of the station: 13.85 m above the street
    expect(high - ground).toBeLessThan(13.85 - 4.9);
    expect(low - ground).toBeGreaterThan(5.4);
  });

  it('passes clear of the street entrances', () => {
    const { flyover } = plan;
    const [from, to] = entranceSpan(PINK_FLYOVER_C);
    for (const side of [1, -1]) {
      for (let along = from + 2; along <= to; along += 4) {
        const p = PINK_CENTRE[Math.round(150 + PINK_FLYOVER_C + side * along)];
        for (const off of [10.9, 15.9]) {
          const [x, z] = [p.x + p.rx * side * off, p.z + p.rz * side * off];
          for (let s = 0; s <= flyover.length; s += 1) {
            const q = flyover.sampleAt(s);
            expect(Math.hypot(q.x - x, q.z - z)).toBeGreaterThan(flyover.half + 3);
          }
        }
      }
    }
  });

  it('comes down to the ground at both ends without steep ramps', () => {
    for (const s of [0, f.length]) {
      const p = f.sampleAt(s);
      expect(Math.abs(p.y - heightAt(p.x, p.z))).toBeLessThan(0.4);
    }
    for (let s = 10; s < f.length; s += 10) expect(Math.abs(f.sampleAt(s).y - f.sampleAt(s - 10).y) / 10).toBeLessThan(0.07);
  });
});

describe('landmarks as drawn', () => {
  beforeAll(() => {
    // Enough of a canvas for the signs to be laid out without a browser
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop: () => {} }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }) });
  });
  afterAll(() => void vi.unstubAllGlobals());

  it('stays out of the room of the line, boards and canopies included', () => {
    const marks = buildPinkLandmarks(plan, heightAt);
    let n = 0;
    const v = new THREE.Vector3();
    marks.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 4) {
        v.fromBufferAttribute(p, i);
        const { c, off } = onLine(v.x, v.z);
        n++;
        if (taken(c, off) + 0.3 > Math.abs(off)) expect.fail(`a landmark reaches ${off.toFixed(1)} m from the line at ${c}`);
      }
    });
    expect(n).toBeGreaterThan(4000);
    expect(PINK_END_C).toBeGreaterThan(10000);
    marks.dispose();
  });
});
