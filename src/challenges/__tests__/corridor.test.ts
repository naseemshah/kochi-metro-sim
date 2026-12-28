// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CbtcController } from '../../sim/cbtc';
import { challenge } from '../registry';
import { CORRIDOR, CROWDED, CorridorRules, WET, WORK, turnsOf, wetAt } from '../rules/corridor';
import type { RulesContext } from '../types';
import { world } from './driver';

const make = (): CorridorRules => new CorridorRules(world.trip);
const trip = world.trip('TRPT', 'LSSE', true);
const ctx = (s: number, sim: object = {}, over: object = {}) => ({
  stations: trip.stations, targetIdx: 1, called: false, protecting: false, ...over,
  sim: { s, speedMs: 15, demandMs2: 0, notch: 0, sliding: false, doorTarget: 0, doorProgress: 0, ...sim },
}) as unknown as RulesContext;
const run = (rules: CorridorRules, sec: number, c: RulesContext): void => {
  for (let i = 0; i < Math.round(sec * 60); i++) rules.step(c, 1 / 60);
};
const box = (rules: CorridorRules): number => (rules.save() as { box: number }).box;

describe('Green Corridor', () => {
  it('has the turns the card promises, and slopes where the rail is wet', () => {
    const turns = turnsOf(trip.spline, trip.stations[1].s);
    const tight = turns.filter((t) => t.kmh <= 45);
    expect(tight).toHaveLength(11);
    expect(turns.filter((t) => t.kmh === 40)).toHaveLength(9);
    expect(challenge('corridor').hard[0]).toMatch(/^Eleven /);
    expect(WET).toHaveLength(5);
    for (const w of WET) {
      let steepest = 0;
      for (let s = w.from; s <= w.to; s += 10) steepest = Math.max(steepest, Math.abs(trip.spline.sampleAt(s).grade));
      expect(steepest, String(w.from)).toBeGreaterThan(0.017);
    }
  });

  it('says of each wet slope what is true of the track', () => {
    const at = (w: { from: number; to: number }): number[] =>
      turnsOf(trip.spline, 13000).filter((t) => t.kmh <= 45 && t.from >= w.from && t.from <= w.to + 15).map((t) => t.kmh);
    expect(WET.map(at)).toEqual([[40, 40], [45], [40], [45], []]);
    const rise = WET.map((w) => Math.sign(trip.spline.sampleAt(w.to).y - trip.spline.sampleAt(w.from).y));
    expect(rise.slice(1)).toEqual([-1, 1, -1, 1]);
  });

  it('charges the box for slides, full brakes and jolts, each once', () => {
    const rules = make();
    run(rules, 2, ctx(2800, { sliding: true }));
    expect(box(rules)).toBeCloseTo(94, 1);
    run(rules, 1, ctx(3600, { sliding: true }));
    expect(box(rules)).toBeCloseTo(94, 1);
    run(rules, 3, ctx(3600, { notch: -3 }));
    expect(box(rules)).toBeCloseTo(93, 1);
    run(rules, 1, ctx(3600));
    run(rules, 1, ctx(3600, { notch: -4 }));
    run(rules, 1, ctx(3600, { notch: -4 }, { protecting: true }));
    expect(box(rules)).toBeCloseTo(83, 1);
    run(rules, 1, ctx(3600));
    run(rules, 1, ctx(3600, {}, { protecting: true }));
    expect(box(rules)).toBeCloseTo(73, 1);
    run(rules, 60, ctx(2800, { sliding: true }));
    expect(box(rules)).toBe(0);
  });

  it('starts the clock when the train first moves, and stops it when the doors open', () => {
    const rules = make();
    run(rules, 5, ctx(127, { speedMs: 0 }));
    run(rules, 5, ctx(200));
    run(rules, 5, ctx(300, { speedMs: 0 }));
    run(rules, 5, ctx(trip.stations[1].s, { speedMs: 0 }, { called: true }));
    expect(rules.result().figure).toBe('0:10');
    expect(rules.step(ctx(trip.stations[1].s, { speedMs: 0, doorProgress: 1 }, { called: true }), 1 / 60)).toBe('done');
  });

  it('lifts the limit at a platform only for a horn that is heard in time', () => {
    const rules = make();
    const p = rules.platforms[1];
    const mid = (p.from + p.to) / 2;
    expect(p.st.code).toBe('KDVN');
    expect(rules.spline().limitAt(mid)).toBe(CORRIDOR.platformKmh);
    rules.step(ctx(6000), 1 / 60);
    expect(rules.key('horn', ctx(p.from - 400))).toContain('Too far');
    expect(rules.spline().limitAt(mid)).toBe(CORRIDOR.platformKmh);
    expect(rules.hint(ctx(p.from - 290))).toContain('horn');
    expect(rules.key('horn', ctx(p.from - 200))).toContain('Kadavanthra is clear');
    expect(rules.spline().limitAt(mid)).toBe(80);
    expect(rules.hint(ctx(p.from - 190))).toBeUndefined();
    // Pressed again it is only a horn
    expect(rules.key('horn', ctx(p.from - 150))).toBeNull();
    const last = rules.platforms[2];
    rules.step(ctx(last.from - 90), 1 / 60);
    expect(rules.key('horn', ctx(last.from - 80))).toBeNull();
    expect(rules.spline().limitAt(last.from + 20)).toBe(CORRIDOR.platformKmh);
    expect(rules.spline().limitAt(WORK.from + 50)).toBe(WORK.kmh);
    expect(trip.spline.limitAt(WORK.from + 50)).toBe(80);
  });

  it('leaves at least five seconds to sound the horn before the protection would step in', () => {
    const rules = make();
    const cbtc = new CbtcController();
    const at = rules.platforms[1].from - CORRIDOR.hornFrom + 5 * (80 / 3.6);
    expect(at).toBeLessThan(rules.platforms[1].from - CORRIDOR.hornTo);
    expect(cbtc.update(at, 80 / 3.6, trip.stations[1].s, rules.spline(), false, 1).interventionActive).toBe(false);
  });

  it('gives a permitted speed that never drops faster than the brakes can follow', () => {
    const rules = make();
    const cbtc = new CbtcController();
    const end = trip.stations[1].s;
    const allowed = (s: number): number => cbtc.update(s, 0, end, rules.spline(), false, rules.trouble(ctx(s)).atpShare).permittedSpeedKmh / 3.6;
    let before = allowed(130);
    for (let s = 135; s < end; s += 5) {
      const now = allowed(s);
      // B2 on dry rail, and what the wet rail holds
      const rate = (before ** 2 - now ** 2) / 10;
      expect(rate, `at ${s}`).toBeLessThan(wetAt(s - 2.5) ? CORRIDOR.grip : 0.95);
      before = now;
    }
  });

  it('keeps a checkpoint at Vyttila, with the time and the box as they were', () => {
    const rules = make();
    run(rules, 300, ctx(4900));
    expect(rules.step(ctx(rules.platforms[0].st.s + 1, { speedMs: 14 }), 1 / 60)).toEqual({ checkpoint: 1 });
    const kept = rules.save();
    run(rules, 20, ctx(6200, { sliding: true }));
    rules.load(kept);
    expect(box(rules)).toBe(100);
    expect(rules.start(1)).toMatchObject({ s: rules.platforms[0].st.s, targetIdx: 1, speedMs: 40 / 3.6 });
    expect(rules.step(ctx(5300), 1 / 60)).toBe('running');
  });

  it('fails only a train that passes the red signal at Town Hall', () => {
    const end = trip.stations[1].s;
    expect(make().step(ctx(end + 13), 1 / 60)).not.toHaveProperty('failed');
    const rules = make();
    rules.step(ctx(6000), 1 / 60);
    expect(rules.step(ctx(end + 15), 1 / 60)).toHaveProperty('failed');
  });

  it('needs both the time and the box for each medal', () => {
    const rules = make();
    const set = (t: number, b: number): string | null => {
      rules.load({ ...(rules.save() as object), horn: CROWDED.map(() => 'clear'), t, box: b });
      return rules.result().medal;
    };
    const { gold, silver, bronze } = CORRIDOR.medals;
    expect([set(gold.sec, gold.box), set(gold.sec + 1, gold.box), set(gold.sec, gold.box - 1)]).toEqual(['gold', 'silver', 'silver']);
    expect([set(silver.sec + 1, 100), set(600, silver.box - 1), set(bronze.sec, bronze.box)]).toEqual(['bronze', 'bronze', 'bronze']);
    expect([set(bronze.sec + 1, 100), set(600, bronze.box - 1)]).toEqual([null, null]);
    expect(set(bronze.sec + 1, 100)).toBeNull();
    for (const [t, b] of [[600, 10], [2000, 100], [900, 70], [800, 90]]) {
      set(t, b);
      expect(rules.result().tip).toBeTruthy();
    }
  });

  it('shows what is coming on the strip, within its length', () => {
    const rules = make();
    for (let s = 130; s < trip.stations[1].s; s += 137) {
      const { strip } = rules.hud(ctx(s));
      for (const m of strip!.marks) {
        expect(m.from).toBeGreaterThanOrEqual(0);
        expect(m.to).toBeLessThanOrEqual(CORRIDOR.stripM);
        expect(m.to).toBeGreaterThanOrEqual(m.from);
      }
    }
    const kinds = rules.hud(ctx(9300)).strip!.marks.map((m) => m.kind);
    expect(kinds).toEqual(expect.arrayContaining(['wet', 'work', 'horn']));
  });

  it('can be played', () => {
    const { play } = challenge('corridor');
    expect(play?.setup).toMatchObject({ from: 'TRPT', to: 'LSSE', north: true, nonStop: true });
    expect(play?.parts).toHaveLength(2);
    // It is not known to have happened here, and the story must not say so
    expect(play?.story[0].lines.join(' ')).toMatch(/what if/i);
  });
});
