// SPDX-License-Identifier: GPL-3.0-or-later
//
// Longitudinal train dynamics.
//
// The model is force based and split the way a real metro drive is:
//
//   master controller -> jerk-limited demand -> traction / brake effort -> F = m·a -> v -> s
//
//  1. DEMAND   Each notch asks for an acceleration. The demand ramps at a limited jerk, so
//              the train never lurches between notches.
//  2. EFFORT   Traction follows a constant-force / constant-power curve. Braking blends
//              regenerative (motors) with friction (cylinders), friction taking over near 0.
//              The drive also corrects for load and for most of the gradient, which is what
//              makes a notch feel the same uphill, downhill and on the level.
//  3. FORCES   Davis running resistance + curve resistance + gradient. The gradient is
//              averaged over the whole 66 m train, not read at the nose.
//  4. STATE    Semi-implicit Euler at a fixed 60 Hz.
import type { Notch } from '../types';

/** Fixed simulation timestep (60 Hz) */
export const FIXED_DT = 1 / 60;

export const TRAIN_CONSTANTS = {
  lengthM: 66.55,
  widthM: 2.7,
  heightM: 3.9,
  coachLengthM: 21.45,
  gapLengthM: 1.1,
  tareMassKg: 106_000,
  crushMassKg: 142_000,
  defaultMassKg: 124_000,
  /** Wheelsets, gears and rotors add this fraction of tare to the inertia. */
  rotaryInertiaFactor: 0.08,
  maxOperatingSpeedKmh: 80,
  maxOperatingSpeedMs: 80 / 3.6,
  designSpeedKmh: 90,
  maxAccelMs2: 1.0,
  maxServiceBrakeMs2: 1.1,
  emergencyBrakeMs2: 1.3,
  monsoonBrakeFactor: 0.78,
  /** Above this speed the motors are power limited and effort falls as 1/v. */
  baseSpeedMs: 38 / 3.6,
  /** Share of the gradient force the drive cancels out. 1 = hills are not felt at all. */
  gradeCompensation: 0.85,
  /** Most effort the drive may add on its own while coasting, m/s². */
  coastHoldMaxMs2: 0.35,
  gravityMs2: 9.81,
};

/** Jerk limits (m/s³) for each kind of demand change. */
const JERK = {
  powerUp: 0.8,
  powerOff: 1.2,
  brakeOn: 1.1,
  brakeOff: 1.2,
  atp: 1.3,
  emergency: 3.0,
};

export interface PhysicsState {
  s: number; // Train front cab arc length (m) along Blue Line
  speedMs: number; // Speed magnitude (m/s), >= 0
  direction: 1 | -1; // 1 = Forward (F), -1 = Reverse / Set back (R)
  accelMs2: number; // Net longitudinal acceleration (m/s²)
  jerkMs3: number; // Rate of change of the demand (m/s³)
  feltAccelMs2: number; // Acceleration a standing passenger has already leaned into
  demandMs2: number; // Jerk-limited drive/brake demand (m/s²), + = traction
  tractiveEffortKn: number; // + = motoring, - = braking (regen + friction)
  regenKn: number; // Electric brake effort, >= 0
  brakeCylinderBar: number; // Friction brake pressure, 0..3.8 bar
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
  /** The wheels slide: the rail gives less than was asked of it. */
  sliding: boolean;
  /** Seconds until they grip again, once the rail can hold what is asked. */
  slideLeftSec: number;
}

export interface PhysicsInput {
  notch: Notch;
  /** Continuous demand (m/s²) from the ATO. Overrides the notch when given. */
  demandMs2?: number;
  grade: number; // Rise/run averaged over the train (+0.0195 = 1.95% uphill)
  radiusM?: number; // Curve radius under the train; omitted = straight
  atpIntervention: boolean;
  monsoon: boolean;
  maxS: number;
  /** Set while another train with no brakes of its own is coupled on: the part of each notch that is left. */
  towShare?: number;
  /** Scales dry service braking (e.g. damp rail); defaults to monsoon factor when wet, else 1. */
  brakeFactor?: number;
  /** The supply is gone: no motors, no help on hills, and only the air brakes work. */
  dead?: boolean;
  /** The most braking or power the rail will take, m/s². Asking for more makes the wheels slide. */
  grip?: number;
  /** The part of the motors' power a worn train has left. */
  tractionShare?: number;
  /** Extra resistance of worn or flat wheels, m/s². */
  dragMs2?: number;
}

/** What is left of the grip while the wheels slide, and how soon they take hold again. */
export const SLIDE = { share: 0.7, recoverSec: 0.5, atpShare: 0.9 };

export function createInitialPhysicsState(startS: number): PhysicsState {
  return {
    s: startS,
    speedMs: 0,
    direction: 1,
    accelMs2: 0,
    jerkMs3: 0,
    feltAccelMs2: 0,
    demandMs2: 0,
    tractiveEffortKn: 0,
    regenKn: 0,
    brakeCylinderBar: 2.4,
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
    sliding: false,
    slideLeftSec: 0,
  };
}

/** Acceleration (m/s²) each master controller notch asks for, before any physical limit. */
export function notchDemand(notch: Notch, monsoon: boolean, brakeFactor?: number): number {
  const c = TRAIN_CONSTANTS;
  if (notch > 0) return c.maxAccelMs2 * (notch === 1 ? 0.36 : notch === 2 ? 0.68 : 1.0);
  if (notch === 0) return 0;
  if (notch === -4) return -c.emergencyBrakeMs2 * (monsoon ? 0.88 : 1.0);
  const frac = notch === -1 ? 0.34 : notch === -2 ? 0.67 : 1.0;
  const bf = brakeFactor ?? (monsoon ? c.monsoonBrakeFactor : 1.0);
  return -c.maxServiceBrakeMs2 * frac * bf;
}

/**
 * Where the lever stands, for the cab and the displays. A train held at a red signal or by its doors
 * gets no power, but the lever still stays where the driver put it. When the train brakes by itself,
 * the lever shows that instead.
 */
export function leverNotch(chosen: Notch, applied: Notch): Notch {
  return applied === 0 && chosen > 0 ? chosen : applied;
}

/** Most acceleration the motors can give at this speed: constant force, then constant power. */
export function tractionLimitMs2(speedMs: number): number {
  const c = TRAIN_CONSTANTS;
  return speedMs <= c.baseSpeedMs ? c.maxAccelMs2 : (c.maxAccelMs2 * c.baseSpeedMs) / speedMs;
}

/** Davis running resistance as a deceleration (m/s²): bearings + flange + aerodynamic drag. */
export function runningResistanceMs2(speedMs: number): number {
  if (speedMs <= 0.01) return 0;
  return 0.012 + 0.0003 * speedMs + 0.00004 * speedMs * speedMs;
}

/** Curve resistance as a deceleration (m/s²), Röckl-style k/R; nothing on gentle curves. */
export function curveResistanceMs2(radiusM: number | undefined): number {
  if (!radiusM || radiusM > 2500) return 0;
  return (TRAIN_CONSTANTS.gravityMs2 * 0.6) / Math.max(120, radiusM);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Advances the train by one fixed timestep. */
export function stepPhysics(state: PhysicsState, input: PhysicsInput, dt: number = FIXED_DT): void {
  const c = TRAIN_CONSTANTS;
  state.monsoon = input.monsoon;
  state.elapsedSec += dt;

  // Doors: ~2.2 s for a full open or close
  const doorStep = dt / 2.2;
  state.doorProgress += clamp(state.doorTarget - state.doorProgress, -doorStep, doorStep);
  state.doorsOpen = state.doorProgress > 0.01;

  if (input.notch === -4 && state.notch !== -4) state.ebCount += 1;
  state.notch = input.notch;
  state.atpBrakeActive = input.atpIntervention;

  // ---- 1. Demand -------------------------------------------------------------------------
  const emergency = input.notch === -4;
  let target = emergency
    ? notchDemand(-4, input.monsoon, input.brakeFactor)
    : (input.demandMs2 ?? notchDemand(input.notch, input.monsoon, input.brakeFactor));
  if (state.doorsOpen && target > 0) target = 0; // door / traction interlock
  if (input.dead) target = Math.min(0, target);
  if (input.atpIntervention) {
    // The protection brakes no harder than the rail will take
    target = input.grip && !emergency ? -input.grip * SLIDE.atpShare : Math.min(target, notchDemand(-3, input.monsoon, input.brakeFactor));
  }

  // Holding brake: keeps a stopped train still on any gradient until traction is asked for.
  if (state.speedMs <= 0.03 && target <= 0) {
    state.speedMs = 0;
    state.accelMs2 = 0;
    state.jerkMs3 = 0;
    state.demandMs2 = 0;
    state.tractiveEffortKn = 0;
    state.regenKn = 0;
    state.brakeCylinderBar += clamp(2.4 - state.brakeCylinderBar, -4 * dt, 4 * dt);
    state.holdingBrakeActive = true;
    state.sliding = false;
    return;
  }
  state.holdingBrakeActive = false;

  // Soft stop: service braking eases off over the last walking pace, so the train settles
  // instead of snapping to a halt.
  const share = input.towShare ?? 1;
  if (target < 0 && !emergency && state.speedMs < 0.8) {
    // With a dead train behind, the ramp has to be held as well before the train can settle
    const pull = input.towShare ? Math.max(0, -c.gravityMs2 * input.grade * state.direction) : 0;
    target = Math.max(target, -(0.3 + state.speedMs + pull) / share);
  }

  const rising = target > state.demandMs2;
  const jerkLimit = emergency
    ? JERK.emergency
    : input.atpIntervention && !rising
      ? JERK.atp
      : rising
        ? state.demandMs2 < 0
          ? JERK.brakeOff
          : JERK.powerUp
        : state.demandMs2 > 0
          ? JERK.powerOff
          : JERK.brakeOn;
  const dDemand = clamp(target - state.demandMs2, -jerkLimit * dt, jerkLimit * dt);
  state.demandMs2 += dDemand;
  state.jerkMs3 = dDemand / dt;

  // Wheel slide: it starts when more is asked than the rail holds, and ends a moment after less is
  let given = state.demandMs2;
  if (input.grip) {
    if (Math.abs(state.demandMs2) > input.grip) {
      state.sliding = true;
      state.slideLeftSec = SLIDE.recoverSec;
    } else if (state.sliding && Math.abs(target) <= input.grip && (state.slideLeftSec -= dt) <= 0) state.sliding = false;
    if (state.sliding) given = clamp(given, -input.grip * SLIDE.share, input.grip * SLIDE.share);
  } else state.sliding = false;

  // Comfort is judged on sustained jerk (~0.7 s), the kind that makes people grab a pole. One
  // notch at a time scores well; slamming from full power to full brake does not.
  const FELT_TAU = 0.7;
  const felt = (state.demandMs2 - state.feltAccelMs2) / FELT_TAU;
  state.feltAccelMs2 += felt * dt;
  if (state.speedMs > 0.3 && !emergency) {
    const j = Math.abs(felt);
    state.peakAbsJerkMs3 = Math.max(state.peakAbsJerkMs3, j);
    state.totalPeakJerkMs3 = Math.max(state.totalPeakJerkMs3, j);
  }

  // ---- 2. Effort -------------------------------------------------------------------------
  const grade = input.grade * state.direction;
  const gradeDecel = (c.gravityMs2 * grade) / Math.sqrt(1 + grade * grade);
  let hold = gradeDecel * c.gradeCompensation;
  const coasting = state.demandMs2 === 0 && target === 0;
  if (coasting) hold = clamp(hold, -c.coastHoldMaxMs2, c.coastHoldMaxMs2);
  // The drive is set up for one train; towing another, the driver feels every hill
  if (input.towShare || input.dead) hold = 0;

  const wetTraction = input.monsoon ? 0.88 : 1;
  const effort = Math.min(given + hold, (tractionLimitMs2(state.speedMs) * (input.tractionShare ?? 1) + 0.05) * wetTraction);

  // ---- 3. Forces -------------------------------------------------------------------------
  const resistance = runningResistanceMs2(state.speedMs) + (state.speedMs > 0.01 ? curveResistanceMs2(input.radiusM) + (input.dragMs2 ?? 0) : 0);
  const accel = effort * share - gradeDecel - resistance;

  const inertiaKg = state.massKg + c.tareMassKg * c.rotaryInertiaFactor;
  state.tractiveEffortKn = (effort * inertiaKg) / 1000;
  const brakeKn = Math.max(0, -state.tractiveEffortKn);
  // Motors brake down to ~8 km/h, then hand over to the friction brake
  const regenShare = emergency || input.dead ? 0 : clamp((state.speedMs - 1.0) / 1.6, 0, 1);
  state.regenKn = Math.min(brakeKn * regenShare, 120);
  const barTarget = ((brakeKn - state.regenKn) / 170) * 3.8;
  state.brakeCylinderBar += clamp(barTarget - state.brakeCylinderBar, -5 * dt, 5 * dt);

  // ---- 4. State --------------------------------------------------------------------------
  state.accelMs2 = accel;
  let nextSpeed = state.speedMs + accel * dt;
  if (nextSpeed < 0) {
    nextSpeed = 0;
    state.accelMs2 = 0;
  }
  const maxSpeed = state.direction === -1 ? 25 / 3.6 : c.designSpeedKmh / 3.6;
  if (nextSpeed > maxSpeed) {
    nextSpeed = maxSpeed;
    state.accelMs2 = Math.min(0, state.accelMs2);
  }

  const ds = (state.speedMs + nextSpeed) * 0.5 * dt * state.direction;
  const nextS = clamp(state.s + ds, 0, input.maxS);
  state.distanceM += Math.abs(nextS - state.s);
  state.s = nextS;
  state.speedMs = nextSpeed;

  // Buffer stops at either end of the line
  if ((state.s >= input.maxS && state.direction === 1) || (state.s <= 0 && state.direction === -1)) {
    state.speedMs = 0;
    state.accelMs2 = 0;
    state.demandMs2 = Math.min(0, state.demandMs2);
  }
}

/** Toggles travel direction between Forward (1) and Reverse/Set-back (-1) when stopped. */
export function toggleDirection(state: PhysicsState): boolean {
  if (state.speedMs > 0.15) return false;
  state.direction = state.direction === 1 ? -1 : 1;
  state.accelMs2 = 0;
  state.jerkMs3 = 0;
  state.demandMs2 = 0;
  return true;
}

/** Requests the doors to open or close. Opening is refused unless the train is stopped. */
export function setDoorCommand(state: PhysicsState, open: boolean): boolean {
  if (open && state.speedMs > 0.25) return false;
  state.doorTarget = open ? 1 : 0;
  return true;
}

/** Theoretical stopping distance from v0 (m/s) at constant decel (m/s²). */
export function stoppingDistanceM(speedMs: number, decelMs2: number): number {
  if (speedMs <= 0 || decelMs2 <= 0) return 0;
  return (speedMs * speedMs) / (2 * decelMs2);
}
