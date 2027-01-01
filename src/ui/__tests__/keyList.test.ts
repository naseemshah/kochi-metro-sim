// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KEY_LIST } from '../keyList';

/** Keys of a single challenge, which its briefing explains. */
const CHALLENGE_KEYS = ['KeyP', 'KeyF', 'KeyT', 'Digit3', 'Digit4'];
const NAMES: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc' };
const nameOf = (code: string): string => NAMES[code] ?? code.replace(/^(Key|Digit)/, '');

describe('the lists of keys', () => {
  it('name every key that the game answers, and no other', () => {
    const main = fs.readFileSync('src/main.ts', 'utf8');
    const cab = fs.readFileSync('src/ui/cabControls.ts', 'utf8');
    const handled = new Set([
      ...[...main.slice(main.indexOf('switch (e.code)')).matchAll(/case '(Key\w|Digit\d|Arrow\w+|Space|Escape)'/g)].map((m) => m[1]),
      ...[...cab.matchAll(/e\.code === '(\w+)'/g)].map((m) => m[1]),
    ]);
    for (const code of CHALLENGE_KEYS) expect(handled.delete(code), code).toBe(true);
    const listed = KEY_LIST.flatMap((r) => (r.or ? [r.key, r.or] : [r.key]));
    expect(listed.sort()).toEqual([...handled].map(nameOf).sort());
  });

  it('keep the panel beside the small map to three columns of four', () => {
    expect(KEY_LIST.filter((r) => r.short)).toHaveLength(12);
  });
});
