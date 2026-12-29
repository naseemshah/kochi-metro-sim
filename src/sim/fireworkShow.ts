// SPDX-License-Identifier: GPL-3.0-or-later
//
// Which fireworks go up, where and when, for Diwali Sky. Nothing here draws: the show can be run
// ahead of time in a test, to count its flashes.
import { seededRandom } from '../world/geoKit';
import type { DroneFigure } from './droneShow';

export type Vec3 = [number, number, number];
export type Rgb = readonly [number, number, number];
export const SHELL_KINDS = ['peony', 'willow', 'palm', 'ring', 'crackle', 'fountain', 'chrysanthemum', 'saturn', 'crossette', 'strobe', 'heart', 'spiral', 'fan'] as const;
export type ShellKind = (typeof SHELL_KINDS)[number];

export interface Shell {
  kind: ShellKind;
  /** Seconds on the show's clock. A fountain or a fan of comets plays from the first to the second. */
  launchAt: number;
  burstAt: number;
  endAt: number;
  from: Vec3;
  at: Vec3;
  /** How far the stars fly, or how high a fountain or a fan plays, in metres. */
  size: number;
  colours: readonly [Rgb, Rgb];
  /** Lights up the city. At most three of these in any second. */
  bright: boolean;
  /** 1 as it is; more for slower bursts. */
  slow: number;
  /** 0 to 1. */
  loud: number;
  seed: number;
}

/** Seconds a star burns after the burst. */
export const BURN_SEC: Record<ShellKind, number> = {
  peony: 2.7, willow: 6.4, palm: 3.8, ring: 2.5, crackle: 3.3, fountain: 1.4,
  chrysanthemum: 3.7, saturn: 3, crossette: 3, strobe: 4.6, heart: 3.2, spiral: 3.2, fan: 0.4,
};

const GOLD: Rgb = [1, 0.66, 0.24];
const WARM: Rgb = [1, 0.84, 0.56];
const RED: Rgb = [1, 0.16, 0.12];
const GREEN: Rgb = [0.24, 1, 0.36];
const BLUE: Rgb = [0.26, 0.46, 1];
const VIOLET: Rgb = [0.74, 0.3, 1];
const PINK: Rgb = [1, 0.3, 0.6];
const AQUA: Rgb = [0.2, 0.92, 0.95];
const SAFFRON: Rgb = [1, 0.42, 0.08];
const LIME: Rgb = [0.66, 1, 0.2];
const SILVER: Rgb = [0.86, 0.93, 1];
type Pair = readonly [Rgb, Rgb];
const MIXED: readonly Pair[] = [[RED, WARM], [GREEN, WARM], [BLUE, AQUA], [VIOLET, PINK], [PINK, GOLD], [AQUA, VIOLET], [GOLD, RED], [WARM, BLUE]];
/** For the sky in front of the player: the same and a few more. */
const FESTIVE: readonly Pair[] = [...MIXED, [SAFFRON, GREEN], [VIOLET, LIME], [SILVER, BLUE], [PINK, AQUA], [SAFFRON, PINK], [LIME, WARM], [RED, SILVER]];
const LOVE: readonly Pair[] = [[RED, PINK], [PINK, WARM], [RED, GOLD]];
const GOLDEN: readonly Pair[] = [[GOLD, GOLD], [WARM, GOLD]];

/** A place beside the line: metres along the forward Blue Line, to the right of it, and up. */
export type ShowSpot = [s: number, right: number, up: number];

export interface Moment {
  id: 'tower' | 'fleet' | 'river' | 'jetty' | 'stadium' | 'houses' | 'finale';
  name: string;
  /** Where the train is while it plays; it runs towards Aluva, so `from` is the greater. */
  from: number;
  to: number;
  /** Where shells go up from, along the line and to the right. */
  sites: ReadonlyArray<readonly [s0: number, s1: number, right0: number, right1: number]>;
  kinds: ReadonlyArray<readonly [ShellKind, number]>;
  colours: readonly Pair[];
  /** Seconds between volleys, and how many shells in one. */
  every: number;
  volley: readonly [number, number];
  size: readonly [number, number];
  height: readonly [number, number];
  loud: number;
  /** Low fountains in a row on the ground: along, right, up. */
  fountains?: readonly ShowSpot[];
  /** Bursts elsewhere in the city: 1 as usual, 0 for none. */
  elsewhere: number;
  /** What a fleet of drones draws here, one after the other. The sky before the player is left to it. */
  drones?: readonly DroneFigure[];
}

export const MOMENTS: readonly Moment[] = [
  {
    id: 'tower', name: 'Choice Paradise', from: 27900, to: 27020,
    sites: [[27180, 27400, -390, -270], [27290, 27380, -210, -160]],
    kinds: [['willow', 5], ['palm', 1]], colours: GOLDEN,
    every: 3.1, volley: [1, 2], size: [62, 86], height: [135, 178], loud: 0.75, elsewhere: 0.35,
  },
  {
    id: 'fleet', name: 'Drones over Vadakkekotta', from: 26060, to: 25290,
    sites: [], kinds: [], colours: MIXED, every: Infinity, volley: [0, 0], size: [0, 0], height: [0, 0], loud: 0, elsewhere: 0.45,
    drones: ['lantern', 'lotus', 'train', 'boat'],
  },
  {
    id: 'river', name: 'The river', from: 25080, to: 24480,
    sites: [[24780, 24880, -380, -250]],
    kinds: [['peony', 3], ['willow', 2], ['ring', 1]], colours: [[AQUA, VIOLET], [GOLD, GOLD], [PINK, GOLD], [BLUE, AQUA]],
    every: 2.7, volley: [1, 1], size: [44, 64], height: [84, 124], loud: 0.5, elsewhere: 0.2,
  },
  {
    id: 'jetty', name: 'Vyttila jetty', from: 22960, to: 22240,
    sites: [[22460, 22580, -380, -260]],
    kinds: [['palm', 2], ['peony', 2], ['crackle', 1]], colours: [[GOLD, GOLD], [AQUA, WARM], [GREEN, WARM], [PINK, GOLD]],
    every: 3, volley: [1, 2], size: [30, 46], height: [70, 110], loud: 0.55, elsewhere: 0.4,
    // Filled in from the jetty's own plan
    fountains: [],
  },
  {
    id: 'stadium', name: 'The indoor stadium', from: 20950, to: 20180,
    sites: [[20200, 20420, -430, -310], [20220, 20400, -300, -240]],
    kinds: [['peony', 5], ['crackle', 3], ['palm', 2], ['ring', 2], ['willow', 1]], colours: MIXED,
    every: 1.15, volley: [2, 4], size: [42, 74], height: [84, 158], loud: 1, elsewhere: 0.25,
  },
  {
    id: 'houses', name: 'Lamps and drones', from: 20180, to: 19520,
    sites: [], kinds: [], colours: MIXED, every: Infinity, volley: [0, 0], size: [0, 0], height: [0, 0], loud: 0, elsewhere: 0,
    drones: ['diya', 'rangoli', 'peacock', 'greeting'],
  },
  {
    id: 'finale', name: 'Ernakulam South', from: 19520, to: 18900,
    sites: [[18880, 19100, -400, -270], [19080, 19260, -330, -210], [18740, 18900, -300, -200]],
    kinds: [['willow', 3], ['peony', 4], ['palm', 2], ['crackle', 3], ['ring', 1]], colours: [...MIXED, ...GOLDEN, ...GOLDEN],
    every: 1.3, volley: [2, 4], size: [46, 84], height: [84, 165], loud: 0.95, elsewhere: 0.3,
  },
];

export const momentAt = (s: number): Moment | null => MOMENTS.find((m) => s <= m.from && s > m.to) ?? null;

/** Longest time that a bang takes to arrive is bounded by how far away shells ever are. */
export const SOUND_MS = 340;
export const soundDelay = (distanceM: number): number => distanceM / SOUND_MS;

/** Never more than three bright flashes in any second, whoever sends them up. */
export class FlashGuard {
  static readonly MOST = 3;
  static readonly WINDOW_SEC = 1;
  private times: number[] = [];

  /** Takes a flash at `t` if there is room for it. */
  take(t: number): boolean {
    const near = this.times.filter((x) => Math.abs(x - t) <= FlashGuard.WINDOW_SEC);
    near.push(t);
    near.sort((a, b) => a - b);
    for (let i = 0; i + FlashGuard.MOST < near.length; i++) {
      if (near[i + FlashGuard.MOST] - near[i] <= FlashGuard.WINDOW_SEC) return false;
    }
    this.times.push(t);
    return true;
  }

  forget(before: number): void {
    if (this.times.length > 64) this.times = this.times.filter((x) => x >= before);
  }
}

export interface ShowOptions {
  seed: number;
  /** A spot beside the line, in the world. */
  place: (spot: ShowSpot) => Vec3;
  /** Slower bursts and no flashes, for people who asked for less motion. */
  calm: boolean;
  /** Most shells in the air at once. */
  most: number;
  /**
   * A point in the part of the sky that is in view: `u` from left to right, -1 to 1, and `v` from low to
   * high, 0 to 1, so many metres off and allowing for how far the train goes before it is seen there.
   * Null while nobody is looking. Without it only the fixed places have fireworks.
   */
  sky?: (u: number, v: number, away: number, leadSec: number) => Vec3 | null;
}

/** All that bursts in the sky before the player. A fan goes up now and then as well. */
const SKY_KINDS: readonly ShellKind[] = ['peony', 'willow', 'palm', 'ring', 'crackle', 'chrysanthemum', 'saturn', 'crossette', 'strobe', 'heart', 'spiral'];
const OWN_KINDS: readonly ShellKind[] = ['peony', 'peony', ...SKY_KINDS];
/** These are read as a shape, so one at a time is enough. */
const SHAPES: ReadonlySet<ShellKind> = new Set(['heart', 'spiral', 'saturn']);
/** Seconds from the first comet of a fan to the end of the last. */
const FAN_SEC = 6.2;

const OWN_GAP_SEC = 2;
const between = (r: () => number, [a, b]: readonly [number, number]): number => a + (b - a) * r();

export class FireworkShow {
  /** Everything in the air, oldest first. */
  readonly live: Shell[] = [];
  private readonly rand: () => number;
  private readonly guard = new FlashGuard();
  private nextVolley = 0;
  private nextElsewhere = 0.5;
  private nextFountains = 0;
  /** Where in the city people are letting them off just now. */
  private corner: { ahead: number; right: number; until: number; colours: readonly Pair[] } | null = null;
  private nextSky = 0.3;
  /** Kinds still to come before any is seen again. */
  private bag: ShellKind[] = [];
  private lastOwn = -Infinity;
  private moment: Moment | null = null;

  constructor(private readonly opts: ShowOptions) {
    this.rand = seededRandom(opts.seed);
  }

  /** The shells that go up now. `s` is the train's place on the forward line. */
  update(now: number, s: number): Shell[] {
    for (let i = this.live.length - 1; i >= 0; i--) if (this.live[i].endAt < now) this.live.splice(i, 1);
    this.guard.forget(now - 2);
    const out: Shell[] = [];
    const m = momentAt(s);
    if (m !== this.moment) {
      this.moment = m;
      this.nextVolley = now + 0.4;
      this.nextFountains = now;
    }
    if (m && m.sites.length && now >= this.nextVolley) {
      // The last one gathers pace as the train slows
      const pace = m.id === 'finale' ? Math.max(0.5, Math.min(1.5, (s - 19050) / 300)) : 1;
      this.nextVolley = now + m.every * pace * (0.7 + this.rand() * 0.6);
      const n = Math.round(between(this.rand, m.volley));
      const site = m.sites[Math.floor(this.rand() * m.sites.length)];
      const colours = this.pick(m.colours);
      for (let i = 0; i < n; i++) {
        const spot: ShowSpot = [between(this.rand, [site[0], site[1]]), between(this.rand, [site[2], site[3]]), 0];
        this.send(out, now + i * 0.28, this.weighted(m.kinds), spot, between(this.rand, m.height), between(this.rand, m.size), i ? this.pick(m.colours) : colours, m.loud, true);
      }
    }
    if (m?.fountains?.length && now >= this.nextFountains) {
      this.nextFountains = now + 7.5;
      for (const spot of m.fountains) this.fountain(out, now + this.rand() * 0.8, spot);
    }
    const elsewhere = m ? m.elsewhere : 1;
    if (elsewhere > 0 && now >= this.nextElsewhere) {
      this.nextElsewhere = now + (0.9 + this.rand() * 1.5) / elsewhere;
      this.fromTheCity(out, now, s);
    }
    if (this.opts.sky && now >= this.nextSky) {
      if (m?.drones) this.nextSky = now;
      else {
        this.beforeTheEye(out, now);
        // Fewer where a place has a big show of its own
        this.nextSky = now + (1.5 + this.rand() * 2) * (m && m.every < 2 ? 1.8 : 1) * (this.opts.calm ? 1.5 : 1);
      }
    }
    return out;
  }

  /** One of the player's own, bursting at a point they chose. Null while the last one is too recent. */
  own(now: number, at: Vec3, ground: number): Shell | null {
    if (now - this.lastOwn < OWN_GAP_SEC) return null;
    this.lastOwn = now;
    const kind = this.pick(OWN_KINDS);
    const size = Math.min(70, 26 + (at[1] - ground) * 0.24);
    const rise = 0.9;
    const shell = this.shell(now, kind, [at[0], ground, at[2]], at, size, this.dress(kind), 0.7, rise, true);
    this.live.push(shell);
    return shell;
  }

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rand() * list.length)];
  }

  private weighted(kinds: ReadonlyArray<readonly [ShellKind, number]>): ShellKind {
    let left = this.rand() * kinds.reduce((n, [, w]) => n + w, 0);
    for (const [k, w] of kinds) if ((left -= w) <= 0) return k;
    return kinds[0][0];
  }

  private dress(kind: ShellKind): Pair {
    return this.pick(kind === 'willow' ? GOLDEN : kind === 'heart' ? LOVE : FESTIVE);
  }

  /** Every kind once, in a new order each time round. */
  private next(): ShellKind {
    if (!this.bag.length) {
      // Blinking stars are not for people who asked for less motion
      this.bag = SKY_KINDS.filter((k) => k !== 'strobe' || !this.opts.calm);
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.rand() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop()!;
  }

  /** Something in the sky where the player looks, without being asked for. */
  private beforeTheEye(out: Shell[], now: number): void {
    const r = this.rand;
    const what = r();
    const u = r() * 2 - 1;
    const v = r();
    if (what < 0.13) {
      // A fan of comets from the ground, and one burst over it
      this.overhead(out, now, 'fan', u * 0.6, 0, 250 + r() * 90, 95 + r() * 30, this.dress('fan'));
      this.overhead(out, now + 2.3, this.next(), u * 0.6, 0.85, 330, 62, this.pick(FESTIVE));
      return;
    }
    const kind = this.next();
    if (what < 0.27) {
      // A great one with silver stars left hanging in it
      const big = r() < 0.5 ? 'chrysanthemum' : 'willow';
      const colours = this.dress(big);
      this.overhead(out, now, big, u * 0.6, 0.75, 360, 96 + r() * 16, colours);
      if (!this.opts.calm) this.overhead(out, now + 0.9, 'strobe', u * 0.6, 0.75, 360, 58, [SILVER, colours[0]]);
    } else if (what < 0.42 && !SHAPES.has(kind)) {
      // A row, one after the other across the sky
      const way = r() < 0.5 ? 1 : -1;
      const colours = [this.dress(kind), this.dress(kind)];
      for (let i = 0; i < 4; i++) this.overhead(out, now + i * 0.36, kind, way * (i * 0.55 - 0.82), 0.3 + 0.25 * (i % 2), 330, 38 + r() * 8, colours[i % 2]);
    } else if (what < 0.62 && !SHAPES.has(kind)) {
      // Two together, one to each side
      const apart = 0.35 + r() * 0.45;
      this.overhead(out, now, kind, -apart, v, 260 + r() * 130, 48 + r() * 18, this.dress(kind));
      this.overhead(out, now + r() * 0.3, kind, apart, r(), 260 + r() * 130, 48 + r() * 18, this.dress(kind));
    } else {
      this.overhead(out, now, kind, u, v, 220 + r() * 190, 54 + r() * 28, this.dress(kind));
    }
  }

  private overhead(out: Shell[], at: number, kind: ShellKind, u: number, v: number, away: number, size: number, colours: Pair): void {
    if (this.live.length >= this.opts.most) return;
    const to = this.opts.sky?.(u, v, away, 3);
    if (!to) return;
    const from: Vec3 = [to[0], 1, to[2]];
    const shell = this.shell(at, kind, from, to, size, colours, 0.6, Math.min(2.6, 0.8 + to[1] / 105), true);
    this.live.push(shell);
    out.push(shell);
  }

  /** Small ones over the roofs, from one corner of the city and then another. */
  private fromTheCity(out: Shell[], now: number, s: number): void {
    if (!this.corner || now > this.corner.until) {
      // Mostly on the open side of the train, and ahead of it
      const side = this.rand() < 0.75 ? -1 : 1;
      this.corner = {
        ahead: -250 + this.rand() * 1000, right: side * (330 + this.rand() ** 1.6 * 800), until: now + 5 + this.rand() * 9,
        colours: this.rand() < 0.3 ? GOLDEN : [this.pick(MIXED), this.pick(MIXED)],
      };
    }
    const c = this.corner;
    const spot: ShowSpot = [s - c.ahead + (this.rand() - 0.5) * 60, c.right + (this.rand() - 0.5) * 60, 0];
    const near = Math.abs(c.right) < 520;
    this.send(out, now, this.weighted([['peony', 4], ['ring', 1], ['crackle', 1], ['willow', 1]]), spot, 70 + this.rand() * 90, 22 + this.rand() * 26, this.pick(c.colours), 0.42, near);
  }

  private fountain(out: Shell[], now: number, spot: ShowSpot): void {
    if (this.live.length >= this.opts.most) return;
    const from = this.opts.place(spot);
    const shell: Shell = {
      kind: 'fountain', launchAt: now, burstAt: now + 6.4, endAt: now + 6.4 + BURN_SEC.fountain, from, at: from,
      size: 4.6 + this.rand() * 2, colours: this.pick(GOLDEN), bright: false, slow: 1, loud: 0.12, seed: this.rand() * 100,
    };
    this.live.push(shell);
    out.push(shell);
  }

  private send(out: Shell[], now: number, kind: ShellKind, spot: ShowSpot, height: number, size: number, colours: Pair, loud: number, bright: boolean): void {
    if (this.live.length >= this.opts.most) return;
    const from = this.opts.place(spot);
    const at: Vec3 = [from[0] + (this.rand() - 0.5) * height * 0.16, from[1] + height, from[2] + (this.rand() - 0.5) * height * 0.16];
    const shell = this.shell(now, kind, from, at, size, kind === 'willow' ? this.pick(GOLDEN) : colours, loud, 0.8 + height / 105, bright);
    this.live.push(shell);
    out.push(shell);
  }

  private shell(now: number, kind: ShellKind, from: Vec3, at: Vec3, size: number, colours: Pair, loud: number, rise: number, bright: boolean): Shell {
    const slow = this.opts.calm ? 1.7 : 1;
    const burstAt = now + (kind === 'fan' ? FAN_SEC : rise) * slow;
    return {
      kind, launchAt: now, burstAt, endAt: burstAt + BURN_SEC[kind] * 1.25 * slow, from, at, size, colours,
      bright: bright && kind !== 'fan' && !this.opts.calm && this.guard.take(burstAt), slow, loud, seed: this.rand() * 100,
    };
  }
}
