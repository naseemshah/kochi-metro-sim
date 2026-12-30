// SPDX-License-Identifier: GPL-3.0-or-later
//
// A Night Race against a friend. Each game drives its own train by the same clock, tells the other
// where it is ten times a second, and compares the two times at the end.
import { LiveRival } from '../net/liveRival';
import { RaceLink } from '../net/raceLink';
import { makeCode, readCode, type FromRoom, type PlayerSeen, type Refusal, type TrainAt } from '../net/raceTalk';
import type { PhysicsState } from '../sim/physics';
import { RaceLobby, type LobbyPlayer } from '../ui/raceLobby';
import { GHOST_CHECK, GHOST_SLIDING } from './ghost';
import { RACE, raceClock, type RaceRules } from './rules/race';

const SEND_SEC = 0.1;
const NOT_REACHED = 'The race room cannot be reached. Look at your connection, or try again in a while.';
const WHY: Record<Refusal, string> = {
  full: 'Two people are already racing in this room.',
  nobody: 'There is no open room with this code. Ask your friend for a new link.',
  taken: NOT_REACHED,
  busy: NOT_REACHED,
};

export interface FriendRaceHost {
  /** The names of the trains, and which one the player has. */
  trains: readonly string[];
  myTrain: () => number;
  rules: string[];
  startS: number;
  /** Says on the first screen that a code cannot be right. */
  wrongCode: (text: string) => void;
  /** The quiet view behind the cards. */
  openLobby: () => void;
  start: (rival: LiveRival, myTrain: number, friendTrain: number) => RaceRules;
  /** Back to the first screen, with the race ended if one is on. */
  leave: () => void;
}

type RoomNews = Extract<FromRoom, { k: 'room' }>;

export class FriendRace {
  private readonly lobby: RaceLobby;
  private link: RaceLink | null = null;
  private room: RoomNews | null = null;
  private lost = false;
  private code = '';
  /** The race that was last started, by its green light. */
  private green: number | null = null;
  private rival: LiveRival | null = null;
  /** What the friend's train said before this game drew its first picture of the race. */
  private early: TrainAt[] = [];
  private rules: RaceRules | null = null;
  private tenths: number | null = null;
  private sentAt = -1;
  private hosting = 0;

  constructor(container: HTMLElement, private readonly host: FriendRaceHost) {
    this.lobby = new RaceLobby(container, {
      ready: (on) => this.link?.send({ k: 'ready', on }),
      leave: () => {
        this.close();
        host.leave();
      },
    });
  }

  /** A race is being driven. */
  get racing(): boolean {
    return !!this.rules && this.tenths === null;
  }

  /** Seconds from the green light, by the clock both players share. */
  get now(): number {
    return this.link && this.green !== null ? (this.link.now() - this.green) / 1000 : 0;
  }

  /** Opens a room for a friend to come into. */
  make(): void {
    this.host.openLobby();
    this.hosting = 0;
    this.connect(makeCode(), 'host');
  }

  /** Goes into a friend's room, from a code or a link. */
  join(typed: string): void {
    const code = readCode(typed);
    if (!code) return this.host.wrongCode('That link is not right. Ask for a new one');
    this.host.openLobby();
    this.connect(code, 'guest');
  }

  close(): void {
    this.link?.close();
    this.link = this.room = this.rival = this.rules = null;
    this.green = this.tenths = null;
    this.early = [];
    this.lost = false;
    this.lobby.hide();
    if (location.hash.startsWith('#race=')) history.replaceState(null, '', location.pathname + location.search);
  }

  private connect(code: string, as: 'host' | 'guest'): void {
    this.link?.close();
    this.code = code;
    this.room = null;
    this.lobby.show({ at: 'joining', code, text: 'Connecting…' });
    this.link = new RaceLink(code, as, this.host.myTrain(), {
      room: (m) => this.news(m),
      train: (m) => {
        // A hidden window draws nothing, so its race begins late, but the friend is already driving
        if (this.room && this.room.green !== null && this.room.green !== this.green) this.early.push(m);
        else if (this.rules) this.rival?.push(m, this.now);
      },
      connected: (on) => {
        this.lost = !on;
        this.draw();
      },
      refused: (why) => {
        // Another room has this code already: take another
        if (why === 'taken' && ++this.hosting < 4) return this.connect(makeCode(), 'host');
        this.trouble(WHY[why]);
      },
      gaveUp: () => {
        // Without the friend the race goes on; there is only nobody to compare with
        this.lost = true;
        if (this.racing) return;
        this.trouble(this.room ? 'The connection to the race room is lost.' : NOT_REACHED);
      },
    });
  }

  private trouble(text: string): void {
    this.close();
    this.lobby.show({ at: 'trouble', text });
  }

  private news(m: RoomNews): void {
    // A page that was loaded again in the middle of a race has lost its train, and waits for the next one
    if (!this.room) this.green = m.green;
    if (this.room?.green !== m.green) this.early = [];
    this.room = m;
    history.replaceState(null, '', `${location.pathname}${location.search}#race=${this.code}`);
    // The result may not have arrived before a connection was lost
    if (this.tenths !== null && m.green === this.green && m.players[m.seat]?.tenths === null) this.link?.send({ k: 'done', tenths: this.tenths });
    this.draw();
  }

  /** Every frame. */
  frame(sim: Readonly<PhysicsState>): void {
    const { room, link } = this;
    if (!room || !link) return;
    if (room.green !== null && room.green !== this.green && link.timed) {
      const till = (room.green - link.now()) / 1000;
      // Late when this window was hidden: the train then catches up with the clock
      if (till <= RACE.countSec + 0.3) this.begin(room.green, room);
    }
    if (!this.racing || !this.rules || this.rules.t < 0 || this.rules.t - this.sentAt < SEND_SEC) return;
    const t = (this.sentAt = this.rules.t);
    const { wear } = this.rules;
    const two = (x: number): number => Math.round(x * 100) / 100;
    link.send({
      k: 'at', t: two(t), s: two(sim.s), v: two(sim.speedMs * sim.direction), a: two(sim.accelMs2 * sim.direction),
      f: (wear.sliding ? GHOST_SLIDING : 0) | (wear.check !== null ? GHOST_CHECK : 0),
    });
  }

  private begin(green: number, { players, seat }: RoomNews): void {
    this.green = green;
    this.tenths = null;
    this.sentAt = -1;
    this.rival = new LiveRival(this.host.startS);
    for (const m of this.early) this.rival.push(m, m.t);
    this.early = [];
    this.lobby.hide();
    this.rules = this.host.start(this.rival, trainOf(players, seat, this.host.trains.length), trainOf(players, 1 - seat, this.host.trains.length));
  }

  /** The player is over the line. */
  finished(rules: RaceRules): void {
    this.tenths = Math.round(rules.total * 10);
    this.link?.send({ k: 'done', tenths: this.tenths });
    this.draw();
  }

  private player({ players }: RoomNews, seat: number): LobbyPlayer | null {
    const p = players[seat];
    return p && { train: this.host.trains[trainOf(players, seat, this.host.trains.length)] ?? '', here: p.here, ready: p.ready };
  }

  private draw(): void {
    const { room } = this;
    if (!room || this.racing) return;
    const me = this.player(room, room.seat);
    if (!me) return;
    const theirs = room.players[1 - room.seat];
    const friend = this.player(room, 1 - room.seat);
    // Between both being ready and the start signal
    if (room.green !== null && room.green !== this.green) return this.lobby.show({ at: 'joining', code: this.code, text: 'Both ready. To your trains.' });
    if (this.tenths === null) {
      const link = `${location.origin}${location.pathname}#race=${this.code}`;
      return this.lobby.show({ at: 'room', code: this.code, link, me, friend, rules: this.host.rules, lost: this.lost });
    }
    const { title, lines } = verdict(this.tenths, theirs, room.green === this.green);
    this.lobby.show({ at: 'result', title, lines, me, friend, lost: this.lost });
  }
}

/** The train of the player in a seat. Two players may come with the same one: the guest then drives the next. */
export function trainOf(players: ReadonlyArray<Pick<PlayerSeen, 'train'> | null>, seat: number, count: number): number {
  const [host, guest] = players;
  const own = players[seat]?.train ?? 0;
  return seat === 1 && host && guest && host.train === guest.train ? (own + 1) % count : own;
}

/** Who won, in words. Both games compare the same two whole numbers, so they always agree. */
export function verdict(mine: number, friend: Pick<PlayerSeen, 'tenths' | 'here' | 'ready'> | null, sameRace = true): { title: string; lines: string[] } {
  const own = `Your time: ${raceClock(mine / 10)}`;
  if (friend && sameRace && friend.tenths !== null) {
    const by = friend.tenths - mine;
    const title = by === 0 ? 'A dead heat' : by > 0 ? `You won by ${(by / 10).toFixed(1)} s` : `Your friend won by ${(-by / 10).toFixed(1)} s`;
    return { title, lines: [own, `Your friend: ${raceClock(friend.tenths / 10)}`] };
  }
  if (!friend?.here) return { title: 'You finished', lines: [own, 'Your friend has lost the connection.'] };
  if (friend.ready) return { title: 'You finished', lines: [own, 'Your friend gave up this race.'] };
  return { title: 'You are over the line', lines: [own, 'Your friend has not finished yet.'] };
}
