// SPDX-License-Identifier: GPL-3.0-or-later
//
// Landmarks along the Pink Line: where each one stands. pinkPlan.ts turns the list into ground plans
// and pinkLandmarks.ts draws them.
//
// `way` is the OpenStreetMap outline a building stands on (ODbL). Where the map has none, `right` and
// `size` place it by eye beside its map pin. Heights are counted storeys or estimates: none is surveyed.
export interface PinkSite {
  key: string;
  /** Metres from JLN Stadium, and metres to the right going to Infopark (negative: left). */
  c: number;
  right: number;
  /** Height of the main block. */
  h: number;
  way?: number;
  /** Other mapped outlines that this building replaces. */
  also?: number[];
  /** Frontage and depth, where no outline is used. */
  size?: readonly [number, number];
  turn?: number;
  /** Share of the mapped rectangle that is built on, where the outline is far from square. */
  trim?: number;
  /** Ground kept clear all round, for forecourts and roadside boards. */
  pad?: number;
}

export const PINK_SITES: readonly PinkSite[] = [
  // --- Palarivattom ---
  { key: 'citysilks', c: 959, right: 40, h: 15, way: 798911730, pad: 3 },
  { key: 'ikkal', c: 1012, right: 18, h: 11.5, way: 798909277 },
  { key: 'luxo', c: 1061, right: 40, h: 12, size: [24, 34], pad: 4 },
  { key: 'chopstix', c: 1266, right: 26, h: 13, size: [18, 15] },
  { key: 'goldtower', c: 3189, right: 62, h: 64, way: 974785222 },
  // --- Padamugal and Kakkanad ---
  { key: 'bilal', c: 4281, right: 20, h: 14, way: 1223314655 },
  { key: 'milkyway', c: 4361, right: 71, h: 30, way: 802094904 },
  { key: 'petrol', c: 4402, right: 25, h: 5.6, size: [24, 14], pad: 3 },
  { key: 'civil', c: 5156, right: -296, h: 21, way: 947391571 },
  { key: 'parkresidency', c: 5253, right: -40, h: 36, way: 1453080763 },
  { key: 'saroj', c: 5423, right: 38, h: 15.5, way: 1455828746 },
  { key: 'voyager', c: 5447, right: -28, h: 21, size: [23, 17], also: [995762949], pad: 3.5 },
  { key: 'dlf', c: 5794, right: -186, h: 58, way: 899147083 },
  { key: 'dlf2', c: 5735, right: -253, h: 52, way: 1285279743 },
  { key: 'csez', c: 6031, right: 61, h: 40, way: 1223276884 },
  { key: 'sutherland', c: 6119, right: 84, h: 31, way: 1223275086 },
  { key: 'jail', c: 6530, right: -36, h: 5, size: [96, 34] },
  // --- Chittethukara ---
  { key: 'trinity1', c: 7056, right: -327, h: 52, way: 633558419 },
  { key: 'trinity2', c: 7018, right: -313, h: 52, way: 633558423 },
  { key: 'trinity3', c: 7019, right: -377, h: 58, way: 633558421 },
  { key: 'trinity4', c: 7041, right: -406, h: 58, way: 633558422 },
  { key: 'noel', c: 7102, right: 32, h: 44, way: 1205564107 },
  { key: 'mather', c: 7168, right: 55, h: 43, way: 1205564470 },
  { key: 'coralreef', c: 7207, right: -33, h: 19, way: 1525741205, pad: 3 },
  { key: 'aabasoft', c: 7692, right: 120, h: 21, way: 1223051879 },
  { key: 'galaxy', c: 7799, right: 176, h: 45, way: 953686447 },
  // --- Rajagiri and Infopark Expressway ---
  { key: 'sib', c: 8166, right: 97, h: 24, way: 313693720 },
  { key: 'rajagiricollege', c: 8201, right: 255, h: 20, way: 590644123 },
  { key: 'rajagirischool', c: 8431, right: 173, h: 15, way: 380396296 },
  { key: 'kinfra', c: 8884, right: 26, h: 8, size: [20, 4] },
  { key: 'blueberry', c: 8967, right: 30, h: 46, way: 812858796 },
  { key: 'callyb', c: 9076, right: 47, h: 11, way: 1360717948 },
  { key: 'clarion', c: 9105, right: 50, h: 33, way: 1360717949 },
  // --- Infopark ---
  { key: 'geo', c: 9484, right: 66, h: 26, way: 1549285490, trim: 0.8 },
  { key: 'courtyard', c: 9611, right: 69, h: 49, way: 1074703594 },
  { key: 'wtcb', c: 9676, right: 266, h: 36, way: 1095581943, trim: 0.84 },
  { key: 'athulya', c: 9756, right: -152, h: 24, way: 240226049 },
  { key: 'wtca', c: 9805, right: 205, h: 36, way: 1095581944, trim: 0.84 },
  { key: 'thapasya', c: 9801, right: -277, h: 24, way: 499782367 },
  { key: 'tcsb', c: 9863, right: -175, h: 27, way: 1150506074 },
  { key: 'tcsa', c: 9925, right: -124, h: 27, way: 1150506073 },
  { key: 'ibs', c: 9889, right: 128, h: 24, way: 1359792464 },
  { key: 'naviq', c: 9915, right: 109, h: 16, way: 1359792466 },
  { key: 'box1', c: 9925, right: -59, h: 18, way: 1359792463 },
  { key: 'box2', c: 10013, right: -62, h: 20, way: 239766054 },
  { key: 'lulu2', c: 10072, right: 78, h: 66, way: 1110794762 },
  { key: 'lulu1', c: 10193, right: 95, h: 36, way: 899184235 },
];
