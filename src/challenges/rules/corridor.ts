// SPDX-License-Identifier: GPL-3.0-or-later
//
// Green Corridor: a heart in a box, from Thrippunithura Terminal to Town Hall on the return line without a
// stop. Speed limits at the turns, five wet slopes, a work zone, and three platforms to clear with the horn.
// All places are metres along the return line.
import { platformEnds } from '../../sim/berth';
import type { SlowZone, TrackSpline } from '../../sim/spline';
import type { Trip } from '../../sim/trips';
import type { StationData } from '../../types';
import {
  clock, type ChallengeHudState, type ChallengeResult, type ChallengeRules, type Medal, type PartStart,
  type RulesContext, type RulesStatus, type SkyState, type StripMark, type TrainTrouble,
} from '../types';

export const CORRIDOR = {
  /** The most braking or power the wet rail takes, m/s²: B1 and P1 stay below it. */
  grip: 0.55,
  /** The protection counts on this part of it. */
  atpOfGrip: 0.65,
  slideCost: 3,
  fullBrakeCost: 1,
  /** The protection steps in, or the emergency brake is used. */
  joltCost: 10,
  /** The horn is heard on the platform from this far before it, and there is time to step back until this close. */
  hornFrom: 300,
  hornTo: 100,
  /** The limit past a platform where nobody was warned. */
  platformKmh: 40,
  /** This far past the board is the starter signal, at red. */
  signalM: 14,
  /** The doors open for the ambulance crew within this distance of the board. */
  reachM: 10,
  stripM: 1500,
  medals: {
    gold: { sec: 14 * 60 + 20, box: 75 },
    silver: { sec: 15 * 60 + 20, box: 60 },
    bronze: { sec: 16 * 60 + 30, box: 40 },
  } satisfies Record<Medal, { sec: number; box: number }>,
};

export interface WetSlope {
  from: number;
  to: number;
  /** What the driver is told on the way to it. */
  tell: string;
}
export const WET: WetSlope[] = [
  { from: 2700, to: 3270, tell: 'over the top, with two turns at 40 on it' },
  { from: 4000, to: 4400, tell: 'downhill, into a turn at 45' },
  { from: 6150, to: 6560, tell: 'uphill, and P3 only spins' },
  { from: 7750, to: 8210, tell: 'downhill, into a turn at 45' },
  { from: 9450, to: 9750, tell: 'uphill, after a turn at 40' },
];
export const WORK: SlowZone = { from: 9900, to: 10100, kmh: 30 };
/** Where people stand near the edge. */
export const CROWDED = ['VYTL', 'KDVN', 'MGRD'];

export const wetAt = (s: number): WetSlope | undefined => WET.find((w) => s >= w.from && s <= w.to);

/** Stretches of a track with one limit below the line's own 80 km/h. */
export function turnsOf(spline: TrackSpline, toS: number): SlowZone[] {
  const out: SlowZone[] = [];
  for (const p of spline.samples) {
    if (p.s > toS) break;
    const last = out[out.length - 1];
    if (last && last.kmh === p.limitKmh && p.s - last.to <= spline.stepM + 0.01) last.to = p.s;
    else if (p.limitKmh < 80) out.push({ from: p.s, to: p.s, kmh: p.limitKmh });
  }
  return out;
}

/**
 * Seconds from the start to each 5 m of the line for a train that takes `goldSec` in all, spread as the
 * limits ask: slow where they are low, with time to brake and to pick up speed again.
 */
export function paceTable(spline: TrackSpline, fromS: number, toS: number, goldSec: number): Float64Array {
  const step = 5;
  const n = Math.ceil((toS - fromS) / step);
  const v = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) v[i] = Math.min(76, spline.limitAt(fromS + i * step) - 2) / 3.6;
  v[0] = v[n] = 0;
  const wet = (i: number): boolean => !!wetAt(fromS + i * step);
  for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * step * (wet(i) ? 0.3 : 0.45)));
  for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * step * (wet(i) ? 0.33 : 0.6)));
  const t = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) t[i] = t[i - 1] + step / Math.max(1, (v[i - 1] + v[i]) / 2);
  const k = goldSec / t[n];
  return t.map((x) => x * k);
}

/** The protection knows where the rail is wet, so its speed is always one that can be kept with B1. */
const atpShare = (s: number): number => (wetAt(s) ? (CORRIDOR.grip * CORRIDOR.atpOfGrip) / 0.85 / 1.1 : 1);
/** No limit further on than this changes the speed that is permitted now. */
const ATP_SEES_M = 750;
const DRY: TrainTrouble = { atpShare: 1 };
const DRY_THEN_WET: TrainTrouble = { atpShare };
const WET_RAIL: TrainTrouble = { grip: CORRIDOR.grip, atpShare };
/** Cloud after rain. */
const SKY: SkyState = { rain: 0, sightM: null };

type Horn = 'due' | 'clear' | 'slow';

interface State {
  part: number;
  /** Seconds since the train first moved. */
  t: number;
  box: number;
  /** What each kind of mistake has cost. */
  slideSec: number;
  fullBrakes: number;
  jolts: number;
  /** One for each platform with people near its edge. */
  horn: Horn[];
  /** Speed at the checkpoint, m/s. */
  passMs: number;
  wasNotch: number;
  wasProtecting: boolean;
}

export class CorridorRules implements ChallengeRules {
  private st: State = {
    part: 0, t: 0, box: 100, slideSec: 0, fullBrakes: 0, jolts: 0, horn: CROWDED.map(() => 'due'), passMs: 0, wasNotch: 0, wasProtecting: false,
  };
  private readonly trip: Trip;
  private readonly bare: TrackSpline;
  private readonly turns: SlowZone[];
  private readonly pace: Float64Array;
  /** Where each crowded platform begins and ends. */
  readonly platforms: ReadonlyArray<{ st: StationData; from: number; to: number }>;
  private readonly start0: number;
  private readonly end: number;
  private limited: { key: string; spline: TrackSpline } | null = null;

  constructor(tripOf: (from: string, to: string, nonStop?: boolean) => Trip) {
    const all = tripOf('TRPT', 'LSSE');
    this.trip = tripOf('TRPT', 'LSSE', true);
    this.bare = this.trip.spline;
    this.platforms = CROWDED.map((code) => {
      const st = all.stations.find((x) => x.code === code)!;
      return { st, ...platformEnds(st) };
    });
    [this.start0, this.end] = [this.trip.stations[0].s, this.trip.stations[1].s];
    this.turns = turnsOf(this.bare, this.end);
    this.pace = paceTable(this.bare.withLimits([WORK]), this.start0, this.end, CORRIDOR.medals.gold.sec);
  }

  /** Whether each crowded platform has been warned. */
  get cleared(): readonly boolean[] {
    return this.st.horn.map((h) => h === 'clear');
  }

  start(part: number): PartStart {
    const trip = { ...this.trip, spline: this.spline() };
    if (part === 0) return { trip, s: this.start0, targetIdx: 1 };
    return { trip, s: this.platforms[0].st.s, targetIdx: 1, speedMs: this.st.passMs };
  }

  spline(): TrackSpline {
    const key = this.st.horn.map((h) => (h === 'clear' ? 1 : 0)).join('');
    if (this.limited?.key !== key) {
      const held = this.platforms.filter((_, i) => this.st.horn[i] !== 'clear').map((p) => ({ from: p.from, to: p.to, kmh: CORRIDOR.platformKmh }));
      this.limited = { key, spline: this.bare.withLimits([WORK, ...held]) };
    }
    return this.limited.spline;
  }

  trouble(ctx: RulesContext): TrainTrouble {
    const { s } = ctx.sim;
    return wetAt(s) ? WET_RAIL : WET.some((w) => w.from > s && w.from < s + ATP_SEES_M) ? DRY_THEN_WET : DRY;
  }

  sky(): SkyState {
    return SKY;
  }

  private jolt(points: number): void {
    this.st.box = Math.max(0, this.st.box - points);
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const st = this.st;
    const { sim } = ctx;
    const moving = sim.speedMs > 0;
    const end = this.end;
    if (ctx.called) return sim.doorProgress >= 1 ? 'done' : 'running';
    if (moving || st.t > 0) st.t += dt;

    if (moving) {
      if (sim.sliding && wetAt(sim.s)) {
        st.slideSec += dt;
        this.jolt(CORRIDOR.slideCost * dt);
      }
      if (sim.notch === -3 && st.wasNotch !== -3 && st.wasNotch !== -4) {
        st.fullBrakes++;
        this.jolt(CORRIDOR.fullBrakeCost);
      }
      // The protection may step in while the driver already has the emergency brake on: that is one jolt
      const hard = sim.notch === -4 || !!ctx.protecting;
      const wasHard = st.wasNotch === -4 || st.wasProtecting;
      if (hard && !wasHard) {
        st.jolts++;
        this.jolt(CORRIDOR.joltCost);
      }
    }
    st.wasNotch = sim.notch;
    st.wasProtecting = !!ctx.protecting;

    this.platforms.forEach((p, i) => {
      if (st.horn[i] === 'due' && sim.s > p.from - CORRIDOR.hornTo) st.horn[i] = 'slow';
    });

    if (sim.s > end + CORRIDOR.signalM) return this.missed(ctx.stations[ctx.targetIdx]);
    if (st.part === 0 && sim.s >= this.platforms[0].st.s) {
      st.part = 1;
      st.passMs = Math.min(sim.speedMs, CORRIDOR.platformKmh / 3.6);
      return { checkpoint: 1 };
    }
    return 'running';
  }

  missed(at: StationData): RulesStatus {
    return {
      failed: `The train ran past the red signal at ${at.name}.`,
      tip: 'The rail at Town Hall is dry. Start with B2 at 300 m, then ease off to B1.',
    };
  }

  key(which: 'horn' | 'doors', ctx: RulesContext): string | null {
    const { sim } = ctx;
    if (which === 'doors') {
      if (sim.speedMs > 0.25) return null;
      return Math.abs(this.end - sim.s) > CORRIDOR.reachM ? 'The doors stay shut. The ambulance is at Town Hall.' : null;
    }
    const i = this.nextPlatform(sim.s);
    if (i < 0) return null;
    const p = this.platforms[i];
    const away = p.from - sim.s;
    if (away > CORRIDOR.hornFrom) return away < 700 ? `Too far. They do not hear you at ${p.st.name} yet.` : null;
    this.st.horn[i] = 'clear';
    return `${p.st.name} is clear. The 40 there is lifted.`;
  }

  /** The next platform still to be warned, or -1. */
  private nextPlatform(s: number): number {
    return this.st.horn.findIndex((h, i) => h === 'due' && this.platforms[i].from - CORRIDOR.hornTo > s);
  }

  dwellSec(): number {
    return Infinity;
  }

  /** Seconds ahead of a run that just makes gold; behind it negative. */
  ahead(s: number): number {
    const x = Math.max(0, Math.min(this.pace.length - 1, (s - this.start0) / 5));
    const i = Math.min(this.pace.length - 2, Math.floor(x));
    return this.pace[i] + (this.pace[i + 1] - this.pace[i]) * (x - i) - this.st.t;
  }

  hint(ctx: RulesContext): string | undefined {
    const { sim } = ctx;
    if (sim.sliding && sim.speedMs > 0) return 'Wheel slide: ease off';
    return this.hornNow(sim.s) ? 'Sound the horn (H)' : undefined;
  }

  private hornNow(s: number): StationData | null {
    const i = this.nextPlatform(s);
    return i >= 0 && this.platforms[i].from - s <= CORRIDOR.hornFrom ? this.platforms[i].st : null;
  }

  private marks(s: number): StripMark[] {
    const marks: StripMark[] = [];
    const add = (kind: StripMark['kind'], from: number, to: number, text?: string): void => {
      // In steps, so that the strip is not drawn again for every metre
      const r = (m: number): number => Math.round((m - s) / 10) * 10;
      if (to > s && from < s + CORRIDOR.stripM) marks.push({ kind, from: Math.max(0, r(from)), to: Math.min(CORRIDOR.stripM, r(to)), text });
    };
    WET.forEach((w) => add('wet', w.from, w.to));
    this.turns.forEach((t) => add('turn', t.from, t.to, String(t.kmh)));
    add('work', WORK.from, WORK.to, String(WORK.kmh));
    this.platforms.forEach((p, i) => {
      if (this.st.horn[i] === 'due') add('horn', p.from - CORRIDOR.hornFrom, p.from - CORRIDOR.hornTo);
    });
    add('stop', this.end, this.end + 30);
    return marks;
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const st = this.st;
    const { sim } = ctx;
    const { gold, silver, bronze } = CORRIDOR.medals;
    const box = Math.floor(st.box);
    const ahead = Math.round(this.ahead(sim.s));
    return {
      rows: [
        { label: 'Time', value: clock(st.t), tone: st.t > bronze.sec ? 'bad' : undefined },
        ahead >= 0
          ? { label: 'Gold pace', value: `${ahead} s ahead`, tone: 'good' }
          : { label: 'Gold pace', value: `${-ahead} s behind`, tone: ahead < -60 ? 'bad' : 'warn' },
        {
          label: 'The box', value: String(box), tone: box >= gold.box ? 'good' : box >= silver.box ? 'warn' : 'bad',
          bar: { fill: st.box / 100, mark: gold.box / 100 },
        },
      ],
      strip: { spanM: CORRIDOR.stripM, marks: this.marks(sim.s) },
      note: this.note(ctx),
    };
  }

  private note(ctx: RulesContext): string | undefined {
    const st = this.st;
    const { s, speedMs, sliding } = ctx.sim;
    const near = (m: number): number => Math.max(50, Math.round(m / 50) * 50);
    if (sliding && speedMs > 0) return 'The wheels slide and the box shakes. Ease the lever until they hold.';
    const toEnd = this.end - s;
    if (speedMs === 0 && Math.abs(toEnd) <= CORRIDOR.reachM) return 'The ambulance crew is on the platform. Press E.';
    if (st.t === 0) return 'Every signal to Town Hall is green. Go.';
    const horn = this.hornNow(s);
    if (horn) return `People stand near the edge at ${horn.name}. Press H now.`;
    if (wetAt(s)) return 'Wet slope. Only B1 and P1 hold here.';
    const wet = WET.find((w) => w.from > s && w.from - s < 450);
    if (wet) return `Wet slope in ${near(wet.from - s)} m: ${wet.tell}. B1 and P1 only.`;
    if (s >= WORK.from && s <= WORK.to) return 'People are working beside you. 30 km/h until the last lamp.';
    if (s < WORK.from && WORK.from - s < 650) return `Work zone in ${near(WORK.from - s)} m. 30 km/h.`;
    const i = this.nextPlatform(s);
    if (i >= 0 && this.platforms[i].from - CORRIDOR.hornFrom - s < 400) return `Horn for ${this.platforms[i].st.name} in ${near(this.platforms[i].from - CORRIDOR.hornFrom - s)} m.`;
    if (toEnd < 600) return 'Town Hall. One last soft stop.';
    if (st.t > CORRIDOR.medals.bronze.sec) return 'A road ambulance is standing by at Town Hall. Bring the train in.';
    return undefined;
  }

  result(): ChallengeResult {
    const st = this.st;
    const t = Math.round(st.t);
    const box = Math.floor(st.box);
    const { medals } = CORRIDOR;
    const wins = (m: Medal): boolean => t <= medals[m].sec && box >= medals[m].box;
    const medal: Medal | null = (['gold', 'silver', 'bronze'] as const).find(wins) ?? null;
    const warned = st.horn.filter((h) => h === 'clear').length;
    const slid = Math.round(st.slideSec);
    const details = [
      `The box: ${box} of 100`,
      slid ? `${slid} s of wheel slide` : 'No wheel slide',
      `${warned} of ${CROWDED.length} platforms warned in time`,
      ...(st.jolts ? [`${st.jolts} hard ${st.jolts === 1 ? 'jolt' : 'jolts'} from the protection or the emergency brake`] : []),
    ];
    const next = medal === 'gold' ? null : medal === 'silver' ? medals.gold : medal === 'bronze' ? medals.silver : medals.bronze;
    let tip = 'Fast and gentle at once. That is the whole job.';
    if (next && box < next.box) {
      const slide = st.slideSec * CORRIDOR.slideCost;
      const jolt = st.jolts * CORRIDOR.joltCost;
      tip = slide >= jolt && slide >= st.fullBrakes
        ? 'Most of the shaking was wheel slide. Be down to B1 or P1 before each wet slope begins.'
        : jolt >= st.fullBrakes
          ? 'Stay under the ATP speed on the dial. Each time it steps in, the box loses 10.'
          : 'Each use of B3 costs a point. Start earlier with B2.';
    } else if (next) {
      tip = warned < CROWDED.length ? 'Sound the horn before each crowded platform, and you can pass it at full speed.'
        : 'Between the turns, use P3 on the dry rail and run up to 80.';
    }
    const rank = medal ? { bronze: 1, silver: 2, gold: 3 }[medal] : 0;
    return { medal, figure: clock(t), caption: 'to Town Hall', details, tip, score: rank * 10_000 + Math.max(0, 3600 - t) + box };
  }

  save(): unknown {
    return { ...this.st, horn: [...this.st.horn] };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, horn: [...s.horn] };
  }
}
