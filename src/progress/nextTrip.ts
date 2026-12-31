// SPDX-License-Identifier: GPL-3.0-or-later
//
// Which trip comes after this one: on along the line as far as it is open, then back the other way.
import type { TripPick } from '../sim/tripPick';
import { YARD_STATION_CODE } from '../sim/yardRoute';

/** `lines` are the station codes of each line in order; `open` says whether a station can be used. */
export function nextTrip(pick: TripPick, lines: ReadonlyArray<readonly string[]>, open: (code: string) => boolean): TripPick {
  const back: TripPick = { from: pick.to, to: pick.from };
  if (pick.to === YARD_STATION_CODE) return back;
  if (pick.from === YARD_STATION_CODE) return { from: pick.to, to: 'EDAP' };
  const line = lines.find((l) => l.includes(pick.from) && l.includes(pick.to));
  if (!line) return back;
  const usable = line.filter(open);
  const at = usable.indexOf(pick.to);
  const end = line.indexOf(pick.to) > line.indexOf(pick.from) ? usable.length - 1 : 0;
  return at === end || at < 0 ? back : { from: pick.to, to: usable[end] };
}

/** The furthest open station of a line from one of its stations, towards its end or its start; null at the end of what is open. */
export function lastOpen(line: readonly string[], from: string, towardsEnd: boolean, open: (code: string) => boolean): string | null {
  const step = towardsEnd ? 1 : -1;
  let last: string | null = null;
  for (let i = line.indexOf(from) + step; i >= 0 && i < line.length && open(line[i]); i += step) last = line[i];
  return last;
}
