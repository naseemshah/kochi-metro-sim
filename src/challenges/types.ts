// SPDX-License-Identifier: GPL-3.0-or-later
//
// What a challenge is made of. The rules are plain functions of the train's state, so they can be
// tested without any 3D.
import type { BrakeShare } from '../sim/cbtc';
import type { PhysicsState } from '../sim/physics';
import type { RescueTrack } from '../sim/rescueTrack';
import type { TrackSpline } from '../sim/spline';
import type { StartedTrip, Trip } from '../sim/trips';
import type { Sky } from '../sim/weather';
import type { Notch, StationData, WeatherMode } from '../types';
import type { GhostBook } from './ghost';

export type ChallengeId =
  | 'boat' | 'tea' | 'diwali' | 'nopower' | 'edavapathi' | 'firsttrain' | 'flood' | 'corridor' | 'nightshift' | 'rescue' | 'race' | 'coach2' | 'greymorning';
export type ChallengeGroup = 'easy' | 'medium' | 'hard';
export type Medal = 'bronze' | 'silver' | 'gold';
export const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];

/** A place beside the line: metres along the surveyed track of the Blue Line, to the right of it seen from Aluva, and up.
 *  In a shot on the Pink Line it is measured along the track of the train instead, in the direction it runs. */
export type Spot = [s: number, right: number, up: number];

/** One slow camera move with a line or two of text. */
export interface StoryShot {
  lines: string[];
  weather: WeatherMode;
  /** Where the train stands, on the forward Blue Line. */
  trainS: number;
  from: Spot;
  to: Spot;
  look: Spot;
  /** Where the view ends up looking, if it turns. */
  lookTo?: Spot;
  sec: number;
  /** Seen from the driver's seat; the places above are then not used. */
  cab?: boolean;
  /** The camera is inside a coach, near its riders; its places are then measured from the track the train is on. */
  aboard?: boolean;
  /** Something in the world to set going. */
  cue?: 'lights-out' | 'dark-station' | 'ferry-leaves' | 'tea-stall' | 'tea-glass' | 'lamp-balcony' | 'heart-box';
  /** The train runs past at this speed, m/s, in place of standing there. */
  trainMs?: number;
  /** The train is on the return line, on the Pink Line, or on one of the rescue's two tracks, instead; `trainS` is then a place on it. */
  on?: 'return' | 'pink' | 'pinkReturn' | 'rescueOut' | 'rescueTow';
  /** Optional dawn sight distance in metres for pre-dawn story shots. */
  sightM?: number;
  /** A sky in place of the one that goes with the weather. */
  sky?: SkyState;
}

/** What really happened, for a challenge that tells of something real. */
export interface TrueStory {
  words: string[];
  /** `source` is its number in the list of sources. */
  facts: Array<{ text: string; source: number }>;
  /** The view behind it. */
  shot: StoryShot;
}

/** What the rules of a challenge may need of the world. */
export interface ChallengeWorld {
  /** Tracks made for the challenge alone. */
  rescue: RescueTrack;
  /** The trip between two stations of the Blue Line, by code. */
  trip: (from: string, to: string, nonStop?: boolean) => Trip;
  /** The Blue Line towards Thrippunithura, and the stations of the race on it. */
  blue: TrackSpline;
  stations: StationData[];
  /** Drives kept to race against. */
  ghosts: GhostBook;
}

/** The sky over a run that brings its own weather: monsoon cloud, with or without rain. */
export type SkyState = Sky;

/** What is wrong with the train or the rail. */
export interface TrainTrouble {
  /** The supply is gone: no motors, and hills are felt in full. */
  dead?: boolean;
  /** The most the rail will take, m/s². The weather's own effect on the brakes is then left out. */
  grip?: number;
  /** The part of its usual braking that the automatic protection counts on, also by place. */
  atpShare?: BrakeShare;
  /** A lever position the driver cannot change. */
  notch?: Notch;
}

/** Where a part of a run begins, when it is not at a stop of an ordinary trip. */
export interface PartStart extends StartedTrip {
  /** Control sets the route first, with the signal at red. */
  waits?: boolean;
  /** The train is already running. */
  speedMs?: number;
}

export interface ChallengeInfo {
  id: ChallengeId;
  name: string;
  group: ChallengeGroup;
  /** What you do, in one line. */
  line: string;
  place: string;
  minutes: string;
  skill: string;
  hard: [string, string, string];
  /** Two lines of the story, for the page. */
  tale: string;
  /** First and last station of one line, by code, for the small line map. */
  stretch: [string, string];
  /** What each medal needs; null where there are none to win. */
  medals: Record<Medal, string> | null;
  sources?: number[];
  /** Filled in once the challenge can be played. */
  play?: ChallengePlay;
  /** It can also be raced against a friend. */
  friend?: boolean;
  /** Finished, but closed for now: shown in grey, and cannot be started. */
  unavailable?: boolean;
}

export interface ChallengePlay {
  story: StoryShot[];
  briefing: { goal: string; rules: string[]; keys?: Array<[key: string, does: string]> };
  /** Left out when the rules bring their own trips; the run is then by day. */
  setup?: RunSetup;
  createRules: (world: ChallengeWorld) => ChallengeRules;
  /** For a run in parts: where each one starts again, as in "from the yard". */
  parts?: string[];
  /** Time plays no role in the result, so the card after a failure does not speak of it. */
  untimed?: boolean;
  /** Scenes between parts, by name. */
  scenes?: Record<string, StoryShot[]>;
  /** The scene after the run, before the result. */
  outro?: (r: ChallengeResult) => StoryShot[];
  /** Shown after the run in place of a scene, whatever the result. */
  trueStory?: TrueStory;
}

export interface RunSetup {
  from: string;
  to: string;
  /** On the track towards Aluva. */
  north: boolean;
  weather: WeatherMode;
  /** The run begins at the platform with the doors open. */
  doorsOpen: boolean;
  /** Skip intermediate stops on the route. */
  nonStop?: boolean;
  /** Run without passengers or platform boarding. */
  empty?: boolean;
  /** No other metro trains run, not even in the story. */
  alone?: boolean;
  /** Seen from the driver's seat all the way. */
  cabOnly?: boolean;
  /** The driver has the train from the start, and keeps to this speed. The player may take over. */
  autoKmh?: number;
  /** Scale dry service braking (e.g. damp rail); defaults to 1. */
  brakeFactor?: number;
  /** The line is shut for the night: nobody stands on the platforms. */
  closed?: boolean;
  /** The automatic protection is switched off: nothing holds the train to a speed. */
  unprotected?: boolean;
  /** The protection still shows its speed and warns, but never brakes the train: that is left to the player. */
  noAutoBrake?: boolean;
}

/** What the rules do to the train itself. */
export interface DriveEffects {
  tractionShare: number;
  brakeFactor: number;
  dragMs2: number;
  /** The train may not set off yet. */
  hold: boolean;
  /** The train puts on its own emergency brake. */
  stop: boolean;
}

export interface ChallengeResult {
  medal: Medal | null;
  /** The main figure, shown large, and what it counts. */
  figure: string;
  caption: string;
  details: string[];
  tip: string;
  /** Higher is better; used to keep the best run. */
  score: number;
}

export interface ChallengeHudState {
  /**
   * A `bar` from 0 to 1 draws the row as a gauge. One with a `fill` is drawn under the figure instead,
   * with a mark on it if there is one.
   */
  rows: Array<{ label: string; value: string; tone?: 'good' | 'warn' | 'bad'; bar?: number | { fill: number; mark?: number } }>;
  /** The line ahead, drawn as a strip under the rows. */
  strip?: { spanM: number; marks: StripMark[] };
  note?: string;
  /** A second, smaller card on the left: people to look after. Too much for a phone. */
  aside?: { title: string; items: Array<{ name: string; line: string; tone?: 'warn' | 'bad' }> };
}

/** Something on the line ahead: metres from the cab to where it begins and ends. */
export interface StripMark {
  kind: 'turn' | 'wet' | 'work' | 'horn' | 'stop';
  from: number;
  to: number;
  /** Its limit, where it has one. */
  text?: string;
}

/** The keys of the intercom: T, and the numbers of the replies. */
export type CallKey = 'T' | '1' | '2' | '3' | '4';

/** What the intercom shows. */
export interface IntercomView {
  /** What it is doing, in a word or two. */
  state: string;
  coach: 1 | 2 | 3;
  tone: 'ring' | 'line' | 'done';
  head?: string;
  /** The words in the caller's own language. */
  native?: { lang: string; text: string };
  text?: string;
  small?: string;
  /** Where help can be sent. `on` is the one picked. */
  stations?: Array<{ name: string; in: string; on: boolean }>;
  options?: Array<{ key: CallKey; label: string; hint?: string; main?: boolean }>;
  /** Bars that fill, `k` from 0 to 1. */
  gauges?: Array<{ label: string; value: string; k: number }>;
  rows?: Array<{ label: string; value: string; good: boolean }>;
  note?: string;
}

export interface RulesContext {
  sim: Readonly<PhysicsState>;
  stations: readonly StationData[];
  targetIdx: number;
  /** The train has been stopped and recorded at the station it stands at. */
  called: boolean;
  /** Standing at a red signal while the route is set. */
  waiting?: boolean;
  /** The key has not been turned yet. */
  switchedOff?: boolean;
  /** The automatic protection is braking the train. */
  protecting?: boolean;
  /** Radius of the curve at the cab in metres, negative where it turns left. */
  bendM?: number;
  /** The clock that the shake of the cab goes by, seconds. */
  cabSec?: number;
  /** The speed limit where the train is, km/h. */
  limitKmh?: number;
  /** What the cursor is on, for rules that ask the player to point at things. */
  pointedAt?: number | null;
}

export type RulesStatus =
  | 'running'
  | 'done'
  | { failed: string; tip: string }
  /** A part has begun, with the train still moving. */
  | { checkpoint: number }
  /** A scene, and then a part that begins elsewhere. */
  | { scene: string; then: number }
  /** Soft bump / reset: stop and reposition the train without ending the run. */
  | { resetS: number; message: string };

/** The rules of one run. All state lives in what `save` returns, so a checkpoint is a plain copy. */
export interface ChallengeRules {
  /** After every physics step. */
  step(ctx: RulesContext, dt: number): RulesStatus;
  /** The doors have shut and the train may leave: also where checkpoints are taken. */
  doorsShut?(ctx: RulesContext): void;
  /** Why the doors may not shut yet, or null. */
  holdDoors?(ctx: RulesContext): string | null;
  /** Seconds after which the doors shut by themselves. */
  dwellSec(ctx: RulesContext): number;
  boardingPct?(ctx: RulesContext): number | null;
  /** The station was run through without a stop. Nothing to fail when absent. */
  missed?(st: StationData): RulesStatus;
  /** Stations may be run through; the next one is then the target. */
  readonly runsThrough?: boolean;
  /** Before every physics step: wear and other changes to the train. */
  drive?(ctx: RulesContext): DriveEffects;
  /** For a run in parts: the trip and place a part begins with. */
  start?(part: number): PartStart;
  /** H or E was pressed. A text to show, '' for nothing to say, or null to let the key do its usual work. */
  key?(which: 'horn' | 'doors', ctx: RulesContext): string | null;
  /**
   * Who answers the horn: given once, when it is heard. With a distance in metres a guard whistles there.
   * Where this is present, the guards do not whistle by themselves as the train runs in.
   */
  answer?(): { text: string; whistleM?: number } | null;
  /** Place and day, in place of the weather in the corner. */
  /** The driver cannot tell where the next platform is, so no screen, map or announcement may give it away. */
  stopHidden?(ctx: RulesContext): boolean;
  place?(ctx: RulesContext): { title: string; sub: string };
  /** A key of the intercom was pressed. */
  press?(key: CallKey, ctx: RulesContext): void;
  /** A caller waits for the driver to pick up. */
  readonly ringing?: boolean;
  /** The recording of whoever speaks on the intercom, by its file name; null while nobody does. */
  readonly voice?: string | null;
  /** The intercom; null while nobody calls. */
  intercom?(ctx: RulesContext): IntercomView | null;
  /** The track with the limits of this run, which may change on the way. */
  spline?(): TrackSpline;
  /** Where the automatic protection wants the train to stop. */
  atpTargetS?(ctx: RulesContext, stationS: number): number;
  /** What is wrong with the train or the rail just now. */
  trouble?(ctx: RulesContext): TrainTrouble | null;
  /** The weather just now. The game moves towards it over some seconds. */
  sky?(ctx: RulesContext): SkyState;
  /** A second mark on the speedometer, km/h. */
  markKmh?(ctx: RulesContext): number | null;
  /** What to do next, for the line at the top; undefined leaves the usual warnings there. */
  hint?(ctx: RulesContext): string | undefined;
  /** Whether a signal shows green. Signals the rules say nothing about do. */
  signalClear?(id: string): boolean;
  /** Where the last checkpoint is, if not where its part begins. */
  checkpointName?(): string | null;
  /** Sight distance (m) for pre-dawn runs, or null when unrestricted. */
  sightM?(ctx: RulesContext): number | null;
  /** Leaves out the leg from the last checkpoint, at a price. */
  pass?(): void;
  /** Null for a run with nothing to show. */
  hud(ctx: RulesContext): ChallengeHudState | null;
  result(): ChallengeResult;
  save(): unknown;
  load(state: unknown): void;
}

export const clock = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
