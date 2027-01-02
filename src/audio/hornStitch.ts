// SPDX-License-Identifier: GPL-3.0-or-later
//
// Turns the horn recording, one short toot, into a horn that can be held. The attack stays as recorded.
// The note after it is made afresh from the notes heard in the recording, each at its own pitch and
// loudness, and held perfectly steady. Repeating pieces of the recording itself makes the horn gargle:
// its notes are not quite in tune with each other, so no two pieces ever line up.

export interface StitchedHorn {
  /** Attack, then the held note. */
  data: Float32Array<ArrayBuffer>;
  /** Seconds into `data`. */
  loopStart: number;
  loopEnd: number;
}

/** Full-strength part of public/audio/metro-horn.mp3, in seconds. */
const STEADY_FROM = 0.075;
const STEADY_TO = 0.195;
/** A tap on the horn still sounds this long. */
export const HORN_MIN_SEC = 0.22;

const LOOP_SEC = 2;
/** The recorded attack melts into the held note over this long. */
const BLEND_SEC = 0.06;
const LOWEST_HZ = 200;
const HIGHEST_HZ = 6000;
/** Two notes closer than this would beat against each other. */
const APART_HZ = 150;
/** Notes fainter than this share of the strongest are left out, as is any past the first few. */
const FAINTEST = 0.02;
const MOST_NOTES = 14;

/** How strongly `hz` sounds in `x`, faded in and out so that its neighbours do not leak in. */
function strength(x: Float32Array, rate: number, hz: number): number {
  const w = (2 * Math.PI * hz) / rate;
  const turn = 2 * Math.cos(w);
  let a = 0;
  let b = 0;
  for (let i = 0; i < x.length; i++) {
    const c = x[i] + turn * a - b;
    b = a;
    a = c;
  }
  return Math.sqrt(Math.max(0, a * a + b * b - turn * a * b));
}

/** The pitches heard in `x`, strongest first. */
function findNotes(x: Float32Array, rate: number): number[] {
  const soft = x.map((v, i) => v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (x.length - 1))));
  const STEP = 8;
  const hz = Array.from({ length: Math.floor((HIGHEST_HZ - LOWEST_HZ) / STEP) }, (_, i) => LOWEST_HZ + i * STEP);
  const level = hz.map((f) => strength(soft, rate, f));
  const peaks = hz
    .map((f, i) => ({ f, level: level[i], top: level[i] > (level[i - 1] ?? Infinity) && level[i] >= (level[i + 1] ?? Infinity) }))
    .filter((p) => p.top)
    .sort((p, q) => q.level - p.level);
  const notes: number[] = [];
  for (const p of peaks) {
    if (notes.length === MOST_NOTES || p.level < peaks[0].level * FAINTEST) break;
    if (notes.some((f) => Math.abs(f - p.f) < APART_HZ)) continue;
    let best = p.f;
    let most = 0;
    for (let f = p.f - STEP; f <= p.f + STEP; f++) {
      const s = strength(soft, rate, f);
      if (s > most) [most, best] = [s, f];
    }
    notes.push(best);
  }
  return notes;
}

/** Cosine and sine level of each note, fitted to `x` all together (least squares). */
function fitNotes(x: Float32Array, rate: number, notes: number[]): number[] {
  const waves = notes.flatMap((hz) => [Math.cos, Math.sin].map((wave) => Float64Array.from(x, (_, i) => wave((2 * Math.PI * hz * i) / rate))));
  const n = waves.length;
  const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  };
  const m = waves.map((a) => [...waves.map((b) => dot(a, b)), dot(a, x)]);
  for (let c = 0; c < n; c++) {
    for (let r = c + 1; r < n; r++) {
      const k = m[r][c] / m[c][c];
      for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j];
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let v = m[r][n];
    for (let j = r + 1; j < n; j++) v -= m[r][j] * out[j];
    out[r] = v / m[r][r];
  }
  return out;
}

export function stitchHorn(rec: Float32Array, rate: number): StitchedHorn {
  const at = (sec: number): number => Math.round(sec * rate);
  const from = at(STEADY_FROM);
  const steady = rec.slice(from, at(STEADY_TO));
  const loop = at(LOOP_SEC);
  // Whole waves only, so that the loop's end runs on into its start
  const notes = findNotes(steady, rate).map((hz) => (Math.round((hz * loop) / rate) * rate) / loop);
  const levels = fitNotes(steady, rate, notes);

  const held = new Float32Array(loop);
  notes.forEach((hz, k) => {
    const w = (2 * Math.PI * hz) / rate;
    const level = Math.hypot(levels[2 * k], levels[2 * k + 1]);
    const phase = Math.atan2(levels[2 * k + 1], levels[2 * k]);
    for (let i = 0; i < loop; i++) held[i] += level * Math.cos(w * i - phase);
  });
  // As loud as the recording
  const loudness = (x: Float32Array): number => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
  const gain = loudness(steady) / Math.max(1e-6, loudness(held));

  const blend = at(BLEND_SEC);
  const loopStart = from + blend;
  // Interpolation at the loop's end reads one sample on, so carry the start over
  const data = new Float32Array(loopStart + loop + 64);
  data.set(rec.subarray(0, loopStart));
  for (let i = 0; from + i < data.length; i++) {
    const k = i < blend ? 0.5 - 0.5 * Math.cos((Math.PI * i) / blend) : 1;
    data[from + i] += (held[i % loop] * gain - data[from + i]) * k;
  }
  return { data, loopStart: loopStart / rate, loopEnd: (loopStart + loop) / rate };
}
