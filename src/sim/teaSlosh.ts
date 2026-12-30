// SPDX-License-Identifier: GPL-3.0-or-later
//
// Tea in a glass. The rules and the picture both use the surface worked out here, so the tea goes over
// the rim when, where and only while it is seen to stand above it.

/**
 * The inside of the glass, m: heights above the saucer's foot, and the radius at the foot and at the rim. It is a
 * wide, shallow cup with sloping sides: the wider it is for its depth, the more of the tea a given lean throws out.
 */
export const GLASS = { footY: 0.012, floorY: 0.018, rimY: 0.073, footR: 0.0228, rimR: 0.045, fullY: 0.0635 };

export const SLOSH = {
  /**
   * The real tilt is a few millimetres and hard to see from the driver's seat. The tea therefore moves as it
   * would under a weaker pull of gravity, m/s²: it leans further, and swings and falls slower to match.
   */
  gravity: 9.81 / 2.7,
  /** The part of critical damping: a push dies away in a few swings. */
  damping: 0.07,
  /** Flow over a sharp edge, as over a weir: this times depth to the power 1.5, for each metre of rim. */
  weir: 0.6 * (2 / 3) * Math.sqrt((2 * 9.81) / 2.7),
};

/** Points round the rim at which the flow is worked out. */
const RIM_POINTS = 32;
const RIM = Array.from({ length: RIM_POINTS }, (_, i) => {
  const a = (i / RIM_POINTS) * Math.PI * 2;
  return { x: Math.cos(a), z: Math.sin(a) };
});

export const glassRadius = (y: number): number =>
  GLASS.footR + ((GLASS.rimR - GLASS.footR) * (y - GLASS.footY)) / (GLASS.rimY - GLASS.footY);

const taper = (GLASS.rimR - GLASS.footR) / (GLASS.rimY - GLASS.footY);
const floorCube = glassRadius(GLASS.floorY) ** 3;
const fullCube = glassRadius(GLASS.fullY) ** 3;
/** A full glass, m³. */
const FULL_M3 = (Math.PI * (fullCube - floorCube)) / (3 * taper);

/** Height of the surface at rest with this much tea, in per cent of a full glass. The glass is wider at the top. */
export function teaLevel(tea: number): number {
  const r = Math.cbrt(floorCube + (Math.max(0, tea) / 100) * (fullCube - floorCube));
  return GLASS.footY + (r - GLASS.footR) / taper;
}

/** How steep the surface has to be for the tea to reach the rim. */
export const slopeToRim = (tea: number): number => (GLASS.rimY - teaLevel(tea)) / GLASS.rimR;

export interface Surface {
  /** Slope of the surface: up towards the back of the cab, and up towards its left. */
  along: number;
  alongRate: number;
  across: number;
  acrossRate: number;
}

/** Moves the surface on under a push, m/s²: `back` presses the tea to the back, `left` to the left. */
export function stepSurface(s: Surface, tea: number, push: { back: number; left: number }, dt: number): void {
  const level = teaLevel(tea);
  // First swing of a round glass. It hardly depends on the depth until there is little left.
  const k = 1.841 / glassRadius(level);
  const w2 = SLOSH.gravity * k * Math.tanh(k * Math.max(0.004, level - GLASS.floorY));
  const drag = 2 * SLOSH.damping * Math.sqrt(w2);
  s.alongRate += (w2 * (push.back / SLOSH.gravity - s.along) - drag * s.alongRate) * dt;
  s.along += s.alongRate * dt;
  s.acrossRate += (w2 * (push.left / SLOSH.gravity - s.across) - drag * s.acrossRate) * dt;
  s.across += s.acrossRate * dt;
}

/** Per cent of a full glass that runs over the rim in a second. Nothing does while the surface stays below it. */
export function overflow(s: Pick<Surface, 'along' | 'across'>, tea: number): number {
  if (tea <= 0 || Math.hypot(s.along, s.across) <= slopeToRim(tea)) return 0;
  const gap = GLASS.rimY - teaLevel(tea);
  let flow = 0;
  for (const p of RIM) {
    const over = (p.z * s.along - p.x * s.across) * GLASS.rimR - gap;
    if (over > 0) flow += over ** 1.5;
  }
  const edge = (2 * Math.PI * GLASS.rimR) / RIM_POINTS;
  return ((flow * edge * SLOSH.weir) / FULL_M3) * 100;
}
