// SPDX-License-Identifier: GPL-3.0-or-later
//
// The friend's train between messages. A train changes speed slowly, so its place now can be worked
// out from where it was a moment ago; what was wrong with that is put right little by little.
import type { GhostPose } from '../challenges/ghost';
import type { TrainAt } from './raceTalk';

/** With nothing heard for this long, the train is taken to coast, and then to brake. */
const COAST_SEC = 1;
export const QUIET_SEC = 3;
const EASE_SEC = 0.3;

export class LiveRival {
  private last: TrainAt | null = null;
  /** How far the picture was from the working-out, m, when the last message came, and when that was. */
  private off = 0;
  private offAt = 0;
  /** Places and times of the race so far, for the gap. */
  private readonly s: number[] = [];
  private readonly t: number[] = [];

  constructor(private readonly startS: number) {}

  push(m: TrainAt, now: number): void {
    // Messages keep their order, but one sent before a reconnection may still arrive
    if (this.last && m.t <= this.last.t) return;
    const shown = this.last ? this.at(now).s : null;
    this.last = m;
    this.off = shown === null ? 0 : shown - this.reckon(now).s;
    this.offAt = now;
    // Far out, as after a lost connection, it is better to jump once than to glide for long
    if (Math.abs(this.off) > 60) this.off = 0;
    if (m.t < 0) return;
    // Until it leaves, the time at the start is the time it is still there
    if (this.s.length === 1 && m.s < this.s[0] + 0.05) this.t[0] = m.t;
    else if (m.s > (this.s[this.s.length - 1] ?? -1)) {
      this.s.push(m.s);
      this.t.push(m.t);
    }
  }

  private reckon(now: number): GhostPose {
    const m = this.last;
    if (!m) return { s: this.startS, speedMs: 0, flags: 0 };
    let left = Math.max(0, now - m.t);
    let { s, v } = m;
    const move = (sec: number, a: number): void => {
      const dt = Math.min(left, sec);
      left -= dt;
      // Brakes stop a train and do not send it back
      const stop = a * v < 0 ? Math.min(dt, -v / a) : dt;
      s += v * stop + 0.5 * a * stop * stop;
      v = a * v < 0 && stop < dt ? 0 : v + a * stop;
    };
    move(COAST_SEC, Math.abs(v) < 0.01 && m.a < 0 ? 0 : m.a);
    move(QUIET_SEC - COAST_SEC, 0);
    move(Infinity, v > 0 ? -0.6 : 0);
    return { s, speedMs: v, flags: m.f };
  }

  at(now: number): GhostPose {
    const p = this.reckon(now);
    if (this.off) p.s += this.off * Math.exp(-Math.max(0, now - this.offAt) / EASE_SEC);
    return p;
  }

  quietSec(now: number): number {
    return this.last ? Math.max(0, now - this.last.t) : 0;
  }

  /** When the train first got as far as `s`, or left the start; null if it has not. */
  timeAt(s: number): number | null {
    return firstTimeAt(this.s, this.t, s);
  }
}

/** Finds a place in rising lists of places and times. For the first place, that is when it was left. */
export function firstTimeAt(places: readonly number[], times: readonly number[], s: number): number | null {
  const n = places.length;
  if (!n || places[n - 1] < s) return null;
  if (places[0] >= s) {
    let i = 0;
    while (i + 1 < n && places[i + 1] <= places[0]) i++;
    return times[i];
  }
  let [a, b] = [0, n - 1];
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (places[mid] >= s) b = mid;
    else a = mid;
  }
  return times[a] + ((times[b] - times[a]) * (s - places[a])) / Math.max(1e-6, places[b] - places[a]);
}
