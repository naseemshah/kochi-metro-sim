import { describe, expect, it } from 'vitest';
import stationsJson from '../../../public/data/stations.json';
import { createPickRules } from '../../sim/tripPick';
import { nextChallenge } from '../../challenges/registry';
import { climb, rowsOf } from '../../ui/tripResult';
import { challengeLevel, createStationLevels } from '../levels';
import { stationGroups } from '../stationGroups';

const blue = (stationsJson as Array<{ code: string; name: string }>).map(({ code, name }) => ({ code, name }));
const list = (...codes: string[]) => codes.map((code) => ({ code, name: code }));
const [pink, air] = [list('PALA', 'KAKK', 'INFO'), list('THOT', 'NEDU', 'AIRP')];
const codes = (l: Array<{ code: string }>) => l.map((s) => s.code);
const levelOf = createStationLevels(codes(blue), codes(pink), codes(air));
const lines = { blue, pink, air, yard: { code: 'YARD', name: 'Muttom Yard' } };
const at = (level: number) => stationGroups(lines, level, levelOf);

describe('the station list', () => {
  it('shows what is open first, and what comes later below it', () => {
    const { open, locked } = at(1);
    expect(open.map((g) => g.title)).toEqual(['Open now']);
    expect(open[0].stations).toHaveLength(9);
    expect(codes(open[0].stations)).not.toContain('YARD');
    expect(locked.map((g) => [g.level, g.points])).toEqual([[2, 600], [3, 1800], [4, 3000], [5, 4500]]);
    expect(locked[0].lines).toHaveLength(3);
    expect(locked[0].more).toBe('and 8 more, to Vyttila');
    expect(locked[1].lines[0]).toMatch(/ to .*hrip/);
    expect(locked[3].lines).toEqual(['Phase 3: Airport Line']);
  });

  it('runs from the airport in the north to Thrippunithura, with the Pink Line after it', () => {
    const { open, locked } = at(5);
    expect(locked).toEqual([]);
    expect(open.map((g) => g.title)).toEqual(['Airport Line', 'Blue Line', 'Pink Line']);
    expect(codes(open[0].stations)).toEqual(['AIRP', 'NEDU', 'THOT']);
    const line = codes(open[1].stations);
    expect([line[0], line[line.length - 1]]).toEqual(['ALVA', 'TRPT']);
    expect(line[line.indexOf('MUTT') + 1]).toBe('YARD');
  });

  it('has the Pink Line and the yard, but not the airport, at level 4', () => {
    expect(at(4).open.map((g) => g.title)).toEqual(['Blue Line', 'Pink Line']);
    expect(at(4).locked).toHaveLength(1);
  });
});

describe('locks', () => {
  it('never leads the other end to a station that is not open', () => {
    const open = (code: string) => levelOf(code) <= 1;
    const rules = createPickRules(codes(blue), codes(pink), codes(air), open);
    const usable = codes(blue).filter(open);
    for (const from of usable) for (const to of usable) for (const side of ['from', 'to'] as const) for (const code of usable) {
      const next = rules.choose({ from, to }, side, code);
      expect(open(next.from) && open(next.to) && next.from !== next.to).toBe(true);
    }
  });

  it('offers the next challenge only if it is open', () => {
    const open = (level: number) => (id: Parameters<typeof challengeLevel>[0]) => challengeLevel(id) <= level;
    expect(nextChallenge('diwali', open(1))).toBeNull();
    expect(nextChallenge('diwali', open(2))).not.toBeNull();
  });
});

describe('the result screen', () => {
  it('breaks long trips into even rows', () => {
    expect(rowsOf([1, 2, 3, 4]).map((r) => r.length)).toEqual([4]);
    expect(rowsOf([...Array(8)]).map((r) => r.length)).toEqual([4, 4]);
    expect(rowsOf([...Array(24)], 8).map((r) => r.length)).toEqual([8, 8, 8]);
  });

  it('fills the bar by what the trip brought, and no further than the next level', () => {
    expect(climb(162, 346)).toMatchObject({ next: 2, left: 92 });
    const over = climb(500, 300);
    expect(over.left).toBe(0);
    expect(over.had + over.added).toBeCloseTo(1);
    expect(climb(5000, 100).next).toBeNull();
  });
});
