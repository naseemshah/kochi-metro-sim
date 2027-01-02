// SPDX-License-Identifier: GPL-3.0-or-later
//
// One trip on a line that may still be locked, from a link on a guide page (/?try=pink). Each browser gets one,
// whatever the line. It brings no points and opens nothing, so it is kept apart from the progress.
import type { TripPick } from '../sim/tripPick';

const KEY = 'kochi_metro_free_trip_v1';

/** By the name in the link: a few minutes each, on a part worth seeing. */
export const FREE_TRIPS: Readonly<Record<string, TripPick>> = {
  blue: { from: 'EDAP', to: 'JLSD' },
  pink: { from: 'JLSD', to: 'PDML' },
  airport: { from: 'KRYD', to: 'AIRP' },
};

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** The trip that a link asks for, or null if there is none by that name or this browser has had its one. */
export function freeTrip(name: string | null, storage: Storage | null): TripPick | null {
  if (name === null || !Object.hasOwn(FREE_TRIPS, name)) return null;
  try {
    if (storage?.getItem(KEY)) return null;
  } catch {
    // Storage can be blocked; it cannot be counted then
  }
  return FREE_TRIPS[name];
}

/** Once the train stands at the platform, so that a page that failed to load does not use it up. */
export function useUpFreeTrip(storage: Storage | null): void {
  try {
    storage?.setItem(KEY, '1');
  } catch {
    // As above
  }
}
