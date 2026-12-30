// SPDX-License-Identifier: GPL-3.0-or-later
//
// No Power: the supply dies between stations, three times. The train rolls on; the driver has only
// the air brakes, and what is left in the tank.
import { TRAIN_CONSTANTS, curveResistanceMs2, runningResistanceMs2 } from '../../sim/physics';
import type { TrackSpline } from '../../sim/spline';
import type { Trip } from '../../sim/trips';
import type {
  ChallengeHudState, ChallengeResult, ChallengeRules, PartStart, RulesContext, RulesStatus, TrainTrouble,
} from '../types';

export const NO_POWER = {
  parts: [
    { from: 'MUTT', to: 'KLMT', s: 5702, kmh: 60 },
    { from: 'LSSE', to: 'MGRD', s: 16361, kmh: 62 },
    // Straight through Town Hall, which is closed
    { from: 'KALR', to: 'MGRD', s: 15555, kmh: 58 },
  ],
  /** Air used each second by B1, B2, B3 and the emergency brake, out of 100. */
  air: [1.5, 3, 5, 8],
  airGold: 50,
  airPoints: 10,
  /** Metres from the board, and what stopping within them is worth. Beyond the last the doors stay shut. */
  stop: [[3, 30], [10, 20]] as ReadonlyArray<readonly [number, number]>,
  slackKmh: 3,
  overCost: 5,
  /** How long a train that stopped short stands there before the card. */
  strandedSec: 3,
  medals: { bronze: 30, silver: 60, gold: 95 },
};

const REACH_M = NO_POWER.stop[NO_POWER.stop.length - 1][0];
const STEP_M = 5;
/** Where the last platform of Town Hall is behind. */
const TOWN_HALL_S = 15_860;

/** Brightness of the coach lights `sec` after the supply went: a few slow dips, then the battery lamps. */
export function emergencyLight(sec: number): number {
  const steps: Array<[number, number]> = [[0.35, 1], [0.6, 0.25], [1.1, 0.8], [1.45, 0.12], [2, 0.5]];
  return steps.find(([until]) => sec < until)?.[1] ?? 0.13;
}

/** The lowest speed (m/s) at each place from which the train still rolls to `endS`, every 5 m from `fromS`. */
export function coastTable(spline: TrackSpline, fromS: number, endS: number): Float64Array {
  const n = Math.ceil((endS - fromS) / STEP_M);
  const v = new Float64Array(n + 1);
  // Backwards from a stop at the board: what each step takes away has to be there before it
  for (let i = n - 1; i >= 0; i--) {
    const under = spline.profileUnderTrain(fromS + (i + 0.5) * STEP_M, TRAIN_CONSTANTS.lengthM);
    const next = v[i + 1];
    const lost = 9.81 * under.grade + runningResistanceMs2(Math.max(0.5, next)) + curveResistanceMs2(under.radius);
    // Even where it runs downhill by itself the train must be rolling
    v[i] = Math.sqrt(Math.max(0.05, next * next + 2 * lost * STEP_M));
  }
  return v;
}

interface State {
  part: number;
  air: number;
  /** The least air there has been in any part. */
  low: number;
  /** The tank ran dry and the brakes came on. */
  locked: boolean;
  points: Array<number | null>;
  /** How far from the board each part ended, past it positive. */
  off: Array<number | null>;
  over: number;
  isOver: boolean;
  /** Seconds since the train stopped short, or null. */
  stranded: number | null;
}

export class NoPowerRules implements ChallengeRules {
  private st: State = {
    part: 0, air: 100, low: 100, locked: false, points: [null, null, null], off: [null, null, null], over: 0, isOver: false, stranded: null,
  };
  private readonly tables: Float64Array[] = [];

  constructor(private readonly tripOf: (from: string, to: string, nonStop?: boolean) => Trip) {}

  start(part: number): PartStart {
    const p = NO_POWER.parts[part];
    return { trip: this.tripOf(p.from, p.to, true), s: p.s, targetIdx: 1, speedMs: p.kmh / 3.6 };
  }

  /** Lowest speed in km/h that still reaches the platform from here. */
  neededKmh(s: number): number {
    const { part } = this.st;
    const p = NO_POWER.parts[part];
    if (!this.tables[part]) {
      const trip = this.tripOf(p.from, p.to, true);
      this.tables[part] = coastTable(trip.spline, p.s, trip.stations[1].s);
    }
    const t = this.tables[part];
    const x = Math.max(0, Math.min(t.length - 1, (s - p.s) / STEP_M));
    const i = Math.min(t.length - 2, Math.floor(x));
    return (t[i] + (t[i + 1] - t[i]) * (x - i)) * 3.6;
  }

  /** The second mark on the speedometer. In the last part the driver should know it by now. */
  markKmh(ctx: RulesContext): number | null {
    return this.st.part < 2 && this.st.stranded === null && ctx.sim.speedMs > 0 ? this.neededKmh(ctx.sim.s) : null;
  }

  trouble(): TrainTrouble {
    return { dead: true, notch: this.st.locked ? -3 : undefined };
  }

  /** Town Hall is closed and dark in the last part. */
  get darkTownHall(): boolean {
    return this.st.part === 2;
  }

  private toBoard(ctx: RulesContext): number {
    return ctx.stations[ctx.targetIdx].s - ctx.sim.s;
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const st = this.st;
    const { sim } = ctx;
    const to = this.toBoard(ctx);
    const kmh = sim.speedMs * 3.6;

    if (sim.speedMs > 0) {
      const notch = ctx.protecting ? Math.min(-3, sim.notch) : sim.notch;
      if (notch < 0 && !st.locked) st.air = Math.max(0, st.air - NO_POWER.air[-notch - 1] * dt);
      if (st.air === 0) st.locked = true;
      st.low = Math.min(st.low, st.air);
      const limit = ctx.limitKmh ?? 80;
      if (!st.isOver && kmh > limit + NO_POWER.slackKmh) {
        st.isOver = true;
        st.over++;
      } else if (st.isOver && kmh <= limit) st.isOver = false;
      return to < -REACH_M ? {
        failed: `The train ran past the board at ${ctx.stations[ctx.targetIdx].name}.`,
        tip: 'With no motors there is no way back. On the platform use B2 at 60 m, then ease off to B1.',
      } : 'running';
    }

    if (Math.abs(to) > REACH_M) {
      st.stranded = (st.stranded ?? 0) + dt;
      if (st.stranded < NO_POWER.strandedSec) return 'running';
      return {
        failed: `Stopped ${Math.round(to)} m short. Staff came to help.`,
        tip: st.locked ? 'The air ran out and the brakes came on. Brake once, firmly, and let go.'
          : st.part === 0 ? 'Leave the brake alone until you are on the platform. The climb slows the train for you.'
            : 'Go round the turn at 40 km/h, not less. Below 38 the climb wins.',
      };
    }
    if (sim.doorTarget !== 1 || sim.doorProgress < 1) return 'running';
    const base = NO_POWER.stop.find(([m]) => Math.abs(to) <= m)![1];
    return this.arrived(Math.max(0, base - NO_POWER.overCost * st.over), -to);
  }

  private arrived(points: number, off: number | null): RulesStatus {
    const st = this.st;
    st.points[st.part] = points;
    st.off[st.part] = off;
    if (st.part === NO_POWER.parts.length - 1) return 'done';
    st.part++;
    Object.assign(st, { air: 100, locked: false, over: 0, isOver: false, stranded: null });
    return { scene: `part${st.part + 1}`, then: st.part };
  }

  key(which: 'horn' | 'doors', ctx: RulesContext): string | null {
    if (which === 'horn' || ctx.sim.speedMs > 0) return null;
    return Math.abs(this.toBoard(ctx)) > REACH_M ? 'No platform here. The doors stay shut, and staff are on their way.' : null;
  }

  pass(): void {
    this.arrived(0, null);
  }

  dwellSec(): number {
    return Infinity;
  }

  hint(ctx: RulesContext): string | undefined {
    if (this.st.stranded !== null) return 'Stopped short';
    const turn = ctx.limitKmh === 40 ? 'Hold 38 to 43 km/h' : undefined;
    return ctx.sim.speedMs > 0 ? turn : undefined;
  }

  private total(): number {
    return this.st.points.reduce<number>((sum, p) => sum + (p ?? 0), 0);
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const st = this.st;
    const kmh = ctx.sim.speedMs * 3.6;
    const air = Math.round(st.air);
    const airTone = air < 25 ? 'bad' : air < NO_POWER.airGold ? 'warn' : 'good';
    const rows: ChallengeHudState['rows'] = [
      { label: 'Power cut', value: `${st.part + 1} of 3` },
      { label: 'Points so far', value: String(this.total()) },
      { label: 'Brake air left', value: `${air}`, tone: airTone, bar: { fill: st.air / 100 } },
    ];
    const need = this.markKmh(ctx);
    if (need !== null) {
      const spare = kmh - need;
      rows.push({ label: 'Speed you need', value: `${Math.ceil(need)} km/h`, tone: spare < 0 ? 'bad' : spare < 3 ? 'warn' : 'good' });
    }
    if (st.over) rows.push({ label: 'Over the limit', value: `${st.over} ×`, tone: 'bad' });
    let note: string | undefined;
    const to = this.toBoard(ctx);
    if (st.stranded !== null) note = 'You stopped short of the platform. Staff are coming to help.';
    else if (st.locked) note = 'The air is gone. The brakes have come on by themselves.';
    else if (ctx.sim.speedMs === 0) note = 'You are there. Press E to open the doors.';
    else if (need === null ? to < 230 && kmh < this.neededKmh(ctx.sim.s) : kmh < need) note = 'Too slow to reach the platform.';
    else if (to < 230) note = 'Brake on the platform now. Once, firmly.';
    else if (st.part === 0) note = 'Leave the brake alone. The platform is at the top of a climb.';
    else if (st.part === 1) note = 'Brake for the 40 km/h turn, but keep enough for the climb after it.';
    else if (ctx.sim.s < TOWN_HALL_S) note = 'Through Town Hall without a stop. This time nobody tells you the speed you need.';
    else note = 'The 40 km/h turn, then the climb. You know the speed.';
    return { rows, note };
  }

  result(): ChallengeResult {
    const st = this.st;
    const reached = st.points.filter((p) => p).length;
    const saved = reached === 3 && st.low >= NO_POWER.airGold;
    const total = this.total() + (saved ? NO_POWER.airPoints : 0);
    const { bronze, silver, gold } = NO_POWER.medals;
    const medal = total >= gold ? 'gold' : total >= silver ? 'silver' : total >= bronze ? 'bronze' : null;
    const off = st.off.map((m) => (m === null ? 'left out' : `${Math.abs(m).toFixed(1)} m`));
    const details = [
      `${reached} of 3 platforms reached`,
      `From the board: ${off.join(', ')}`,
      saved ? `The air never fell below ${NO_POWER.airGold}: ${NO_POWER.airPoints} points` : `Least air left: ${Math.round(st.low)} of 100`,
    ];
    const tip = medal === 'gold' ? 'Nobody had to walk. Most of them never knew.'
      : reached < 3 ? 'For the turn, be at 40 km/h where it begins. Then hands off until the platform.'
        : !saved ? 'One firm brake uses less air than many small ones.'
          : 'Stop within 3 m of the board, and keep to the limits.';
    return { medal, figure: String(total), caption: 'points out of 100', details, tip, score: total * 1000 + Math.round(st.low) };
  }

  save(): unknown {
    return { ...this.st, points: [...this.st.points], off: [...this.st.off] };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, points: [...s.points], off: [...s.off] };
  }
}
