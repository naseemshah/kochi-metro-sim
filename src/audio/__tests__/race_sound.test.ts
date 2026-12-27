// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { startLights } from '../../challenges/rules/race';
import { raceMix, type RaceSoundState } from '../raceSound';

const calm: RaceSoundState = {
  speedMs: 20, push: 0, sliding: false, lifting: false, stopping: false, flats: 0, heat: 0, sway: 0, brake: 0, rival: 0, rivalStrain: 0,
};

describe('the sound of the race', () => {
  it('screeches in a bend, more the harder it is taken, to either side', () => {
    expect(raceMix(calm).screech).toBe(0);
    const at = [0.4, 0.6, 0.85].map((push) => raceMix({ ...calm, push }).screech);
    expect(at[0]).toBeGreaterThan(0.05);
    expect(at[1]).toBeGreaterThan(at[0] * 2);
    expect(at[2]).toBeGreaterThan(0.9);
    expect(raceMix({ ...calm, push: -0.6 }).screech).toBe(at[1]);
  });

  it('grinds only when the wheels press hard, and groans when they lift', () => {
    expect(raceMix({ ...calm, push: 0.45 }).grind).toBe(0);
    expect(raceMix({ ...calm, push: 0.9 }).grind).toBeGreaterThan(0.8);
    expect(raceMix({ ...calm, push: 1.05, lifting: true }).groan).toBe(1);
  });

  it('squeals from the brakes near a stand, and at speed once they are hot', () => {
    expect(raceMix({ ...calm, brake: 1 }).brakes).toBe(0);
    expect(raceMix({ ...calm, brake: 1, speedMs: 3 }).brakes).toBeGreaterThan(0.3);
    expect(raceMix({ ...calm, brake: 1, heat: 0.5 }).brakes).toBeGreaterThan(0.8);
  });

  it('is quiet when the train stands', () => {
    const still = raceMix({ ...calm, speedMs: 0, push: 1, sliding: true, lifting: true, brake: 1, heat: 1 });
    expect(Object.values(still).every((x) => x === 0)).toBe(true);
  });
});

describe('the start signal', () => {
  it('goes from red through amber to green, and is never dark', () => {
    const shown = [-4, -1.5, -0.5, 0, 90].map((t) => Object.entries(startLights(t)).filter(([, on]) => on).map(([k]) => k).join('+'));
    expect(shown).toEqual(['red', 'red+amber', 'amber', 'green', 'green']);
  });
});
