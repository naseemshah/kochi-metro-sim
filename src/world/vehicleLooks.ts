// SPDX-License-Identifier: GPL-3.0-or-later
//
// Paints and liveries of the road vehicles. The colour number given to a vehicle model picks from these.

/** Car paints, and how common each is on the road. */
export const CAR_PAINTS: ReadonlyArray<readonly [number, number]> = [
  [0xf8fafc, 6], [0xcbd5e1, 5], [0x1e293b, 2], [0x0284c7, 2], [0xdc2626, 3], [0x0d9488, 0.6], [0xf59e0b, 0.8], [0x475569, 4],
  [0x7f1d1d, 1.6], [0x8c7b66, 1.6], [0x9ca3af, 4], [0x14171b, 2], [0x1e3a8a, 1.6], [0xe9e2d2, 2],
];

export interface AutoLivery {
  body: number;
  hood: number;
  /** Windscreen frame and bars. */
  frame: number;
}

export const AUTO_LIVERIES: readonly AutoLivery[] = [
  { body: 0x0f766e, hood: 0xfacc15, frame: 0xfacc15 },
  { body: 0x181e24, hood: 0xfacc15, frame: 0xfacc15 },
  // Kochi Metro's electric feeder autos: sky blue with a navy canopy
  { body: 0x93cdee, hood: 0x1b2338, frame: 0x93cdee },
];
/** Sticker across the top of the windscreen; 0 for none. */
export const AUTO_STICKERS = [0xf4f4f0, 0, 0xc62828, 0x1d4ed8, 0x15803d] as const;
export const AUTO_LOOKS = AUTO_LIVERIES.length * AUTO_STICKERS.length;

/** Outlines in [forward, up] painted on both sides of a bus. */
export type SidePanel = { color: number; outline: ReadonlyArray<readonly [number, number]> };

export interface BusLivery {
  lower: number;
  belt: number;
  roof: number;
  /** Paint round the windscreen and the window posts; without it the windows are one dark band. */
  posts?: number;
  /** Paint of the front below the windscreen, from the bottom up: [colour, height it reaches]. */
  front: ReadonlyArray<readonly [number, number]>;
  sides: readonly SidePanel[];
  /** Box of the air conditioner on the roof. */
  pod?: number;
  /** Lit destination board instead of a painted one. */
  led: boolean;
}

const LOW = 0.44;
const BELT = 1.71;

/** A curved band: `top` and `bottom` give its edges along the side. */
function band(from: number, to: number, bottom: (t: number) => number, top: (t: number) => number): Array<[number, number]> {
  const n = 14;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) pts.push([from + ((to - from) * i) / n, bottom(i / n)]);
  for (let i = n; i >= 0; i--) pts.push([from + ((to - from) * i) / n, top(i / n)]);
  return pts;
}
const ease = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

const CREAM = 0xe8ca74;
const KSRTC_RED = 0xa3141f;
const FAST_RED = 0xb3161c;
const FAST_CREAM = 0xf0d488;
const ORANGE = 0xf28a1a;
const SKY = 0x35a3dc;
const ROYAL = 0x1f56b0;

export const BUS_LIVERIES: readonly BusLivery[] = [
  { lower: 0xb91c1c, belt: 0xf5efe6, roof: 0xf5efe6, pod: 0xf5efe6, front: [], sides: [], led: true },
  { lower: 0x0e7490, belt: 0xf5efe6, roof: 0xf5efe6, pod: 0xf5efe6, front: [], sides: [], led: true },
  // KSRTC, older body: red with a cream wave that sweeps up from the rear wheel to the windows
  {
    lower: KSRTC_RED, belt: KSRTC_RED, roof: CREAM, posts: CREAM, front: [[KSRTC_RED, 1.3], [CREAM, BELT]], led: false,
    sides: [{
      color: CREAM,
      outline: band(-4.4, 3.3, (t) => mix(LOW, BELT - 0.06, ease((t - 0.27) / 0.5) * 0.72 + 0.28 * Math.max(0, (t - 0.27) / 0.73)), (t) => mix(LOW + 0.03, BELT, ease(t / 0.3))),
    }],
  },
  // KSRTC Fast Passenger, newer body: red front and roof, cream along the side over a red hump
  {
    lower: FAST_RED, belt: FAST_RED, roof: FAST_RED, front: [[FAST_CREAM, 0.62], [FAST_RED, 0.86], [FAST_CREAM, 1.06], [FAST_RED, BELT]], led: false,
    sides: [
      { color: FAST_CREAM, outline: band(-4.78, 4.78, (t) => 1.0 + 0.36 * Math.pow(Math.sin(Math.PI * Math.max(0, Math.min(1, (t - 0.2) / 0.55))), 2) - 0.2 * ease((t - 0.7) / 0.3), (t) => mix(BELT, 1.0, ease((t - 0.62) / 0.38))) },
      { color: 0xf2a71b, outline: band(-4.78, 4.78, () => 0.93, () => 0.985) },
    ],
  },
  // KSRTC low-floor air-conditioned: orange, with white strokes ahead of the rear wheel and at the back
  {
    lower: ORANGE, belt: ORANGE, roof: ORANGE, pod: 0xf4f4f0, front: [[0xe8661a, BELT]], led: true,
    sides: [0, 0.42].flatMap((d) => [-0.9, -4.5].map((z) => ({
      color: 0xfbfaf6,
      outline: band(z + d, z + d + 1.5, (t) => 0.62 + d * 0.3 + 0.75 * Math.pow(1 - t, 2.2), (t) => 0.7 + d * 0.3 + 0.88 * Math.pow(1 - t, 1.7)),
    }))),
  },
  // KSRTC Malabar: white above sky blue, with two darker blue lines and black round the windows
  {
    lower: 0xf3f1ec, belt: 0xf3f1ec, roof: 0xf3f1ec, posts: 0x23272c, front: [[SKY, 0.78], [ROYAL, 0.86], [0xf3f1ec, BELT]], led: false,
    sides: [
      { color: SKY, outline: [[-4.78, LOW], [4.78, LOW], [4.78, 0.8], [-4.78, 0.8]] },
      { color: ROYAL, outline: [[-4.78, 0.86], [4.78, 0.86], [4.78, 0.93], [-4.78, 0.93]] },
      { color: ROYAL, outline: [[-4.78, 1.1], [4.1, 1.1], [4.1, 1.24], [-4.78, 1.24]] },
    ],
  },
];
export const BUS_LOOKS = BUS_LIVERIES.length;
