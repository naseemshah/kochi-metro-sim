import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHALLENGES } from '../../challenges/registry';
import type { StationData, StationScore } from '../../types';
import { GOALS, LEVELS, challengeLevel, createStationLevels, levelAt, levelInfo, type TripRecord } from '../levels';
import { lastOpen, nextTrip } from '../nextTrip';
import { ProgressStore } from '../store';
import { scoreStationStop } from '../../sim/scoring';
import { bestStop, tipFor } from '../tips';

const blue = (JSON.parse(readFileSync('public/data/stations.json', 'utf8')) as StationData[]).map((s) => s.code);
const pink = ['PLJN', 'CVSJ', 'INFO'];
const air = ['THOT', 'AIRP'];
const levels = createStationLevels(blue, pink, air);

const memory = (start: Record<string, string> = {}) => {
  const data = { ...start };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
};
const stop = (stationCode: string, totalPts: number, over: Partial<StationScore> = {}): StationScore => ({
  stationIndex: 1, stationName: stationCode, stationNameMl: '', stationCode, stopErrorM: 5, scheduleDeltaSec: 40, stopPts: 25,
  punctualityPts: 25, comfortPts: 25, safetyPts: 25, totalPts, arrivalSec: 0, schedSec: 0, atpInterventions: 0, emergencyBrakes: 0, ...over,
});
const trip = (stops: StationScore[], over: Partial<TripRecord> = {}): TripRecord => ({
  stops, autoStops: new Set(), interventions: 1, rain: false, night: false, ...over,
});
const store = (points = 0, storage = memory()) => {
  if (points) storage.setItem('kochi_metro_progress_v1', JSON.stringify({ points, started: true }));
  return new ProgressStore(levels, { storage });
};

describe('levels', () => {
  it('opens at the promised points', () => {
    expect([0, 599, 600, 1799, 1800, 3000, 4499, 4500, 99999].map(levelAt)).toEqual([1, 1, 2, 2, 3, 4, 4, 5, 5]);
  });

  it('puts every station in a level', () => {
    expect([...blue.slice(0, 9)].every((c) => levels(c) === 1)).toBe(true);
    expect(levels('CGPP')).toBe(2);
    expect(levels('VYTL')).toBe(2);
    expect(levels('TYKD')).toBe(3);
    expect(levels('INFO')).toBe(4);
    expect(levels('YARD')).toBe(4);
    expect(levels('AIRP')).toBe(5);
  });

  it('names every challenge that can be played, once', () => {
    const named = LEVELS.flatMap((l) => l.challenges);
    expect(new Set(named).size).toBe(named.length);
    for (const c of CHALLENGES.filter((x) => x.play && !x.unavailable)) expect(named).toContain(c.id);
    expect(challengeLevel('diwali')).toBe(1);
  });

  it.each(['coach2', 'greymorning'] as const)('opens %s with the Pink Line, and at once where everything is open', (id) => {
    expect(levelInfo(challengeLevel(id)).points).toBe(3000);
    const at = (points: number, all = false): boolean => {
      const storage = memory({ kochi_metro_progress_v1: JSON.stringify({ points, started: true }) });
      return new ProgressStore(levels, { storage, all }).opensChallenge(id);
    };
    expect([at(2999), at(3000), at(0, true)]).toEqual([false, true, true]);
  });

  it('keeps the ends of every challenge that starts the trip within reach of its level', () => {
    // Diwali Sky is a ride with the autopilot, so the player may be ahead of the line there
    for (const c of CHALLENGES.filter((x) => x.play && !x.unavailable && x.id !== 'diwali')) {
      expect(Math.max(...c.stretch.map(levels)), c.id).toBeLessThanOrEqual(challengeLevel(c.id));
    }
  });

  it('offers only routes that its level opens, and has three goals for each', () => {
    for (const l of LEVELS) {
      for (const r of l.routes) expect(Math.max(levels(r.from), levels(r.to))).toBeLessThanOrEqual(l.n);
      expect(GOALS.filter((g) => g.level === l.n)).toHaveLength(3);
    }
  });
});

describe('points', () => {
  it('begins with the first drive to come', () => {
    const s = store();
    expect(s.isNew).toBe(true);
    expect(s.level).toBe(1);
    expect(s.finishFirstDrive([stop('PDPM', 84), stop('EDAP', 78)])).toBe(162);
    expect(s.isNew).toBe(false);
    expect(s.points).toBe(162);
    expect(s.goals().every((g) => !g.done && g.met === 0)).toBe(true);
  });

  it('keeps everything for the next visit', () => {
    const box = memory();
    const s = new ProgressStore(levels, { storage: box });
    s.finishFirstDrive([stop('PDPM', 84)]);
    s.finishTrip(trip([stop('MUTT', 80, { stopErrorM: 1 })]));
    const again = new ProgressStore(levels, { storage: box });
    expect(again.points).toBe(84 + 80 + 50);
    expect(again.isNew).toBe(false);
    expect(again.goals().find((g) => g.goal.id === 'within2')?.done).toBe(true);
  });

  it('gives half for a stop that was made before, and nothing for the autopilot or a missed one', () => {
    const s = store(1);
    expect(s.finishTrip(trip([stop('MUTT', 81)])).earned).toBe(81);
    const again = s.finishTrip(trip([stop('MUTT', 81)]));
    expect(again.earned).toBe(41);
    expect(again.halved).toBe(true);
    expect(s.finishTrip(trip([stop('CPPY', 90)], { autoStops: new Set(['CPPY']) })).earned).toBe(0);
    expect(s.finishTrip(trip([stop('CPPY', 0, { missed: true })])).earned).toBe(0);
    // Neither of those used up the full points
    expect(s.finishTrip(trip([stop('CPPY', 90)])).earned).toBe(90);
  });

  it('counts a goal over several trips and pays it once', () => {
    const s = store(1);
    const late = { scheduleDeltaSec: 5 };
    expect(s.finishTrip(trip([stop('PNCU', 50, late), stop('CPPY', 50, late)])).goals).toHaveLength(0);
    expect(s.goals().find((g) => g.goal.id === 'ontime3')?.met).toBe(2);
    const done = s.finishTrip(trip([stop('AATK', 50, late)]));
    expect(done.goals.map((g) => g.id)).toEqual(['ontime3']);
    expect(done.earned).toBe(100);
    expect(s.finishTrip(trip([stop('MUTT', 50, late)])).goals).toHaveLength(0);
  });

  it('asks for a whole trip where the train never braked itself', () => {
    const s = store(1);
    expect(s.finishTrip(trip([stop('PNCU', 50)], { interventions: 0 })).goals).toHaveLength(0);
    expect(s.finishTrip(trip([stop('CPPY', 50), stop('AATK', 50)], { interventions: 0 })).goals.map((g) => g.id)).toEqual(['nobrake']);
  });

  it('pays the difference for a better medal', () => {
    const s = store(1);
    expect(s.finishChallenge('boat', null, true)).toBe(0);
    expect(s.finishChallenge('boat', 'bronze', true)).toBe(300);
    expect(s.finishChallenge('boat', 'bronze', true)).toBe(0);
    expect(s.finishChallenge('boat', 'gold', true)).toBe(300);
    expect(s.finishChallenge('diwali', null, false)).toBe(200);
    expect(s.finishChallenge('diwali', null, false)).toBe(0);
  });

  it('announces each new level once', () => {
    const s = store(590);
    expect(s.news()).toEqual([]);
    s.finishTrip(trip([stop('MUTT', 80)]));
    expect(s.level).toBe(2);
    expect(s.news().map((l) => l.n)).toEqual([2]);
    s.announce(2);
    expect(s.news()).toEqual([]);
  });

  it('locks stations, trips and challenges', () => {
    const s = store(700);
    expect(s.opensTrip({ from: 'ALVA', to: 'VYTL' })).toBe(true);
    expect(s.opensTrip({ from: 'ALVA', to: 'TRPT' })).toBe(false);
    expect(s.opensChallenge('boat')).toBe(true);
    expect(s.opensChallenge('rescue')).toBe(false);
    expect(new ProgressStore(levels, { storage: null, all: true }).opensTrip({ from: 'ALVA', to: 'AIRP' })).toBe(true);
  });

  it('survives broken or blocked storage', () => {
    const bad = memory({ kochi_metro_progress_v1: '{"points":"lots","stops":5,"goals":[1],"announced":99}' });
    const s = new ProgressStore(levels, { storage: bad });
    expect(s.points).toBe(0);
    expect(s.isNew).toBe(true);
    const blocked = new ProgressStore(levels, { storage: { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); } } });
    expect(blocked.finishFirstDrive([stop('PDPM', 50)])).toBe(50);
  });

  it('says how far the next level is', () => {
    const s = store(1200);
    expect(s.next?.n).toBe(3);
    expect(s.share()).toBeCloseTo(0.5);
    expect(store(5000).next).toBeNull();
    expect(store(5000).share()).toBe(1);
  });
});

describe('the next trip', () => {
  const lines = [blue, ['JLSD', ...pink], ['ALVA', ...air]];
  const at = (n: number) => (c: string) => levels(c) <= n;
  it('goes on along the line, then turns back', () => {
    expect(nextTrip({ from: 'ALVA', to: 'MUTT' }, lines, at(1))).toEqual({ from: 'MUTT', to: 'EDAP' });
    expect(nextTrip({ from: 'MUTT', to: 'EDAP' }, lines, at(1))).toEqual({ from: 'EDAP', to: 'MUTT' });
    expect(nextTrip({ from: 'MUTT', to: 'EDAP' }, lines, at(2))).toEqual({ from: 'EDAP', to: 'VYTL' });
    expect(nextTrip({ from: 'EDAP', to: 'MUTT' }, lines, at(1))).toEqual({ from: 'MUTT', to: 'ALVA' });
    expect(nextTrip({ from: 'JLSD', to: 'INFO' }, lines, at(4))).toEqual({ from: 'INFO', to: 'JLSD' });
    expect(nextTrip({ from: 'MUTT', to: 'YARD' }, lines, at(4))).toEqual({ from: 'YARD', to: 'MUTT' });
  });
  it('finds the last open station', () => {
    expect(lastOpen(blue, 'ALVA', true, at(1))).toBe('EDAP');
    expect(lastOpen(blue, 'MUTT', false, at(1))).toBe('ALVA');
    expect(lastOpen(blue, 'EDAP', true, at(1))).toBeNull();
  });
});

describe('what Latha says', () => {
  it('praises the best stop and names one thing to work on', () => {
    const text = tipFor([stop('Muttom', 83), stop('Ambattukavu', 64, { stopPts: 16, stopErrorM: 4.8 })]);
    expect(text).toBe('Lovely stop at Muttom. At Ambattukavu, start braking a little earlier.');
  });
  it('says the train braked itself only when it did', () => {
    const drive = (atpInterventionsThisSeg: number, ebCountThisSeg: number, offM = 0.4): string => tipFor([scoreStationStop({
      station: { index: 2, name: 'Companypady', nameMl: '', code: 'CPPY', s: 1000, schedSec: 200 } as StationData,
      stopPosM: 1000 + offM, arrivalSec: 179, peakAbsJerkMs3: 1.2, atpInterventionsThisSeg, ebCountThisSeg,
    })]);
    expect(drive(1, 0)).toContain('had to brake itself');
    expect(drive(1, 1)).toContain('had to brake itself');
    expect(drive(0, 1)).toBe('Near Companypady you used the emergency brake. B3 is enough for a normal stop.');
    // A stop far from the board costs safety points too
    expect(drive(0, 0, 16)).toBe('At Companypady, start braking a little earlier.');
  });
  it('handles a missed stop, a perfect trip, an empty one and the autopilot', () => {
    expect(tipFor([stop('A', 90), stop('B', 0, { missed: true })])).toContain('ran past B');
    expect(tipFor([stop('A', 100), stop('B', 99)])).toContain('Every stop');
    expect(tipFor([])).not.toBe('');
    expect(tipFor([stop('A', 90)], true)).toContain('autopilot');
    expect(bestStop([stop('A', 0, { missed: true })])).toBeNull();
  });
});
