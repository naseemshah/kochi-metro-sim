// SPDX-License-Identifier: GPL-3.0-or-later
//
// Soft noise that plays round and round without a seam, for the rails, the rain and the brakes.

/** `length` samples whose end runs on into their start: the noise past the end is faded into the start over `fade` samples. */
export function loopNoise(length: number, fade: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const raw = new Float32Array(length + fade);
  let b = 0;
  for (let i = 0; i < raw.length; i++) {
    b = 0.96 * b + (random() * 2 - 1) * 0.08;
    raw[i] = Math.max(-1, Math.min(1, b * 2.4));
  }
  const loop = raw.slice(0, length);
  // Equal power, so that the join is no quieter than the rest
  for (let i = 0; i < fade; i++) loop[i] = raw[i] * Math.sqrt(i / fade) + raw[length + i] * Math.sqrt(1 - i / fade);
  return loop;
}
