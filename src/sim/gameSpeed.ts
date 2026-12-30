// SPDX-License-Identifier: GPL-3.0-or-later
//
// Running the game at 1x, 2x or 3x between stops. The world never takes longer steps: a faster game takes more of the
// same 60 Hz steps in each frame, so the train drives, stops and scores as it does at normal speed.
import { FIXED_DT } from './physics';

export const GAME_SPEEDS = [1, 2, 3] as const;
export type GameSpeed = (typeof GAME_SPEEDS)[number];

/** The speed after this one on the button, and back to normal after the fastest. */
export function nextSpeed(now: GameSpeed): GameSpeed {
  return GAME_SPEEDS[(GAME_SPEEDS.indexOf(now) + 1) % GAME_SPEEDS.length];
}

/** Stops are made at normal speed from here on: ahead of the braking, the announcement and the first signs of the platform. */
export const APPROACH_M = 400;
/** And until the train is this far on its way, when the platform is behind it and the next stop has been announced. */
export const DEPART_M = 100;
/** Slower than this, the train is not cruising but starting or stopping on the line. */
export const CRUISE_MS = 3;

export interface Running {
  /** From the last stop, and to the next one. */
  sinceStopM: number;
  toStopM: number;
  speedMs: number;
  forward: boolean;
  /** Doors open or shutting, or the signal at red. */
  held: boolean;
}

/** Whether the train is between stops, the only place where the game may run faster. */
export function cruising(r: Running): boolean {
  return r.forward && !r.held && r.speedMs >= CRUISE_MS && r.sinceStopM >= DEPART_M && r.toStopM > APPROACH_M;
}

/** Eases the pace of the world towards `to`, from 3x to 1x in two thirds of a second, so that nothing jumps. */
export function easePace(pace: number, to: number, frameSec: number): number {
  const by = frameSec * 3;
  return pace < to ? Math.min(to, pace + by) : Math.max(to, pace - by);
}

/** The most the world moves on in one frame, at any speed: 3x holds down to 6 frames a second. */
export const MAX_FRAME_SEC = 0.5;

/** How far the world moves on in a frame that took `frameSec`. A computer that cannot keep up runs slower. */
export function worldTime(frameSec: number, pace: number): number {
  return Math.min(MAX_FRAME_SEC, Math.max(0, frameSec) * pace);
}

/** Deals out the time of each frame in steps of FIXED_DT, and keeps what is left over for the next one. */
export class StepClock {
  private rest = 0;

  add(sec: number): void {
    this.rest += sec;
  }

  /** Sets what is still to be run: nothing, or what another clock says. */
  reset(sec = 0): void {
    this.rest = sec;
  }

  /** Takes one step, if there is time for it. */
  step(): boolean {
    if (this.rest < FIXED_DT) return false;
    this.rest -= FIXED_DT;
    return true;
  }

  /** Seconds not yet run. */
  get left(): number {
    return this.rest;
  }

  /** How far the picture is between the last two steps, 0 to 1. */
  get between(): number {
    return Math.min(1, this.rest / FIXED_DT);
  }
}
