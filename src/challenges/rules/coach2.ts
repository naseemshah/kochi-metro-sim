// SPDX-License-Identifier: GPL-3.0-or-later
//
// Coach 2 Calling: JLN Stadium to Civil Station Junction in the morning rush. Passengers ring the cab
// while the train runs. Each call needs the right reply, and help on a platform needs time to get there.
import { stopPoints } from '../../sim/scoring';
import type { Trip } from '../../sim/trips';
import type { StationData } from '../../types';
import { etaTable, type Eta } from './eta';
import type {
  CallKey, ChallengeHudState, ChallengeResult, ChallengeRules, IntercomView, RulesContext, RulesStatus,
} from '../types';

export type Reply = 'answer' | 'relay' | 'control';
export type Help = 'medical' | 'ramp' | 'security' | 'staff';

export const COACH2 = {
  /** Seconds from the request until help stands at the door. */
  helpSec: 40,
  /** Seconds the helpers need once the doors are open: in, and out again with whoever needed them. */
  handSec: { medical: 18, ramp: 15, security: 13, staff: 7, crew: 7 },
  boardSec: 12,
  replyPts: 5,
  /** Taken off a right reply when the caller is left without a word afterwards. */
  followPts: 2,
  stopPts: 20,
  smoothPts: 20,
  /** With a sick person aboard: braking or power above this is rough, m/s². B2 and P2 stay below it. */
  rough: 0.85,
  roughPerSec: 4,
  emergencyPerSec: 10,
  /** How long the last words of a call stay, seconds. */
  saidSec: 7,
  medals: { bronze: 55, silver: 75, gold: 90 },
};

const HELPS: Array<{ id: Help; label: string; hint: string; team: string }> = [
  { id: 'medical', label: 'Medical help', hint: 'Nurse, stretcher', team: 'Medical team' },
  { id: 'ramp', label: 'Ramp', hint: 'And a helper', team: 'Ramp and a helper' },
  { id: 'security', label: 'Security', hint: 'A fight, a threat', team: 'Security' },
  { id: 'staff', label: 'Station staff', hint: 'A lost child', team: 'Station staff' },
];
const REPLIES: Array<{ id: Reply; label: string; hint: string }> = [
  { id: 'answer', label: 'Answer them', hint: 'They need to be told what to do' },
  { id: 'relay', label: 'Relay to a station', hint: 'Someone must be on the platform' },
  { id: 'control', label: 'Tell control', hint: 'Anything about the train or the line' },
];

interface Words {
  /** As it is said, unless that is English. */
  native?: { lang: 'ml' | 'hi'; text: string };
  english: string;
}

export interface Call {
  /** Also the name of its recordings. */
  id: string;
  coach: 1 | 2 | 3;
  /** Seconds after the train may leave. */
  ringAt: number;
  says: Words;
  /** The same in few words, for the relay. */
  short: string;
  right: Reply;
  help?: Help;
  /** Where help may wait, and what it is worth there when it is ready in time. */
  at?: Record<string, number>;
  /** What is said after a right reply that needs no help, and after each wrong one. */
  then: Partial<Record<Reply | 'help' | 'station', string>>;
  /** A wrong reply does not end it: they ring again. */
  again?: boolean;
  /** Life depends on it: it goes on after the next station, and the run ends where no help waits at this one. */
  until?: string;
  /** They ring once more after the help is on its way, and only want a word. */
  follow?: { says: Words; then: string };
  /** At the door, once the help has done its work, and while it is at it. */
  served?: string;
  serving?: string;
  /** While help is on its way. */
  meanwhile?: string;
  /** Where people wait for it once control has been told. */
  crewAt?: string;
}

/** One for each leg. The button is for emergencies, and each of these is one. */
export const CALLS: Call[] = [
  {
    id: 'scarf', coach: 1, ringAt: 14, right: 'answer', short: 'My scarf is caught in the door.',
    says: { native: { lang: 'hi', text: 'मेरा दुपट्टा दरवाज़े में फँस गया है! मैं क्या करूँ?' }, english: 'My scarf is caught in the door! What do I do?' },
    then: {
      answer: 'You: “Take it off your neck and do not pull. This door opens in one minute.”',
      control: 'Control: “Tell her to take it off and wait for the door. She needed that at once.”',
      help: 'The station: “The door will open by itself. She needs to hear what to do now.”',
    },
  },
  {
    id: 'chest', coach: 2, ringAt: 1.5, right: 'relay', help: 'medical', at: { ALCH: 10, CMKU: 5 }, again: true, until: 'CMKU', short: 'My father has chest pain.',
    says: { native: { lang: 'ml', text: 'അച്ഛന് നെഞ്ചുവേദന എടുക്കുന്നു. വേഗം ആരെയെങ്കിലും വിളിക്കൂ!' }, english: 'My father has chest pain. Please call someone, quickly!' },
    then: {
      answer: 'Kind words will not help him. He needs a doctor.',
      control: 'Control: “Ask the next station. They have a nurse.”',
      help: 'The station: “For chest pain? Send for the nurse!”',
    },
    meanwhile: 'Brake gently. He is lying on the seats.', serving: 'They are bringing him out.', served: 'The nurse has him. He is breathing well.',
  },
  {
    id: 'fight', coach: 3, ringAt: 16, right: 'relay', help: 'security', at: { CMKU: 8, VZKL: 4 }, again: true, short: 'Two men are fighting.',
    says: { native: { lang: 'ml', text: 'ഇവിടെ രണ്ടുപേർ തമ്മിൽ അടി നടക്കുന്നു! വേഗം ആരെയെങ്കിലും അയക്കൂ!' }, english: 'Two men are fighting here! Send someone, quickly!' },
    then: {
      answer: 'They do not stop because you ask.',
      control: 'Control: “Ask the next station for security.”',
      help: 'The station: “For a fight? Send security!”',
    },
    serving: 'The guards are bringing them out.', served: 'The guards have them both. Nobody is hurt.',
  },
  {
    id: 'ramp', coach: 1, ringAt: 6, right: 'relay', help: 'ramp', at: { PDML: 6 }, again: true, short: 'I use a wheelchair. I get off at Padamughal.',
    says: { english: 'I use a wheelchair, and my helper was left behind. I cannot get off at Padamughal alone!' },
    then: {
      answer: 'He cannot get over the gap without a ramp.',
      control: 'Control: “Ask his station for the ramp.”',
      help: 'The station: “He uses a wheelchair. He needs the ramp.”',
      station: 'The station: “He does not get off here. Ask Padamughal.”',
    },
    serving: 'The ramp is at coach 1.', served: 'The ramp was there. He is off.',
  },
  {
    id: 'girl', coach: 2, ringAt: 1.5, right: 'relay', help: 'staff', at: { PDML: 6, CVSJ: 3 }, again: true, short: 'My mother is still on the platform.',
    says: { native: { lang: 'ml', text: 'അമ്മ കയറിയില്ല! ഞാൻ ഒറ്റയ്ക്കാണ്. എനിക്ക് പേടിയാവുന്നു.' }, english: 'My mother did not get on! I am alone. I am scared.' },
    then: {
      answer: 'She stops crying, but nobody is waiting for her.',
      control: 'Control: “We will tell her mother. Ask the next station to take the girl.”',
      help: 'The station: “For a lost child? Send one of the staff.”',
    },
    follow: {
      says: { native: { lang: 'ml', text: 'ആരെങ്കിലും വരുമോ?' }, english: 'Is somebody coming?' },
      then: 'You: “Yes. Somebody waits at the door, and your mother is on the next train.”',
    },
    serving: 'She takes the hand of the woman at the door.', served: 'She is waiting with the staff for her mother.',
  },
  {
    id: 'smoke', coach: 3, ringAt: 24, right: 'control', again: true, short: 'Something is burning.', crewAt: 'CVSJ',
    says: { native: { lang: 'hi', text: 'कुछ जल रहा है! सीट के नीचे से धुआँ आ रहा है।' }, english: 'Something is burning! Smoke is coming from under a seat.' },
    then: {
      control: 'Control: “Do not stop between stations. Bring it to the platform. They will be ready.”',
      answer: 'They move away from the seat, but control knows nothing.',
      help: 'The station: “Smoke on a train? Tell control!”',
    },
    serving: 'They are going in with extinguishers.', served: 'The smoke is out. Everybody is off.',
  },
];

const onItsWay = (call: Call): string => `The station: “${HELPS.find((h) => h.id === call.help)!.team} to coach ${call.coach}. Forty seconds.”`;

export interface VoiceLine {
  /** The name of its file in public/audio/intercom. */
  id: string;
  who: 'caller' | 'control' | 'station';
  lang: 'ml' | 'hi' | 'en';
  text: string;
}

/** Everything that is heard on the line. scripts/build-intercom.py makes one recording of each. */
export const VOICE_LINES: VoiceLine[] = [];
const VOICE_OF = new Map<string, string>();
for (const call of CALLS) {
  const caller = (id: string, { native, english }: Words): void => void VOICE_LINES.push({ id, who: 'caller', lang: native?.lang ?? 'en', text: native?.text ?? english });
  caller(call.id, call.says);
  if (call.follow) caller(`${call.id}_follow`, call.follow.says);
  for (const [part, shown] of Object.entries({ ...call.then, ...(call.help && { ok: onItsWay(call) }) })) {
    const [, who, text] = /^(Control|The station): “(.+)”$/.exec(shown) ?? [];
    if (!who) continue;
    const id = `${call.id}_${part}`;
    VOICE_LINES.push({ id, who: who === 'Control' ? 'control' : 'station', lang: 'en', text });
    VOICE_OF.set(shown, id);
  }
}
/** The leg on which the train must not be stopped. */
const SMOKE = 5;
/** So near the board the train counts as being at the platform, metres. */
const AT_PLATFORM_M = 70;

interface CallState {
  /** The first reply decides the points. */
  first: 'right' | 'wrong' | 'missed' | null;
  /** Nothing more will be heard of it. */
  over: boolean;
  help: { at: string; left: number } | null;
  /** What the help was worth; null until it has met the caller. */
  helpPts: number | null;
  served: boolean;
  /** Seconds its helpers have been at work. */
  hands: number;
  followed: 'due' | 'told' | 'missed' | null;
}

interface Live {
  i: number;
  phase: 'ringing' | 'line' | 'relay' | 'said';
  follow: boolean;
  /** Which of the stations ahead is picked for the relay. */
  pick: number;
  text: string;
  sec: number;
}

interface State {
  /** Seconds since the train could leave; null at a platform. */
  t: number | null;
  calls: CallState[];
  live: Live | null;
  /** They ring again after so many seconds. */
  again: { i: number; follow: boolean; sec: number } | null;
  off: Array<number | null>;
  rough: number;
  /** Seconds the doors have been open at this stop. */
  open: number;
}

export type TeamKind = keyof typeof COACH2.handSec;
/** People who wait on a platform, for the scene to draw. */
export interface Team {
  call: number;
  kind: TeamKind;
  /** Station, and the coach they wait for. */
  at: string;
  coach: 1 | 2 | 3;
  /** Seconds until they are there; 0 once they wait. */
  left: number;
  hands: number;
  served: boolean;
}

const copy = (s: State): State => ({
  ...s, calls: s.calls.map((c) => ({ ...c, help: c.help && { ...c.help } })), live: s.live && { ...s.live }, again: s.again && { ...s.again }, off: [...s.off],
});

/** "47 s", "2 min 40". */
export const inTime = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`;
};

export class Coach2Rules implements ChallengeRules {
  private st: State;
  private readonly eta: Eta;

  constructor(trip: Trip, private readonly calls: Call[] = CALLS) {
    this.eta = etaTable(trip);
    this.st = {
      t: null, live: null, again: null, rough: 0, open: 0, off: trip.stations.slice(1).map(() => null),
      calls: calls.map(() => ({ first: null, over: false, help: null, helpPts: null, served: false, hands: 0, followed: null })),
    };
  }

  // ---- the run -----------------------------------------------------------------------------------

  step(ctx: RulesContext, dt: number): RulesStatus {
    const s = this.st;
    for (const c of s.calls) if (c.help) c.help.left = Math.max(0, c.help.left - dt);
    if (s.live?.phase === 'said' && (s.live.sec -= dt) <= 0) s.live = null;
    if (ctx.called && ctx.sim.doorsOpen) return this.atPlatform(ctx, dt);
    if (s.t === null || ctx.called) return 'running';
    s.t += dt;

    const leg = ctx.targetIdx - 1;
    this.ring(leg, dt);
    if (this.sick()) {
      const a = Math.abs(ctx.sim.demandMs2);
      if (ctx.sim.speedMs > 0.3 && a > COACH2.rough) s.rough += dt * (a > 1.15 ? COACH2.emergencyPerSec : COACH2.roughPerSec);
    }
    const smoke = leg === SMOKE && (s.calls[SMOKE].first !== null || s.live?.i === SMOKE) && s.live?.phase !== 'ringing';
    if (smoke && ctx.sim.speedMs === 0 && ctx.stations[ctx.targetIdx].s - ctx.sim.s > AT_PLATFORM_M) {
      return { failed: 'The train stopped between stations with smoke aboard.', tip: 'Nobody can get out there. Keep going, and stop only at the platform.' };
    }
    return 'running';
  }

  private ring(leg: number, dt: number): void {
    const s = this.st;
    if (s.live) return;
    if (s.again) {
      if ((s.again.sec -= dt) <= 0) {
        this.startCall(s.again.i, s.again.follow);
        s.again = null;
      }
      return;
    }
    const c = this.calls[leg];
    if (c && !s.calls[leg].over && s.calls[leg].first === null && s.t! >= c.ringAt) this.startCall(leg, false);
  }

  private startCall(i: number, follow: boolean): void {
    this.st.live = { i, follow, phase: 'ringing', pick: 0, text: '', sec: 0 };
  }

  /** From the first ring until somebody has taken over. */
  private sick(): boolean {
    const i = this.calls.findIndex((c) => c.help === 'medical');
    const c = this.st.calls[i];
    return i >= 0 && !c.served && (c.first !== null || this.st.live?.i === i);
  }

  private atPlatform(ctx: RulesContext, dt: number): RulesStatus {
    const s = this.st;
    const i = ctx.targetIdx - 1;
    const st = ctx.stations[ctx.targetIdx];
    if (i >= 0 && s.t !== null) {
      s.t = null;
      s.open = 0;
      s.off[i] = Math.abs(ctx.sim.s - st.s);
      this.hangUp();
      for (const [k, c] of s.calls.entries()) {
        if (c.help?.at === st.code && c.helpPts === null) c.helpPts = c.help.left <= 0 ? this.calls[k].at![st.code] : 0;
        // Help that waits elsewhere, or none at all
        if (this.calls[k].until === st.code && !c.served && c.help?.at !== st.code) {
          return { failed: `Nobody was waiting for the man in coach ${this.calls[k].coach}.`, tip: 'Press T at once, then 2 for a station and 1 for medical help.' };
        }
      }
    }
    if (ctx.sim.doorTarget === 1) s.open += dt;
    const here = this.teamsAt(st.code);
    for (const t of here) {
      const c = s.calls[t.call];
      if (t.served || t.left > 0 || ctx.sim.doorProgress < 1) continue;
      c.hands += dt;
      if (c.hands >= COACH2.handSec[t.kind]) c.served = true;
    }
    return ctx.targetIdx === ctx.stations.length - 1 && ctx.sim.doorProgress >= 1 && here.every((t) => s.calls[t.call].served) ? 'done' : 'running';
  }

  /** The doors are about to open: whoever still waits for a reply has waited too long. */
  private hangUp(): void {
    const s = this.st;
    const open = s.live && s.live.phase !== 'said' ? { i: s.live.i, follow: s.live.follow } : s.again;
    s.live = s.again = null;
    if (!open) return;
    const c = s.calls[open.i];
    if (open.follow) c.followed = 'missed';
    else {
      c.first ??= 'missed';
      if (!this.calls[open.i].until) c.over = true;
    }
  }

  /** Everybody who has been sent for, wherever they wait. */
  get teams(): Team[] {
    return this.calls.flatMap((call, k): Team[] => {
      const { help, hands, served, over } = this.st.calls[k];
      const own = { call: k, coach: call.coach, hands, served };
      if (help) return [{ ...own, kind: call.help!, at: help.at, left: help.left }];
      return call.crewAt && over && call.right === 'control' ? [{ ...own, kind: 'crew', at: call.crewAt, left: 0 }] : [];
    });
  }

  private teamsAt(code: string): Team[] {
    return this.teams.filter((t) => t.at === code);
  }

  doorsShut(): void {
    const s = this.st;
    s.t = 0;
    s.open = 0;
    // A life in danger does not wait for the next one in the list
    const i = this.calls.findIndex((c, k) => c.until && s.calls[k].first !== null && !s.calls[k].help && !s.calls[k].served);
    if (i >= 0) s.again = { i, follow: false, sec: 1.5 };
  }

  holdDoors(ctx: RulesContext): string | null {
    if (!ctx.called || ctx.targetIdx === 0) return null;
    const s = this.st;
    const busy = this.teamsAt(ctx.stations[ctx.targetIdx].code).find((t) => !t.served);
    if (busy) return busy.left > 0 ? `${this.teamName(busy)}: ${Math.ceil(busy.left)} s more.` : this.calls[busy.call].serving ?? null;
    const left = COACH2.boardSec - s.open;
    return left > 0 ? `People are still boarding. ${Math.ceil(left)} s more.` : null;
  }

  dwellSec(ctx: RulesContext): number {
    if (ctx.targetIdx === 0) return Infinity;
    return this.teamsAt(ctx.stations[ctx.targetIdx].code).some((t) => !t.served) ? Infinity : Math.max(COACH2.boardSec + 8, this.st.open + 4);
  }

  private teamName(t: Team): string {
    return HELPS.find((h) => h.id === t.kind)?.team ?? 'The crew';
  }

  boardingPct(ctx: RulesContext): number | null {
    return ctx.targetIdx === 0 ? null : Math.min(100, (this.st.open / COACH2.boardSec) * 100);
  }

  missed(st: StationData): RulesStatus {
    return { failed: `The train ran past ${st.name}.`, tip: 'Brake first, then talk. The caller can wait a few seconds.' };
  }

  pass(): void {
    const s = this.st;
    const leg = s.off.findIndex((x) => x === null);
    s.off[leg] = Infinity;
    for (const k of this.calls.keys()) {
      if (k > leg || s.calls[k].help) continue;
      s.calls[k].first ??= 'missed';
      s.calls[k].over = s.calls[k].served = true;
    }
    s.live = s.again = null;
    s.t = null;
  }

  // ---- the intercom --------------------------------------------------------------------------------

  press(key: CallKey, ctx: RulesContext): void {
    const live = this.st.live;
    if (!live || live.phase === 'said') return;
    if (live.phase === 'ringing') {
      if (key === 'T') live.phase = 'line';
      return;
    }
    if (live.phase === 'relay') {
      const ahead = this.ahead(ctx);
      if (key === 'T') live.pick = (live.pick + 1) % ahead.length;
      else this.send(HELPS[Number(key) - 1].id, ahead[Math.min(live.pick, ahead.length - 1)].code);
      return;
    }
    const reply = REPLIES[Number(key) - 1]?.id;
    if (!reply) return;
    if (reply === 'relay') live.phase = 'relay';
    else this.reply(reply);
  }

  /** The next two stations. */
  private ahead(ctx: RulesContext): StationData[] {
    return ctx.stations.slice(ctx.targetIdx, ctx.targetIdx + 2);
  }

  private reply(reply: Reply): void {
    const live = this.st.live!;
    const call = this.calls[live.i];
    if (live.follow) {
      const told = reply === 'answer';
      this.st.calls[live.i].followed = told ? 'told' : 'missed';
      return this.say(told ? call.follow!.then : 'She only wanted a word from you.');
    }
    this.settle(reply === call.right, call.then[reply]!);
  }

  private send(help: Help, at: string): void {
    const live = this.st.live!;
    const call = this.calls[live.i];
    const c = this.st.calls[live.i];
    if (live.follow) return this.reply('relay');
    if (call.right !== 'relay' || help !== call.help) return this.settle(false, call.then.help!);
    if (!(at in call.at!)) return this.settle(false, call.then.station!);
    c.help = { at, left: COACH2.helpSec };
    this.settle(true, onItsWay(call));
    if (call.follow) {
      c.followed = 'due';
      this.st.again = { i: live.i, follow: true, sec: 2 };
    }
  }

  private settle(right: boolean, text: string): void {
    const live = this.st.live!;
    const call = this.calls[live.i];
    const c = this.st.calls[live.i];
    c.first ??= right ? 'right' : 'wrong';
    if (right || !call.again) c.over = true;
    else this.st.again = { i: live.i, follow: false, sec: 2 };
    this.say(text);
  }

  private say(text: string): void {
    Object.assign(this.st.live!, { phase: 'said', text, sec: COACH2.saidSec });
  }

  /** The recording that belongs to what is on the line; the driver's own words have none. */
  get voice(): string | null {
    const live = this.st.live;
    if (!live || live.phase === 'ringing') return null;
    if (live.phase === 'said') return VOICE_OF.get(live.text) ?? null;
    return this.calls[live.i].id + (live.follow ? '_follow' : '');
  }

  get ringing(): boolean {
    return this.st.live?.phase === 'ringing';
  }

  intercom(ctx: RulesContext): IntercomView | null {
    const s = this.st;
    const live = s.live;
    if (live) {
      const call = this.calls[live.i];
      const { coach } = call;
      const says = live.follow ? call.follow!.says : call.says;
      const words = { native: says.native, text: `“${says.english}”` };
      switch (live.phase) {
        case 'ringing':
          return { state: 'Ringing', coach, tone: 'ring', head: `Coach ${coach} is calling`, options: [{ key: 'T', label: 'Answer', main: true }] };
        case 'line':
          return { state: 'On the line', coach, tone: 'line', ...words, options: REPLIES.map((r, i) => ({ key: String(i + 1) as CallKey, label: r.label, hint: r.hint })) };
        case 'relay':
          return {
            state: 'Relay', coach, tone: 'line', small: live.follow ? words.text : `“${call.short}”`,
            stations: this.ahead(ctx).map((st, i) => ({ name: st.name, in: `in ${inTime(this.eta.to(ctx, ctx.targetIdx + i))}`, on: i === live.pick })),
            options: HELPS.map((h, i) => ({ key: String(i + 1) as CallKey, label: h.label, hint: h.hint })),
          };
        case 'said': {
          const help = s.calls[live.i].help;
          return { state: 'On the line', coach, tone: 'line', text: live.text, ...(help && !live.follow ? this.gauges(ctx, help, call) : {}) };
        }
      }
    }
    const at = ctx.stations[ctx.targetIdx];
    if (ctx.called && ctx.sim.doorsOpen) {
      const here = this.teamsAt(at.code);
      // One after another, and the last one stays
      const t = here.find((x) => !x.served) ?? here[here.length - 1];
      if (!t) return null;
      const [call, c] = [this.calls[t.call], s.calls[t.call]];
      const rows: IntercomView['rows'] = [{ label: 'Right reply', value: `+${this.replyPts(t.call)}`, good: c.first === 'right' }];
      if (c.help) rows.push({ label: 'Ready when the doors opened', value: `+${c.helpPts ?? 0}`, good: !!c.helpPts });
      return {
        state: at.name, coach: call.coach, tone: c.served ? 'done' : 'line',
        text: t.left > 0 ? `${this.teamName(t)} is still on the way: ${Math.ceil(t.left)} s.` : c.served ? call.served : call.serving,
        small: t.left > 0 ? undefined : `“${call.short}”`,
        rows: t.left > 0 ? undefined : rows,
      };
    }
    const k = s.calls.findIndex((c) => c.help && !c.served);
    if (k < 0) return null;
    const help = s.calls[k].help!;
    return {
      state: ctx.stations.find((st) => st.code === help.at)!.name, coach: this.calls[k].coach, tone: 'line', small: `“${this.calls[k].short}”`,
      ...this.gauges(ctx, help, this.calls[k]),
    };
  }

  private gauges(ctx: RulesContext, help: { at: string; left: number }, call: Call): Pick<IntercomView, 'gauges' | 'note'> {
    const there = this.eta.to(ctx, ctx.stations.findIndex((st) => st.code === help.at));
    return {
      gauges: [
        { label: 'They are ready in', value: help.left > 0 ? inTime(help.left) : 'Ready', k: 1 - help.left / COACH2.helpSec },
        { label: 'You are there in', value: inTime(there), k: 1 - Math.min(1, there / Math.max(COACH2.helpSec, 60)) },
      ],
      note: call.meanwhile,
    };
  }

  // ---- what is shown, and the score ------------------------------------------------------------------

  private replyPts(k: number): number {
    const c = this.st.calls[k];
    return c.first !== 'right' ? 0 : COACH2.replyPts - (c.followed === 'missed' ? COACH2.followPts : 0);
  }

  score(): { replies: number; help: number; stops: number; smooth: number; total: number } {
    const s = this.st;
    const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);
    const replies = sum(s.calls.map((_, k) => this.replyPts(k)));
    const help = sum(s.calls.map((c) => c.helpPts ?? 0));
    const stops = Math.round((sum(s.off.map((m) => (m === null ? 0 : stopPoints(m)))) / (25 * s.off.length)) * COACH2.stopPts);
    const smooth = Math.round(Math.max(0, COACH2.smoothPts - s.rough));
    return { replies, help, stops, smooth, total: replies + help + stops + smooth };
  }

  hud(ctx: RulesContext): ChallengeHudState {
    const s = this.st;
    const heard = s.calls.filter((c) => c.first !== null).length;
    const now = heard + (s.live && s.calls[s.live.i].first === null ? 1 : 0);
    const rows: ChallengeHudState['rows'] = [
      { label: 'Calls', value: `${now} of ${s.calls.length}` },
      { label: 'Right replies', value: String(s.calls.filter((c) => c.first === 'right').length) },
      { label: 'Help ready in time', value: String(s.calls.filter((c) => c.helpPts).length) },
    ];
    const moving = !ctx.called && s.t !== null;
    const there = moving ? this.eta.to(ctx, ctx.targetIdx) : 0;
    const open = s.live && s.live.phase !== 'said' ? this.calls[s.live.i] : null;
    const asked = s.live && s.live.phase !== 'ringing' && !s.live.follow && open?.right === 'relay';
    const going = s.calls.find((c) => c.help && !c.served);
    const late = going && ctx.stations[ctx.targetIdx].code === going.help!.at && going.help!.left > there;
    if (moving) rows.push({ label: 'Next platform in', value: inTime(there), tone: asked ? (there > COACH2.helpSec ? 'warn' : 'bad') : going ? (late ? 'warn' : 'good') : undefined });
    let note: string | undefined;
    if (ctx.targetIdx === 0) note = 'Press E to shut the doors.';
    else if (ctx.called) note = this.holdDoors(ctx) ? undefined : 'Everyone is in. Press E.';
    else if (s.live?.phase === 'ringing') note = 'Keep driving. The caller waits.';
    else if (asked) note = `Help needs ${COACH2.helpSec} s to get ready.`;
    else if (going && moving) note = late ? 'You will be there before them.' : 'They will be there before you.';
    return { rows, note };
  }

  result(): ChallengeResult {
    const s = this.st;
    const p = this.score();
    const { bronze, silver, gold } = COACH2.medals;
    const medal = p.total >= gold ? 'gold' : p.total >= silver ? 'silver' : p.total >= bronze ? 'bronze' : null;
    const needed = this.calls.filter((c) => c.help).length;
    const most = this.calls.reduce((a, c) => a + (c.at ? Math.max(...Object.values(c.at)) : 0), 0);
    const details = [
      `Right replies, ${s.calls.filter((c) => c.first === 'right').length} of ${s.calls.length}: ${p.replies} of ${s.calls.length * COACH2.replyPts}`,
      `Help ready in time, ${s.calls.filter((c) => c.helpPts).length} of ${needed}: ${p.help} of ${most}`,
      `Stops near the board: ${p.stops} of ${COACH2.stopPts}`,
      `Smooth driving: ${p.smooth} of ${COACH2.smoothPts}`,
    ];
    const lost: Array<[number, string]> = [
      [s.calls.length * COACH2.replyPts - p.replies, 'Listen to the end before you reply. The first reply is the one that counts.'],
      [most - p.help, `Help needs ${COACH2.helpSec} seconds. Ask for it first, and drive after.`],
      [COACH2.stopPts - p.stops, 'Begin to brake before you pick up. A caller can wait, a platform cannot.'],
      [COACH2.smoothPts - p.smooth, 'With someone ill aboard, B2 and P2 are enough.'],
    ];
    const tip = medal === 'gold' ? 'The man from coach 2 is sitting up. He asked who was driving.' : lost.reduce((a, b) => (b[0] > a[0] ? b : a))[1];
    return { medal, figure: String(p.total), caption: 'of 100', details, tip, score: p.total };
  }

  save(): unknown {
    return copy(this.st);
  }

  load(state: unknown): void {
    this.st = copy(state as State);
  }
}
