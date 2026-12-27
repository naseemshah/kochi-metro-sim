// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { challenge } from '../registry';
import { FIRST_TRAIN, FirstTrainRules, sightDistanceAt, type HazardPlace } from '../rules/firsttrain';
import { CbtcController } from '../../sim/cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, stepPhysics } from '../../sim/physics';
import type { Notch } from '../../types';
import { trips } from './driver';

const trip = trips.between('ALVA', 'MUTT', true)!;
const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);

/** The same run for the same seed (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The context with the train at `s`, going `kmh`, with the cursor on a hazard or on nothing. */
const at = (s: number, kmh: number, pointedAt: number | null = null) => ({
  sim: { ...createInitialPhysicsState(s), speedMs: kmh / 3.6 },
  stations: trip.stations, targetIdx: 1, called: false, pointedAt,
});

const first = (rules: FirstTrainRules, place: HazardPlace) => rules.items.find((i) => i.place === place)!;

/** Gets the hazards before `s` out of the way. */
const clearBefore = (rules: FirstTrainRules, s: number): void => {
  for (const it of rules.items) if (it.s < s) rules.key('horn', at(it.s - 30, 10, it.id));
};

/** Cruises at `topKmh`, slows when a hazard comes in sight, reports it without stopping, and goes on. */
function drive(seed: number, topKmh: number) {
  const rules = new FirstTrainRules(seeded(seed));
  const cbtc = new CbtcController();
  const sim = createInitialPhysicsState(trip.stations[0].s);
  const RATE = [-0.9, -0.603, -0.306, 0, 0.36, 0.68, 1];
  let notch: Notch = 0;
  let since = 0;
  let bumps = 0;
  let stops = 0;

  for (let tick = 0; tick < 60 * 60 * 25; tick++) {
    const ctx = { sim, stations: trip.stations, targetIdx: 1, called: false };
    const cb = cbtc.update(sim.s, sim.speedMs, trip.stations[1].s, trip.spline, false, FIRST_TRAIN.dampBrakeFactor);
    const seen = rules.items.find((i) => i.status === 'active' && i.s - sim.s <= rules.sightM(ctx));
    if (seen && sim.speedMs * 3.6 < FIRST_TRAIN.reportKmh) rules.key('horn', { ...ctx, pointedAt: seen.id });

    since += FIXED_DT;
    if (since >= 0.45) {
      since = 0;
      const left = trip.stations[1].s - sim.s;
      const cruise = Math.min(topKmh / 3.6, cb.permittedSpeedKmh / 3.6 - 0.5, seen ? 12 / 3.6 : Infinity);
      const target = Math.max(0, Math.min(cruise, Math.sqrt(2 * 0.65 * Math.max(0, left - sim.speedMs * 0.5))));
      const want = left < 0.5 ? -0.9 : (target - sim.speedMs) * 0.75;
      let best = -3;
      for (let n = -3; n <= 3; n++) if (Math.abs(RATE[n + 3] - want) < Math.abs(RATE[best + 3] - want)) best = n;
      notch = Math.max(-3, Math.min(3, notch + Math.sign(best - notch))) as Notch;
    }

    const under = trip.spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
    const moving = sim.speedMs > 0.05;
    stepPhysics(sim, {
      notch, grade: under.grade, radiusM: under.radius, atpIntervention: cb.interventionActive,
      monsoon: false, maxS: trip.spline.totalLengthM, brakeFactor: FIRST_TRAIN.dampBrakeFactor,
    }, FIXED_DT);
    if (moving && sim.speedMs <= 0.05) stops++;

    const status = rules.step(ctx, FIXED_DT);
    if (status === 'done') return { result: rules.result(), bumps, stops, items: rules.items };
    if (typeof status === 'object' && 'resetS' in status) {
      bumps++;
      sim.s = status.resetS;
      sim.speedMs = sim.demandMs2 = sim.accelMs2 = 0;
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

  it('has the line to itself', () => {
    expect(challenge('firsttrain').play!.setup!.alone).toBe(true);
    expect(challenge('boat').play!.setup!.alone).toBeUndefined();
  });

  it('lays six hazards at random, on both tracks and beside them, clear of the platforms', () => {
    const layouts = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const items = new FirstTrainRules(seeded(seed)).items;
      const count = (p: HazardPlace) => items.filter((i) => i.place === p).length;
      expect([count('own'), count('other'), count('beside')]).toEqual([3, 2, 1]);
      items.forEach((it, i) => {
        expect(FIRST_TRAIN.stretches.some(([from, to]) => it.s >= from && it.s <= to)).toBe(true);
        for (const st of trips.standard('full').stations) expect(it.s < st.s - 100 || it.s > st.s + 45).toBe(true);
        if (i > 0) expect(it.s - items[i - 1].s).toBeGreaterThanOrEqual(FIRST_TRAIN.minGapM - 1);
      });
      layouts.add(items.map((i) => `${i.kind}${i.place}${i.s}`).join());
    }
    expect(layouts.size).toBe(300);
    const play = challenge('firsttrain').play!;
    const run = () => JSON.stringify((play.createRules({} as never) as FirstTrainRules).items);
    expect(run()).not.toBe(run());
  });

  it('takes a report only from the cursor on a hazard in sight, below 15 km/h, without a stop', () => {
    for (const place of ['own', 'other', 'beside'] as const) {
      const rules = new FirstTrainRules(seeded(5));
      const it = first(rules, place);
      clearBefore(rules, it.s);
      expect(rules.key('horn', at(it.s - 60, 10))).toContain('Put the cursor on a hazard');
      expect(rules.key('horn', at(it.s - 400, 10, it.id))).toContain('Put the cursor on a hazard');
      expect(rules.key('horn', at(it.s - 60, 15, it.id))).toContain('Too fast');
      expect(it.status).toBe('active');
      expect(rules.key('horn', at(it.s - 60, 14.9, it.id))).toContain('Reported');
      expect(it.status).toBe('cleared');
      expect(rules.key('horn', at(it.s - 60, 10, it.id))).toContain('Already');
      expect(rules.step(at(it.s + 1, 10), FIXED_DT)).toBe('running');
    }
  });

  it('says nothing of a hazard until it has been passed', () => {
    for (const place of ['own', 'other', 'beside'] as const) {
      const rules = new FirstTrainRules(seeded(5));
      const it = first(rules, place);
      clearBefore(rules, it.s);
      const told = () => JSON.stringify(rules.hud(at(it.s, 40))).toLowerCase().includes(it.label.toLowerCase());
      for (const gap of [200, 60, 5, 0.5]) {
        rules.step(at(it.s - gap, 40), FIXED_DT);
        expect(told(), `${place} ${gap} m ahead`).toBe(false);
      }
      rules.step(at(it.s + 11, 40), FIXED_DT);
      expect(told(), `${place} passed`).toBe(true);
      expect(it.status).toBe(place === 'own' ? 'bumped' : 'missed');
    }
    expect('hint' in new FirstTrainRules()).toBe(false);
  });

  it('reaches gold at 50 km/h without a bump or a stop on the way, wherever the hazards are', () => {
    for (const seed of SEEDS) {
      const out = drive(seed, 50);
      expect(out.bumps, `seed ${seed}`).toBe(0);
      expect(out.stops, `seed ${seed}`).toBe(1);
      expect(out.items.every((i) => i.status === 'cleared')).toBe(true);
      expect(out.result.medal, `seed ${seed} ${out.result.figure}`).toBe('gold');
    }
  });

  it('is too fast at 65 km/h: most runs hit something', () => {
    const hit = SEEDS.filter((seed) => drive(seed, 65).bumps > 0).length;
    expect(hit).toBeGreaterThan(SEEDS.length / 2);
  });
});
