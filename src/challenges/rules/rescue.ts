// SPDX-License-Identifier: GPL-3.0-or-later
//
// Rescue from Muttom: out of the yard, find the failed train, touch it softly, tow it home. Some
// of the signals on the way are red.
import type { RescueSignal, RescueTrack } from '../../sim/rescueTrack';
import {
  clock, type ChallengeHudState, type ChallengeResult, type ChallengeRules, type PartStart, type RulesContext, type RulesStatus,
} from '../types';

export const RESCUE = {
  /** For each of the four parts. */
  full: 25,
  /** Going over a limit by more than this counts once, until the train is back under it. */
  slackKmh: 3,
  overCost: 5,
  /** Where to stop short of the failed train, and how far off control still answers. */
  band: [20, 35] as const,
  callM: 60,
  /** Points for the speed at the touch, slowest first. Anything faster fails. */
  touch: [[2, 25], [3, 18], [4, 10], [5, 4]] as ReadonlyArray<readonly [number, number]>,
  /** This near the board costs nothing; after that a point for each metre. */
  boardM: 2,
  secureM: 25,
  /** A red signal clears once the train has stood this near to it for its time. */
  waitM: 60,
  waitSec: [10, 20] as const,
  /** From here on the driver is told of a red signal. */
  seenM: 500,
  silver: 75,
  gold: 90,
  goldSec: 25 * 60,
};
const PART = { out: 0, find: 1, touch: 2, tow: 3 };
const NAMES = ['Out of the yard', 'Find the train', 'Touch', 'Tow it home'];

export function bandPoints(gapM: number): number {
  const [near, far] = RESCUE.band;
  const off = gapM < near ? near - gapM : Math.max(0, gapM - far);
  return Math.max(0, Math.round(RESCUE.full - off));
}

/** In each pair one signal, never known beforehand, is red when the train comes. */
const PAIRS = [['RS2', 'RS3'], ['KLMT', 'MUTT'], ['MY1', 'MY2']] as const;

/** Points for a touch at this speed, or null when it was too hard. */
export const touchPoints = (kmh: number): number | null => RESCUE.touch.find(([v]) => kmh <= v)?.[1] ?? null;

interface State {
  part: number;
  t: number;
  /** Points of each part; null until it is over. */
  points: Array<number | null>;
  /** Times over a limit in this part, and whether the train is over it now. */
  over: number;
  isOver: boolean;
  /** Where the train stood when the driver called control. */
  stoodS: number;
  touchKmh: number | null;
  boardM: number | null;
  /** Signals that are red, with the seconds the train still has to stand at each. */
  red: Record<string, number>;
  /** The protection had to brake for the red signal ahead. */
  caught: boolean;
  /** The last signal passed in this part, where a new try begins. */
  from: { s: number; name: string } | null;
}

export class RescueRules implements ChallengeRules {
  private st: State = {
    part: 0, t: 0, points: [null, null, null, null], over: 0, isOver: false, stoodS: 0, touchKmh: null, boardM: null,
    red: {}, caught: false, from: null,
  };
  /** The driver called control since the last step. */
  private newPart = false;
  /** Place at the last step; null when the train has just been put somewhere. */
  private lastS: number | null = null;

  constructor(private readonly track: RescueTrack, random: () => number = Math.random) {
    const [least, most] = RESCUE.waitSec;
    for (const pair of PAIRS) this.st.red[pair[random() < 0.5 ? 0 : 1]] = Math.round(least + (most - least) * random());
  }

  start(part: number): PartStart {
    const { out, tow, startS, findS, towS } = this.track;
    const { from } = this.st;
    if (part === PART.tow) return { trip: tow, s: from?.s ?? towS, targetIdx: 1 };
    if (from) return { trip: out, s: from.s, targetIdx: 1 };
    return { trip: out, s: part === PART.out ? startS : part === PART.find ? findS : this.st.stoodS, targetIdx: 1, waits: part === PART.out };
  }

  private gap(ctx: RulesContext): number {
    return this.track.contactS - ctx.sim.s;
  }

  /** The signals still ahead of the train, nearest first. */
  private ahead(s: number): RescueSignal[] {
    const { out, tow } = this.track.signals;
    const { part } = this.st;
    return (part === PART.out ? out : part === PART.tow ? tow : []).filter((sig) => sig.s > s);
  }

  private nextRed(s: number): RescueSignal | null {
    return this.ahead(s).find((sig) => !this.signalClear(sig.id)) ?? null;
  }

  signalClear(id: string): boolean {
    return !(id in this.st.red);
  }

  checkpointName(): string | null {
    return this.st.from && `the signal at ${this.st.from.name}`;
  }

  /** Standing at a red signal, where time does not count. */
  private held(ctx: RulesContext): boolean {
    const red = this.nextRed(ctx.sim.s);
    return !!red && ctx.sim.speedMs < 0.05 && red.s - ctx.sim.s <= RESCUE.waitM;
  }

  /** Clears the signal the train stands at, and says what became of the one just passed. */
  private watchSignals(ctx: RulesContext, dt: number): RulesStatus {
    const st = this.st;
    const { s, speedMs } = ctx.sim;
    const was = this.lastS;
    this.lastS = s;
    const passed = was === null ? undefined : this.ahead(was).find((sig) => sig.s <= s);
    if (passed && !this.signalClear(passed.id)) {
      return { failed: 'You passed a red signal.', tip: 'Brake as soon as you see red. Stop before the signal and wait there for green.' };
    }
    // The one at the start is where this part begins anyway
    if (passed && passed !== this.track.signals.out[0]) {
      st.from = { s: passed.s - 10, name: passed.name };
      return { checkpoint: st.part };
    }
    const red = this.nextRed(s);
    if (red && this.held(ctx) && (st.red[red.id] -= dt) <= 0) delete st.red[red.id];
    const caught = !!red && !!ctx.protecting && red.s - s < RESCUE.seenM && speedMs * 3.6 <= this.limitHere(s) + RESCUE.slackKmh;
    if (caught && !st.caught) st.over++;
    st.caught = !!red && (st.caught || caught);
    return 'running';
  }

  private limitHere(s: number): number {
    return (this.st.part === PART.tow ? this.track.tow : this.track.out).spline.limitAt(s);
  }

  private watchLimit(ctx: RulesContext, limitKmh: number): void {
    const st = this.st;
    const kmh = ctx.sim.speedMs * 3.6;
    if (!st.isOver && kmh > limitKmh + RESCUE.slackKmh) {
      st.isOver = true;
      st.over++;
    } else if (st.isOver && kmh <= limitKmh) st.isOver = false;
  }

  private limitPoints(): number {
    return Math.max(0, RESCUE.full - RESCUE.overCost * this.st.over);
  }

  private next(points: number): void {
    const st = this.st;
    st.points[st.part] = points;
    st.part++;
    st.over = 0;
    st.isOver = false;
    st.caught = false;
    st.from = null;
    this.lastS = null;
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const st = this.st;
    if (!ctx.waiting && !this.held(ctx)) st.t += dt;
    if (this.newPart) {
      this.newPart = false;
      return { checkpoint: st.part };
    }
    const { sim } = ctx;
    if (st.part === PART.out || st.part === PART.tow) this.watchLimit(ctx, this.limitHere(sim.s));
    const signal = this.watchSignals(ctx, dt);
    if (signal !== 'running') return signal;
    switch (st.part) {
      case PART.out:
        if (sim.s < this.track.findS) return 'running';
        this.next(this.limitPoints());
        return { checkpoint: PART.find };
      case PART.find:
        return this.gap(ctx) > 0 ? 'running' : {
          failed: 'You touched the train before control knew.',
          tip: 'Coast at 10 km/h. At 60 m use B1 and stop near 30 m. Then sound the horn (H).',
        };
      case PART.touch: {
        if (this.gap(ctx) > 0) return 'running';
        const kmh = sim.speedMs * 3.6;
        const points = touchPoints(kmh);
        if (points === null) {
          return { failed: `Too hard: ${kmh.toFixed(1)} km/h.`, tip: 'One short push of P1, then coast. Below 2 km/h let it roll. B1 for a moment takes speed off.' };
        }
        st.touchKmh = kmh;
        this.next(points);
        return { scene: 'coupled', then: PART.tow };
      }
      default:
        if (st.boardM !== null) return 'done';
        return sim.s < this.track.tow.spline.totalLengthM - 0.05 ? 'running' : {
          failed: 'The train ran into the buffers.', tip: 'Half the brakes, twice the distance. Be at 5 km/h with 30 m to go.',
        };
    }
  }

  key(which: 'horn' | 'doors', ctx: RulesContext): string | null {
    const st = this.st;
    const standing = ctx.sim.speedMs < 0.05;
    if (which === 'horn') {
      if (st.part !== PART.find || this.newPart) return null;
      const gap = this.gap(ctx);
      if (!standing) return 'Stop first. Then call control.';
      if (gap > RESCUE.callM) return `Control: closer, please. ${RESCUE.band[0]} to ${RESCUE.band[1]} m from the train.`;
      st.stoodS = ctx.sim.s;
      this.next(bandPoints(gap));
      this.newPart = true;
      return 'Control: go ahead and couple up. 2 km/h or less.';
    }
    if (st.part !== PART.tow) return 'The doors stay shut. Nobody is aboard.';
    const off = Math.abs(this.track.stopS - ctx.sim.s);
    if (!standing || off > RESCUE.secureM) return 'Stop at the board first.';
    st.boardM = off;
    this.next(Math.max(0, Math.round(this.limitPoints() - Math.max(0, off - RESCUE.boardM))));
    st.part = PART.tow;
    return '';
  }

  /** Short of the failed train until control has cleared the touch; then the driver is on their own. */
  atpTargetS(ctx: RulesContext, stationS: number): number {
    const red = this.nextRed(ctx.sim.s);
    if (red) return Math.max(red.s - 17, ctx.sim.s - 13.9999);
    if (this.st.part === PART.tow) return stationS;
    if (this.st.part === PART.touch) return this.track.contactS + 500;
    // Past its target by 14 m the protection would let go
    return Math.max(this.track.contactS - RESCUE.band[0], ctx.sim.s - 13.9999);
  }

  pass(): void {
    this.next(0);
    if (this.st.part === PART.touch) this.st.stoodS = this.track.contactS - 27;
  }

  dwellSec(): number {
    return Infinity;
  }

  hint(ctx: RulesContext): string | undefined {
    const red = this.nextRed(ctx.sim.s);
    const toRed = red ? red.s - ctx.sim.s : Infinity;
    if (toRed < RESCUE.seenM) return this.held(ctx) ? 'Wait for green' : `Red signal in ${Math.round(toRed / 5) * 5} m`;
    const gap = this.gap(ctx);
    switch (this.st.part) {
      case PART.find:
        return ctx.sim.speedMs < 0.05 && gap <= RESCUE.callM ? 'Sound the horn (H)' : gap < 90 ? 'Stop 20 to 35 m short' : '10 km/h, look ahead';
      case PART.touch:
        return 'Touch at 2 km/h or less';
      default:
        return undefined;
    }
  }

  private total(): number {
    return this.st.points.reduce<number>((sum, p) => sum + (p ?? 0), 0);
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const st = this.st;
    const gap = this.gap(ctx);
    const kmh = ctx.sim.speedMs * 3.6;
    const rows: ChallengeHudState['rows'] = [
      { label: `Part ${st.part + 1} of 4`, value: NAMES[st.part] },
      { label: 'Time', value: clock(st.t), tone: st.t > RESCUE.goldSec ? 'warn' : undefined },
      { label: 'Points so far', value: String(this.total()) },
    ];
    let note: string | undefined;
    const red = this.nextRed(ctx.sim.s);
    const toRed = red ? red.s - ctx.sim.s : Infinity;
    const redNote = toRed > RESCUE.seenM ? undefined
      : this.held(ctx) ? 'Red signal. Wait for green. The clock stands still.'
        : ctx.sim.speedMs < 0.05 ? `Move up to within ${RESCUE.waitM} m of the red signal.` : 'Red signal ahead. Stop before it.';
    if (st.part === PART.out) {
      if (st.over) rows.push({ label: 'Over the limit', value: `${st.over} ×`, tone: 'bad' });
      note = ctx.switchedOff ? 'Your train is switched off. Turn the key (K). The clock waits for you.'
        : ctx.waiting ? 'Control is setting your route. You go against the usual direction.' : redNote;
    } else if (st.part === PART.find) {
      const inBand = gap >= RESCUE.band[0] && gap <= RESCUE.band[1];
      rows.push({ label: 'To the train', value: `${Math.max(0, gap).toFixed(gap < 60 ? 1 : 0)} m`, tone: inBand ? 'good' : gap < RESCUE.band[0] ? 'bad' : undefined });
      note = kmh < 0.2 && gap <= RESCUE.callM ? 'Sound the horn (H) to call control.' : 'Stop 20 to 35 m from it, then sound the horn (H).';
    } else if (st.part === PART.touch) {
      rows.push(
        { label: 'To the coupler', value: `${Math.max(0, gap).toFixed(1)} m` },
        { label: 'Speed', value: `${kmh.toFixed(1)} km/h`, tone: kmh <= 2 ? 'good' : kmh <= 4 ? 'warn' : 'bad' },
      );
      note = 'The right screen shows the couplers. Touch at 2 km/h or less.';
    } else {
      if (st.over) rows.push({ label: 'Over the limit', value: `${st.over} ×`, tone: 'bad' });
      note = redNote ?? 'Half power, half brakes, two trains. On the ramp B1 will not hold you.';
    }
    return { rows, note };
  }

  result(): ChallengeResult {
    const st = this.st;
    const total = this.total();
    const inTime = st.t <= RESCUE.goldSec;
    const medal = total >= RESCUE.gold && inTime ? 'gold' : total >= RESCUE.silver ? 'silver' : 'bronze';
    const [out, find, touch, tow] = st.points.map((p) => p ?? 0);
    const details = [
      `Out of the yard ${out}, finding the train ${find}`,
      st.touchKmh === null ? 'The touch was left out' : `Touched at ${st.touchKmh.toFixed(1)} km/h: ${touch}`,
      `Towing ${tow}, ${(st.boardM ?? 0).toFixed(1)} m from the board`,
      `Home in ${clock(st.t)}`,
    ];
    const worst = Math.min(out, find, touch, tow);
    const tip = medal === 'gold' ? 'Nothing to add. The line was open again before the offices were.'
      : total >= RESCUE.gold ? `All that was missing was time: ${clock(RESCUE.goldSec)} or less for gold. Use P3 on the way out.`
        : worst === touch ? 'For the touch, give one short push of P1 and let the train roll.'
          : worst === find ? 'Look for the hazard lights. Brake at 60 m and stop near 30 m.'
            : worst === tow ? 'Brake for the ramp before it starts. B2 slows you there, B1 does not.'
              : 'Watch the limit in the yard and through the washer.';
    // A better score first, then a shorter time
    return { medal, figure: String(total), caption: 'points out of 100', details, tip, score: total * 10_000 + Math.max(0, 7200 - st.t) };
  }

  save(): unknown {
    return { ...this.st, points: [...this.st.points], red: { ...this.st.red } };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, points: [...s.points], red: { ...s.red } };
    this.newPart = false;
    this.lastS = null;
  }
}
