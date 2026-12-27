// SPDX-License-Identifier: GPL-3.0-or-later
//
// The game's end of a race room: the connection, coming back after losing it, and the server's clock.
import type { FromPlayer, FromRoom, Refusal, TrainAt } from './raceTalk';

const PINGS = 8;
const RETRY_MS = [300, 1000, 2000, 4000, 4000, 4000, 4000];

/** Milliseconds to add to this computer's clock to get the server's: the quickest answer is the truest. */
export function clockOffset(pings: ReadonlyArray<{ sent: number; got: number; server: number }>): number {
  if (!pings.length) return 0;
  const best = pings.reduce((a, b) => (b.got - b.sent < a.got - a.sent ? b : a));
  return best.server - (best.sent + best.got) / 2;
}

export interface LinkEvents {
  room: (m: Extract<FromRoom, { k: 'room' }>) => void;
  train: (m: TrainAt) => void;
  refused: (why: Refusal) => void;
  /** The connection is lost for now, or back. */
  connected: (on: boolean) => void;
  /** It could not be made, or not again. */
  gaveUp: () => void;
}

/** A random number for this tab, which holds the player's seat. It says nothing about anyone. */
function tabId(): string {
  const make = (): string => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const kept = sessionStorage.getItem('kochi_metro_race_tab');
    if (kept) return kept;
    const id = make();
    sessionStorage.setItem('kochi_metro_race_tab', id);
    return id;
  } catch {
    return make();
  }
}

export class RaceLink {
  private ws: WebSocket | null = null;
  private readonly id = tabId();
  private pings: Array<{ sent: number; got: number; server: number }> = [];
  private tries = 0;
  private timer = 0;
  private closed = false;

  constructor(readonly code: string, private readonly as: 'host' | 'guest', private readonly train: number, private readonly on: LinkEvents) {
    this.connect();
  }

  /** Server time now, ms. */
  now(): number {
    return Date.now() + clockOffset(this.pings);
  }

  /** The clocks have been compared. */
  get timed(): boolean {
    return this.pings.length >= 3;
  }

  send(m: FromPlayer): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.timer);
    this.ws?.close(1000);
    this.ws = null;
  }

  private connect(): void {
    const q = new URLSearchParams({ as: this.as, id: this.id, train: String(this.train) });
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/race/${this.code}?${q}`);
    this.ws = ws;
    ws.onopen = () => {
      this.pings = [];
      this.on.connected(true);
      this.ping();
    };
    ws.onmessage = (e) => {
      let m: FromRoom;
      try {
        m = JSON.parse(String(e.data)) as FromRoom;
      } catch {
        return;
      }
      if (m.k === 'pong') {
        this.pings.push({ sent: m.c, got: Date.now(), server: m.s });
        if (this.pings.length < PINGS) window.setTimeout(() => this.ping(), 120);
      } else if (m.k === 'room') {
        this.tries = 0;
        this.on.room(m);
      } else if (m.k === 'at') this.on.train(m);
      else if (m.k === 'no') {
        this.close();
        this.on.refused(m.why);
      }
    };
    ws.onclose = (e) => {
      if (this.closed || this.ws !== ws) return;
      this.ws = null;
      this.on.connected(false);
      // Another tab took the seat, or the room is gone
      if (e.code >= 4000 || this.tries >= RETRY_MS.length) {
        this.close();
        this.on.gaveUp();
        return;
      }
      this.timer = window.setTimeout(() => this.connect(), RETRY_MS[this.tries++]);
    };
  }

  private ping(): void {
    this.send({ k: 'ping', c: Date.now() });
  }
}
