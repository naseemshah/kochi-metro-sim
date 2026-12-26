// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { CbtcController } from '../cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../physics';
import { TrackSpline } from '../spline';
import {
  YARD_LIMITS,
  YARD_RAIL_Y,
  YARD_STATION_CODE,
  YardInterlocking,
  buildPlanPath,
  buildYardRoute,
  yardTrackPoints,
} from '../yardRoute';
import type { Notch, StationData, TrackData } from '../../types';

const read = <T>(f: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const main = new TrackSpline(read<TrackData>('track_blue_line.json'));
const route = buildYardRoute(main, read<StationData[]>('stations.json'));
const { samples } = route.track;

/** Drives the whole route; `driver` returns a notch, or null to let the ATO drive. */
function run(monsoon: boolean, driver: ((permittedKmh: number, distM: number, speedMs: number) => Notch) | null) {
  const cbtc = new CbtcController();
  const ato = new AtoController();
  const ilk = new YardInterlocking(route);
  const sim = createInitialPhysicsState(route.stations[0].s);
  const stops: Array<{ code: string; err: number; t: number }> = [];
  let idx = 1;
  let worstOverKmh = -Infinity;
  let passedRed = false;
  let dwell = 0;

  for (let tick = 0; tick < 60 * 60 * 20; tick++) {
    const st = route.stations[idx];
    ilk.update(FIXED_DT, sim.s);
    const cb = cbtc.update(sim.s, sim.speedMs, ilk.atpTargetS(sim.s, st.s), route.spline, monsoon);
    const out = ato.update(FIXED_DT, sim, cb, st.index, st.s, 10, !!st.isYard);
    let notch = out.notch;
    let wantOpen = out.requestDoorsOpen;
    let wantClose = out.requestDoorsClose;
    if (driver) {
      notch = driver(cb.permittedSpeedKmh, st.s - sim.s, sim.speedMs);
      wantOpen = sim.speedMs === 0 && Math.abs(st.s - sim.s) < 5 && sim.doorTarget === 0;
      wantClose = sim.doorsOpen && (dwell += FIXED_DT) > 10;
      if (sim.doorsOpen || sim.doorTarget === 1) notch = -2;
    }
    if (wantOpen && sim.doorTarget === 0 && stops.length < idx) {
      stops.push({ code: st.code, err: sim.s - st.s, t: sim.elapsedSec });
      if (st.isYard) break;
      setDoorCommand(sim, true);
    }
    if (wantClose && sim.doorTarget === 1 && stops.length === idx) {
      setDoorCommand(sim, false);
      idx += 1;
      dwell = 0;
    }
    const red = ilk.nextRed(sim.s);
    stepPhysics(sim, {
      notch,
      grade: route.spline.sampleAt(sim.s).grade,
      atpIntervention: cb.interventionActive,
      monsoon,
      maxS: route.spline.totalLengthM,
    });
    if (red && sim.s >= red.s) passedRed = true;
    worstOverKmh = Math.max(worstOverKmh, sim.speedMs * 3.6 - route.spline.limitAt(sim.s));
  }
  return { stops, atpTrips: cbtc.interventionCount, worstOverKmh, passedRed, endS: sim.s };
}

describe('Muttom Yard route: track', () => {
  it('is evenly sampled and continuous in position, heading and height', () => {
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1];
      const b = samples[i];
      expect(b.s - a.s).toBeCloseTo(5, 6);
      expect(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 5)).toBeLessThan(0.05);
      if (a.s >= route.turnoutS - 60) {
        const turn = Math.acos(Math.min(1, a.tx * b.tx + a.ty * b.ty + a.tz * b.tz));
        expect(turn).toBeLessThan(0.05); // R > 100 m
      }
      // Before the turnout the height is the main line's own profile
      if (a.s >= route.turnoutS) {
        expect(Math.abs(b.y - a.y) / 5).toBeLessThan(0.03);
      }
    }
  });

  it('leaves the main line exactly on the northbound track, without a sideways step', () => {
    for (let s = 200; s < route.turnoutS - 50; s += 7) {
      const p = route.spline.sampleAt(s);
      const m = main.sampleAt(route.worldS(s));
      let best = Infinity;
      for (let d = -15; d <= 15; d += 0.05) {
        const q = main.sampleOffset(m.s + d, -main.getTrackCentreAt(m.s + d));
        best = Math.min(best, Math.hypot(q.x - p.x, q.z - p.z));
      }
      expect(best).toBeLessThan(0.12);
    }
  });

  it('runs down to yard level at a gradient a metro train can work', () => {
    const last = samples[samples.length - 1];
    expect(last.y).toBeCloseTo(YARD_RAIL_Y, 2);
    const spur = samples.filter((p) => p.s > route.turnoutS + 40);
    expect(Math.min(...spur.map((p) => p.grade))).toBeGreaterThan(-0.03);
    expect(Math.min(...spur.map((p) => p.radius))).toBeGreaterThan(100);
    // Still high enough to clear the electrified railway it crosses
    expect(route.spline.sampleAt(route.rampTopS - 40).y).toBeGreaterThan(9.5);
  });

  it('keeps every other stabling line clear of the train', () => {
    const half = TRAIN_CONSTANTS.widthM / 2;
    const own = buildPlanPath([yardTrackPoints('stable1')]);
    for (const name of ['stable2', 'shed7'] as const) {
      const other = buildPlanPath([yardTrackPoints(name)]);
      for (let s = route.canopyS + 25; s < route.stopS; s += 5) {
        const p = route.spline.sampleAt(s);
        expect(other.nearest(p.x, p.z).dist).toBeGreaterThan(half * 2 + 1);
        expect(own.nearest(p.x, p.z).dist).toBeLessThan(0.6);
      }
    }
  });
});

describe('Muttom Yard route: speed limits and signals', () => {
  it('steps down through spur, yard and stabling limits and never rises again', () => {
    expect(route.spline.limitAt(route.turnoutS + 20)).toBe(YARD_LIMITS.spur);
    expect(route.spline.limitAt(route.rampFootS + 20)).toBe(YARD_LIMITS.yard);
    expect(route.spline.limitAt(route.canopyS + 20)).toBe(YARD_LIMITS.stabling);
    let prev = Infinity;
    for (const p of samples.filter((q) => q.s > route.turnoutS)) {
      expect(p.limitKmh).toBeLessThanOrEqual(prev);
      prev = p.limitKmh;
    }
  });

  it('holds the train at a red yard signal and releases it once the route is set', () => {
    const ilk = new YardInterlocking(route);
    const [entry] = ilk.signals;
    expect(ilk.nextRed(entry.s - 400)?.id).toBe(entry.id);
    const cb = new CbtcController().update(entry.s - 1, 0, ilk.atpTargetS(entry.s - 1, route.stopS), route.spline, false);
    expect(cb.permittedSpeedKmh).toBeLessThan(0.1);
    for (let t = 0; t < 7; t += FIXED_DT) ilk.update(FIXED_DT, entry.s - 100);
    expect(entry.clear).toBe(true);
    ilk.reset();
    expect(entry.clear).toBe(false);
  });
});

describe('Muttom Yard route: driving', () => {
  for (const monsoon of [false, true]) {
    it(`ATO completes the run and stops on the mark (${monsoon ? 'monsoon' : 'dry'})`, () => {
      const r = run(monsoon, null);
      console.log(`[YARD ATO ${monsoon ? 'wet' : 'dry'}]`, JSON.stringify(r));
      expect(r.stops.map((s) => s.code)).toEqual(['MUTT', YARD_STATION_CODE]);
      for (const s of r.stops) expect(Math.abs(s.err)).toBeLessThan(1.5);
      expect(r.atpTrips).toBe(0);
      expect(r.passedRed).toBe(false);
      expect(r.worstOverKmh).toBeLessThan(1);
    });
  }

  it('can be completed by hand with the notches alone', () => {
    const r = run(false, (permitted, dist, v) => {
      const kmh = v * 3.6;
      if (dist < 0.4) return -2;
      if ((v * v) / (2 * dist) > 0.5) return -2;
      if (dist < 12) return kmh < 4 ? 1 : 0;
      if (kmh > permitted - 1) return -2;
      if (kmh > permitted - 5) return 0;
      return kmh < permitted - 20 ? 3 : 1;
    });
    console.log('[YARD manual]', JSON.stringify(r));
    expect(r.stops.map((s) => s.code)).toEqual(['MUTT', YARD_STATION_CODE]);
    for (const s of r.stops) expect(Math.abs(s.err)).toBeLessThan(3);
    expect(r.atpTrips).toBe(0);
    expect(r.passedRed).toBe(false);
  });
});
