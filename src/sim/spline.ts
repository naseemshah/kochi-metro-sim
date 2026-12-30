// SPDX-License-Identifier: GPL-3.0-or-later
import { noseStopS } from './berth';
import type { SplinePose, StationData, TrackData, TrackSample } from '../types';

export interface BogiePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** A stretch with a limit of its own. */
export interface SlowZone {
  from: number;
  to: number;
  kmh: number;
}

/**
 * Track spacing is 3.7 m, widening to 4.0 m on tight curves (DPR Ch. 5). The change is eased
 * over ~120 m of track: a step here would knock trains on the far track sideways.
 */
function smoothTrackCentres(samples: TrackSample[], stepM: number): Float32Array {
  const n = samples.length;
  const half = Math.max(1, Math.round(60 / stepM));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + (samples[i].radius < 200 ? 4.0 : 3.7);
  const box = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half + 1);
    box[i + 1] = box[i] + (prefix[b] - prefix[a]) / (b - a);
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half + 1);
    out[i] = (box[b] - box[a]) / (b - a);
  }
  return out;
}

/**
 * O(1) arc-length spline evaluator over uniformly resampled track samples.
 */
export class TrackSpline {
  readonly samples: TrackSample[];
  readonly stepM: number;
  readonly totalLengthM: number;
  /** Where the scenery begins; negative on a line carried on past its first station. */
  readonly startM: number = 0;
  readonly lastIndex: number;
  private readonly trackCentres: Float32Array;

  /** `trackCentreM` fixes the track spacing; without it the Blue Line's own rule applies. */
  constructor(data: TrackData, trackCentreM?: number) {
    this.samples = data.samples;
    this.stepM = data.meta.stepM;
    this.lastIndex = this.samples.length - 1;
    this.totalLengthM = this.samples[this.lastIndex]?.s ?? data.meta.totalLengthM;
    this.trackCentres = trackCentreM
      ? new Float32Array(this.samples.length).fill(trackCentreM)
      : smoothTrackCentres(this.samples, this.stepM);
  }

  /** The same track, with lower limits over some stretches of it. */
  withLimits(zones: readonly SlowZone[]): TrackSpline {
    const samples = this.samples.map((p) => {
      let limitKmh = p.limitKmh;
      for (const z of zones) if (p.s >= z.from && p.s <= z.to) limitKmh = Math.min(limitKmh, z.kmh);
      return limitKmh === p.limitKmh ? p : { ...p, limitKmh };
    });
    return Object.assign(Object.create(TrackSpline.prototype) as TrackSpline, this, { samples });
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
    const f = Math.max(0, Math.min(this.lastIndex, s / this.stepM));
    const i = Math.min(this.lastIndex - 1, Math.floor(f));
    return this.trackCentres[i] + (this.trackCentres[i + 1] - this.trackCentres[i]) * (f - i);
  }

  /** Radius at a place with the way it turns: negative to the left. */
  bendAt(s: number): number {
    const a = this.sampleAt(s - 5);
    const b = this.sampleAt(s + 5);
    // Its right-hand side is where the track turns to
    const right = (b.tx - a.tx) * a.rx + (b.tz - a.tz) * a.rz;
    return this.sampleAt(s).radius * (right < 0 ? -1 : 1);
  }

  /** Gradient and tightest radius under a whole train whose front is at `frontS`. */
  profileUnderTrain(frontS: number, lengthM: number): { grade: number; radius: number } {
    const n = 7;
    let grade = 0;
    let radius = Infinity;
    for (let i = 0; i < n; i++) {
      const pose = this.sampleAt(frontS - (lengthM * i) / (n - 1));
      grade += pose.grade;
      radius = Math.min(radius, pose.radius);
    }
    return { grade: grade / n, radius };
  }

  /**
   * Pose of a rigid vehicle carried on two bogies. The body follows the chord between the
   * bogies, as a real coach does, instead of pivoting about its own centre.
   */
  bogiePose(centreS: number, halfBogieM: number, lateralFn?: (s: number) => number): BogiePose {
    const sF = Math.min(this.totalLengthM, centreS + halfBogieM);
    const sR = Math.max(0, centreS - halfBogieM);
    const f = this.sampleAt(sF);
    const r = this.sampleAt(sR);
    const lf = lateralFn ? lateralFn(sF) : 0;
    const lr = lateralFn ? lateralFn(sR) : 0;
    const fx = f.x + f.rx * lf;
    const fz = f.z + f.rz * lf;
    const rx = r.x + r.rx * lr;
    const rz = r.z + r.rz * lr;
    const run = Math.hypot(fx - rx, fz - rz) || 1;
    return {
      x: (fx + rx) * 0.5,
      y: (f.y + r.y) * 0.5,
      z: (fz + rz) * 0.5,
      yaw: Math.atan2(fx - rx, fz - rz),
      pitch: Math.atan2(f.y - r.y, run),
    };
  }

  /** Returns a world point offset to the right of the track. */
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

/** The same rails, run the other way. */
export function reverseTrack(track: TrackData, name = track.meta.name): TrackData {
  const total = track.samples[track.samples.length - 1]?.s ?? track.meta.totalLengthM;
  return {
    meta: { ...track.meta, name, totalLengthM: total },
    samples: track.samples
      .map((p) => ({ ...p, s: total - p.s, tx: -p.tx, ty: -p.ty, tz: -p.tz, grade: -p.grade }))
      .reverse(),
  };
}

/**
 * Kochi Metro trains keep left. The surveyed centre line is the western of the two tracks, which looking
 * from Aluva is the right-hand one, so it carries the trains towards Aluva.
 */
export function buildNorthboundTrackData(data: TrackData): TrackData {
  return reverseTrack(data, `${data.meta.name} (Return: Thrippunithura → Aluva)`);
}

/** The eastern track, for the trains towards Thrippunithura. Distances are those of the surveyed line. */
export function buildSouthboundTrackData(data: TrackData): TrackData {
  const centres = smoothTrackCentres(data.samples, data.meta.stepM);
  return {
    meta: data.meta,
    samples: data.samples.map((a, i) => {
      const h = Math.hypot(a.tx, a.tz) || 1;
      return { ...a, x: a.x + (a.tz / h) * centres[i], z: a.z - (a.tx / h) * centres[i] };
    }),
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
      // Return trains stop at the opposite end of the platform
      s: Math.max(0, totalLengthM - noseStopS(st, true)),
      schedSec: Math.max(0, maxSched - st.schedSec),
      isDemoEnd: false,
      isTerminal: idx === 0 || idx === arr.length - 1,
    }));
}
