// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { AtoController } from '../../sim/ato';
import { CbtcController } from '../../sim/cbtc';
import { FlashGuard, FireworkShow, MOMENTS, momentAt, soundDelay, type Shell } from '../../sim/fireworkShow';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, stepPhysics } from '../../sim/physics';
import { challenge } from '../registry';
import { DIWALI, DiwaliRules } from '../rules/diwali';
import type { RulesContext } from '../types';
import { trips } from './driver';

const LINE_M = 27885;

/** The driver's own run, as the game does it: where the train is each half second. */
function ride() {
  const trip = trips.between('TRPT', 'ERNS', true)!;
  const last = trip.stations[trip.stations.length - 1];
  const sim = createInitialPhysicsState(trip.stations[0].s);
  const cbtc = new CbtcController();
  const ato = new AtoController();
  const rules = new DiwaliRules();
  const at: Array<{ t: number; s: number; kmh: number }> = [];
  for (let i = 0; i < 60 * 60 * 20; i++) {
    const cb = cbtc.update(sim.s, sim.speedMs, last.s, trip.spline, false);
    const out = ato.update(FIXED_DT, sim, { ...cb, permittedSpeedKmh: Math.min(cb.permittedSpeedKmh, DIWALI.autoKmh + 3.2) }, last.index, last.s, Infinity, true);
    const under = trip.spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
    stepPhysics(sim, {
      notch: out.notch, demandMs2: out.demandMs2, grade: under.grade, radiusM: under.radius,
      atpIntervention: cb.interventionActive, monsoon: false, maxS: trip.spline.totalLengthM,
    }, FIXED_DT);
    if (i % 30 === 0) at.push({ t: i / 60, s: LINE_M - sim.s, kmh: sim.speedMs * 3.6 });
    const status = rules.step({ sim, stations: trip.stations, targetIdx: trip.stations.length - 1, called: false, bendM: Infinity }, FIXED_DT);
    if (status !== 'running') return { at, status, off: sim.s - last.s, atp: cbtc.interventionCount };
  }
  return { at, status: 'running' as const, off: NaN, atp: 0 };
}
const run = ride();

/** The whole show for that run, with the player sending up their own as fast as they may. */
function show(seed: number, calm = false, own = true): { shells: Shell[]; most: number } {
  const s = new FireworkShow({ seed, calm, most: 40, place: ([along, right, up]) => [right, up, along] });
  const shells: Shell[] = [];
  let most = 0;
  for (const p of run.at) {
    shells.push(...s.update(p.t, p.s));
    const mine = own ? s.own(p.t, [0, 120, p.s], 0) : null;
    if (mine) shells.push(mine);
    most = Math.max(most, s.live.length);
  }
  return { shells, most };
}

describe('Diwali Sky', () => {
  it('is a run without stops, in which the driver has the lever', () => {
    expect(challenge('diwali').medals).toBeNull();
    expect(challenge('diwali').play?.setup).toMatchObject({ from: 'TRPT', to: 'ERNS', north: true, weather: 'night', nonStop: true, autoKmh: 50 });
  });

  it('is driven at 50 km/h to a stand at Ernakulam South, and ends after the finale', () => {
    expect(run.status).toBe('done');
    expect(run.atp).toBe(0);
    expect(Math.abs(run.off)).toBeLessThan(2);
    expect(Math.max(...run.at.map((p) => p.kmh))).toBeLessThan(51.5);
    const rolling = run.at.filter((p) => p.s < 27600 && p.s > 19300);
    expect(rolling.reduce((n, p) => n + p.kmh, 0) / rolling.length).toBeGreaterThan(40);
    const min = run.at[run.at.length - 1].t / 60;
    expect(min).toBeGreaterThan(9);
    expect(min).toBeLessThan(14);
  });

  it('ends without a fault when the last station is missed', () => {
    expect(new DiwaliRules().missed()).toBe('done');
  });

  it('ends wherever a player stops past the platform, and not before it', () => {
    const stations = trips.between('TRPT', 'ERNS', true)!.stations;
    const last = stations[stations.length - 1];
    const wait = (s: number) => {
      const rules = new DiwaliRules();
      const ctx = { sim: { s, speedMs: 0 }, stations, targetIdx: 1, called: false } as unknown as RulesContext;
      for (let i = 0; i < 60 * 30; i++) if (rules.step(ctx, FIXED_DT) === 'done') return true;
      return false;
    };
    expect([wait(last.s - 500), wait(last.s - 5), wait(last.s + 46), wait(last.s + 140)]).toEqual([false, true, true, true]);
  });

  it('passes six moments, one after the other', () => {
    const seen = run.at.map((p) => momentAt(p.s)?.id).filter((id, i, all) => id && id !== all[i - 1]);
    expect(seen).toEqual(MOMENTS.map((m) => m.id));
  });

  it('never has more than three bright flashes in a second, with the player joining in', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const flashes = show(seed).shells.filter((x) => x.bright).map((x) => x.burstAt).sort((a, b) => a - b);
      expect(flashes.length).toBeGreaterThan(100);
      for (let i = 0; i + 3 < flashes.length; i++) expect(flashes[i + 3] - flashes[i]).toBeGreaterThan(FlashGuard.WINDOW_SEC);
    }
  });

  it('has no bright flashes and slower bursts for people who want less motion', () => {
    const calm = show(3, true).shells;
    expect(calm.length).toBeGreaterThan(100);
    expect(calm.some((x) => x.bright)).toBe(false);
    expect(calm.filter((x) => x.kind !== 'fountain').every((x) => x.slow > 1)).toBe(true);
  });

  it('leaves the sky dark over the houses and stays within its limit', () => {
    const { shells, most } = show(5, false, false);
    const [from, to] = [run.at.find((p) => p.s <= 20180)!.t + 1, run.at.find((p) => p.s <= 19520)!.t];
    expect(shells.some((x) => x.launchAt > from && x.launchAt < to)).toBe(false);
    expect(most).toBeLessThanOrEqual(40);
  });

  it('allows one of your own every two seconds', () => {
    const s = new FireworkShow({ seed: 1, calm: false, most: 40, place: () => [0, 0, 0] });
    expect(s.own(10, [0, 100, 0], 0)).not.toBeNull();
    expect(s.own(11.9, [0, 100, 0], 0)).toBeNull();
    expect(s.own(12, [0, 100, 0], 0)).not.toBeNull();
  });

  it('lets the sound arrive late', () => {
    expect(soundDelay(680)).toBeCloseTo(2);
  });
});
