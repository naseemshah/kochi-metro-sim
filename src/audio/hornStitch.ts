// SPDX-License-Identifier: GPL-3.0-or-later
//
// Turns the horn recording, one short toot, into a horn that can be held. The attack stays as recorded.
// The steady note after it is laid down again and again in overlapping pieces, each slid to where its
// wave lines up with what is already there, until it is long enough to loop unheard.

export interface StitchedHorn {
  /** Attack, held note, then the recording's own dying echo. */
  data: Float32Array<ArrayBuffer>;
  /** Seconds into `data`. */
  loopStart: number;
  loopEnd: number;
  tailStart: number;
}

/** Full-strength part of public/audio/metro-horn.mp3, in seconds. */
const STEADY_FROM = 0.075;
const STEADY_TO = 0.195;
/** A tap on the horn still sounds this long. */
export const HORN_MIN_SEC = 0.22;

const LOOP_SEC = 1.6;
const PIECE_SEC = 0.05;
/** Longer than one wave of the horn's lowest note, about 410 Hz. */
const SLIDE_SEC = 0.003;

/** Offset in 0..slide where `src` from `from` best continues `want`. */
function lineUp(src: Float32Array, from: number, slide: number, want: Float32Array): number {
  let best = 0;
  let bestScore = -Infinity;
  for (let k = 0; k <= slide; k++) {
    let dot = 0;
    let power = 1e-9;
    for (let i = 0; i < want.length; i++) {
      const v = src[from + k + i];
      dot += v * want[i];
      power += v * v;
    }
    const score = dot / Math.sqrt(power);
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}

export function stitchHorn(rec: Float32Array, rate: number): StitchedHorn {
  const at = (sec: number): number => Math.round(sec * rate);
  const from = at(STEADY_FROM);
  const steady = rec.slice(from, at(STEADY_TO));

  // Even out the loudness of the steady part, or every repeat would pulse
  const half = at(0.012);
  const sum = new Float64Array(steady.length + 1);
  for (let i = 0; i < steady.length; i++) sum[i + 1] = sum[i] + steady[i] * steady[i];
  const mean = Math.sqrt(sum[steady.length] / steady.length);
  const even = steady.map((v, i) => {
    const a = Math.max(0, i - half);
    const b = Math.min(steady.length, i + half);
    return (v * mean) / Math.max(1e-4, Math.sqrt((sum[b] - sum[a]) / (b - a)));
  });

  const piece = at(PIECE_SEC);
  const hop = piece >> 1;
  const slide = at(SLIDE_SEC);
  const room = even.length - piece - slide - 1;
  const fade = (i: number): number => 0.5 - 0.5 * Math.cos((Math.PI * i) / hop);

  // Attack as recorded, running into the evened-out note
  const held = new Float32Array(from + at(LOOP_SEC) + 4 * piece);
  held.set(rec.subarray(0, from));
  held.set(even.subarray(0, piece), from);
  for (let i = 0; i < hop; i++) held[from + i] = steady[i] + (even[i] - steady[i]) * fade(i);
  let end = from + piece;
  // Each piece comes from another part of the note, so that no short pattern repeats
  for (let n = 1; end + hop < held.length; n++) {
    const start = end - hop;
    const pick = Math.floor(((n * 0.618034) % 1) * room);
    const src = pick + lineUp(even, pick, slide, held.subarray(start, end));
    for (let i = 0; i < piece; i++) {
      const v = even[src + i];
      held[start + i] = i < hop ? held[start + i] + (v - held[start + i]) * fade(i) : v;
    }
    end += hop;
  }

  // Close the loop where the note lines up with its own start, and blend across the join
  const loopStart = from + piece;
  const target = held.slice(loopStart - hop, loopStart);
  const near = loopStart + at(LOOP_SEC);
  const loopEnd = near + lineUp(held, near - hop, slide, target);
  for (let i = 0; i < hop; i++) {
    const j = loopEnd - hop + i;
    held[j] += (target[i] - held[j]) * fade(i);
  }

  const tail = rec.subarray(at(STEADY_TO));
  // Interpolation at the loop's end reads one sample on, so carry the start over
  const guard = 64;
  const data = new Float32Array(loopEnd + guard + tail.length);
  data.set(held.subarray(0, loopEnd));
  data.set(held.subarray(loopStart, loopStart + guard), loopEnd);
  data.set(tail, loopEnd + guard);
  return { data, loopStart: loopStart / rate, loopEnd: loopEnd / rate, tailStart: (loopEnd + guard) / rate };
}
