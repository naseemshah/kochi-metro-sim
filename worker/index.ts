// SPDX-License-Identifier: GPL-3.0-or-later
//
// Serves the game's files, gives two players of a Night Race a room to talk in, and sends players on from the
// game's old address.
import { MULTIPLAYER_OPEN, readCode } from '../src/net/raceTalk';
import { fromOldAddress } from './oldAddress';
import { Room, emptyRoom, say, type Out, type RoomState } from './room';

// The few parts of the Workers runtime that are used here
interface RoomSocket extends WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
interface RoomContext {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(at: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
  acceptWebSocket(ws: WebSocket): void;
  getWebSockets(): RoomSocket[];
  blockConcurrencyWhile(run: () => Promise<void>): void;
}
declare const WebSocketPair: new () => { 0: WebSocket; 1: RoomSocket };
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  RACE_ROOM: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
}

/** An empty room is forgotten after this long, and any room after an hour with no change. */
const EMPTY_MS = 2 * 60_000;
const IDLE_MS = 60 * 60_000;
/** Messages a second from one player; a game sends about ten. */
const MAX_RATE = 40;

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/race/')) return fromOldAddress(url) ?? env.ASSETS.fetch(request);
    if (!MULTIPLAYER_OPEN) return new Response('Race rooms are closed for now.', { status: 503 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('A race room takes WebSockets only.', { status: 426 });
    // Only the game itself may use the rooms
    const from = request.headers.get('Origin');
    const origin = from && URL.canParse(from) ? new URL(from) : null;
    if (!origin || (origin.host !== url.host && !(LOCAL.has(origin.hostname) && LOCAL.has(url.hostname)))) return new Response('Not allowed.', { status: 403 });
    const code = readCode(url.pathname.slice('/race/'.length));
    if (!code) return new Response('No such room.', { status: 404 });
    return env.RACE_ROOM.get(env.RACE_ROOM.idFromName(code)).fetch(request);
  },
};

export class RaceRoom {
  private room = new Room();
  private readonly sent = new WeakMap<WebSocket, { second: number; count: number }>();

  constructor(private readonly ctx: RoomContext) {
    // The room may have been put to sleep between messages
    ctx.blockConcurrencyWhile(async () => {
      this.room = new Room((await ctx.storage.get<RoomState>('room')) ?? emptyRoom());
    });
  }

  async fetch(request: Request): Promise<Response> {
    const q = new URL(request.url).searchParams;
    const id = q.get('id') ?? '';
    const train = Number(q.get('train'));
    const pair = new WebSocketPair();
    const ws = pair[1];
    const ok = /^[a-z0-9]{16,40}$/.test(id) && Number.isInteger(train) && train >= 0 && train < 100;
    const seat = ok ? this.room.join(id, q.get('as') === 'host' ? 'host' : 'guest', train) : 'nobody';
    this.ctx.acceptWebSocket(ws);
    if (typeof seat !== 'number') {
      ws.send(say({ k: 'no', why: seat }));
      ws.close(4000, seat);
    } else {
      // The same player on a new connection: the old one is dead
      for (const old of this.socketsOf(seat)) {
        old.serializeAttachment(null);
        old.close(4001, 'replaced');
      }
      ws.serializeAttachment({ seat });
      await this.keep();
      this.send(this.room.news());
    }
    return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
  }

  async webSocketMessage(ws: RoomSocket, text: unknown): Promise<void> {
    const seat = seatOf(ws);
    if (seat === null) return;
    const now = Date.now();
    const second = Math.floor(now / 1000);
    const rate = this.sent.get(ws);
    const count = rate?.second === second ? rate.count + 1 : 1;
    this.sent.set(ws, { second, count });
    if (count > MAX_RATE) return ws.close(4002, 'too many messages');
    const { out, changed } = this.room.message(seat, text, now);
    if (changed) await this.keep();
    this.send(out);
  }

  async webSocketClose(ws: RoomSocket): Promise<void> {
    const seat = seatOf(ws);
    ws.serializeAttachment(null);
    if (seat === null) return;
    this.room.leave(seat);
    await this.keep();
    this.send(this.room.news());
  }

  async webSocketError(ws: RoomSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  /** Nothing is left behind when everyone has gone. */
  async alarm(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) ws.close(4003, 'room closed');
    this.room = new Room();
    await this.ctx.storage.deleteAll();
  }

  private async keep(): Promise<void> {
    await this.ctx.storage.put('room', this.room.state);
    await this.ctx.storage.setAlarm(Date.now() + (this.room.state.seats.some((p) => p?.here) ? IDLE_MS : EMPTY_MS));
  }

  private socketsOf(seat: number): RoomSocket[] {
    return this.ctx.getWebSockets().filter((ws) => seatOf(ws) === seat);
  }

  private send(out: Out): void {
    for (const { to, text } of out) {
      for (const ws of this.socketsOf(to)) {
        try {
          ws.send(text);
        } catch {
          // Closing; its own event tells the room
        }
      }
    }
  }
}

function seatOf(ws: RoomSocket): 0 | 1 | null {
  const at = ws.deserializeAttachment() as { seat: 0 | 1 } | null;
  return at ? at.seat : null;
}
