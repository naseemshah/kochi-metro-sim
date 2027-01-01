// SPDX-License-Identifier: GPL-3.0-or-later
//
// The key beside the power handle. A train that has stood in Muttom Yard is switched off, and nothing
// on its desk answers until the driver turns the key. At a platform the train is already running.
import type { StartedTrip } from './trips';
import { YARD_STATION_CODE } from './yardRoute';

/** Whether a trip begins in the yard, in an ordinary ride or a challenge, and not further along. */
export function startsSwitchedOff({ trip, s }: Pick<StartedTrip, 'trip' | 's'>): boolean {
  const first = trip.stations[0];
  return first.code === YARD_STATION_CODE && Math.abs(s - first.s) < 20;
}

export class TrainKey {
  private isOn = true;

  get on(): boolean {
    return this.isOn;
  }

  /** A trip begins. Null for a train that is running whatever the trip, as behind the first screen. */
  begin(start: Pick<StartedTrip, 'trip' | 's'> | null): void {
    this.isOn = !start || !startsSwitchedOff(start);
  }

  /** True if this switched the train on. Once on it stays on until the next trip. */
  turn(): boolean {
    if (this.isOn) return false;
    this.isOn = true;
    return true;
  }
}
