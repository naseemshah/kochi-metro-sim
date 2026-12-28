// SPDX-License-Identifier: GPL-3.0-or-later
//
// A drive kept to be raced against: where the train was, five times a second. Kept in the browser.

/** Changes when the track or the physics do, so that old drives are not raced on new terms. */
const VERSION = 1;
const KEY = 'kochi_metro_ghost_v1';
export const GHOST_HZ = 5;

export const GHOST_SLIDING = 1;
/** Stopping itself, or being looked over. */
export const GHOST_CHECK = 2;

export interface Ghost {
  /** Driving time and time added, s. */
  totalSec: number;
  /** Driven by the pace train and not by the player. */
  pace?: boolean;
  /** Place in dm, speed in cm/s, and flags, one of each for every fifth of a second from the green light. */
  s: number[];
  v: number[];
  f: number[];
}

export interface GhostPose {
  s: number;
  speedMs: number;
  flags: number;
}

export function ghostAt(g: Ghost, t: number): GhostPose {
  const n = g.s.length;
  if (!n) return { s: 0, speedMs: 0, flags: 0 };
  const f = Math.max(0, t * GHOST_HZ);
  const i = Math.min(n - 1, Math.floor(f));
  if (i >= n - 1) {
    // Past the line it rolls on, a little slower each second, and off the picture
    const over = Math.min(20, (f - (n - 1)) / GHOST_HZ);
    const v = g.v[n - 1] / 100;
    return { s: g.s[n - 1] / 10 + v * over - v * over * over * 0.025, speedMs: v * (1 - over / 20), flags: 0 };
  }
  // A curve through both places that leaves and arrives at the right speeds
  const u = f - i;
  const [s0, s1, v0, v1] = [g.s[i] / 10, g.s[i + 1] / 10, g.v[i] / 100 / GHOST_HZ, g.v[i + 1] / 100 / GHOST_HZ];
  const [u2, u3] = [u * u, u * u * u];
  return {
    s: s0 * (2 * u3 - 3 * u2 + 1) + v0 * (u3 - 2 * u2 + u) + s1 * (3 * u2 - 2 * u3) + v1 * (u3 - u2),
    speedMs: (g.v[i] + (g.v[i + 1] - g.v[i]) * u) / 100,
    flags: g.f[i],
  };
}

/** When the ghost first got as far as `s`, in seconds from green; null if it never did. */
export function ghostTimeAt(g: Ghost, s: number): number | null {
  const want = s * 10;
  // It may have set back at its stop, so the first time counts
  const i = g.s.findIndex((x) => x >= want);
  if (i < 0) return null;
  // It counts from when it left the start, not from the green
  if (i === 0) return Math.max(0, g.s.findIndex((x) => x > g.s[0]) - 1) / GHOST_HZ;
  const [a, b] = [g.s[i - 1], g.s[i]];
  return (i - 1 + (want - a) / Math.max(1, b - a)) / GHOST_HZ;
}

const numbers = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number' && Number.isFinite(n));

export class GhostBook {
  private kept: Ghost | null = null;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage) {
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) || 'null') as (Ghost & { version?: number }) | null;
      if (saved?.version === VERSION && numbers(saved.s) && numbers(saved.v) && numbers(saved.f) && saved.s.length > 1
        && saved.s.length === saved.v.length && saved.s.length === saved.f.length && Number.isFinite(saved.totalSec)) {
        this.kept = { totalSec: saved.totalSec, s: saved.s, v: saved.v, f: saved.f };
      }
    } catch {
      this.kept = null;
    }
  }

  /** The player's quickest drive. */
  get best(): Ghost | null {
    return this.kept;
  }

  /** Keeps a drive if it is the quickest yet. */
  offer(g: Ghost): boolean {
    if (this.kept && this.kept.totalSec <= g.totalSec) return false;
    this.kept = g;
    try {
      this.storage?.setItem(KEY, JSON.stringify({ version: VERSION, ...g }));
    } catch {
      // Private windows may refuse; the ghost then lasts until the page closes
    }
    return true;
  }
}
