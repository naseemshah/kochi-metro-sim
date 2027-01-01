// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { platformEnds } from '../../sim/berth';
import { FIXED_DT, createInitialPhysicsState, stepPhysics } from '../../sim/physics';
import { reachInSmoke, skyShare } from '../../sim/weather';
import { SOURCES, challenge } from '../registry';
import { CROWDS, EVERYBODY, GREY, GreyMorningRules, safeKmh, stopM, waitingAfter } from '../rules/greyMorning';
import type { RulesContext } from '../types';
import { DRIVERS, driveChallenge, trips, type Driver } from './driver';

const { setup } = challenge('greymorning').play! as { setup: NonNullable<NonNullable<ReturnType<typeof challenge>['play']>['setup']> };
const trip = trips.between('INFO', 'CVSJ')!;
const { stations, spline } = trip;
const at = (code: string): number => stations.find((st) => st.code === code)!.s;
const ctx = (idx: number, over: object = {}, sim: object = {}): RulesContext => ({
  stations, targetIdx: idx, called: false, ...over, sim: { s: stations[idx].s - 600, speedMs: 8, doorTarget: 0, doorProgress: 0, ...sim },
}) as unknown as RulesContext;
const standing = (idx: number): RulesContext => ctx(idx, { called: true }, { s: stations[idx].s, speedMs: 0, doorTarget: 1, doorProgress: 1 });

interface Style {
  driver?: Partial<Driver>;
  /** Kept above the safe speed, km/h, whatever can be seen. */
  over?: number;
  horn?: boolean;
  /** Above the safe speed only until the platform is found, and never behind the slow train. */
  slows?: boolean;
  /** Leaves when no more than this many are on the stairs. */
  leaves?: number;
  /** Seconds lost at each stop once it could go. */
  dawdles?: number;
}
/** Drives with what the screen tells a player, and no more. */
function drive({ driver = {}, over = 0, horn = true, slows = false, leaves = 0, dawdles = 0 }: Style = {}) {
  const rules = new GreyMorningRules();
  let here: RulesContext | null = null;
  let top = 0;
  let nearest = Infinity;
  /** When the last one that is waited for came in. */
  let free = 0;
  const r = driveChallenge(rules, setup, {
    ...DRIVERS.careful, brakes: 3, ...driver,
    eyes: (c) => ({ knowsStop: rules.found(c), kmh: rules.safeKmh(c) + (slows && (rules.found(c) || c.targetIdx === 3) ? 0 : over) }),
  }, () => (here && here.sim.elapsedSec - free > dawdles ? 0 : Infinity), (c, sec) => {
    here = c;
    if (!c.called || rules.onStairs(c) > leaves) free = c.sim.elapsedSec;
    top = Math.max(top, c.sim.speedMs * 3.6 - rules.safeKmh(c));
    if (rules.ahead) nearest = Math.min(nearest, rules.ahead.s - c.sim.s);
    if (horn && Math.floor(sec) % 2 === 0) rules.key('horn', c);
  });
  return { ...r, rules, result: rules.result(), top, nearest };
}
const failed = (r: { status: unknown }): string => (r.status as { failed?: string }).failed ?? '';

describe('Grey Morning, driven', () => {
  it('is won with everybody on board by one who keeps to the safe speed and minds the doors', () => {
    const r = drive();
    if (process.env.SHOW) console.log(r.result, r.rules.air, r.top, r.nearest, r.stops);
    expect(r.status).toBe('done');
    expect(r.stops).toHaveLength(4);
    expect(r.result).toMatchObject({ medal: 'gold', figure: '140' });
    expect(r.nearest).toBeGreaterThan(GREY.ahead.gapM + 5);
    expect(r.result.details).toContain('The woman with asthma: went home');
    expect(r.result.tip).toContain('You saved lives!');
  });

  it('can be won without the horn, and by a slow hand', () => {
    for (const style of [{ horn: false }, { driver: DRIVERS.novice }]) {
      const r = drive(style);
      if (process.env.SHOW) console.log(style, r.result, r.rules.air);
      expect(r.status).toBe('done');
      expect(r.result.medal).toBe('gold');
    }
  });

  it('gives no medal to one who shuts the doors on the people on the stairs', () => {
    const r = drive({ leaves: 99 });
    if (process.env.SHOW) console.log(r.result);
    expect(r.status).toBe('done');
    expect(r.result.medal).toBeNull();
  });

  it('gives gold without the slowest at one stop, but not at every stop', () => {
    expect(drive({ leaves: 1 }).result.medal).toBe('gold');
    const r = drive({ leaves: 3 });
    if (process.env.SHOW) console.log(r.result);
    expect(r.result.medal).toBe('silver');
  });

  it('takes gold, and then silver, from one who leaves the doors open', () => {
    const [ten, forty] = [drive({ dawdles: 10 }), drive({ dawdles: 40 })];
    if (process.env.SHOW) console.log(ten.result, forty.result);
    expect(ten.result).toMatchObject({ figure: '140', medal: 'silver' });
    expect(forty.result).toMatchObject({ figure: '140', medal: 'bronze' });
  });

  it('is lost by one who drives as if the air were clear', () => {
    expect(failed(drive({ over: 40, horn: false }))).toMatch(/^The train ran past KINFRA Park\. 31 people/);
    for (const over of [15, 20, 30, 40]) expect(failed(drive({ over })), `${over} km/h too fast`).toBe('You came too close to the train ahead.');
  });

  it('forgives a little speed, but takes the gold for 10 km/h too much at the platforms', () => {
    expect(drive({ over: 5 }).result.medal).toBe('gold');
    for (const driver of [DRIVERS.careful, DRIVERS.good]) {
      const r = drive({ driver: { ...driver, brakes: 3 }, over: 10 });
      expect(r.status).toBe('done');
      expect(['silver', 'bronze']).toContain(r.result.medal);
      expect(r.result.tip).toContain('People at the edge cannot see you come.');
    }
  });

  it('pays one who finds the platforms by horn', () => {
    const fast = { driver: DRIVERS.good, over: 20, slows: true };
    const [loud, mute, safe] = [drive(fast), drive({ ...fast, horn: false }), drive({ driver: DRIVERS.good })];
    if (process.env.SHOW) console.log(loud.result, mute.result, safe.result);
    expect(loud.result).toMatchObject({ medal: 'gold', figure: '140' });
    expect(loud.stops[3].t).toBeLessThan(safe.stops[3].t - 20);
    expect(Number(mute.result.figure)).toBeLessThan(140);
  });
});

describe('Grey Morning, its rules', () => {
  it('asks for speeds from which a train does stop within what can be seen', () => {
    expect([45, 50, 90, 400].map(safeKmh)).toEqual([30, 35, 45, 60]);
    for (const grade of [0, -0.03]) {
      for (const kmh of [20, 30, 35, 45, 60]) {
        const sim = createInitialPhysicsState(0);
        sim.speedMs = kmh / 3.6;
        while (sim.speedMs > 0) stepPhysics(sim, { notch: -3, grade, radiusM: 0, atpIntervention: false, monsoon: false, maxS: 9999 }, FIXED_DT);
        expect(Math.abs(sim.s / stopM(kmh) - 1), `${kmh} km/h`).toBeLessThan(0.07);
        if (kmh === 30) expect(sim.s).toBeLessThan(45);
      }
    }
  });

  it('lets the smoke thin out all the way, little by little, and never asks for more than the limit', () => {
    const rules = new GreyMorningRules();
    let before = 45;
    for (let s = at('INFO'); s <= at('CVSJ'); s += 5) {
      const c = ctx(1, {}, { s });
      const sight = rules.sightAt(c);
      expect(sight).toBeGreaterThanOrEqual(before);
      expect(sight / before).toBeLessThan(1.05);
      expect(safeKmh(sight)).toBeLessThanOrEqual(spline.limitAt(s));
      before = sight;
    }
    expect(['INFO', 'KNFR', 'CTKR', 'CSEZ', 'CVSJ'].map((code) => rules.sightAt(ctx(1, {}, { s: at(code) })))).toEqual([45, 45, 50, 90, 1200]);
    // Brown all the way to Cochin SEZ, and the plain sky by the last platform
    const smoke = ['INFO', 'CTKR', 'CSEZ', 'CVSJ'].map((code) => rules.sky(ctx(1, {}, { s: at(code) })).smoke);
    expect(smoke).toEqual([1, 1, 1, 0]);
  });

  it('has 140 people, as many at each stop as the mock-ups say', () => {
    expect(EVERYBODY).toBe(140);
    expect(CROWDS.map((c) => c.platform + c.stairs)).toEqual([52, 31, 38, 19]);
    expect(CROWDS.map((c) => c.code)).toEqual(stations.slice(0, 4).map((st) => st.code));
    for (const c of CROWDS) {
      let n = Infinity;
      for (let t = 0; t < 60; t += 0.1) {
        const { platform, stairs } = waitingAfter(c, t);
        expect(platform + stairs).toBeLessThanOrEqual(n);
        // Never more at the same moment than one can see come in
        if (t > 0) expect(n - platform - stairs).toBeLessThanOrEqual(2);
        n = platform + stairs;
      }
      expect(n).toBe(0);
    }
    // Chittethukara, 14 seconds after the doors opened
    expect(waitingAfter(CROWDS[2], 14)).toEqual({ platform: 0, stairs: 14 });
  });

  it('holds the doors only while people are in them, and for good at the last stop', () => {
    const rules = new GreyMorningRules();
    const c = standing(0);
    expect(rules.holdDoors(c)).toBe('People are in the doorways.');
    for (let i = 0; i < 13 * 60; i++) rules.step(c, FIXED_DT);
    expect(rules.holdDoors(c)).toBeNull();
    expect(rules.hud(c).note).toMatch(/^Three people are still on the stairs\. Doors open for (12|13) s\. Shut them with E when you decide\.$/);
    expect(rules.hud(c).rows[1]).toMatchObject({ value: 'Standing' });
    expect(rules.holdDoors(standing(4))).toBe('Everyone is getting off here.');
    expect(rules.step(standing(4), FIXED_DT)).toBe('done');
  });

  it('lets in more smoke by open doors, and where it is thicker', () => {
    const lost = (c: RulesContext): number => {
      const rules = new GreyMorningRules();
      for (let i = 0; i < 600; i++) rules.step(c, FIXED_DT);
      return 100 - rules.air;
    };
    const shut = ctx(1, {}, { s: at('INFO') + 10 });
    expect(lost(standing(0))).toBeGreaterThan(20 * lost(shut));
    expect(lost(standing(0)) / lost(standing(3))).toBeCloseTo(2);
  });

  it('answers the horn near a platform only, and counts on the stop only once it is known', () => {
    const rules = new GreyMorningRules();
    rules.load({ ...(rules.save() as object), since: 60 });
    const far = ctx(1);
    /** What is heard after the horn, and after how long. */
    const hears = (c: RulesContext) => {
      expect(rules.key('horn', c)).toBe('');
      for (let sec = 0; sec < 3; sec += FIXED_DT) {
        rules.step(c, FIXED_DT);
        const a = rules.answer();
        if (a) return { ...a, sec };
      }
      return null;
    };
    const none = hears(far)!;
    expect(none.text).toBe('You sounded the horn. No answer yet.');
    expect(none.whistleM).toBeUndefined();
    expect(rules.atpTargetS(far, stations[1].s)).toBeGreaterThan(stations[1].s + 500);
    expect(rules.hud(far).note).toContain('Sound the horn (H)');
    const near = ctx(1, {}, { s: stations[1].s - GREY.hornM + 1 });
    expect(rules.found(near)).toBe(false);
    const a = hears(near)!;
    expect(a.text).toBe('You sounded the horn. A whistle answers: the platform is here.');
    expect(a.whistleM).toBeCloseTo(GREY.hornM - 1);
    // Not while the horn still sounds, and not so late that the train is past
    expect(a.sec).toBeGreaterThan(1);
    expect(a.sec).toBeLessThan(2);
    expect(rules.answer()).toBeNull();
    expect(rules.found(near)).toBe(true);
    expect(rules.atpTargetS(near, stations[1].s)).toBe(stations[1].s);
    expect(rules.hud(near).note).toBe('31 people are waiting at KINFRA Park.');
    // The next platform has its own guard, and the doors keep their key
    expect(rules.found(ctx(2))).toBe(false);
    expect(rules.key('doors', near)).toBeNull();
    expect(rules.key('horn', standing(1))).toBeNull();
  });

  it('shows whom to look after from when they get on, and how they bear it', () => {
    const rules = new GreyMorningRules();
    const state = (open: number[], air: number) => rules.load({ ...(rules.save() as object), open, air });
    expect(rules.hud(standing(0)).aside).toBeUndefined();
    state([20, 5, 0, 0], 90);
    expect(rules.hud(standing(1)).aside).toEqual({
      title: 'One person to look after', items: [{ name: 'A woman with asthma, coach 1', line: 'All right above 60%', tone: undefined }],
    });
    state([20, 30, 5, 0], 71);
    expect(rules.hud(standing(2)).aside).toMatchObject({
      title: 'Two people to look after',
      items: [{ line: 'All right above 60%' }, { name: 'An old man with no mask, coach 3', line: 'Coughing. All right above 50%', tone: 'warn' }],
    });
    state([20, 30, 5, 0], 55);
    expect(rules.hud(standing(2)).aside!.items.map((i) => i.tone)).toEqual(['bad', 'warn']);
  });

  it('names the place and the hour, and tears the smoke open before the last stop', () => {
    const rules = new GreyMorningRules();
    expect(rules.place(ctx(1))).toEqual({ title: 'Infopark · Smoke', sub: '6 March 2023, first light' });
    expect(rules.place(standing(2)).title).toBe('Chittethukara · Smoke');
    expect(rules.place(ctx(4, {}, { s: at('CVSJ') - 200 }))).toEqual({ title: 'Kakkanad · Clearing', sub: '6 March 2023, morning' });
    const { from, to } = rules.torn(ctx(1));
    expect(from).toBeGreaterThan(at('CSEZ') + 100);
    expect(to).toBeLessThan(platformEnds(stations[4]).from);
  });

  it('meets the slow train at the same place, however long one waits, and is rid of it before the next stop', () => {
    const rules = new GreyMorningRules();
    const wait = ctx(3, {}, { s: at('CTKR'), speedMs: 0 });
    for (let i = 0; i < 60 * 120; i++) rules.step(wait, FIXED_DT);
    expect(rules.ahead!.s).toBe(at('CTKR') + GREY.ahead.fromM);
    // Out of sight it is neither shown nor counted on
    expect(JSON.stringify(rules.hud(wait))).not.toContain('train ahead');
    const close = ctx(3, {}, { s: rules.ahead!.s - 80, speedMs: 12 });
    expect(rules.hint(close)).toBe('Tail lamps ahead. Brake.');
    expect(rules.safeKmh(close)).toBe(18);
    expect(rules.hud(close).note).toBe('The train ahead is doing 18 km/h. Stay behind it.');
    expect(rules.atpTargetS(close, stations[3].s)).toBeLessThan(rules.ahead!.s - GREY.ahead.gapM);
    expect(rules.step(ctx(3, {}, { s: rules.ahead!.s - GREY.ahead.gapM + 1 }), FIXED_DT)).toMatchObject({ failed: expect.stringContaining('too close') });
    const follow = { s: rules.ahead!.s - 60, speedMs: 5 };
    for (let i = 0; i < 60 * 200 && rules.ahead; i++) {
      rules.step(ctx(3, {}, follow), FIXED_DT);
      follow.s = Math.min(stations[3].s, follow.s + 5 * FIXED_DT);
    }
    expect(rules.ahead).toBeNull();
  });

  it('leaves behind those who stepped back from a train that came in too fast', () => {
    const edge = platformEnds(stations[1]).from;
    const left = (kmh: number): number => {
      const rules = new GreyMorningRules();
      for (const s of [edge - 1, edge + 0.1, edge + 30]) rules.step(ctx(1, {}, { s, speedMs: kmh / 3.6 }), FIXED_DT);
      if (kmh === 42) expect(rules.hud(ctx(1, {}, { s: edge + 30 })).note).toBe('Too fast. Twelve people stepped back from the edge.');
      for (let i = 0; i < 60 * 60; i++) rules.step(standing(1), FIXED_DT);
      return 31 - rules.aboard;
    };
    expect([20, 30, 35, 36, 42, 70].map(left)).toEqual([0, 0, 0, 6, 12, 19]);
  });

  it('fails a train that passes a platform, and starts again as it was', () => {
    const rules = new GreyMorningRules();
    for (let i = 0; i < 20 * 60; i++) rules.step(standing(0), FIXED_DT);
    rules.doorsShut();
    const kept = rules.save();
    const before = JSON.stringify(kept);
    expect(rules.step(ctx(1, {}, { s: stations[1].s + GREY.signalM - 1 }), FIXED_DT)).toBe('running');
    expect(rules.step(ctx(1, {}, { s: stations[1].s + GREY.signalM + 1 }), FIXED_DT)).toMatchObject({ failed: 'The train ran past KINFRA Park. 31 people are still there.' });
    expect(JSON.stringify(kept)).toBe(before);
    rules.load(kept);
    expect(JSON.stringify(rules.save())).toBe(before);
    const { air } = rules;
    rules.pass();
    expect(rules.air).toBeCloseTo(air - GREY.passAir);
  });

  it('gives no platform away before the guard has answered or it is in sight', () => {
    const rules = new GreyMorningRules();
    const far = ctx(1, {}, { s: stations[1].s - 300 });
    expect(rules.stopHidden(far)).toBe(true);
    expect(rules.stopHidden(ctx(1, {}, { s: platformEnds(stations[1]).from - 30 }))).toBe(false);
    rules.load({ ...(rules.save() as object), heard: 1 });
    expect(rules.stopHidden(far)).toBe(false);
    expect(rules.stopHidden(ctx(2, {}, { s: stations[2].s - 300 }))).toBe(true);
  });

  it('leaves nothing out that could be seen', () => {
    for (let s = stations[0].s; s < stations[4].s; s += 20) {
      const { sightM, smoke } = new GreyMorningRules().sky(ctx(1, {}, { s }));
      const reach = reachInSmoke(sightM!, smoke!);
      const fog = 1.732 / sightM!;
      // What is left of a wall there, and of the sky behind the top of a tower 100 m higher than the cab
      expect(Math.exp(-((reach * fog) ** 2))).toBeLessThan(1e-4);
      expect(Math.exp(-((130 * (reach / 100) * fog * skyShare(smoke!)) ** 2))).toBeLessThan(0.02);
    }
  });

  it('has the city built well before the smoke opens', () => {
    const rules = new GreyMorningRules();
    const at = (s: number) => ctx(1, {}, { s });
    expect(rules.worldM(at(stations[0].s))).toBeLessThan(200);
    for (let s = stations[0].s; s < stations[4].s; s += 20) {
      const { sightM, smoke } = rules.sky(at(s));
      const needed = reachInSmoke(sightM!, smoke!);
      // From a kilometre before, and never taken away again
      for (const before of [0, 500, 1000]) expect(rules.worldM(at(s - before))).toBeGreaterThanOrEqual(needed - 1e-6);
    }
  });

  it('says who did not go home well', () => {
    const rules = new GreyMorningRules();
    rules.load({ ...(rules.save() as object), air: 55.4, open: [60, 60, 60, 60], t: 581 });
    expect(rules.result()).toMatchObject({
      medal: 'silver', figure: '140', caption: 'of 140 people brought out',
      details: ['Clean air in the coaches: 55%', 'The woman with asthma: needed a doctor', 'The old man with no mask: went home', 'Your time: 9 min 41 s'],
    });
  });

});

describe('Grey Morning, its story', () => {
  const { trueStory, outro } = challenge('greymorning').play!;

  it('ends with what really happened, each fact with its source, and no scene of its own', () => {
    expect(outro).toBeUndefined();
    expect(trueStory!.words[0]).toBe('The firefighters stayed for nearly two weeks.');
    expect(trueStory!.facts).toHaveLength(3);
    for (const f of trueStory!.facts) expect(SOURCES.find((s) => s.n === f.source)?.url).toMatch(/^https:/);
  });
});
