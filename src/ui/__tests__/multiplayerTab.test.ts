// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { codeIn } from '../multiplayerTab';

describe('a code typed on the Multiplayer tab', () => {
  it('may be typed loosely, or be a whole link', () => {
    expect(codeIn(' gm-mze ')).toBe('GMMZE');
    expect(codeIn('https://metro.example/#race=GMMZE')).toBe('GMMZE');
    expect(codeIn('https://metro.example/?cam=cab#race=gmmze ')).toBe('GMMZE');
  });

  it('is refused when it cannot be one', () => {
    for (const bad of ['', 'GMMZ', 'GMMZEE', 'GMM1E', 'https://metro.example/']) expect(codeIn(bad)).toBeNull();
  });
});
