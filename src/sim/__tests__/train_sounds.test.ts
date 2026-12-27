// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { stitchHorn } from '../../audio/hornStitch';
import { motorSound } from '../../audio/motorSound';

describe('Motor and brake sounds', () => {
  const pulling = { effortMs2: 0.9, regenMs2: 0, brakeBar: 0 };
  const braking = { effortMs2: -0.9, regenMs2: 0.9, brakeBar: 0 };

  it('sounds different pulling away and braking at the same speed', () => {
    const go = motorSound(10, pulling);
    const stop = motorSound(10, braking);
    expect(go.powerLevel).toBeGreaterThan(0.05);
    expect(go.regenLevel + go.padLevel).toBe(0);
    expect(stop.powerLevel).toBe(0);
    expect(stop.regenLevel).toBeGreaterThan(0.05);
    expect(stop.regenHz).toBeLessThan(go.powerHz / 2);
  });

  it('hands over to the pads at the end of a stop and goes quiet at rest', () => {
    const last = motorSound(1.2, { effortMs2: -0.6, regenMs2: 0.05, brakeBar: 1.6 });
    expect(last.padLevel).toBeGreaterThan(last.regenLevel);
    const rest = motorSound(0, { effortMs2: -0.6, regenMs2: 0, brakeBar: 2.4 });
    expect(rest.powerLevel + rest.regenLevel + rest.padLevel).toBe(0);
  });
});

describe('Horn', () => {
  const RATE = 48000;
  // A short toot like the recording: swells, wavers and dies away
  const toot = Float32Array.from({ length: RATE }, (_, i) => {
    const t = i / RATE;
    const loud = Math.min(1, t / 0.05) * (t < 0.2 ? 0.8 + 0.2 * Math.sin(t * 60) : Math.exp(-(t - 0.2) * 12));
    return loud * 0.3 * (Math.sin(2 * Math.PI * 411 * t) + 0.6 * Math.sin(2 * Math.PI * 822 * t + 1));
  });
  const horn = stitchHorn(toot, RATE);
  const loop = horn.data.subarray(Math.round(horn.loopStart * RATE), Math.round(horn.loopEnd * RATE));

  it('holds one steady note', () => {
    const step = RATE * 0.02;
    const levels: number[] = [];
    for (let i = 0; i + step <= loop.length; i += step) {
      levels.push(Math.sqrt(loop.subarray(i, i + step).reduce((a, v) => a + v * v, 0) / step));
    }
    expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(1.15);
  });

  it('loops without a click and keeps the attack and echo as recorded', () => {
    let biggest = 0;
    for (let i = 1; i < loop.length; i++) biggest = Math.max(biggest, Math.abs(loop[i] - loop[i - 1]));
    expect(Math.abs(loop[0] - loop[loop.length - 1])).toBeLessThanOrEqual(biggest);
    expect(horn.data.subarray(0, 3000)).toEqual(toot.subarray(0, 3000));
    expect(horn.data[horn.data.length - 1]).toBe(toot[toot.length - 1]);
  });
});
