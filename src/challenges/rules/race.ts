// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Night Race: Maharaja's College to Vyttila without speed protection, beside your own best drive.
import { BendProfile } from '../../sim/bends';
import type { TrackSpline } from '../../sim/spline';
import { WEAR, freshWear, liftAt, shaking, stepWear, swayAt, wearEffects, type WearState } from '../../sim/wear';
import { QUIET_SEC, firstTimeAt, type LiveRival } from '../../net/liveRival';
import { GHOST_CHECK, GHOST_HZ, GHOST_SLIDING, ghostAt, ghostTimeAt, type Ghost, type GhostBook, type GhostPose } from '../ghost';
import type { ChallengeHudState, ChallengeResult, ChallengeRules, DriveEffects, RulesContext, RulesStatus } from '../types';

export const RACE = {
  /** Lamps before the green. */
  countSec: 4,
  /** At the one stop, with the doors open. */
  repairSec: { ERNS: 20, KDVN: 18, ELMK: 20 } as Record<string, number>,
  /** Share of the wear put right by a stop on the mark, and by one far from it. */
  repair: { best: 0.55, worst: 0.3, bestM: 1, worstM: 10 },
  /** Added for a race without a stop: more than any stop costs. */
  noStopSec: 75,
  medals: { bronze: 310, silver: 300, gold: 293 },
};

/** Seconds as 4:52.3. */
export const raceClock = (sec: number): string => {
  const tenths = Math.max(0, Math.round(sec * 10));
  return `${Math.floor(tenths / 600)}:${String(Math.floor((tenths % 600) / 10)).padStart(2, '0')}.${tenths % 10}`;
};

interface State {
  /** Seconds from green, negative while the start signal counts down. */
  t: number;
  wear: WearState;
  pit: { code: string; name: string; errM: number; sec: number; wheels: number; flats: number } | null;
  topPush: number;
  finished: boolean;
  s: number[];
  v: number[];
  f: number[];
}

/** What the player should see, hear and feel. */
export interface RaceFeel {
  /** Push on the worst-placed coach, m/s², positive to the left. */
  push: number;
  liftAt: number;
  shake: number;
  flats: number;
  sliding: boolean;
  lifting: boolean;
  /** Swaying from rail to rail, 0 to 1. */
  sway: number;
}

/** The start signal at `t` seconds from the green: red, then red with amber, then amber alone. */
export const startLights = (t: number): { red: boolean; amber: boolean; green: boolean } => ({ red: t < -1, amber: t >= -2 && t < 0, green: t >= 0 });

const repairSec = (code: string): number => RACE.repairSec[code] ?? 20;
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const tone = (x: number): 'good' | 'warn' | 'bad' => (x < 0.35 ? 'good' : x < 0.7 ? 'warn' : 'bad');

export class RaceRules implements ChallengeRules {
  readonly runsThrough = true;
  private st: State = { t: -RACE.countSec, wear: freshWear(), pit: null, topPush: 0, finished: false, s: [], v: [], f: [] };

  constructor(readonly bends: BendProfile, readonly rival: Ghost | null, private readonly book: GhostBook | null = null, readonly live: LiveRival | null = null) {}

  /** Seconds from the green light. */
  get t(): number {
    return this.st.t;
  }

  get wear(): Readonly<WearState> {
    return this.st.wear;
  }

  get pitted(): boolean {
    return !!this.st.pit && this.st.pit.sec >= repairSec(this.st.pit.code);
  }

  /** The other train, now. It stands beside the player until the green. */
  ghostNow(ahead = 0): GhostPose | null {
    if (this.live) return this.live.at(this.st.t + ahead);
    return this.rival ? ghostAt(this.rival, this.st.t + ahead) : null;
  }

  feel(ctx: RulesContext): RaceFeel {
    const { wear } = this.st;
    return {
      push: wear.push, liftAt: liftAt(wear),
      shake: shaking(wear, ctx.sim.speedMs), flats: wear.flats, sliding: wear.sliding, lifting: wear.lifted > 0, sway: wear.sway,
    };
  }

  drive(): DriveEffects {
    const { t, wear } = this.st;
    return { ...wearEffects(wear), hold: t < 0, stop: wear.check !== null };
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const st = this.st;
    const { sim } = ctx;
    const before = st.t;
    st.t += dt;
    if (st.t < 0) return 'running';
    const braking = Math.max(0, -sim.demandMs2);
    stepWear(st.wear, this.bends.onTrain(sim.s, sim.speedMs), sim.speedMs, braking, sim.notch === -4, dt);
    st.topPush = Math.max(st.topPush, Math.abs(st.wear.push));
    if (sim.doorsOpen && ctx.called) this.repair(ctx, dt);
    if (before < 0 || Math.floor(st.t * GHOST_HZ) > Math.floor(before * GHOST_HZ)) this.note(ctx);
    if (sim.s < ctx.stations[ctx.stations.length - 1].s) return 'running';
    st.finished = true;
    this.book?.offer(this.ghost());
    return 'done';
  }

  private note({ sim }: RulesContext): void {
    const { s, v, f, wear } = this.st;
    s.push(Math.round(sim.s * 10));
    v.push(Math.round(sim.speedMs * sim.direction * 100));
    f.push((wear.sliding ? GHOST_SLIDING : 0) | (wear.check !== null ? GHOST_CHECK : 0));
  }

  private repair(ctx: RulesContext, dt: number): void {
    const st = this.st;
    const at = ctx.stations[ctx.targetIdx];
    st.pit ??= { code: at.code, name: at.name, errM: ctx.sim.s - at.s, sec: 0, wheels: st.wear.wheels, flats: st.wear.flats };
    if (st.pit.code !== at.code || st.pit.sec >= repairSec(at.code)) return;
    st.pit.sec = Math.min(repairSec(at.code), st.pit.sec + dt);
    const left = 1 - this.repairShare(st.pit.errM) * (st.pit.sec / repairSec(at.code));
    st.wear.wheels = st.pit.wheels * left;
    st.wear.flats = st.pit.flats * left;
  }

  private repairShare(errM: number): number {
    const { best, worst, bestM, worstM } = RACE.repair;
    const k = Math.max(0, Math.min(1, (Math.abs(errM) - bestM) / (worstM - bestM)));
    return best + (worst - best) * k;
  }

  /** This drive, to be raced against. */
  ghost(): Ghost {
    const { s, v, f } = this.st;
    return { totalSec: this.total, s: [...s], v: [...v], f: [...f] };
  }

  get total(): number {
    return this.st.t + (this.pitted ? 0 : RACE.noStopSec);
  }

  /** Seconds in front of the rival, negative behind. */
  lead(s: number): number | null {
    const { t } = this.st;
    if (t < 0) return null;
    const other = this.live ? this.live.at(t) : this.rival && ghostAt(this.rival, t);
    // Side by side, as when both still stand at the start
    if (other && Math.abs(other.s - s) < 0.5) return 0;
    if (this.live) {
      const passed = this.live.timeAt(s);
      if (passed !== null) return Math.min(0, passed - t);
      // The friend is behind: how long ago was this train where theirs is now?
      const mine = firstTimeAt(this.st.s, this.st.s.map((_, i) => i / GHOST_HZ), this.live.at(t).s * 10);
      return mine === null ? 0 : t - mine;
    }
    if (!this.rival) return null;
    const then = ghostTimeAt(this.rival, s);
    return then === null ? null : then - this.st.t;
  }

  holdDoors(ctx: RulesContext): string | null {
    const { pit } = this.st;
    if (!ctx.called || !pit || pit.sec >= repairSec(pit.code)) return null;
    return `They are still at the wheels. ${Math.ceil(repairSec(pit.code) - pit.sec)} s more.`;
  }

  dwellSec(ctx: RulesContext): number {
    // The doors shut by themselves two seconds before this, and not a step before the work is done
    return repairSec(ctx.stations[ctx.targetIdx]?.code) + 2.1;
  }

  key(which: 'horn' | 'doors', ctx: RulesContext): string | null {
    if (which !== 'doors' || ctx.sim.doorTarget === 1) return null;
    if (this.st.t < 0) return 'Wait for the green.';
    return this.pitted ? 'You have made your stop. Drive on.' : null;
  }

  hint(ctx: RulesContext): string {
    const { t, wear, pit } = this.st;
    const { sim } = ctx;
    if (t < 0) return t < -2 ? 'Red. Wait for the signal' : 'Amber. Get ready';
    if (t < 1.5) return 'Green. Go!';
    if (wear.check !== null) return sim.speedMs > 0.05 ? 'The train is stopping itself' : `Looking over the wheels: ${Math.ceil(wear.check)} s`;
    if (sim.doorsOpen && pit) return pit.sec < repairSec(pit.code) ? `Repairs: ${Math.ceil(repairSec(pit.code) - pit.sec)} s` : 'Done. Doors shutting';
    if (Math.abs(wear.push) > liftAt(wear) * 0.85) return 'Too fast. Wheels lifting';
    if (wear.sway > 0.12) return 'Swaying. Slow down';
    const stop = ctx.stations[ctx.targetIdx];
    const toStop = stop.s - sim.s;
    if (!this.st.pit && ctx.targetIdx < ctx.stations.length - 1 && toStop < 400 && sim.speedMs < 14 && toStop > -45) {
      return toStop > 1 ? `${stop.name}: board in ${Math.round(toStop)} m` : `Open the doors (E): ${repairSec(stop.code)} s of repairs`;
    }
    const bend = this.bends.nextBend(sim.s - 60, 560);
    if (!bend) return 'Clear ahead';
    const way = bend.turns > 0 ? 'right' : 'left';
    const how = bend.boardKmh <= 40 ? 'Tight' : bend.boardKmh <= 45 ? 'Medium' : 'Easy';
    const dist = Math.round((bend.from - sim.s) / 10) * 10;
    return dist > 0 ? `${how} ${way} in ${dist} m, board ${bend.boardKmh}` : `${how} ${way} now, board ${bend.boardKmh}`;
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const { t, wear, pit } = this.st;
    const lead = this.lead(ctx.sim.s);
    const push = Math.min(1, Math.abs(wear.push) / liftAt(wear));
    const [kmh, steady] = [ctx.sim.speedMs * 3.6, swayAt(wear) * 3.6];
    const rows: ChallengeHudState['rows'] = [{ label: 'Time', value: raceClock(t) }];
    // Nothing to read before the green, and the signal stands behind this panel on a phone
    if (t < 0) return { rows };
    if (this.rival || this.live) {
      rows.push({
        label: this.live ? 'Your friend' : this.rival!.pace ? 'Pace train' : 'Your ghost',
        value: lead === null ? '–' : Math.abs(lead) < 0.05 ? 'level' : `${Math.abs(lead).toFixed(1)} s ${lead > 0 ? 'behind' : 'ahead'}`,
        tone: lead === null ? undefined : lead >= 0 ? 'good' : 'warn',
      });
    }
    rows.push(
      { label: 'Steady up to', value: `${Math.floor(steady)} km/h`, tone: kmh > steady ? 'bad' : kmh > steady - 4 ? 'warn' : undefined },
      { label: 'Side push', value: '', bar: push, tone: push < 0.55 ? 'good' : push < 0.82 ? 'warn' : 'bad' },
      { label: 'Wheel wear', value: pct(wear.wheels), bar: wear.wheels, tone: tone(wear.wheels) },
      { label: 'Flat spots', value: pct(wear.flats), bar: wear.flats, tone: tone(wear.flats) },
      { label: 'Brake heat', value: pct(wear.heat), bar: wear.heat, tone: wear.heat < 0.35 ? 'good' : wear.heat < WEAR.fadeAt + 0.1 ? 'warn' : 'bad' },
    );
    let note: string | undefined;
    if (wear.check !== null) note = 'The wheels left the rail. The train stops itself.';
    else if (wear.sway > 0.12) note = 'Worn wheels sway at speed. Only slowing down calms them.';
    else if (wear.heat > WEAR.fadeAt + 0.1) note = 'The brakes are fading. Brake earlier.';
    else if (this.live && this.live.quietSec(t) > QUIET_SEC) note = 'Nothing heard from your friend. Their train is a guess.';
    else if (!pit) {
      const left = ctx.stations.slice(ctx.targetIdx, -1);
      note = left.length > 1 ? 'Make one stop for repairs.' : left.length ? `Last chance to stop: ${left[0].name}.` : `No stop made: ${RACE.noStopSec} s added.`;
    }
    return { rows, note };
  }

  result(): ChallengeResult {
    const { wear, pit, t } = this.st;
    const total = this.total;
    const { bronze, silver, gold } = RACE.medals;
    // What the card shows and what the medal needs are the same number
    const shown = Math.round(total * 10) / 10;
    const medal = shown <= gold ? 'gold' : shown <= silver ? 'silver' : shown <= bronze ? 'bronze' : null;
    const details: string[] = [];
    if (this.rival) {
      const by = this.rival.totalSec - total;
      const who = this.rival.pace ? 'the pace train' : 'your best drive';
      details.push(Math.abs(by) < 0.05 ? `Level with ${who}` : `${Math.abs(by).toFixed(1)} s ${by > 0 ? 'in front of' : 'behind'} ${who}`);
    }
    if (this.pitted) details.push(`Stop at ${pit!.name}, ${Math.abs(pit!.errM).toFixed(1)} m from the mark: ${pct(this.repairShare(pit!.errM))} of the wear put right`);
    else details.push(`No stop made: ${RACE.noStopSec} s added to ${raceClock(t)}`);
    details.push(`At the line: wheels ${pct(wear.wheels)} worn, flat spots ${pct(wear.flats)}`);
    if (wear.trips) details.push(`The wheels left the rail ${wear.trips === 1 ? 'once' : `${wear.trips} times`}`);
    const tip = !this.pitted ? 'Make your one stop. It costs less than going without.'
      : wear.trips ? 'Ease off when the side push turns red. A train that stops itself loses more than any bend can win.'
        : wear.flats > 0.4 ? 'Do your braking before the bend. Full brake in a bend makes the wheels slide.'
          : wear.wheels > 0.6 ? 'You used up the wheels. Be gentle early on, and spend them after your stop.'
            : wear.wheels < 0.2 ? 'There is wear left to spend. Take the tight bends a little faster.'
              : Math.abs(pit!.errM) > 2 ? 'Stop closer to the mark: more of the wear is then put right.'
                : 'Late on the brakes, early on the power, and patient in between.';
    return { medal, figure: raceClock(total), caption: 'to Vyttila', details, tip, score: 10000 - total };
  }

  save(): unknown {
    const s = this.st;
    return { ...s, wear: { ...s.wear }, pit: s.pit && { ...s.pit }, s: [...s.s], v: [...s.v], f: [...s.f] };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, wear: { ...s.wear }, pit: s.pit && { ...s.pit }, s: [...s.s], v: [...s.v], f: [...s.f] };
  }
}

const profiles = new WeakMap<TrackSpline, BendProfile>();
export function bendsOf(spline: TrackSpline): BendProfile {
  let p = profiles.get(spline);
  if (!p) profiles.set(spline, (p = new BendProfile(spline)));
  return p;
}
