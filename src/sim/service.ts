// SPDX-License-Identifier: GPL-3.0-or-later
//
// Who may be aboard: trains to and from the yard run empty.
import type { StationData } from '../types';

export interface ServiceState {
  /** People are riding in the train. */
  riders: boolean;
  /** People may get on at the stop the train is at or heading for. */
  boarding: boolean;
  /** The line is shut for the night, with nobody on the platforms. */
  closed?: boolean;
}

/**
 * A train to the yard is empty for the whole run. A train out of the yard is empty until it has made
 * its first passenger stop, where people get on. `nextIdx` is the stop the train is at or heading for.
 */
export function serviceAt(stations: ReadonlyArray<Pick<StationData, 'isYard'>>, nextIdx: number): ServiceState {
  if (stations[stations.length - 1]?.isYard) return { riders: false, boarding: false };
  if (stations[0]?.isYard) return { riders: nextIdx > 1, boarding: true };
  return { riders: true, boarding: true };
}
