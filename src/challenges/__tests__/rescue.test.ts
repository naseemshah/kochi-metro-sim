// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CbtcController } from '../../sim/cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, stepPhysics } from '../../sim/physics';
import { COUPLED_GAP_M, failedNoseS } from '../../sim/rescueTrack';
import type { Notch } from '../../types';
import { RESCUE, RescueRules, bandPoints, touchPoints } from '../rules/rescue';
import type { RulesContext, RulesStatus } from '../types';
import { rescue } from './driver';

const RATE = [-1.1, -0.737, -0.374, 0, 0.36, 0.68, 1];
const L = TRAIN_CONSTANTS.lengthM;
const nose = (s: number) => rescue.tow.spline.sampleAt(s);

interface Person {
  /** Seconds between moves of the lever. */
  delay: number;
  /** Kept below the limit, km/h. */
  margin: number;
  /** Braking rate planned for with one train. */
  brake: number;
  /** Speed for the touch, km/h. */
  touch: number;
  /** Where to stop short of the train. */
  stopShort: number;
}
const PEOPLE: Record<'good' | 'careful' | 'novice', Person> = {
  good: { delay: 0.45, margin: 1.5, brake: 0.6, touch: 1.6, stopShort: 26 },
  careful: { delay: 0.6, margin: 3, brake: 0.45, touch: 1.4, stopShort: 27 },
  novice: { delay: 0.9, margin: 4, brake: 0.35, touch: 1.5, stopShort: 29 },
};

/** Makes the first (true) or second signal of each pair red. */
const reds = (...first: boolean[]) => {
  const rolls = first.flatMap((f) => [f ? 0 : 0.9, 0.5]);
  return () => rolls.shift()!;
};
const REDS: Array<[boolean, boolean, boolean]> = [[true, true, true], [false, false, false]];

/** Drives all four parts with the lever, H and E alone, and stops at every red signal. */
function drive(p: Person, random = reds(...REDS[0])) {
  const rules = new RescueRules(rescue, random);
  const stoodAt: string[] = [];
  const cbtc = new CbtcController();
  let part = 0;
  let begin = rules.start(0);
  let sim = createInitialPhysicsState(begin.s);
  let waiting = 5;
  let notch = 0;
  let since = 0;
  let atp = 0;
  const partSec = [0, 0, 0, 0];
  const visited: number[] = [];
  for (let tick = 0; tick < 60 * 60 * 40; tick++) {
    const { trip } = begin;
    const ctx: RulesContext = { sim, stations: trip.stations, targetIdx: 1, called: false, waiting: waiting > 0 };
    const share = trip.tow?.share ?? 1;
    const cb = cbtc.update(sim.s, sim.speedMs, rules.atpTargetS(ctx, trip.stations[1].s), trip.spline, false, share);
    if (process.env.SHOW && cb.newlyTriggeredIntervention) console.log('ATP part', part + 1, 'yard s', (trip.tow ? sim.s : rescue.mirror(sim.s)).toFixed(0), 'v', (sim.speedMs * 3.6).toFixed(1), 'permitted', cb.permittedSpeedKmh.toFixed(1), 'limit', trip.spline.limitAt(sim.s));
    waiting -= FIXED_DT;
    since += FIXED_DT;
    partSec[part] += FIXED_DT;
    const under = trip.spline.profileUnderTrain(sim.s, trip.tow?.lengthM ?? L);
    const red = (part === 0 ? rescue.signals.out : part === 3 ? rescue.signals.tow : [])
      .find((sig) => sig.s > sim.s && sig.s < sim.s + RESCUE.seenM && !rules.signalClear(sig.id));
    if (red && sim.speedMs === 0 && !stoodAt.includes(red.id)) stoodAt.push(red.id);
    const end = red ? red.s - 25 : part === 3 ? rescue.stopS : part === 2 ? Infinity : rescue.contactS - p.stopShort;
    const dist = end - sim.s;
    if (waiting > 0) notch = 0;
    else if (since >= p.delay) {
      since = 0;
      const v = sim.speedMs;
      const brake = p.brake * share;
      const ahead = v * (p.delay + 0.5);
      let slowing = false;
      let aim = part === 2 ? p.touch / 3.6 : 80 / 3.6;
      if (part !== 2) {
        for (let q = 0; q < 500; q += 5) {
          const lim = (trip.spline.limitAt(sim.s + ahead + q) - Math.min(p.margin, trip.spline.limitAt(sim.s + ahead + q) * 0.25)) / 3.6;
          const allowed = Math.sqrt(lim * lim + 2 * brake * Math.max(0, q - 20)); // where the protection wants it
          if (allowed < aim) [aim, slowing] = [allowed, q > 0];
        }
        aim = Math.min(aim, Math.max(dist > 0.3 ? 0.3 : 0, Math.sqrt(2 * brake * 0.8 * Math.max(0, dist - ahead * 0.7))));
      }
      if (dist < 0.3) notch = notch > -2 ? notch - 1 : notch;
      else {
        const hill = trip.tow ? 9.81 * under.grade + 0.02 : 0;
        // For the touch: one push, then let it roll
        const want = part === 2 && v > aim * 0.35 && v < aim * 1.15 ? 0 : 0.6 * (aim - v) + hill - (slowing && v > aim - 0.15 ? brake : 0);
        let best = -3;
        for (let n = -3; n <= 3; n++) if (Math.abs(RATE[n + 3] * share - want) < Math.abs(RATE[best + 3] * share - want)) best = n;
        notch += Math.sign(best - notch);
      }
      if (v < 0.01 && Math.abs(dist) < 3 && part === 1) rules.key('horn', ctx);
      if (v < 0.01 && Math.abs(dist) < 3 && part === 3) rules.key('doors', ctx);
    }
    stepPhysics(sim, {
      notch: notch as Notch, grade: under.grade, radiusM: under.radius, atpIntervention: cb.interventionActive,
      monsoon: false, maxS: trip.spline.totalLengthM, towShare: trip.tow?.share,
    }, FIXED_DT);
    const status: RulesStatus = rules.step(ctx, FIXED_DT);
    if (status === 'running') continue;
    if (status === 'done') return { ...rules.result(), atp: atp + cbtc.interventionCount, partSec, visited, stoodAt, state: rules.save() as { points: number[]; touchKmh: number; boardM: number; t: number } };
    if ('failed' in status) throw new Error(`${status.failed} (part ${part + 1})`);
    if ('checkpoint' in status) {
      if (part !== status.checkpoint) visited.push(status.checkpoint);
      part = status.checkpoint;
      continue;
    }
    if (!('scene' in status)) continue;
    part = status.then;
    visited.push(part);
    begin = rules.start(part);
    sim = createInitialPhysicsState(begin.s);
    notch = 0;
    atp += cbtc.interventionCount;
    cbtc.reset();
  }
  throw new Error(`never finished, in part ${part + 1} at ${sim.s.toFixed(0)}`);
}

/** Runs one notch of the tow from a place and speed. */
function tow(s: number, kmh: number, notch: Notch, until: (v: number, t: number) => boolean) {
  const sim = createInitialPhysicsState(s);
  sim.speedMs = kmh / 3.6;
  sim.demandMs2 = RATE[notch + 3];
  let t = 0;
  while (!until(sim.speedMs * 3.6, t) && t < 200) {
    const u = rescue.tow.spline.profileUnderTrain(sim.s, rescue.tow.tow!.lengthM);
    stepPhysics(sim, { notch, grade: u.grade, radiusM: u.radius, atpIntervention: false, monsoon: false, maxS: rescue.tow.spline.totalLengthM, towShare: 0.5 }, FIXED_DT);
    t += FIXED_DT;
  }
  return { kmh: sim.speedMs * 3.6, m: sim.s - s, t };
}

describe('the rescue track', () => {
  it('runs out and back over the very same rails', () => {
    for (let s = 0; s <= rescue.out.spline.totalLengthM; s += 37) {
      const a = rescue.out.spline.sampleAt(s);
      const b = nose(rescue.mirror(s));
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.05);
      expect(a.tx * b.tx + a.tz * b.tz).toBeLessThan(-0.99);
    }
  });

  it('couples nose to nose, and keeps the failed train where it stood', () => {
    expect(rescue.mirror(rescue.contactS) - rescue.failedS).toBeCloseTo(COUPLED_GAP_M);
    expect(failedNoseS(rescue, rescue.tow, rescue.towS)).toBeCloseTo(rescue.failedS);
    expect(rescue.startS).toBeGreaterThan(L);
  });

  it('closes both tracks around the failed train', () => {
    const { from, to } = rescue.out.keepOut!;
    for (const s of [rescue.failedS - L, rescue.failedS, rescue.towS, rescue.signals.tow[0].s]) {
      expect(rescue.tow.blueS(s)).toBeGreaterThan(from);
      expect(rescue.tow.blueS(s)).toBeLessThan(to);
    }
  });
});

describe('two trains on one set of motors and brakes', () => {
  const inYard = (s: number) => s - 3790 + rescue.tow.spline.totalLengthM;

  it('can start again from every red signal, on P2 at the steepest', () => {
    for (const { s } of rescue.signals.tow) {
      if (process.env.SHOW) console.log(s.toFixed(0), [1, 2].map((n) => tow(s - 25, 0, n as Notch, (_, t) => t >= 40).kmh.toFixed(1)));
      expect(tow(s - 25, 0, 2, (_, t) => t >= 40).kmh).toBeGreaterThan(15);
    }
  });

  it('gains speed on the ramp in B1, and stops in B2 and B3', () => {
    const b1 = tow(inYard(2930), 15, -1, (_, t) => t >= 15);
    expect(b1.kmh).toBeGreaterThan(16);
    const b2 = tow(inYard(2930), 15, -2, (v) => v < 0.01);
    expect(b2.kmh).toBeLessThan(0.01);
    expect(b2.m).toBeGreaterThan(45);
    expect(b2.m).toBeLessThan(100);
    expect(tow(inYard(2930), 15, -3, (v) => v < 0.01).m).toBeLessThan(40);
  });

  it('needs about 46 m to stop from 25 km/h on the level', () => {
    const b3 = tow(inYard(3420), 25, -3, (v) => v < 0.01);
    expect(b3.m).toBeGreaterThan(38);
    expect(b3.m).toBeLessThan(54);
  });
});

describe('Rescue from Muttom', () => {
  it('scores the stop and the touch as told', () => {
    expect([35, 20, 27].map(bandPoints)).toEqual([25, 25, 25]);
    expect([15, 40, 60].map(bandPoints)).toEqual([20, 20, 0]);
    expect([1.9, 2.5, 3.5, 4.5, 5.1].map(touchPoints)).toEqual([25, 18, 10, 4, null]);
  });

  for (const [who, p] of Object.entries(PEOPLE)) for (const which of REDS) {
    it(`can be finished by a ${who} driver, with the ${which[0] ? 'first' : 'second'} signal of each pair red`, () => {
      const r = drive(p, reds(...which));
      expect(r.stoodAt).toEqual(which[0] ? ['RS2', 'KLMT', 'MY1'] : ['RS3', 'MUTT', 'MY2']);
      if (process.env.SHOW) console.log(who, which[0], r.figure, r.medal, r.details, r.partSec.map(Math.round), 'atp', r.atp);
      expect(r.visited).toEqual([1, 2, 3]);
      expect(r.atp).toBe(0);
      expect(r.state.touchKmh).toBeLessThan(2.5);
      expect(r.state.boardM).toBeLessThan(1);
      expect(Number(r.figure)).toBeGreaterThanOrEqual(RESCUE.silver);
    });
  }

  /** The rules in one part, with the train put somewhere at a speed. */
  function placed(part: number, random?: () => number) {
    const rules = new RescueRules(rescue, random);
    const { trip, s } = rules.start(0);
    const sim = createInitialPhysicsState(s);
    const ctx: RulesContext = { sim, stations: trip.stations, targetIdx: 1, called: false, waiting: false };
    for (let i = 0; i < part; i++) rules.pass();
    return { rules, ctx, at: (where: number, kmh: number) => {
      sim.s = where;
      sim.speedMs = kmh / 3.6;
      return rules.step(ctx, FIXED_DT);
    } };
  }

  it('fails a touch nobody was told about, and a hard one', () => {
    expect(placed(1).at(rescue.contactS + 0.01, 1)).toHaveProperty('failed');
    expect(placed(2).at(rescue.contactS + 0.01, 6)).toHaveProperty('failed');
    expect(placed(2).at(rescue.contactS + 0.01, 1.5)).toEqual({ scene: 'coupled', then: 3 });
  });

  it('fails a red signal passed, and starts again from the last one passed at green', () => {
    const { rules, ctx, at } = placed(3, reds(true, false, true)); // red: Muttom and the ramp
    const [klmt, mutt] = rescue.signals.tow;
    expect(rules.signalClear('KLMT')).toBe(true);
    expect(rules.signalClear('MUTT')).toBe(false);
    at(klmt.s - 1, 20);
    expect(at(klmt.s + 1, 20)).toEqual({ checkpoint: 3 });
    const saved = rules.save();
    at(mutt.s - 1, 4);
    expect(at(mutt.s + 1, 4)).toHaveProperty('failed');
    rules.load(saved);
    expect(rules.start(3).s).toBeCloseTo(klmt.s - 10);
    expect(rules.checkpointName()).toMatch(/Kalamassery/);
    expect(rules.atpTargetS({ ...ctx, sim: { ...ctx.sim, s: mutt.s - 200 } }, rescue.stopS)).toBeCloseTo(mutt.s - 17);
  });

  it('clears a red signal only for a train that stands at it, and stops the clock meanwhile', () => {
    const { rules, at } = placed(3, reds(true, true, true));
    const red = rescue.signals.tow[0];
    const clockAt = () => (rules.save() as { t: number }).t;
    for (let i = 0; i < 60 * 60; i++) at(red.s - RESCUE.waitM - 20, 0);
    for (let i = 0; i < 60 * 60; i++) at(red.s - 30, 3);
    expect(rules.signalClear(red.id)).toBe(false);
    const t = clockAt();
    for (let i = 0; i < 60 * (RESCUE.waitSec[0] - 1); i++) at(red.s - 30, 0);
    expect(rules.signalClear(red.id)).toBe(false);
    expect(clockAt()).toBe(t);
    for (let i = 0; i < 60 * 12; i++) at(red.s - 30, 0);
    expect(rules.signalClear(red.id)).toBe(true);
  });

  it('takes points once when the protection has to stop the train at a red', () => {
    const { rules, ctx, at } = placed(3, reds(true, true, true));
    ctx.protecting = true;
    for (const d of [200, 150, 100]) at(rescue.signals.tow[0].s - d, 20);
    expect((rules.save() as { over: number }).over).toBe(1);
  });

  it('has one red signal of each pair, and not always the same', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const { red } = new RescueRules(rescue).save() as { red: Record<string, number> };
      expect(Object.keys(red)).toHaveLength(3);
      Object.keys(red).forEach((id) => seen.add(id));
    }
    expect(seen.size).toBe(6);
  });

  it('answers the horn only when standing near the train', () => {
    const { rules, ctx, at } = placed(1);
    at(rescue.contactS - 100, 0);
    expect(rules.key('horn', ctx)).toMatch(/closer/);
    at(rescue.contactS - 30, 8);
    expect(rules.key('horn', ctx)).toMatch(/Stop first/);
    at(rescue.contactS - 30, 0);
    expect(rules.key('horn', ctx)).toMatch(/go ahead/);
    expect(at(rescue.contactS - 30, 0)).toEqual({ checkpoint: 2 });
  });

  it('gives no points for a part left out', () => {
    const { rules } = placed(3);
    expect((rules.save() as { points: unknown[] }).points.slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('fails a tow that runs into the buffers', () => {
    expect(placed(3).at(rescue.tow.spline.totalLengthM, 3)).toHaveProperty('failed');
  });
});
