// SPDX-License-Identifier: GPL-3.0-or-later
//
// Phase 2 "Pink Line" of the Kochi Metro, under construction: JLN Stadium to Infopark.
//
// The plan comes from the curve table in KMRL's Detailed Project Report (2018), laid out as an unofficial
// estimate; near JLN Stadium both tracks are fitted to the Blue Line this game already has. Distances
// along the line ("chainage", c) are metres from JLN Stadium. Trains keep left, as on the Blue Line:
// the Infopark-bound track leaves the Aluva-bound one on its outer side and climbs over both Blue Line
// tracks, and the JLN-bound track stays low and joins the Thrippunithura-bound one.
import { NOSE_TO_PLATFORM_END_M, PLATFORM_LENGTH_M, platformEnds } from './berth';
import { TRAIN_CONSTANTS } from './physics';
import { TrackSpline, reverseTrack } from './spline';
import type { StationData, TrackData, TrackSample } from '../types';
import { CROSSOVER_KMH, gaussian, smooth01, type PathPoint } from './yardRoute';

/** Between the two pink tracks. */
export const PINK_TRACK_CENTRE_M = 4.2;
/** Chainage from which both tracks run side by side at one level. */
export const PINK_PAIRED_C = 700;
export const PINK_END_C = 10640;
export { CROSSOVER_KMH };
export const TURNBACK_CODE = 'TURN';
export const JUNCTION_KMH = 40;
/** Trains to Infopark keep to that until the last coach is out of the curve, which ends past the points. */
const JUNCTION_TAIL_M = TRAIN_CONSTANTS.lengthM + 30;
export const PINK_NOTICE = 'Preview of a line under construction. Unofficial. Details may differ.';

const STEP_M = 5;
const START_C = -150;
/** The project report's survey datum, against the game's street level at JLN Stadium. */
const DATUM_M = 2.2;
const FRONT_FROM_CENTRE_M = PLATFORM_LENGTH_M / 2 - NOSE_TO_PLATFORM_END_M;
/** Track drawn behind the JLN platforms, so a whole train has rails under it. */
const BEHIND_JLN_M = 140;

/** arc start, arc end, radius, transition in, transition out, +1 left / -1 right, km/h */
const CURVES: ReadonlyArray<readonly [number, number, number, number, number, 1 | -1, number]> = [
  [-118.805, -89.572, 600, 45, 45, 1, 80], [98.536, 124.702, 222, 55, 55, -1, 55], [501.614, 543.743, 2000, 22, 22, -1, 80],
  [734.301, 790.617, 297.565, 55, 55, 1, 65], [989.641, 1032.16, 525, 45, 45, -1, 80], [1287.04, 1366.338, 750, 35, 35, -1, 80],
  [1843.746, 1932.727, 122.5, 55, 55, 1, 40], [2105.926, 2251.497, 268.1, 55, 55, -1, 65], [2387.973, 2504.421, 451, 55, 55, -1, 80],
  [2719.491, 2880.787, 1025, 25, 25, 1, 80], [2975.832, 3084.077, 475, 45, 45, -1, 80], [3211.378, 3274.271, 1000, 25, 25, 1, 80],
  [3407.689, 3459.109, 800, 30, 30, -1, 80], [3675.001, 3710.283, 300, 55, 55, 1, 70], [3820.343, 3856.514, 313.5, 55, 55, -1, 70],
  [3956.532, 4033.634, 621.5, 45, 45, 1, 80], [4310.4, 4368.057, 600, 45, 45, 1, 80], [4504.67, 4580.507, 170, 55, 55, -1, 45],
  [4770.188, 4835.447, 170, 55, 55, 1, 45], [5028.621, 5219.984, 122.5, 55, 55, -1, 40], [5404.034, 5796.734, 750, 35, 35, 1, 80],
  [6149.614, 6191.508, 1550, 22, 22, 1, 80], [6435.285, 6700.659, 1000, 25, 25, 1, 80], [6914.339, 7024.292, 225, 55, 55, -1, 55],
  [7177.403, 7326.954, 650, 45, 45, 1, 80], [7605.261, 7698.191, 125, 55, 55, 1, 40], [8028.921, 8283.608, 410, 55, 55, 1, 80],
  [8907.856, 9178.163, 405, 55, 55, 1, 80], [9549.159, 9957.297, 350, 55, 55, -1, 75],
];

/** Rail level on the survey datum, both tracks. The report's climb to 28 m at Infopark is left out:
 *  the station is kept 12.5 m above the road, as at every other one. */
const LEVELS: ReadonlyArray<readonly [number, number]> = [
  [640, 16.916], [1010, 16.916], [1560, 26.6], [1690, 26.6], [2142.37, 15.8], [2443.77, 15.8], [2576.94, 17.5],
  [2855.07, 17.5], [3030.64, 14.867], [3433.42, 23], [3692.7, 23], [4003.3, 29.65], [4337.87, 29.65],
  [4676.4, 26.428], [4931.6, 24.721], [5179.5, 31], [5433.43, 31], [6227.16, 39.6], [6560.94, 39.6],
  [6970.88, 28.906], [7400, 34.3], [7650.67, 34.3], [8214.85, 17.591], [8685, 14.7], [PINK_END_C, 14.5],
];

interface PinkStop {
  code: string;
  name: string;
  nameMl: string;
  nameHi: string;
  c: number;
  lat: number;
  lon: number;
  /** Rail above the road (m). */
  above: number;
  /** Arrival from JLN Stadium, and from Infopark, in seconds: 18.5 minutes with 30 s stops. */
  sched: readonly [number, number];
}

export const PINK_STOPS: readonly PinkStop[] = [
  { code: 'JLSD', name: 'JLN Stadium', nameMl: 'ജെ. എൽ. എൻ സ്റ്റേഡിയം', nameHi: 'जे०एल०एन० स्टेडियम', c: 0, lat: 10.0004826, lon: 76.2991314, above: 12.5, sched: [0, 1110] },
  { code: 'PLJN', name: 'Palarivattom Junction', nameMl: 'പാലാരിവട്ടം ജംഗ്ഷൻ', nameHi: 'पालारिवट्टम जंक्शन', c: 890, lat: 10.0028318, lon: 76.3068091, above: 12.3, sched: [76, 1004] },
  { code: 'ALCH', name: 'Alinchuvadu', nameMl: 'ആലിൻചുവട്', nameHi: 'आलिनचुवड', c: 1622, lat: 10.0051188, lon: 76.3130343, above: 20.9, sched: [171, 910] },
  { code: 'CMKU', name: 'Chembumukku', nameMl: 'ചെമ്പുമുക്ക്', nameHi: 'चेम्बुमुक्कु', c: 2790, lat: 10.0108623, lon: 76.3209057, above: 13.1, sched: [300, 779] },
  { code: 'VZKL', name: 'Vazhakkala', nameMl: 'വാഴക്കാല', nameHi: 'वाषक्काला', c: 3580, lat: 10.012635, lon: 76.3278359, above: 13.8, sched: [397, 683] },
  { code: 'PDML', name: 'Padamughal', nameMl: 'പടമുകൾ', nameHi: 'पडमुगल', c: 4218, lat: 10.0141796, lon: 76.3334166, above: 11.8, sched: [487, 592] },
  { code: 'CVSJ', name: 'Civil Station Junction', nameMl: 'സിവിൽ സ്റ്റേഷൻ ജംഗ്ഷൻ', nameHi: 'सिविल स्टेशन जंक्शन', c: 5312, lat: 10.0140169, lon: 76.3417356, above: 12.8, sched: [630, 453] },
  { code: 'CSEZ', name: 'Cochin SEZ', nameMl: 'കൊച്ചിൻ സെസ്', nameHi: 'कोचीन सेज़', c: 6366, lat: 10.0055375, lon: 76.3456304, above: 14.2, sched: [740, 344] },
  { code: 'CTKR', name: 'Chittethukara', nameMl: 'ചിറ്റേത്തുകര', nameHi: 'चिट्टेत्तुकरा', c: 7457, lat: 9.9975522, lon: 76.3509207, above: 12.3, sched: [858, 225] },
  { code: 'KNFR', name: 'KINFRA Park', nameMl: 'കിൻഫ്ര പാർക്ക്', nameHi: 'किन्फ्रा पार्क', c: 8735, lat: 10.0002474, lon: 76.3600997, above: 12.8, sched: [987, 92] },
  { code: 'INFO', name: 'Infopark', nameMl: 'ഇൻഫോപാർക്ക്', nameHi: 'इन्फोपार्क', c: 10048, lat: 10.0102029, lon: 76.3644411, above: 12.5, sched: [1110, 0] },
];

/** 1 / radius at chainage c, positive to the left. */
function curvature(c: number): number {
  for (const [a, b, r, tIn, tOut, side] of CURVES) {
    if (c >= a - tIn && c < a) return ((side / r) * (c - a + tIn)) / tIn;
    if (c >= a && c < b) return side / r;
    if (c >= b && c < b + tOut) return ((side / r) * (b + tOut - c)) / tOut;
  }
  return 0;
}

export interface PlanPose extends PathPoint {
  rx: number;
  rz: number;
}

/** Centre line between the two pink tracks, every metre from chainage -150. */
export const PINK_CENTRE: readonly PlanPose[] = (() => {
  const out: PlanPose[] = [];
  let e = 262.18;
  let n = 668.48;
  let h = ((90 - 63.4544) * Math.PI) / 180;
  for (let c = START_C; c <= PINK_END_C; c++) {
    // UTM zone 43N (less 642 000, 1 105 000) to the game's map, fitted to within 0.2 m
    const tx = 0.9985803 * Math.cos(h) + 0.0040671 * Math.sin(h);
    const tz = 0.0040679 * Math.cos(h) - 1.0054754 * Math.sin(h);
    const l = Math.hypot(tx, tz);
    out.push({
      x: 0.99858026 * e + 0.00406711 * n - 5894.51926,
      z: 0.00406793 * e - 1.00547543 * n + 12951.93335,
      rx: -tz / l,
      rz: tx / l,
    });
    const k = curvature(c + 0.5);
    e += Math.cos(h + k / 2);
    n += Math.sin(h + k / 2);
    h += k;
  }
  return out;
})();

/** Position `right` metres to the right of the centre line, seen towards Infopark. */
export function pinkPoint(c: number, right = 0): PathPoint {
  const f = Math.max(0, Math.min(PINK_CENTRE.length - 1.001, c - START_C));
  const i = Math.floor(f);
  const [a, b] = [PINK_CENTRE[i], PINK_CENTRE[i + 1]];
  const mix = (p: number, q: number): number => p + (q - p) * (f - i);
  return { x: mix(a.x, b.x) + mix(a.rx, b.rx) * right, z: mix(a.z, b.z) + mix(a.rz, b.rz) * right };
}

/** Straight grades joined by vertical curves of 2,500 m radius. */
export function gradeProfile(knots: ReadonlyArray<readonly [number, number]>, c: number): number {
  const R = 2500;
  const slope = (i: number): number => (knots[i + 1][1] - knots[i][1]) / (knots[i + 1][0] - knots[i][0]);
  const last = knots.length - 2;
  let i = 0;
  while (i < last && c > knots[i + 1][0]) i++;
  let y = knots[i][1] + slope(i) * (c - knots[i][0]);
  for (const k of [i, i + 1]) {
    if (k < 1 || k > last) continue;
    const bend = slope(k) - slope(k - 1);
    const t = (R * Math.abs(bend)) / 2;
    const d = Math.abs(c - knots[k][0]);
    if (d < t) y += (Math.sign(bend) * (t - d) ** 2) / (2 * R);
  }
  return y;
}

/** Street level under the pink line. It is flat round JLN Stadium, like the rest of the Blue Line. */
export function pinkGroundAt(c: number): number {
  const at = (i: number): number => {
    const p = PINK_STOPS[i];
    return i === 0 ? 0 : Math.max(0, gradeProfile(LEVELS, p.c) - DATUM_M - p.above);
  };
  if (c <= PINK_PAIRED_C) return 0;
  let i = 1;
  while (i < PINK_STOPS.length - 1 && c > PINK_STOPS[i].c) i++;
  const [c0, y0] = i === 1 ? [PINK_PAIRED_C, 0] : [PINK_STOPS[i - 1].c, at(i - 1)];
  const t = Math.max(0, Math.min(1, (c - c0) / (PINK_STOPS[i].c - c0)));
  // Dips where the rails dip between stations, so a bus always fits underneath
  return Math.max(0, Math.min(y0 + (at(i) - y0) * t, gradeProfile(LEVELS, c) - DATUM_M - 9));
}

const limitOnCurves = (c: number): number => {
  let limit = 80;
  for (const [a, b, , tIn, tOut, , kmh] of CURVES) if (c > a - tIn / 2 && c < b + tOut / 2) limit = Math.min(limit, kmh);
  return limit;
};

/** A point on the way while a track is being laid out: chainage, height and limit go along with it. */
interface Laid extends PathPoint {
  c: number;
  y: number;
  limitKmh: number;
}

/** Samples a laid line every 5 m. Each sample keeps its chainage in `cs`. */
function toTrack(pts: Laid[], name: string, stations: number): { track: TrackData; cs: number[] } {
  const out: Laid[] = [pts[0]];
  let need = STEP_M;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let along = need;
    while (along <= len + 1e-9) {
      const t = along / len;
      const mix = (p: number, q: number): number => p + (q - p) * t;
      out.push({ x: mix(a.x, b.x), z: mix(a.z, b.z), c: mix(a.c, b.c), y: mix(a.y, b.y), limitKmh: Math.min(a.limitKmh, b.limitKmh) });
      along += STEP_M;
    }
    need = along - len;
  }
  return {
    cs: out.map((p) => p.c),
    track: {
      meta: {
        name,
        osmRelation: 0,
        attribution: 'Estimated from the KMRL Detailed Project Report (2018); not published by KMRL',
        stepM: STEP_M,
        totalLengthM: (out.length - 1) * STEP_M,
        sampleCount: out.length,
        stationCount: stations,
        aluvaOrigin: { lat: 10.1102298, lon: 76.3493897 },
      },
      samples: withGeometry(out),
    },
  };
}

/** Works out direction, gradient and radius for evenly spaced points. */
export function withGeometry(pts: Array<Pick<Laid, 'x' | 'y' | 'z' | 'limitKmh'>>): TrackSample[] {
  const n = pts.length;
  const get = (i: number) => pts[Math.max(0, Math.min(n - 1, i))];
  const heading = (i: number): number => Math.atan2(get(i + 1).x - get(i - 1).x, get(i + 1).z - get(i - 1).z);
  return pts.map((p, i) => {
    const a = get(i - 1);
    const b = get(i + 1);
    const run = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const len = Math.hypot(run, b.y - a.y);
    const turn = heading(Math.min(n - 1, i + 2)) - heading(Math.max(0, i - 2));
    const swing = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    return {
      s: i * STEP_M,
      x: p.x,
      y: p.y,
      z: p.z,
      tx: (b.x - a.x) / len,
      ty: (b.y - a.y) / len,
      tz: (b.z - a.z) / len,
      radius: Math.min(10000, swing > 1e-4 ? (4 * STEP_M) / swing : 10000),
      grade: (b.y - a.y) / run,
      limitKmh: p.limitKmh,
    };
  });
}

/** Quintic ease: no jump in curvature at either end. */
const ease = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/**
 * The same line, but starting on (`join`) or ending on (`leave`) the other track, on the right of the
 * train, with a crossover between `from` and `to`. Distances stay those of the original line.
 */
export function buildCrossoverTrack(base: TrackSpline, from: number, to: number, how: 'join' | 'leave'): TrackSpline {
  const pts = base.samples.map((p) => {
    const t = smooth01((p.s - from) / (to - from));
    const k = how === 'join' ? 1 - t : t;
    const q = base.sampleOffset(p.s, base.getTrackCentreAt(p.s) * k);
    // The limit holds until the last coach is off the points
    const onPoints = p.s > from - STEP_M && p.s < to + TRAIN_CONSTANTS.lengthM;
    return { x: q.x, y: p.y, z: q.z, limitKmh: onPoints ? Math.min(CROSSOVER_KMH, p.limitKmh) : p.limitKmh };
  });
  const samples = withGeometry(pts).map((p, i) => {
    const b = base.samples[i];
    const onPoints = b.s > from - 15 && b.s < to + 15;
    return onPoints ? p : { ...p, radius: b.radius, grade: b.grade };
  });
  return new TrackSpline(
    {
      meta: {
        name: 'crossover', osmRelation: 0, attribution: '', stepM: base.stepM, totalLengthM: base.totalLengthM,
        sampleCount: samples.length, stationCount: 0, aluvaOrigin: { lat: 10.1102298, lon: 76.3493897 },
      },
      samples,
    },
    base.getTrackCentreAt(from)
  );
}

/** Crossovers a train uses to change track at the two ends of the Blue Line, as forward chainages.
 *  Aluva's is where OpenStreetMap maps it; Thrippunithura's is not mapped, so its place is assumed. */
export const ALUVA_CROSSOVER = { from: 325, to: 389 };
export const TRIPUNITHURA_CROSSOVER = { from: 27658, to: 27722 };
/** Beyond the Infopark platforms, by chainage. The project report shows one here without a position. */
export const INFOPARK_CROSSOVER = { from: 10128, to: 10194 };
/** Nose of a train standing in the Infopark turnback, clear of the crossover. */
export const TURNBACK_NOSE_C = INFOPARK_CROSSOVER.to + TRAIN_CONSTANTS.lengthM + 12;

export interface PinkRoute {
  spline: TrackSpline;
  stations: StationData[];
  /** Chainage from JLN Stadium of a position along this route, and the reverse. */
  cAt: (s: number) => number;
  sAt: (c: number) => number;
  /** Nearest position on the forward Blue Line; stays at the junction once the lines have parted. */
  blueS: (s: number) => number;
}

export interface PinkLine {
  /** The low track, seen from JLN Stadium. Everything beside the line is placed by distance along it. */
  axis: PinkRoute;
  /** JLN Stadium to Infopark, over the flyover. */
  out: PinkRoute;
  /** Infopark turnback to JLN Stadium, on the low track. */
  back: PinkRoute;
  /** The outbound track, crossing to the other one in the turnback beyond Infopark. */
  turn: PinkRoute;
  /** Forward Blue Line position beside chainage 0. */
  c0S: number;
  /** Where the two turnouts begin, on the forward Blue Line. */
  toeS: number;
}

export function buildPinkLine(blue: TrackSpline, blueStations: StationData[]): PinkLine {
  const jln = blueStations.find((s) => s.code === 'JLSD')!;
  const platform = platformEnds(jln);
  const startS = platform.to + BEHIND_JLN_M;
  const toeS = platform.from - 7;
  const c0S = (() => {
    // Forward Blue Line position beside chainage 0
    const p = pinkPoint(0);
    return blue.samples.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a)).s;
  })();
  const blueC = (s: number): number => c0S - s;
  /** Metres right of the forward Blue Line track (north-west, beside JLN Stadium). */
  const lateral = (p: PathPoint, s: number): number => {
    const q = blue.sampleAt(s);
    return (p.x - q.x) * q.rx + (p.z - q.z) * q.rz;
  };

  /**
   * One track from behind JLN Stadium to the end of the line. `side` 1 is the low one, for trains to JLN
   * Stadium, and -1 the one over the flyover, for trains to Infopark. It rides on the Blue Line track, eases
   * `apart` metres outwards from the turnout, then blends into the pink line's own plan.
   */
  const layTrack = (side: 1 | -1, apart: number, rampM: number, joinC: number, levels: (clearC: number) => (c: number) => number) => {
    const onBlue = (s: number): number => (side === 1 ? -blue.getTrackCentreAt(s) : 0);
    const pts: Laid[] = [];
    const clearC = blueC(toeS - rampM);
    const height = levels(clearC);
    for (let s = startS; blueC(s) < joinC; s--) {
      const out = apart * ease((toeS - s) / rampM);
      const q = blue.sampleOffset(s, onBlue(s) - side * out);
      const c = blueC(s);
      const onPoints = s < toeS + STEP_M && s > toeS - rampM - (side === -1 ? JUNCTION_TAIL_M : 0);
      pts.push({
        x: q.x,
        z: q.z,
        c,
        y: c < clearC ? q.y : height(c),
        limitKmh: onPoints ? JUNCTION_KMH : Math.min(blue.limitAt(s), c > clearC ? limitOnCurves(c) : 80),
      });
    }
    const sJ = c0S - joinC;
    const half = PINK_TRACK_CENTRE_M / 2;
    // How far the pink plan must move to meet the end of that ramp; the shift fades out before curve 4
    const shift = -(onBlue(sJ) - side * apart - lateral(pinkPoint(joinC, side * half), sJ));
    for (let c = joinC; c <= PINK_END_C; c++) {
      const k = 1 - ease((c - joinC) / (675 - joinC));
      const p = pinkPoint(c, side * half + shift * k);
      const junction = side === -1 && c < clearC + JUNCTION_TAIL_M;
      pts.push({ ...p, c, y: height(c), limitKmh: junction ? JUNCTION_KMH : limitOnCurves(c) });
    }
    const toeI = startS - toeS;
    const joinI = startS - sJ;
    const plan = gaussian(pts, (i) => 11 * smooth01((i - toeI - 10) / 30) * (1 - smooth01((i - joinI - 60) / 60)));
    return pts.map((p, i) => ({ ...p, x: plan[i].x, z: plan[i].z }));
  };

  const slopeOff = (clearC: number): { y0: number; g0: number } => {
    const s = c0S - clearC;
    return { y0: blue.sampleAt(s).y, g0: (blue.sampleAt(s - 8).y - blue.sampleAt(s + 8).y) / 16 };
  };
  const common = LEVELS.map(([c, y]) => [c, y - DATUM_M] as const);
  // JLN-bound, seen the other way round: low beside the Blue Line, then rises to Palarivattom Junction
  const lowTrack = layTrack(1, 5.6, 100, 425, (clearC) => {
    const { y0, g0 } = slopeOff(clearC);
    const low = clearC + Math.abs(g0) * 1250 + 1;
    const yLow = y0 + g0 * (low - clearC);
    const knots = [[clearC, y0], [low, yLow], [450, yLow], ...common] as const;
    return (c) => gradeProfile(knots, c);
  });
  // Infopark-bound: up at 3% to pass over the Blue Line with 7 m between rails
  const overTrack = layTrack(-1, 5.4, 74, 250, (clearC) => {
    const { y0, g0 } = slopeOff(clearC);
    const foot = clearC + (0.03 - g0) * 1250 + 1;
    const yFoot = y0 + g0 * (foot - clearC);
    const top = 16;
    const knots = [[clearC, y0], [foot, yFoot], [foot + (top - yFoot) / 0.03, top], [510, top], ...common] as const;
    return (c) => gradeProfile(knots, c);
  });

  const outT = toTrack(overTrack, 'Pink Line: JLN Stadium → Infopark', PINK_STOPS.length);
  const lowT = toTrack(lowTrack, 'Pink Line: low track', PINK_STOPS.length);
  const backT = reverseTrack(lowT.track, 'Pink Line: Infopark → JLN Stadium');

  const makeRoute = (spline: TrackSpline, cs: number[], up: boolean): PinkRoute => {
    const cAt = (s: number): number => {
      const f = Math.max(0, Math.min(cs.length - 1.000001, s / STEP_M));
      const i = Math.floor(f);
      return cs[i] + (cs[i + 1] - cs[i]) * (f - i);
    };
    const sAt = (c: number): number => {
      let lo = 0;
      let hi = cs.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (cs[m] < c === up) lo = m;
        else hi = m;
      }
      const t = Math.max(0, Math.min(1, (c - cs[lo]) / (cs[hi] - cs[lo] || 1)));
      return (lo + t) * STEP_M;
    };
    const stations = (up ? PINK_STOPS.slice() : PINK_STOPS.slice().reverse()).map((p, index, all): StationData => {
      const atJln = p.code === 'JLSD';
      let s: number;
      if (atJln) {
        // The Blue Line's own stopping points at these platforms
        s = sAt(blueC(up ? platform.from + NOSE_TO_PLATFORM_END_M : jln.s));
      } else {
        s = sAt(p.c) + FRONT_FROM_CENTRE_M;
      }
      const q = spline.sampleAt(s);
      return {
        index, name: p.name, nameMl: p.nameMl, nameHi: p.nameHi, code: p.code, s,
        x: q.x, y: q.y, z: q.z, tx: q.tx, tz: q.tz,
        platformSide: 'both', hasIsland: false,
        schedSec: p.sched[up ? 0 : 1],
        isDemoEnd: false,
        isTerminal: index === 0 || index === all.length - 1,
        lat: p.lat, lon: p.lon,
      };
    });
    return { spline, stations, cAt, sAt, blueS: (s) => c0S - Math.min(cAt(s), PINK_PAIRED_C) };
  };

  const out = makeRoute(new TrackSpline(outT.track, PINK_TRACK_CENTRE_M), outT.cs, true);
  const axis = makeRoute(new TrackSpline(lowT.track, PINK_TRACK_CENTRE_M), lowT.cs, true);
  const back = makeRoute(new TrackSpline(backT, PINK_TRACK_CENTRE_M), lowT.cs.slice().reverse(), false);
  const turnSpline = buildCrossoverTrack(out.spline, out.sAt(INFOPARK_CROSSOVER.from), out.sAt(INFOPARK_CROSSOVER.to), 'leave');
  const info = out.stations[out.stations.length - 1];
  const turnS = out.sAt(TURNBACK_NOSE_C);
  const turnPose = turnSpline.sampleAt(turnS);
  const turn: PinkRoute = {
    ...out,
    spline: turnSpline,
    stations: [
      { ...info, index: 0, schedSec: 0 },
      {
        ...info, index: 1, name: 'Infopark turnback', nameMl: 'ഇൻഫോപാർക്ക് ടേൺബാക്ക്', nameHi: 'इन्फोपार्क टर्नबैक', code: TURNBACK_CODE,
        s: turnS, x: turnPose.x, y: turnPose.y, z: turnPose.z, tx: turnPose.tx, tz: turnPose.tz, schedSec: 90, isYard: true, isTurnback: true,
      },
    ],
  };
  return { axis, out, back, turn, c0S, toeS };
}
