// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { motorSound } from '../motorSound';
import { HOLDING, WheelSlip, slipSound, type SlipSound } from '../wheelSlip';

const pull = { effortMs2: 0.385, regenMs2: 0, brakeBar: 0 };
const brake = { effortMs2: -0.385, regenMs2: 0.385, brakeBar: 0.2 };

/** Eight seconds of a slide at a steady speed, 60 steps to the second. */
function slide(drive: typeof pull): { sounds: SlipSound[]; easedAt: number[] } {
  const slip = new WheelSlip();
  const sounds: SlipSound[] = [];
  const easedAt: number[] = [];
  let was = false;
  for (let i = 0; i < 480; i++) {
    const now = slip.step(1 / 60, true, drive.effortMs2 < 0);
    if (now.eased && !was) easedAt.push(i / 60);
    was = now.eased;
    sounds.push(slipSound(motorSound(8, drive), now));
  }
  return { sounds, easedAt };
}
const range = (v: number[]) => [Math.min(...v), Math.max(...v)];

describe('wheels that slide', () => {
  it('leaves every ordinary sound as it is', () => {
    for (const drive of [pull, brake]) {
      expect(slipSound(motorSound(8, drive), new WheelSlip().step(1 / 60, false, false))).toEqual({ ...motorSound(8, drive), scrapeLevel: 0, airLevel: 0 });
    }
  });

  it('makes the motor surge under power, without any scraping', () => {
    const { sounds } = slide(pull);
    const usual = motorSound(8, pull);
    const [low, high] = range(sounds.map((s) => s.powerHz));
    expect(low).toBeCloseTo(usual.powerHz, -1);
    expect(high / usual.powerHz).toBeGreaterThan(1.25);
    const [quiet, loud] = range(sounds.map((s) => s.powerLevel));
    expect(quiet).toBeLessThan(usual.powerLevel * 0.5);
    expect(loud).toBeGreaterThan(usual.powerLevel * 1.5);
    expect(range(sounds.map((s) => s.scrapeLevel + s.airLevel))).toEqual([0, 0]);
  });

  it('lets the brakes go and take hold again, with air as they go', () => {
    const { sounds } = slide(brake);
    const usual = motorSound(8, brake);
    const [low, high] = range(sounds.map((s) => s.regenLevel));
    expect(low).toBeLessThan(usual.regenLevel * 0.5);
    expect(high).toBe(usual.regenLevel);
    expect(sounds.every((s) => s.scrapeLevel === 0 || s.airLevel === 0)).toBe(true);
    expect(Math.max(...sounds.map((s) => s.airLevel))).toBeGreaterThan(0.2);
  });

  it('keeps no beat', () => {
    for (const drive of [pull, brake]) {
      const gaps = slide(drive).easedAt.slice(1).map((t, i, all) => t - (i ? all[i - 1] : slide(drive).easedAt[0]));
      expect(gaps.length).toBeGreaterThan(4);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.2);
    }
  });

  it('is over as soon as the wheels hold', () => {
    const slip = new WheelSlip();
    for (let i = 0; i < 30; i++) slip.step(1 / 60, true, false);
    expect(slip.step(1 / 60, false, false)).toBe(HOLDING);
  });
});
