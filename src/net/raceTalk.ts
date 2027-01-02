// SPDX-License-Identifier: GPL-3.0-or-later
//
// What two games and the race room say to each other. Used by the game and by the server.
// Nobody signs in: a player is a seat in a room, and a random number that lasts as long as the tab.

/** Whether friends can race each other. While this is off the game offers no rooms, and the server opens none. */
export const MULTIPLAYER_OPEN: boolean = false;

/** No letters that are mistaken for one another when read out. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 5;
/** The longest message a room takes. */
export const MAX_BYTES = 200;
/** Seconds from both players being ready to the green light: time to put the trains in place, and the start signal. */
export const LEAD_SEC = 6;

export type Seat = 0 | 1;

/** Where a train is: race time s, place m, speed m/s, change of speed m/s², and the flags of a ghost. */
export interface TrainAt {
  k: 'at';
  t: number;
  s: number;
  v: number;
  a: number;
  f: number;
}

export type FromPlayer =
  | { k: 'ping'; c: number }
  | { k: 'ready'; on: boolean }
  | TrainAt
  /** Over the line; the time in tenths of a second, as the result shows it. */
  | { k: 'done'; tenths: number };

export interface PlayerSeen {
  /** Which of the game's trains, by its place in the list. */
  train: number;
  here: boolean;
  ready: boolean;
  tenths: number | null;
}

export type Refusal = 'full' | 'nobody' | 'taken' | 'busy';

export type FromRoom =
  | { k: 'pong'; c: number; s: number }
  /** Sent to each player whenever anything in the room changes. `green` is the server's clock, ms. */
  | { k: 'room'; seat: Seat; players: [PlayerSeen | null, PlayerSeen | null]; green: number | null }
  | TrainAt
  | { k: 'no'; why: Refusal };

export function makeCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += LETTERS[Math.floor(random() * LETTERS.length)];
  return code;
}

/** A code as someone may type it, or null. */
export function readCode(text: string | null | undefined): string | null {
  const code = (text ?? '').toUpperCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => LETTERS.includes(c)) ? code : null;
}

const within = (x: unknown, from: number, to: number): x is number => typeof x === 'number' && x >= from && x <= to;

/** A message from a player, or null when it is not one: the room passes on nothing else. */
export function readFromPlayer(text: unknown): FromPlayer | null {
  if (typeof text !== 'string' || text.length > MAX_BYTES) return null;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  switch (m.k) {
    case 'ping':
      return within(m.c, 0, 1e15) ? { k: 'ping', c: m.c } : null;
    case 'ready':
      return typeof m.on === 'boolean' ? { k: 'ready', on: m.on } : null;
    case 'done':
      return within(m.tenths, 0, 1e6) ? { k: 'done', tenths: Math.round(m.tenths) } : null;
    case 'at':
      return within(m.t, -60, 1e5) && within(m.s, 0, 1e5) && within(m.v, -30, 30) && within(m.a, -5, 5) && within(m.f, 0, 255)
        ? { k: 'at', t: m.t, s: m.s, v: m.v, a: m.a, f: m.f }
        : null;
    default:
      return null;
  }
}
