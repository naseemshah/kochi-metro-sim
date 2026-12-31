// SPDX-License-Identifier: GPL-3.0-or-later
//
// How far the player has come: points, the level they reach, goals, and the first drive. Kept in the browser.
import { medalRank } from '../challenges/store';
import type { ChallengeId, Medal } from '../challenges/types';
import type { StationScore } from '../types';
import type { TripPick } from '../sim/tripPick';
import { GOALS, GOAL_POINTS, challengeLevel, levelAt, levelInfo, TOP_LEVEL, type Goal, type Level, type StationLevels, type TripRecord } from './levels';

const KEY = 'kochi_metro_progress_v1';
/** Points for a medal; a better one later brings the difference. */
export const MEDAL_POINTS: Record<Medal, number> = { bronze: 300, silver: 450, gold: 600 };
/** Points for a ride that has no medals, once. */
export const RIDE_POINTS = 200;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

interface Saved {
  points: number;
  /** The first drive was finished, or left early. Either way it does not start by itself again. */
  started: boolean;
  /** Stations where the player has stopped before. */
  stops: string[];
  /** How often each goal has been met. */
  goals: Record<string, number>;
  /** Points already given for each challenge. */
  challenges: Partial<Record<ChallengeId, number>>;
  /** The highest level that has been announced. */
  announced: number;
}

export interface TripPoints {
  /** Points before the trip and what it brought, goals included. */
  before: number;
  earned: number;
  /** Some stops counted half, as they had been made before. */
  halved: boolean;
  goals: Goal[];
}

export interface GoalState {
  goal: Goal;
  met: number;
  done: boolean;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export class ProgressStore {
  private readonly saved: Saved;
  /** Opens everything, for looking round while developing. */
  private readonly all: boolean;

  constructor(
    private readonly levelOf: StationLevels,
    opts: { storage?: Storage | null; all?: boolean } = {}
  ) {
    this.storage = opts.storage !== undefined ? opts.storage : browserStorage();
    this.all = !!opts.all;
    let raw: Record<string, unknown> = {};
    try {
      raw = record(JSON.parse(this.storage?.getItem(KEY) || '{}'));
    } catch {
      // Unreadable: begin again
    }
    const counts = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(record(v)).map(([k, n]) => [k, count(n)]));
    this.saved = {
      points: count(raw.points),
      started: raw.started === true,
      stops: Array.isArray(raw.stops) ? raw.stops.filter((s): s is string => typeof s === 'string') : [],
      goals: counts(raw.goals),
      challenges: counts(raw.challenges),
      announced: Math.max(1, Math.min(TOP_LEVEL, count(raw.announced))),
    };
  }

  private readonly storage: Storage | null;

  get points(): number {
    return this.saved.points;
  }

  get level(): number {
    return this.all ? TOP_LEVEL : levelAt(this.saved.points);
  }

  /** The first drive is still to come. */
  get isNew(): boolean {
    return !this.saved.started && !this.all;
  }

  /** The level after this one, or null at the top. */
  get next(): Level | null {
    return this.level < TOP_LEVEL ? levelInfo(this.level + 1) : null;
  }

  /** How much of the way from this level to the next is done, 0 to 1. */
  share(points = this.saved.points): number {
    const next = this.next;
    if (!next) return 1;
    const from = levelInfo(this.level).points;
    return Math.max(0, Math.min(1, (points - from) / (next.points - from)));
  }

  stationLevel(code: string): number {
    return this.levelOf(code);
  }

  opensStation(code: string): boolean {
    return this.levelOf(code) <= this.level;
  }

  opensTrip(pick: TripPick): boolean {
    return this.opensStation(pick.from) && this.opensStation(pick.to);
  }

  opensChallenge(id: ChallengeId): boolean {
    return challengeLevel(id) <= this.level;
  }

  /** The three goals of the current level. */
  goals(): GoalState[] {
    return GOALS.filter((g) => g.level === this.level).map((goal) => {
      const met = Math.min(goal.times, this.saved.goals[goal.id] ?? 0);
      return { goal, met, done: met >= goal.times };
    });
  }

  /** The first drive is over. Its stops earn points, but the goals wait for the trips after it. */
  finishFirstDrive(stops: readonly StationScore[], autoStops: ReadonlySet<string> = new Set()): number {
    const { sum } = this.earn(stops, autoStops);
    this.saved.points += sum;
    this.saved.started = true;
    this.save();
    return sum;
  }

  leaveFirstDrive(): void {
    this.saved.started = true;
    this.save();
  }

  finishTrip(trip: TripRecord): TripPoints {
    const before = this.saved.points;
    const { sum, halved } = this.earn(trip.stops, trip.autoStops);
    const goals: Goal[] = [];
    for (const { goal, met, done } of this.goals()) {
      if (done) continue;
      const now = met + goal.met(trip);
      this.saved.goals[goal.id] = Math.min(goal.times, now);
      if (now >= goal.times) goals.push(goal);
    }
    const earned = sum + goals.length * GOAL_POINTS;
    this.saved.points += earned;
    this.save();
    return { before, earned, halved, goals };
  }

  /** Points for a challenge; `medal` is null where there are none to win. Returns what is new. */
  finishChallenge(id: ChallengeId, medal: Medal | null, hasMedals: boolean): number {
    const worth = hasMedals ? (medal && medalRank(medal) ? MEDAL_POINTS[medal] : 0) : RIDE_POINTS;
    const had = this.saved.challenges[id] ?? 0;
    if (worth <= had) return 0;
    this.saved.challenges[id] = worth;
    this.saved.points += worth - had;
    this.save();
    return worth - had;
  }

  /** Levels that were reached and not yet announced, lowest first. */
  news(): Level[] {
    const out: Level[] = [];
    if (this.all) return out;
    for (let n = this.saved.announced + 1; n <= this.level; n++) out.push(levelInfo(n));
    return out;
  }

  announce(level: number): void {
    if (level <= this.saved.announced) return;
    this.saved.announced = level;
    this.save();
  }

  private earn(stops: readonly StationScore[], autoStops: ReadonlySet<string>): { sum: number; halved: boolean } {
    let sum = 0;
    let halved = false;
    for (const s of stops) {
      if (s.missed || autoStops.has(s.stationCode)) continue;
      const again = this.saved.stops.includes(s.stationCode);
      sum += again ? Math.round(s.totalPts / 2) : s.totalPts;
      if (again) halved = true;
      else this.saved.stops.push(s.stationCode);
    }
    return { sum, halved };
  }

  private save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      // Private windows may refuse; it then lasts until the page closes
    }
  }
}

export function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
