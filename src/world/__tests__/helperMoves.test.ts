// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { COACH2, type TeamKind } from '../../challenges/rules/coach2';
import { LOADED_SEC, teamAt, type Role, type Spot } from '../helperMoves';

const KINDS = Object.keys(COACH2.handSec) as TeamKind[];
const DT = 1 / 30;
/** In front of some doors the lift is behind, for others ahead. */
const LIFTS = [-40, -24, 8];

describe('helpers on the platform', () => {
  it('wait outside, behind the yellow line, until the doors open', () => {
    for (const kind of KINDS) for (const lift of LIFTS) {
      const there = Object.entries(teamAt(kind, 0, 0, lift)).filter(([, x]) => !x!.aboard);
      expect(there.length, kind).toBeGreaterThan(0);
      for (const [role, x] of there) expect(x!.d, `${kind} ${role}`).toBeGreaterThan(0.9);
    }
  });

  it('are clear of the doorway by the time the doors may shut', () => {
    for (const kind of KINDS) for (const [role, x] of Object.entries(teamAt(kind, 99, COACH2.handSec[kind], -24))) {
      if (kind === 'crew') expect(x!.d, role).toBeLessThan(-0.9);
      else expect(x!.d, `${kind} ${role}`).toBeGreaterThan(0.75);
    }
  });

  it('walk and never jump, nor vanish in plain sight', () => {
    for (const kind of KINDS) for (const lift of LIFTS) {
      let was: Partial<Record<Role, Spot>> = {};
      const times: Array<[number, number]> = [];
      for (let t = -45; t < 0; t += DT) times.push([t, 0]);
      for (let h = 0; h < 75; h += DT) times.push([1 + h, h]);
      times.forEach(([t, h], i) => {
        const now = teamAt(kind, t, h, lift);
        for (const role of new Set([...Object.keys(was), ...Object.keys(now)] as Role[])) {
          const [a, b] = [was[role], now[role]];
          const what = `${kind} ${role} lift ${lift} t ${t.toFixed(2)} h ${h.toFixed(2)}`;
          if (a && b) expect(Math.hypot(a.s - b.s, a.d - b.d), what).toBeLessThan(0.16);
          // At the lift, or out of sight in the coach
          else if (i) expect((a ?? b)!.d > 2.1 || (a ?? b)!.aboard, what).toBeTruthy();
        }
        was = now;
      });
      if (kind !== 'crew') expect(Object.keys(was), kind).toHaveLength(0);
    }
  });

  it('bring out the one who needed them', () => {
    expect(teamAt('medical', 9, 2, -24).trolley!.loaded).toBe(false);
    const loading = teamAt('medical', 9, LOADED_SEC + 0.1, -24).trolley!;
    expect(loading.loaded && loading.aboard && Math.abs(loading.s) > 1.5).toBe(true);
    const out = teamAt('medical', 99, COACH2.handSec.medical, -24);
    expect(out.trolley!.loaded).toBe(true);
    expect(teamAt('ramp', 99, 11, -24).chair!.d).toBeGreaterThan(0);
    expect(teamAt('ramp', 99, 8, -24).plate!.down).toBe(1);
    expect(teamAt('security', 99, COACH2.handSec.security, -24)).toHaveProperty('man2');
    expect(teamAt('staff', 99, 6, -24).girl!.d).toBeGreaterThan(1);
  });
});
