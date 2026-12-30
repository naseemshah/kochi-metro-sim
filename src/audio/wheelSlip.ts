// SPDX-License-Identifier: GPL-3.0-or-later
//
// What a train on slippery rail sounds like. Under power the wheels run away from the train and the motor
// note climbs with them, until the control cuts the power, lets them catch and tries again. Under the brake
// the wheels slow down too far, and the brakes let go for a moment with a puff of air. Neither keeps time.
import type { MotorSound } from './motorSound';

/** Seconds from one loss of grip to the next. Uneven, so that no beat is heard. */
const CYCLES = [0.95, 0.7, 1.15, 0.8, 1.3, 0.65, 1.05];
/** Brakes are let go and put back faster than power is. */
const BRAKE_PACE = 0.75;
/** The part of a cycle in which the grip is lost; in the rest the control lets the wheels catch. */
const LOSING = 0.7;

export interface Slip {
  kind: 'power' | 'brake' | null;
  /** How far the wheels are from the speed of the train, 0 to 1. */
  loose: number;
  /** The control has cut the power or let the brakes go. */
  eased: boolean;
}

export const HOLDING: Slip = { kind: null, loose: 0, eased: false };

export class WheelSlip {
  private kind: Slip['kind'] = null;
  private at = 0;
  private cycle = 0;

  step(dt: number, sliding: boolean, braking: boolean): Slip {
    if (!sliding) {
      this.kind = null;
      return HOLDING;
    }
    const kind = braking ? 'brake' : 'power';
    if (kind !== this.kind) {
      this.kind = kind;
      this.at = 0;
      this.cycle++;
    } else this.at += dt;
    const length = () => CYCLES[this.cycle % CYCLES.length] * (braking ? BRAKE_PACE : 1);
    while (this.at >= length()) {
      this.at -= length();
      this.cycle++;
    }
    const k = this.at / length();
    const eased = k >= LOSING;
    return { kind, eased, loose: eased ? (1 - k) / (1 - LOSING) : Math.sin((k / LOSING) * (Math.PI / 2)) };
  }
}

export interface SlipSound extends MotorSound {
  /** Steel dragged over wet steel. */
  scrapeLevel: number;
  /** Air let out of the brakes. */
  airLevel: number;
}

/** Bends the usual sound of the motors and brakes to what the wheels do; without a slide it is left alone. */
export function slipSound(m: MotorSound, slip: Slip): SlipSound {
  const { kind, loose, eased } = slip;
  if (kind === 'power') {
    return { ...m, powerHz: m.powerHz * (1 + 0.32 * loose), powerLevel: Math.min(0.1, m.powerLevel * (eased ? 0.35 : 1.1 + 0.9 * loose)), scrapeLevel: 0, airLevel: 0 };
  }
  if (kind === 'brake') {
    const held = eased ? 0.15 : 1;
    return {
      ...m, regenHz: m.regenHz * (1 - 0.2 * loose), regenLevel: m.regenLevel * held, padLevel: m.padLevel * held,
      scrapeLevel: eased ? 0 : 0.22 * loose * loose, airLevel: eased ? 1.5 * loose : 0,
    };
  }
  return { ...m, scrapeLevel: 0, airLevel: 0 };
}
