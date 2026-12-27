// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { trips } from '../../challenges/__tests__/driver';
import { BendProfile, cantMm } from '../bends';
import { FIXED_DT, createInitialPhysicsState, stepPhysics } from '../physics';
import { WEAR, freshWear, liftAt, shaking, stepWear, wearEffects } from '../wear';

const { spline } = trips.standard('full');
const bends = new BendProfile(spline);
const KMH = 1 / 3.6;

/** Seconds of the same push at one speed. */
function hold(push: number, kmh: number, sec: number, brake = 0, emergency = false) {
  const w = freshWear();
  for (let t = 0; t < sec; t += FIXED_DT) stepWear(w, push, kmh * KMH, brake, emergency, FIXED_DT);
  return w;
}

describe('bends', () => {
  it('tilts the track as Table 5.1 says, and not at all on the straight', () => {
    expect([120, 400, 500, 800, 1000, 2000, 3000].map(cantMm)).toEqual([110, 110, 90, 60, 50, 30, 20]);
    expect(cantMm(10000)).toBe(0);
    expect(cantMm(650)).toBeCloseTo(75);
  });

  it('has the two tight bends of Ernakulam South, one each way, and the railway crossing at 152 m', () => {
    const near = bends.bends.filter((b) => b.to > 18221 && b.from < 22828);
    expect(near.map((b) => b.turns)).toEqual([-1, 1, -1, -1, 1]);
    expect(near[2].radiusM).toBeGreaterThan(145);
    expect(near[2].boardKmh).toBe(45);
    for (const i of [0, 1, 4]) expect(near[i].boardKmh).toBe(40);
  });

  it('pushes outwards with the square of the speed, less the tilt', () => {
    // 130 m or so, to the left: the push is to the right
    const s = 18725;
    expect(Math.abs(bends.pushAt(s, 40 * KMH))).toBeLessThan(0.5);
    expect(bends.pushAt(s, 70 * KMH)).toBeLessThan(-1.8);
    expect(bends.pushAt(20800, 80 * KMH)).toBeCloseTo(0, 0);
  });

  it('counts a bend until the last coach is out of it', () => {
    const [bend] = bends.bends.filter((b) => b.from > 18600);
    expect(Math.abs(bends.onTrain(bend.to + 35, 20))).toBeGreaterThan(1.5);
    expect(Math.abs(bends.onTrain(bend.to + 95, 20))).toBeLessThan(0.4);
  });

  it('gives back the speed for a push', () => {
    for (const u of [0.8, 1.6, 2.4]) {
      const v = bends.speedFor(18740, u);
      expect(Math.abs(bends.onTrain(18740, v))).toBeCloseTo(u, 5);
    }
  });
});

describe('wear', () => {
  it('leaves the wheels alone at the speed on the boards', () => {
    for (const b of bends.bends) {
      for (let s = b.from; s < b.to + 60; s += 5) expect(Math.abs(bends.onTrain(s, b.boardKmh * KMH))).toBeLessThan(WEAR.freeMs2);
    }
    expect(hold(0.5, 40, 60).wheels).toBe(0);
  });

  it('grows faster than the push', () => {
    const [a, b] = [hold(1.2, 55, 10).wheels, hold(1.8, 55, 10).wheels];
    expect(a).toBeGreaterThan(0);
    expect(b / a).toBeCloseTo(4, 1);
  });

  it('costs power and braking', () => {
    expect(wearEffects(freshWear())).toEqual({ tractionShare: WEAR.power, brakeFactor: 1, dragMs2: 0 });
    const worn = wearEffects({ ...freshWear(), wheels: 1, flats: 1 });
    expect(worn.tractionShare).toBeCloseTo(WEAR.power * (1 - WEAR.powerLost));
    expect(worn.brakeFactor).toBeCloseTo(1 - WEAR.brakeLost);
    const run = (e: ReturnType<typeof wearEffects>) => {
      const sim = createInitialPhysicsState(100);
      for (let i = 0; i < 60 * 20; i++) stepPhysics(sim, { notch: 3, grade: 0, radiusM: 10000, atpIntervention: false, monsoon: false, maxS: 9999, ...e }, FIXED_DT);
      return sim.speedMs;
    };
    expect(run(worn)).toBeLessThan(run(wearEffects(freshWear())) * 0.75);
  });

  it('puts flat spots on wheels that slide: in an emergency, or braking hard in a bend', () => {
    expect(hold(0, 70, 3, 1.3, true).flats).toBeGreaterThan(0.5);
    expect(hold(0, 70, 3, 1.1).flats).toBe(0);
    expect(hold(2.2, 70, 1, 1.1).flats).toBeGreaterThan(0);
    expect(hold(2.2, 70, 1, 0).flats).toBe(0);
  });

  it('sways above a speed that falls with wear, and only slowing down calms it', () => {
    expect(hold(0, 80, 20).sway).toBe(0);
    const w = { ...freshWear(), wheels: 0.7 };
    for (let t = 0; t < 4; t += FIXED_DT) stepWear(w, 0, 80 * KMH, 0, false, FIXED_DT);
    expect(w.sway).toBeGreaterThan(0.5);
    expect(Math.abs(w.push)).toBeGreaterThan(0.4);
    for (let t = 0; t < 4; t += FIXED_DT) stepWear(w, 0, 55 * KMH, 0, false, FIXED_DT);
    expect(w).toMatchObject({ sway: 0, push: 0 });
  });

  it('heats the brakes at speed, fades them, and lets them cool', () => {
    const w = hold(0, 85, 25, 1.1);
    expect(w.heat).toBeGreaterThan(WEAR.fadeAt);
    expect(wearEffects(w).brakeFactor).toBeLessThan(0.95);
    for (let t = 0; t < 60; t += FIXED_DT) stepWear(w, 0, 15, 0, false, FIXED_DT);
    expect(wearEffects(w).brakeFactor).toBe(1);
  });

  it('stops the train when the wheels lift, sooner when they are worn, and lets it go again', () => {
    expect(liftAt({ ...freshWear(), wheels: 1 })).toBeLessThan(liftAt(freshWear()));
    const w = hold(3.2, 80, 0.6);
    expect(w).toMatchObject({ trips: 1 });
    expect(w.check).not.toBeNull();
    for (let t = 0; t < WEAR.checkSec + 0.1; t += FIXED_DT) stepWear(w, 0, 0, 1.3, true, FIXED_DT);
    expect(w).toMatchObject({ check: null, trips: 1 });
    const inBend = hold(3.2, 80, 0.6);
    const before = inBend.flats;
    for (let t = 0; t < 2; t += FIXED_DT) stepWear(inBend, 2.5, 18, 1.3, true, FIXED_DT);
    expect(inBend.flats).toBe(before);
    // A jolt is not enough
    expect(hold(3.2, 80, 0.2).trips).toBe(0);
  });

  it('shakes only when something is wrong, and more at speed', () => {
    expect(shaking(freshWear(), 25)).toBe(0);
    const flat = { ...freshWear(), flats: 0.6 };
    expect(shaking(flat, 25)).toBeGreaterThan(shaking(flat, 10) * 2);
    expect(shaking({ ...freshWear(), wheels: 1, flats: 1, push: 9 }, 25)).toBeLessThanOrEqual(1);
  });
});
