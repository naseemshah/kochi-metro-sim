import { describe, expect, it } from 'vitest';
import type { StationData } from '../../types';
import { noseStopS } from '../berth';
import { HEADWAY_SEC, LineClock, boardMinutes, nextTrains, playerTrain } from '../describer';
import { DWELL_SEC } from '../trips';

const st = (code: string, more: Partial<StationData> = {}): StationData => ({ code, name: code, ...more }) as StationData;
const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((code, i) => st(code, { s: 100 + i * 1200, schedSec: i * 130 }));
const line = [a, b, c, d];

describe('the train the platforms announce', () => {
  it('goes to the last stop of the trip, and knows the stations a non-stop trip runs through', () => {
    const train = playerTrain({ stations: [a, c], routeStations: [a, b, c] })!;
    expect(train.dest).toBe(c);
    expect([...train.codes]).toEqual(['A', 'B', 'C']);
  });

  it('is not one to the yard', () => {
    expect(playerTrain({ stations: [a, st('YARD', { isYard: true })] })).toBeNull();
  });
});

describe('the booked times of a line', () => {
  for (const reversed of [false, true]) {
    const clock = new LineClock(line, reversed);
    const order = reversed ? line.slice().reverse() : line;
    const nose = (s: StationData): number => noseStopS(s, reversed);
    const dir = reversed ? -1 : 1;

    it(`count down all the way to a stop ${reversed ? 'backwards' : 'forwards'}, and on after it`, () => {
      let last = Infinity;
      for (let m = -200; m < 3800; m += 5) {
        const sec = clock.secTo(order[2].code, nose(order[0]) + dir * m);
        expect(sec).toBeLessThanOrEqual(last);
        last = sec;
      }
      expect(last).toBeLessThan(0);
    });

    it(`are those of the timetable while a train stands at a stop ${reversed ? 'backwards' : 'forwards'}`, () => {
      expect(clock.secTo(order[1].code, nose(order[1]))).toBeCloseTo(0);
      expect(clock.secTo(order[3].code, nose(order[1]))).toBeCloseTo(260);
      // A little past the mark it is still there, and further on it has left
      expect(clock.secTo(order[1].code, nose(order[1]) + dir * 12)).toBeCloseTo(0);
      expect(clock.secTo(order[1].code, nose(order[1]) + dir * 60)).toBeLessThan(-DWELL_SEC);
    });
  }
});

describe('train describers', () => {
  it('give each train its own destination, the second one seven minutes after', () => {
    expect(nextTrains([{ dest: b, sec: 50 }], d, 0)).toEqual([{ dest: b, min: 1 }, { dest: d, min: 8 }]);
  });

  it('say 0 while the train is there, and then move the next one up', () => {
    expect(nextTrains([{ dest: b, sec: 0 }], d, 0)).toEqual([{ dest: b, min: 0 }, { dest: d, min: 7 }]);
    expect(nextTrains([{ dest: b, sec: -40 }], d, 0)).toEqual([{ dest: d, min: 7 }, { dest: d, min: 14 }]);
  });

  it('show the two nearest of the real trains', () => {
    const sec = [900, -20, 400, 130];
    expect(nextTrains(sec.map((s) => ({ dest: d, sec: s })), d, 0).map((t) => t.min)).toEqual([3, 7]);
  });

  it('count down by the clock where no train is, and never say that one is there', () => {
    const shown = Array.from({ length: 2 * HEADWAY_SEC }, (_, t) => nextTrains([], d, t)[0].min);
    expect(new Set(shown)).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8]));
    for (let t = 1; t < shown.length; t++) expect(shown[t] <= shown[t - 1] || shown[t] - shown[t - 1] >= 6).toBe(true);
  });

  it('round up to whole minutes, until the train runs in', () => {
    expect([0, 14, 15, 60, 61, 420].map(boardMinutes)).toEqual([0, 0, 1, 1, 2, 7]);
  });
});
