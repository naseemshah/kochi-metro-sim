// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AIRPORT_STOPS, buildAirportLine } from '../airportLine';
import { AtoController } from '../ato';
import { noseStopS, platformEnds } from '../berth';
import { CbtcController } from '../cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../physics';
import { buildPinkLine } from '../pinkLine';
import { scoreStationStop } from '../scoring';
import { TrackSpline, buildNorthboundTrackData, buildReversedStations, buildSouthboundTrackData } from '../spline';
import { createPickRules, type PickSide, type PickState } from '../tripPick';
import { DWELL_SEC, createTrips, type StartedTrip } from '../trips';
import { buildYardExit } from '../yardExit';
import { buildYardRoute } from '../yardRoute';
import type { Notch, StationData, TrackData } from '../../types';
import { BRIDGE_ENDS, DECK_Y, buildNorthRoad, type NorthData } from '../../world/northRoad';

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
const air = buildAirportLine(blue, south);
const trips = createTrips(southbound, northbound, south, north, yard, pink, buildYardExit(blue, south, yard), air);
const L = TRAIN_CONSTANTS.lengthM;
const north544 = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public/data/aluva_north.json'), 'utf8')) as NorthData;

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

const start = (scope: 'airport' | 'airportReturn', i = 0): StartedTrip => {
  const trip = trips.standard(scope);
  return { trip, s: trip.stations[i].s, targetIdx: i + 1 };
};
const codes = AIRPORT_STOPS.map((p) => p.code);

describe('airport line track', () => {
  it('carries on from the Blue Line platforms at Aluva without a step', () => {
    const aluva = platformEnds(south[0]);
    for (let s = 2; s <= aluva.to; s += 8) {
      const c = air.joinC - s;
      for (const [r, off] of [[air.out, 0], [air.back, -blue.getTrackCentreAt(s)]] as const) {
        const want = blue.sampleOffset(s, off);
        const got = r.spline.sampleAt(r.sAt(c));
        expect(Math.hypot(got.x - want.x, got.z - want.z)).toBeLessThan(0.35);
        expect(got.y).toBeCloseTo(want.y, 1);
      }
    }
    // Trains stand where Blue Line trains do
    expect(air.out.blueS(air.out.stations[0].s)).toBeCloseTo(noseStopS(south[0], true), 0);
    expect(air.back.blueS(air.back.stations.at(-1)!.s)).toBeCloseTo(south[0].s, 0);
  });

  it('has curves and slopes a train can take, with no kinks', () => {
    for (const r of [air.out, air.back]) {
      for (let i = 1; i < r.spline.samples.length; i++) {
        const [a, b] = [r.spline.samples[i - 1], r.spline.samples[i]];
        expect(Math.abs(b.grade)).toBeLessThan(0.0355);
        expect(b.radius).toBeGreaterThan(150);
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(5, 1);
        const turn = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
        expect(Math.abs(turn)).toBeLessThan(0.05);
      }
    }
  });

  it('stays above the arches of the Periyar bridge', () => {
    const south = buildNorthRoad(blue, north544).carriageway('south');
    const archTop = DECK_Y + 9.4 + 0.625;
    let crossed = 0;
    for (let c = air.joinC; c < air.stationC('TKKA'); c += 2) {
      const p = air.pointAt(c);
      for (let a = BRIDGE_ENDS.south[0]; a <= BRIDGE_ENDS.south[1]; a += 2) {
        const q = south.sampleAt(a);
        if (Math.hypot(p.x - q.x, p.z - q.z) > 12) continue;
        crossed++;
        // The deck reaches 2.3 m below the rails
        expect(air.railAt(c) - 2.3 - archTop).toBeGreaterThan(2.9);
      }
    }
    expect(crossed).toBeGreaterThan(0);
  });

  it('keeps the two tracks the same distance apart', () => {
    for (let c = 0; c < air.endC - 10; c += 25) {
      const a = air.out.spline.sampleAt(air.out.sAt(c));
      const b = air.back.spline.sampleAt(air.back.sAt(c));
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(air.trackCentreM, 1);
      expect(a.y).toBeCloseTo(b.y, 1);
    }
  });

  it('is on a viaduct to Kariyad and in a tunnel at the last two stations', () => {
    for (const p of AIRPORT_STOPS) {
      const c = air.stationC(p.code);
      const under = p.code === 'ARLY' || p.code === 'AIRP';
      expect(air.isUnderground(p.code)).toBe(under);
      for (const d of [-60, 0, 60]) {
        expect(air.structureAt(c + d), p.code).toBe(under ? 'tunnel' : 'viaduct');
        // The first two stations are as high as the Blue Line at Aluva, either side of the Periyar bridge
        const high = p.code === 'ALVA' || p.code === 'TKKA';
        expect(air.railAt(c + d), p.code).toBeCloseTo(under ? -15 : high ? blue.sampleAt(0).y : 12.5, 0);
        // Level, and straight enough for a platform
        expect(air.out.spline.sampleAt(air.out.sAt(c + d)).radius, p.code).toBeGreaterThan(400);
        expect(Math.abs(air.out.spline.sampleAt(air.out.sAt(c + d)).grade)).toBeLessThan(0.004);
      }
    }
    expect(air.railAt(air.mouthC)).toBeCloseTo(-6.5, 1);
    // The tunnel mouth marked on the design map: 10.16043 N, 76.37514 E
    const rad = Math.PI / 180;
    const x = (76.37514 - 76.3493897) * rad * 6371000 * Math.cos(10.1102298 * rad);
    const z = -(10.16043 - 10.1102298) * rad * 6371000;
    const m = air.pointAt(air.mouthC);
    expect(Math.hypot(m.x - x, m.z - z)).toBeLessThan(15);
  });
});

describe('airport trips', () => {
  it('runs between any two of its stations, but not on from the Blue Line', () => {
    for (let i = 0; i < codes.length; i++) {
      for (let j = 0; j < codes.length; j++) {
        if (i === j) continue;
        const t = trips.between(codes[i], codes[j])!;
        expect(t.scope).toBe(j > i ? 'airport' : 'airportReturn');
        expect(t.stations.length).toBe(Math.abs(i - j) + 1);
        for (let k = 1; k < t.stations.length; k++) {
          expect(t.stations[k].s).toBeGreaterThan(t.stations[k - 1].s);
          expect(t.stations[k].schedSec).toBeGreaterThan(t.stations[k - 1].schedSec);
        }
      }
    }
    expect(trips.between('PNCU', 'AIRP')).toBeNull();
    expect(trips.between('AIRP', 'INFO')).toBeNull();
    expect(trips.jlnIndex(trips.between('ALVA', 'AIRP')!)).toBe(-1);
  });

  it('can go on along the Blue Line from Aluva', () => {
    const t = trips.between('AIRP', 'ALVA')!;
    const change = trips.trackChangeAt(t)!;
    const next = change.start(t.stations.at(-1)!.s);
    expect(next.trip.scope).toBe('full');
    expect(next.s).toBeCloseTo(south[0].s, 0);
    expect(trips.trackChangeAt(trips.between('ALVA', 'KRYD')!)).toBeNull();
  });

  it('has its turnback in the tunnel, with a whole train clear of the points and of the buffers', () => {
    const { crossover: x, turn } = air;
    expect(x.from).toBeGreaterThan(air.stationC('AIRP') + 70);
    for (let c = x.from; c <= air.endC; c += 5) expect(air.structureAt(c)).toBe('tunnel');
    const stop = turn.cAt(turn.stations[1].s);
    expect(stop - L).toBeGreaterThan(x.to);
    expect(air.endC - stop).toBeGreaterThan(8);
    // On the airport-bound track before the points, on the other one after them
    for (const [c, r] of [[x.from - 2, air.out], [x.to + 2, air.back], [stop, air.back]] as const) {
      const [a, b] = [turn.spline.sampleAt(turn.sAt(c)), r.spline.sampleAt(r.sAt(c))];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.05);
    }
  });

  for (const driver of ['ato', 'manual'] as const) {
    it(`turns back beyond the airport and calls there again: ${driver}`, () => {
      const from = trips.between('ALVA', 'AIRP')!;
      const move = trips.trackChangeAt(from)!.start(from.stations.at(-1)!.s);
      const [p, q] = [from.spline.sampleAt(from.stations.at(-1)!.s), move.trip.spline.sampleAt(move.s)];
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.05);
      const r = drive(move, driver);
      expect(r.stops.map((x) => x.code)).toEqual(['TURN']);
      expect(r.atp).toBe(0);
      expect(r.over).toBeLessThan(1);
      // The coaches stay where they are while the driver changes cabs
      const next = trips.fromTurnback(move.trip, r.endS);
      const [a, b] = [move.trip.spline.sampleAt(r.endS - L), next.trip.spline.sampleAt(next.s)];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.5);
      expect(next.trip.scope).toBe('airportReturn');
      const back = drive(next, driver, false, 1);
      expect(back.stops.map((x) => x.code)).toEqual(['AIRP', 'ARLY']);
      expect(back.atp).toBe(0);
      expect(back.over).toBeLessThan(1);
    });
  }

  it('puts Aluva at the other end when an airport station is picked', () => {
    const P = pink.out.stations.slice(1).map((st) => st.code);
    const rules = createPickRules(south.map((st) => st.code), P, codes.slice(1));
    const t = rules.choose({ from: 'EDAP', to: 'KLMT' }, 'to', 'AIRP');
    expect(t).toMatchObject({ from: 'ALVA', to: 'AIRP' });
    expect(rules.choose(t, 'to', 'KLMT')).toMatchObject({ from: 'EDAP', to: 'KLMT' });
    expect(rules.choose({ from: 'JLSD', to: 'INFO' }, 'from', 'KRYD')).toMatchObject({ from: 'KRYD', to: 'ALVA' });
    const all = [...south.map((st) => st.code), 'YARD', ...P, ...codes.slice(1)];
    let seed = 5;
    const rand = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) >> 8) % n;
    let now: PickState = { from: 'ALVA', to: 'KLMT' };
    for (let k = 0; k < 20000; k++) {
      const side: PickSide = rand(2) ? 'from' : 'to';
      if (rules.locked(now, side)) continue;
      now = rules.choose(now, side, all[rand(all.length)]);
      expect(trips.between(now.from, now.to), `${now.from} ${now.to}`).not.toBeNull();
    }
  });

  it('aligns seamlessly with the straight north Aluva stub at the dead-end join', () => {
    const p0 = blue.sampleAt(0);
    const join = air.pointAt(air.joinC + 22);
    const bx = p0.x + p0.rx * (-blue.getTrackCentreAt(0) / 2) + p0.rz * -22;
    const bz = p0.z + p0.rz * (-blue.getTrackCentreAt(0) / 2) - p0.rx * -22;
    expect(Math.hypot(join.x - bx, join.z - bz)).toBeLessThan(0.01);
    expect(Math.abs(p0.rx * join.rx + p0.rz * join.rz + 1)).toBeLessThan(1e-5);
  });

  for (const scope of ['airport', 'airportReturn'] as const) {
    for (const driver of ['ato', 'manual'] as const) {
      it(`${scope}: ${driver} stops at every platform, on time and within the limits`, () => {
        const go = start(scope);
        const run = drive(go, driver);
        if (process.env.TIMES) console.log(scope, driver, run.stops.map((x) => `${x.code} ${Math.round(x.t)}`).join(', '));
        expect(run.stops.map((x) => x.code)).toEqual(go.trip.stations.slice(1).map((st) => st.code));
        for (const [k, stop] of run.stops.entries()) {
          expect(Math.abs(stop.err), stop.code).toBeLessThan(1);
          if (driver === 'ato') expect(Math.abs(stop.t - go.trip.stations[k + 1].schedSec), stop.code).toBeLessThan(25);
        }
        expect(run.atp).toBe(0);
        expect(run.over).toBeLessThan(1);
      });
    }
  }
});
