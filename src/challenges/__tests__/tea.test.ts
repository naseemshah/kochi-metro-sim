// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { challenge } from '../registry';
import { GLASS, slopeToRim } from '../../sim/teaSlosh';
import { TEA, TeaRules } from '../rules/tea';
import type { RulesContext } from '../types';
import { DRIVERS, driveChallenge, trips, type Driver } from './driver';

const setup = { from: 'LSSE', to: 'VYTL', north: false, weather: 'day', doorsOpen: true } as const;
const stations = trips.between('LSSE', 'VYTL')!.stations;

function run(d: Driver) {
  const rules = new TeaRules();
  const r = driveChallenge(rules, setup, d);
  expect(r.status).toBe('done');
  expect(r.atp).toBe(0);
  expect(r.stops.map((s) => s.code)).toEqual(['MGRD', 'MACE', 'ERNS', 'KDVN', 'ELMK', 'VYTL']);
  return { ...rules.result(), tea: Number.parseFloat(rules.result().figure) };
}

/** Holds one demand, speed and curve for a while on a glass that has just set off. The demand comes on as the train lets it. */
function hold(demandMs2: number, sec: number, speedMs = 8, bendM = Infinity) {
  const rules = new TeaRules();
  rules.doorsShut();
  const sim = { speedMs, demandMs2: 0, doorsOpen: false, doorTarget: 0, doorProgress: 0 };
  const ctx = { sim, stations, targetIdx: 1, called: false, bendM } as unknown as RulesContext;
  for (let i = 0; i < sec * 60; i++) {
    sim.demandMs2 = Math.sign(demandMs2) * Math.min(Math.abs(demandMs2), i / 60);
    rules.step(ctx, 1 / 60);
  }
  return { ...rules.glass, lean: Math.hypot(rules.glass.along, rules.glass.across), rules, ctx };
}

describe('The Chaya Test', () => {
  it('plays the run the page describes', () => {
    expect(challenge('tea').play?.setup).toMatchObject({ ...setup, cabOnly: true });
  });

  it('gives gold to a careful driver, silver to one whose tea has gone cold and bronze to one who uses P3', () => {
    expect(run(DRIVERS.careful).medal).toBe('gold');
    expect(run(DRIVERS.novice)).toMatchObject({ medal: 'silver' });
    const brisk = run(DRIVERS.good);
    expect(brisk.medal).toBe('bronze');
    expect(brisk.tip).toContain('P3');
  });

  it('spills at P3 and B3, and not on a 40 km/h curve taken at 40', () => {
    expect(hold(0.68, 6).tea).toBeGreaterThan(99.9);
    expect(hold(-0.737, 6).tea).toBeGreaterThan(99.7);
    expect(hold(1.0, 6).tea).toBeLessThan(98.5);
    expect(hold(-1.1, 6).tea).toBeLessThan(98.5);
    expect(hold(0, 10, 0, 120).tea).toBe(100);
    // Settled, the curve alone stays under the rim
    const g = hold(0, 10, 40 / 3.6, 121);
    expect(g.lean).toBeLessThan(slopeToRim(100));
    expect(g.across).toBeGreaterThan(0);
    expect(hold(0, 10, 40 / 3.6, -121).across).toBeLessThan(0);
  });

  it('stops spilling once the tea no longer reaches the rim', () => {
    const g = hold(1.0, 30);
    // What still creeps over is too little to see
    expect(g.flow).toBeLessThan(0.03);
    // Level with the rim, to a third of a millimetre
    expect((g.lean - slopeToRim(g.tea)) * GLASS.rimR).toBeLessThan(0.0003);
    // The same push for as long again brings next to nothing over, and a harder one does
    for (let i = 0; i < 30 * 60; i++) g.rules.step(g.ctx, 1 / 60);
    expect(g.tea - g.rules.glass.tea).toBeLessThan(0.5);
    expect(hold(-1.3, 30).tea).toBeLessThan(g.tea);
    expect(hold(-1.3, 30).tea).toBeGreaterThan(75);
  });

  it('never goes below nothing', () => {
    expect(hold(-60, 120).tea).toBeGreaterThanOrEqual(0);
  });

  it('is moved by the shake of the cab, more at speed, and not at all when the train stands', () => {
    const stir = (speedMs: number) => {
      const rules = new TeaRules();
      const ctx = { sim: { speedMs, demandMs2: 0, doorsOpen: false }, stations, targetIdx: 1, called: false, cabSec: 0 } as unknown as RulesContext;
      let most = 0;
      for (let i = 0; i < 1200; i++) {
        ctx.cabSec = i / 60;
        rules.step(ctx, 1 / 60);
        if (i > 600) most = Math.max(most, Math.hypot(rules.glass.along, rules.glass.across));
      }
      return { most, tea: rules.glass.tea };
    };
    expect(stir(0).most).toBe(0);
    expect(stir(22).most).toBeGreaterThan(stir(8).most * 1.5);
    // It stirs the tea, but does not spill it by itself
    expect(stir(22)).toMatchObject({ tea: 100 });
    expect(stir(22).most * GLASS.rimR * 1000).toBeGreaterThan(2.5);
  });

  it('is gold only while it is hot', () => {
    const rules = new TeaRules();
    const at = (t: number) => {
      rules.load({ ...(rules.save() as object), t, arrivedAt: t });
      return rules.result().medal;
    };
    expect(at(TEA.hotSec)).toBe('gold');
    expect(at(TEA.hotSec + 1)).toBe('silver');
  });

  it('comes back from a checkpoint with the tea as it was, still, and charges for a leg left out', () => {
    const rules = new TeaRules();
    rules.doorsShut();
    const saved = rules.save();
    const ctx = { sim: { speedMs: 9, demandMs2: 1, doorsOpen: false }, stations, targetIdx: 1, called: false } as unknown as RulesContext;
    for (let i = 0; i < 600; i++) rules.step(ctx, 1 / 60);
    expect(rules.glass.tea).toBeLessThan(98.5);
    rules.load(saved);
    expect(rules.glass).toMatchObject({ tea: 100, along: 0, across: 0 });
    rules.pass();
    expect(rules.glass.tea).toBe(100 - TEA.passed.tea);
  });
});
