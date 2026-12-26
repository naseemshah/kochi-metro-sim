// SPDX-License-Identifier: GPL-3.0-or-later
import { TRAIN_CONSTANTS } from './physics';
import type { TrackSpline } from './spline';

export interface CbtcStatus {
  staticLimitKmh: number;
  permittedSpeedKmh: number;
  targetSpeedKmh: number;
  overspeedWarning: boolean;
  interventionActive: boolean;
  nextRestriction: { distM: number; limitKmh: number } | null;
  brakingDistToTargetM: number;
  distanceToStopM: number;
  newlyTriggeredIntervention: boolean;
}

/**
 * Alstom Urbalis 400 CBTC/ATP speed curve supervisor.
 * Computes permitted speed from DPR Table 5.1 curve limits, lookahead braking curves,
 * and end-of-line protection. Intervenes automatically when speed > permittedSpeed + 6 km/h.
 */
export class CbtcController {
  private interventionLatched = false;
  interventionCount = 0;

  reset(): void {
    this.interventionLatched = false;
    this.interventionCount = 0;
  }

  update(
    s: number,
    speedMs: number,
    targetStationS: number,
    spline: TrackSpline,
    monsoon: boolean
  ): CbtcStatus {
    const speedKmh = speedMs * 3.6;
    const maxOp = TRAIN_CONSTANTS.maxOperatingSpeedKmh;
    const staticLimitKmh = Math.min(maxOp, spline.limitAt(s));

    // Conservative ATP service braking deceleration for curve calculations
    const curveBrakeMs2 =
      TRAIN_CONSTANTS.maxServiceBrakeMs2 * (monsoon ? TRAIN_CONSTANTS.monsoonBrakeFactor : 1.0) * 0.85;

    // Look ahead up to 650m for upcoming curve speed restrictions
    let permittedMs = staticLimitKmh / 3.6;
    let targetLimitKmh = staticLimitKmh;
    let nextRestriction: { distM: number; limitKmh: number } | null = null;
    const step = spline.stepM;

    for (let dist = step; dist <= 650; dist += step) {
      const lookS = s + dist;
      if (lookS >= spline.totalLengthM) {
        // End-of-line buffer protection (right at track end beyond TRPT 3C STOP)
        const allowMs = Math.sqrt(Math.max(0, 2 * curveBrakeMs2 * Math.max(0, spline.totalLengthM - s)));
        if (allowMs < permittedMs) {
          permittedMs = allowMs;
        }
        break;
      }
      const limKmh = Math.min(maxOp, spline.limitAt(lookS));
      if (limKmh < staticLimitKmh && (!nextRestriction || limKmh < nextRestriction.limitKmh)) {
        nextRestriction = { distM: dist, limitKmh: limKmh };
      }
      const limMs = limKmh / 3.6;
      const allowMs = Math.sqrt(Math.max(0, limMs * limMs + 2 * curveBrakeMs2 * Math.max(0, dist - 20)));
      if (allowMs < permittedMs) {
        permittedMs = allowMs;
        targetLimitKmh = limKmh;
      }
    }

    // Protect against severely overshooting the target station platform (stop + 14m overshoot allowance)
    const distToStop = targetStationS - s;
    const stationSafetyDist = Math.max(0, distToStop + 14);
    const stationCeilingMs = Math.sqrt(2 * curveBrakeMs2 * stationSafetyDist);
    if (distToStop > -14 && stationCeilingMs < permittedMs) {
      permittedMs = stationCeilingMs;
      targetLimitKmh = 0;
    }

    const permittedSpeedKmh = Math.max(0, Math.min(maxOp, permittedMs * 3.6));
    const overspeedWarning = speedKmh > permittedSpeedKmh + 1.5;

    // Exact spec rule: ATP triggers automatic braking when speed > permittedSpeed + 6 km/h
    let newlyTriggered = false;
    if (!this.interventionLatched && speedKmh > permittedSpeedKmh + 6) {
      this.interventionLatched = true;
      this.interventionCount += 1;
      newlyTriggered = true;
    } else if (this.interventionLatched && speedKmh <= Math.max(0, permittedSpeedKmh - 2)) {
      this.interventionLatched = false;
    }

    const brakingDistToTargetM =
      speedMs > 0.1
        ? (speedMs * speedMs) /
          (2 * TRAIN_CONSTANTS.maxServiceBrakeMs2 * (monsoon ? TRAIN_CONSTANTS.monsoonBrakeFactor : 1.0))
        : 0;

    return {
      staticLimitKmh,
      permittedSpeedKmh,
      targetSpeedKmh: targetLimitKmh,
      overspeedWarning,
      interventionActive: this.interventionLatched,
      nextRestriction,
      brakingDistToTargetM,
      distanceToStopM: distToStop,
      newlyTriggeredIntervention: newlyTriggered,
    };
  }
}
