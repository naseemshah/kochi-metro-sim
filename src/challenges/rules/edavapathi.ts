// SPDX-License-Identifier: GPL-3.0-or-later
//
// Edavapathi: the first day of the monsoon, Edappally to Town Hall. Each leg has its own rain, and
// its own grip on the rail.
import { stopPoints } from '../../sim/scoring';
import { skyBetween } from '../../sim/weather';
import type { StationData } from '../../types';
import type {
  ChallengeHudState, ChallengeResult, ChallengeRules, RulesContext, RulesStatus, SkyState, TrainTrouble,
} from '../types';

export interface Leg {
  /** As the strip shows it. */
  weather: string;
  /** The most braking or power the rail takes, m/s². */
  grip: number;
  /** The notches that stay below it. */
  holds: string;
  /** How far the driver sees, metres; null for as far as ever. */
  sightM: number | null;
  /** 0 dry, 1 a cloudburst. */
  rain: number;
  /** The controller, as the train leaves. */
  call: string;
}

export const LEGS: Leg[] = [
  { weather: 'Dry, dark sky', grip: 1.1, holds: 'every notch', sightM: null, rain: 0, call: 'Control: rail is dry. Rain over the sea, coming in.' },
  { weather: 'First drizzle', grip: 0.55, holds: 'B1 and P1', sightM: 400, rain: 0.22, call: 'Control: first drizzle on dusty rail. Very slippery. B1 and P1 only.' },
  { weather: 'Steady rain', grip: 0.8, holds: 'B2 and P2', sightM: 250, rain: 0.5, call: 'Control: steady rain, and the rail is washing clean. B2 and P2 hold.' },
  { weather: 'Heavy rain', grip: 0.7, holds: 'B1 and P2', sightM: 150, rain: 0.75, call: 'Control: heavy rain. P2 still holds, but brake with B1.' },
  { weather: 'Cloudburst', grip: 0.5, holds: 'B1 and P1', sightM: 80, rain: 1, call: 'Control: cloudburst at Town Hall. B1 and P1 only. You will not see the platform until 80 m.' },
];

const PER_STOP = 25;
export const EDAVAPATHI = {
  /** What each stop counts. The last is worth as much as the first two and a half together. */
  weight: [1, 2, 3, 4, 5],
  slideSec: 3,
  slideCost: 5,
  /** This far past the board is the starter signal, at red. */
  signalM: 14,
  boardSec: 12,
  callSec: 11,
  /** The next weather comes over this many metres of a leg, or this share of a short one. It is there well before the platform. */
  turnsM: 700,
  turnsShare: 0.55,
  /** Shares of all the points. */
  medals: { bronze: 0.6, silver: 0.75, gold: 0.9 },
};
export const MAX_POINTS = PER_STOP * EDAVAPATHI.weight.reduce((a, b) => a + b, 0);

/** The weather a leg ends in. Before the first there is only its own dark sky. */
const skyOf = (leg: number): SkyState => {
  const { rain, sightM } = LEGS[Math.max(0, leg)];
  return { rain, sightM };
};

interface State {
  points: Array<number | null>;
  off: Array<number | null>;
  /** Long slides on this leg, and the length of the one going on. */
  slides: number;
  slideSec: number;
  allSlides: number;
  /** The furthest the train has been past the board on this leg, metres. */
  over: number;
  /** Seconds the doors have been open at this stop, and since they shut. */
  open: number;
  since: number;
  left: boolean;
}

export class EdavapathiRules implements ChallengeRules {
  private st: State = { points: LEGS.map(() => null), off: LEGS.map(() => null), slides: 0, slideSec: 0, allSlides: 0, over: 0, open: 0, since: 0, left: false };

  /** The leg being driven; at a platform, the one that comes next. */
  legAt(ctx: RulesContext): number {
    return Math.min(LEGS.length - 1, ctx.called ? ctx.targetIdx : Math.max(0, ctx.targetIdx - 1));
  }

  trouble(ctx: RulesContext): TrainTrouble {
    const { grip } = LEGS[this.legAt(ctx)];
    // The speed on the dial counts on what B1 can do on this rail, so it is always one that can be kept
    return { grip, atpShare: (grip * 0.65) / 0.85 / 1.1 };
  }

  sky(ctx: RulesContext): SkyState {
    // The rain of the last leg stays until the train has left, and then turns into the next on the way
    if (ctx.called) return skyOf(this.st.left ? ctx.targetIdx - 1 : this.legAt(ctx));
    const i = this.legAt(ctx);
    const from = ctx.stations[i].s;
    const turnsM = Math.min(EDAVAPATHI.turnsM, (ctx.stations[i + 1].s - from) * EDAVAPATHI.turnsShare);
    return skyBetween(skyOf(i - 1), skyOf(i), (ctx.sim.s - from) / turnsM);
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const s = this.st;
    if (s.left) s.since += dt;
    if (ctx.called) {
      const i = ctx.targetIdx - 1;
      if (i >= 0 && s.points[i] === null) this.stopped(ctx, i);
      if (ctx.sim.doorTarget === 1) s.open += dt;
      return ctx.targetIdx === ctx.stations.length - 1 && ctx.sim.doorProgress >= 1 ? 'done' : 'running';
    }
    if (ctx.sim.sliding && ctx.sim.speedMs > 0) {
      const before = s.slideSec;
      s.slideSec += dt;
      if (before <= EDAVAPATHI.slideSec && s.slideSec > EDAVAPATHI.slideSec) {
        s.slides++;
        s.allSlides++;
      }
    } else s.slideSec = 0;
    const st = ctx.stations[ctx.targetIdx];
    if (ctx.targetIdx > 0) s.over = Math.max(s.over, ctx.sim.s - st.s);
    return ctx.targetIdx > 0 && ctx.sim.s > st.s + EDAVAPATHI.signalM ? this.missed(st) : 'running';
  }

  private stopped(ctx: RulesContext, i: number): void {
    const s = this.st;
    // Backing up to the board does not undo running past it
    const now = ctx.sim.s - ctx.stations[ctx.targetIdx].s;
    const off = s.over > Math.abs(now) ? s.over : now;
    s.off[i] = off;
    s.points[i] = Math.max(0, stopPoints(Math.abs(off)) * EDAVAPATHI.weight[i] - EDAVAPATHI.slideCost * s.slides);
  }

  missed(st: StationData): RulesStatus {
    return {
      failed: `The train ran past the red signal at ${st.name}.`,
      tip: 'Ask less of the rail. Start with B1 early, and stay under the ATP speed on the dial: it knows the grip.',
    };
  }

  doorsShut(): void {
    Object.assign(this.st, { left: true, open: 0, since: 0, slides: 0, slideSec: 0, over: 0 });
  }

  holdDoors(ctx: RulesContext): string | null {
    if (!ctx.called) return null;
    if (ctx.targetIdx === ctx.stations.length - 1) return 'Everyone is getting off here.';
    const left = this.st.left ? EDAVAPATHI.boardSec - this.st.open : 0;
    return left > 0 ? `People are still boarding, with umbrellas. ${Math.ceil(left)} s more.` : null;
  }

  dwellSec(): number {
    return this.st.left ? EDAVAPATHI.boardSec + 10 : Infinity;
  }

  boardingPct(): number | null {
    return this.st.left ? Math.min(100, (this.st.open / EDAVAPATHI.boardSec) * 100) : null;
  }

  pass(): void {
    const s = this.st;
    const i = s.points.indexOf(null);
    if (i >= 0) s.points[i] = 0;
    s.open = 0;
  }

  private total(): number {
    return this.st.points.reduce<number>((a, p) => a + (p ?? 0), 0);
  }

  hint(ctx: RulesContext): string | undefined {
    return ctx.sim.sliding && ctx.sim.speedMs > 0 ? 'Wheel slide: ease off' : undefined;
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const s = this.st;
    const i = this.legAt(ctx);
    const leg = LEGS[i];
    const next = LEGS[i + 1];
    const slide = ctx.sim.sliding && ctx.sim.speedMs > 0;
    const asked = Math.abs(ctx.sim.demandMs2);
    const rows: ChallengeHudState['rows'] = [
      { label: 'Points so far', value: `${this.total()} of ${MAX_POINTS}` },
      { label: ctx.called ? 'Next leg' : 'This leg', value: leg.weather },
      {
        label: slide ? 'Wheel slide' : 'Grip holds', value: leg.holds, tone: slide ? 'bad' : leg.grip < 0.75 ? 'warn' : 'good',
        bar: { fill: leg.grip / 1.1, mark: ctx.called ? undefined : asked / 1.1 },
      },
    ];
    if (next) rows.push({ label: 'Then', value: `${next.weather}: ${next.holds.replace(' and ', ', ')}` });
    let note: string | undefined;
    if (slide) note = 'The wheels slide. Ease the lever until they hold.';
    else if (!s.left) note = 'Press E to shut the doors.';
    else if (ctx.called) note = s.open >= EDAVAPATHI.boardSec ? 'Everyone is in. Press E.' : leg.call;
    else if (s.over > 1 && ctx.sim.speedMs === 0) note = 'Past the board. Open the doors: backing up wins nothing.';
    else if (s.since < EDAVAPATHI.callSec) note = leg.call;
    else if (leg.sightM && ctx.stations[ctx.targetIdx].s - ctx.sim.s < 700) note = 'Keep under the ATP speed on the dial. The train will not brake by itself.';
    return { rows, note };
  }

  result(): ChallengeResult {
    const s = this.st;
    const total = this.total();
    const pct = total / MAX_POINTS;
    const { bronze, silver, gold } = EDAVAPATHI.medals;
    const medal = pct >= gold ? 'gold' : pct >= silver ? 'silver' : pct >= bronze ? 'bronze' : null;
    const made = s.off.filter((m): m is number => m !== null);
    const last = s.off[LEGS.length - 1];
    const details = [
      `${Math.floor(pct * 100)}% of the points`,
      made.length ? `${(made.reduce((a, m) => a + Math.abs(m), 0) / made.length).toFixed(1)} m from the board on average` : 'No stop was made',
      s.allSlides ? `${s.allSlides} long wheel ${s.allSlides === 1 ? 'slide' : 'slides'}` : 'No long wheel slide',
    ];
    const tip = medal === 'gold' ? (s.allSlides ? 'Gold in the rain, and the wheels still slid. A run without a slide is out there.' : 'Edavapathi is here. The rail never noticed you.')
      : s.allSlides ? 'When the wheels slide, ease the lever. The rail gives more when you ask for less.'
        : last !== null && Math.abs(last) > 2 ? 'The last stop counts five times. In the cloudburst, start with B1 while the platform is still hidden.'
          : 'Creep the last ten metres. Every half metre counts more at each stop.';
    return { medal, figure: String(total), caption: `points out of ${MAX_POINTS}`, details, tip, score: total * 100 };
  }

  save(): unknown {
    return { ...this.st, points: [...this.st.points], off: [...this.st.off] };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, points: [...s.points], off: [...s.off] };
  }
}
