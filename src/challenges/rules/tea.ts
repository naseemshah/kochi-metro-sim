// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Chaya Test: a full glass of tea on the desk, from Town Hall to Vyttila.
import { clock, type ChallengeHudState, type ChallengeResult, type ChallengeRules, type RulesContext, type RulesStatus } from '../types';
import type { StationData } from '../../types';

export const TEA = {
  /** How the surface swings after a push: its rate in radians per second, and how soon it settles. */
  swing: 2 * Math.PI * 0.8,
  damping: 0.35,
  /** Share of the sideways push of a curve that the banked track does not take up. */
  lean: 0.7,
  /** Tilt in radians at which a full glass spills, and what each per cent already gone adds to it. */
  spillAt: 0.086,
  spillSlack: 0.0004,
  /** Per cent of the glass lost each second, for each radian over that. */
  spillRate: 80,
  /** Seconds from the first departure until the tea is no longer hot, and no longer warm. */
  hotSec: 13 * 60 + 20,
  warmSec: 16 * 60,
  boardSec: 14,
  medals: { bronze: 40, silver: 70, gold: 90 },
  /** Charged for a leg that is left out. */
  passed: { tea: 15, sec: 150 },
};

export type TeaHeat = 'Hot' | 'Warm' | 'Cold';
type Cause = 'power' | 'brake' | 'curve';

interface State {
  tea: number;
  /** Tilt and its rate, along the train (back is positive) and across it (left is positive). */
  along: number;
  alongRate: number;
  across: number;
  acrossRate: number;
  /** Seconds since the doors shut at Town Hall; null until then. */
  t: number | null;
  /** Seconds the doors have been open at this stop. */
  open: number;
  arrivedAt: number | null;
  spilling: boolean;
  lost: Record<Cause, number>;
}

export const teaHeat = (sec: number): TeaHeat => (sec <= TEA.hotSec ? 'Hot' : sec <= TEA.warmSec ? 'Warm' : 'Cold');
export const spillLimit = (tea: number): number => TEA.spillAt + (100 - tea) * TEA.spillSlack;

export class TeaRules implements ChallengeRules {
  private st: State = {
    tea: 100, along: 0, alongRate: 0, across: 0, acrossRate: 0, t: null, open: 0, arrivedAt: null, spilling: false,
    lost: { power: 0, brake: 0, curve: 0 },
  };

  /** What the glass on the desk shows. */
  get glass(): { tea: number; along: number; across: number; spilling: boolean; heat: number } {
    const { tea, along, across, spilling, t } = this.st;
    return { tea, along, across, spilling, heat: Math.max(0, 1 - (t ?? 0) / TEA.warmSec) };
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const s = this.st;
    if (s.t !== null && s.arrivedAt === null) s.t += dt;
    this.slosh(ctx, dt);
    if (!ctx.sim.doorsOpen || !ctx.called) return 'running';
    if (ctx.sim.doorTarget === 1) s.open += dt;
    if (ctx.targetIdx === ctx.stations.length - 1) {
      s.arrivedAt ??= s.t ?? 0;
      if (ctx.sim.doorProgress >= 1) return 'done';
    }
    return 'running';
  }

  private slosh(ctx: RulesContext, dt: number): void {
    const s = this.st;
    const v = ctx.sim.speedMs;
    const r = ctx.bendM ?? Infinity;
    const toAlong = v > 0 ? ctx.sim.demandMs2 / 9.81 : 0;
    const toAcross = (Math.sign(r) * TEA.lean * v * v) / Math.max(100, Math.abs(r)) / 9.81;
    const { swing: w, damping: z } = TEA;
    s.alongRate += (w * w * (toAlong - s.along) - 2 * z * w * s.alongRate) * dt;
    s.along += s.alongRate * dt;
    s.acrossRate += (w * w * (toAcross - s.across) - 2 * z * w * s.acrossRate) * dt;
    s.across += s.acrossRate * dt;

    const over = Math.hypot(s.along, s.across) - spillLimit(s.tea);
    s.spilling = over > 0 && s.tea > 0;
    if (!s.spilling) return;
    const lost = Math.min(s.tea, over * TEA.spillRate * dt);
    s.tea -= lost;
    s.lost[Math.abs(s.across) > Math.abs(s.along) ? 'curve' : s.along > 0 ? 'power' : 'brake'] += lost;
  }

  doorsShut(): void {
    const s = this.st;
    s.t ??= 0;
    s.open = 0;
    s.along = s.alongRate = s.across = s.acrossRate = 0;
  }

  holdDoors(ctx: RulesContext): string | null {
    if (!ctx.called) return null;
    if (ctx.targetIdx === ctx.stations.length - 1) return 'He is coming for his tea.';
    // Nobody waits at the start: the tea is already on the desk
    const left = this.st.t === null ? 0 : TEA.boardSec - this.st.open;
    return left > 0 ? `People are still boarding. ${Math.ceil(left)} s more.` : null;
  }

  dwellSec(): number {
    return this.st.t === null ? Infinity : TEA.boardSec + 8;
  }

  boardingPct(): number | null {
    return this.st.t === null ? null : Math.min(100, (this.st.open / TEA.boardSec) * 100);
  }

  missed(st: StationData): RulesStatus {
    return { failed: `The train ran past ${st.name}.`, tip: 'Start with B1 at 400 m. It keeps the tea in the glass and leaves B2 in hand.' };
  }

  pass(): void {
    const s = this.st;
    s.tea = Math.max(0, s.tea - TEA.passed.tea);
    s.t = (s.t ?? 0) + TEA.passed.sec;
    s.open = 0;
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const s = this.st;
    const t = s.t ?? 0;
    const heat = teaHeat(t);
    const tea = Math.round(s.tea);
    const rows: ChallengeHudState['rows'] = [
      { label: 'Tea left', value: `${tea}%`, tone: s.spilling ? 'bad' : tea >= TEA.medals.gold ? 'good' : tea >= TEA.medals.bronze ? 'warn' : 'bad' },
      { label: 'The tea is', value: heat, tone: heat === 'Hot' ? 'good' : heat === 'Warm' ? 'warn' : 'bad' },
    ];
    if (heat === 'Hot') rows.push({ label: 'Stays hot for', value: clock(TEA.hotSec - t), tone: TEA.hotSec - t < 60 ? 'warn' : undefined });
    let note: string | undefined;
    if (s.t === null) note = 'Press E to shut the doors. The tea starts to cool then.';
    else if (s.spilling) note = 'It is spilling. Ease off.';
    else if (ctx.called && ctx.sim.doorTarget === 1 && s.open >= TEA.boardSec) note = 'Everyone is in. Press E.';
    return { rows, note };
  }

  result(): ChallengeResult {
    const s = this.st;
    const at = s.arrivedAt ?? s.t ?? 0;
    const heat = teaHeat(at);
    // What the card shows and what the medal needs are the same number
    const tea = Math.round(s.tea);
    const { bronze, silver, gold } = TEA.medals;
    const medal = tea >= gold && heat === 'Hot' ? 'gold' : tea >= silver ? 'silver' : tea >= bronze ? 'bronze' : null;
    const [worst, most] = (Object.entries(s.lost) as Array<[Cause, number]>).reduce((a, b) => (b[1] > a[1] ? b : a));
    const where = { power: 'pulling away', brake: 'braking', curve: 'on the curves' }[worst];
    const details = [
      `${heat === 'Hot' ? 'Still hot' : heat === 'Warm' ? 'Only warm' : 'Cold'}, after ${clock(at)}`,
      most >= 0.5 ? `Most of what spilled went ${where}` : 'Hardly a drop on the saucer',
    ];
    const tip = medal === 'gold' ? 'He drank it standing up. He says it needs more sugar.'
      : tea >= gold ? 'Not a drop wasted, but it went cold. Keep to P2, and shut the doors as soon as everyone is in.'
        : {
          power: 'P3 spills it. Pull away one notch at a time, and stop at P2.',
          brake: 'Brake early with B1, then B2. B3 throws it over the edge.',
          curve: 'Take the 40 km/h curves with the lever at 0, and slow down before them.',
        }[worst];
    return { medal, figure: `${tea}%`, caption: 'of the tea is left', details, tip, score: tea * 1000 + Math.max(0, TEA.warmSec - at) };
  }

  save(): unknown {
    return { ...this.st, lost: { ...this.st.lost } };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, lost: { ...s.lost } };
  }
}
