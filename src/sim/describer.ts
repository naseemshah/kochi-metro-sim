// SPDX-License-Identifier: GPL-3.0-or-later
//
// What the train describers over the platforms show: where the next train goes, and in how many minutes it comes.
import type { StationData } from '../types';

/** The player's train, as the platforms on its way announce it. */
export interface PlayerTrain {
  dest: StationData;
  /** Codes of the stations on its way, those it runs through on a non-stop trip included. */
  codes: ReadonlySet<string>;
}

/** The player's train is always the next one. */
export const PLAYER_TRAIN_MIN = 1;

/** Null for a trip into the yard or a turnback, which takes no passengers. */
export function playerTrain(trip: { stations: StationData[]; routeStations?: StationData[] }): PlayerTrain | null {
  const list = trip.routeStations ?? trip.stations;
  const dest = list[list.length - 1];
  return !dest || dest.isYard ? null : { dest, codes: new Set(list.map((st) => st.code)) };
}

/** The next train on one platform: the player's if it comes this way, else the usual one to the end of the line. */
export function nextTrain(
  code: string,
  usual: { dest: StationData; min: number },
  player: PlayerTrain | null
): { dest: StationData; min: number } {
  return player?.codes.has(code) ? { dest: player.dest, min: PLAYER_TRAIN_MIN } : usual;
}
