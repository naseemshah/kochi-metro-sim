// SPDX-License-Identifier: GPL-3.0-or-later
import type { Notch } from '../types';
import type { CbtcStatus } from './cbtc';
import { TRAIN_CONSTANTS, type PhysicsState } from './physics';

export interface AtoOutput {
  notch: Notch;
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
  private lastNotch: Notch = 0;
  private notchHoldTimer = 0;
  private stoppedAtStationIndex = -1;
  private dwellTimer = 0;
  private hasDeparted = false;

  reset(): void {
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

    // Monsoon-aware comfortable service deceleration for target curve
    const brakeFactor = state.monsoon ? TRAIN_CONSTANTS.monsoonBrakeFactor : 1.0;
    const planDecel = TRAIN_CONSTANTS.maxServiceBrakeMs2 * brakeFactor * 0.72; // gentle comfort curve
    const maxDecel = TRAIN_CONSTANTS.maxServiceBrakeMs2 * brakeFactor * 0.96;

    // Desired speed from CBTC (stay comfortably below ATP permitted speed; extra margin in Monsoon!)
    const marginKmh = state.monsoon ? 4.8 : 3.2;
    const cbtcCruiseMs = Math.max(0, (cbtc.permittedSpeedKmh - marginKmh) / 3.6);

    // Desired speed to glide smoothly to dist = 0
    let stopCurveMs: number;
    if (dist <= 0.05) {
      stopCurveMs = 0;
    } else if (dist < 4.5) {
      // Gentle final flare: creep smoothly to the 3C STOP marker
      stopCurveMs = Math.max(0, Math.min(2.2, Math.sqrt(2 * 0.45 * dist)));
    } else {
      stopCurveMs = Math.sqrt(2 * planDecel * Math.max(0, dist - 0.15));
    }

    const targetMs = Math.min(cbtcCruiseMs, stopCurveMs);
    const speedErr = targetMs - speedMs;

    // Final pinch-stop when practically at the 3C STOP sign
    if (dist <= 0.35 && speedMs <= 0.9) {
      this.lastNotch = -2;
      return { notch: -2, requestDoorsOpen: false, requestDoorsClose: false, phase: 'stopping' };
    }
    if (dist <= 0.08) {
      this.lastNotch = -3;
      return { notch: -3, requestDoorsOpen: false, requestDoorsClose: false, phase: 'stopping' };
    }

    // Required deceleration right now to hit 0 at dist
    const reqDecel = dist > 0.2 ? (speedMs * speedMs) / (2 * dist) : maxDecel;
    let desiredNotch: Notch;

    if (reqDecel > maxDecel * 0.88) {
      desiredNotch = -3;
    } else if (dist < 180 && speedMs > 1.2 && reqDecel > planDecel * 0.85) {
      desiredNotch = reqDecel > planDecel * 1.15 ? -3 : -2;
    } else if (speedErr < -2.2) {
      desiredNotch = -3;
    } else if (speedErr < -0.95) {
      desiredNotch = -2;
    } else if (speedErr < -0.25) {
      desiredNotch = -1;
    } else if (speedErr < 0.35) {
      desiredNotch = 0;
    } else if (dist < 25 && speedMs < 2.2) {
      desiredNotch = speedErr > 0.8 ? 1 : 0;
    } else if (speedErr > 3.2 && dist > 110) {
      desiredNotch = 3;
    } else if (speedErr > 1.3 && dist > 55) {
      desiredNotch = 2;
    } else {
      desiredNotch = 1;
    }

    // Avoid rapid notch hunting unless we are in the final braking zone
    const inFinalStop = dist < 45;
    if (!inFinalStop && desiredNotch !== this.lastNotch && this.notchHoldTimer < 0.22) {
      // Allow immediate stronger braking if needed for safety
      if (desiredNotch >= this.lastNotch || desiredNotch > -2) {
        desiredNotch = this.lastNotch;
      }
    }
    if (desiredNotch !== this.lastNotch) {
      this.lastNotch = desiredNotch;
      this.notchHoldTimer = 0;
    }

    const phase = dist < 45 ? 'stopping' : dist < 240 ? 'approaching' : 'cruising';
    return {
      notch: desiredNotch,
      requestDoorsOpen: false,
      requestDoorsClose: false,
      phase,
    };
  }
}
