// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { exteriorCameraOffsets } from '../scene';

describe('external camera framing', () => {
  it('keeps Chase and Trackside inside the airport tunnel cross-section', () => {
    for (const mode of ['chase', 'trackside'] as const) {
      const { lateral, height } = exteriorCameraOffsets(mode, true);
      expect(-lateral).toBeGreaterThan(1.5);
      expect(2 - lateral).toBeLessThan(4.6);
      expect(height).toBeGreaterThan(0.3);
      expect(height).toBeLessThan(6.1);
    }
  });

  it('looks from the left outdoors, away from the other track', () => {
    expect(exteriorCameraOffsets('chase', false)).toEqual({ lateral: -11.5, height: 13.5 });
    expect(exteriorCameraOffsets('chase', false, 1, true)).toEqual({ lateral: -16, height: 13.5 });
    expect(exteriorCameraOffsets('trackside', false, -1)).toEqual({ lateral: -24, height: 6.5 });
  });
});
