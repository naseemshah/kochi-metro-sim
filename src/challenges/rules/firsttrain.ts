// SPDX-License-Identifier: GPL-3.0-or-later
//
// First Train Out: pre-dawn storm inspection from Aluva to Muttom on damp rail.
import { clock, type ChallengeHudState, type ChallengeResult, type ChallengeRules, type RulesContext, type RulesStatus } from '../types';

export type HazardKind = 'palm' | 'sheet' | 'tarp' | 'banner' | 'sign' | 'kite';
/** On the track being driven, on the other one, or beside the line. */
export type HazardPlace = 'own' | 'other' | 'beside';
export type HazardStatus = 'active' | 'cleared' | 'bumped' | 'missed';

export interface HazardItem {
  id: number;
  kind: HazardKind;
  label: string;
  place: HazardPlace;
  /** For things beside the line: 1 on the right, -1 on the left. */
  side: 1 | -1;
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
  /** A report only counts below this speed. */
  reportKmh: 15,
  /** How far past a hazard it can still be reported. */
  passedM: 10,
  resetBackM: 300,
  clearSec: 25,
  bumpPenaltySec: 20,
  missPenaltySec: 15,
  /** Total adjusted seconds (time + penalties) for medals. */
  medals: { bronze: 14 * 60, silver: 11 * 60 + 30, gold: 10 * 60 },
  /** How many of each are laid out, so that every run asks the same. */
  own: 3,
  other: 2,
  beside: 1,
  total: 6,
  minGapM: 260,
  /** Where hazards may lie: clear of the start, the end and the three platforms between. */
  stretches: [[560, 1800], [1960, 2760], [2925, 3755], [3920, 4250]] as ReadonlyArray<readonly [number, number]>,
};

const TRACK_HAZARDS: ReadonlyArray<{ kind: HazardKind; label: string }> = [
  { kind: 'palm', label: 'Palm branch' },
  { kind: 'sheet', label: 'Metal sheet' },
  { kind: 'tarp', label: 'Tarpaulin' },
  { kind: 'banner', label: 'Fallen banner' },
];

const BESIDE_HAZARDS: ReadonlyArray<{ kind: HazardKind; label: string }> = [
  { kind: 'sign', label: 'Loose sign' },
  { kind: 'kite', label: 'Kite' },
];

const WHERE: Record<HazardPlace, string> = { own: 'on your track', other: 'on the other track', beside: 'beside the line' };

export function sightDistanceAt(s: number, startS = FIRST_TRAIN.alvaS, endS = FIRST_TRAIN.muttomS): number {
  const frac = Math.max(0, Math.min(1, (s - startS) / Math.max(1, endS - startS)));
  return FIRST_TRAIN.sightMinM + (FIRST_TRAIN.sightMaxM - FIRST_TRAIN.sightMinM) * frac;
}

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Random places at least `minGapM` apart, in order. */
function layPlaces(count: number, random: () => number): number[] {
  const { stretches, minGapM } = FIRST_TRAIN;
  const room = stretches.reduce((sum, [from, to]) => sum + to - from, 0) - minGapM * (count - 1);
  return Array.from({ length: count }, () => random() * room)
    .sort((a, b) => a - b)
    .map((r, i) => {
      let left = r + i * minGapM;
      for (const [from, to] of stretches) {
        if (left <= to - from) return Math.round(from + left);
        left -= to - from;
      }
      return stretches[stretches.length - 1][1];
    });
}

function layHazards(random: () => number): HazardItem[] {
  const { own, other, beside, total } = FIRST_TRAIN;
  const places = shuffled<HazardPlace>(
    [...Array<HazardPlace>(own).fill('own'), ...Array<HazardPlace>(other).fill('other'), ...Array<HazardPlace>(beside).fill('beside')],
    random
  );
  // Every kind turns up before one comes twice
  const onTrack = [...shuffled(TRACK_HAZARDS, random), ...shuffled(TRACK_HAZARDS, random)];
  const besideTrack = shuffled(BESIDE_HAZARDS, random);
  return layPlaces(total, random).map((s, id) => ({
    id,
    ...(places[id] === 'beside' ? besideTrack : onTrack).pop()!,
    place: places[id],
    side: random() < 0.5 ? -1 : 1,
    s,
    status: 'active',
  }));
}

interface State {
  t: number;
  bumps: number;
  missed: number;
  /** What was just gone past, and for how much longer to say so. */
  notice: string;
  noticeSec: number;
  items: HazardItem[];
}

export class FirstTrainRules implements ChallengeRules {
  private st: State;

  constructor(random: () => number = Math.random) {
    this.st = { t: 0, bumps: 0, missed: 0, notice: '', noticeSec: 0, items: layHazards(random) };
  }

  get items(): readonly HazardItem[] {
    return this.st.items;
  }

  private get found(): number {
    return this.st.items.filter((i) => i.status === 'cleared').length;
  }

  private get penaltySec(): number {
    return this.st.bumps * FIRST_TRAIN.bumpPenaltySec + this.st.missed * FIRST_TRAIN.missPenaltySec;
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

  private tell(notice: string): void {
    this.st.notice = notice;
    this.st.noticeSec = 6;
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const st = this.st;
    st.t += dt;
    st.noticeSec = Math.max(0, st.noticeSec - dt);

    const { startS, endS } = this.bounds(ctx);
    for (const it of st.items) {
      if (it.status !== 'active') continue;
      if (it.place === 'own' && ctx.sim.s >= it.s) {
        it.status = 'bumped';
        st.bumps++;
        this.tell(`Hit: ${it.label.toLowerCase()} ${WHERE.own} (+${FIRST_TRAIN.bumpPenaltySec} s).`);
        return {
          resetS: Math.max(startS, it.s - FIRST_TRAIN.resetBackM),
          message: `Bumped ${it.label.toLowerCase()} (+${FIRST_TRAIN.bumpPenaltySec} s). Reset 300 m back.`,
        };
      }
      if (it.place !== 'own' && ctx.sim.s > it.s + FIRST_TRAIN.passedM) {
        it.status = 'missed';
        st.missed++;
        this.tell(`Missed: ${it.label.toLowerCase()} ${WHERE[it.place]} (+${FIRST_TRAIN.missPenaltySec} s).`);
      }
    }

    if (ctx.sim.speedMs <= 0.05 && Math.abs(endS - ctx.sim.s) <= 25) return 'done';
    return 'running';
  }

  key(which: 'horn' | 'doors', ctx: RulesContext): string | null {
    if (which === 'doors') return 'Empty inspection train — doors stay shut.';

    const it = this.st.items.find((i) => i.id === ctx.pointedAt);
    const gap = it ? it.s - ctx.sim.s : Infinity;
    if (!it || gap > this.sightM(ctx) || gap < -FIRST_TRAIN.passedM) return 'Put the cursor on a hazard, then press H.';
    if (it.status === 'cleared') return 'Already reported.';
    if (it.status !== 'active') return 'Too late to report that one.';
    if (ctx.sim.speedMs * 3.6 >= FIRST_TRAIN.reportKmh) return `Too fast to report. Slow to below ${FIRST_TRAIN.reportKmh} km/h.`;

    it.status = 'cleared';
    const what = `${it.label.toLowerCase()} ${WHERE[it.place]}`;
    if (it.place !== 'own') return `Reported: ${what}. ${this.found} of ${FIRST_TRAIN.total}.`;
    this.st.t += FIRST_TRAIN.clearSec;
    return `Reported: ${what}. Crew cleared it (+${FIRST_TRAIN.clearSec} s). ${this.found} of ${FIRST_TRAIN.total}.`;
  }

  dwellSec(): number {
    return Infinity;
  }

  /** Says nothing about hazards ahead: finding them is the game. */
  hud(ctx: RulesContext): ChallengeHudState {
    const st = this.st;
    const total = st.t + this.penaltySec;
    const rows: ChallengeHudState['rows'] = [
      { label: 'Time to opening', value: clock(total), tone: total > FIRST_TRAIN.medals.silver ? 'bad' : total > FIRST_TRAIN.medals.gold ? 'warn' : 'good' },
      { label: 'Found', value: `${this.found} of ${FIRST_TRAIN.total}`, tone: this.found === FIRST_TRAIN.total ? 'good' : undefined },
    ];
    if (st.bumps > 0) rows.push({ label: 'Bumps', value: `${st.bumps} (+${st.bumps * FIRST_TRAIN.bumpPenaltySec} s)`, tone: 'bad' });
    if (st.missed > 0) rows.push({ label: 'Missed', value: `${st.missed} (+${st.missed * FIRST_TRAIN.missPenaltySec} s)`, tone: 'bad' });
    return { rows, note: st.noticeSec > 0 ? st.notice : `You can see about ${Math.round(this.sightM(ctx) / 10) * 10} m.` };
  }

  result(): ChallengeResult {
    const st = this.st;
    const all = this.found === FIRST_TRAIN.total;
    const total = st.t + this.penaltySec;
    const { bronze, silver, gold } = FIRST_TRAIN.medals;
    const medal = total <= gold && all ? 'gold' : total <= silver ? 'silver' : total <= bronze ? 'bronze' : null;
    const details = [
      `Arrived at Muttom in ${clock(st.t)}`,
      `Found ${this.found} of ${FIRST_TRAIN.total} hazards`,
      st.bumps === 0 && st.missed === 0
        ? 'No bumps and nothing missed'
        : `${st.bumps} bump${st.bumps === 1 ? '' : 's'} (+${st.bumps * FIRST_TRAIN.bumpPenaltySec} s), ${st.missed} missed (+${st.missed * FIRST_TRAIN.missPenaltySec} s)`,
    ];
    const tip = medal === 'gold'
      ? 'Clean inspection. The line opened on time.'
      : st.bumps > 0
        ? 'Keep to 45–50 km/h while you cannot see far, so that the damp rails can slow you in time.'
        : st.missed > 0
          ? 'Look at the other track, the parapets and the masts too, not only the rails ahead.'
          : `No need to stop: slow to just below ${FIRST_TRAIN.reportKmh} km/h, report, and pull away again.`;
    return {
      medal,
      figure: clock(total),
      caption: all ? `total time, all ${FIRST_TRAIN.total} found` : `total time (${this.found}/${FIRST_TRAIN.total} found)`,
      details,
      tip,
      score: Math.max(0, Math.round(10_000 - total + (all ? 1000 : 0))),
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
