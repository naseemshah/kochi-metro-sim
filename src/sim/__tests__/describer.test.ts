import { describe, expect, it } from 'vitest';
import type { StationData } from '../../types';
import { nextTrain, playerTrain } from '../describer';

const st = (code: string, more: Partial<StationData> = {}): StationData => ({ code, name: code, ...more }) as StationData;
const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((code) => st(code));
const usual = { dest: d, min: 5 };

describe('train describers', () => {
  it('show where the player goes, one minute away, at every stop of the trip', () => {
    const train = playerTrain({ stations: [a, b, c] });
    for (const code of ['A', 'B', 'C']) expect(nextTrain(code, usual, train)).toEqual({ dest: c, min: 1 });
  });

  it('keep the usual train where the player does not come', () => {
    expect(nextTrain('D', usual, playerTrain({ stations: [a, b, c] }))).toBe(usual);
    expect(nextTrain('A', usual, null)).toBe(usual);
  });

  it('know the stations a non-stop trip runs through', () => {
    const train = playerTrain({ stations: [a, c], routeStations: [a, b, c] });
    expect(nextTrain('B', usual, train).dest).toBe(c);
  });

  it('do not announce a train to the yard', () => {
    expect(playerTrain({ stations: [a, st('YARD', { isYard: true })] })).toBeNull();
  });
});
