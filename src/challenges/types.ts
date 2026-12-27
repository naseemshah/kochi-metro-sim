// SPDX-License-Identifier: GPL-3.0-or-later
//
// What a challenge is made of. The rules are plain functions of the train's state, so they can be
// tested without any 3D.
import type { PhysicsState } from '../sim/physics';
import type { StationData, WeatherMode } from '../types';

export type ChallengeId =
  | 'boat' | 'tea' | 'diwali' | 'nopower' | 'edavapathi' | 'firsttrain' | 'flood' | 'corridor' | 'nightshift' | 'rescue';
export type ChallengeGroup = 'easy' | 'medium' | 'hard';
export type Medal = 'bronze' | 'silver' | 'gold';
export const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];

/** A place beside the line: metres along the forward Blue Line, to the right of it, and up. */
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
  /** Something in the world to set going. */
  cue?: 'ferry-leaves';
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
  /** First and last station, by code, for the small line map. */
  stretch: [string, string];
  /** What each medal needs; null where there are none to win. */
  medals: Record<Medal, string> | null;
  sources?: number[];
  /** Filled in once the challenge can be played. */
  play?: ChallengePlay;
}

export interface ChallengePlay {
  story: StoryShot[];
  briefing: { goal: string; rules: string[]; keys?: Array<[key: string, does: string]> };
  setup: RunSetup;
  createRules: () => ChallengeRules;
  /** The scene after the run, before the result. */
  outro?: (r: ChallengeResult) => StoryShot[];
}

export interface RunSetup {
  from: string;
  to: string;
  /** On the track towards Aluva. */
  north: boolean;
  weather: WeatherMode;
  /** The run begins at the platform with the doors open. */
  doorsOpen: boolean;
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
  rows: Array<{ label: string; value: string; tone?: 'good' | 'warn' | 'bad' }>;
  note?: string;
}

export interface RulesContext {
  sim: Readonly<PhysicsState>;
  stations: readonly StationData[];
  targetIdx: number;
  /** The train has been stopped and recorded at the station it stands at. */
  called: boolean;
}

export type RulesStatus = 'running' | 'done' | { failed: string; tip: string };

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
  /** Leaves out the leg from the last checkpoint, at a price. */
  pass?(): void;
  hud(ctx: RulesContext): ChallengeHudState;
  result(): ChallengeResult;
  save(): unknown;
  load(state: unknown): void;
}

export const clock = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
