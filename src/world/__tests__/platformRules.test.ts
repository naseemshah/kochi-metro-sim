import { describe, expect, it } from 'vitest';
import { EXIT_LANE_HALF_M, STAND_BACK_M, YELLOW_LINE_M, pointOn, stepWalk, walkPath } from '../platformRules';

const DT = 1 / 60;
const OPENING_S = 2.5;

/** Doors open at 0 s and start to close at `closeAt`. */
const doorsAt = (t: number, closeAt: number) =>
  Math.max(0, Math.min(1, t < closeAt ? t / OPENING_S : Math.min(1, closeAt / OPENING_S) - (t - closeAt) / OPENING_S));

describe('Door marking', () => {
  it('sends people out through the middle, with boarders waiting clear of them', () => {
    for (const drift of [-4.5, 4.5]) {
      const out = walkPath({ alighting: true, delay: 0, start: 0.5, drift }, 100);
      for (const p of out.slice(0, 3)) expect(p.s).toBe(100);
      const inward = walkPath({ alighting: false, delay: 0, start: 0.5, drift }, 100);
      expect(Math.abs(inward[0].s - 100)).toBeGreaterThan(EXIT_LANE_HALF_M + 0.3);
      expect(out[2].d).toBeGreaterThan(inward[0].d + 0.5);
    }
  });
});

describe('Yellow line rule', () => {
  it('keeps people waiting a clear step behind the line', () => {
    expect(STAND_BACK_M).toBeGreaterThan(YELLOW_LINE_M.to + 0.3);
  });

  it('lets people past the line only straight through an open door, whenever the doors close', () => {
    let crossed = 0;
    let offDoor = 0;
    let leastOpen = 1;
    for (const alighting of [true, false]) {
      for (let closeAt = 0.2; closeAt < 12; closeAt += 0.15) {
        for (const delay of [0.2, 1.4, 2.2, 5.2]) {
          for (const drift of [-4.5, -0.2, 0.2, 4.5]) {
            const plan = { alighting, delay, start: 0.55 + delay / 20, drift };
            const path = walkPath(plan, 100);
            let walked = 0;
            let openFor = 0;
            for (let t = 0; t < closeAt + 6; t += DT) {
              const doors = doorsAt(t, closeAt);
              if (doors > 0.85) openFor += DT;
              walked = stepWalk(plan, path, walked, DT, openFor, doors);
              const p = pointOn(path, walked);
              const aboard = p.d < -1.05;
              if (p.d < STAND_BACK_M - 1e-6 && !aboard) {
                crossed++;
                offDoor = Math.max(offDoor, Math.abs(p.s - 100));
                leastOpen = Math.min(leastOpen, doors);
              }
            }
          }
        }
      }
    }
    expect(crossed).toBeGreaterThan(1000);
    // Within the clear opening of the door, with room for shoulders
    expect(offDoor).toBeLessThan(0.4);
    expect(leastOpen).toBeGreaterThan(0.14);
  });
});
