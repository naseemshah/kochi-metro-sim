// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveRival } from '../../net/liveRival';
import type { FromRoom, TrainAt } from '../../net/raceTalk';
import type { PhysicsState } from '../../sim/physics';
import { FriendRace } from '../friendRace';
import type { RaceRules } from '../rules/race';

type Events = { room: (m: Extract<FromRoom, { k: 'room' }>) => void; train: (m: TrainAt) => void };
const net = vi.hoisted(() => ({ on: null as unknown, now: 0 }));
vi.mock('../../ui/raceLobby', () => ({ RaceLobby: class { show() {} hide() {} } }));
vi.mock('../../net/raceLink', () => ({
  RaceLink: class {
    timed = true;
    constructor(_code: string, _as: string, _train: number, on: unknown) { net.on = on; }
    now() { return net.now; }
    send() {}
    close() {}
  },
}));

const sim = { s: 100, speedMs: 0, accelMs2: 0, direction: 1 } as PhysicsState;
const player = { train: 0, here: true, ready: false, tenths: null };
const at = (t: number, s: number): TrainAt & { k: 'at' } => ({ k: 'at', t, s, v: 10, a: 0, f: 0 });

function room() {
  vi.stubGlobal('location', { hash: '', pathname: '/', search: '', origin: '' });
  vi.stubGlobal('history', { replaceState: () => undefined });
  const rivals: LiveRival[] = [];
  const race = new FriendRace(null as unknown as HTMLElement, {
    trains: ['A', 'B'], myTrain: () => 0, rules: [], startS: 100, wrongCode: () => undefined, openLobby: () => undefined, leave: () => undefined,
    start: (rival) => {
      rivals.push(rival);
      return { t: -1, wear: { sliding: false, check: null } } as unknown as RaceRules;
    },
  });
  race.make();
  const on = net.on as Events;
  const news = (green: number | null): void => on.room({ k: 'room', seat: 0, players: [player, player], green } as Extract<FromRoom, { k: 'room' }>);
  news(null);
  return { race, on, news, rivals };
}

describe('a race that begins while this window is hidden', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('still knows what the friend did before it is seen again', () => {
    const { race, on, news, rivals } = room();
    news(10_000);
    // The friend leaves at 2 s; nothing is drawn here until 8 s
    for (let t = 0; t < 8; t += 0.5) on.train(at(t, 100 + Math.max(0, t - 2) * 10));
    net.now = 18_000;
    race.frame(sim);
    on.train(at(8, 160));
    expect(rivals).toHaveLength(1);
    expect(rivals[0].timeAt(100)).toBeCloseTo(2);
    expect(rivals[0].timeAt(130)).toBeCloseTo(5);
    expect(rivals[0].at(8).s).toBeCloseTo(160);
  });

  it('keeps nothing from a race that was called off', () => {
    const { race, on, news, rivals } = room();
    news(10_000);
    on.train(at(30, 900));
    news(60_000);
    on.train(at(1, 100));
    net.now = 61_000;
    race.frame(sim);
    expect(rivals[0].at(1).s).toBeCloseTo(100);
  });
});
