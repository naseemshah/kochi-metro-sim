// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { CbtcController } from '../cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, stepPhysics } from '../physics';
import { TrackSpline, buildSouthboundTrackData } from '../spline';
import { EXIT_SEC, buildYardExit, buildYardSouth } from '../yardExit';
import { PlanPath, YARD_LIMITS, YARD_RAIL_Y, YardInterlocking, buildYardRoute } from '../yardRoute';
import type { StationData, TrackData } from '../../types';

const read = <T>(f: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const main = new TrackSpline(read<TrackData>('track_blue_line.json'));
const southbound = new TrackSpline(buildSouthboundTrackData(read<TrackData>('track_blue_line.json')));
/** The track towards Thrippunithura for 20 m round a place, finely. */
const samplesNear = (s: number) => Array.from({ length: 401 }, (_, i) => southbound.sampleAt(s - 10 + i * 0.05));
const stations = read<StationData[]>('stations.json');
const route = buildYardRoute(main, stations);
const exit = buildYardExit(main, stations, route);
const second = buildYardSouth(route);
const [yard, mutt] = exit.stations;
const { samples } = exit.spline;
const drive = new PlanPath(route.spline.samples, 5);

describe('Way out of Muttom Yard: track', () => {
  it('is continuous in position, heading and height, at curves and gradients a train can work', () => {
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1];
      const b = samples[i];
      expect(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 5)).toBeLessThan(0.08);
      expect(Math.acos(Math.min(1, a.tx * b.tx + a.ty * b.ty + a.tz * b.tz))).toBeLessThan(0.055);
      expect(Math.abs(b.y - a.y) / 5).toBeLessThan(0.045);
    }
  });

  it('starts on stabling line 1, with the whole train on the track the inbound run left it on', () => {
    for (const back of [0, 20, 40, TRAIN_CONSTANTS.lengthM]) {
      const p = exit.spline.sampleAt(yard.s - back);
      const q = route.spline.sampleAt(route.stopS - TRAIN_CONSTANTS.lengthM + back);
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(1);
      expect(p.y).toBeCloseTo(YARD_RAIL_Y, 2);
    }
  });

  it('keeps to rails that are drawn: the second ramp track, then the spur and the main line', () => {
    for (let s = exit.rampFootS; s < exit.turnoutS - 60; s += 5) {
      const p = exit.spline.sampleAt(s);
      const n = second.plan.nearest(p.x, p.z);
      expect(n.dist).toBeLessThan(0.15);
      expect(Math.abs(second.yAt(n.d) - p.y)).toBeLessThan(0.12);
    }
    for (let s = yard.s; s < exit.rampFootS; s += 5) {
      const p = exit.spline.sampleAt(s);
      expect(Math.min(second.plan.nearest(p.x, p.z).dist, drive.nearest(p.x, p.z).dist)).toBeLessThan(0.4);
    }
  });

  it('joins the track towards Thrippunithura and stops on the usual mark', () => {
    const muttom = stations.find((st) => st.code === 'MUTT')!;
    expect(exit.turnoutClearS).toBeLessThan(mutt.s);
    for (let s = exit.turnoutS + 10; s < mutt.s; s += 10) {
      const a = exit.spline.sampleAt(s);
      const near = Math.min(...samplesNear(exit.worldS(s)).map((b) => Math.hypot(a.x - b.x, a.z - b.z)));
      expect(near).toBeLessThan(0.25);
    }
    const p = exit.spline.sampleAt(mutt.s);
    const q = southbound.sampleAt(muttom.s);
    expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.1);
    expect(p.tx * q.tx + p.tz * q.tz).toBeGreaterThan(0.999);
    expect(exit.worldS(mutt.s)).toBeCloseTo(muttom.s, 0);
  });

  it('passes the washer on the other track', () => {
    for (let d = 0; d <= 18; d += 3) {
      const w = route.spline.sampleAt(route.washS + d);
      const near = Math.min(...samples.map((q) => Math.hypot(q.x - w.x, q.z - w.z)));
      expect(near).toBeGreaterThan(6);
    }
  });
});

describe('Way out of Muttom Yard: driving', () => {
  it('steps up from stabling to yard to spur speed', () => {
    expect(exit.spline.limitAt(yard.s + 2)).toBe(YARD_LIMITS.stabling);
    expect(exit.spline.limitAt(exit.canopyClearS + 10)).toBe(YARD_LIMITS.yard);
    expect(exit.spline.limitAt(exit.rampTopS)).toBe(YARD_LIMITS.spur);
  });

  for (const rain of [false, true]) {
    it(`ATO reaches Muttom on the mark and about on time (${rain ? 'rain' : 'dry'})`, () => {
      const cbtc = new CbtcController();
      const ato = new AtoController();
      const ilk = new YardInterlocking(exit.signals);
      const sim = createInitialPhysicsState(yard.s);
      let done = false;
      for (let tick = 0; tick < 60 * 60 * 12 && !done; tick++) {
        ilk.update(FIXED_DT, sim.s);
        const cb = cbtc.update(sim.s, sim.speedMs, ilk.atpTargetS(sim.s, mutt.s), exit.spline, rain);
        const out = ato.update(FIXED_DT, sim, cb, 1, mutt.s, 10, true);
        const red = ilk.nextRed(sim.s);
        stepPhysics(sim, {
          notch: out.notch, demandMs2: out.demandMs2, grade: exit.spline.sampleAt(sim.s).grade,
          atpIntervention: cb.interventionActive, monsoon: rain, maxS: exit.spline.totalLengthM,
        });
        if (red) expect(sim.s).toBeLessThan(red.s);
        expect(sim.speedMs * 3.6 - exit.spline.limitAt(sim.s)).toBeLessThan(1);
        done = out.requestDoorsOpen;
      }
      console.log(`[YARD OUT ${rain ? 'wet' : 'dry'}]`, sim.elapsedSec.toFixed(0), (sim.s - mutt.s).toFixed(2));
      expect(done).toBe(true);
      expect(Math.abs(sim.s - mutt.s)).toBeLessThan(1.5);
      expect(cbtc.interventionCount).toBe(0);
      expect(Math.abs(sim.elapsedSec - EXIT_SEC)).toBeLessThan(25);
    });
  }
});
