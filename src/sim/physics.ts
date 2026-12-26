// SPDX-License-Identifier: GPL-3.0-or-later
import type { Notch } from '../types';

/** Fixed simulation timestep (60 Hz) */
export const FIXED_DT = 1 / 60;

/** As-built & DPR engineering constants */
export const TRAIN_CONSTANTS = {
  lengthM: 66.55,
  widthM: 2.7,
  heightM: 3.9,
  coachLengthM: 21.45,
  gapLengthM: 1.1,
  tareMassKg: 106_000,
  crushMassKg: 142_000,
  defaultMassKg: 124_000,
  maxOperatingSpeedKmh: 80,
  maxOperatingSpeedMs: 80 / 3.6,
  designSpeedKmh: 90,
  maxAccelMs2: 1.0,
  maxServiceBrakeMs2: 1.1,
  emergencyBrakeMs2: 1.3,
  monsoonBrakeFactor: 0.78,
  comfortJerkLimitMs3: 1.85,
  emergencyJerkLimitMs3: 3.2,
  gravityMs2: 9.81,
};

export interface PhysicsState {
  s: number; // Train front cab arc length (m) along Blue Line
  speedMs: number; // Speed magnitude (m/s), >= 0
  direction: 1 | -1; // 1 = Forward (F), -1 = Reverse / Set back (R)
  accelMs2: number; // Current longitudinal acceleration (m/s²)
  jerkMs3: number; // Current longitudinal jerk (m/s³)
  notch: Notch;
  doorsOpen: boolean;
  doorProgress: number; // 0 = fully closed, 1 = fully open
  doorTarget: 0 | 1;
  monsoon: boolean;
  massKg: number;
  atpBrakeActive: boolean;
  ebCount: number;
  peakAbsJerkMs3: number; // Within current inter-station segment
  totalPeakJerkMs3: number;
  holdingBrakeActive: boolean;
  distanceM: number;
  elapsedSec: number;
}

export interface PhysicsInput {
  notch: Notch;
  grade: number; // Rise/run fraction (e.g., +0.0195 = 1.95% uphill)
  atpIntervention: boolean;
  monsoon: boolean;
  maxS: number;
}

export function createInitialPhysicsState(startS: number): PhysicsState {
  return {
    s: startS,
    speedMs: 0,
    direction: 1,
    accelMs2: 0,
    jerkMs3: 0,
    notch: 0,
    doorsOpen: false,
    doorProgress: 0,
    doorTarget: 0,
    monsoon: false,
    massKg: TRAIN_CONSTANTS.defaultMassKg,
    atpBrakeActive: false,
    ebCount: 0,
    peakAbsJerkMs3: 0,
    totalPeakJerkMs3: 0,
    holdingBrakeActive: true,
    distanceM: 0,
    elapsedSec: 0,
  };
}

/** Maps master controller notch to traction/brake demand acceleration (m/s²). */
export function targetCommandAccel(notch: Notch, monsoon: boolean, speedMs: number): number {
  const c = TRAIN_CONSTANTS;
  const brakeFactor = monsoon ? c.monsoonBrakeFactor : 1.0;

  if (notch > 0) {
    // Realistic traction notch split with gentle power taper above ~45 km/h
    const frac = notch === 1 ? 0.36 : notch === 2 ? 0.68 : 1.0;
    const speedKmh = speedMs * 3.6;
    const powerTaper = speedKmh > 48 ? Math.max(0.45, 1 - ((speedKmh - 48) / 48) * 0.52) : 1.0;
    return c.maxAccelMs2 * frac * powerTaper;
  }
  if (notch === 0) {
    return 0;
  }
  if (notch === -4) {
    return -c.emergencyBrakeMs2 * (monsoon ? 0.88 : 1.0);
  }
  const brakeFrac = notch === -1 ? 0.34 : notch === -2 ? 0.67 : 1.0;
  return -c.maxServiceBrakeMs2 * brakeFrac * brakeFactor;
}

/** Computes passive rolling + aerodynamic drag deceleration (m/s²) — realistic low-friction metro steel wheels. */
function passiveResistance(speedMs: number): number {
  if (speedMs <= 0.01) return 0;
  // Authentic low-drag electric EMU rolling resistance (~0.031 m/s² at 80 km/h -> smooth long glides!)
  return 0.004 + 0.00022 * speedMs + 0.000045 * speedMs * speedMs;
}

/**
 * Advances 1D longitudinal train kinematics by one fixed timestep (`dt`).
 * Enforces door traction interlock, jerk limits, DPR gradients, monsoon adhesion,
 * and ATP brake intervention.
 */
export function stepPhysics(state: PhysicsState, input: PhysicsInput, dt: number = FIXED_DT): void {
  const c = TRAIN_CONSTANTS;
  state.monsoon = input.monsoon;
  state.elapsedSec += dt;

  // Animate doors smoothly (~2.2s open/close matching real Alstom sliding doors)
  const doorRate = 1 / 2.2;
  if (state.doorProgress < state.doorTarget) {
    state.doorProgress = Math.min(state.doorTarget, state.doorProgress + doorRate * dt);
  } else if (state.doorProgress > state.doorTarget) {
    state.doorProgress = Math.max(state.doorTarget, state.doorProgress - doorRate * dt);
  }
  state.doorsOpen = state.doorProgress > 0.01;

  // Determine effective notch
  const prevNotch = state.notch;
  let effectiveNotch: Notch = input.notch;

  if (effectiveNotch === -4 && prevNotch !== -4) {
    state.ebCount += 1;
  }
  state.notch = input.notch;

  // Door traction interlock: no traction allowed when doors are open or moving
  if (state.doorsOpen && effectiveNotch > 0) {
    effectiveNotch = 0;
  }

  // ATP intervention forces strong service braking (or EB if severely overspeed)
  state.atpBrakeActive = input.atpIntervention;
  if (input.atpIntervention && effectiveNotch > -3) {
    effectiveNotch = -3;
  }

  // Calculate commanded acceleration + environmental forces
  let targetAccel = targetCommandAccel(effectiveNotch, input.monsoon, state.speedMs);

  // When stopped with doors open or neutral/braking, engage holding brake to prevent rollback on grades
  const wantHold =
    state.speedMs <= 0.04 && (state.doorsOpen || effectiveNotch <= 0);
  state.holdingBrakeActive = wantHold;

  if (wantHold) {
    state.speedMs = 0;
    state.accelMs2 = 0;
    state.jerkMs3 = 0;
    return;
  }

  // Mass slight factor (heavier crush load reduces max accel subtly)
  if (targetAccel > 0) {
    const massScale = c.defaultMassKg / Math.max(90_000, state.massKg);
    targetAccel *= Math.max(0.85, Math.min(1.1, massScale));
  }

  // Grade component oriented to current travel direction (+grade uphill resists forward, assists reverse)
  const effectiveGrade = input.grade * state.direction;
  const gradeAccel = -c.gravityMs2 * Math.sin(Math.atan(effectiveGrade));
  const dragAccel = -passiveResistance(state.speedMs);

  const desiredTotalAccel = targetAccel + gradeAccel + dragAccel;

  // Crisp real-metro response: cutting power to Coast releases traction immediately (no lingering push),
  // while B1/B2/B3 brake firmly and EB engages sharply.
  const isEmergency = effectiveNotch === -4;
  const maxJerk = isEmergency
    ? c.emergencyJerkLimitMs3
    : input.atpIntervention
      ? 2.2
      : effectiveNotch === 0 && state.accelMs2 > 0
        ? 2.8
        : c.comfortJerkLimitMs3;

  const dAccel = desiredTotalAccel - state.accelMs2;
  const maxDelta = maxJerk * dt;
  const appliedDelta = Math.max(-maxDelta, Math.min(maxDelta, dAccel));
  const nextAccel = state.accelMs2 + appliedDelta;
  state.jerkMs3 = appliedDelta / dt;
  state.accelMs2 = nextAccel;

  // Track peak jerk (ignore tiny stop-snap or resting)
  if (state.speedMs > 0.3 && !isEmergency) {
    const absJ = Math.abs(state.jerkMs3);
    if (absJ > state.peakAbsJerkMs3) state.peakAbsJerkMs3 = absJ;
    if (absJ > state.totalPeakJerkMs3) state.totalPeakJerkMs3 = absJ;
  }

  // Semi-implicit Euler integration
  let nextSpeed = state.speedMs + state.accelMs2 * dt;
  if (nextSpeed < 0) {
    nextSpeed = 0;
    state.accelMs2 = 0;
    state.jerkMs3 = 0;
  }

  // Physical design speed ceiling (90 km/h forward; safe 25 km/h set-back limit in reverse)
  const absMaxSpeedMs = state.direction === -1 ? 25 / 3.6 : c.designSpeedKmh / 3.6;
  if (nextSpeed > absMaxSpeedMs) {
    nextSpeed = absMaxSpeedMs;
    if (state.accelMs2 > 0) state.accelMs2 = 0;
  }

  const ds = ((state.speedMs + nextSpeed) * 0.5) * dt * state.direction;
  const nextS = Math.max(0, Math.min(input.maxS, state.s + ds));
  state.distanceM += Math.abs(nextS - state.s);
  state.s = nextS;
  state.speedMs = nextSpeed;

  // Hard buffer stop clamp at either end of the line
  if ((state.s >= input.maxS || state.s <= 0) && state.speedMs > 0) {
    state.speedMs = 0;
    state.accelMs2 = 0;
    state.jerkMs3 = 0;
  }
}

/** Toggles travel direction between Forward (1) and Reverse/Set-back (-1) when stopped. */
export function toggleDirection(state: PhysicsState): boolean {
  if (state.speedMs > 0.15) return false;
  state.direction = state.direction === 1 ? -1 : 1;
  state.accelMs2 = 0;
  state.jerkMs3 = 0;
  return true;
}

/**
 * Helper to request opening or closing doors safely (only allowed near zero speed).
 */
export function setDoorCommand(state: PhysicsState, open: boolean): boolean {
  if (open) {
    if (state.speedMs > 0.25) return false;
    state.doorTarget = 1;
    return true;
  } else {
    state.doorTarget = 0;
    return true;
  }
}

/** Theoretical stopping distance from v0 (m/s) at constant decel (m/s²). */
export function stoppingDistanceM(speedMs: number, decelMs2: number): number {
  if (speedMs <= 0 || decelMs2 <= 0) return 0;
  return (speedMs * speedMs) / (2 * decelMs2);
}
