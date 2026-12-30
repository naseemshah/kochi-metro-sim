// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { AtoController } from '../../sim/ato';
import { CbtcController } from '../../sim/cbtc';
import { DRONES, DroneFleet, HOLD_SEC, LEAVE_SEC, MORPH_SEC, RISE_SEC, droneFigure } from '../../sim/droneShow';
import { FlashGuard, FireworkShow, MOMENTS, SHELL_KINDS, momentAt, soundDelay, type Shell } from '../../sim/fireworkShow';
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
function show(seed: number, calm = false, own = true, watched = false): { shells: Shell[]; most: number } {
  const s = new FireworkShow({
    seed, calm, most: 40, place: ([along, right, up]) => [right, up, along],
    // Far to one side, to tell them from the others
    sky: watched ? (u, v, away) => [5000 + u, 80 + v * 100, away] : undefined,
  });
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

  it('passes its moments, one after the other', () => {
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

  it('fills the sky in view by itself, with every kind and never a long wait', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { shells, most } = show(seed, false, false, true);
      const mine = shells.filter((x) => x.at[0] > 4000);
      expect(new Set(mine.map((x) => x.kind))).toEqual(new Set(SHELL_KINDS.filter((k) => k !== 'fountain')));
      expect(most).toBeLessThanOrEqual(40);
      const drones = (t: number) => !!momentAt(run.at[Math.max(0, Math.min(run.at.length - 1, Math.round(t * 2)))].s)?.drones;
      const times = mine.map((x) => x.launchAt).sort((a, b) => a - b);
      expect(times[0]).toBeLessThan(2);
      for (let i = 1; i < times.length; i++) if (!drones(times[i - 1]) && !drones(times[i] - 1)) expect(times[i] - times[i - 1]).toBeLessThan(8);
      // The drones have the sky to themselves; a volley may still be on its way as they set off
      expect(mine.filter((x) => drones(x.launchAt) && drones(x.launchAt - 4)).length).toBe(0);
      const flashes = shells.filter((x) => x.bright).map((x) => x.burstAt).sort((a, b) => a - b);
      for (let i = 0; i + 3 < flashes.length; i++) expect(flashes[i + 3] - flashes[i]).toBeGreaterThan(FlashGuard.WINDOW_SEC);
    }
    const calm = show(2, true, false, true).shells;
    expect(calm.some((x) => x.bright || x.kind === 'strobe')).toBe(false);
  });

  it('gives the drones time to show every picture', () => {
    const shows = MOMENTS.filter((m) => m.drones);
    expect(shows.length).toBe(2);
    for (const m of shows) {
      const there = run.at.filter((p) => momentAt(p.s) === m);
      const n = m.drones!.length;
      expect(there[there.length - 1].t - there[0].t).toBeGreaterThan(RISE_SEC + n * HOLD_SEC + (n - 1) * MORPH_SEC);
      for (const id of m.drones!) {
        const f = droneFigure(id);
        expect(f.points.length).toBe(DRONES * 4);
        expect([...f.points, ...f.colours].every((x) => Number.isFinite(x) && Math.abs(x) < 1.3)).toBe(true);
      }
    }
  });

  it('flies the drones without a jump, and sends them home', () => {
    const fleet = new DroneFleet();
    fleet.begin(['lantern', 'rangoli', 'greeting'], 10);
    fleet.update(10);
    expect(Math.max(...fleet.colour)).toBeLessThan(0.05);
    let last = Float32Array.from(fleet.at);
    const end = 10 + RISE_SEC + 3 * HOLD_SEC + 2 * MORPH_SEC;
    let furthest = 0;
    for (let t = 10; t < end + LEAVE_SEC - 0.05; t += 1 / 60) {
      if (t >= end) fleet.leave(t);
      fleet.update(t);
      for (let i = 0; i < last.length; i++) furthest = Math.max(furthest, Math.abs(fleet.at[i] - last[i]));
      last = Float32Array.from(fleet.at);
    }
    expect(furthest).toBeLessThan(0.05);
    fleet.update(end + LEAVE_SEC + 0.1);
    expect(fleet.flying).toBe(false);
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
