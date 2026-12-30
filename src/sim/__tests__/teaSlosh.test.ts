// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { cabShake, cabShakePush } from '../cabShake';
import { GLASS, overflow, slopeToRim, stepSurface, teaLevel } from '../teaSlosh';

const still = () => ({ along: 0, alongRate: 0, across: 0, acrossRate: 0 });

describe('tea in the glass', () => {
  it('stands just under the rim when full, and at the foot when empty', () => {
    expect(teaLevel(100)).toBeCloseTo(GLASS.fullY, 9);
    expect(teaLevel(0)).toBeCloseTo(GLASS.floorY, 9);
    // The glass is wider at the top, so the first half of the tea takes less height
    expect(teaLevel(100) - teaLevel(50)).toBeLessThan(teaLevel(50) - teaLevel(0));
  });

  it('runs over only while the surface stands above the rim', () => {
    for (const tea of [100, 97, 90, 60]) {
      const s = slopeToRim(tea);
      expect(overflow({ along: s * 0.999, across: 0 }, tea)).toBe(0);
      expect(overflow({ along: s * 1.05, across: 0 }, tea)).toBeGreaterThan(0);
      expect(overflow({ along: 0, across: -s * 1.05 }, tea)).toBeGreaterThan(0);
    }
    expect(overflow({ along: 9, across: 0 }, 0)).toBe(0);
  });

  it('leans with a steady push, and swings on for a moment after it stops', () => {
    const s = still();
    for (let i = 0; i < 600; i++) stepSurface(s, 100, { back: 0.5, left: 0 }, 1 / 60);
    const lean = s.along;
    expect(lean).toBeGreaterThan(0);
    let least = 0;
    for (let i = 0; i < 60; i++) {
      stepSurface(s, 100, { back: 0, left: 0 }, 1 / 60);
      least = Math.min(least, s.along);
    }
    expect(least).toBeLessThan(-lean * 0.6);
    for (let i = 0; i < 600; i++) stepSurface(s, 100, { back: 0, left: 0 }, 1 / 60);
    expect(Math.abs(s.along)).toBeLessThan(lean * 0.01);
  });

  it('is pushed by the same shake as the view', () => {
    expect(Math.hypot(cabShakePush(3, 0).left, cabShakePush(3, 0).back)).toBe(0);
    const h = 1e-3;
    const at = (t: number) => cabShake(t, 20);
    const accel = (k: 'x' | 'y') => (at(3 + h)[k] - 2 * at(3)[k] + at(3 - h)[k]) / (h * h);
    expect(cabShakePush(3, 20).left).toBeCloseTo(-accel('x'), 3);
    expect(cabShakePush(3, 20).back).toBeCloseTo(-accel('y'), 3);
  });
});
