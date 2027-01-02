// SPDX-License-Identifier: GPL-3.0-or-later
//
// The game moved to another address, and a browser keeps what is saved by address. The old one sends it along
// behind the # of the link (worker/oldAddress.ts), and here it is taken in. Anyone can make such a link, so only
// what the game itself could have saved gets through, and the player is asked before any of theirs is replaced.
// Opening one again changes nothing: the better of the two stays.
import { GhostBook } from './challenges/ghost';
import { ChallengeStore, medalRank } from './challenges/store';
import { MEDALS, type ChallengeId } from './challenges/types';

export const CARRY_MARK = '#moved=';
/** Characters of a link's load. All that one player can save is well below it. */
export const CARRY_MAX = 256 * 1024;

const PROGRESS = 'kochi_metro_progress_v1';
const CHALLENGES = 'kochi_metro_challenges_v1';
const PREFS = 'kochi_metro_prefs_v1';
const GHOST = 'kochi_metro_ghost_v1';
const FACTS = 'kochi_metro_facts_v1';
const COOKIES = 'kochi_metro_cookies_v1';
const CAB_HINT = 'kochi_metro_cab_hint_v1';
/** Best scores, each with the trip's name or its two stations. */
const BEST = /^kochi_metro_best_pct_v1_[A-Za-z]{2,12}(_[A-Z]{2,6})?(_nonstop)?$/;

const MAX_POINTS = 10_000_000;
/** Twenty minutes of a race that takes five. */
const MAX_GHOST = 6000;
/** Nothing that could be read as HTML: the challenges page puts these words into its own. */
const PLAIN = /^[\w .,:%()/'’-]{0,60}$/;
/** A record, so that a new challenge cannot be forgotten here. */
const CHALLENGE_IDS = Object.keys({
  boat: 1, tea: 1, diwali: 1, nopower: 1, edavapathi: 1, firsttrain: 1, flood: 1, corridor: 1, nightshift: 1, rescue: 1, race: 1, coach2: 1, greymorning: 1,
} satisfies Record<ChallengeId, 1>) as ChallengeId[];

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
type Fields = Record<string, unknown>;
/** Asks the player whether what came may replace theirs, given the points of both. */
export type AskToReplace = (came: number, here: number) => boolean;

const fields = (v: unknown): Fields => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Fields) : {});
const oneOf = <T>(v: unknown, list: readonly T[]): T | undefined => list.find((x) => x === v);
const flag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const within = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && v >= min && v <= max ? v : undefined);
const words = (v: unknown, shape: RegExp, most: number): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && shape.test(x)))].slice(0, most) : [];
const counts = (v: unknown, names: RegExp, max: number): Record<string, number> =>
  Object.fromEntries(Object.entries(fields(v)).filter(([k, n]) => names.test(k) && within(n, 0, max) !== undefined).slice(0, 100).map(([k, n]) => [k, Math.floor(n as number)]));

function parsed(text: string | null | undefined): unknown {
  try {
    return JSON.parse(text || 'null');
  } catch {
    return null;
  }
}

function readProgress(text: string | undefined) {
  const p = fields(parsed(text));
  const points = within(p.points, 0, MAX_POINTS);
  if (points === undefined) return null;
  return {
    points: Math.floor(points),
    started: p.started === true,
    stops: words(p.stops, /^[A-Z]{2,6}$/, 200),
    goals: counts(p.goals, /^[a-z0-9]{1,20}$/, 1000),
    challenges: counts(p.challenges, new RegExp(`^(${CHALLENGE_IDS.join('|')})$`), 1000),
    announced: Math.floor(within(p.announced, 1, 100) ?? 1),
  };
}

function readPrefs(text: string | undefined): object | null {
  const p = fields(parsed(text));
  const g = fields(p.graphics);
  // JSON leaves out what is undefined, and the game then uses its own default
  const prefs = {
    weather: oneOf(p.weather, ['day', 'night', 'day-rain', 'night-rain']),
    paMode: oneOf(p.paMode, ['ml', 'ml_en', 'ml_en_hi', 'off']),
    muted: flag(p.muted),
    graphics: {
      quality: oneOf(g.quality, ['performance', 'balanced', 'ultra']),
      powerSaver: flag(g.powerSaver),
      maxFps: oneOf(g.maxFps, [30, 45, 60, 90, 120, 0]),
      detailPct: within(g.detailPct, 50, 150),
      shadows: flag(g.shadows),
      autoResolution: flag(g.autoResolution),
    },
  };
  return Object.keys(p).length ? prefs : null;
}

/** The better medal and the better run of each challenge, from either side, and whether any of the player's own gave way. */
function joinChallenges(text: string, here: string | null): { joined: string; replaces: boolean } {
  const came = fields(parsed(text));
  const ours = new ChallengeStore({ getItem: () => here, setItem: () => undefined });
  const all: Fields = { ...fields(parsed(here)) };
  let replaces = false;
  for (const id of CHALLENGE_IDS) {
    if (!Object.hasOwn(came, id)) continue;
    const c = fields(came[id]);
    const b = fields(c.best);
    const score = within(b.score, -1e9, 1e9);
    const plain = [b.figure, b.caption].every((t) => typeof t === 'string' && PLAIN.test(t));
    const best = score !== undefined && plain ? { figure: b.figure, caption: b.caption, score } : null;
    const medal = oneOf(c.medal, MEDALS) ?? null;
    const old = ours.get(id);
    const higher = medalRank(medal) > medalRank(old.medal);
    const further = !!best && (!old.best || best.score > old.best.score);
    replaces ||= (higher && !!old.medal) || (further && !!old.best);
    all[id] = {
      medal: higher ? medal : old.medal,
      best: further ? best : old.best,
      storySeen: old.storySeen || c.storySeen === true,
      seen: old.seen || c.seen === true,
    };
  }
  return { joined: JSON.stringify(all), replaces };
}

/** What came along, by the names it was saved under. Null if the link is damaged or too long. */
function unpack(load: string): Record<string, string> | null {
  if (!load || load.length > CARRY_MAX) return null;
  try {
    const bytes = Uint8Array.from(atob(load.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const all = fields(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    return Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return null;
  }
}

function takeIn(came: Record<string, string>, storage: Storage, ask: AskToReplace): void {
  // Nothing is saved before it is known whether the player has to be asked
  const changes = new Map<string, string>();
  let replaces = false;
  const put = (key: string, value: unknown): void => void changes.set(key, typeof value === 'string' ? value : JSON.stringify(value));

  const progress = readProgress(came[PROGRESS]);
  const ours = readProgress(storage.getItem(PROGRESS) ?? undefined) ?? { points: 0, started: false };
  // One or the other as a whole: the points belong to the stops and goals they were given for
  const further = !!progress && (progress.points > ours.points || (progress.points === ours.points && progress.started && !ours.started));
  if (further) {
    put(PROGRESS, progress);
    replaces = ours.points > 0;
  }

  // The game saves its settings whenever it starts, so having some here does not mean they were chosen
  const prefs = readPrefs(came[PREFS]);
  if (prefs && (further || storage.getItem(PREFS) === null)) put(PREFS, prefs);

  if (came[CHALLENGES]) {
    const { joined, replaces: some } = joinChallenges(came[CHALLENGES], storage.getItem(CHALLENGES));
    put(CHALLENGES, joined);
    replaces ||= some;
  }

  for (const [key, text] of Object.entries(came)) {
    const mine = Number(storage.getItem(key) || '0');
    if (!BEST.test(key) || !/^(\d{1,2}|100)$/.test(text) || Number(text) <= mine) continue;
    put(key, text);
    replaces ||= mine > 0;
  }

  const ghost = new GhostBook({ getItem: () => came[GHOST] ?? null, setItem: () => undefined }).best;
  if (ghost && ghost.totalSec > 0 && ghost.s.length <= MAX_GHOST) {
    const book = new GhostBook({ getItem: (key) => storage.getItem(key), setItem: put });
    const had = !!book.best;
    if (book.offer(ghost)) replaces ||= had;
  }

  const facts = words(parsed(came[FACTS]), /^[\w-]{1,30}$/, 100);
  if (facts.length && storage.getItem(FACTS) === null) put(FACTS, facts);
  if (came[CAB_HINT] === '1') put(CAB_HINT, '1');
  // Only a no. A yes could have been put into the link by someone else, so the player is asked once more.
  if (came[COOKIES] === 'no' && storage.getItem(COOKIES) === null) put(COOKIES, 'no');

  if (replaces && !ask(progress?.points ?? 0, ours.points)) return;
  changes.forEach((value, key) => storage.setItem(key, value));
}

/**
 * Takes in what a link brought. Returns what is to stay behind the # in the address bar, the code of a race room
 * or nothing, or null for a link that brought nothing and can stay as it is.
 */
export function carryIn(hash: string, storage: Storage | null, ask: AskToReplace = () => false): string | null {
  if (!hash.startsWith(CARRY_MARK)) return null;
  const [load, ...rest] = hash.slice(CARRY_MARK.length).split('&');
  const came = unpack(load);
  try {
    if (came && storage) takeIn(came, storage, ask);
  } catch {
    // Private windows may refuse to save, and a full one too. The old address still has everything.
  }
  const room = rest.find((part) => /^race=[\w-]{1,20}$/.test(part));
  return room ? `#${room}` : '';
}
