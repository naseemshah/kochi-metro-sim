// SPDX-License-Identifier: GPL-3.0-or-later
//
// First Train Out: pre-dawn storm inspection from Aluva to Muttom on damp rail.
import { clock, type ChallengeHudState, type ChallengeResult, type ChallengeRules, type RulesContext, type RulesStatus } from '../types';

export type HazardKind = 'palm' | 'sheet' | 'tarp' | 'banner' | 'sign' | 'kite';
export type HazardStatus = 'active' | 'cleared' | 'bumped' | 'missed';

export interface HazardItem {
  id: number;
  kind: HazardKind;
  label: string;
  onTrack: boolean;
  s: number;
  status: HazardStatus;
}

export const FIRST_TRAIN = {
  alvaS: 128.33,
  muttomS: 4798.93,
  /** Damp rail: B3 gives 0.9 m/s² instead of 1.1 m/s². */
  dampBrakeFactor: 0.9 / 1.1,
  sightMinM: 120,
  sightMaxM: 300,
  stopShortMinM: 5,
  resetBackM: 300,
  clearSec: 25,
  bumpPenaltySec: 20,
  missPenaltySec: 15,
  /** Total adjusted seconds (time + penalties) for medals. */
  medals: { bronze: 14 * 60, silver: 11 * 60 + 30, gold: 10 * 60 },
  sets: [
    { track: [760, 1650, 2520, 3950] as const, beside: [1240, 3320] as const },
    { track: [1130, 1980, 3180, 4180] as const, beside: [1540, 2410] as const },
    { track: [620, 1420, 2700, 3560] as const, beside: [1040, 3140] as const },
  ],
};

const TRACK_HAZARDS: ReadonlyArray<{ kind: HazardKind; label: string }> = [
  { kind: 'palm', label: 'Palm branch' },
  { kind: 'sheet', label: 'Metal sheet' },
  { kind: 'tarp', label: 'Tarpaulin' },
  { kind: 'banner', label: 'Fallen banner' },
];

const BESIDE_HAZARDS: ReadonlyArray<{ kind: HazardKind; label: string }> = [
  { kind: 'sign', label: 'Loose sign on parapet' },
  { kind: 'kite', label: 'Kite on lamp post' },
];

export function sightDistanceAt(s: number, startS = FIRST_TRAIN.alvaS, endS = FIRST_TRAIN.muttomS): number {
  const frac = Math.max(0, Math.min(1, (s - startS) / Math.max(1, endS - startS)));
  return FIRST_TRAIN.sightMinM + (FIRST_TRAIN.sightMaxM - FIRST_TRAIN.sightMinM) * frac;
}

function buildItems(setIndex: number): HazardItem[] {
  const set = FIRST_TRAIN.sets[((setIndex % 3) + 3) % 3];
  const out: HazardItem[] = [];
  set.track.forEach((s, i) => {
    out.push({ id: i, ...TRACK_HAZARDS[i], onTrack: true, s, status: 'active' });
  });
  set.beside.forEach((s, i) => {
    out.push({ id: 4 + i, ...BESIDE_HAZARDS[i], onTrack: false, s, status: 'active' });
  });
  return out.sort((a, b) => a.s - b.s);
}

interface State {
  setIndex: number;
  t: number;
  bumps: number;
  missed: number;
  fadeSec: number;
  items: HazardItem[];
}

export class FirstTrainRules implements ChallengeRules {
  private st: State;

  constructor(setIndex = 0) {
    this.st = { setIndex, t: 0, bumps: 0, missed: 0, fadeSec: 0, items: buildItems(setIndex) };
  }

  get items(): readonly HazardItem[] {
    return this.st.items;
  }

  get clearFade(): number {
    return Math.max(0, Math.min(1, this.st.fadeSec / 1.4));
  }

  private bounds(ctx: RulesContext): { startS: number; endS: number } {
    return {
      startS: ctx.stations[0]?.s ?? FIRST_TRAIN.alvaS,
      endS: ctx.stations[ctx.stations.length - 1]?.s ?? FIRST_TRAIN.muttomS,
    };
  }

  sightM(ctx: RulesContext): number {
    const { startS, endS } = this.bounds(ctx);
    return sightDistanceAt(ctx.sim.s, startS, endS);
  }

  private visibleHazard(ctx: RulesContext, onTrackOnly?: boolean): HazardItem | undefined {
    const sight = this.sightM(ctx);
    return this.st.items.find((it) => {
      if (it.status !== 'active') return false;
      if (onTrackOnly !== undefined && it.onTrack !== onTrackOnly) return false;
      const gap = it.s - ctx.sim.s;
      return it.onTrack ? gap > 0 && gap <= sight : gap >= -22 && gap <= sight;
    });
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const st = this.st;
    st.t += dt;
    if (st.fadeSec > 0) st.fadeSec = Math.max(0, st.fadeSec - dt);

    const { startS, endS } = this.bounds(ctx);
    for (const it of st.items) {
      if (it.status !== 'active') continue;
      if (it.onTrack && ctx.sim.s >= it.s) {
        it.status = 'bumped';
        st.bumps++;
        return {
          resetS: Math.max(startS, it.s - FIRST_TRAIN.resetBackM),
          message: `Bumped ${it.label.toLowerCase()} (+${FIRST_TRAIN.bumpPenaltySec} s). Reset 300 m back.`,
        };
      }
      if (!it.onTrack && ctx.sim.s > it.s + 25) {
        it.status = 'missed';
        st.missed++;
      }
    }

    if (ctx.sim.speedMs <= 0.05 && Math.abs(endS - ctx.sim.s) <= 25) {
      for (const it of st.items) {
        if (it.status === 'active') {
          it.status = 'missed';
          st.missed++;
        }
      }
      return 'done';
    }
    return 'running';
  }

  key(which: 'horn' | 'doors', ctx: RulesContext): string | null {
    if (which === 'doors') return 'Empty inspection train — doors stay shut.';

    const st = this.st;
    const standing = ctx.sim.speedMs < 0.05;
    const trackItem = this.visibleHazard(ctx, true);
    const besideItem = this.visibleHazard(ctx, false);

    // While moving, report a beside-track hazard in passing range; otherwise require stopping for track hazards.
    if (!standing) {
      if (besideItem) {
        besideItem.status = 'cleared';
        const found = st.items.filter((i) => i.status === 'cleared').length;
        return `Reported: ${besideItem.label.toLowerCase()} (${found} of 6).`;
      }
      if (trackItem) return 'Stop at least 5 m short first, then press H to report.';
      return 'Nothing in sight to report.';
    }

    if (trackItem) {
      const gap = trackItem.s - ctx.sim.s;
      if (gap < FIRST_TRAIN.stopShortMinM) {
        return 'Too close (< 5 m). Reverse a few metres and stop at least 5 m short.';
      }
      trackItem.status = 'cleared';
      st.t += FIRST_TRAIN.clearSec;
      st.fadeSec = 1.4;
      const found = st.items.filter((i) => i.status === 'cleared').length;
      return `Control: power off, crew cleared ${trackItem.label.toLowerCase()} (+25 s). ${found} of 6.`;
    }

    if (besideItem) {
      besideItem.status = 'cleared';
      const found = st.items.filter((i) => i.status === 'cleared').length;
      return `Reported: ${besideItem.label.toLowerCase()} (${found} of 6).`;
    }

    return 'Nothing in sight to report.';
  }

  dwellSec(): number {
    return Infinity;
  }

  hint(ctx: RulesContext): string | undefined {
    const trackItem = this.visibleHazard(ctx, true);
    if (trackItem) {
      const gap = trackItem.s - ctx.sim.s;
      if (ctx.sim.speedMs < 0.05) {
        return gap >= FIRST_TRAIN.stopShortMinM ? 'Press H to report & clear' : 'Reverse at least 5 m short';
      }
      return 'Hazard on track — stop ≥ 5 m short';
    }
    const besideItem = this.visibleHazard(ctx, false);
    if (besideItem) return 'Press H to report hazard';
    return undefined;
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const st = this.st;
    const found = st.items.filter((i) => i.status === 'cleared').length;
    const sight = Math.round(this.sightM(ctx) / 10) * 10;
    const penalty = st.bumps * FIRST_TRAIN.bumpPenaltySec + st.missed * FIRST_TRAIN.missPenaltySec;
    const total = st.t + penalty;
    const rows: ChallengeHudState['rows'] = [
      { label: 'Time to opening', value: clock(total), tone: total > FIRST_TRAIN.medals.silver ? 'bad' : total > FIRST_TRAIN.medals.gold ? 'warn' : 'good' },
      { label: 'Found', value: `${found} of 6`, tone: found === 6 ? 'good' : undefined },
    ];
    if (st.bumps > 0) rows.push({ label: 'Bumps', value: `${st.bumps} (+${st.bumps * FIRST_TRAIN.bumpPenaltySec} s)`, tone: 'bad' });

    const trackItem = this.visibleHazard(ctx, true);
    const besideItem = this.visibleHazard(ctx, false);
    let note = `You can see about ${sight} m.`;
    if (trackItem) {
      const gap = Math.max(0, trackItem.s - ctx.sim.s);
      note = ctx.sim.speedMs < 0.05 && gap >= FIRST_TRAIN.stopShortMinM
        ? `${trackItem.label} ahead (${gap.toFixed(0)} m). Press H to report and clear.`
        : `${trackItem.label} on track (${gap.toFixed(0)} m) — stop ≥ 5 m short, then press H.`;
    } else if (besideItem) {
      note = `${besideItem.label} beside track — press H as you pass.`;
    }
    return { rows, note };
  }

  result(): ChallengeResult {
    const st = this.st;
    const found = st.items.filter((i) => i.status === 'cleared').length;
    const penalty = st.bumps * FIRST_TRAIN.bumpPenaltySec + st.missed * FIRST_TRAIN.missPenaltySec;
    const total = st.t + penalty;
    const { bronze, silver, gold } = FIRST_TRAIN.medals;
    const medal = total <= gold && found === 6 ? 'gold' : total <= silver ? 'silver' : total <= bronze ? 'bronze' : null;
    const details = [
      `Arrived at Muttom in ${clock(st.t)}`,
      `Found ${found} of 6 hazards`,
      st.bumps === 0 && st.missed === 0
        ? 'No bumps and nothing missed'
        : `${st.bumps} bump${st.bumps === 1 ? '' : 's'} (+${st.bumps * FIRST_TRAIN.bumpPenaltySec} s), ${st.missed} missed (+${st.missed * FIRST_TRAIN.missPenaltySec} s)`,
    ];
    const tip = medal === 'gold'
      ? 'Clean inspection. The line opened on time.'
      : st.bumps > 0
        ? 'Keep speed around 45–50 km/h while sight is short so damp rails (B3 = 0.9 m/s²) can stop you in time.'
        : st.missed > 0
          ? 'Watch the parapet and lamp posts for the loose sign and kite, and press H as you pass.'
          : 'Drive closer to 50 km/h once daylight builds, and avoid stopping for beside-track items.';
    return {
      medal,
      figure: clock(total),
      caption: found === 6 ? 'total time, all 6 found' : `total time (${found}/6 found)`,
      details,
      tip,
      score: Math.max(0, Math.round(10_000 - total + (found === 6 ? 1000 : 0))),
    };
  }

  save(): unknown {
    return { ...this.st, items: this.st.items.map((i) => ({ ...i })) };
  }

  load(state: unknown): void {
    const s = state as State;
    this.st = { ...s, items: s.items.map((i) => ({ ...i })) };
  }
}
