// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { CbtcController } from '../cbtc';
import { FIXED_DT, createInitialPhysicsState, stepPhysics } from '../physics';
import { REDS, RED_NEAR_M, RandomReds } from '../randomReds';
import { TrackSpline, buildNorthboundTrackData, buildReversedStations, buildSouthboundTrackData } from '../spline';
import { homeSignals } from '../stationPoints';
import { stopAtRed } from '../yardRoute';
import type { StationData, TrackData } from '../../types';

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const data = read<TrackData>('track_blue_line.json');
const south = read<StationData[]>('stations.json');
const splines = { south: new TrackSpline(buildSouthboundTrackData(data)), north: new TrackSpline(buildNorthboundTrackData(data)) };
const total = splines.north.totalLengthM;
const north = buildReversedStations(south, total);
const homes = homeSignals(south);

/** Repeatable chance. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Red starter signals', () => {
  it('come now and then, short, and never within two signals of each other', () => {
    let reds = 0;
    const perRun: number[] = [];
    for (let seed = 0; seed < 2000; seed++) {
      const r = new RandomReds(seeded(seed));
      let last = -99;
      let n = 0;
      for (let i = 1; i < 24; i++) {
        const sec = r.starter(south[i].code);
        if (!sec) continue;
        expect(sec).toBeGreaterThanOrEqual(REDS.starterSec[0]);
        expect(sec).toBeLessThanOrEqual(REDS.starterSec[1]);
        expect(i - last).toBeGreaterThan(REDS.quiet);
        last = i;
        n++;
      }
      reds += n;
      perRun.push(n);
    }
    expect(reds / 2000).toBeGreaterThan(2);
    expect(reds / 2000).toBeLessThan(4);
    expect(Math.max(...perRun)).toBeLessThanOrEqual(8);
    expect(new Set(perRun).size).toBeGreaterThan(4);
  });

  it('are decided once at each station', () => {
    const r = new RandomReds(() => 0);
    expect(r.starter('EDAP')).toBeGreaterThan(0);
    expect(r.starter('EDAP')).toBe(0);
  });
});

/** The autopilot from one station to the next, with the signal on the way red or green. */
function drive(way: 'south' | 'north', toCode: string, red: boolean, wet: boolean, long: number): { sec: number; lost: number; minMs: number; trips: number; passedRed: boolean; wasRed: boolean } {
  const list = way === 'south' ? south : north;
  const spline = splines[way];
  const to = list.find((st) => st.code === toCode)!;
  const from = list[to.index - 1];
  const world = (s: number): number => (way === 'south' ? s : total - s);
  const reds = new RandomReds(red ? (() => { let first = true; return () => (first ? ((first = false), 0) : long); })() : () => 1);
  const [cbtc, ato, sim] = [new CbtcController(), new AtoController(), createInitialPhysicsState(from.s)];
  let [lost, minMs, passedRed, wasRed] = [0, Infinity, false, false];
  for (let i = 0; i < 60 * 400; i++) {
    const sig = reds.redHome;
    lost += reds.update(FIXED_DT, world(sim.s), way === 'north', sim.speedMs, homes);
    if (sig) wasRed = true;
    const ahead = sig ? (sig.s - world(sim.s)) * (way === 'north' ? -1 : 1) : Infinity;
    if (sig && ahead <= 0) passedRed = true;
    const target = ahead > 0 && ahead <= RED_NEAR_M ? stopAtRed(sim.s + ahead, sim.s, to.s) : to.s;
    const c = cbtc.update(sim.s, sim.speedMs, target, spline, wet);
    const out = ato.update(FIXED_DT, sim, c, to.index, to.s, 30, false);
    if (out.requestDoorsOpen) break;
    if (ahead < 300) minMs = Math.min(minMs, sim.speedMs);
    const under = spline.profileUnderTrain(sim.s, 66.55);
    stepPhysics(sim, { notch: out.notch, demandMs2: out.demandMs2, grade: under.grade, radiusM: under.radius, atpIntervention: c.interventionActive, monsoon: wet, maxS: total }, FIXED_DT);
  }
  expect(Math.abs(sim.s - to.s)).toBeLessThan(6);
  return { sec: sim.elapsedSec, lost, minMs, trips: cbtc.interventionCount, passedRed, wasRed };
}

describe('Red signals ahead of points', () => {
  const cases = [['south', 'PDPM'], ['north', 'PDPM'], ['south', 'PARV']] as const;
  for (const [way, code] of cases) {
    for (const wet of [false, true]) {
      it(`holds the autopilot before ${code} going ${way}${wet ? ' in the rain' : ''}, and gives back the time`, () => {
        const green = drive(way, code, false, wet, 0);
        expect(green.wasRed).toBe(false);
        expect(green.lost).toBe(0);
        for (const long of [0, 0.5, 1]) {
          const r = drive(way, code, true, wet, long);
          expect(r.wasRed).toBe(true);
          expect(r.passedRed).toBe(false);
          expect(r.trips).toBe(0);
          const cost = r.sec - green.sec;
          expect(cost).toBeGreaterThan(0);
          expect(cost).toBeLessThan(35);
          // Within what still earns full marks for punctuality
          expect(Math.abs(cost - r.lost)).toBeLessThan(12);
        }
      });
    }
  }

  it('leaves a signal green that is too close to brake for, and those of the other direction', () => {
    const r = new RandomReds(() => 0);
    r.update(FIXED_DT, homes[0].s - 300, false, 20, homes);
    expect(r.redHome).toBeNull();
    r.update(FIXED_DT, homes[1].s - 900, false, 20, [homes[1]]);
    expect(r.redHome).toBeNull();
  });
});
