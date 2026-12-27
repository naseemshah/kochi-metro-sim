// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { buildCorridorFootprints, createFootprintIndex, type CorridorFootprintSources } from '../footprints';

const load = <T,>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;

describe('footprint index', () => {
  it('blocks inside a polygon and within the margin of its edge', () => {
    const f = createFootprintIndex();
    f.addPolygon([0, 0, 100, 0, 100, 60, 0, 60]);
    expect(f.isBlocked(50, 30, 0)).toBe(true); // far from every edge
    expect(f.isBlocked(-3, 30, 2.9)).toBe(false);
    expect(f.isBlocked(-3, 30, 3.1)).toBe(true);
    expect(f.isBlocked(103, 64, 4.9)).toBe(false); // 5 m from the corner
    expect(f.isBlocked(103, 64, 5.1)).toBe(true);
  });

  it('leaves the notch of a concave polygon free', () => {
    const f = createFootprintIndex();
    f.addPolygon([0, 0, 40, 0, 40, 40, 30, 40, 30, 10, 10, 10, 10, 40, 0, 40]);
    expect(f.isBlocked(20, 25, 9)).toBe(false);
    expect(f.isBlocked(20, 25, 11)).toBe(true);
    expect(f.isBlocked(35, 25, 0)).toBe(true);
  });

  it('gives polylines a width and circles a radius', () => {
    const f = createFootprintIndex();
    f.addPolyline([-200, -200, 200, 200], 5);
    const off = (d: number): [number, number] => [d / Math.SQRT2, -d / Math.SQRT2];
    expect(f.isBlocked(...off(5.9), 1)).toBe(true);
    expect(f.isBlocked(...off(6.1), 1)).toBe(false);
    f.addCircle(500, -500, 12);
    expect(f.isBlocked(514, -500, 1.9)).toBe(false);
    expect(f.isBlocked(514, -500, 2.1)).toBe(true);
  });

  it('agrees with a brute-force check on the shipped map data', () => {
    const osm = load<NonNullable<CorridorFootprintSources['osm']>>('osm_corridor.json');
    const ms = load<{ buildings: Array<[number, number, number, number, number[]]> }>('ms_buildings.json').buildings;
    const spline = new TrackSpline(load<TrackData>('track_blue_line.json'));
    const f = buildCorridorFootprints({ osm, msBuildings: ms, spline });

    const segDist = (x: number, z: number, p: number[], i: number, j: number): number => {
      const dx = p[j] - p[i];
      const dz = p[j + 1] - p[i + 1];
      const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t);
    };
    const polys = [...osm.buildings.map((b) => b[3]), ...ms.map((b) => b[4]), ...osm.waters.map((w) => w[1])];
    const brute = (x: number, z: number, m: number): boolean => {
      for (const p of polys) {
        let inside = false;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          if (segDist(x, z, p, j, i) <= m + 0.5) return true;
          if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i])
            inside = !inside;
        }
        if (inside) return true;
      }
      return osm.roads.some(([, w, , p]) => {
        for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, z, p, i, i + 2) <= m + w / 2) return true;
        return false;
      });
    };

    let blocked = 0;
    for (let k = 0; k < 400; k++) {
      const pose = spline.sampleAt((k * 977) % spline.totalLengthM);
      const lateral = (k % 2 ? 1 : -1) * (30 + ((k * 37) % 170)); // clear of the arterial
      const x = pose.x + pose.rx * lateral;
      const z = pose.z + pose.rz * lateral;
      const m = (k % 5) * 1.7;
      const near = f.isBlocked(x, z, m);
      const expected = brute(x, z, m);
      if (expected) expect(near).toBe(true);
      else if (near) {
        // Only the arterial, which the brute-force check leaves out, may explain a difference.
        let d = Infinity;
        for (let s = 0; s < spline.totalLengthM; s += 5) {
          const p = spline.sampleAt(s);
          d = Math.min(d, Math.hypot(x - p.x + p.rx * 1.85, z - p.z + p.rz * 1.85));
        }
        expect(d).toBeLessThan(12.6 + m + 0.5);
      }
      if (near) blocked++;
    }
    expect(blocked).toBeGreaterThan(40);
    expect(blocked).toBeLessThan(360);

    const mid = spline.sampleAt(5000);
    expect(f.isBlocked(mid.x, mid.z, 0)).toBe(true);
  });
});
