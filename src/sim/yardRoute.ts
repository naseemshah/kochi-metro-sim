// SPDX-License-Identifier: GPL-3.0-or-later
//
// Playable route into Muttom Metro Yard: Kalamassery Town -> Muttom -> depot spur -> stabling line.
//
// The plan view follows the real OpenStreetMap track centrelines (see yardOsm.ts). The main-line
// part rides exactly on the northbound track the viaduct already draws, so the two always match.
import { NOSE_TO_PLATFORM_END_M, PLATFORM_LENGTH_M } from './berth';
import type { StationData, TrackData, TrackSample } from '../types';
import { YARD_TRACKS, type XZ, type YardTrackName } from './yardOsm';
import { TrackSpline } from './spline';

export const YARD_STATION_CODE = 'YARD';

/** Rail-top height (m) of all ground-level yard track. */
export const YARD_RAIL_Y = 0.75;

/** km/h. 25 is the usual Restricted Manual cap in Indian metro depots; the others are assumed. */
/** Highest speed over a crossover from one main track to the other. */
export const CROSSOVER_KMH = 30;
export const YARD_LIMITS = { spur: 35, washApproach: 15, wash: 10, yard: 25, stabling: 15 };

const STEP_M = 5;
// Points on the main line are kept as map positions, not distances along it, so they stay put if the
// track data is ever sampled again.
/** Where the spur turnout begins. */
const TURNOUT_XZ = { x: -1586, z: 4015.6 };
/** Where the spur deck has parted from the main deck and runs level. */
const SPUR_LEVEL_XZ = { x: -1515.7, z: 3947.9 };
/** First brushes of the drive-through washer, on the ramp beside the workshop. */
const WASH_XZ = { x: -1150, z: 3803 };
/** Rail height where the ramp eases off through the washer. */
const WASH_RAIL_Y = 2.6;
/** From the first to the last pair of washer brushes. */
export const WASH_LENGTH_M = 18;
const TRAIN_LENGTH_M = 66.55;
/** Distance from a platform's centre to the front of a 66.5 m train standing centrally in it. */
const FRONT_FROM_PLATFORM_CENTRE_M = PLATFORM_LENGTH_M / 2 - NOSE_TO_PLATFORM_END_M;
/** Real stabling-line spacing under the solar roof (OSM draws the lines ~3.5 m apart). */
const STABLING_SPACING_M = 4.4;

export interface PathPoint {
  x: number;
  z: number;
}

/** A plan-view line evaluated by true distance. */
export class PlanPath {
  readonly pts: PathPoint[];
  readonly stepM: number;
  readonly lengthM: number;

  constructor(pts: PathPoint[], stepM: number) {
    this.pts = pts;
    this.stepM = stepM;
    this.lengthM = (pts.length - 1) * stepM;
  }

  at(d: number): { x: number; z: number; tx: number; tz: number; rx: number; rz: number } {
    const f = Math.max(0, Math.min(this.pts.length - 1.000001, d / this.stepM));
    const i = Math.floor(f);
    const a = this.pts[i];
    const b = this.pts[i + 1];
    const p = this.pts[Math.max(0, i - 1)];
    const n = this.pts[Math.min(this.pts.length - 1, i + 2)];
    const t = f - i;
    // Blend the neighbouring chords so the heading turns smoothly
    let tx = (b.x - p.x) * (1 - t) + (n.x - a.x) * t;
    let tz = (b.z - p.z) * (1 - t) + (n.z - a.z) * t;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx, tz, rx: -tz, rz: tx };
  }

  /** Distance along the path of the point nearest to (x, z), and how far away that is. */
  nearest(x: number, z: number): { d: number; dist: number } {
    let best = Infinity;
    let bestD = 0;
    for (let i = 0; i < this.pts.length - 1; i++) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const d2 = (a.x + dx * t - x) ** 2 + (a.z + dz * t - z) ** 2;
      if (d2 < best) {
        best = d2;
        bestD = (i + t) * this.stepM;
      }
    }
    return { d: bestD, dist: Math.sqrt(best) };
  }
}

/** Walks a polyline and drops a point every `stepM` of true distance (last step is dropped). */
export function resample(pts: PathPoint[], stepM: number): PathPoint[] {
  const out: PathPoint[] = [{ x: pts[0].x, z: pts[0].z }];
  let need = stepM;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let along = need;
    while (along <= len + 1e-9) {
      const t = along / len;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      along += stepM;
    }
    need = along - len;
  }
  return out;
}

/** Gaussian smoothing on 1 m points; `sigmaAt` lets part of the line stay untouched. */
export function gaussian(pts: PathPoint[], sigmaAt: (i: number) => number): PathPoint[] {
  const n = pts.length;
  const get = (i: number): PathPoint => {
    // Mirror through the end points, so ends keep their position and heading
    if (i < 0) return { x: 2 * pts[0].x - pts[Math.min(n - 1, -i)].x, z: 2 * pts[0].z - pts[Math.min(n - 1, -i)].z };
    if (i >= n) {
      const m = Math.max(0, 2 * (n - 1) - i);
      return { x: 2 * pts[n - 1].x - pts[m].x, z: 2 * pts[n - 1].z - pts[m].z };
    }
    return pts[i];
  };
  return pts.map((p, i) => {
    const sigma = sigmaAt(i);
    if (sigma < 0.5) return p;
    const r = Math.ceil(sigma * 3);
    let sw = 0;
    let x = 0;
    let z = 0;
    for (let k = -r; k <= r; k++) {
      const w = Math.exp((-k * k) / (2 * sigma * sigma));
      const q = get(i + k);
      sw += w;
      x += q.x * w;
      z += q.z * w;
    }
    return { x: x / sw, z: z / sw };
  });
}

const toPts = (line: XZ[]): PathPoint[] => line.map(([x, z]) => ({ x, z }));

export const smooth01 = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};

/** Yard track centreline as drawn on the ground, stabling lines spread to a workable spacing. */
export function yardTrackPoints(name: YardTrackName): PathPoint[] {
  const pts = toPts(YARD_TRACKS[name]);
  const line = /^stable([2-7])$/.exec(name);
  if (!line) return pts;
  const spread = (Number(line[1]) - 1) * (STABLING_SPACING_M - 3.54);
  // Start spreading only after the last turnout node on each track so switch nodes stay pinned
  const x0 = name === 'stable2' ? -722 : -738;
  const span = -665 - x0;
  return pts.map((p) => {
    const w = smooth01((p.x - x0) / span);
    return { x: p.x + 0.665 * spread * w, z: p.z + 0.747 * spread * w };
  });
}

/** Smooth plan-view path through one or more yard tracks laid end to end. */
export function buildPlanPath(lines: PathPoint[][], sigmaM = 9, stepM = 2.5): PlanPath {
  const joined: PathPoint[] = [];
  for (const l of lines) {
    for (const p of l) {
      const q = joined[joined.length - 1];
      if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.3) joined.push(p);
    }
  }
  return new PlanPath(resample(gaussian(resample(joined, 1), () => sigmaM), stepM), stepM);
}

export interface YardSignal {
  id: string;
  s: number;
  clear: boolean;
}

export interface YardSignalSpec {
  id: string;
  s: number;
  /** How far ahead of the signal the train is when its route starts to be set, and how long that takes. */
  armDistM: number;
  settingSec: number;
}

/** Crossover between the spur turnout and the Muttom platforms, as forward chainages. */
export const muttomCrossover = (route: Pick<YardRoute, 'turnoutFwdS'>): { from: number; to: number } => ({
  from: route.turnoutFwdS + 20,
  to: route.turnoutFwdS + 84,
});

export interface YardRoute {
  track: TrackData;
  spline: TrackSpline;
  stations: StationData[];
  /** Key positions along the route (m). */
  turnoutS: number;
  /** The turnout's position on the forward Blue Line spline. */
  turnoutFwdS: number;
  /** Where the train meets the crossover to the track that the spur leaves from, and where its last coach is off it. */
  crossoverFromS: number;
  crossoverClearS: number;
  /** First washer brushes, and where the whole train is clear of the last ones. */
  washS: number;
  washClearS: number;
  /** Where the limit drops to yard speed on the ramp, then again just before the washer. */
  rampSlowS: number;
  washSlowS: number;
  rampTopS: number;
  rampFootS: number;
  throatS: number;
  canopyS: number;
  stopS: number;
  /** Matching position label on the forward Blue Line spline, for scenery and station effects. */
  worldS: (s: number) => number;
}

/**
 * Where the spur's own track begins on the route: the last place where the train is still over the
 * main track that the spur leaves from. Before it lies the crossover, which the main viaduct carries.
 */
export function spurStartS(main: TrackSpline, route: Pick<YardRoute, 'spline' | 'turnoutS' | 'worldS'>): number {
  /** How far the route lies outside that track. Labels are up to 2 m out along it, so only the sideways part counts. */
  const outside = (s: number): number => {
    const label = route.worldS(s);
    const p = route.spline.sampleAt(s);
    const m = main.sampleOffset(label, -main.getTrackCentreAt(label));
    return -((p.x - m.x) * m.pose.rx + (p.z - m.z) * m.pose.rz);
  };
  let s = route.turnoutS;
  while (s > route.turnoutS - 60 && outside(s) > 0.012) s -= 0.5;
  return Math.round(s / 5) * 5;
}

const round = (v: number, p = 1e4): number => Math.round(v * p) / p;

/**
 * Builds the drivable route. `main` is the forward Blue Line spline, `stations` its 25 stations, and
 * `fromCode` the station it starts from.
 */
export function buildYardRoute(main: TrackSpline, stations: StationData[], fromCode = 'KLMT'): YardRoute {
  const first = stations.find((s) => s.code === fromCode)!;
  const mutt = stations.find((s) => s.code === 'MUTT')!;

  const labelNear = (q: PathPoint): number => {
    let best = Infinity;
    let label = 0;
    for (const m of main.samples) {
      const d2 = (m.x - q.x) ** 2 + (m.z - q.z) ** 2;
      if (d2 < best) {
        best = d2;
        label = m.s;
      }
    }
    return label;
  };
  const turnoutFwdS = labelNear(TURNOUT_XZ);
  const spurLevelFwdS = labelNear(SPUR_LEVEL_XZ);

  // 1. Main line: from behind the first platform to the turnout, along the track that the spur leaves from.
  //    The train comes on the other one and changes over just before; step 3 moves that part across.
  const pts: PathPoint[] = [];
  for (let s = first.s + 260; s > turnoutFwdS; s -= main.stepM) {
    const p = main.sampleOffset(s, -main.getTrackCentreAt(s));
    pts.push({ x: p.x, z: p.z });
  }
  const mainFine = resample(pts, 1);

  // 2. Spur, ramp, throat crossover and stabling line, from the OSM centrelines
  const yardPart: PathPoint[] = [
    ...toPts(YARD_TRACKS.spurNorth).slice(3),
    ...toPts(YARD_TRACKS.rampNorth).slice(1),
    ...toPts(YARD_TRACKS.yardNorth).slice(1, 2),
    ...toPts(YARD_TRACKS.throatA).slice(1),
    ...yardTrackPoints('stable1'),
  ];
  const fine = resample([...mainFine, ...yardPart], 1);
  const join = mainFine.length;
  const eased = gaussian(fine, (i) => 12 * smooth01((i - (join - 45)) / 45));

  // 3. Trains towards Aluva keep left, on the surveyed line itself, up to the crossover
  const cross = muttomCrossover({ turnoutFwdS });
  let k = main.lastIndex;
  const laid = eased.map((p, i) => {
    if (i >= join) return p;
    const d2 = (n: number): number => (main.samples[n].x - p.x) ** 2 + (main.samples[n].z - p.z) ** 2;
    if (i === 0) for (let n = 0; n <= main.lastIndex; n++) if (d2(n) < d2(k)) k = n;
    while (k > 0 && d2(k - 1) < d2(k)) k--;
    const m = main.samples[k];
    const s = m.s + (p.x - m.x) * m.tx + (p.z - m.z) * m.tz;
    const over = main.getTrackCentreAt(s) * smooth01((s - cross.from) / (cross.to - cross.from));
    const q = main.sampleAt(s);
    return { x: p.x + q.rx * over, z: p.z + q.rz * over };
  });
  const plan = new PlanPath(resample(laid, STEP_M), STEP_M);

  const locate = (x: number, z: number): number => plan.nearest(x, z).d;
  const turnoutS = locate(mainFine[join - 1].x, mainFine[join - 1].z);
  const placeOn = (s: number, right: number): number => {
    const p = main.sampleOffset(s, right);
    return locate(p.x, p.z);
  };
  const crossoverFromS = placeOn(cross.to, 0);
  const crossoverToS = placeOn(cross.from, -main.getTrackCentreAt(cross.from));
  const crossoverClearS = crossoverToS + TRAIN_LENGTH_M;
  const rampTopS = locate(-1372, 3950.5);
  const washS = locate(WASH_XZ.x, WASH_XZ.z);
  const rampSlowS = washS - 130;
  const washSlowS = washS - 55;
  const washClearS = washS + WASH_LENGTH_M + TRAIN_LENGTH_M;
  const rampFootS = locate(-998.8, 3688.6);
  const throatS = locate(-886, 3585.8);
  const canopyS = locate(-678, 3436.3);
  const stopS = plan.lengthM - 12;

  // 4. Label of the nearest point of the forward spline
  const fwd = plan.pts.map((p, i) => {
    const onMain = i * STEP_M <= turnoutS;
    let best = Infinity;
    let label = 0;
    const from = onMain ? turnoutFwdS - 20 : turnoutFwdS - 860;
    const to = onMain ? first.s + 300 : turnoutFwdS + 40;
    for (let k = Math.floor(from / main.stepM); k <= Math.ceil(to / main.stepM); k++) {
      const m = main.samples[Math.min(main.lastIndex, k)];
      const d2 = (m.x - p.x) ** 2 + (m.z - p.z) ** 2;
      if (d2 < best) {
        best = d2;
        label = m.s;
      }
    }
    return label;
  });

  // 5. Rail height: the viaduct's own profile, then level over the railway, then the ramp
  const levelY = main.sampleAt(spurLevelFwdS).y;
  const rawY = plan.pts.map((p, i) => {
    const s = i * STEP_M;
    if (s <= turnoutS) {
      // Interpolate between forward samples by plan position for an even height profile
      const k = Math.round(fwd[i] / main.stepM);
      const a = main.samples[Math.max(0, k - 1)];
      const b = main.samples[Math.min(main.lastIndex, k + 1)];
      const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2));
      return main.sampleAt(a.s + (b.s - a.s) * t).y;
    }
    // Share the main deck's height until the two decks part
    if (fwd[i] > spurLevelFwdS && s < rampTopS) return main.sampleAt(fwd[i]).y;
    // Down the main ramp, almost level through the washer, then the last short drop to the yard
    const knots: Array<[number, number]> = [
      [rampTopS, levelY],
      [washS - 14, WASH_RAIL_Y],
      [washS + WASH_LENGTH_M + 14, WASH_RAIL_Y - 0.1],
      [rampFootS, YARD_RAIL_Y],
    ];
    if (s <= rampTopS) return levelY;
    const k = knots.findIndex(([ks]) => s < ks);
    if (k < 0) return YARD_RAIL_Y;
    const [s0, y0] = knots[k - 1];
    const [s1, y1] = knots[k];
    return y0 + ((y1 - y0) * (s - s0)) / (s1 - s0);
  });
  // Vertical curves on the spur only; the main line keeps the height its rails are drawn at
  const ys = rawY.map((y, i) => {
    const w = smooth01((i * STEP_M - turnoutS) / 40);
    if (w === 0) return y;
    let sw = 0;
    let sum = 0;
    for (let k = -14; k <= 14; k++) {
      const g = Math.exp((-k * k) / 32);
      sw += g;
      sum += g * rawY[Math.max(0, Math.min(rawY.length - 1, i + k))];
    }
    return y + (sum / sw - y) * w;
  });

  const n = plan.pts.length;
  const samples: TrackSample[] = plan.pts.map((p, i) => {
    const s = i * STEP_M;
    const a = plan.pts[Math.max(0, i - 1)];
    const b = plan.pts[Math.min(n - 1, i + 1)];
    const ya = ys[Math.max(0, i - 1)];
    const yb = ys[Math.min(n - 1, i + 1)];
    const run = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const len = Math.hypot(run, yb - ya);
    const m = main.sampleAt(fwd[i]);
    const onMain = s < turnoutS;
    // Radius from the heading change over ±15 m
    const h0 = plan.at(Math.max(0, s - 15));
    const h1 = plan.at(Math.min(plan.lengthM - 0.01, s + 15));
    const turn = Math.abs(Math.atan2(h0.tx * h1.tz - h0.tz * h1.tx, h0.tx * h1.tx + h0.tz * h1.tz));
    const onCrossover = s > crossoverFromS - 15 && s < crossoverToS + 15;
    const radius = onMain && !onCrossover ? m.radius : Math.min(10000, turn > 1e-4 ? 30 / turn : 10000);
    let limitKmh = main.limitAt(fwd[i]);
    if (s >= canopyS) limitKmh = YARD_LIMITS.stabling;
    else if (s >= washClearS) limitKmh = YARD_LIMITS.yard;
    else if (s >= washS - 5) limitKmh = YARD_LIMITS.wash;
    else if (s >= washSlowS) limitKmh = YARD_LIMITS.washApproach;
    else if (s >= rampSlowS) limitKmh = YARD_LIMITS.yard;
    else if (s >= turnoutS) limitKmh = YARD_LIMITS.spur;
    if (s > crossoverFromS - STEP_M && s < crossoverClearS) limitKmh = Math.min(limitKmh, CROSSOVER_KMH);
    return {
      s,
      x: round(p.x),
      y: round(ys[i]),
      z: round(p.z),
      tx: round((b.x - a.x) / len, 1e6),
      ty: round((yb - ya) / len, 1e6),
      tz: round((b.z - a.z) / len, 1e6),
      radius: round(radius, 10),
      grade: round(onMain ? -m.grade : (yb - ya) / run, 1e5),
      limitKmh,
    };
  });

  const platformStop = (st: StationData): number => {
    return placeOn(st.s - FRONT_FROM_PLATFORM_CENTRE_M, 0) + FRONT_FROM_PLATFORM_CENTRE_M;
  };

  const routeStations: StationData[] = [
    { ...first, index: 0, s: platformStop(first), schedSec: 0, isDemoEnd: false, isTerminal: true },
    { ...mutt, index: 1, s: platformStop(mutt), schedSec: 125, isDemoEnd: false, isTerminal: false },
    {
      ...mutt,
      index: 2,
      name: 'Muttom Yard',
      nameMl: 'മുട്ടം യാർഡ്',
      nameHi: 'मुट्टम यार्ड',
      code: YARD_STATION_CODE,
      s: stopS,
      x: round(plan.at(stopS).x),
      y: YARD_RAIL_Y,
      z: round(plan.at(stopS).z),
      tx: round(plan.at(stopS).tx),
      tz: round(plan.at(stopS).tz),
      hasIsland: false,
      schedSec: 405,
      isDemoEnd: false,
      isTerminal: true,
      isYard: true,
    },
  ];

  const track: TrackData = {
    meta: {
      name: `${first.name} → Muttom → Muttom Yard`,
      osmRelation: 0,
      attribution: '© OpenStreetMap contributors (ODbL)',
      stepM: STEP_M,
      totalLengthM: plan.lengthM,
      sampleCount: n,
      stationCount: routeStations.length,
      aluvaOrigin: { lat: 10.1102298, lon: 76.3493897 },
    },
    samples,
  };

  return {
    track,
    spline: new TrackSpline(track),
    stations: routeStations,
    turnoutS,
    turnoutFwdS,
    crossoverFromS,
    crossoverClearS,
    washS,
    washClearS,
    rampSlowS,
    washSlowS,
    rampTopS,
    rampFootS,
    throatS,
    canopyS,
    stopS,
    worldS: (s) => {
      const f = Math.max(0, Math.min(n - 1.000001, s / STEP_M));
      const i = Math.floor(f);
      return fwd[i] + (fwd[i + 1] - fwd[i]) * (f - i);
    },
  };
}

/**
 * Stopping point to give the ATP for a red signal at `redS`, if that comes before the station. The ATP
 * tolerates a 14 m overrun of its target and drops it after that, so a signal target is set back
 * by a little more and then kept inside the window: a train standing at a red stays held.
 */
export const stopAtRed = (redS: number, trainS: number, stationS: number): number =>
  Math.min(stationS, Math.max(redS - 17, trainS - 13.9999));

/**
 * Route setting for the depot move. Each signal holds red until the train is close, then clears
 * once the points ahead are set. While one is red it limits how far the train may run.
 */
export class YardInterlocking {
  readonly signals: YardSignal[];
  private timers: number[];
  private readonly specs: readonly YardSignalSpec[];

  constructor(route: Pick<YardRoute, 'rampFootS' | 'throatS'> | readonly YardSignalSpec[]) {
    this.specs = 'rampFootS' in route
      ? [
          { id: 'MY1', s: route.rampFootS - 15, armDistM: 170, settingSec: 6 },
          { id: 'MY2', s: route.throatS - 22, armDistM: 190, settingSec: 5 },
        ]
      : route;
    this.signals = this.specs.map(({ id, s }) => ({ id, s, clear: false }));
    this.timers = this.signals.map(() => 0);
  }

  reset(): void {
    this.signals.forEach((s) => (s.clear = false));
    this.timers = this.signals.map(() => 0);
  }

  update(dt: number, trainS: number): void {
    this.signals.forEach((sig, i) => {
      if (sig.clear || trainS < sig.s - this.specs[i].armDistM) return;
      this.timers[i] += dt;
      if (this.timers[i] >= this.specs[i].settingSec) sig.clear = true;
    });
  }

  /** The first red signal ahead of the train, if any. */
  nextRed(trainS: number): YardSignal | null {
    return this.signals.find((s) => !s.clear && s.s > trainS) ?? null;
  }

  /** Stopping point to give the ATP: the station, or a red signal if that comes first. */
  atpTargetS(trainS: number, stationS: number): number {
    const red = this.nextRed(trainS);
    return red ? stopAtRed(red.s, trainS, stationS) : stationS;
  }
}
