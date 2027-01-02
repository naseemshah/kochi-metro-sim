// SPDX-License-Identifier: GPL-3.0-or-later
//
// What the motors and brakes sound like. Pulling away is one clean whine that climbs evenly from a stand to
// full speed, with no steps in it; electric braking is a deeper note that falls with the speed; the pads
// take over just before the train stops.
import { TRAIN_CONSTANTS, tractionLimitMs2 } from '../sim/physics';

export interface DriveState {
  /** What the motors and brakes do to the train, m/s²: + pulling, - braking. Not its net acceleration. */
  effortMs2: number;
  /** The part of the braking done by the motors, m/s², >= 0. */
  regenMs2: number;
  /** Friction brake pressure, bar. */
  brakeBar: number;
}

export interface MotorSound {
  powerHz: number;
  powerLevel: number;
  regenHz: number;
  regenLevel: number;
  padLevel: number;
}

/** The whine at a stand, and how much it climbs with each km/h. */
const WHINE_HZ = 192;
const WHINE_HZ_PER_KMH = 9.5;
/** Running with next to no effort, the inverters are only just audible. */
const IDLE = 0.06;
const WHINE_LEVEL = 0.1;

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

export function motorSound(speedMs: number, drive: DriveState): MotorSound {
  const kmh = speedMs * 3.6;
  const rolling = clamp01(speedMs / 1.2);
  const braking = drive.effortMs2 < 0;
  // Against what the motors can give at this speed, or full power would fade as the train gets faster
  const pull = clamp01(drive.effortMs2 / tractionLimitMs2(speedMs));
  const regen = clamp01(drive.regenMs2);
  // The idle note gives way to the brakes little by little, so nothing jumps as the effort passes zero
  const work = IDLE * clamp01(1 + drive.effortMs2 / 0.2) + (1 - IDLE) * pull;
  const swell = 0.7 + 0.3 * clamp01(speedMs / TRAIN_CONSTANTS.maxOperatingSpeedMs);
  return {
    powerHz: WHINE_HZ + kmh * WHINE_HZ_PER_KMH,
    powerLevel: WHINE_LEVEL * work * swell * rolling,
    regenHz: 70 + kmh * 4.2,
    regenLevel: braking ? regen * 0.1 * rolling : 0,
    // The pads are loudest at walking pace, and quiet again as the wheels stop turning
    padLevel: braking ? Math.min(1, drive.brakeBar / 2) * 0.35 * rolling * Math.max(0.25, 1 - kmh / 40) : 0,
  };
}
