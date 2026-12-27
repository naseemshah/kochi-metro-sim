// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Kaniyampuzha where the line passes it before Petta. The map data only has a small piece of it
// further out, so its bed between the bridge abutments (landmarks.ts, #19) is drawn here by hand.
import type { TrackSpline } from '../sim/spline';

/** Metres along the line and to the right of it, round the water. */
const BANK: ReadonlyArray<readonly [number, number]> = [
  [24793, -17], [24791, -40], [24786, -66], [24780, -96], [24776, -130], [24775, -164], [24779, -198], [24787, -232], [24794, -262], [24797, -292],
  [24866, -294], [24862, -262], [24853, -232], [24846, -200], [24844, -166], [24848, -132], [24857, -98], [24865, -68], [24869, -42], [24870, -17],
];
export const RIVER_S = 24830;

/** In the form of the map's own waters: where along the line, then x and z of each corner. */
export function kaniyampuzha(spline: TrackSpline): [number, number[]] {
  return [RIVER_S, BANK.flatMap(([s, right]) => {
    const p = spline.sampleAt(s);
    return [p.x + p.rx * right, p.z + p.rz * right];
  })];
}
