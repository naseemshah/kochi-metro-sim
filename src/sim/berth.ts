// SPDX-License-Identifier: GPL-3.0-or-later
//
// Where trains stand at a platform. A train stops with its nose at the far end of the platform in
// its own direction of travel, and the starter signal stands just past that end. `StationData.s` is
// the nose of a stopped forward (Aluva to Thrippunithura) train.
import type { StationData } from '../types';
import { TRAIN_CONSTANTS } from './physics';

/** Nose of a stopped train to the end of the platform. */
export const NOSE_TO_PLATFORM_END_M = 1.5;
/** End of the platform to the starter signal. */
export const SIGNAL_PAST_PLATFORM_M = 2.5;
export const PLATFORM_LENGTH_M = TRAIN_CONSTANTS.lengthM + 54;

/** The two ends of a platform, along the line. */
export function platformEnds(st: Pick<StationData, 's'>): { from: number; to: number } {
  const to = st.s + NOSE_TO_PLATFORM_END_M;
  return { from: to - PLATFORM_LENGTH_M, to };
}

/** Nose of a stopped train, for either direction of travel along the line. */
export function noseStopS(st: Pick<StationData, 's'>, reversed: boolean): number {
  return reversed ? platformEnds(st).from + NOSE_TO_PLATFORM_END_M : st.s;
}

/** Starter signal for either direction. */
export function starterSignalS(st: Pick<StationData, 's'>, reversed: boolean): number {
  const { from, to } = platformEnds(st);
  return reversed ? from - SIGNAL_PAST_PLATFORM_M : to + SIGNAL_PAST_PLATFORM_M;
}
