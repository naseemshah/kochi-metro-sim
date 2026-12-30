// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Notch, TrackData } from '../../types';
import { CbtcController } from '../cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, leverNotch, stepPhysics } from '../physics';
import { TrackSpline } from '../spline';

const track = JSON.parse(readFileSync('public/data/track_blue_line.json', 'utf8')) as TrackData;
const spline = new TrackSpline(track);

function run(
  startS: number,
  kmh: number,
  sec: number,
  notch: Notch | ((t: number) => Notch),
  opts: { grade?: number; monsoon?: boolean } = {}
) {
  const st = createInitialPhysicsState(startS);
  st.speedMs = kmh / 3.6;
  const trace: Array<{ t: number; v: number; a: number; s: number }> = [];
  for (let i = 0; i < sec / FIXED_DT; i++) {
    const under = spline.profileUnderTrain(st.s, TRAIN_CONSTANTS.lengthM);
    stepPhysics(st, {
      notch: typeof notch === 'function' ? notch(i * FIXED_DT) : notch,
      grade: opts.grade ?? under.grade,
      radiusM: opts.grade === undefined ? under.radius : undefined,
      atpIntervention: false,
      monsoon: opts.monsoon ?? false,
      maxS: spline.totalLengthM,
    });
    trace.push({ t: i * FIXED_DT, v: st.speedMs * 3.6, a: st.accelMs2, s: st.s });
  }
  return { st, trace };
}

describe('Coasting', () => {
  it('always loses speed slowly and steadily, anywhere on the real line', () => {
    for (let s0 = 400; s0 < 26500; s0 += 650) {
      const { trace } = run(s0, 70, 20, 0);
      const lost = 70 - trace[trace.length - 1].v;
      expect(lost, `from ${s0} m`).toBeGreaterThan(-1.5);
      expect(lost, `from ${s0} m`).toBeLessThan(6.5);
      // No kicks: deceleration never changes by more than 0.02 m/s² inside a tenth of a second
      for (let i = 6; i < trace.length; i++) {
        expect(Math.abs(trace[i].a - trace[i - 6].a)).toBeLessThan(0.02);
      }
    }
  });

  it('eases out of power into the coast and then holds a constant drag', () => {
    const { trace } = run(1000, 50, 12, (t) => (t < 5 ? 3 : 0), { grade: 0 });
    const after = trace.filter((p) => p.t > 7);
    expect(Math.min(...after.map((p) => p.a))).toBeGreaterThan(-0.05);
    expect(Math.max(...after.map((p) => p.a))).toBeLessThan(0);
  });
});

describe('Notches', () => {
  it('give nearly the same acceleration uphill, downhill and on the level', () => {
    const gain = (grade: number) => run(1000, 20, 6, 2, { grade }).st.speedMs;
    const level = gain(0);
    expect(Math.abs(gain(0.019) - level)).toBeLessThan(0.3);
    expect(Math.abs(gain(-0.019) - level)).toBeLessThan(0.3);
  });

  it('never exceed the jerk limit, whatever the driver does', () => {
    const seq: Notch[] = [3, -3, 2, 0, -2, 3, -1, 1, -3, 0];
    const { trace } = run(1000, 40, 20, (t) => seq[Math.floor(t / 0.8) % seq.length], { grade: 0 });
    for (let i = 1; i < trace.length; i++) {
      expect(Math.abs(trace[i].a - trace[i - 1].a) / FIXED_DT).toBeLessThan(1.45);
    }
  });

  it('hold the train on a gradient and pull away without rolling back', () => {
    const { st } = run(1000, 0, 5, 0, { grade: 0.02 });
    expect(st.s).toBe(1000);
    const { trace } = run(1000, 0, 5, 1, { grade: 0.02 });
    expect(Math.min(...trace.map((p) => p.s))).toBeGreaterThanOrEqual(1000);
    expect(trace[trace.length - 1].v).toBeGreaterThan(4);
  });

  it('settle softly to a stop in service braking', () => {
    const { trace } = run(1000, 50, 40, -2, { grade: 0 });
    const stop = trace.findIndex((p) => p.v === 0);
    expect(stop).toBeGreaterThan(0);
    expect(Math.abs(trace[stop - 1].a)).toBeLessThan(0.45);
  });
});

describe('ATP', () => {
  it('warns the driver before it ever brakes for a curve', () => {
    const cbtc = new CbtcController();
    const st = createInitialPhysicsState(11400);
    st.speedMs = 78 / 3.6;
    let warnedAt = -1;
    let trippedAt = -1;
    for (let i = 0; i < 60 * 60 && trippedAt < 0; i++) {
      const cb = cbtc.update(st.s, st.speedMs, 99999, spline, false);
      if (cb.brakeSoon && warnedAt < 0) warnedAt = i;
      if (cb.interventionActive) trippedAt = i;
      const under = spline.profileUnderTrain(st.s, TRAIN_CONSTANTS.lengthM);
      stepPhysics(st, { notch: 0, ...under, atpIntervention: false, monsoon: false, maxS: spline.totalLengthM });
    }
    expect(warnedAt).toBeGreaterThan(0);
    expect(trippedAt - warnedAt).toBeGreaterThan(60 * 3);
  });
});

describe('Track spacing', () => {
  it('changes gradually, so a passing train never steps sideways', () => {
    for (let s = 1; s < spline.totalLengthM; s += 1) {
      expect(Math.abs(spline.getTrackCentreAt(s) - spline.getTrackCentreAt(s - 1))).toBeLessThan(0.006);
    }
  });
});

describe('Track data', () => {
  it('moves the train through the world exactly as fast as the speedometer says', () => {
    for (let s = 5; s < spline.totalLengthM - 5; s += 5) {
      const a = spline.sampleAt(s);
      const b = spline.sampleAt(s + 5);
      const moved = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      expect(Math.abs(moved - 5)).toBeLessThan(0.1);
    }
  });

  it('has one speed limit per curve, not a staircase', () => {
    let changes = 0;
    for (let i = 1; i < spline.samples.length; i++) {
      if (spline.samples[i].limitKmh !== spline.samples[i - 1].limitKmh) {
        changes++;
        expect(Math.max(spline.samples[i].limitKmh, spline.samples[i - 1].limitKmh)).toBe(80);
      }
    }
    expect(changes).toBeLessThan(70);
  });
});

describe('where the lever stands', () => {
  it('stays where the driver put it while the train is held at a red signal', () => {
    for (const n of [1, 2, 3] as Notch[]) expect(leverNotch(n, 0)).toBe(n);
    expect(leverNotch(0, 0)).toBe(0);
  });

  it('follows the brakes, also when the train applies them by itself', () => {
    expect(leverNotch(-2, -2)).toBe(-2);
    expect(leverNotch(3, -4)).toBe(-4);
    expect(leverNotch(0, -3)).toBe(-3);
  });
});
