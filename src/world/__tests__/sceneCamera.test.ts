// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { exteriorCameraOffsets } from '../scene';

describe('external camera framing', () => {
  it('looks from the left outdoors, away from the other track', () => {
    expect(exteriorCameraOffsets('chase')).toEqual({ lateral: -11.5, height: 13.5 });
    expect(exteriorCameraOffsets('chase', 1, true)).toEqual({ lateral: -16, height: 13.5 });
    expect(exteriorCameraOffsets('trackside', -1)).toEqual({ lateral: -24, height: 6.5 });
  });
});
