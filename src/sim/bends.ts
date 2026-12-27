// SPDX-License-Identifier: GPL-3.0-or-later
//
// What a bend does to a train: the push to the outside that the tilt of the track does not take up.
import type { TrackSpline } from './spline';

const G = 9.81;
/** Middles of the coaches behind the nose, m. */
const COACH_CENTRES_M = [11.1, 33.28, 55.45];
/** Between the middles of the two rail heads, mm. */
const RAIL_SPACING_MM = 1500;

/** How much higher the outer rail is, mm, by radius: Table 5.1 of the 2011 project report. */
const CANT_TABLE: Array<[radiusM: number, cantMm: number]> = [
  [400, 110], [500, 90], [800, 60], [1000, 50], [2000, 30], [3000, 20],
];

export function cantMm(radiusM: number): number {
  const [first, last] = [CANT_TABLE[0], CANT_TABLE[CANT_TABLE.length - 1]];
  if (radiusM <= first[0]) return first[1];
  if (radiusM >= last[0]) return radiusM > 5000 ? 0 : last[1];
  const i = CANT_TABLE.findIndex(([r]) => r > radiusM);
  const [[r0, c0], [r1, c1]] = [CANT_TABLE[i - 1], CANT_TABLE[i]];
  return c0 + ((c1 - c0) * (radiusM - r0)) / (r1 - r0);
}

export interface Bend {
  from: number;
  to: number;
  /** Tightest radius, m. */
  radiusM: number;
  /** 1 to the right, -1 to the left. */
  turns: 1 | -1;
  /** The speed on its board, km/h. */
  boardKmh: number;
}

/** Curvature and tilt along a line, eased in and out as on real transition curves. */
export class BendProfile {
  /** 1/m, positive where the track turns right. */
  private readonly curve: Float64Array;
  /** Push to the inside that the tilt gives, m/s², signed like the curve. */
  private readonly tilt: Float64Array;
  private readonly stepM: number;
  readonly bends: Bend[] = [];

  constructor(spline: TrackSpline) {
    this.stepM = spline.stepM;
    const n = spline.samples.length;
    const raw = new Float64Array(n);
    const rawTilt = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const [a, b] = [spline.samples[Math.max(0, i - 2)], spline.samples[Math.min(n - 1, i + 2)]];
      const sign = a.tx * b.tz - a.tz * b.tx >= 0 ? 1 : -1;
      const r = spline.samples[i].radius;
      raw[i] = r > 5000 ? 0 : sign / r;
      rawTilt[i] = (sign * G * cantMm(r)) / RAIL_SPACING_MM;
    }
    const half = Math.max(1, Math.round(20 / this.stepM));
    const ease = (src: Float64Array): Float64Array =>
      src.map((_, i) => {
        let sum = 0;
        for (let k = i - half; k <= i + half; k++) sum += src[Math.max(0, Math.min(n - 1, k))];
        return sum / (2 * half + 1);
      });
    this.curve = ease(raw);
    this.tilt = ease(rawTilt);

    // Bends worth calling out to a driver: those with a board of their own
    for (let i = 0; i < n; ) {
      const turns = Math.sign(this.curve[i]);
      if (Math.abs(this.curve[i]) < 1 / 260) {
        i++;
        continue;
      }
      let j = i;
      let most = 0;
      let board = 80;
      while (j < n && Math.sign(this.curve[j]) === turns && Math.abs(this.curve[j]) >= 1 / 260) {
        most = Math.max(most, Math.abs(this.curve[j]));
        board = Math.min(board, spline.samples[j].limitKmh);
        j++;
      }
      if ((j - i) * this.stepM >= 35) this.bends.push({ from: i * this.stepM, to: j * this.stepM, radiusM: 1 / most, turns: turns as 1 | -1, boardKmh: board });
      i = j;
    }
  }

  private at(list: Float64Array, s: number): number {
    const f = Math.max(0, Math.min(list.length - 1.001, s / this.stepM));
    const i = Math.floor(f);
    return list[i] + (list[i + 1] - list[i]) * (f - i);
  }

  /** What is felt at one place, m/s²: positive pushes to the left, as in a right-hand bend. */
  pushAt(s: number, speedMs: number): number {
    return speedMs * speedMs * this.at(this.curve, s) - this.at(this.tilt, s);
  }

  /** The strongest push on any coach of a train with its nose at `frontS`; none when it leans inwards. */
  onTrain(frontS: number, speedMs: number): number {
    let most = 0;
    for (const c of COACH_CENTRES_M) {
      const turns = Math.sign(this.at(this.curve, frontS - c));
      const out = this.pushAt(frontS - c, speedMs) * turns;
      if (out > Math.abs(most)) most = out * turns;
    }
    return most;
  }

  /** The speed at which a train with its nose here feels this much, m/s. */
  speedFor(frontS: number, pushMs2: number): number {
    let v = Infinity;
    for (const c of COACH_CENTRES_M) {
      const k = Math.abs(this.at(this.curve, frontS - c));
      if (k > 1 / 5000) v = Math.min(v, Math.sqrt((pushMs2 + Math.abs(this.at(this.tilt, frontS - c))) / k));
    }
    return v;
  }

  /** The bend the train is in, or the next one within `aheadM`. */
  nextBend(s: number, aheadM: number): Bend | null {
    return this.bends.find((b) => s < b.to && b.from - s < aheadM) ?? null;
  }
}
