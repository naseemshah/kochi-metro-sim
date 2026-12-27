// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { challenge } from '../registry';
import { TEA, TeaRules, spillLimit } from '../rules/tea';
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
  return { ...rules.result(), tea: Number.parseInt(rules.result().figure, 10) };
}

/** Holds one demand, speed and curve for a while on a glass that has just set off. */
function hold(demandMs2: number, sec: number, speedMs = 8, bendM = Infinity) {
  const rules = new TeaRules();
  rules.doorsShut();
  const ctx = { sim: { speedMs, demandMs2, doorsOpen: false, doorTarget: 0, doorProgress: 0 }, stations, targetIdx: 1, called: false, bendM } as unknown as RulesContext;
  for (let i = 0; i < sec * 60; i++) rules.step(ctx, 1 / 60);
  return rules.glass;
}

describe('The Chaya Test', () => {
  it('plays the run the page describes', () => {
    expect(challenge('tea').play?.setup).toMatchObject({ ...setup, cabOnly: true });
  });

  it('gives gold to a careful driver, silver to a slow one and bronze to one who uses P3', () => {
    expect(run(DRIVERS.careful).medal).toBe('gold');
    expect(run(DRIVERS.novice)).toMatchObject({ medal: 'silver' });
    const brisk = run(DRIVERS.good);
    expect(brisk.medal).toBe('bronze');
    expect(brisk.tip).toContain('P3');
  });

  it('spills at P3 and B3, and not on a 40 km/h curve taken at 40', () => {
    expect(hold(1.0, 6).tea).toBeLessThan(97);
    expect(hold(-1.1, 6).tea).toBeLessThan(97);
    expect(hold(0, 10, 0, 120).tea).toBe(100);
    // Settled, the curve alone stays under the rim
    const g = hold(0, 10, 40 / 3.6, 121);
    expect(Math.abs(g.across)).toBeLessThan(spillLimit(100));
    expect(g.across).toBeGreaterThan(0);
    expect(hold(0, 10, 40 / 3.6, -121).across).toBeLessThan(0);
  });

  it('is slower to spill as the glass empties, and never goes below nothing', () => {
    expect(spillLimit(50)).toBeGreaterThan(spillLimit(100));
    expect(hold(-6, 120).tea).toBe(0);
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
    expect(rules.glass.tea).toBeLessThan(97);
    rules.load(saved);
    expect(rules.glass).toMatchObject({ tea: 100, along: 0, across: 0 });
    rules.pass();
    expect(rules.glass.tea).toBe(100 - TEA.passed.tea);
  });
});
