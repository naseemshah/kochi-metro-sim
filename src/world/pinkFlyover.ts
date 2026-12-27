// SPDX-License-Identifier: GPL-3.0-or-later
//
// The road flyover of NH 66 at Palarivattom, which passes under Alinchuvadu station and over the road
// below it. Its line is mapped; deck height, width and pier spacing are estimates.
import { GeoBatch, at, frameAt } from './geoKit';
import type { PinkFlyover } from './pinkPlan';

/** Adds the flyover to a batch with the materials `concrete`, `asphalt`, `paint` and `lamp`. */
export function addPinkFlyover(b: GeoBatch, f: PinkFlyover, heightAt: (x: number, z: number) => number): void {
  const H = f.half;
  const steps: number[] = [];
  for (let s = 0; s < f.length; s += 8) steps.push(s);
  steps.push(f.length);
  // Pale deck on a box girder with sloping sides
  b.ribbon('concrete', f, steps, [[-H, 0], [H, 0], [H, -0.42], [H - 2.4, -0.62], [H - 3.4, -1.55], [-H + 3.4, -1.55], [-H + 2.4, -0.62], [-H, -0.42]], { closed: true, caps: true, color: 0xcfccc0 });
  for (const side of [-1, 1]) {
    const o = side * (H / 2);
    b.ribbon('asphalt', f, steps, [[o - H / 2 + 0.45, 0.03], [o + H / 2 - 0.45, 0.03]]);
    for (const e of [-3.3, 3.3]) b.ribbon('paint', f, steps, [[o + e - 0.07, 0.05], [o + e + 0.07, 0.05]], { color: 0xe8e6de });
    // Solid crash barrier
    const x = side * (H - 0.22);
    b.ribbon('concrete', f, steps, [[x - 0.22, 0], [x - 0.12, 0.95], [x + 0.12, 0.95], [x + 0.22, 0]], { color: 0xe3e0d6 });
  }
  b.ribbon('concrete', f, steps, [[-0.3, 0], [-0.12, 0.85], [0.12, 0.85], [0.3, 0]], { color: 0xd8d5ca });
  for (let s = 5; s < f.length; s += 9) {
    for (const o of [-H / 2, H / 2]) b.ribbon('paint', f, [s, Math.min(f.length, s + 3.4)], [[o - 0.07, 0.05], [o + 0.07, 0.05]], { color: 0xe8e6de });
  }
  for (const s of f.piers) {
    const p = f.sampleAt(s);
    const h = p.y - heightAt(p.x, p.z);
    b.box('concrete', 9.6, 1.1, 1.9, frameAt(f, s, 0, -2.1), 0xc9c6ba);
    b.box('concrete', 3.4, h - 2.2, 1.6, frameAt(f, s, 0, -(h + 2.6) / 2), 0xc4c1b5);
    b.box('paint', 3.44, 0.9, 1.64, frameAt(f, s, 0, -h + 0.75), 0xd9a514);
  }
  // Earth-filled ends between concrete walls
  for (const [from, to] of [[0, f.piers[0]], [f.piers[f.piers.length - 1], f.length]]) {
    for (let s = from; s < to; s += 6) {
      const e = Math.min(to, s + 6);
      const p = f.sampleAt((s + e) / 2);
      const h = p.y - heightAt(p.x, p.z) - 0.3;
      if (h > 0.25) b.box('concrete', H * 2 - 0.6, h + 0.5, e - s + 0.06, frameAt(f, (s + e) / 2, 0, -h / 2 - 0.5), 0xbdb9ac);
    }
  }
  for (let s = 14; s < f.length; s += 30) {
    // None under the station
    if (Math.abs(s - f.crossing) < 26) continue;
    const m = frameAt(f, s, 0, 0);
    b.box('paint', 0.16, 8, 0.16, m.clone().multiply(at(0, 4.6, 0)), 0x8d969b);
    for (const e of [-1, 1]) {
      b.box('paint', 2, 0.08, 0.08, m.clone().multiply(at(e, 8.5, 0, 0, 0, e * 0.12)), 0x8d969b);
      b.box('lamp', 0.7, 0.1, 0.28, m.clone().multiply(at(e * 2, 8.6, 0)));
    }
  }
}
