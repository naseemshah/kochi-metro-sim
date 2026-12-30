// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ONE_LANE, outerLaneLeft } from '../roadPlan';
import { createTrafficFlow, pickLooks, type TrafficCar } from '../traffic';
import { seededRandom } from '../vegRandom';

const SEEDS = [1, 2, 3, 4, 5, 6];

/** Smallest gap between two vehicles that are in the same place across the road. */
function closest(cars: readonly TrafficCar[]): number {
  let least = Infinity;
  cars.forEach((a, i) => cars.slice(i + 1).forEach((b) => {
    if (Math.abs(a.s) > 1e6 || a.dir !== b.dir || Math.abs(a.side - b.side) > 0.55) return;
    least = Math.min(least, Math.abs(a.s - b.s) - (a.length + b.length) / 2);
  }));
  return least;
}

/** Most vehicles found in any 100 m of road. */
function busiest(cars: readonly TrafficCar[]): number {
  return Math.max(...cars.map((a) => cars.filter((b) => b.s >= a.s && b.s < a.s + 100).length));
}

describe('road traffic', () => {
  it('gives every vehicle a look of its own', () => {
    for (const seed of SEEDS) {
      const looks = pickLooks(40, seededRandom(seed));
      expect(looks).toHaveLength(40);
      expect(new Set(looks.map((l) => `${l.kind}:${l.colour}`)).size).toBe(40);
      for (const kind of ['auto', 'bus', 'hatchback', 'sedan', 'suv']) expect(looks.some((l) => l.kind === kind)).toBe(true);
    }
  });

  it('spreads vehicles along the road when the train is put somewhere else', () => {
    for (const seed of SEEDS) {
      const flow = createTrafficFlow(40, -600, seededRandom(seed));
      flow.update(5000, 0);
      flow.update(12000, 0);
      const s = flow.cars.map((c) => c.s);
      expect(Math.min(...s)).toBeLessThan(12000 - 250);
      expect(Math.max(...s)).toBeGreaterThan(12000 + 250);
      expect(busiest(flow.cars)).toBeLessThan(18);
      expect(closest(flow.cars)).toBeGreaterThan(0);
    }
  });

  it.each([['standing', 0, 12000], ['running south', 20, 3000], ['running north', -20, 9000], ['leaving Aluva', 16, 60]])(
    'never drives vehicles through each other: train %s', (_name, v, start) => {
      for (const seed of SEEDS) {
        const flow = createTrafficFlow(40, -600, seededRandom(seed));
        let worst = Infinity;
        const peaks: number[] = [];
        for (let n = 0; n < 240 * 20; n++) {
          flow.update(start + (v * n) / 20, 1 / 20);
          worst = Math.min(worst, closest(flow.cars));
          if (n % 100 === 0) peaks.push(busiest(flow.cars));
        }
        expect(worst).toBeGreaterThan(0.3);
        expect(flow.cars.filter((c) => c.nowMs > 5 && Math.abs(c.s) < 1e6).length).toBeGreaterThan(32);
        // Pure chance puts 9.4 of 40 vehicles in the busiest 100 m; one bunch would be far above that
        expect(peaks.reduce((a, b) => a + b, 0) / peaks.length).toBeLessThan(12.5);
      }
    }
  );

  it.each(ONE_LANE.map((z) => [z.from, z.to]))('runs into one lane where the road narrows from %i to %i', (from, to) => {
    for (const at of [from - 60, to + 60]) {
      for (const seed of SEEDS.slice(0, 3)) {
        const flow = createTrafficFlow(40, -600, seededRandom(seed));
        let worst = Infinity;
        let out = 0;
        const moving: number[] = [];
        for (let n = 0; n < 240 * 20; n++) {
          flow.update(at, 1 / 20);
          worst = Math.min(worst, closest(flow.cars));
          for (const c of flow.cars) {
            if (Math.abs(c.s) > 1e6) continue;
            // The nose is what gets there first
            if (c.side > out && outerLaneLeft(c.s + (c.dir * c.length) / 2, c.dir) === 0) out = c.side;
          }
          if (n % 100 === 0) moving.push(flow.cars.filter((c) => c.nowMs > 3 && Math.abs(c.s) < 1e6).length);
        }
        expect(worst).toBeGreaterThan(0.3);
        expect(out).toBeLessThan(0.1);
        expect(moving.reduce((a, b) => a + b, 0) / moving.length).toBeGreaterThan(26);
      }
    }
  });

  it('passes slower vehicles', () => {
    const flow = createTrafficFlow(40, -600, seededRandom(9));
    const moved = new Set<TrafficCar>();
    for (let t = 0; t < 120; t += 1 / 30) {
      flow.update(12000, 1 / 30);
      flow.cars.forEach((c) => c.lane !== c.home && moved.add(c));
    }
    expect(moved.size).toBeGreaterThan(3);
  });
});
