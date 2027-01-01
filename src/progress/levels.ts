// SPDX-License-Identifier: GPL-3.0-or-later
//
// The five levels: what each one opens, how many points it takes, and its three easy goals.
import type { ChallengeId } from '../challenges/types';
import type { StationScore } from '../types';
import type { TripPick } from '../sim/tripPick';
import { YARD_STATION_CODE } from '../sim/yardRoute';

export interface Level {
  n: number;
  /** Points at which it opens. */
  points: number;
  phase: 1 | 2 | 3;
  /** What it opens, as in "438 more opens …". */
  opens: string;
  /** Card title on the levels page, and the line under it. */
  name: string;
  about: string;
  challenges: ChallengeId[];
  /** What else there is to do, where a level brings more than challenges. */
  extra?: string;
  picture: string;
  /** The popup that announces it. */
  news: { title: string; text: string; go: string };
  /** Trips offered on the home screen while this is the highest level. The first one is the new route. */
  routes: TripPick[];
}

export const LEVELS: readonly Level[] = [
  {
    n: 1, points: 0, phase: 1, opens: 'Aluva to Edappally', name: 'Aluva to Edappally', about: '9 stations',
    challenges: ['diwali'], picture: '/onboarding/edappally.webp',
    news: { title: 'Aluva to Edappally is open', text: '9 stations, both ways.', go: 'Drive it' },
    routes: [{ from: 'ALVA', to: 'MUTT' }, { from: 'MUTT', to: 'EDAP' }, { from: 'ALVA', to: 'EDAP' }],
  },
  {
    n: 2, points: 600, phase: 1, opens: 'Edappally to Vyttila', name: 'Edappally to Vyttila', about: '11 more stations',
    challenges: ['boat', 'tea'], picture: '/challenges/boat.webp',
    news: { title: 'Edappally to Vyttila is open', text: '11 more stations, and the first real curves. Watch the speed limits.', go: 'Drive the new route' },
    routes: [{ from: 'EDAP', to: 'VYTL' }, { from: 'EDAP', to: 'JLSD' }, { from: 'JLSD', to: 'VYTL' }],
  },
  {
    n: 3, points: 1800, phase: 1, opens: 'Vyttila to Thrippunithura', name: 'Vyttila to Thrippunithura', about: 'The whole Blue Line',
    challenges: ['firsttrain', 'nopower'], picture: '/challenges/firsttrain.webp',
    news: { title: 'Vyttila to Thrippunithura is open', text: 'The whole Blue Line is yours now, all 25 stations.', go: 'Drive the new route' },
    routes: [{ from: 'VYTL', to: 'TRPT' }, { from: 'EDAP', to: 'TRPT' }, { from: 'ALVA', to: 'TRPT' }],
  },
  {
    n: 4, points: 3000, phase: 2, opens: 'the Pink Line', name: 'Pink Line and Muttom Yard', about: 'JLN Stadium to Infopark',
    challenges: ['coach2', 'edavapathi', 'greymorning'], extra: 'New yard runs', picture: '/onboarding/pink.webp',
    news: { title: 'The Pink Line is open', text: 'JLN Stadium to Infopark. The real line is still being built, so details may differ.', go: 'Drive the Pink Line' },
    routes: [{ from: 'JLSD', to: 'INFO' }, { from: 'MUTT', to: YARD_STATION_CODE }, { from: 'ALVA', to: 'TRPT' }],
  },
  {
    n: 5, points: 4500, phase: 3, opens: 'the Airport Line', name: 'Airport Line', about: 'Aluva to the airport',
    challenges: ['rescue', 'corridor'], picture: '/onboarding/airport.webp',
    news: { title: 'The Airport Line is open', text: 'Aluva to the airport. This line is only a proposal so far, so details may differ.', go: 'Drive to the airport' },
    routes: [{ from: 'ALVA', to: 'AIRP' }, { from: 'ALVA', to: 'TRPT' }, { from: 'JLSD', to: 'INFO' }],
  },
];

export const TOP_LEVEL = LEVELS.length;
export const levelInfo = (n: number): Level => LEVELS[Math.max(1, Math.min(TOP_LEVEL, n)) - 1];

/** The level that so many points have reached. */
export const levelAt = (points: number): number => LEVELS.filter((l) => points >= l.points).length;

/** The level that opens a challenge. One that no level names comes with the last. */
export const challengeLevel = (id: ChallengeId): number => LEVELS.find((l) => l.challenges.includes(id))?.n ?? TOP_LEVEL;

/** Tells the level of every station. The Blue Line opens in three parts, the other lines whole. */
export function createStationLevels(blue: readonly string[], pink: readonly string[], air: readonly string[]) {
  const [edappally, vyttila] = ['EDAP', 'VYTL'].map((c) => blue.indexOf(c));
  const byCode = new Map<string, number>([[YARD_STATION_CODE, 4]]);
  blue.forEach((c, i) => byCode.set(c, i <= edappally ? 1 : i <= vyttila ? 2 : 3));
  pink.forEach((c) => byCode.set(c, 4));
  air.forEach((c) => byCode.set(c, 5));
  return (code: string): number => byCode.get(code) ?? TOP_LEVEL;
}

export type StationLevels = ReturnType<typeof createStationLevels>;

/** One finished trip, as the goals see it. */
export interface TripRecord {
  stops: readonly StationScore[];
  /** Stops made while the autopilot drove do not count. */
  autoStops: ReadonlySet<string>;
  /** Times the train braked itself. */
  interventions: number;
  rain: boolean;
  night: boolean;
}

export interface Goal {
  id: string;
  level: number;
  text: string;
  /** How the result screen names it once done. */
  done: string;
  /** How often it must be met, over any number of trips. */
  times: number;
  /** How often a trip met it. */
  met: (t: TripRecord) => number;
}

export const onTime = (s: StationScore): boolean => !s.missed && Math.abs(s.scheduleDeltaSec) <= 12;
const own = (t: TripRecord): StationScore[] => t.stops.filter((s) => !s.missed && !t.autoStops.has(s.stationCode));
const within = (m: number) => (t: TripRecord): number => own(t).filter((s) => Math.abs(s.stopErrorM) <= m).length;
const points = (n: number) => (t: TripRecord): number => own(t).filter((s) => s.totalPts >= n).length;
const reached = (code: string) => (t: TripRecord): number => (own(t).some((s) => s.stationCode === code) ? 1 : 0);
/** A whole trip that the player drove, stopping at every station. */
const whole = (t: TripRecord): boolean => t.stops.length > 0 && own(t).length === t.stops.length;

export const GOALS: readonly Goal[] = [
  { id: 'within2', level: 1, text: 'Stop within 2 m of the board', done: 'a stop within 2 m', times: 1, met: within(2) },
  { id: 'ontime3', level: 1, text: 'Be on time at 3 stations', done: 'on time at 3 stations', times: 3, met: (t) => own(t).filter(onTime).length },
  { id: 'nobrake', level: 1, text: 'Never let the train brake itself', done: 'the train never braked itself', times: 1, met: (t) => (whole(t) && t.stops.length >= 2 && t.interventions === 0 ? 1 : 0) },
  { id: 'within1', level: 2, text: 'Stop within 1 m, 3 times', done: '3 stops within 1 m', times: 3, met: within(1) },
  { id: 'rain', level: 2, text: 'Finish a trip in the rain', done: 'a trip in the rain', times: 1, met: (t) => (t.rain && whole(t) ? 1 : 0) },
  { id: 'score85', level: 2, text: 'Score 85 at 3 stations', done: '85 points at 3 stations', times: 3, met: points(85) },
  { id: 'terminal', level: 3, text: 'Reach Thrippunithura', done: 'you reached Thrippunithura', times: 1, met: reached('TRPT') },
  { id: 'night', level: 3, text: 'Finish a trip at night', done: 'a trip at night', times: 1, met: (t) => (t.night && whole(t) ? 1 : 0) },
  { id: 'ontime10', level: 3, text: 'Be on time at 10 stations', done: 'on time at 10 stations', times: 10, met: (t) => own(t).filter(onTime).length },
  { id: 'infopark', level: 4, text: 'Reach Infopark', done: 'you reached Infopark', times: 1, met: reached('INFO') },
  { id: 'yard', level: 4, text: 'Bring a train into Muttom Yard', done: 'a train into the yard', times: 1, met: reached(YARD_STATION_CODE) },
  { id: 'score95', level: 4, text: 'Score 95 at 3 stations', done: '95 points at 3 stations', times: 3, met: points(95) },
  { id: 'airport', level: 5, text: 'Reach the airport', done: 'you reached the airport', times: 1, met: reached('AIRP') },
  { id: 'halfmetre', level: 5, text: 'Stop within half a metre, 5 times', done: '5 stops within half a metre', times: 5, met: within(0.5) },
  { id: 'ontime25', level: 5, text: 'Be on time at 25 stations', done: 'on time at 25 stations', times: 25, met: (t) => own(t).filter(onTime).length },
];
export const GOAL_POINTS = 50;
