// SPDX-License-Identifier: GPL-3.0-or-later
import type { Notch } from '../types';
import type { CbtcStatus } from './cbtc';
import { TRAIN_CONSTANTS, type PhysicsState } from './physics';

export interface AtoOutput {
  /** Nearest master controller position, for the lever and displays. */
  notch: Notch;
  /** Continuous drive/brake demand (m/s²) while driving; undefined when held at a stop. */
  demandMs2?: number;
  requestDoorsOpen: boolean;
  requestDoorsClose: boolean;
  phase: 'cruising' | 'approaching' | 'stopping' | 'dwelling' | 'departing' | 'complete';
}

/**
 * Alstom Urbalis 400 ATO (Automatic Train Operation) controller.
 * Smoothly drives between stations, respects curve limits without ATP trips,
 * stops accurately at the 3C STOP marker (±0.5m), cycles doors, and waits dwell time.
 */
export class AtoController {
  private lastCruiseMs: number | null = null;
  private cruiseSlope = 0;
  private lastNotch: Notch = 0;
  private notchHoldTimer = 0;
  private stoppedAtStationIndex = -1;
  private dwellTimer = 0;
  private hasDeparted = false;

  reset(): void {
    this.lastCruiseMs = null;
    this.cruiseSlope = 0;
    this.lastNotch = 0;
    this.notchHoldTimer = 0;
    this.stoppedAtStationIndex = -1;
    this.dwellTimer = 0;
    this.hasDeparted = false;
  }

  update(
    dt: number,
    state: PhysicsState,
    cbtc: CbtcStatus,
    targetStationIndex: number,
    targetStationS: number,
    dwellDurationSec: number,
    atFinalStation: boolean
  ): AtoOutput {
    this.notchHoldTimer += dt;
    const dist = targetStationS - state.s;
    const speedMs = state.speedMs;

    // Dwelling at a station that we just stopped at
    if (this.stoppedAtStationIndex === targetStationIndex) {
      if (atFinalStation) {
        return {
          notch: -2,
          requestDoorsOpen: !state.doorsOpen && state.doorTarget === 0,
          requestDoorsClose: false,
          phase: 'complete',
        };
      }
      this.dwellTimer += dt;
      if (this.dwellTimer < 0.8 && state.doorTarget === 0) {
        return {
          notch: -2,
          requestDoorsOpen: true,
          requestDoorsClose: false,
          phase: 'dwelling',
        };
      }
      if (this.dwellTimer >= dwellDurationSec - 2.0 && state.doorTarget === 1) {
        return {
          notch: -2,
          requestDoorsOpen: false,
          requestDoorsClose: true,
          phase: 'departing',
        };
      }
      if (this.dwellTimer >= dwellDurationSec && !state.doorsOpen) {
        return {
          notch: 2,
          requestDoorsOpen: false,
          requestDoorsClose: false,
          phase: 'departing',
        };
      }
      return {
        notch: -2,
        requestDoorsOpen: false,
        requestDoorsClose: false,
        phase: 'dwelling',
      };
    }

    // If doors are still open at the start / departure, close them cleanly
    if (state.doorTarget === 1 || state.doorsOpen) {
      return {
        notch: -1,
        requestDoorsOpen: false,
        requestDoorsClose: !this.hasDeparted || this.dwellTimer >= dwellDurationSec - 2,
        phase: 'departing',
      };
    }

    // Check if we've stopped accurately at the target station (or reached final buffer clamp)
    if (
      this.hasDeparted &&
      speedMs <= 0.12 &&
      ((dist <= 1.2 && dist >= -6.0) || (atFinalStation && dist <= 12.0))
    ) {
      this.stoppedAtStationIndex = targetStationIndex;
      this.dwellTimer = 0;
      this.lastNotch = -2;
      return {
        notch: -2,
        requestDoorsOpen: true,
        requestDoorsClose: false,
        phase: atFinalStation ? 'complete' : 'dwelling',
      };
    }

    // If we overshot slightly while moving slowly, hold brake and score
    if (dist < -0.5 && speedMs <= 0.12 && this.hasDeparted) {
      this.stoppedAtStationIndex = targetStationIndex;
      this.dwellTimer = 0;
      return {
        notch: -2,
        requestDoorsOpen: true,
        requestDoorsClose: false,
        phase: atFinalStation ? 'complete' : 'dwelling',
      };
    }

    this.hasDeparted = true;

    const demand = this.driveDemand(dt, state, cbtc, dist);
    const notch = this.displayNotch(demand);
    const phase = dist < 45 ? 'stopping' : dist < 240 ? 'approaching' : 'cruising';
    return { notch, demandMs2: demand, requestDoorsOpen: false, requestDoorsClose: false, phase };
  }

  /** Tracks the lower of the cruise speed and the stopping curve with a smooth demand. */
  private driveDemand(dt: number, state: PhysicsState, cbtc: CbtcStatus, dist: number): number {
    const c = TRAIN_CONSTANTS;
    const v = state.speedMs;
    const wet = state.monsoon ? c.monsoonBrakeFactor : 1;
    const planDecel = c.maxServiceBrakeMs2 * wet * 0.72;
    const maxDecel = c.maxServiceBrakeMs2 * wet;

    // The last ~0.4 m follow the soft stop in stepPhysics (decel = 0.3 + v), integrated here.
    const settleDist = (speed: number) => speed - 0.3 * Math.log((0.3 + speed) / 0.3);
    if (v < 0.8 && dist <= settleDist(v) + v * dt) return -maxDecel;
    if (dist <= 0) return -maxDecel;

    // Cruise: stay under the ATP speed, and follow it down when it falls towards a curve
    const marginKmh = state.monsoon ? 4.8 : 3.2;
    const cruiseMs = Math.max(0, (cbtc.permittedSpeedKmh - marginKmh) / 3.6);
    const slope = this.lastCruiseMs === null ? 0 : (cruiseMs - this.lastCruiseMs) / dt;
    this.lastCruiseMs = cruiseMs;
    this.cruiseSlope += (Math.max(-maxDecel, Math.min(0, slope)) - this.cruiseSlope) * Math.min(1, dt * 6);

    // Stop curve, read slightly ahead to allow for the jerk-limited brake build-up
    const lead = Math.max(0, dist - v * 0.35);
    const settle = settleDist(0.8);
    const stopMs = lead > settle ? Math.sqrt(0.64 + 2 * planDecel * (lead - settle)) : 0.35 + lead;

    const stopping = stopMs < cruiseMs;
    const targetMs = stopping ? stopMs : cruiseMs;
    // Feed-forward only once the train is actually up against the curve
    const onCurve = v > targetMs - 0.8;
    const feedForward = !onCurve ? 0 : stopping ? (v > 0.8 ? -planDecel : 0) : this.cruiseSlope;
    const demand = feedForward + 0.75 * (targetMs - v);
    return Math.max(-maxDecel, Math.min(c.maxAccelMs2 * 0.95, demand));
  }

  private displayNotch(demand: number): Notch {
    const steps: Array<[number, Notch]> = [
      [0.84, 3], [0.5, 2], [0.1, 1], [-0.1, 0], [-0.55, -1], [-0.9, -2],
    ];
    const wanted = steps.find(([min]) => demand >= min)?.[1] ?? -3;
    if (wanted !== this.lastNotch && this.notchHoldTimer > 0.4) {
      this.lastNotch = wanted;
      this.notchHoldTimer = 0;
    }
    return this.lastNotch;
  }
}
