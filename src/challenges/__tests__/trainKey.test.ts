// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FIXED_DT, createInitialPhysicsState } from '../../sim/physics';
import { TrainKey, startsSwitchedOff } from '../../sim/trainKey';
import { CHALLENGES } from '../registry';
import { RESCUE, RescueRules } from '../rules/rescue';
import { rescue, trips, world } from './driver';

/** Where a run of a challenge begins. */
const startOf = (play: NonNullable<(typeof CHALLENGES)[number]['play']>) => {
  const part = play.createRules(world).start?.(0);
  if (part) return part;
  const { from, to, nonStop, doorsOpen } = play.setup!;
  const trip = trips.between(from, to, nonStop)!;
  return { trip, s: trip.stations[0].s, targetIdx: doorsOpen ? 0 : 1 };
};

describe('the key of the train', () => {
  it('is needed for every ride out of Muttom Yard, and for none from a platform', () => {
    const codes = [...trips.standard('full').stations, ...trips.standard('pink').stations].map((st) => st.code);
    let rides = 0;
    for (const from of ['YARD', ...codes]) {
      for (const to of ['YARD', ...codes]) {
        for (const nonStop of [false, true]) {
          const trip = from === to ? null : trips.between(from, to, nonStop);
          if (!trip) continue;
          rides++;
          expect(startsSwitchedOff({ trip, s: trip.stations[0].s }), `${from} to ${to}`).toBe(from === 'YARD');
        }
      }
    }
    expect(rides).toBeGreaterThan(600);
  });

  it('is needed for the challenges that set out from the yard: today, the rescue', () => {
    const off = CHALLENGES.filter((c) => c.play && startsSwitchedOff(startOf(c.play))).map((c) => c.id);
    expect(off).toEqual(['rescue']);
  });

  it('is not needed where a run goes on from further along', () => {
    const rules = new RescueRules(rescue);
    for (const part of [1, 2, 3]) expect(startsSwitchedOff(rules.start(part)), `part ${part + 1}`).toBe(false);
    const out = trips.between('YARD', 'MUTT')!;
    expect(startsSwitchedOff({ trip: out, s: out.stations[0].s + 400 })).toBe(false);
  });

  it('is not needed after changing cabs in a turnback, or for a ride that ends in the yard', () => {
    const turn = trips.trackChangeAt(trips.standard('pink'))!.start(trips.standard('pink').stations.at(-1)!.s);
    expect(startsSwitchedOff(turn)).toBe(false);
    expect(startsSwitchedOff(trips.fromTurnback(turn.trip, turn.trip.stations[1].s))).toBe(false);
    const home = trips.between('MUTT', 'YARD')!;
    expect(startsSwitchedOff({ trip: home, s: home.stations[0].s })).toBe(false);
  });

  it('switches the train on once, and each start from the yard asks for it again', () => {
    const key = new TrainKey();
    const trip = trips.between('YARD', 'MUTT')!;
    const start = { trip, s: trip.stations[0].s };
    expect([key.on, key.turn()]).toEqual([true, false]);
    key.begin(start);
    expect(key.on).toBe(false);
    expect([key.turn(), key.on, key.turn(), key.on]).toEqual([true, true, false, true]);
    key.begin(start);
    expect(key.on).toBe(false);
    key.begin(null);
    expect(key.on).toBe(true);
  });

  it('costs no time in the rescue, and the card says what to do', () => {
    const rules = new RescueRules(rescue);
    const { trip, s, targetIdx } = rules.start(0);
    const ctx = { sim: createInitialPhysicsState(s), stations: trip.stations, targetIdx, called: false, waiting: true, switchedOff: true };
    for (let t = 0; t < 2 * RESCUE.goldSec; t += 1) rules.step(ctx, 1);
    const hud = rules.hud(ctx);
    expect(hud.rows.find((r) => r.label === 'Time')!.value).toBe('0:00');
    expect(hud.note).toMatch(/Turn the key \(K\)/);
    expect(rules.hud({ ...ctx, switchedOff: false }).note).toMatch(/setting your route/);
    rules.step({ ...ctx, waiting: false, switchedOff: false }, FIXED_DT);
    expect((rules.save() as { t: number }).t).toBeCloseTo(FIXED_DT);
  });
});
