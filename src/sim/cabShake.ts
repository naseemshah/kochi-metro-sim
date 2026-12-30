// SPDX-License-Identifier: GPL-3.0-or-later
//
// How the cab moves about on its springs at speed. The driver's view and whatever stands on the desk
// take it from here, so that what is seen to shake is what is shaken.

/** Side to side and up and down: radians per second, metres for each m/s of speed, and the most there is, m. */
const SIDE = { rate: 7.2, perMs: 0.00028, max: 0.006 };
const NOD = { rate: 5.4, perMs: 0.00018, max: 0.004 };

const reach = (w: typeof SIDE, speedMs: number): number => Math.min(w.max, speedMs * w.perMs);

/** Where the driver's eyes are, seen from their place at rest: to the right and up, m. */
export function cabShake(sec: number, speedMs: number): { x: number; y: number } {
  return { x: Math.sin(sec * SIDE.rate) * reach(SIDE, speedMs), y: Math.sin(sec * NOD.rate) * reach(NOD, speedMs) };
}

/** The push of the same shake on things standing on the desk, m/s²: to the left, and back from the nodding of the nose. */
export function cabShakePush(sec: number, speedMs: number): { left: number; back: number } {
  const p = cabShake(sec, speedMs);
  return { left: p.x * SIDE.rate ** 2, back: p.y * NOD.rate ** 2 };
}
