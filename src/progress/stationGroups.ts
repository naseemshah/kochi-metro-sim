// SPDX-License-Identifier: GPL-3.0-or-later
//
// The station list on the home screen: what is open, in the order it lies on the ground, and below it what comes later.
import { YARD_STATION_CODE } from '../sim/yardRoute';
import { LEVELS, type StationLevels } from './levels';

export interface ListedStation { code: string; name: string }
export interface StationGroup {
  title: string;
  /** To the right of the title. */
  note: string;
  stations: ListedStation[];
}
export interface LockedGroup {
  level: number;
  points: number;
  /** Stations or stretches, each on a line with a lock. */
  lines: string[];
  more: string;
}

export interface Lines {
  /** Aluva to Thrippunithura, JLN Stadium's branch, and Aluva's branch, each going out from Aluva or its junction. */
  blue: readonly ListedStation[];
  pink: readonly ListedStation[];
  air: readonly ListedStation[];
  yard: ListedStation;
}

const NAMED = 3;

export function stationGroups(lines: Lines, level: number, levelOf: StationLevels): { open: StationGroup[]; locked: LockedGroup[] } {
  const usable = (list: readonly ListedStation[]): ListedStation[] => list.filter((s) => levelOf(s.code) <= level);
  const yard = levelOf(YARD_STATION_CODE) <= level;
  const blue = usable(lines.blue).flatMap((s) => (s.code === 'MUTT' && yard ? [s, lines.yard] : [s]));
  const pink = usable(lines.pink);
  // From north to south: the airport is the northern end
  const air = usable(lines.air).reverse();
  const open: StationGroup[] = [];
  if (air.length) open.push({ title: 'Airport Line', note: 'Phase 3', stations: air });
  open.push(pink.length || air.length ? { title: 'Blue Line', note: 'Phase 1', stations: blue } : { title: 'Open now', note: '', stations: blue });
  if (pink.length) open.push({ title: 'Pink Line', note: 'Phase 2', stations: pink });

  const locked: LockedGroup[] = [];
  for (const l of LEVELS) {
    if (l.n <= level) continue;
    const own = lines.blue.filter((s) => levelOf(s.code) === l.n);
    const group = { level: l.n, points: l.points };
    if (!own.length) locked.push({ ...group, lines: [`Phase ${l.phase}: ${l.name}`], more: '' });
    else if (l.n > level + 1) locked.push({ ...group, lines: [`${own[0].name} to ${own[own.length - 1].name}`], more: '' });
    else {
      const rest = own.length - NAMED;
      locked.push({ ...group, lines: own.slice(0, NAMED).map((s) => s.name), more: rest > 0 ? `and ${rest} more, to ${own[own.length - 1].name}` : '' });
    }
  }
  return { open, locked };
}
