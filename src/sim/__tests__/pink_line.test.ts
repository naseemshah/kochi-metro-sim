// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { platformEnds } from '../berth';
import { CbtcController } from '../cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../physics';
import {
  CROSSOVER_KMH,
  JUNCTION_KMH,
  PINK_CENTRE,
  PINK_END_C,
  PINK_PAIRED_C,
  PINK_STOPS,
  PINK_TRACK_CENTRE_M,
  buildPinkLine,
  pinkGroundAt,
  pinkPoint,
} from '../pinkLine';
import { scoreStationStop } from '../scoring';
import { TrackSpline, buildNorthboundTrackData, buildReversedStations, buildSouthboundTrackData } from '../spline';
import { DWELL_SEC, createTrips, type StartedTrip } from '../trips';
import { buildYardExit } from '../yardExit';
import { buildYardRoute } from '../yardRoute';
import type { Notch, StationData, TrackData } from '../../types';

const read = <T>(f: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const trackData = read<TrackData>('track_blue_line.json');
const south = read<StationData[]>('stations.json');
const blue = new TrackSpline(trackData);
const southbound = new TrackSpline(buildSouthboundTrackData(trackData));
const northbound = new TrackSpline(buildNorthboundTrackData(trackData));
const north = buildReversedStations(south, blue.totalLengthM);
const pink = buildPinkLine(blue, south);
const yard = buildYardRoute(blue, south);
const trips = createTrips(southbound, northbound, south, north, yard, pink, buildYardExit(blue, south, yard));
const L = TRAIN_CONSTANTS.lengthM;

type Driver = 'ato' | 'manual';

/** Drives a trip to its last stop. The manual driver only has the notches. */
function drive({ trip, s, targetIdx }: StartedTrip, driver: Driver, monsoon = false, until = Infinity) {
  const cbtc = new CbtcController();
  const ato = new AtoController();
  const sim = createInitialPhysicsState(s);
  const stops: Array<{ code: string; err: number; t: number; pts: number }> = [];
  let idx = targetIdx;
  let over = -Infinity;
  let dwell = 0;
  const last = Math.min(trip.stations.length - 1, until);
  for (let tick = 0; tick < 60 * 60 * 70; tick++) {
    const st = trip.stations[idx];
    const cb = cbtc.update(sim.s, sim.speedMs, st.s, trip.spline, monsoon);
    over = Math.max(over, sim.speedMs * 3.6 - trip.spline.limitAt(sim.s));
    const dist = st.s - sim.s;
    let notch: Notch;
    let demand: number | undefined;
    let open: boolean;
    let close: boolean;
    if (driver === 'ato') {
      const out = ato.update(FIXED_DT, sim, cb, st.index, st.s, DWELL_SEC, idx === trip.stations.length - 1);
      [notch, demand, open, close] = [out.notch, out.demandMs2, out.requestDoorsOpen, out.requestDoorsClose];
    } else {
      const aim = Math.min(cb.permittedSpeedKmh / 3.6 - 1.2, Math.sqrt(2 * 0.42 * Math.max(0, dist - sim.speedMs * 0.8)) + 0.2);
      const gap = aim - sim.speedMs;
      notch = dist < 0.35 ? -3 : gap > 1 ? 3 : gap > 0.25 ? 1 : gap > -0.25 ? 0 : gap > -0.8 ? -1 : gap > -1.6 ? -2 : -3;
      open = sim.speedMs === 0 && Math.abs(dist) < 5;
      dwell += sim.doorsOpen ? FIXED_DT : 0;
      close = dwell > DWELL_SEC - 5;
    }
    if (open && sim.doorTarget === 0 && stops.length + targetIdx <= idx) {
      const sc = scoreStationStop({
        station: st, stopPosM: sim.s, arrivalSec: sim.elapsedSec, peakAbsJerkMs3: sim.peakAbsJerkMs3,
        atpInterventionsThisSeg: 0, ebCountThisSeg: 0,
      });
      stops.push({ code: st.code, err: sim.s - st.s, t: sim.elapsedSec, pts: sc.stopPts });
      if (idx >= last) break;
      setDoorCommand(sim, true);
    } else if (close && sim.doorTarget === 1) {
      setDoorCommand(sim, false);
      dwell = 0;
      idx++;
    }
    if (sim.doorsOpen || sim.doorTarget === 1) [notch, demand] = [-2, undefined];
    const under = trip.spline.profileUnderTrain(sim.s, L);
    stepPhysics(
      sim,
      { notch, demandMs2: demand, grade: under.grade, radiusM: under.radius, atpIntervention: cb.interventionActive, monsoon, maxS: trip.spline.totalLengthM },
      FIXED_DT
    );
  }
  return { stops, over, atp: cbtc.interventionCount, endS: sim.s };
}

const start = (scope: Parameters<typeof trips.standard>[0], i = 0): StartedTrip => {
  const trip = trips.standard(scope);
  return { trip, s: trip.stations[i].s, targetIdx: i + 1 };
};
const codes = PINK_STOPS.map((p) => p.code);

describe('pink line track', () => {
  it('passes through the surveyed points of the plan', () => {
    // Latitude and longitude of the stations, on the game's map
    const rad = Math.PI / 180;
    for (const p of PINK_STOPS) {
      const x = (p.lon - 76.3493897) * rad * 6371000 * Math.cos(10.1102298 * rad);
      const z = -(p.lat - 10.1102298) * rad * 6371000;
      const q = pinkPoint(p.c);
      expect(Math.hypot(q.x - x, q.z - z), p.code).toBeLessThan(2.5);
    }
    expect(PINK_CENTRE.length).toBe(PINK_END_C + 151);
  });

  it('keeps to 3% and to curves a train can take, with no kinks', () => {
    for (const r of [pink.out, pink.back]) {
      for (let i = 1; i < r.spline.samples.length; i++) {
        const [a, b] = [r.spline.samples[i - 1], r.spline.samples[i]];
        expect(Math.abs(b.grade)).toBeLessThan(0.0303);
        expect(b.radius).toBeGreaterThan(118);
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(5, 1);
        const turn = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
        expect(Math.abs(turn)).toBeLessThan(0.05);
      }
    }
  });

  it('starts on the Blue Line tracks at JLN Stadium', () => {
    const jln = platformEnds(south.find((s) => s.code === 'JLSD')!);
    for (let s = jln.from; s <= jln.to; s += 10) {
      const c = pink.c0S - s;
      for (const [r, off] of [[pink.out, 0], [pink.back, -blue.getTrackCentreAt(s)]] as const) {
        const want = blue.sampleOffset(s, off);
        const got = r.spline.sampleAt(r.sAt(c));
        expect(Math.hypot(got.x - want.x, got.z - want.z)).toBeLessThan(0.35);
        expect(got.y).toBeCloseTo(want.y, 1);
      }
    }
  });

  it('carries the Infopark-bound track over the Blue Line with about 7 m between rails', () => {
    let crossed = 0;
    for (let c = 230; c < 700; c += 2) {
      const p = pink.out.spline.sampleAt(pink.out.sAt(c));
      const near = blue.samples.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a));
      const at = blue.sampleAt(near.s);
      const lat = (p.x - at.x) * at.rx + (p.z - at.z) * at.rz;
      if (lat < 2 && lat > -5.7) {
        crossed++;
        expect(p.y - near.y).toBeGreaterThan(6.6);
      }
    }
    expect(crossed).toBeGreaterThan(5);
  });

  it('keeps the JLN-bound track clear of the Blue Line and of the other pink track', () => {
    for (let c = 230; c < PINK_PAIRED_C; c += 5) {
      const p = pink.back.spline.sampleAt(pink.back.sAt(c));
      for (const q of blue.samples) {
        if (Math.hypot(q.x - p.x, q.z - p.z) > 40) continue;
        const o = blue.sampleOffset(q.s, -blue.getTrackCentreAt(q.s));
        expect(Math.hypot(o.x - p.x, o.z - p.z)).toBeGreaterThan(4.6);
      }
      const b = pink.out.spline.sampleAt(pink.out.sAt(c));
      if (Math.abs(b.y - p.y) < 5) expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeGreaterThan(4.05);
    }
  });

  it('runs both tracks 4.2 m apart beyond the junction, clear of the street', () => {
    for (let c = PINK_PAIRED_C; c < PINK_END_C - 10; c += 25) {
      const a = pink.out.spline.sampleAt(pink.out.sAt(c));
      const b = pink.back.spline.sampleAt(pink.back.sAt(c));
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(PINK_TRACK_CENTRE_M, 0);
      expect(a.y - b.y).toBeCloseTo(0, 1);
      expect(a.y - pinkGroundAt(c)).toBeGreaterThan(8.5);
    }
  });

  it('holds 40 km/h through the junction until the last coach is clear', () => {
    const from = pink.out.sAt(pink.c0S - pink.toeS);
    for (let s = from; s < from + 100 + L; s += 5) expect(pink.out.spline.limitAt(s)).toBeLessThanOrEqual(JUNCTION_KMH);
  });
});

describe('pink line trips', () => {
  for (const driver of ['ato', 'manual'] as const) {
    for (const monsoon of [false, true]) {
      it(`runs JLN Stadium to Infopark: ${driver}${monsoon ? ', monsoon' : ''}`, () => {
        const r = drive(start('pink'), driver, monsoon);
        expect(r.stops.map((x) => x.code)).toEqual(codes.slice(1));
        expect(r.atp).toBe(0);
        expect(r.over).toBeLessThan(1);
        for (const x of r.stops) expect(Math.abs(x.err), x.code).toBeLessThan(driver === 'ato' ? 0.5 : 2);
        if (driver === 'ato') expect(r.stops.every((x) => x.pts === 25)).toBe(true);
        if (driver === 'ato' && !monsoon) expect(Math.abs(r.stops[9].t - 1110)).toBeLessThan(25);
      });
    }
  }

  it('brings a train from Palarivattom Junction to a stop at JLN Stadium', () => {
    const r = drive(start('pinkReturn'), 'ato');
    expect(r.stops.map((x) => x.code)).toEqual(codes.slice(0, -1).reverse());
    expect(r.atp).toBe(0);
    expect(r.over).toBeLessThan(1);
    // Alongside the platform the Thrippunithura-bound trains use
    const end = pink.back.spline.sampleAt(r.endS);
    const jln = south.find((s) => s.code === 'JLSD')!;
    const p = southbound.sampleAt(jln.s);
    expect(Math.hypot(end.x - p.x, end.z - p.z)).toBeLessThan(1.5);
  });
});

describe('line change at JLN Stadium', () => {
  const jr = north.findIndex((s) => s.code === 'JLSD');

  it('is only offered on the track towards Aluva', () => {
    expect(trips.jlnIndex(trips.standard('return'))).toBe(jr);
    expect(trips.jlnIndex(trips.standard('pink'))).toBe(0);
    for (const s of ['demo', 'full', 'yard', 'pinkReturn'] as const) expect(trips.jlnIndex(trips.standard(s))).toBe(-1);
  });

  it('does not move the train, and can be changed back', () => {
    const from = trips.standard('return');
    const s = from.stations[jr].s - 0.4;
    const a = trips.changeLine(from, 'pink', s);
    const b = trips.changeLine(a.trip, 'blue', a.s);
    for (const t of [a, b]) {
      for (const back of [0, 30, 60]) {
        const p = from.spline.sampleAt(s - back);
        const q = t.trip.spline.sampleAt(t.s - back);
        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.4);
      }
    }
    expect(b.trip.stations.map((x) => [x.code, x.schedSec])).toEqual(from.stations.map((x) => [x.code, x.schedSec]));
  });

  it('sends a train from Thrippunithura on to Infopark, scored all the way', () => {
    const from = trips.standard('return');
    const changed = trips.changeLine(from, 'pink', from.stations[jr].s);
    const list = changed.trip.stations;
    expect(list.map((x) => x.index)).toEqual(list.map((_, i) => i));
    expect(list.map((x) => x.code)).toEqual([...north.slice(0, jr + 1).map((x) => x.code), ...codes.slice(1)]);
    expect(list[jr + 1].schedSec - list[jr].schedSec).toBe(DWELL_SEC + pink.out.stations[1].schedSec);
    const r = drive({ ...changed, targetIdx: jr + 1 }, 'ato');
    expect(r.stops.map((x) => x.code)).toEqual(codes.slice(1));
  });

  it('sends a train that starts here to Aluva instead', () => {
    const from = trips.standard('pink');
    const changed = trips.changeLine(from, 'blue', from.stations[0].s);
    expect(changed.trip.stations.map((x) => x.code)).toEqual(north.slice(jr).map((x) => x.code));
    const r = drive({ ...changed, targetIdx: 1 }, 'ato', false, 3);
    for (const [i, x] of r.stops.entries()) expect(Math.abs(x.t - changed.trip.stations[i + 1].schedSec)).toBeLessThan(45);
  });
});

describe('track change at the ends of the lines', () => {
  const cases = [
    { scope: 'return', first: 'PNCU', keep: 'low' },
    { scope: 'full', first: 'VDKK', keep: 'high' },
  ] as const;
  for (const c of cases) {
    for (const driver of ['ato', 'manual'] as const) {
      it(`crosses over after a ${c.scope} trip and drives on: ${driver}`, () => {
        const from = trips.standard(c.scope);
        const end = from.stations[from.stations.length - 1];
        const next = trips.trackChangeAt(from)!.start(end.s);
        // The new trip starts with the coaches standing where they were, the other way round
        const [a, b] = [from.spline.sampleAt(end.s - L), next.trip.spline.sampleAt(next.s)];
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.5);
        const [e, f] = [from.spline.sampleAt(end.s), next.trip.spline.sampleAt(next.s - L)];
        expect(Math.hypot(e.x - f.x, e.z - f.z)).toBeLessThan(0.5);
        // By the next station it is on the proper track
        const st = next.trip.stations[1];
        const [g, h] = [trips.standard(next.trip.scope).spline.sampleAt(st.s), next.trip.spline.sampleAt(st.s)];
        expect(Math.hypot(g.x - h.x, g.z - h.z)).toBeLessThan(0.01);
        const r = drive(next, driver, false, 1);
        expect(r.stops).toHaveLength(1);
        expect(r.atp).toBe(0);
        expect(r.over).toBeLessThan(1);
        const lowest = Math.min(...next.trip.spline.samples.map((p) => p.limitKmh));
        expect(lowest).toBeLessThanOrEqual(CROSSOVER_KMH);
        expect(Math.min(...next.trip.spline.samples.filter((p) => p.limitKmh === CROSSOVER_KMH).map((p) => p.radius))).toBeGreaterThan(100);
        const k = next.trip.keepOut!;
        const nose = next.trip.blueS(next.s);
        expect(nose > k.from && nose < k.to).toBe(true);
      });
    }
  }

  for (const driver of ['ato', 'manual'] as const) {
    it(`turns back beyond Infopark and calls there again: ${driver}`, () => {
      const from = trips.standard('pink');
      const move = trips.trackChangeAt(from)!.start(from.stations[10].s);
      const r = drive(move, driver);
      expect(r.stops.map((x) => x.code)).toEqual(['TURN']);
      const next = trips.fromTurnback(move.trip, r.endS);
      const [a, b] = [move.trip.spline.sampleAt(r.endS - L), next.trip.spline.sampleAt(next.s)];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.5);
      const back = drive(next, driver, false, 1);
      expect(back.stops.map((x) => x.code)).toEqual(['INFO', 'KNFR']);
      expect(back.over).toBeLessThan(1);
    });
  }

  it('is not offered elsewhere', () => {
    for (const s of ['demo', 'yard', 'pinkReturn'] as const) expect(trips.trackChangeAt(trips.standard(s))).toBeNull();
  });
});
