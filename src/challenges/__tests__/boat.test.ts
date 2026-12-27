// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { challenge } from '../registry';
import { BOAT, BoatRules, boatCatchers } from '../rules/boat';
import { DRIVERS, driveChallenge, trips, type Driver } from './driver';

const setup = challenge('boat').play!.setup!;

function run(d: Driver, hold: boolean) {
  const rules = new BoatRules();
  const r = driveChallenge(rules, setup, d, (code) => (hold && code === BOAT.lateAt ? BOAT.lateSec : 0));
  expect(r.status).toBe('done');
  expect(r.atp).toBe(0);
  expect(r.stops.map((s) => s.code)).toEqual(['MACE', 'ERNS', 'KDVN', 'ELMK', 'VYTL']);
  for (const s of r.stops) expect(Math.abs(s.err), s.code).toBeLessThan(5);
  return { ...rules.result(), people: Number(rules.result().figure) };
}

describe('Catch the Boat', () => {
  it('spreads the walk to the jetty evenly', () => {
    expect(boatCatchers(80, BOAT.ferrySec - 140)).toBe(80);
    expect(boatCatchers(80, BOAT.ferrySec - 100)).toBe(40);
    expect(boatCatchers(80, BOAT.ferrySec - 59)).toBe(0);
  });

  it('gives gold to a good driver who holds the doors, and silver to one who does not', () => {
    expect(run(DRIVERS.good, true)).toMatchObject({ medal: 'gold', people: 80 });
    // One or two of the late ones may slip in while the driver reaches for the key
    const without = run(DRIVERS.good, false);
    expect(without.medal).toBe('silver');
    expect(without.people).toBeLessThan(63);
  });

  it('gives a careful first run bronze, whatever they choose', () => {
    for (const hold of [false, true]) expect(run(DRIVERS.careful, hold).medal, String(hold)).toBe('bronze');
  });

  it('does not let the doors shut before boarding is done', () => {
    const rules = new BoatRules();
    const trip = trips.between('MGRD', 'VYTL')!;
    const sim = { doorsOpen: true, doorTarget: 1, doorProgress: 1 } as never;
    const ctx = { sim, stations: trip.stations, targetIdx: 2, called: true };
    rules.doorsShut();
    for (let t = 0; t < 19; t++) rules.step(ctx, 1);
    expect(rules.holdDoors(ctx)).toContain('1 s more');
    rules.step(ctx, 1);
    expect(rules.holdDoors(ctx)).toBeNull();
    for (let t = 0; t < 6; t++) rules.step(ctx, 1);
    expect(rules.hud(ctx).note).toContain('Running for the doors: 10');
    // At Vyttila a second press must not shut them on the people getting off
    expect(rules.holdDoors({ ...ctx, targetIdx: 5 })).not.toBeNull();
  });

  it('comes back from a checkpoint with the clock as it was, and charges for a leg left out', () => {
    const rules = new BoatRules();
    const trip = trips.between('MGRD', 'VYTL')!;
    const ctx = { sim: { doorsOpen: false, doorTarget: 0, doorProgress: 0 } as never, stations: trip.stations, targetIdx: 1, called: false };
    rules.doorsShut();
    const saved = rules.save();
    for (let t = 0; t < 90; t++) rules.step(ctx, 1);
    expect(rules.hud(ctx).rows[0].value).toBe('11:00');
    rules.load(saved);
    expect(rules.hud(ctx).rows[0].value).toBe('12:30');
    rules.pass();
    expect(rules.hud(ctx).rows[0].value).toBe('10:00');
  });
});
