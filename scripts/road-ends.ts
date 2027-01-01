// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The game draws the road along a line itself, so the map scripts leave out what the map has in its place. Roads
 * that run into it were cut there too, metres short of its edge. This leads them on until they meet it.
 */
type P = [number, number];

export interface MainRoad {
  /** From the middle of the line to the edge of the drawn road. */
  half: number;
  locate(x: number, z: number): { c: number; dist: number; lat: number };
  at(c: number, right: number): P;
}

/** What becomes of a point of a mapped road: drawn, left out in favour of the main road, or left out for another reason. */
export type Fate = 'keep' | 'main' | 'out';

/** A road follows its own course into the main road for at most this far. */
const FOLLOW_M = 130;
/** One that does not get there by itself is led straight across if it comes this close. */
const ACROSS_M = 34;

const key = (p: P): string => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;

/** What to add past the last drawn point `from`; `before` is the point before it and `rest` the way's own points from there. */
function lead(from: P, before: P, rest: P[], width: number, main: MainRoad): P[] {
  const out: P[] = [];
  let best = { dist: main.locate(from[0], from[1]).dist, n: 0 };
  if (best.dist < main.half - 0.5) return [];
  let [last, len] = [from, 0];
  course: for (const p of rest) {
    const d = Math.hypot(p[0] - last[0], p[1] - last[1]);
    if (d < 0.01) continue;
    const n = Math.max(1, Math.ceil(d / 2));
    for (let k = 1; k <= n; k++) {
      const q: P = [last[0] + ((p[0] - last[0]) * k) / n, last[1] + ((p[1] - last[1]) * k) / n];
      const l = main.locate(q[0], q[1]);
      const t = main.at(l.c + 1, 0);
      const o = main.at(l.c, 0);
      // The flatter it meets the edge, the further in, or a corner of its square end would stay open
      const along = Math.abs((p[0] - last[0]) * (t[0] - o[0]) + (p[1] - last[1]) * (t[1] - o[1])) / d;
      if (l.dist < main.half - 0.5 - Math.min(3, (width / 2) * along)) return [...out, q];
      if (l.dist < best.dist) best = { dist: l.dist, n: out.length + 1 };
      if (k === n || best.n === out.length + 1) out.push(q);
      len += d / n;
      if (len > FOLLOW_M) break course;
    }
    last = p;
  }
  if (best.dist > ACROSS_M) return [];
  const way = out.slice(0, best.n);
  const end = way[way.length - 1] ?? from;
  const prev = way[way.length - 2] ?? (way.length ? from : before);
  const l = main.locate(end[0], end[1]);
  const [o, t] = [main.at(l.c, 0), main.at(l.c + 1, 0)];
  const along = ((end[0] - prev[0]) * (t[0] - o[0]) + (end[1] - prev[1]) * (t[1] - o[1])) / (Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1);
  return [...way, main.at(l.c + along * Math.min(14, l.dist - main.half + 2), Math.sign(l.lat) * (main.half - 1.5))];
}

/**
 * Cuts ways into the runs to draw, each at most `most` points long. `cut` are the points at which some way was left
 * out for the main road: one that only ends at such a point is led on as well.
 */
export function runsToMain(line: P[], fate: readonly Fate[], width: number, cut: ReadonlySet<string>, main: MainRoad, most = 26): P[][] {
  const out: P[][] = [];
  for (let i = 0; i < line.length; i++) {
    if (fate[i] !== 'keep') continue;
    let j = i;
    while (j + 1 < line.length && fate[j + 1] === 'keep') j++;
    const own = line.slice(i, j + 1);
    const toward = (k: number, step: 1 | -1): P[] => {
      const rest: P[] = [];
      for (let q = k + step; q >= 0 && q < line.length && fate[q] !== 'out'; q += step) rest.push(line[q]);
      const isEnd = k + step < 0 || k + step >= line.length;
      if (isEnd ? !cut.has(key(line[k])) : fate[k + step] !== 'main') return [];
      return lead(line[k], line[k - step] ?? line[k], rest, width, main);
    };
    const all = [...toward(i, -1).reverse(), ...own, ...toward(j, 1)];
    for (let k = 0; k < all.length - 1; k += most - 1) out.push(all.slice(k, k + most));
    i = j;
  }
  return out;
}

export function pointsCut(ways: ReadonlyArray<{ line: P[]; fate: readonly Fate[] }>): Set<string> {
  return new Set(ways.flatMap((w) => w.line.filter((_, i) => w.fate[i] === 'main').map(key)));
}
