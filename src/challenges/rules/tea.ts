// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Chaya Test: a full glass of tea on the desk, from Town Hall to Vyttila.
import { clock, type ChallengeHudState, type ChallengeResult, type ChallengeRules, type RulesContext, type RulesStatus } from '../types';
import type { StationData } from '../../types';
import { cabShakePush } from '../../sim/cabShake';
import { overflow, stepSurface, type Surface } from '../../sim/teaSlosh';

export const TEA = {
  /** Share of the sideways push of a curve that the banked track does not take up. */
  lean: 0.7,
  /** Seconds from the first departure until the tea is no longer hot, and no longer warm. */
  hotSec: 13 * 60 + 20,
  warmSec: 16 * 60,
  boardSec: 14,
  /**
   * A glass spills only down to where the tea no longer reaches the rim, so even a rough ride leaves most of it.
   * Per cent left.
   */
  medals: { bronze: 81, silver: 86, gold: 91 },
  /** Charged for a leg that is left out: more than a rough driver spills on one, taken over the whole run. */
  passed: { tea: 5, sec: 150 },
};

export type TeaHeat = 'Hot' | 'Warm' | 'Cold';
type Cause = 'power' | 'brake' | 'curve';

interface State extends Surface {
  tea: number;
  /** Seconds since the doors shut at Town Hall; null until then. */
  t: number | null;
  /** Seconds the doors have been open at this stop. */
  open: number;
  arrivedAt: number | null;
  /** Per cent of the glass that goes over the rim each second, just now. */
  flow: number;
  /** Seconds since the last of it that could be seen did. Each swing brings only a splash, and the warning must not flicker. */
  dry: number;
  lost: Record<Cause, number>;
}

/** As it is shown, and as the medals count it. */
const shown = (tea: number): number => Math.round(tea * 10) / 10;
export const teaHeat = (sec: number): TeaHeat => (sec <= TEA.hotSec ? 'Hot' : sec <= TEA.warmSec ? 'Warm' : 'Cold');

export class TeaRules implements ChallengeRules {
  private st: State = {
    tea: 100, along: 0, alongRate: 0, across: 0, acrossRate: 0, t: null, open: 0, arrivedAt: null, flow: 0, dry: Infinity,
    lost: { power: 0, brake: 0, curve: 0 },
  };

  /** What the glass on the desk shows. */
  get glass(): { tea: number; along: number; across: number; flow: number; heat: number } {
    const { tea, along, across, flow, t } = this.st;
    return { tea, along, across, flow, heat: Math.max(0, 1 - (t ?? 0) / TEA.warmSec) };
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
    const shake = cabShakePush(ctx.cabSec ?? 0, v);
    const back = v > 0 ? ctx.sim.demandMs2 : 0;
    const left = (Math.sign(r) * TEA.lean * v * v) / Math.max(100, Math.abs(r));
    stepSurface(s, s.tea, { back: back + shake.back, left: left + shake.left }, dt);

    s.flow = overflow(s, s.tea);
    s.dry = s.flow > 0.03 ? 0 : s.dry + dt;
    if (!s.flow) return;
    const lost = Math.min(s.tea, s.flow * dt);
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
    const tea = shown(s.tea);
    const spilling = s.dry < 0.7;
    const rows: ChallengeHudState['rows'] = [
      { label: 'Tea left', value: `${tea.toFixed(1)}%`, tone: spilling ? 'bad' : tea >= TEA.medals.gold ? 'good' : tea >= TEA.medals.bronze ? 'warn' : 'bad' },
      { label: 'The tea is', value: heat, tone: heat === 'Hot' ? 'good' : heat === 'Warm' ? 'warn' : 'bad' },
    ];
    if (heat === 'Hot') rows.push({ label: 'Stays hot for', value: clock(TEA.hotSec - t), tone: TEA.hotSec - t < 60 ? 'warn' : undefined });
    let note: string | undefined;
    if (s.t === null) note = 'Press E to shut the doors. The tea starts to cool then.';
    else if (spilling) note = 'It is spilling. Ease off.';
    else if (ctx.called && ctx.sim.doorTarget === 1 && s.open >= TEA.boardSec) note = 'Everyone is in. Press E.';
    return { rows, note };
  }

  result(): ChallengeResult {
    const s = this.st;
    const at = s.arrivedAt ?? s.t ?? 0;
    const heat = teaHeat(at);
    // What the card shows and what the medal needs are the same number
    const tea = shown(s.tea);
    const { bronze, silver, gold } = TEA.medals;
    const medal = tea >= gold && heat === 'Hot' ? 'gold' : tea >= silver ? 'silver' : tea >= bronze ? 'bronze' : null;
    const [worst, most] = (Object.entries(s.lost) as Array<[Cause, number]>).reduce((a, b) => (b[1] > a[1] ? b : a));
    const where = { power: 'pulling away', brake: 'braking', curve: 'on the curves' }[worst];
    const details = [
      `${heat === 'Hot' ? 'Still hot' : heat === 'Warm' ? 'Only warm' : 'Cold'}, after ${clock(at)}`,
      most >= 0.2 ? `Most of what spilled went ${where}` : 'Hardly a drop on the saucer',
    ];
    const tip = medal === 'gold' ? 'He drank it standing up. He says it needs more sugar.'
      : tea >= gold ? 'Not a drop wasted, but it went cold. Keep to P2, and shut the doors as soon as everyone is in.'
        : {
          power: 'P3 spills it. Pull away one notch at a time, and stop at P2.',
          brake: 'Brake early with B1, then B2. B3 throws it over the edge.',
          curve: 'Take the 40 km/h curves with the lever at 0, and slow down before them.',
        }[worst];
    return { medal, figure: `${tea.toFixed(1)}%`, caption: 'of the tea is left', details, tip, score: tea * 10000 + Math.max(0, TEA.warmSec - at) };
  }

  save(): unknown {
    return { ...this.st, lost: { ...this.st.lost } };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, lost: { ...s.lost } };
  }
}
