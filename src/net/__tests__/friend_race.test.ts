// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { Room, emptyRoom, type Out } from '../../../worker/room';
import { trips } from '../../challenges/__tests__/driver';
import { trainOf, verdict } from '../../challenges/friendRace';
import { GHOST_HZ, ghostAt } from '../../challenges/ghost';
import { driveRace, type RaceStyle } from '../../challenges/rules/paceTrain';
import { RaceRules, bendsOf } from '../../challenges/rules/race';
import { seededRandom } from '../../world/vegRandom';
import { LiveRival, firstTimeAt } from '../liveRival';
import { clockOffset } from '../raceLink';
import { CODE_LENGTH, LEAD_SEC, MAX_BYTES, makeCode, readCode, readFromPlayer, type FromRoom, type TrainAt } from '../raceTalk';

const { spline, stations } = trips.between('MACE', 'VYTL')!;
const drive = (style: Partial<RaceStyle>): RaceRules => driveRace(spline, stations, { push: [1, 1.1], brake: 0.6, stop: 'KDVN', leverSec: 0.35, ...style });
const told = (out: Out, to: number): FromRoom[] => out.filter((o) => o.to === to).map((o) => JSON.parse(o.text) as FromRoom);
const say = (m: object): string => JSON.stringify(m);

describe('codes and messages', () => {
  it('makes codes that can be read back, however they are typed', () => {
    for (let i = 0; i < 200; i++) {
      const code = makeCode();
      expect(code).toHaveLength(CODE_LENGTH);
      expect(readCode(` ${code.slice(0, 2).toLowerCase()}-${code.slice(2)} `)).toBe(code);
    }
    for (const bad of ['', null, 'ABCD', 'ABCDEF', 'ABC1E', 'ABCOE', '<b>ab']) expect(readCode(bad)).toBeNull();
  });

  it('takes nothing but proper messages', () => {
    expect(readFromPlayer(say({ k: 'at', t: 1, s: 2, v: 3, a: 0, f: 0, extra: 'x' }))).toEqual({ k: 'at', t: 1, s: 2, v: 3, a: 0, f: 0 });
    for (const bad of ['', '{', 'null', '7', '[]', say({ k: 'hello' }), say({ k: 'at', t: 1 }), say({ k: 'at', t: 1, s: 1e9, v: 0, a: 0, f: 0 }), say({ k: 'done', tenths: 'x' }), say({ k: 'ping', c: 1, pad: 'x'.repeat(MAX_BYTES) }), new ArrayBuffer(8), undefined]) {
      expect(readFromPlayer(bad)).toBeNull();
    }
  });

  it('finds the clock of the server from the quickest answer', () => {
    const pings = [40, 300, 90].map((trip, i) => ({ sent: i * 1000, got: i * 1000 + trip, server: i * 1000 + 5000 + (trip === 40 ? 20 : trip * 0.9) }));
    expect(clockOffset(pings)).toBeCloseTo(5000);
    expect(clockOffset([])).toBe(0);
  });
});

describe('the room', () => {
  const full = () => {
    const room = new Room(emptyRoom());
    expect(room.join('host', 'host', 1)).toBe(0);
    expect(room.join('guest', 'guest', 2)).toBe(1);
    return room;
  };
  const racing = () => {
    const room = full();
    room.message(0, say({ k: 'ready', on: true }), 1000);
    room.message(1, say({ k: 'ready', on: true }), 2000);
    return room;
  };

  it('has two seats, and lets a player come back to theirs', () => {
    expect(new Room(emptyRoom()).join('a', 'guest', 1)).toBe('nobody');
    const room = full();
    expect(room.join('third', 'guest', 3)).toBe('full');
    expect(room.join('other', 'host', 3)).toBe('taken');
    room.leave(1);
    expect(room.join('guest', 'guest', 2)).toBe(1);
    // Before a race the seat of someone who left is free; during one it is kept for them
    room.leave(1);
    expect(room.join('third', 'guest', 3)).toBe(1);
    const on = racing();
    on.leave(1);
    expect(on.join('third', 'guest', 3)).toBe('full');
  });

  it('gives both the same green light once both are ready', () => {
    const room = full();
    expect(told(room.message(0, say({ k: 'ready', on: true }), 1000).out, 1)[0]).toMatchObject({ k: 'room', seat: 1, green: null, players: [{ ready: true }, { ready: false }] });
    const { out } = room.message(1, say({ k: 'ready', on: true }), 2000);
    for (const seat of [0, 1]) expect(told(out, seat)[0]).toMatchObject({ green: 2000 + LEAD_SEC * 1000 });
  });

  it('passes on where a train is, to the other player only, and only in a race', () => {
    const at = say({ k: 'at', t: 1, s: 18221, v: 3, a: 1, f: 0 });
    expect(full().message(0, at, 1).out).toEqual([]);
    const { out, changed } = racing().message(0, at, 9000);
    expect(out.map((o) => o.to)).toEqual([1]);
    expect(changed).toBe(false);
  });

  it('keeps the two times, once each, and starts again when both want to', () => {
    const room = racing();
    expect(room.message(0, say({ k: 'done', tenths: 10 }), 3000).out).toEqual([]);
    room.message(0, say({ k: 'done', tenths: 2950 }), 300000);
    room.message(0, say({ k: 'done', tenths: 1 }), 300100);
    const seen = [0, 1].map((seat) => told(room.message(1, say({ k: 'done', tenths: 3010 }), 306000).out.concat(room.news()), seat).pop());
    for (const m of seen) expect(m).toMatchObject({ players: [{ tenths: 2950 }, { tenths: 3010 }] });
    room.message(1, say({ k: 'ready', on: true }), 310000);
    room.message(0, say({ k: 'ready', on: true }), 311000);
    expect(room.state).toMatchObject({ green: 311000 + LEAD_SEC * 1000, seats: [{ tenths: null, ready: false }, { tenths: null, ready: false }] });
  });

  it('does not start with someone who has gone, and holds no names or addresses', () => {
    const room = full();
    room.leave(1);
    room.message(0, say({ k: 'ready', on: true }), 1000);
    expect(room.state.green).toBeNull();
    expect(Object.keys(room.state.seats[0]!).sort()).toEqual(['here', 'id', 'ready', 'tenths', 'train']);
    // The other player's number, which would give away the seat, is never told
    expect(room.news().map((o) => o.text).join()).not.toContain('guest');
  });
});

describe("the friend's train", () => {
  const race = drive({});
  const g = race.ghost();
  /** A drive as messages: ten a second, some lost, all late. */
  const messages = (delaySec: number, loss: number) => {
    const r = seededRandom(5);
    const list: Array<{ arrives: number; m: TrainAt }> = [];
    for (let t = 0.2; t < race.t - 1; t += 0.1) {
      if (r() < loss) continue;
      const [a, b] = [ghostAt(g, t - 0.1), ghostAt(g, t)];
      list.push({ arrives: t + delaySec * (0.7 + r() * 0.6), m: { k: 'at', t, s: b.s, v: b.speedMs, a: (b.speedMs - a.speedMs) / 0.1, f: b.flags } });
    }
    return list.sort((p, q) => p.arrives - q.arrives);
  };
  const watch = (delaySec: number, loss: number) => {
    const live = new LiveRival(stations[0].s);
    const list = messages(delaySec, loss);
    let [i, worst, jump] = [0, 0, 0];
    let before = live.at(0).s;
    for (let t = 0; t < race.t - 2; t += 1 / 60) {
      while (i < list.length && list[i].arrives <= t) live.push(list[i++].m, t);
      const p = live.at(t);
      if (t > 1) worst = Math.max(worst, Math.abs(p.s - ghostAt(g, t).s));
      jump = Math.max(jump, Math.abs(p.s - before - p.speedMs / 60));
      before = p.s;
    }
    return { live, worst, jump };
  };

  it('is drawn where it is, to within half a metre, on a poor network', () => {
    const { worst, jump } = watch(0.3, 0.1);
    expect(worst).toBeLessThan(0.5);
    // Never more than a few centimetres off its speed from one picture to the next
    expect(jump).toBeLessThan(0.05);
  });

  it('coasts and then stops when nothing is heard, and is put right when it is back', () => {
    const live = new LiveRival(0);
    live.push({ k: 'at', t: 10, s: 100, v: 20, a: -1, f: 0 }, 10);
    expect(live.at(11).speedMs).toBeCloseTo(19);
    expect(live.at(13).speedMs).toBeCloseTo(19);
    expect(live.at(60).speedMs).toBe(0);
    expect(live.quietSec(15)).toBeCloseTo(5);
    live.push({ k: 'at', t: 15, s: 180, v: 5, a: 0, f: 0 }, 15);
    expect(live.at(17).s).toBeCloseTo(190, 0);
    // An old message that comes late changes nothing
    live.push({ k: 'at', t: 12, s: 1, v: 0, a: 0, f: 0 }, 17);
    expect(live.at(17).s).toBeCloseTo(190, 0);
  });

  it('stands still when it stands, and does not roll back when it brakes', () => {
    const live = new LiveRival(0);
    live.push({ k: 'at', t: 1, s: 50, v: 0, a: -1.1, f: 0 }, 1);
    expect(live.at(5).s).toBe(50);
    live.push({ k: 'at', t: 6, s: 50, v: 0.5, a: -1, f: 0 }, 6);
    expect(live.at(20).s).toBeCloseTo(50.125, 2);
  });

  it('gives the same gap to both players', () => {
    const slow = drive({ push: [0.6, 0.6] });
    const pair = [race, slow].map((other) => {
      const live = new LiveRival(stations[0].s);
      const o = other.ghost();
      for (let t = 0; t < 100; t += 0.1) live.push({ k: 'at', t, s: ghostAt(o, t).s, v: ghostAt(o, t).speedMs, a: 0, f: 0 }, t);
      return live;
    });
    const see = (own: RaceRules, live: LiveRival): number => {
      const rules = new RaceRules(bendsOf(spline), null, null, live);
      const saved = own.save() as { t: number; s: number[] };
      rules.load({ ...saved, t: 100, s: saved.s.slice(0, 100 * GHOST_HZ + 1) });
      return rules.lead(ghostAt(own.ghost(), 100).s)!;
    };
    const [fast, late] = [see(race, pair[1]), see(slow, pair[0])];
    expect(fast).toBeGreaterThan(1);
    expect(late).toBeCloseTo(-fast, 0);
  });

  it('counts a late start from when each train left', () => {
    const start = stations[0].s;
    // One leaves at 2 s, the other at 5 s, both at a steady 10 m/s
    const at = (leaves: number, t: number): number => start + Math.max(0, t - leaves) * 10;
    const see = (own: number, other: number, now: number): number => {
      const live = new LiveRival(start);
      for (let i = 0; i <= now * 10; i++) live.push({ k: 'at', t: i / 10, s: at(other, i / 10), v: i / 10 >= other ? 10 : 0, a: 0, f: 0 }, i / 10);
      const rules = new RaceRules(bendsOf(spline), null, null, live);
      const s = Array.from({ length: now * GHOST_HZ + 1 }, (_, i) => Math.round(at(own, i / GHOST_HZ) * 10));
      rules.load({ ...(drive({}).save() as object), t: now, s });
      return rules.lead(at(own, now))!;
    };
    // Nobody has moved
    expect(see(2, 5, 1)).toBe(0);
    // Only one has
    expect(see(5, 2, 4)).toBeCloseTo(-2, 0);
    expect(see(2, 5, 4)).toBeCloseTo(2, 0);
    // Both are on their way
    expect(see(5, 2, 20)).toBeCloseTo(-3, 0);
    expect(see(2, 5, 20)).toBeCloseTo(3, 0);
  });

  it('finds times in a long list', () => {
    expect(firstTimeAt([0, 10, 20], [0, 1, 3], 15)).toBeCloseTo(2);
    expect(firstTimeAt([0, 10], [0, 1], 11)).toBeNull();
    expect(firstTimeAt([], [], 1)).toBeNull();
  });
});

describe('who won', () => {
  const p = (tenths: number | null, here = true, ready = false) => ({ tenths, here, ready });

  it('is the same in both games, down to a tenth', () => {
    expect(verdict(2950, p(2951)).title).toBe('You won by 0.1 s');
    expect(verdict(2951, p(2950)).title).toBe('Your friend won by 0.1 s');
    expect(verdict(2950, p(2950)).title).toBe('A dead heat');
  });

  it('says what the friend is doing meanwhile', () => {
    expect(verdict(2950, p(null)).lines[1]).toContain('has not finished');
    expect(verdict(2950, p(null, false)).lines[1]).toContain('lost the connection');
    expect(verdict(2950, p(null, true, true)).lines[1]).toContain('gave up');
  });
});

describe('two trains of the same name', () => {
  it('gives the guest the next train, and both games agree', () => {
    const same = [{ train: 24 }, { train: 24 }];
    expect([trainOf(same, 0, 25), trainOf(same, 1, 25)]).toEqual([24, 0]);
    expect(trainOf([{ train: 3 }, { train: 8 }], 1, 25)).toBe(8);
    expect(trainOf([{ train: 3 }, null], 0, 25)).toBe(3);
  });
});
