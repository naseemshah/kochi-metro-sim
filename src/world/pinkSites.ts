// SPDX-License-Identifier: GPL-3.0-or-later
export interface PinkSite {
  key: string;
  c: number;
  right: number;
  way?: number;
  also?: number[];
  size?: readonly [number, number];
  turn?: number;
  pad?: number;
}
export const PINK_SITES: readonly PinkSite[] = [];
