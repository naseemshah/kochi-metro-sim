// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { createInitialPhysicsState, stepPhysics } from '../../sim/physics';
import { stopPoints } from '../../sim/scoring';
import { CLEAR_SIGHT_M } from '../../sim/weather';
import type { Notch } from '../../types';
import { challenge } from '../registry';
import { EDAVAPATHI, EdavapathiRules, LEGS, MAX_POINTS } from '../rules/edavapathi';
import type { RulesContext } from '../types';
import { DRIVERS, driveChallenge, trips } from './driver';

const setup = challenge('edavapathi').play!.setup!;
const RATE: Record<string, number> = { B1: 0.374, B2: 0.737, B3: 1.1, P1: 0.36, P2: 0.68, P3: 1 };

describe('Edavapathi', () => {
  it('is won by a driver who asks no more than the rail gives', () => {
    const rules = new EdavapathiRules();
    const r = driveChallenge(rules, setup, { ...DRIVERS.careful, brakes: 3, feelsGrip: true });
    expect(r.status).toBe('done');
    expect(r.stops).toHaveLength(5);
    expect(r.atp).toBe(0);
    expect(r.slideSec).toBe(0);
    expect(rules.result().medal).toBe('gold');
  });

  it('gives no silver to one who brakes as if the rail were dry', () => {
    for (const d of [DRIVERS.good, { ...DRIVERS.good, brake: 0.8 }]) {
      const rules = new EdavapathiRules();
      const r = driveChallenge(rules, setup, d);
      expect(r.slideSec).toBeGreaterThan(3);
      const medal = rules.result().medal;
      expect(typeof r.status === 'object' || medal === null || medal === 'bronze', `${JSON.stringify(r)} ${medal}`).toBe(true);
    }
  });

  it('leaves the braking to the driver', () => {
    // How fast one who never brakes passes the red signal after the first leg
    const passes = (noAutoBrake: boolean): number => {
      const rules = new EdavapathiRules();
      let kmh = 0;
      const step = rules.step.bind(rules);
      rules.step = (c, dt) => {
        kmh = c.sim.speedMs * 3.6;
        return step(c, dt);
      };
      driveChallenge(rules, { ...setup, noAutoBrake }, { ...DRIVERS.good, brakes: 0 });
      return kmh;
    };
    expect(passes(true)).toBeGreaterThan(passes(false) + 30);
  });

  it('tells the truth about the notches that hold', () => {
    for (const leg of LEGS) {
      for (const [notch, rate] of Object.entries(RATE)) {
        const said = leg.holds === 'every notch' || leg.holds.split(' and ').some((h) => h[0] === notch[0] && h[1] >= notch[1]);
        expect(rate <= leg.grip, `${leg.weather} ${notch}`).toBe(said);
      }
    }
  });

  it('lets a sliding train take hold again half a second after easing off', () => {
    const sim = createInitialPhysicsState(0);
    sim.speedMs = 15;
    const run = (notch: Notch, sec: number) => {
      const v = sim.speedMs;
      for (let i = 0; i < sec * 60; i++) stepPhysics(sim, { notch, grade: 0, radiusM: 0, atpIntervention: false, monsoon: false, maxS: 9999, grip: 0.55 });
      return (v - sim.speedMs) / sec;
    };
    run(-3, 2);
    expect(sim.sliding).toBe(true);
    const sliding = run(-3, 3);
    run(-1, 2);
    expect(sim.sliding).toBe(false);
    const holding = run(-1, 3);
    // Asking for half a brake gives nearly as much as a full one that slides, and it stays in hand
    expect(sliding).toBeLessThan(0.45);
    expect(holding).toBeGreaterThan(0.35);
  });

  const { stations } = trips.between('EDAP', 'LSSE')!;
  const ctx = (idx: number, over: object = {}, sim: object = {}) => ({
    stations, targetIdx: idx, called: false, ...over, sim: { s: stations[idx].s - 300, speedMs: 10, demandMs2: 0, sliding: false, doorTarget: 0, doorProgress: 0, ...sim },
  }) as unknown as RulesContext;

  it('charges five points for each slide longer than three seconds, and weighs the stops', () => {
    const rules = new EdavapathiRules();
    rules.doorsShut();
    const slide = (sec: number) => {
      for (let i = 0; i < sec * 60; i++) rules.step(ctx(5, {}, { sliding: true }), 1 / 60);
      rules.step(ctx(5), 1 / 60);
    };
    slide(2);
    slide(5);
    slide(4);
    rules.step(ctx(5, { called: true }, { s: stations[5].s + 1.5, speedMs: 0, doorTarget: 1 }), 1 / 60);
    expect((rules.save() as { points: number[] }).points[4]).toBe(20 * 5 - 10);
    expect(MAX_POINTS).toBe(375);
    expect([0.4, 0.9, 1.5, 3, 6, 11, 19, 21].map(stopPoints)).toEqual([25, 23, 20, 16, 11, 6, 2, 0]);
  });

  it('fails a train that passes the red signal, and keeps the points of the stops before', () => {
    const rules = new EdavapathiRules();
    rules.doorsShut();
    rules.step(ctx(1, { called: true }, { s: stations[1].s, speedMs: 0, doorTarget: 1 }), 1 / 60);
    rules.doorsShut();
    const at = rules.save();
    expect(rules.step(ctx(2, {}, { s: stations[2].s + EDAVAPATHI.signalM - 1 }), 1 / 60)).toBe('running');
    expect(rules.step(ctx(2, {}, { s: stations[2].s + EDAVAPATHI.signalM + 1 }), 1 / 60)).toMatchObject({ failed: expect.stringContaining('red signal') });
    rules.load(at);
    expect((rules.save() as { points: unknown[] }).points.slice(0, 2)).toEqual([25, null]);
    rules.pass();
    expect((rules.save() as { points: unknown[] }).points.slice(0, 2)).toEqual([25, 0]);
  });

  it('scores the furthest the train went, however it backs up', () => {
    const rules = new EdavapathiRules();
    rules.doorsShut();
    rules.step(ctx(1, {}, { s: stations[1].s + 6 }), 1 / 60);
    rules.step(ctx(1, { called: true }, { s: stations[1].s - 0.1, speedMs: 0, doorTarget: 1 }), 1 / 60);
    expect((rules.save() as { points: number[]; off: number[] }).points[0]).toBe(11);
    rules.doorsShut();
    rules.step(ctx(2, { called: true }, { s: stations[2].s - 3, speedMs: 0, doorTarget: 1 }), 1 / 60);
    expect((rules.save() as { off: number[] }).off[1]).toBeCloseTo(-3);
  });

  it('says what is coming before the train leaves, and changes the sky only after that', () => {
    const rules = new EdavapathiRules();
    rules.doorsShut();
    const standing = ctx(1, { called: true }, { s: stations[1].s, speedMs: 0, doorTarget: 1 });
    expect(rules.hud(standing).note).toBe(LEGS[1].call);
    expect(rules.sky(standing).rain).toBe(0);
    expect(rules.sky(ctx(2, {}, { s: stations[1].s })).rain).toBe(0);
    expect(rules.trouble(ctx(5)).grip).toBe(0.5);
  });

  it('turns from one weather into the next little by little, well before the platform hides', () => {
    for (let to = 2; to < stations.length; to++) {
      const rules = new EdavapathiRules();
      rules.doorsShut();
      const at = (s: number) => rules.sky(ctx(to, {}, { s }));
      const from = stations[to - 1].s;
      const sight = (s: number) => at(s).sightM ?? CLEAR_SIGHT_M;
      // Half a second at 60 km/h changes nothing one could point at
      for (let s = from; s < stations[to].s; s += 8) {
        expect(Math.abs(at(s + 8).rain - at(s).rain), `rain, ${LEGS[to - 1].weather}`).toBeLessThan(0.02);
        expect(sight(s + 8) / sight(s), `sight, ${LEGS[to - 1].weather}`).toBeGreaterThan(0.95);
      }
      const { rain, sightM } = LEGS[to - 1];
      expect(at(stations[to].s - sightM!)).toEqual({ rain, sightM });
      // Standing at the platform it stays as it was on the way in
      expect(rules.sky(ctx(to, { called: true }, { s: stations[to].s }))).toEqual({ rain, sightM });
    }
  });

  it('can be played', () => {
    expect(challenge('edavapathi').play?.setup).toMatchObject({ from: 'EDAP', to: 'LSSE', doorsOpen: true, noAutoBrake: true });
  });
});
