import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import { buildPlanPath, yardTrackPoints } from '../../sim/yardRoute';
import type { YardTrackName } from '../../sim/yardOsm';
import type { TrackData } from '../../types';
import {
  TrackProximityIndex,
  clippedBallastProfile,
  clippedPlinthProfile,
  evaluateMergedRail,
  hermiteBlendLine,
  lineTangent,
  snapPointToLine,
  splitActiveRuns,
  trimmedSleeperSpan,
} from '../trackMerge';
import type { Line } from '../yardGeometry';

const straightLine = (name: string, x0: number, z0: number, tx: number, tz: number, len: number): Line => {
  const l = Math.hypot(tx, tz) || 1;
  const ux = tx / l;
  const uz = tz / l;
  const rx = -uz;
  const rz = ux;
  const yaw = Math.atan2(ux, uz);
  return {
    name,
    lengthM: len,
    at: (d) => ({ x: x0 + ux * d, y: 0, z: z0 + uz * d, rx, rz, yaw }),
  };
};

describe('trackMerge helpers', () => {
  it('snaps and Hermite-blends a diverging branch tangentially onto a parent track', () => {
    const parent = straightLine('parent', 0, 0, 0, 1, 100);
    // Branch starts 0.8 m off-axis at a 15-degree angle
    const ang = (15 * Math.PI) / 180;
    const raw = straightLine('branch', 0.8, 20, Math.sin(ang), Math.cos(ang), 60);
    const snap = snapPointToLine(parent, 0, 20);
    expect(snap.dist).toBeCloseTo(0, 4);
    const blended = hermiteBlendLine(raw, {
      start: { x: snap.x, y: snap.y, z: snap.z, tx: snap.tx, tz: snap.tz },
      leadM: 22,
    });
    const p0 = blended.at(0);
    const t0 = lineTangent(p0);
    expect(Math.hypot(p0.x - snap.x, p0.z - snap.z)).toBeLessThan(1e-5);
    expect(t0.tx * snap.tx + t0.tz * snap.tz).toBeCloseTo(1, 6);
    // Matches base branch seamlessly after the 22 m lead
    const pEnd = blended.at(25);
    const rEnd = raw.at(25);
    expect(Math.hypot(pEnd.x - rEnd.x, pEnd.z - rEnd.z)).toBeLessThan(1e-5);
  });

  it('clips concrete plinths flush without overlap and omits them when superimposed', () => {
    expect(clippedPlinthProfile(0, 0.02)).toBeNull();
    const right = clippedPlinthProfile(0.75, 0.20)!;
    // Left bottom edge at 0.75 + (0.34 - 0.20) = 0.89; right bottom edge at 0.75 + 0.34 = 1.09
    expect(right[3][0]).toBeCloseTo(0.75 + 0.14, 4);
    expect(right[2][0]).toBeCloseTo(0.75 + 0.34, 4);
    const left = clippedPlinthProfile(-0.75, -0.25)!;
    expect(left[2][0]).toBeCloseTo(-0.75 - 0.09, 4);
    expect(left[3][0]).toBeCloseTo(-0.75 - 0.34, 4);
    const full = clippedPlinthProfile(0.75, 0.80)!;
    expect(full[2][0] - full[3][0]).toBeCloseTo(0.68, 4);
  });

  it('hides superimposed rails, tapers switch blades, and preserves crossing frogs', () => {
    expect(evaluateMergedRail(0.01, 0.01, 0.05).keep).toBe(false);
    const blade = evaluateMergedRail(0.06, 0.06, 0.05);
    expect(blade.keep).toBe(true);
    expect(blade.widthScale).toBeGreaterThan(0.2);
    expect(blade.widthScale).toBeLessThan(0.8);
    expect(blade.shiftR).toBeGreaterThan(0);
    const frog = evaluateMergedRail(0.02, 0.02, 0.35);
    expect(frog.keep).toBe(true);
    expect(frog.widthScale).toBe(1);
    expect(frog.yOffset).toBeLessThan(0);
  });

  it('trims sleepers and ballast cleanly at turnouts and crossings', () => {
    expect(trimmedSleeperSpan(0.2, 0.05)).toBeNull();
    const extRight = trimmedSleeperSpan(1.0, 0.05)!;
    expect(extRight[0]).toBeCloseTo(0.2, 4);
    expect(extRight[1]).toBeCloseTo(1.2, 4);
    expect(trimmedSleeperSpan(1.0, 0.4)).toBeNull();
    expect(trimmedSleeperSpan(3.0, 0.05)).toEqual([-1.2, 1.2]);

    expect(clippedBallastProfile(0.2, 0.05, 1.6, 2.3, -0.1, -0.51)).toBeNull();
    const bal = clippedBallastProfile(1.8, 0.05, 1.6, 2.3, -0.1, -0.51)!;
    expect(bal[1][0]).toBeGreaterThan(-1.6);
    expect(bal[2][0]).toBeCloseTo(1.6, 4);
  });

  it('refines active run boundaries with splitActiveRuns and queries TrackProximityIndex', () => {
    const runs = splitActiveRuns([0, 5, 10, 15, 20], (s) => s >= 6.5 && s <= 13.5);
    expect(runs).toHaveLength(1);
    expect(runs[0][0]).toBeCloseTo(6.5, 1);
    expect(runs[0][runs[0].length - 1]).toBeCloseTo(13.5, 1);

    const idx = new TrackProximityIndex(10);
    const p = straightLine('p', 0, 0, 0, 1, 50);
    idx.addSampled(0, (d) => p.at(d), 0, 50, 2);
    const q = idx.nearestRail(1.0, 25, 1, 0, 0, 1, 0.75);
    expect(q).not.toBeNull();
    expect(q!.dist).toBeCloseTo(0.25, 3);
    expect(q!.lat).toBeCloseTo(0.25, 3);
  });

  it('keeps Muttom Yard stabling turnout nodes pinned to their parent tracks', () => {
    const checks: Array<[YardTrackName, 'start' | 'end', YardTrackName]> = [
      ['stable2', 'start', 'stable1'],
      ['stable3', 'start', 'stable1'],
      ['stable7', 'start', 'stable1'],
      ['stable4', 'start', 'stable7'],
      ['stable6', 'start', 'stable7'],
      ['stable5', 'end', 'stable4'],
    ];
    for (const [child, end, parent] of checks) {
      const pts = yardTrackPoints(child);
      const pt = end === 'start' ? pts[0] : pts[pts.length - 1];
      const pPts = yardTrackPoints(parent);
      let best = Infinity;
      for (let i = 0; i < pPts.length - 1; i++) {
        const a = pPts[i];
        const b = pPts[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(pt.x - (a.x + dx * t), pt.z - (a.z + dz * t)));
      }
      expect(best, `${child} ${end} -> ${parent}`).toBeLessThan(0.005);
    }
    // Sanity check: stable2..7 are still spread apart under the canopy
    const s1 = buildPlanPath([yardTrackPoints('stable1')]);
    const s2 = buildPlanPath([yardTrackPoints('stable2')]);
    const pEnd = s1.at(s1.lengthM - 30);
    expect(s2.nearest(pEnd.x, pEnd.z).dist).toBeGreaterThan(4.2);
    // Keep unused import check satisfied if TrackData/TrackSpline aren't needed
    const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed/track_blue_line.json'), 'utf8')) as TrackData;
    expect(new TrackSpline(raw).totalLengthM).toBeGreaterThan(25000);
  });
});
