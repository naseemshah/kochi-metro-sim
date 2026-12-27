// SPDX-License-Identifier: GPL-3.0-or-later
//
// One race room: two seats, and nothing kept once both are empty. It knows no names and no
// addresses. Pure, so that it can be tested without a server.
import { LEAD_SEC, readFromPlayer, type FromRoom, type PlayerSeen, type Refusal, type Seat } from '../src/net/raceTalk';

interface Seated extends PlayerSeen {
  /** The random number of the player's tab, which gives the seat back after a lost connection. */
  id: string;
}

export interface RoomState {
  seats: [Seated | null, Seated | null];
  /** Server time of the green light, ms, while a race is on. */
  green: number | null;
}

export const emptyRoom = (): RoomState => ({ seats: [null, null], green: null });

/** Messages to send, each to one seat. */
export type Out = Array<{ to: Seat; text: string }>;

export class Room {
  constructor(readonly state: RoomState = emptyRoom()) {}

  /** Takes a seat, or says why not. A host opens a room; a guest needs one that is open. */
  join(id: string, as: 'host' | 'guest', train: number): Seat | Refusal {
    const { seats } = this.state;
    const mine = seats.findIndex((p) => p?.id === id);
    if (mine >= 0) {
      seats[mine]!.here = true;
      return mine as Seat;
    }
    const fresh: Seated = { id, train, here: true, ready: false, tenths: null };
    if (as === 'host') {
      if (seats[0] || seats[1]) return 'taken';
      seats[0] = fresh;
      return 0;
    }
    if (!seats[0]) return 'nobody';
    // Someone who left before the race began has given up the seat
    if (seats[1] && (seats[1].here || this.state.green !== null)) return 'full';
    seats[1] = fresh;
    return 1;
  }

  leave(seat: Seat): void {
    const p = this.state.seats[seat];
    if (!p) return;
    p.here = false;
    p.ready = false;
  }

  /** What the room looks like, for everyone who is here. */
  news(): Out {
    const { seats, green } = this.state;
    const seen = seats.map((p) => p && { train: p.train, here: p.here, ready: p.ready, tenths: p.tenths }) as [PlayerSeen | null, PlayerSeen | null];
    return ([0, 1] as Seat[]).filter((seat) => seats[seat]?.here).map((seat) => ({ to: seat, text: say({ k: 'room', seat, players: seen, green }) }));
  }

  /** `changed` is true when the state has to be kept. */
  message(seat: Seat, text: unknown, now: number): { out: Out; changed: boolean } {
    const m = readFromPlayer(text);
    const me = this.state.seats[seat];
    const nothing = { out: [], changed: false };
    if (!m || !me) return nothing;
    const other = (1 - seat) as Seat;
    switch (m.k) {
      case 'ping':
        return { out: [{ to: seat, text: say({ k: 'pong', c: m.c, s: now }) }], changed: false };
      case 'at':
        return this.state.green !== null && this.state.seats[other]?.here ? { out: [{ to: other, text: say(m) }], changed: false } : nothing;
      case 'done':
        if (this.state.green === null || me.tenths !== null || now < this.state.green) return nothing;
        me.tenths = m.tenths;
        return { out: this.news(), changed: true };
      case 'ready': {
        // From someone who is not over the line it means that they have given up
        const { seats } = this.state;
        me.ready = m.on;
        if (seats.every((p) => p?.here && p.ready)) {
          this.state.green = now + LEAD_SEC * 1000;
          for (const p of seats) Object.assign(p!, { ready: false, tenths: null });
        }
        return { out: this.news(), changed: true };
      }
    }
  }
}

export const say = (m: FromRoom): string => JSON.stringify(m);
