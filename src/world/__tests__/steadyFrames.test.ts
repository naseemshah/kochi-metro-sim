// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { dryness } from '../asphalt';
import { inFront, SHARES, SteadyFrames, targetMs } from '../steadyFrames';

/** Plays `sec` seconds on a computer that takes `cost(share)` ms for a frame, and returns the shares seen. */
function play(s: SteadyFrames, sec: number, cost: (share: number) => number, cap = 60): number[] {
  const seen = [s.share];
  for (let t = 0; t < sec * 1000; ) {
    const ms = Math.max(targetMs(cap), cost(s.share));
    t += ms;
    if (s.note(ms, cap)) seen.push(s.share);
  }
  return seen;
}
const pixels = (fullMs: number, rest = 4) => (share: number) => rest + (fullMs - rest) * share * share;

describe('steady frames', () => {
  it('leaves the picture alone while frames come on time', () => {
    expect(play(new SteadyFrames(), 120, () => 12)).toEqual([1]);
  });

  it('goes down only as far as it needs to', () => {
    const s = new SteadyFrames();
    play(s, 20, pixels(28));
    expect(s.share).toBe(0.85);
  });

  it('gives the picture back where fewer pixels do not help', () => {
    const s = new SteadyFrames();
    play(s, 40, () => 40);
    expect(s.share).toBe(1);
    expect(play(s, 60, () => 40)).toEqual([1]);
  });

  it('keeps the lowest resolution where that helps without being enough', () => {
    const s = new SteadyFrames();
    play(s, 120, pixels(90));
    expect(s.share).toBe(SHARES[SHARES.length - 1]);
  });

  it('tries a higher resolution later, and a failed one only once', () => {
    const s = new SteadyFrames();
    const seen = play(s, 600, pixels(24));
    expect(seen).toEqual([1, 0.85, 1, 0.85]);
  });

  it('comes back up after a heavy stretch', () => {
    const s = new SteadyFrames();
    play(s, 20, pixels(50));
    expect(s.share).toBeLessThan(0.85);
    play(s, 240, pixels(14));
    expect(s.share).toBe(1);
  });

  it('does not mind stalls, or a few long frames', () => {
    const s = new SteadyFrames();
    for (let i = 0; i < 6000; i++) expect(s.note(i % 400 === 0 ? 900 : i % 20 === 0 ? 60 : 16.7, 60)).toBe(false);
  });

  it('takes a low frame rate that the player asked for as it is', () => {
    for (const cap of [30, 45]) expect(play(new SteadyFrames(), 60, () => 10, cap)).toEqual([1]);
    expect(play(new SteadyFrames(), 60, () => 10, 120)).toEqual([1]);
  });

  it('starts again at the full resolution after a reset', () => {
    const s = new SteadyFrames();
    play(s, 20, pixels(50));
    s.reset();
    expect(s.share).toBe(1);
  });
});

describe('a covered window', () => {
  const page = (hidden: boolean, focus: boolean) => ({ hidden, hasFocus: () => focus });

  it('is told from the one in use, also where the browser calls it visible', () => {
    expect(inFront(page(false, true))).toBe(true);
    expect(inFront(page(false, false))).toBe(false);
    expect(inFront(page(true, true))).toBe(false);
  });

  it('leaves the resolution as it was, and help still comes afterwards', () => {
    const s = new SteadyFrames();
    play(s, 20, pixels(28));
    const before = s.share;
    for (let i = 0; i < 400; i++) {
      if (inFront(page(false, false))) s.note(300, 60);
      else s.rest();
    }
    expect(s.share).toBe(before);
    play(s, 20, pixels(50));
    expect(s.share).toBeLessThan(before);
  });
});

describe('asphalt', () => {
  it('is dark at night and when wet, and dries little by little', () => {
    expect(dryness(true, 0)).toBe(0);
    expect(dryness(false, 1)).toBe(0);
    expect(dryness(false, 0.25)).toBe(0.75);
    expect(dryness(false, 0)).toBe(1);
  });
});
