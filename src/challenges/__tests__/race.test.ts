// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FIXED_DT, createInitialPhysicsState } from '../../sim/physics';
import { GHOST_CHECK, GHOST_HZ, GhostBook, ghostAt, ghostTimeAt, type Ghost } from '../ghost';
import { challenge } from '../registry';
import { PACE_STYLE, driveRace, paceGhost, type RaceStyle } from '../rules/paceTrain';
import { RACE, RaceRules, bendsOf, raceClock } from '../rules/race';
import type { RulesContext } from '../types';
import { trips } from './driver';

const trip = trips.between('MACE', 'VYTL')!;
const { spline, stations } = trip;
const drive = (style: Partial<RaceStyle>, rival: Ghost | null = null) => driveRace(spline, stations, { ...PACE_STYLE, brake: 0.6, leverSec: 0.35, ...style }, rival);

function memory(text: string | null = null) {
  let kept = text;
  return { getItem: () => kept, setItem: (_: string, v: string) => void (kept = v), get text() { return kept; } };
}

describe('Night Race, driven', () => {
  const boards = drive({ push: [0.5, 0.5] });
  const brisk = drive({ push: [1.0, 1.1] });
  const wild = drive({ push: [1.5, 1.5], reckless: true });

  it('gives nothing for keeping to the boards, and nothing for flat out', () => {
    expect(boards.wear.wheels).toBeLessThan(0.02);
    expect(boards.result().medal).toBeNull();
    expect(wild.wear.trips).toBeGreaterThan(0);
    expect(wild.total).toBeGreaterThan(boards.total);
    expect(wild.result().medal).toBeNull();
    expect(brisk.wear.trips).toBe(0);
    expect(brisk.result().medal).toBe('silver');
    expect(brisk.total).toBeLessThan(boards.total - 10);
  });

  it('is lost by a little too much as well as by a little too little', () => {
    expect(drive({ push: [1.7, 1.7] }).total).toBeGreaterThan(brisk.total + 10);
    expect(drive({ push: [1.0, 1.1], reckless: true }).total).toBeGreaterThan(brisk.total + 10);
  });

  it('lets different ways of driving end close together', () => {
    const times = [drive({ push: [1.2, 0.9] }), drive({ push: [0.9, 1.3], stop: 'ELMK' }), drive({ push: [1.1, 0.9], stop: 'ERNS' }), brisk].map((r) => r.total);
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(10);
  });

  it('can be won in gold at every stop, by a very good driver', () => {
    for (const stop of ['ERNS', 'KDVN', 'ELMK']) {
      const best = Math.min(...([[0.9, 0.9], [0.9, 1.3], [0.9, 1.5]] as Array<[number, number]>).map((push) => drive({ push, brake: 0.85, stop, leverSec: undefined }).total));
      expect(best, stop).toBeLessThan(RACE.medals.gold);
      expect(best, stop).toBeGreaterThan(RACE.medals.gold - 8);
    }
  });

  it('makes the one stop worth its time', () => {
    const none = drive({ push: [1.0, 1.0], stop: null });
    expect(none.pitted).toBe(false);
    expect(none.total).toBeCloseTo(none.t + RACE.noStopSec);
    expect(none.total).toBeGreaterThan(brisk.total);
    expect(none.result().details.join()).toContain('No stop made');
  });

  it('starts everyone against a pace train that wins bronze at best', () => {
    const pace = paceGhost(spline, stations);
    expect(pace.pace).toBe(true);
    expect(pace.totalSec).toBeGreaterThan(RACE.medals.silver);
    expect(pace.totalSec).toBeLessThan(RACE.medals.bronze);
  });

  it('gives the same race for the same driving', () => {
    expect(drive({ push: [1.0, 1.1] }).ghost()).toEqual(brisk.ghost());
  });
});

describe('ghost', () => {
  const run = drive({ push: [1.1, 1.1] });
  const g = run.ghost();

  it('follows the drive it was made from', () => {
    expect(g.s.length).toBeCloseTo(run.t * GHOST_HZ, -1);
    expect(ghostAt(g, -2).s).toBeCloseTo(stations[0].s, 1);
    for (let t = 0; t < run.t - 1; t += 7.3) {
      const now = ghostAt(g, t);
      const soon = ghostAt(g, t + 0.1);
      expect(Math.abs(soon.s - now.s - now.speedMs * 0.1)).toBeLessThan(0.12);
    }
    const t = ghostTimeAt(g, 21000)!;
    expect(ghostAt(g, t).s).toBeCloseTo(21000, 0);
    expect(ghostTimeAt(g, 99999)).toBeNull();
  });

  it('rolls on past the line and out of the way', () => {
    const [a, b] = [ghostAt(g, run.t + 1), ghostAt(g, run.t + 30)];
    expect(a.s).toBeGreaterThan(stations[4].s);
    expect(b.s).toBeGreaterThan(a.s + 50);
    expect(b.speedMs).toBe(0);
  });

  it('shows a train that stopped itself', () => {
    expect(drive({ push: [1.5, 1.5], reckless: true }).ghost().f.some((f) => f & GHOST_CHECK)).toBe(true);
  });

  it('tells how far in front the player is', () => {
    const slow = drive({ push: [0.5, 0.5] }).ghost();
    const again = drive({ push: [1.0, 1.1] }, slow);
    expect(again.result().details[0]).toContain('in front of your best drive');
    expect(again.lead(stations[4].s - 5)!).toBeGreaterThan(5);
  });

  it('is kept only when it is quicker, and survives a reload', () => {
    const disk = memory();
    const book = new GhostBook(disk);
    expect(book.offer(g)).toBe(true);
    expect(book.offer({ ...g, totalSec: g.totalSec + 1 })).toBe(false);
    expect(new GhostBook(disk).best).toEqual(g);
    // Five minutes of driving is not much to keep
    expect(disk.text!.length).toBeLessThan(30000);
  });

  it('starts empty when the saved drive is damaged, old or refused', () => {
    for (const bad of ['{', '[]', 'null', '7', '{"version":1}', JSON.stringify({ ...g, version: 0 }), JSON.stringify({ ...g, version: 1, v: [1] }), JSON.stringify({ ...g, version: 1, s: g.s.map(() => 'x') })]) {
      expect(new GhostBook(memory(bad)).best, bad.slice(0, 40)).toBeNull();
    }
    const book = new GhostBook({ getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } });
    expect(book.offer(g)).toBe(true);
    expect(book.best).toBe(g);
  });
});

describe('Night Race rules', () => {
  const make = () => {
    const rules = new RaceRules(bendsOf(spline), null);
    const sim = createInitialPhysicsState(stations[0].s);
    const ctx: RulesContext = { sim, stations, targetIdx: 1, called: false };
    const wait = (sec: number) => { for (let t = 0; t < sec; t += FIXED_DT) rules.step(ctx, FIXED_DT); };
    return { rules, sim, ctx, wait };
  };

  it('holds the train until the green', () => {
    const { rules, ctx, wait } = make();
    expect(rules.drive().hold).toBe(true);
    expect(rules.key('doors', ctx)).toContain('green');
    wait(RACE.countSec + 0.1);
    expect(rules.drive().hold).toBe(false);
  });

  it('keeps the doors open for the whole repair, and takes one stop only', () => {
    const { rules, sim, ctx, wait } = make();
    wait(RACE.countSec + 1);
    (rules as unknown as { st: { wear: { wheels: number; flats: number } } }).st.wear.wheels = 0.8;
    ctx.targetIdx = 2;
    ctx.called = true;
    sim.s = stations[2].s + 0.5;
    sim.doorsOpen = true;
    wait(9);
    expect(rules.holdDoors(ctx)).toContain('9 s');
    expect(rules.pitted).toBe(false);
    wait(9.1);
    expect(rules.holdDoors(ctx)).toBeNull();
    expect(rules.pitted).toBe(true);
    expect(rules.wear.wheels).toBeCloseTo(0.8 * (1 - RACE.repair.best), 3);
    ctx.targetIdx = 3;
    sim.doorTarget = 0;
    expect(rules.key('doors', ctx)).toContain('Drive on');
  });

  it('puts less right when the stop is far from the mark', () => {
    const left = [0.5, 6, 20].map((err) => {
      const { rules, sim, ctx, wait } = make();
      wait(RACE.countSec + 1);
      (rules as unknown as { st: { wear: { wheels: number } } }).st.wear.wheels = 0.8;
      ctx.targetIdx = 2;
      ctx.called = true;
      sim.s = stations[2].s - err;
      sim.doorsOpen = true;
      wait(19);
      return rules.wear.wheels;
    });
    expect(left[0]).toBeLessThan(left[1]);
    expect(left[1]).toBeLessThan(left[2]);
  });

  it('keeps what it saved apart from the race that goes on', () => {
    const { rules, wait } = make();
    wait(RACE.countSec + 3);
    const saved = rules.save();
    const text = JSON.stringify(saved);
    wait(3);
    expect(JSON.stringify(saved)).toBe(text);
    rules.load(saved);
    expect(JSON.stringify(rules.save())).toBe(text);
  });

  it('reads clocks and names the medals by the same numbers', () => {
    expect([0, 59.96, 293, 301.25].map(raceClock)).toEqual(['0:00.0', '1:00.0', '4:53.0', '5:01.3']);
    expect(challenge('race').medals!.gold).toBe(raceClock(RACE.medals.gold));
  });
});
