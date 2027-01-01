// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CREDITS } from '../credits';

describe('Credits', () => {
  const all = CREDITS.flatMap((g) => g.items);

  it('names every package the game is built with', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
    const used = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).sort();
    expect(all.flatMap((c) => c.packages ?? []).sort()).toEqual(used);
  });

  it('names each thing once, with a secure link', () => {
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length);
    for (const c of all) expect(c.url).toMatch(/^https:\/\//);
  });
});
