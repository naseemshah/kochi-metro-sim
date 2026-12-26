// SPDX-License-Identifier: GPL-3.0-or-later
import type { SplinePose, StationData, TrackData, TrackSample } from '../types';

/**
 * O(1) arc-length spline evaluator over uniformly resampled track samples.
 */
export class TrackSpline {
  readonly samples: TrackSample[];
  readonly stepM: number;
  readonly totalLengthM: number;
  readonly lastIndex: number;

  constructor(data: TrackData) {
    this.samples = data.samples;
    this.stepM = data.meta.stepM;
    this.lastIndex = this.samples.length - 1;
    this.totalLengthM = this.samples[this.lastIndex]?.s ?? data.meta.totalLengthM;
  }

  sampleAt(sInput: number): SplinePose {
    const s = Math.max(0, Math.min(this.totalLengthM, sInput));
    const exactIdx = s / this.stepM;
    const i0 = Math.min(this.lastIndex - 1, Math.max(0, Math.floor(exactIdx)));
    const i1 = i0 + 1;
    const a = this.samples[i0];
    const b = this.samples[i1];
    const segLen = b.s - a.s;
    const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (s - a.s) / segLen)) : 0;

    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;

    let tx = a.tx + (b.tx - a.tx) * t;
    let ty = a.ty + (b.ty - a.ty) * t;
    let tz = a.tz + (b.tz - a.tz) * t;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;

    const hLen = Math.hypot(tx, tz) || 1;
    const htx = tx / hLen;
    const htz = tz / hLen;
    // Right-hand horizontal perpendicular vector: forward × up = (-tz, 0, tx)
    const rx = -htz;
    const rz = htx;

    const yaw = Math.atan2(htx, htz);
    const pitch = Math.asin(Math.max(-1, Math.min(1, ty)));

    const radius = a.radius + (b.radius - a.radius) * t;
    const grade = a.grade + (b.grade - a.grade) * t;
    // Conservative speed limit between adjacent samples
    const limitKmh = Math.min(a.limitKmh, b.limitKmh);

    return { s, x, y, z, tx, ty, tz, rx, rz, yaw, pitch, radius, grade, limitKmh };
  }

  /** Returns track-centre offset between the two parallel tracks (DPR Ch. 5). */
  getTrackCentreAt(s: number): number {
    const pose = this.sampleAt(s);
    return pose.radius < 200 ? 4.0 : 3.7;
  }

  /** Returns a world point offset laterally from the main (Aluva -> Thrippunithura) track. */
  sampleOffset(s: number, rightOffsetM: number): { x: number; y: number; z: number; pose: SplinePose } {
    const pose = this.sampleAt(s);
    return {
      x: pose.x + pose.rx * rightOffsetM,
      y: pose.y,
      z: pose.z + pose.rz * rightOffsetM,
      pose,
    };
  }

  /** Finds the next lower speed limit zone within `lookaheadM`. */
  getNextRestriction(
    s: number,
    currentLimitKmh: number,
    lookaheadM = 700
  ): { distM: number; limitKmh: number } | null {
    const startIdx = Math.max(0, Math.floor(s / this.stepM));
    const endIdx = Math.min(this.lastIndex, Math.ceil((s + lookaheadM) / this.stepM));
    let best: { distM: number; limitKmh: number } | null = null;

    for (let i = startIdx + 1; i <= endIdx; i++) {
      const lim = this.samples[i].limitKmh;
      if (lim < currentLimitKmh) {
        const distM = Math.max(0, this.samples[i].s - s);
        if (!best || lim < best.limitKmh) {
          best = { distM, limitKmh: lim };
          if (lim <= 45) break;
        }
      }
    }
    return best;
  }

  /** Returns raw sample limit at arc-length s (O(1)). */
  limitAt(s: number): number {
    const idx = Math.min(this.lastIndex, Math.max(0, Math.floor(s / this.stepM)));
    const idx2 = Math.min(this.lastIndex, idx + 1);
    return Math.min(this.samples[idx].limitKmh, this.samples[idx2].limitKmh);
  }
}

/**
 * Builds an exact northbound (Thrippunithura -> Aluva) TrackData shifted cleanly onto the
 * opposite parallel track inside the viaduct U-girder so physics, CBTC/ATP, ATO, and
 * right-side platform doors work identically in both directions!
 */
export function buildReversedTrackData(data: TrackData): TrackData {
  const src = data.samples;
  const totalLen = src[src.length - 1]?.s ?? data.meta.totalLengthM;
  const reversedSamples: TrackSample[] = [];
  for (let i = src.length - 1; i >= 0; i--) {
    const a = src[i];
    const hLen = Math.hypot(a.tx, a.tz) || 1;
    const htx = a.tx / hLen;
    const htz = a.tz / hLen;
    const rx = -htz;
    const rz = htx;
    const shift = -(a.radius < 200 ? 4.0 : 3.7);
    reversedSamples.push({
      s: totalLen - a.s,
      x: a.x + rx * shift,
      y: a.y,
      z: a.z + rz * shift,
      tx: -a.tx,
      ty: -a.ty,
      tz: -a.tz,
      radius: a.radius,
      grade: -a.grade,
      limitKmh: a.limitKmh,
    });
  }
  return {
    meta: {
      ...data.meta,
      name: `${data.meta.name} (Return: Thrippunithura → Aluva)`,
      totalLengthM: totalLen,
    },
    samples: reversedSamples,
  };
}

/** Mirrors stations south-to-north (Thrippunithura = 0 .. Aluva = 24) with updated cumulative schedule. */
export function buildReversedStations(stations: StationData[], totalLengthM: number): StationData[] {
  const maxSched = stations[stations.length - 1]?.schedSec ?? 0;
  return stations
    .slice()
    .reverse()
    .map((st, idx, arr) => ({
      ...st,
      index: idx,
      s: Math.max(0, totalLengthM - st.s),
      schedSec: Math.max(0, maxSched - st.schedSec),
      isDemoEnd: false,
      isTerminal: idx === 0 || idx === arr.length - 1,
    }));
}
