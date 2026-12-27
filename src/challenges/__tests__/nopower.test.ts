// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CbtcController } from '../../sim/cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../../sim/physics';
import type { Notch } from '../../types';
import { challenge } from '../registry';
import { NO_POWER, NoPowerRules } from '../rules/nopower';
import type { RulesContext, RulesStatus } from '../types';
import { world } from './driver';

const TURN_S = 16660;
const make = () => new NoPowerRules(world.trip);

interface Plan {
  /** Speed to have at the turn, km/h. */
  turn?: number;
  /** Metres of B1 at the very start, for nothing. */
  waste?: number;
  /** Holds this lever all the way. */
  hold?: Notch;
  /** Leaves the brake alone on the platform. */
  noStop?: boolean;
}

/** Rolls through one part, with one move of the lever at a time and a press of E at the end. */
function roll(rules: NoPowerRules, part: number, plan: Plan = {}) {
  const at = rules.start(part);
  const { trip } = at;
  const cbtc = new CbtcController();
  const sim = createInitialPhysicsState(at.s);
  sim.speedMs = at.speedMs!;
  let notch = 0;
  let since = 1;
  let called = false;
  const st = trip.stations[1];
  let status: RulesStatus = 'running';
  for (let i = 0; i < 60 * 300 && status === 'running'; i++) {
    const limitKmh = trip.spline.limitAt(sim.s);
    const cb = cbtc.update(sim.s, sim.speedMs, st.s, trip.spline, false);
    const to = st.s - sim.s;
    since += FIXED_DT;
    if (since > 0.4) {
      const v = sim.speedMs;
      const goal = (plan.turn ?? 40) / 3.6;
      let want = 0;
      if (plan.hold !== undefined) want = plan.hold;
      else if (plan.waste && sim.s < at.s + plan.waste) want = -1;
      else if (part > 0 && sim.s < TURN_S && v > goal + 0.05 && (v * v - goal * goal) / (2 * 0.42) >= TURN_S - sim.s - v * 0.9) want = -1;
      else if (!plan.noStop && v > 0 && (v * v) / (2 * 0.7) >= to - v * 0.6 - 0.3) want = to < 1.2 && v > 0.6 ? -3 : -2;
      else if (!plan.noStop && notch < 0 && to < 60) want = (v * v) / (2 * 0.36) >= to - 0.4 ? -1 : 0;
      if (want !== notch) {
        notch += Math.sign(want - notch);
        since = 0;
      }
    }
    if (sim.speedMs === 0 && sim.elapsedSec > 1 && sim.doorTarget === 0 && Math.abs(to) <= 10) {
      called = true;
      setDoorCommand(sim, true);
    }
    const ctx = (): RulesContext => ({ sim, stations: trip.stations, targetIdx: 1, called, limitKmh, protecting: cb.interventionActive });
    const trouble = rules.trouble();
    const under = trip.spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
    stepPhysics(sim, {
      notch: (trouble.notch ?? notch) as Notch, grade: under.grade, radiusM: under.radius, atpIntervention: cb.interventionActive,
      monsoon: false, maxS: trip.spline.totalLengthM, dead: trouble.dead,
    }, FIXED_DT);
    status = rules.step(ctx(), FIXED_DT);
  }
  return { status, short: st.s - sim.s, sim, atp: cbtc.interventionCount };
}

describe('No Power', () => {
  it('gives gold to a driver who brakes once for the turn and once at the board', () => {
    const rules = make();
    expect(roll(rules, 0).status).toEqual({ scene: 'part2', then: 1 });
    expect(roll(rules, 1).status).toEqual({ scene: 'part3', then: 2 });
    const last = roll(rules, 2);
    expect(last.status).toBe('done');
    expect(last.atp).toBe(0);
    expect(rules.result()).toMatchObject({ medal: 'gold', figure: '100' });
  });

  it('has a window of about 5 km/h at the turn', () => {
    for (const part of [1, 2]) {
      for (const turn of [38.5, 40, 42]) {
        const rules = make();
        rules.load({ ...(rules.save() as object), part });
        const r = roll(rules, part, { turn });
        expect(typeof r.status === 'object' && 'failed' in r.status ? r.status.failed : 'there', `${part} at ${turn}`).toBe('there');
      }
      const rules = make();
      rules.load({ ...(rules.save() as object), part });
      const slow = roll(rules, part, { turn: 35 });
      expect(slow.status).toMatchObject({ failed: expect.stringContaining('short') });
      expect(slow.short).toBeGreaterThan(50);
    }
  });

  it('forgives a short touch of the brake at first, and not a long one', () => {
    const once = make();
    expect(roll(once, 0, { waste: 100 }).status).toMatchObject({ scene: 'part2' });
    expect(roll(make(), 0, { waste: 260 }).status).toMatchObject({ failed: expect.stringContaining('short') });
  });

  it('knows the speed that is needed: just above it arrives, just below it does not', () => {
    for (const part of [0, 1, 2]) {
      const rules = make();
      rules.load({ ...(rules.save() as object), part });
      const at = rules.start(part);
      const need = rules.neededKmh(at.s);
      const { trip } = at;
      const reach = (kmh: number): number => {
        const sim = createInitialPhysicsState(at.s);
        sim.speedMs = kmh / 3.6;
        while (sim.speedMs > 0 && sim.s < trip.stations[1].s) {
          const under = trip.spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
          stepPhysics(sim, { notch: 0, grade: under.grade, radiusM: under.radius, atpIntervention: false, monsoon: false, maxS: 27_000, dead: true });
        }
        return sim.s - trip.stations[1].s;
      };
      expect(reach(need + 1), `part ${part}`).toBeGreaterThanOrEqual(0);
      expect(reach(need - 1), `part ${part}`).toBeLessThan(0);
    }
  });

  it('shows the needed speed in the first two parts only', () => {
    const rules = make();
    const ctx = { sim: { s: 16000, speedMs: 12 } } as unknown as RulesContext;
    expect(rules.markKmh(ctx)).not.toBeNull();
    rules.load({ ...(rules.save() as object), part: 2 });
    expect(rules.markKmh(ctx)).toBeNull();
  });

  it('puts the brakes on by itself when the air is gone', () => {
    const rules = make();
    rules.load({ ...(rules.save() as object), air: 6 });
    const r = roll(rules, 0, { hold: -1 });
    expect(rules.trouble().notch).toBe(-3);
    expect(r.status).toMatchObject({ failed: expect.stringContaining('short'), tip: expect.stringContaining('air ran out') });
  });

  it('fails a train that runs past the board, and keeps the doors shut away from a platform', () => {
    expect(roll(make(), 0, { noStop: true }).status).toMatchObject({ failed: expect.stringContaining('past the board') });
    const rules = make();
    const { trip } = rules.start(0);
    const ctx = (off: number) => ({ sim: { s: trip.stations[1].s - off, speedMs: 0 }, stations: trip.stations, targetIdx: 1 }) as unknown as RulesContext;
    expect(rules.key('doors', ctx(40))).toContain('stay shut');
    expect(rules.key('doors', ctx(9))).toBeNull();
    expect(rules.key('horn', ctx(40))).toBeNull();
  });

  it('loses gold for the air, points for the limit, and nothing for a new try', () => {
    const rules = make();
    const ended = (st: object) => {
      rules.load({ ...(rules.save() as object), points: [30, 30, 30], off: [0, 0, 0], low: 80, ...st });
      return rules.result();
    };
    expect(ended({}).medal).toBe('gold');
    expect(ended({ low: 49 })).toMatchObject({ medal: 'silver', figure: '90' });
    expect(ended({ points: [25, 30, 30] }).medal).toBe('gold');
    expect(ended({ points: [30, 30, 0], off: [0, 0, null] }).medal).toBe('silver');
    expect(ended({ points: [30, 0, 0], off: [0, null, null] }).medal).toBe('bronze');
    expect(ended({ points: [0, 0, 0], off: [null, null, null] }).medal).toBeNull();
    expect(NO_POWER.medals.gold).toBeGreaterThan(90);
  });

  it('can be played, by night and with the line to itself', () => {
    expect(challenge('nopower').play?.setup).toMatchObject({ weather: 'night', alone: true });
    expect(challenge('nopower').play?.parts).toHaveLength(3);
  });
});
