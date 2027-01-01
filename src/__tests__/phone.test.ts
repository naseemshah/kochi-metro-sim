import { describe, expect, it } from 'vitest';
import { phoneWords, pointIn, viewPoint, viewSize } from '../phone';

describe('phoneWords', () => {
  it('rewrites keyboard door prompts to phone taps', () => {
    expect(phoneWords('Press E to shut the doors. The clock starts then.')).toBe(
      'Tap Close doors. The clock starts then.'
    );
    expect(phoneWords('Everyone is in. Press E.')).toBe('Everyone is in. Tap Close doors.');
    expect(phoneWords('Doors open for 14 s. Shut them with E when you decide.')).toBe('Doors open for 14 s. Tap Close doors when you decide.');
    expect(phoneWords('Hold for them, or press E and go.')).toBe('Hold for them, or tap Close doors and go.');
    expect(phoneWords('Stop at the 3C board, then press E to secure the train.')).toBe(
      'Stop at the 3C board, then tap Secure train.'
    );
    expect(phoneWords('Stop at the 3C board and press E.')).toBe('Stop at the 3C board and tap Secure train.');
    expect(phoneWords('Press H to report & clear. Two hazards are beside the track: press H while passing.')).toBe(
      'Tap Horn to report & clear. Two hazards are beside the track: tap Horn while passing.'
    );
    expect(phoneWords('Put the cursor on a hazard, then press H.')).toBe('Tap on a hazard, then tap Horn.');
  });

  it('strips single-key parenthetical hints and expands notch shorthand', () => {
    expect(phoneWords('Sound the horn (H) to call control.')).toBe('Sound the horn to call control.');
    expect(phoneWords('Use P3 to pull away, and B2 before the ramp. B1 does not hold.')).toBe(
      'Use Power 3 to pull away, and Brake 2 before the ramp. Brake 1 does not hold.'
    );
    expect(phoneWords('B1, B2, B3 and P1, P2, P3')).toBe(
      'Brake 1, Brake 2, Brake 3 and Power 1, Power 2, Power 3'
    );
  });

  it('rewrites the rescue coupler screen hint for dragging', () => {
    expect(phoneWords('The right screen shows the couplers. Touch at 2 km/h or less.')).toBe(
      'Drag the view up to see the couplers on the right screen. Touch at 2 km/h or less.'
    );
  });
});

describe('phone coordinate helpers in unturned mode', () => {
  it('returns window dimensions and passes through client coordinates when not turned', () => {
    (globalThis as unknown as { window: { innerWidth: number; innerHeight: number } }).window = {
      innerWidth: 844,
      innerHeight: 390,
    };
    expect(viewSize()).toEqual([844, 390]);
    expect(viewPoint({ clientX: 120, clientY: 210 })).toEqual({ x: 120, y: 210 });
    const el = { getBoundingClientRect: () => ({ left: 50, top: 30, right: 250, bottom: 130 }) } as Element;
    expect(pointIn(el, { clientX: 120, clientY: 80 })).toEqual({ x: 70, y: 50 });
  });
});
