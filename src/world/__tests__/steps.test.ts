// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { finish, inSlices } from '../steps';

function* job(n: number, ms: number, log: number[]): Generator<void, string> {
  for (let i = 0; i < n; i++) {
    const until = performance.now() + ms;
    while (performance.now() < until);
    log.push(i);
    yield;
  }
  return 'made';
}

describe('work in steps', () => {
  it('gives the same result at once and in slices', async () => {
    const [a, b]: number[][] = [[], []];
    expect(finish(job(20, 0, a))).toBe('made');
    expect(await inSlices(job(20, 0, b))).toBe('made');
    expect(b).toEqual(a);
  });

  // That clicks and drawing get in between can only be seen in a browser: Node hands over messages in one go
  it('takes breaks, and tells of each', async () => {
    const log: number[] = [];
    const at: number[] = [];
    await inSlices(job(30, 3, log), () => at.push(log.length));
    expect(at.length).toBeGreaterThan(3);
    expect(at[0]).toBeLessThan(30);
  });

  it('passes on what goes wrong', async () => {
    const bad = (function* (): Generator<void, void> {
      yield;
      throw new Error('no ground');
    })();
    await expect(inSlices(bad)).rejects.toThrow('no ground');
  });
});
