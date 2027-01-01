// SPDX-License-Identifier: GPL-3.0-or-later
//
// Grey Morning: out of the smoke, from Infopark to Civil Station Junction. The driver has only what can be
// seen and heard, and the doors let the smoke in for as long as people are still on the stairs.
import { platformEnds } from '../../sim/berth';
import { TRAIN_CONSTANTS } from '../../sim/physics';
import { reachInSmoke, skyBetween } from '../../sim/weather';
import type { StationData } from '../../types';
import type { ChallengeHudState, ChallengeResult, ChallengeRules, Medal, RulesContext, RulesStatus, SkyState } from '../types';

/** Who waits at a stop: on the platform, and still on the stairs. */
export interface Crowd {
  code: string;
  platform: number;
  stairs: number;
}

export const CROWDS: readonly Crowd[] = [
  { code: 'INFO', platform: 44, stairs: 8 },
  { code: 'KNFR', platform: 19, stairs: 12 },
  { code: 'CTKR', platform: 18, stairs: 20 },
  { code: 'CSEZ', platform: 9, stairs: 10 },
];
export const EVERYBODY = CROWDS.reduce((a, c) => a + c.platform + c.stairs, 0);

/** How far one can see: metres, from a place so far past a station. Between two places it changes little by little. */
const SIGHT: ReadonlyArray<[code: string, past: number, sightM: number]> = [
  ['INFO', 0, 45],
  ['KNFR', 0, 45],
  ['KNFR', 300, 50],
  ['CTKR', 0, 50],
  ['CTKR', 300, 90],
  ['CSEZ', 150, 90],
  ['CSEZ', 600, 400],
  ['CVSJ', -150, 1200],
];
/** Here the smoke has opened: the city is there again. */
const OPEN_M = 400;
/** As brown as it gets up to here; from there it thins. */
const BROWN_M = 90;

export const GREY = {
  /** In the smoke nobody drives faster than this, however far it opens. */
  topKmh: 60,
  /** The city is built this far before the place from which it shows. */
  buildAheadM: 1000,
  /** This far past the board is the starter signal, at red. */
  signalM: 14,
  /** The guard on the platform hears the horn this far from the board. */
  hornM: 200,
  /** So long the answer takes, and the sound on its way; the horn has died down by then. */
  answerSec: 1.1,
  /** People who go through the doors in a second. */
  perSec: 5,
  /** The first one comes off the stairs after this; then one every so often, and the last few cough and are slow. */
  stairs: { firstSec: 4, everySec: 1.45, slow: 3, slowSec: 2.5 },
  /** Clean air lost in a second, in per cent, where the smoke is thickest: by open doors, and at all times. */
  air: { doors: 0.31, always: 0.012 },
  /** A train that comes in faster than this over the safe speed, km/h, makes people step back from the edge: one for each km/h. */
  edgeKmh: 5,
  /** Price of a part left out, in per cent of clean air. */
  passAir: 5,
  /** The train ahead, in metres past Chittethukara: where its tail stands, and where it picks up speed again. */
  ahead: { fromM: 620, clearsM: 840, wakesM: 200, slowMs: 5, fastMs: 14, rate: 0.4, gapM: 30, goneM: 300 },
  medals: {
    bronze: { people: 110, air: 0 },
    silver: { people: 125, air: 50 },
    gold: { people: 135, air: 60 },
  } satisfies Record<Medal, { people: number; air: number }>,
};

/** Here the smoke lies in torn banks, with daylight between them: metres past Cochin SEZ, and short of the last stop. */
const TORN = { fromM: 260, toM: 170 };

/** The two who need clean air more than others, and where they get on. */
export const RIDERS = [
  { who: 'A woman with asthma', name: 'The woman with asthma', coach: 1, at: 'KNFR', needs: 60 },
  { who: 'An old man with no mask', name: 'The old man with no mask', coach: 3, at: 'CTKR', needs: 50 },
] as const;

export type Rider = (typeof RIDERS)[number] & { aboard: boolean; well: boolean };

/** Metres a train needs to stop with B3. The brakes take a moment to bite. */
export const stopM = (kmh: number): number => (kmh / 3.6) ** 2 / (2 * TRAIN_CONSTANTS.maxServiceBrakeMs2) + 0.43 * (kmh / 3.6);

/** The fastest one may go, in steps of 5 km/h, and still stop within what can be seen. */
export function safeKmh(sightM: number): number {
  let v = GREY.topKmh;
  while (v > 5 && stopM(v) > sightM) v -= 5;
  return v;
}

/** Who is still to get on, from the platform and from the stairs, after the doors have been open for so long. */
export function waitingAfter(c: Crowd, sec: number): { platform: number; stairs: number } {
  const { firstSec, everySec, slow, slowSec } = GREY.stairs;
  const quick = Math.max(0, c.stairs - slow);
  const t = sec - firstSec;
  const a = Math.max(0, Math.min(quick, Math.floor(t / everySec)));
  const b = Math.max(0, Math.min(c.stairs - quick, Math.floor((t - quick * everySec) / slowSec)));
  return { platform: Math.max(0, c.platform - Math.floor(sec * GREY.perSec)), stairs: c.stairs - a - b };
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
const people = (n: number, one: string, more: string): string => `${NUMBERS[n] ?? n} ${n === 1 ? `person ${one}` : `people ${more}`}`;

interface State {
  t: number;
  /** Per cent of clean air in the coaches. */
  air: number;
  /** For each stop: seconds the doors have been open. Who has got on follows from that. */
  open: number[];
  /** For each stop: who stepped back from the edge as the train came in, and stays behind. Null until it has. */
  scared: Array<number | null>;
  /** The stop whose guard has answered the horn. */
  heard: number;
  /** The horn was sounded: seconds to the answer, and the stop it was meant for. */
  asked: { in: number; stop: number } | null;
  /** Seconds since the doors last shut. */
  since: number;
  /** The train ahead: its tail, along the track, and its speed. Null before it is met and once it is gone. */
  ahead: { s: number; speedMs: number; clears: boolean } | null;
  met: boolean;
}

export class GreyMorningRules implements ChallengeRules {
  private st: State = {
    t: 0, air: 100, open: CROWDS.map(() => 0), scared: CROWDS.map(() => null), heard: -1, asked: null, since: 0, ahead: null, met: false,
  };

  // ---- what can be seen and heard ------------------------------------------------------------------

  sightAt(ctx: RulesContext): number {
    const s = ctx.sim.s;
    const at = SIGHT.map(([code, past, sightM]) => ({ s: ctx.stations.find((st) => st.code === code)!.s + past, sightM }));
    const next = at.findIndex((p) => p.s > s);
    if (next === 0) return at[0].sightM;
    if (next < 0) return at[at.length - 1].sightM;
    const [a, b] = [at[next - 1], at[next]];
    return skyBetween({ rain: 0, sightM: a.sightM }, { rain: 0, sightM: b.sightM }, (s - a.s) / (b.s - a.s)).sightM!;
  }

  sky(ctx: RulesContext): SkyState {
    const sightM = this.sightAt(ctx);
    const clearM = SIGHT[SIGHT.length - 1][2];
    return { rain: 0, sightM, smoke: Math.min(1, Math.log(clearM / sightM) / Math.log(clearM / BROWN_M)) };
  }

  /** How far the world has to stand round the train, metres: in time for where the smoke opens, which is still ahead. */
  worldM(ctx: RulesContext): number {
    const ahead = this.sky({ ...ctx, sim: { ...ctx.sim, s: ctx.sim.s + GREY.buildAheadM } });
    return reachInSmoke(ahead.sightM!, ahead.smoke!);
  }

  /** How thick the smoke is: 1 where it is worst. */
  smoke(ctx: RulesContext): number {
    return SIGHT[0][2] / this.sightAt(ctx);
  }

  /** The train ahead, seen or not. */
  get ahead(): Readonly<{ s: number; speedMs: number }> | null {
    return this.st.ahead;
  }

  /** Metres to the tail lamps, while they can be seen. */
  private lampsM(ctx: RulesContext): number | null {
    const a = this.st.ahead;
    const m = a ? a.s - ctx.sim.s : Infinity;
    return m <= this.sightAt(ctx) ? m : null;
  }

  /** Whether the driver knows where the platform is: the guard has answered, or its end has come into sight. */
  found(ctx: RulesContext): boolean {
    return ctx.called || this.st.heard === ctx.targetIdx || platformEnds(ctx.stations[ctx.targetIdx]).from - ctx.sim.s <= this.sightAt(ctx);
  }

  stopHidden(ctx: RulesContext): boolean {
    return !this.found(ctx);
  }

  safeKmh(ctx: RulesContext): number {
    const safe = safeKmh(this.sightAt(ctx));
    return this.lampsM(ctx) === null ? safe : Math.min(safe, Math.round(this.st.ahead!.speedMs * 3.6));
  }

  markKmh(ctx: RulesContext): number | null {
    return this.standing(ctx) ? null : this.safeKmh(ctx);
  }

  /** The speed on the dial counts on no more than the driver knows, so it is no way around the smoke. */
  atpTargetS(ctx: RulesContext, stationS: number): number {
    const stop = this.found(ctx) ? stationS : stationS + 2000;
    return this.lampsM(ctx) === null ? stop : Math.min(stop, this.st.ahead!.s - GREY.ahead.gapM - GREY.signalM);
  }

  key(which: 'horn' | 'doors', ctx: RulesContext): string | null {
    if (which !== 'horn' || this.standing(ctx)) return null;
    const m = ctx.stations[ctx.targetIdx].s - ctx.sim.s;
    this.st.asked ??= { in: GREY.answerSec + Math.min(m, GREY.hornM) / 340, stop: ctx.targetIdx };
    return '';
  }

  private news: { text: string; whistleM?: number } | null = null;
  answer(): { text: string; whistleM?: number } | null {
    const { news } = this;
    this.news = null;
    return news;
  }

  private listen(ctx: RulesContext, dt: number): void {
    const a = this.st.asked;
    if (!a || (a.in -= dt) > 0) return;
    this.st.asked = null;
    if (this.standing(ctx) || a.stop !== ctx.targetIdx) return;
    // Counted from here, not from where the horn was pressed: the train has come closer since
    const m = ctx.stations[a.stop].s - ctx.sim.s;
    if (m > GREY.hornM) this.news = { text: 'You sounded the horn. No answer yet.' };
    else {
      this.st.heard = a.stop;
      this.news = { text: 'You sounded the horn. A whistle answers: the platform is here.', whistleM: Math.max(5, m) };
    }
  }

  /** Where the smoke lies in torn banks along the line. */
  torn(ctx: RulesContext): { from: number; to: number } {
    const s = (code: string) => ctx.stations.find((st) => st.code === code)!.s;
    return { from: s('CSEZ') + TORN.fromM, to: s('CVSJ') - TORN.toM };
  }

  place(ctx: RulesContext): { title: string; sub: string } {
    const clear = this.sightAt(ctx) >= OPEN_M;
    const last = ctx.stations[Math.max(0, ctx.called ? ctx.targetIdx : ctx.targetIdx - 1)];
    return { title: clear ? 'Kakkanad · Clearing' : `${last.name} · Smoke`, sub: `6 March 2023, ${clear ? 'morning' : 'first light'}` };
  }

  // ---- the run -------------------------------------------------------------------------------------

  private standing(ctx: RulesContext): boolean {
    return ctx.called || ctx.sim.doorProgress > 0;
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const s = this.st;
    const { sim, targetIdx } = ctx;
    s.t += dt;
    s.since += dt;
    this.listen(ctx, dt);
    s.air = Math.max(0, s.air - (GREY.air.doors * sim.doorProgress + GREY.air.always) * this.smoke(ctx) * dt);
    if (ctx.called) {
      const c = CROWDS[targetIdx];
      if (!c) return sim.doorProgress >= 1 ? 'done' : 'running';
      if (sim.doorTarget === 1 && sim.doorProgress >= 1) s.open[targetIdx] += dt;
      return 'running';
    }
    const st = ctx.stations[targetIdx];
    if (targetIdx > 0 && sim.s > st.s + GREY.signalM) return this.missed(st);
    if (CROWDS[targetIdx] && s.scared[targetIdx] === null && sim.s >= platformEnds(st).from) {
      const over = Math.round(sim.speedMs * 3.6 - this.safeKmh(ctx));
      s.scared[targetIdx] = over > GREY.edgeKmh ? Math.min(CROWDS[targetIdx].platform, over) : 0;
    }
    return this.follow(ctx, dt);
  }

  /** Moves the train ahead, and keeps the distance to it. */
  private follow(ctx: RulesContext, dt: number): RulesStatus {
    const s = this.st;
    const { fromM, clearsM, wakesM, slowMs, fastMs, rate, gapM, goneM } = GREY.ahead;
    const from = ctx.stations.findIndex((st) => st.code === 'CTKR');
    const start = ctx.stations[from].s;
    if (!s.met && ctx.targetIdx === from + 1) {
      s.met = true;
      s.ahead = { s: start + fromM, speedMs: slowMs, clears: false };
    }
    const a = s.ahead;
    if (!a) return 'running';
    // It waits out of sight, so that it is met at the same place however slowly one comes
    if (a.s > start + fromM || a.s - ctx.sim.s < wakesM) a.s += a.speedMs * dt;
    if (a.s > start + clearsM) a.clears = true;
    if (a.clears) a.speedMs = Math.min(fastMs, a.speedMs + rate * dt);
    const m = a.s - ctx.sim.s;
    if (a.clears && m > Math.max(goneM, this.sightAt(ctx) + 50)) s.ahead = null;
    if (m >= gapM) return 'running';
    return { failed: 'You came too close to the train ahead.', tip: 'Keep to the safe speed. Then you can stop for anything that comes out of the smoke.' };
  }

  missed(st: StationData): RulesStatus {
    const c = CROWDS.find((x) => x.code === st.code);
    return {
      failed: c ? `The train ran past ${st.name}. ${c.platform + c.stairs} people are still there.` : `The train ran past the red signal at ${st.name}.`,
      tip: 'Sound the horn when you think a platform is near. The guard answers before you can see it.',
    };
  }

  doorsShut(): void {
    this.st.since = 0;
  }

  holdDoors(ctx: RulesContext): string | null {
    if (!ctx.called) return null;
    if (!CROWDS[ctx.targetIdx]) return 'Everyone is getting off here.';
    return this.waiting(ctx.targetIdx).platform ? 'People are in the doorways.' : null;
  }

  /** The doors never shut by themselves: when is for the driver to decide. */
  dwellSec(): number {
    return Infinity;
  }

  boardingPct(ctx: RulesContext): number | null {
    const c = CROWDS[ctx.targetIdx];
    return ctx.called && c ? (1 - this.left(ctx.targetIdx) / (c.platform + c.stairs)) * 100 : null;
  }

  pass(): void {
    const s = this.st;
    s.air = Math.max(0, s.air - GREY.passAir);
    s.ahead = null;
  }

  /** The two to look after. */
  get riders(): Rider[] {
    return RIDERS.map((r) => ({ ...r, aboard: this.st.open[CROWDS.findIndex((c) => c.code === r.at)] > 0, well: this.st.air >= r.needs }));
  }

  private waiting(stop: number): { platform: number; stairs: number } {
    const c = CROWDS[stop];
    return waitingAfter({ ...c, platform: c.platform - (this.st.scared[stop] ?? 0) }, this.st.open[stop]);
  }

  /** Who has not got on at a stop. */
  private left(stop: number): number {
    const { platform, stairs } = this.waiting(stop);
    return platform + stairs + (this.st.scared[stop] ?? 0);
  }

  /** Everyone on the train. */
  get aboard(): number {
    return CROWDS.reduce((a, c, i) => a + c.platform + c.stairs - this.left(i), 0);
  }

  get air(): number {
    return this.st.air;
  }

  /** Still on the stairs of the stop the train stands at. */
  onStairs(ctx: RulesContext): number {
    return ctx.called && CROWDS[ctx.targetIdx] ? this.waiting(ctx.targetIdx).stairs : 0;
  }

  // ---- what is shown -------------------------------------------------------------------------------

  hint(ctx: RulesContext): string | undefined {
    const kmh = ctx.sim.speedMs * 3.6;
    if (ctx.called) return undefined;
    if (kmh <= this.safeKmh(ctx) + 3) return undefined;
    return this.lampsM(ctx) !== null ? 'Tail lamps ahead. Brake.' : 'Too fast for what you can see.';
  }

  private note(ctx: RulesContext): string | undefined {
    const s = this.st;
    const i = ctx.targetIdx;
    const c = CROWDS[i];
    if (ctx.called) {
      if (!c || ctx.sim.doorProgress < 1) return undefined;
      if (this.waiting(i).platform) return 'People are getting in.';
      const left = this.onStairs(ctx);
      if (!left) return 'The last one is in. Press E.';
      return `${people(left, 'is', 'are')} still on the stairs. Doors open for ${Math.floor(s.open[i])} s. Shut them with E when you decide.`;
    }
    const scared = s.scared[i];
    if (scared) return `Too fast. ${people(scared, 'stepped', 'stepped')} back from the edge.`;
    if (this.lampsM(ctx) !== null) return `The train ahead is doing ${Math.round(s.ahead!.speedMs * 3.6)} km/h. Stay behind it.`;
    const left = CROWDS[i - 1] ? this.left(i - 1) : 0;
    if (left && s.since < 10) return `${people(left, 'was', 'were')} left at ${ctx.stations[i - 1].name}.`;
    if (!c) return this.aboard === EVERYBODY ? 'Everybody is on board. One more station.' : 'One more station.';
    return this.found(ctx) ? `${c.platform + c.stairs} people are waiting at ${ctx.stations[i].name}.` : `Next is ${ctx.stations[i].name}. Sound the horn (H) when you think it is near.`;
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const { air } = this.st;
    const safe = this.safeKmh(ctx);
    const fast = ctx.sim.speedMs * 3.6 > safe + 3;
    const sight = this.sightAt(ctx);
    return {
      rows: [
        { label: 'You can see', value: `${sight < 100 ? Math.round(sight / 5) * 5 : Math.round(sight / 20) * 20} m` },
        { label: 'Safe speed', value: this.standing(ctx) ? 'Standing' : `${safe} km/h`, tone: !this.standing(ctx) && (fast || this.lampsM(ctx) !== null) ? 'bad' : undefined },
        { label: 'People on board', value: String(this.aboard) },
        {
          label: 'Clean air in the coaches', value: `${Math.floor(air)}%`, bar: { fill: air / 100 },
          tone: air < GREY.medals.silver.air ? 'bad' : air < GREY.medals.gold.air || ctx.sim.doorProgress > 0 ? 'warn' : 'good',
        },
      ],
      note: this.note(ctx),
      aside: this.lookAfter(),
    };
  }

  private lookAfter(): ChallengeHudState['aside'] {
    const list = this.riders.filter((r) => r.aboard);
    if (!list.length) return undefined;
    return {
      title: `${NUMBERS[list.length]} ${list.length === 1 ? 'person' : 'people'} to look after`,
      items: list.map((r) => {
        // He coughs from the start; she does once the air gets near what she can bear
        const coughs = r.who.includes('no mask') || this.st.air < r.needs + 8;
        return {
          name: `${r.who}, coach ${r.coach}`,
          line: !r.well ? 'Struggling to breathe. Needs a doctor' : `${coughs ? 'Coughing. ' : ''}All right above ${r.needs}%`,
          tone: !r.well ? 'bad' as const : coughs ? 'warn' as const : undefined,
        };
      }),
    };
  }

  result(): ChallengeResult {
    const s = this.st;
    const out = this.aboard;
    const air = Math.floor(s.air);
    const medal = (['gold', 'silver', 'bronze'] as const).find((m) => out >= GREY.medals[m].people && air >= GREY.medals[m].air) ?? null;
    const sec = Math.round(s.t);
    const details = [
      `Clean air in the coaches: ${air}%`,
      ...this.riders.filter((r) => r.aboard).map((r) => `${r.name}: ${r.well ? 'went home' : 'needed a doctor'}`),
      `Your time: ${Math.floor(sec / 60)} min ${sec % 60} s`,
    ];
    const tip = medal === 'gold' ? 'You saved lives!'
      : s.scared.some((n) => n) ? 'People at the edge cannot see you come. Be at the safe speed before the platform begins: the horn tells you where.'
      : out < GREY.medals.gold.people ? 'Wait for the last ones on the stairs. They cough, and they are slow.'
        : 'Shut the doors as soon as the last one is in. Every second lets more smoke into the coaches.';
    return { medal, figure: String(out), caption: `of ${EVERYBODY} people brought out`, details, tip, score: out * 1000 + air };
  }

  save(): unknown {
    return structuredClone(this.st);
  }

  load(state: unknown): void {
    this.st = structuredClone(state as State);
  }
}
