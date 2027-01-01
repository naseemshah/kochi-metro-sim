import { describe, expect, it } from 'vitest';
import { LEFT, LEVER, LEVER_ANGLE, NOTCHES, PLATE, REGIONS, RIGHT, TOP, WING, slotY, uvAt, type At } from '../cabPrint';

describe('the printed desk', () => {
  const regions = Object.entries(REGIONS);

  it('keeps every piece inside the picture, clear of its neighbours', () => {
    for (const [name, r] of regions) {
      const [u0, v0] = uvAt(r, r.x0, r.y0);
      const [u1, v1] = uvAt(r, r.x0 + r.w / r.px, r.y0 + r.h / r.px);
      for (const k of [u0, v0, u1, v1]) expect(k >= 0 && k <= 1, name).toBe(true);
      for (const [other, q] of regions) {
        if (other === name) continue;
        const apart = r.x + r.w + 4 <= q.x || q.x + q.w + 4 <= r.x || r.y + r.h + 4 <= q.y || q.y + q.h + 4 <= r.y;
        expect(apart, `${name} and ${other}`).toBe(true);
      }
    }
  });

  it('keeps the controls on their plates and out of each other', () => {
    const { gaugeR, ...spots } = RIGHT;
    const right = Object.entries(spots) as Array<[string, At]>;
    const size = (k: string) => (['reservoir', 'cylinder', 'pipe'].includes(k) ? gaugeR * 1.22 : 0.0172);
    for (const [k, [x, y]] of right) {
      expect(x > size(k) && x < PLATE.w - size(k) && y > size(k) && y < PLATE.h - size(k), k).toBe(true);
      for (const [j, [p, q]] of right) if (j !== k) expect(Math.hypot(x - p, y - q), `${k} and ${j}`).toBeGreaterThan(size(k) + size(j));
    }
    expect(LEFT.screen.at[1] + LEFT.screen.h / 2).toBeLessThan(LEFT.knobY - 0.0172);
    const wing = Object.entries(WING).filter(([k]) => k !== 'outline') as Array<[string, At]>;
    for (const [k, a] of wing) for (const [j, b] of wing) if (j !== k) expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${k} and ${j}`).toBeGreaterThan(0.034);
  });

  it('sets the buttons of the right plate in straight rows', () => {
    const { reservoir, cylinder, cylinderLamp, backup, bypass, emergency, loop, deadman, rescue, reset } = RIGHT;
    for (const row of [[reservoir, cylinder, cylinderLamp, backup], [bypass, emergency, loop], [deadman, rescue, reset]])
      for (const at of row) expect(at[1]).toBe(row[0][1]);
    for (const [upper, lower] of [[bypass, deadman], [emergency, rescue], [loop, reset]]) expect(upper[0]).toBe(lower[0]);
  });

  it('has the handle move away from the driver for power, and stay on the worktop', () => {
    const marks = NOTCHES.map(slotY);
    for (let i = 1; i < marks.length; i++) expect(marks[i]).toBeLessThan(marks[i - 1]);
    for (const n of NOTCHES) {
      const r = TOP.lever[1] + LEVER.length * Math.sin((LEVER_ANGLE[n] * Math.PI) / 180);
      expect(r).toBeLessThan(0.36);
      expect(TOP.lever[1] + slotY(n)).toBeGreaterThan(0.145);
      expect(TOP.lever[1] + slotY(n)).toBeLessThan(0.315);
    }
  });
});
