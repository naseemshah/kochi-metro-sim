// SPDX-License-Identifier: GPL-3.0-or-later
//
// Which From and To stations go together on the first screen.
import { YARD_STATION_CODE } from './yardRoute';

export interface TripPick {
  /** Station codes. */
  from: string;
  to: string;
  /** Skip intermediate stations and drive straight from origin to destination. */
  nonStop?: boolean;
}

export type PickSide = 'from' | 'to';

/** A pick, and the station to bring back once the yard or the pink line is left again. */
export interface PickState extends TripPick {
  kept?: string;
}

const MUTTOM = 'MUTT';
const JLN = 'JLSD';
const ALUVA = 'ALVA';

/**
 * `blue` lists the Blue Line from end to end, `pink` the pink line from JLN Stadium on, `air` the airport line from
 * Aluva on. `open` tells which stations the player may use yet.
 */
export function createPickRules(blue: readonly string[], pink: readonly string[], air: readonly string[] = [], open: (code: string) => boolean = () => true) {
  const onBlue = new Set(blue);
  const onPink = new Set([JLN, ...pink]);
  const onAir = new Set([ALUVA, ...air]);

  /** Can one train run between the two, without a change? */
  function connects(a: string, b: string): boolean {
    if (a === b) return false;
    if (a === YARD_STATION_CODE || b === YARD_STATION_CODE) return a === MUTTOM || b === MUTTOM;
    return (onBlue.has(a) && onBlue.has(b)) || (onPink.has(a) && onPink.has(b)) || (onAir.has(a) && onAir.has(b));
  }

  /** The other end follows when it has to: the yard goes with Muttom, the pink line with JLN Stadium, the airport line with Aluva. */
  function choose(now: PickState, side: PickSide, code: string): PickState {
    const far: PickSide = side === 'from' ? 'to' : 'from';
    const next: PickState = { ...now, [side]: code };
    // Back from the yard or the pink line: so does the station that was given up for it
    const returning = onBlue.has(code) && !onBlue.has(now[side]);
    if (returning && now.kept && now.kept !== code) {
      next[far] = now.kept;
      delete next.kept;
      return next;
    }
    if (connects(code, now[far])) return next;
    if (!onBlue.has(code)) {
      next[far] = code === YARD_STATION_CODE ? MUTTOM : onPink.has(code) ? JLN : ALUVA;
      if (onBlue.has(now[far]) && now[far] !== next[far]) next.kept ??= now[far];
      return next;
    }
    const usable = blue.filter(open);
    const last = usable[usable.length - 1];
    next[far] = [now.kept, now[side], last, blue[0]].find((c) => c !== undefined && onBlue.has(c) && c !== code)!;
    delete next.kept;
    return next;
  }

  /** Yard trains have only one place to go, so that end cannot be changed. */
  const locked = (now: TripPick, side: PickSide): boolean =>
    now[side] !== YARD_STATION_CODE && now[side === 'from' ? 'to' : 'from'] === YARD_STATION_CODE;

  return { connects, choose, locked };
}

export type PickRules = ReturnType<typeof createPickRules>;
