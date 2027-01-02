// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { stitchHorn } from '../../audio/hornStitch';
import { loopNoise } from '../../audio/loopNoise';
import { motorSound } from '../../audio/motorSound';
import { tractionLimitMs2 } from '../physics';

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

  it('climbs evenly from a stand to full speed, with no gear changes and no fading', () => {
    const at = Array.from({ length: 81 }, (_, kmh) => motorSound(kmh / 3.6, { effortMs2: tractionLimitMs2(kmh / 3.6), regenMs2: 0, brakeBar: 0 }));
    const steps = at.slice(1).map((m, i) => m.powerHz - at[i].powerHz);
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeCloseTo(Math.min(...steps), 6);
    for (let i = 1; i < at.length; i++) expect(at[i].powerLevel).toBeGreaterThan(at[i - 1].powerLevel);
  });

  it('does not jump as the train goes from pulling to braking', () => {
    const pull = motorSound(15, { effortMs2: 0.001, regenMs2: 0, brakeBar: 0 });
    const brake = motorSound(15, { effortMs2: -0.001, regenMs2: 0.001, brakeBar: 0 });
    expect(Math.abs(pull.powerLevel - brake.powerLevel)).toBeLessThan(0.0005);
    expect(brake.regenLevel).toBeLessThan(0.0005);
  });
});

describe('Looped noise', () => {
  it('has no click where it starts again', () => {
    let seed = 1;
    const noise = loopNoise(20000, 2000, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    let biggest = 0;
    for (let i = 1; i < noise.length; i++) biggest = Math.max(biggest, Math.abs(noise[i] - noise[i - 1]));
    expect(noise).toHaveLength(20000);
    expect(Math.abs(noise[0] - noise[noise.length - 1])).toBeLessThanOrEqual(biggest);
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
    expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(1.05);
  });

  it('does not gargle, though its notes are not quite in tune with each other', () => {
    const notes = [411, 827, 1243];
    const rough = Float32Array.from({ length: RATE }, (_, i) => 0.15 * notes.reduce((sum, hz) => sum + Math.sin((2 * Math.PI * hz * i) / RATE + hz), 0));
    const made = stitchHorn(rough, RATE);
    const held = made.data.subarray(Math.round(made.loopStart * RATE), Math.round(made.loopEnd * RATE));
    const size = Math.round(RATE * 0.04);
    for (const hz of notes) {
      const levels: number[] = [];
      for (let from = 0; from + size <= held.length; from += size / 4) {
        let [re, im] = [0, 0];
        for (let i = 0; i < size; i++) {
          const v = held[from + i] * (1 - Math.cos((2 * Math.PI * i) / size));
          re += v * Math.cos((2 * Math.PI * hz * i) / RATE);
          im += v * Math.sin((2 * Math.PI * hz * i) / RATE);
        }
        levels.push(Math.hypot(re, im));
      }
      expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(1.05);
    }
  });

  it('loops without a click and keeps the attack as recorded', () => {
    let biggest = 0;
    for (let i = 1; i < loop.length; i++) biggest = Math.max(biggest, Math.abs(loop[i] - loop[i - 1]));
    expect(Math.abs(loop[0] - loop[loop.length - 1])).toBeLessThanOrEqual(biggest);
    expect(horn.data.subarray(0, 3000)).toEqual(toot.subarray(0, 3000));
  });
});
