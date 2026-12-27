// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { challenge } from '../registry';
import { FIRST_TRAIN, FirstTrainRules, sightDistanceAt } from '../rules/firsttrain';
import { CbtcController } from '../../sim/cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, stepPhysics } from '../../sim/physics';
import type { Notch } from '../../types';
import { trips } from './driver';

/**
 * Drives First Train Out with a target cruise speed (`topKmh`). When `stopForTrack` is true, stops
 * >= 5 m short of each on-track hazard in sight and presses H; always presses H for beside-track
 * hazards in range. Handles `{ resetS }` bumps and returns final score & bump count.
 */
function simulateFirstTrain(setIndex: number, topKmh: number, stopForTrack = true) {
  const trip = trips.between('ALVA', 'MUTT', true)!;
  const rules = new FirstTrainRules(setIndex);
  const cbtc = new CbtcController();
  const sim = createInitialPhysicsState(trip.stations[0].s);
  const ctx = () => ({ sim, stations: trip.stations, targetIdx: 1, called: false });
  const RATE = [-0.9, -0.603, -0.306, 0, 0.36, 0.68, 1];

  let notch: Notch = 0;
  let since = 0;
  let bumps = 0;
  const maxMs = topKmh / 3.6;

  for (let tick = 0; tick < 60 * 60 * 25; tick++) {
    const cb = cbtc.update(sim.s, sim.speedMs, trip.stations[1].s, trip.spline, false, FIRST_TRAIN.dampBrakeFactor);
    const sight = rules.sightM(ctx());
    const trackItem = rules.items.find((i) => i.onTrack && i.status === 'active' && i.s - sim.s > 0 && i.s - sim.s <= sight);
    const besideItem = rules.items.find((i) => !i.onTrack && i.status === 'active' && i.s - sim.s >= -22 && i.s - sim.s <= sight);

    if (besideItem) {
      rules.key('horn', ctx());
    }
    if (trackItem && stopForTrack && sim.speedMs < 0.05) {
      const gap = trackItem.s - sim.s;
      if (gap >= FIRST_TRAIN.stopShortMinM) {
        rules.key('horn', ctx());
        sim.direction = 1;
      } else {
        // Stopped inside 5 m without bumping: back up slightly, just as a driver would.
        sim.direction = -1;
      }
    }

    since += FIXED_DT;
    if (since >= 0.45) {
      since = 0;
      const muttDist = trip.stations[1].s - sim.s;
      const stopTargetDist = trackItem && stopForTrack
        ? Math.min(muttDist, trackItem.s - sim.s - 8)
        : muttDist;
      if (sim.direction === -1) {
        notch = 1;
      } else {
        const cruiseMs = Math.min(maxMs, cb.permittedSpeedKmh / 3.6 - 0.5);
        const stopMs = Math.sqrt(2 * 0.65 * Math.max(0, stopTargetDist - sim.speedMs * 0.5));
        const target = Math.max(0, Math.min(cruiseMs, stopMs));
        const want = stopTargetDist < 0.5 ? -0.9 : (target - sim.speedMs) * 0.75;
        let best = -3;
        for (let n = -3; n <= 3; n++) if (Math.abs(RATE[n + 3] - want) < Math.abs(RATE[best + 3] - want)) best = n;
        notch = Math.max(-3, Math.min(3, notch + Math.sign(best - notch))) as Notch;
      }
    }
    if (sim.direction === -1 && trackItem && trackItem.s - sim.s >= 7) {
      sim.direction = 1;
      sim.speedMs = 0;
      notch = 0;
    }

    const under = trip.spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
    stepPhysics(sim, {
      notch,
      grade: under.grade,
      radiusM: under.radius,
      atpIntervention: cb.interventionActive,
      monsoon: false,
      maxS: trip.spline.totalLengthM,
      brakeFactor: FIRST_TRAIN.dampBrakeFactor,
    }, FIXED_DT);

    const status = rules.step(ctx(), FIXED_DT);
    if (status === 'done') {
      return { result: rules.result(), bumps, items: rules.items };
    }
    if (typeof status === 'object' && 'resetS' in status) {
      bumps++;
      sim.s = status.resetS;
      sim.speedMs = 0;
      sim.demandMs2 = 0;
      sim.accelMs2 = 0;
      notch = 0;
    }
  }
  throw new Error('First Train Out did not finish within 25 minutes');
}

describe('First Train Out', () => {
  it('grows sight from 120 m at Aluva to 300 m at Muttom', () => {
    expect(sightDistanceAt(FIRST_TRAIN.alvaS)).toBe(120);
    expect(sightDistanceAt(FIRST_TRAIN.muttomS)).toBe(300);
    expect(sightDistanceAt((FIRST_TRAIN.alvaS + FIRST_TRAIN.muttomS) / 2)).toBeCloseTo(210, 5);
  });

  it('gives B3 0.9 m/s² on the damp rail', () => {
    const sim = createInitialPhysicsState(1000);
    sim.speedMs = 15;
    for (let i = 0; i < 90; i++) {
      stepPhysics(sim, {
        notch: -3, grade: 0, atpIntervention: false, monsoon: false, maxS: 5000, brakeFactor: FIRST_TRAIN.dampBrakeFactor,
      }, FIXED_DT);
    }
    expect(Math.abs(sim.demandMs2 + 0.9)).toBeLessThan(0.02);
  });

  it('reaches gold with no bumps on all three sets at 50 km/h', () => {
    expect(challenge('firsttrain').play).toBeTruthy();
    for (const setIdx of [0, 1, 2]) {
      const out = simulateFirstTrain(setIdx, 50, true);
      expect(out.bumps, `set ${setIdx}`).toBe(0);
      expect(out.result.medal, `set ${setIdx}`).toBe('gold');
      expect(out.items.every((i) => i.status === 'cleared')).toBe(true);
    }
  });

  it('bumps at least once on each set when driven at 60 km/h', () => {
    for (const setIdx of [0, 1, 2]) {
      const out = simulateFirstTrain(setIdx, 60, true);
      expect(out.bumps, `set ${setIdx}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('requires stopping at least 5 m short and handles beside-track passing reports', () => {
    const rules = new FirstTrainRules(0);
    const trip = trips.between('ALVA', 'MUTT', true)!;
    const firstTrack = rules.items.find((i) => i.onTrack)!;
    const tooClose = { sim: { ...createInitialPhysicsState(firstTrack.s - 3), speedMs: 0 }, stations: trip.stations, targetIdx: 1, called: false };
    expect(rules.key('horn', tooClose)).toContain('at least 5 m');
    expect(firstTrack.status).toBe('active');

    const goodStop = { sim: { ...createInitialPhysicsState(firstTrack.s - 8), speedMs: 0 }, stations: trip.stations, targetIdx: 1, called: false };
    expect(rules.key('horn', goodStop)).toContain('+25 s');
    expect(firstTrack.status).toBe('cleared');

    const beside = rules.items.find((i) => !i.onTrack)!;
    const passing = { sim: { ...createInitialPhysicsState(beside.s - 10), speedMs: 12 }, stations: trip.stations, targetIdx: 1, called: false };
    expect(rules.key('horn', passing)).toContain('Reported');
    expect(beside.status).toBe('cleared');
  });
});
