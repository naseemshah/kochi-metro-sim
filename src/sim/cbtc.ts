// SPDX-License-Identifier: GPL-3.0-or-later
import { TRAIN_CONSTANTS } from './physics';
import type { TrackSpline } from './spline';

export interface CbtcStatus {
  staticLimitKmh: number;
  permittedSpeedKmh: number;
  targetSpeedKmh: number;
  overspeedWarning: boolean;
  /** True when holding this speed would break the ATP curve within ~4 s. */
  brakeSoon: boolean;
  interventionActive: boolean;
  nextRestriction: { distM: number; limitKmh: number } | null;
  brakingDistToTargetM: number;
  distanceToStopM: number;
  newlyTriggeredIntervention: boolean;
}

/** The part of the usual braking there is: everywhere the same, or by place where some of the rail is wet. */
export type BrakeShare = number | ((s: number) => number);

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
    monsoon: boolean,
    /** The part of the braking that is left while a train without brakes is towed, or on a wet rail. */
    share: BrakeShare = 1
  ): CbtcStatus {
    const speedKmh = speedMs * 3.6;
    const maxOp = TRAIN_CONSTANTS.maxOperatingSpeedKmh;
    const staticLimitKmh = Math.min(maxOp, spline.limitAt(s));

    // Conservative ATP service braking deceleration for curve calculations
    const curveBrakeMs2 = TRAIN_CONSTANTS.maxServiceBrakeMs2 * (monsoon ? TRAIN_CONSTANTS.monsoonBrakeFactor : 1.0) * 0.85;
    const brakeShare = typeof share === 'number' ? share : share(s);

    const here = this.permittedAt(s, targetStationS, spline, curveBrakeMs2, share);
    const { nextRestriction, targetLimitKmh } = here;
    const distToStop = targetStationS - s;
    const permittedSpeedKmh = Math.max(0, Math.min(maxOp, here.permittedMs * 3.6));
    const overspeedWarning = speedKmh > permittedSpeedKmh + 1.5;

    const ahead = this.permittedAt(s + speedMs * 4, targetStationS, spline, curveBrakeMs2, share);
    const brakeSoon = !overspeedWarning && speedKmh > 15 && speedKmh > ahead.permittedMs * 3.6 + 1.5;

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
          (2 * TRAIN_CONSTANTS.maxServiceBrakeMs2 * (monsoon ? TRAIN_CONSTANTS.monsoonBrakeFactor : 1.0) * brakeShare)
        : 0;

    return {
      staticLimitKmh,
      permittedSpeedKmh,
      targetSpeedKmh: targetLimitKmh,
      overspeedWarning,
      brakeSoon,
      interventionActive: this.interventionLatched,
      nextRestriction,
      brakingDistToTargetM,
      distanceToStopM: distToStop,
      newlyTriggeredIntervention: newlyTriggered,
    };
  }

  /** Highest speed at `s` from which every limit ahead, and the stop, can still be met. */
  private permittedAt(
    s: number,
    targetStationS: number,
    spline: TrackSpline,
    fullBrakeMs2: number,
    share: BrakeShare
  ): { permittedMs: number; targetLimitKmh: number; nextRestriction: { distM: number; limitKmh: number } | null } {
    const maxOp = TRAIN_CONSTANTS.maxOperatingSpeedKmh;
    const staticLimitKmh = Math.min(maxOp, spline.limitAt(s));
    let permittedMs = staticLimitKmh / 3.6;
    let targetLimitKmh = staticLimitKmh;
    let nextRestriction: { distM: number; limitKmh: number } | null = null;

    const curveBrakeMs2 = fullBrakeMs2 * (typeof share === 'number' ? share : share(s));
    const bufferMs = Math.sqrt(2 * curveBrakeMs2 * Math.max(0, spline.totalLengthM - s));
    permittedMs = Math.min(permittedMs, bufferMs);

    // Distances are measured to the restriction itself, not to the next multiple of the
    // sample step from the train. Otherwise the limit steps up and down as the train moves.
    const step = spline.stepM;
    const room = typeof share === 'number' ? (d: number) => 2 * curveBrakeMs2 * d : roomBy(share, s, 2 * fullBrakeMs2);
    const first = Math.floor(s / step) + 1;
    const last = Math.min(spline.lastIndex, Math.ceil((s + 650) / step));
    for (let i = first; i <= last; i++) {
      const limKmh = Math.min(maxOp, spline.samples[i].limitKmh);
      const dist = i * step - s;
      if (limKmh < staticLimitKmh && (!nextRestriction || limKmh < nextRestriction.limitKmh)) {
        nextRestriction = { distM: dist, limitKmh: limKmh };
      }
      const limMs = limKmh / 3.6;
      const allowMs = Math.sqrt(limMs * limMs + room(Math.max(0, dist - 20)));
      if (allowMs < permittedMs) {
        permittedMs = allowMs;
        targetLimitKmh = limKmh;
      }
    }

    // The starter signal beyond the platform is red until the stop has been made
    const distToStop = targetStationS - s;
    if (distToStop > -14) {
      const toStop = typeof share === 'number' ? room : roomBy(share, s, 2 * fullBrakeMs2);
      const ceilingMs = Math.sqrt(toStop(distToStop + 14));
      if (ceilingMs < permittedMs) {
        permittedMs = ceilingMs;
        targetLimitKmh = 0;
      }
    }
    return { permittedMs, targetLimitKmh, nextRestriction };
  }
}

/**
 * How much speed (m²/s²) braking takes off over a distance from `s`, where the rail is not the same all the way.
 * To be asked for growing distances only: it goes on from the last one.
 */
function roomBy(share: (s: number) => number, s: number, full: number): (d: number) => number {
  let done = 0;
  let sum = 0;
  return (d) => {
    // Beyond this the train could stop from any speed, however wet it is
    const end = Math.min(d, 1200);
    while (done < end) {
      const step = Math.min(5, end - done);
      sum += full * share(s + done + step / 2) * step;
      done += step;
    }
    return sum;
  };
}
