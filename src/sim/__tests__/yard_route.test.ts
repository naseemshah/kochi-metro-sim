// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { CbtcController } from '../cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../physics';
import { TrackSpline, buildSouthboundTrackData } from '../spline';
import {
  CROSSOVER_KMH,
  YARD_LIMITS,
  YARD_RAIL_Y,
  YARD_STATION_CODE,
  YardInterlocking,
  buildPlanPath,
  buildYardRoute,
  muttomCrossover,
  yardTrackPoints,
} from '../yardRoute';
import type { Notch, StationData, TrackData } from '../../types';

const read = <T>(f: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const shipped = read<TrackData>('track_blue_line.json');
const shippedStations = read<StationData[]>('stations.json');
const main = new TrackSpline(shipped);
const southbound = new TrackSpline(buildSouthboundTrackData(shipped));
const route = buildYardRoute(main, shippedStations);
const { samples } = route.track;

/** The same line sampled every 5 m of true length, whatever spacing the shipped file has. */
function evenlySampled(): { main: TrackSpline; stations: StationData[] } {
  const src = shipped.samples;
  const dist = [0];
  for (let i = 1; i < src.length; i++) {
    dist.push(dist[i - 1] + Math.hypot(src[i].x - src[i - 1].x, src[i].y - src[i - 1].y, src[i].z - src[i - 1].z));
  }
  const total = dist[dist.length - 1];
  const out: TrackData['samples'] = [];
  let k = 1;
  for (let s = 0; s <= total; s += 5) {
    while (k < src.length - 1 && dist[k] < s) k++;
    const t = (s - dist[k - 1]) / (dist[k] - dist[k - 1] || 1);
    const { x, y, z, tx, ty, tz } = main.sampleAt(src[k - 1].s + (src[k].s - src[k - 1].s) * t);
    out.push({ ...src[k], s, x, y, z, tx, ty, tz });
  }
  const nearest = (st: StationData): number =>
    out.reduce((a, b) => (Math.hypot(a.x - st.x, a.z - st.z) < Math.hypot(b.x - st.x, b.z - st.z) ? a : b)).s;
  const meta = { ...shipped.meta, stepM: 5, totalLengthM: out[out.length - 1].s, sampleCount: out.length };
  return {
    main: new TrackSpline({ meta, samples: out }),
    stations: shippedStations.map((st) => ({ ...st, s: nearest(st) })),
  };
}

/** Drives the whole route; `driver` returns a notch, or null to let the ATO drive. */
function run(monsoon: boolean, driver: ((permittedKmh: number, distM: number, speedMs: number) => Notch) | null, on = route) {
  const cbtc = new CbtcController();
  const ato = new AtoController();
  const ilk = new YardInterlocking(on);
  const sim = createInitialPhysicsState(on.stations[0].s);
  const stops: Array<{ code: string; err: number; t: number }> = [];
  let idx = 1;
  let worstOverKmh = -Infinity;
  let passedRed = false;
  let dwell = 0;

  for (let tick = 0; tick < 60 * 60 * 20; tick++) {
    const st = on.stations[idx];
    ilk.update(FIXED_DT, sim.s);
    const cb = cbtc.update(sim.s, sim.speedMs, ilk.atpTargetS(sim.s, st.s), on.spline, monsoon);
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
      grade: on.spline.sampleAt(sim.s).grade,
      atpIntervention: cb.interventionActive,
      monsoon,
      maxS: on.spline.totalLengthM,
    });
    if (red && sim.s >= red.s) passedRed = true;
    worstOverKmh = Math.max(worstOverKmh, sim.speedMs * 3.6 - on.spline.limitAt(sim.s));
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
        expect(Math.abs(b.y - a.y) / 5).toBeLessThan(0.04);
      }
    }
  });

  it('runs on the track towards Aluva, and changes to the other one clear of Muttom and before the spur', () => {
    const { from, to } = muttomCrossover(route);
    const muttom = shippedStations.find((st) => st.code === 'MUTT')!;
    expect(to).toBeLessThan(muttom.s - TRAIN_CONSTANTS.lengthM - 8);
    expect(from).toBeGreaterThan(route.turnoutFwdS);
    const places: Array<[number, TrackSpline]> = [[route.crossoverFromS + (to - from) + 2, southbound]];
    for (let s = 200; s < route.crossoverFromS - 2; s += 7) places.push([s, main]);
    for (const [s, line] of places) {
      const p = route.spline.sampleAt(s);
      let best = Infinity;
      for (let d = -15; d <= 15; d += 0.05) {
        const q = line.sampleAt(route.worldS(s) + d);
        best = Math.min(best, Math.hypot(q.x - p.x, q.z - p.z));
      }
      expect(best).toBeLessThan(0.12);
    }
  });

  it('runs down to yard level at a gradient a metro train can work', () => {
    const last = samples[samples.length - 1];
    expect(last.y).toBeCloseTo(YARD_RAIL_Y, 2);
    const spur = samples.filter((p) => p.s > route.turnoutS + 40);
    expect(Math.min(...spur.map((p) => p.grade))).toBeGreaterThan(-0.04);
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

describe('Muttom Yard route: independent of main-line sampling', () => {
  it('lands in the same place when the main line is sampled evenly', () => {
    const even = evenlySampled();
    const other = buildYardRoute(even.main, even.stations);
    for (const key of ['turnoutS', 'rampTopS', 'washS', 'rampFootS', 'stopS'] as const) {
      const a = route.spline.sampleAt(route[key]);
      const b = other.spline.sampleAt(other[key]);
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(key === 'turnoutS' ? 6 : key === 'stopS' ? 5 : 1.5);
      expect(Math.abs(a.y - b.y)).toBeLessThan(0.3);
    }
    for (let i = 1; i < other.track.samples.length; i++) {
      const a = other.track.samples[i - 1];
      const b = other.track.samples[i];
      expect(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 5)).toBeLessThan(0.05);
      if (a.s >= other.turnoutS) expect(Math.abs(b.y - a.y) / 5).toBeLessThan(0.04);
    }
  });
});

describe('Muttom Yard route: speed limits and signals', () => {
  it('holds the train over the crossover, then steps down from spur to washer and from yard to stabling', () => {
    for (let s = route.crossoverFromS + 5; s < route.crossoverClearS - 5; s += 5) expect(route.spline.limitAt(s)).toBe(CROSSOVER_KMH);
    expect(route.spline.limitAt(route.crossoverClearS + 10)).toBe(YARD_LIMITS.spur);
    expect(route.spline.limitAt(route.rampFootS + 20)).toBe(YARD_LIMITS.yard);
    expect(route.spline.limitAt(route.canopyS + 20)).toBe(YARD_LIMITS.stabling);
    // Held from the first brush until the last coach is out of the washer
    for (let s = route.washS; s < route.washClearS; s += 2) expect(route.spline.limitAt(s)).toBe(YARD_LIMITS.wash);
    const steps = samples.filter((p, i) => p.s > route.crossoverClearS + 10 && p.limitKmh !== samples[i - 1].limitKmh);
    expect(steps.map((p) => p.limitKmh)).toEqual([YARD_LIMITS.yard, YARD_LIMITS.washApproach, YARD_LIMITS.wash, YARD_LIMITS.yard, YARD_LIMITS.stabling]);
  });

  it('puts the washer on low, straight, almost level track', () => {
    for (let s = route.washS; s <= route.washS + 18; s += 3) {
      const p = route.spline.sampleAt(s);
      expect(Math.abs(p.grade)).toBeLessThan(0.012);
      expect(p.radius).toBeGreaterThan(500);
      expect(p.y).toBeLessThan(3);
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

  it('ATO also completes the run when the main line is sampled evenly', () => {
    const even = evenlySampled();
    const r = run(false, null, buildYardRoute(even.main, even.stations));
    expect(r.stops.map((s) => s.code)).toEqual(['MUTT', YARD_STATION_CODE]);
    for (const s of r.stops) expect(Math.abs(s.err)).toBeLessThan(1.5);
    expect(r.atpTrips).toBe(0);
    expect(r.passedRed).toBe(false);
  });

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
