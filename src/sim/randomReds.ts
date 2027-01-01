// SPDX-License-Identifier: GPL-3.0-or-later
//
// On an ordinary trip a signal is red now and then, by chance. Nothing is drawn up beforehand: each signal
// is decided as the train comes to it. Reds are short, never close together, and cost no points.
import type { HomeSignal } from './stationPoints';

export const REDS = {
  /** How likely the starter signal at a platform is to stay red after the doors shut, and for how long (s). */
  starterChance: 0.15,
  starterSec: [6, 14],
  /** The same for a signal ahead of points, counted from when the train is `armM` away. */
  homeChance: 0.35,
  homeSec: [14, 24],
  armM: 360,
  /** This many signals after a red one are green. */
  quiet: 2,
} as const;

/** A signal is decided before the driver can see it, and is left green if there is no longer room to brake. */
const DECIDE_M = { from: 1600, to: 450 };
/** From here on the driver is told of a red signal, and the game runs at normal speed. */
export const RED_NEAR_M = 600;
/** Longest that getting away after the signal cleared counts as time lost to it. */
const AWAY_SEC = 15;

interface HomeRed {
  sig: HomeSignal;
  red: boolean;
  /** Seconds left once the train is near. */
  holdSec: number;
  sinceClearSec: number;
  /** Fastest the train has gone since it was told, and the time it has lost against that. */
  topMs: number;
  lostSec: number;
}

export class RandomReds {
  private sinceRed: number = REDS.quiet;
  private decided = new Set<string>();
  private home: HomeRed | null = null;

  constructor(private readonly random: () => number = Math.random) {}

  reset(): void {
    this.sinceRed = REDS.quiet;
    this.decided.clear();
    this.home = null;
  }

  /** Extra seconds that the starter signal at this station stays red; 0 for most of them. */
  starter(code: string): number {
    return this.draw(code, REDS.starterChance) ? this.between(REDS.starterSec) : 0;
  }

  /**
   * Moves on by `dt` with the nose at `noseS`, by forward chainage. Gives the seconds that a red signal
   * has cost the train once it is past it, and 0 otherwise.
   */
  update(dt: number, noseS: number, north: boolean, speedMs: number, homes: readonly HomeSignal[]): number {
    const way = north ? -1 : 1;
    if (!this.home) {
      for (const sig of homes) {
        const ahead = (sig.s - noseS) * way;
        if (sig.reversed !== north || ahead > DECIDE_M.from || ahead < DECIDE_M.to) continue;
        if (this.draw(`home ${sig.s}`, REDS.homeChance)) {
          this.home = { sig, red: true, holdSec: this.between(REDS.homeSec), sinceClearSec: 0, topMs: 0, lostSec: 0 };
          break;
        }
      }
      return 0;
    }
    const h = this.home;
    const ahead = (h.sig.s - noseS) * way;
    if (ahead <= 0) {
      this.home = null;
      return h.lostSec;
    }
    if (h.red && ahead <= REDS.armM) {
      h.holdSec -= dt;
      if (h.holdSec <= 0) h.red = false;
    } else if (!h.red) h.sinceClearSec += dt;
    if (ahead <= RED_NEAR_M && h.sinceClearSec < AWAY_SEC) {
      h.topMs = Math.max(h.topMs, speedMs);
      if (h.topMs > 1) h.lostSec += dt * (1 - speedMs / h.topMs);
    }
    return 0;
  }

  /** The signal ahead of points that is red now. */
  get redHome(): HomeSignal | null {
    return this.home?.red ? this.home.sig : null;
  }

  private draw(key: string, chance: number): boolean {
    if (this.decided.has(key)) return false;
    this.decided.add(key);
    const red = this.sinceRed >= REDS.quiet && this.random() < chance;
    this.sinceRed = red ? 0 : this.sinceRed + 1;
    return red;
  }

  private between([from, to]: readonly [number, number]): number {
    return from + (to - from) * this.random();
  }
}
