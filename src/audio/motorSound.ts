// SPDX-License-Identifier: GPL-3.0-or-later
//
// What the motors and brakes sound like. Pulling away is a clean whine that climbs with speed; electric
// braking is a rougher, deeper note that falls with it; the pads take over just before the train stops.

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

/** Running with next to no effort, the inverters are only just audible. */
const IDLE = 0.006;

export function motorSound(speedMs: number, drive: DriveState): MotorSound {
  const kmh = speedMs * 3.6;
  const moving = speedMs > 0.25;
  const rolling = Math.min(1, speedMs / 1.2);
  const braking = drive.effortMs2 < 0;
  const pull = Math.min(1, Math.max(0, drive.effortMs2));
  const regen = Math.min(1, Math.max(0, drive.regenMs2));
  return {
    powerHz: kmh < 24 ? 190 + kmh * 18 : 420 + (kmh - 24) * 9.5,
    powerLevel: moving && !braking && kmh < 78 ? Math.min(0.1, (IDLE + pull * 0.094) * rolling) : 0,
    regenHz: 70 + kmh * 4.2,
    regenLevel: moving && braking ? regen * 0.085 * rolling : 0,
    // The pads are loudest at walking pace, and quiet again as the wheels stop turning
    padLevel: moving && braking ? Math.min(1, drive.brakeBar / 2) * 0.5 * rolling * Math.max(0.25, 1 - kmh / 40) : 0,
  };
}
