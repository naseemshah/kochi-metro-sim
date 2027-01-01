// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CALLS, COACH2, Coach2Rules, type Help, type Reply } from '../rules/coach2';
import type { CallKey, RulesContext, RunSetup } from '../types';
import { DRIVERS, driveChallenge, trips, type Driver } from './driver';

const setup: RunSetup = { from: 'JLSD', to: 'CVSJ', north: true, weather: 'day', doorsOpen: true };
const trip = trips.between('JLSD', 'CVSJ')!;
const NUMBER: Record<Reply | Help, CallKey> = { answer: '1', relay: '2', control: '3', medical: '1', ramp: '2', security: '3', staff: '4' };

interface Listener {
  /** Seconds from the ring to T, and from there to the reply. */
  picksUp: number;
  thinks: number;
  /** Seconds between two keys. */
  key: number;
  /** In place of the right reply to a call, by its number. */
  says?: Record<number, { reply: Reply; help?: Help; at?: string } | 'nothing'>;
  deafTo?: 'follow';
}
const LISTENS: Listener = { picksUp: 2, thinks: 7, key: 1 };

/** Somebody who works the intercom as the panel shows it. */
function listener(rules: Coach2Rules, l: Listener) {
  let due = -1;
  let was = '';
  return (ctx: RulesContext, sec: number): void => {
    const live = (rules.save() as { live: { i: number; phase: string; follow: boolean; pick: number } | null }).live;
    if (!live || live.phase === 'said') return void (was = '');
    const plan = l.says?.[live.i];
    if (plan === 'nothing' || (live.follow && l.deafTo === 'follow')) return;
    const now = `${live.i} ${live.follow} ${live.phase} ${live.pick}`;
    if (now !== was) {
      was = now;
      due = sec + (live.phase === 'ringing' ? l.picksUp : live.phase === 'line' ? l.thinks : l.key);
    }
    if (sec < due) return;
    due = Infinity;
    const call = CALLS[live.i];
    const right = { reply: call.right, help: call.help, at: call.at && Object.keys(call.at)[0] };
    const want: { reply: Reply; help?: Help; at?: string } = live.follow ? { reply: 'answer' } : { ...right, ...plan };
    if (live.phase === 'ringing') return rules.press('T', ctx);
    if (live.phase === 'line') return rules.press(NUMBER[want.reply], ctx);
    const ahead = ctx.stations.slice(ctx.targetIdx, ctx.targetIdx + 2);
    rules.press(want.at && ahead[live.pick].code !== want.at ? 'T' : NUMBER[want.help ?? 'security'], ctx);
  };
}

function play(d: Driver, l: Listener) {
  const rules = new Coach2Rules(trip);
  const r = driveChallenge(rules, setup, d, undefined, listener(rules, l));
  return { ...r, rules, score: rules.score(), medal: rules.result().medal };
}

describe('Coach 2 Calling', () => {
  it('gives gold to one who drives with care and listens to the end', () => {
    for (const d of [DRIVERS.careful, DRIVERS.good, { ...DRIVERS.good, brakes: 2 }]) {
      const r = play({ ...d, brakes: Math.min(2, d.brakes), power: 2 }, LISTENS);
      expect(r.status).toBe('done');
      expect(r.stops).toHaveLength(6);
      expect(r.score.replies).toBe(30);
      expect(r.score.help).toBe(30);
      expect(r.medal, JSON.stringify(r.score)).toBe('gold');
    }
  });

  it('gives no gold to a good driver who replies without listening', () => {
    const r = play(DRIVERS.careful, { ...LISTENS, says: { 0: { reply: 'control' }, 2: { reply: 'relay', help: 'medical' }, 4: { reply: 'relay', help: 'ramp' } } });
    expect(r.status).toBe('done');
    expect(r.score.replies).toBe(15);
    expect(r.medal).not.toBe('gold');
  });

  it('gives no gold to one who takes half a minute to reply', () => {
    const r = play(DRIVERS.good, { ...LISTENS, picksUp: 14, thinks: 20 });
    expect(r.status).toBe('done');
    expect(r.score.help).toBeLessThan(20);
    expect(r.medal).not.toBe('gold');
  });

  it('counts rough driving only with the sick man aboard', () => {
    const gentle = play({ ...DRIVERS.careful, power: 2, brakes: 2 }, LISTENS);
    const rough = play({ ...DRIVERS.good, brake: 0.95, power: 3 }, LISTENS);
    expect(gentle.score.smooth).toBe(COACH2.smoothPts);
    expect(rough.score.smooth).toBeLessThan(COACH2.smoothPts - 5);
    expect(rough.medal).not.toBeNull();
  });

  it('ends where nobody waits for the man with chest pain, and can be won from there', () => {
    const r = play(DRIVERS.careful, { ...LISTENS, says: { 1: 'nothing' } });
    expect(r.status).toMatchObject({ failed: expect.stringContaining('coach 2') });
    expect(r.stops.map((s) => s.code)).toEqual(['PLJN', 'ALCH', 'CMKU']);
  });

  it('lets him ring again after a wrong reply, and help still counts', () => {
    const rules = new Coach2Rules(trip);
    let wrong = true;
    const right = listener(rules, LISTENS);
    const r = driveChallenge(rules, setup, DRIVERS.careful, undefined, (ctx, sec) => {
      const live = (rules.save() as { live: { i: number; phase: string } | null }).live;
      if (wrong && live?.i === 1 && live.phase === 'line') {
        wrong = false;
        rules.press('3', ctx);
      } else right(ctx, sec);
    });
    expect(r.status).toBe('done');
    expect(rules.score().replies).toBe(25);
    expect(rules.score().help).toBeGreaterThanOrEqual(20);
  });

  it('pays half where the sick man is carried past the first station', () => {
    const r = play(DRIVERS.careful, { ...LISTENS, says: { 1: { reply: 'relay', help: 'medical', at: 'CMKU' } } });
    expect(r.status).toBe('done');
    expect(r.score.help).toBe(25);
  });

  it('takes something off when the girl is left without a word', () => {
    expect(play(DRIVERS.careful, { ...LISTENS, deafTo: 'follow' }).score.replies).toBe(30 - COACH2.followPts);
  });

  it('keeps the doors open until late help has come', () => {
    const [soon, late] = [LISTENS, { ...LISTENS, thinks: 42 }].map((l) => play(DRIVERS.good, l));
    expect(late.status).toBe('done');
    expect(late.score.help).toBeLessThan(soon.score.help);
    // From Alinchuvadu on, everything is later by the wait
    expect(late.stops[2].t - late.stops[1].t).toBeGreaterThan(soon.stops[2].t - soon.stops[1].t + 5);
  });

  it('ends when the train is stopped between stations with smoke aboard', () => {
    const rules = new Coach2Rules(trip);
    const ctx = { stations: trip.stations, targetIdx: 6, called: false, sim: { speedMs: 15, s: trip.stations[5].s + 400, demandMs2: 0, doorsOpen: false } } as unknown as RulesContext;
    rules.doorsShut();
    for (let i = 0; i < 60 * 25; i++) rules.step(ctx, 1 / 60);
    expect(rules.ringing).toBe(true);
    Object.assign(ctx.sim, { speedMs: 0 });
    // Nobody has been told of the smoke yet
    expect(rules.step(ctx, 1 / 60)).toBe('running');
    rules.press('T', ctx);
    expect(rules.step(ctx, 1 / 60)).toMatchObject({ failed: expect.stringContaining('smoke') });
    Object.assign(ctx.sim, { s: trip.stations[6].s - 30 });
    expect(rules.step(ctx, 1 / 60)).toBe('running');
  });

  it('tells the time to the platform well enough to plan by', () => {
    const rules = new Coach2Rules(trip);
    const said: Array<{ leg: number; at: number; eta: number }> = [];
    const hands = listener(rules, LISTENS);
    const r = driveChallenge(rules, setup, { ...DRIVERS.careful, power: 2, brakes: 2 }, undefined, (ctx, sec) => {
      hands(ctx, sec);
      const row = rules.hud(ctx).rows.find((x) => x.label === 'Next platform in');
      if (row && ctx.sim.speedMs > 3) {
        const [a, b] = row.value.split(' min ');
        said.push({ leg: ctx.targetIdx, at: ctx.sim.elapsedSec, eta: b === undefined ? parseInt(a) : Number(a) * 60 + Number(b) });
      }
    });
    for (const x of said) expect(Math.abs(x.at + x.eta - r.stops[x.leg - 1].t), JSON.stringify(x)).toBeLessThan(13);
  });

  it('goes on from a checkpoint as it was', () => {
    const rules = new Coach2Rules(trip);
    const kept = rules.save();
    driveChallenge(rules, setup, DRIVERS.careful, undefined, listener(rules, LISTENS));
    expect(rules.score().total).toBeGreaterThan(80);
    rules.load(kept);
    expect(rules.score().replies).toBe(0);
    expect(rules.save()).toEqual(new Coach2Rules(trip).save());
  });

  it('calls only for emergencies that somebody can help with, each kind of help once', () => {
    expect(new Set(CALLS.map((c) => c.id)).size).toBe(CALLS.length);
    expect(CALLS.flatMap((c) => c.help ?? []).sort()).toEqual(['medical', 'ramp', 'security', 'staff']);
    expect(CALLS.reduce((a, c) => a + (c.at ? Math.max(...Object.values(c.at)) : 0), 0)).toBe(30);
  });

  it('serves everybody who waits at the same platform before the doors may shut', () => {
    const rules = new Coach2Rules(trip);
    const hands = listener(rules, LISTENS);
    const together: string[] = [];
    const r = driveChallenge(rules, setup, DRIVERS.careful, undefined, (ctx, sec) => {
      hands(ctx, sec);
      if (ctx.called && ctx.stations[ctx.targetIdx].code === 'PDML' && ctx.sim.doorsOpen && !together.length) {
        together.push(...rules.teams.filter((t) => t.at === 'PDML').map((t) => t.kind));
      }
    });
    expect(together).toEqual(['ramp', 'staff']);
    expect(r.status).toBe('done');
    expect(rules.teams.map((t) => [t.kind, t.served])).toEqual([['medical', true], ['security', true], ['ramp', true], ['staff', true], ['crew', true]]);
  });

  it('has a reply ready for everything that can be pressed', () => {
    for (const c of CALLS) {
      if (c.right !== 'relay') expect(c.then[c.right]).toBeTruthy();
      for (const wrong of (['answer', 'control'] as const).filter((x) => x !== c.right)) expect(c.then[wrong], c.short).toBeTruthy();
      expect(c.then.help, c.short).toBeTruthy();
    }
  });
});
