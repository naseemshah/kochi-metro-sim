// SPDX-License-Identifier: GPL-3.0-or-later
//
// Catch the Boat: bring people to Vyttila in time for the ferry.
import { clock, type ChallengeHudState, type ChallengeResult, type ChallengeRules, type RulesContext, type RulesStatus } from '../types';
import type { StationData } from '../../types';

export const BOAT = {
  /** The ferry leaves this long after the doors shut at M. G. Road. */
  ferrySec: 12 * 60 + 30,
  aboardAtStart: 60,
  /** People on the stairs at Ernakulam South, and how long it takes them all to get in. */
  late: 20,
  lateSec: 12,
  lateAt: 'ERNS',
  /** Time with the doors open until everyone waiting is in. */
  boarding: { MACE: 14, ERNS: 20, KDVN: 12, ELMK: 14 } as Record<string, number>,
  /** Quickest and slowest walk from the train to the boat. */
  walkSec: [60, 140] as const,
  medals: { bronze: 30, silver: 60, gold: 80 },
  /** Charged for a leg that is left out: slower than any careful driver. */
  passedLegSec: 150,
  /** Doors open at each stop on a good run: "on time" is measured against these. */
  plan: { MACE: 96, ERNS: 218, KDVN: 350, ELMK: 468, VYTL: 590 } as Record<string, number>,
};

/** How many of `people` reach the jetty when the doors open `atSec` into the run. */
export function boatCatchers(people: number, atSec: number): number {
  const [quick, slow] = BOAT.walkSec;
  let n = 0;
  for (let i = 0; i < people; i++) {
    if (atSec + quick + ((slow - quick) * i) / Math.max(1, people - 1) <= BOAT.ferrySec) n++;
  }
  return n;
}

interface State {
  /** Seconds since the doors shut at M. G. Road; null until then. */
  t: number | null;
  /** Seconds the doors have been fully or partly open at this stop. */
  open: number;
  picked: number;
  arrivedAt: number | null;
  behind: number;
}

export class BoatRules implements ChallengeRules {
  private st: State = { t: null, open: 0, picked: 0, arrivedAt: null, behind: 0 };

  private need(ctx: RulesContext): number {
    return BOAT.boarding[ctx.stations[ctx.targetIdx].code] ?? 0;
  }

  step(ctx: RulesContext, dt: number): RulesStatus {
    const s = this.st;
    const here = ctx.stations[ctx.targetIdx];
    if (s.t !== null && s.arrivedAt === null) s.t += dt;
    if (!ctx.sim.doorsOpen || !ctx.called) return 'running';

    if (s.open === 0 && s.t !== null && BOAT.plan[here.code]) s.behind = s.t - BOAT.plan[here.code];
    // Nobody can walk through a door that is closing
    if (ctx.sim.doorTarget === 1) s.open += dt;
    if (here.code === BOAT.lateAt) {
      const over = s.open - this.need(ctx);
      s.picked = Math.max(s.picked, Math.min(BOAT.late, Math.floor((Math.max(0, over) / BOAT.lateSec) * BOAT.late + 1e-6)));
    }
    if (here.code === ctx.stations[ctx.stations.length - 1].code) {
      s.arrivedAt ??= s.t ?? 0;
      if (ctx.sim.doorProgress >= 1) return 'done';
    }
    return 'running';
  }

  doorsShut(): void {
    this.st.t ??= 0;
    this.st.open = 0;
  }

  holdDoors(ctx: RulesContext): string | null {
    if (ctx.called && ctx.targetIdx === ctx.stations.length - 1) return 'They are getting off.';
    const left = this.need(ctx) - this.st.open;
    return ctx.called && left > 0 ? `People are still boarding. ${Math.ceil(left)} s more.` : null;
  }

  dwellSec(ctx: RulesContext): number {
    if (this.st.t === null) return Infinity;
    const code = ctx.stations[ctx.targetIdx].code;
    return this.need(ctx) + (code === BOAT.lateAt ? BOAT.lateSec : 0) + 14;
  }

  boardingPct(ctx: RulesContext): number | null {
    const need = this.need(ctx);
    return need ? Math.min(100, (this.st.open / need) * 100) : null;
  }

  missed(st: StationData): RulesStatus {
    return { failed: `The train ran past ${st.name}.`, tip: 'Ease off at 400 m and use B1 or B2. The marker turns yellow when it is time to stop.' };
  }

  pass(): void {
    this.st.t = (this.st.t ?? 0) + BOAT.passedLegSec;
    this.st.open = 0;
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const s = this.st;
    const left = BOAT.ferrySec - (s.t ?? 0);
    const behind = Math.round(s.behind);
    const code = ctx.stations[ctx.targetIdx].code;
    const rows: ChallengeHudState['rows'] = [
      { label: 'Ferry leaves in', value: clock(left), tone: left < 60 ? 'bad' : left < 150 ? 'warn' : undefined },
      { label: 'Running', value: behind > 5 ? `${behind} s behind` : 'On time', tone: behind > 45 ? 'bad' : behind > 5 ? 'warn' : 'good' },
      { label: 'Aboard for the boat', value: String(BOAT.aboardAtStart + s.picked) },
    ];
    let note: string | undefined;
    if (s.t === null) note = 'Press E to shut the doors. The clock starts then.';
    else if (code === BOAT.lateAt && ctx.called && ctx.sim.doorTarget === 1) {
      if (s.open < this.need(ctx)) note = 'A long-distance train has just come in. Twenty more people are running for the stairs.';
      else if (s.picked < BOAT.late) note = `Running for the doors: ${BOAT.late - s.picked}. Hold for them, or press E and go.`;
      else note = 'Everyone is in. Press E.';
    } else if (ctx.called && ctx.sim.doorTarget === 1 && s.open >= this.need(ctx)) note = 'Everyone is in. Press E.';
    return { rows, note };
  }

  result(): ChallengeResult {
    const s = this.st;
    const people = BOAT.aboardAtStart + s.picked;
    const at = s.arrivedAt ?? BOAT.ferrySec;
    const caught = boatCatchers(people, at);
    const { bronze, silver, gold } = BOAT.medals;
    const medal = caught >= gold ? 'gold' : caught >= silver ? 'silver' : caught >= bronze ? 'bronze' : null;
    const missed = people - caught;
    const details = [
      `Doors open at Vyttila ${clock(BOAT.ferrySec - at)} before the ferry left`,
      s.picked === BOAT.late ? 'You held the doors for everyone at Ernakulam South'
        : s.picked > 0 ? `${s.picked} of 20 got in at Ernakulam South`
          : 'The 20 at Ernakulam South took the next train',
      missed ? `${missed} are waiting for the next boat` : 'Nobody was left on the jetty',
    ];
    const tip = medal === 'gold' ? 'Nothing to add. The ferry captain waved.'
      : missed > 0 ? 'Use P3 to pull away, and shut the doors as soon as boarding ends.'
        : 'You had time in hand. Hold the doors at Ernakulam South and take everyone.';
    return { medal, figure: String(caught), caption: 'people caught the boat', details, tip, score: caught * 1000 + Math.max(0, BOAT.ferrySec - at) };
  }

  save(): unknown {
    return { ...this.st };
  }

  load(state: unknown): void {
    this.st = { ...(state as State) };
  }
}
