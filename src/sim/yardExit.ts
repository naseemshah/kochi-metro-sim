// SPDX-License-Identifier: GPL-3.0-or-later
//
// Playable route out of Muttom Metro Yard: stabling line 1 -> second ramp track -> Muttom.
//
// Trains come in by one ramp track, through the washer, and leave by the other. The spur joins the
// track towards Aluva, so a crossover north of Muttom takes the train over to the platform for
// Thrippunithura. OpenStreetMap does not map that crossover; its place is assumed.
import { CROSSOVER_KMH, withGeometry } from './pinkLine';
import { TRAIN_CONSTANTS } from './physics';
import type { TrackSpline as Spline } from './spline';
import { TrackSpline } from './spline';
import {
  PlanPath, YARD_LIMITS, YARD_RAIL_Y, YARD_STATION_CODE, buildPlanPath, gaussian, resample, smooth01, yardTrackPoints,
  type PathPoint, type YardRoute, type YardSignalSpec,
} from './yardRoute';
import type { StationData } from '../types';

const STEP_M = 5;
const L = TRAIN_CONSTANTS.lengthM;
/** Where the second track branches off the drive line, past the turnout, and how long that takes. */
const BRANCH_AFTER_TURNOUT_M = 18;
const BRANCH_LENGTH_M = 78;
/** Distance between the two spur tracks where they run side by side. */
const SPUR_SPACING_M = 4.7;
/** Where stabling line 1 meets the second track, as a distance past the throat. */
const STABLING_JOIN_M = 97;
/** Track kept beyond the Muttom stop. */
const RUN_ON_M = 260;

export interface YardSouth {
  plan: PlanPath;
  yAt: (d: number) => number;
}

/**
 * The second track, from its turnout on the spur down to the yard. It really starts at a third
 * platform track in Muttom station. The game's station has none, so here it branches off just
 * after the spur's own turnout instead.
 */
export function buildYardSouth(route: YardRoute): YardSouth {
  const { spline } = route;
  const branchS = route.turnoutS + BRANCH_AFTER_TURNOUT_M;
  const branch: PathPoint[] = [];
  for (let k = 0; k <= 14; k++) {
    const t = k / 14;
    const p = spline.sampleAt(branchS + t * BRANCH_LENGTH_M);
    const off = SPUR_SPACING_M * smooth01(t);
    branch.push({ x: p.x + p.rx * off, z: p.z + p.rz * off });
  }
  const end = branch[branch.length - 1];
  const spur = yardTrackPoints('spurSouth').filter((p) => p.x > end.x + 8);
  const plan = buildPlanPath([branch, spur, yardTrackPoints('rampSouth'), yardTrackPoints('yardSouth')], 6);

  const from = Math.ceil(route.turnoutS / 5) * 5;
  /** Height of the drive line beside a point, as the second track runs down next to it. */
  const beside = (x: number, z: number): number => {
    let best = Infinity;
    let y = YARD_RAIL_Y;
    for (const s of spline.samples) {
      if (s.s < from || s.s > route.rampFootS + 60) continue;
      const d2 = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d2 < best) {
        best = d2;
        // Between samples: follow the local slope
        y = s.y + ((x - s.x) * s.tx + (z - s.z) * s.tz) * s.ty;
      }
    }
    return y;
  };
  const ys = Array.from({ length: Math.ceil(plan.lengthM / 2.5) + 2 }, (_, i) => {
    const p = plan.at(i * 2.5);
    return p.x > -960 ? YARD_RAIL_Y : beside(p.x, p.z);
  });
  return {
    plan,
    yAt: (d) => {
      const i = Math.min(ys.length - 2, Math.floor(Math.max(0, d) / 2.5));
      return ys[i] + (ys[i + 1] - ys[i]) * (d / 2.5 - i);
    },
  };
}

/** Crossover between the spur turnout and the Muttom platforms, as forward chainages. */
export const muttomCrossover = (route: Pick<YardRoute, 'turnoutFwdS'>): { from: number; to: number } => ({
  from: route.turnoutFwdS + 20,
  to: route.turnoutFwdS + 84,
});

export interface YardExit {
  spline: Spline;
  /** Muttom Yard, then Muttom. */
  stations: StationData[];
  /** Matching position on the forward Blue Line. */
  worldS: (s: number) => number;
  /** Position on the way out of a place on the way in, for the parts both share. */
  canopyClearS: number;
  rampFootS: number;
  rampTopS: number;
  /** Where the spur meets the main line, and where the last coach is off the crossover. */
  turnoutS: number;
  crossoverFromS: number;
  crossoverClearS: number;
  signals: YardSignalSpec[];
}

interface Laid extends PathPoint {
  y: number;
  fwd: number;
}

/** `main` is the forward Blue Line; `route` the way into the yard. */
export function buildYardExit(main: Spline, stations: StationData[], route: YardRoute): YardExit {
  const drive = route.spline;
  const second = buildYardSouth(route);
  const mutt = stations.find((st) => st.code === 'MUTT')!;
  const cross = muttomCrossover(route);

  // 1. Stabling line 1, from the buffer stop to its turnout
  const joinS = route.throatS + STABLING_JOIN_M;
  const laid: Laid[] = [];
  for (let s = drive.totalLengthM; s > joinS; s -= 1) {
    const p = drive.sampleAt(s);
    laid.push({ x: p.x, y: p.y, z: p.z, fwd: route.worldS(s) });
  }
  // 2. The second track, up the ramp and over the railway to its turnout on the spur
  const at = drive.sampleAt(joinS);
  const joint = laid.length;
  for (let d = second.plan.nearest(at.x, at.z).d - 12; d > 0; d -= 1) {
    const p = second.plan.at(d);
    laid.push({ x: p.x, y: second.yAt(d), z: p.z, fwd: route.worldS(drive.totalLengthM) });
  }
  // 3. The last of the spur, then the main line and across it
  for (let s = route.turnoutS + BRANCH_AFTER_TURNOUT_M - 1; s > route.turnoutS; s -= 1) {
    const p = drive.sampleAt(s);
    laid.push({ x: p.x, y: p.y, z: p.z, fwd: route.worldS(s) });
  }
  const turnoutAt = laid.length;
  for (let s = route.turnoutFwdS + 1; s < mutt.s + RUN_ON_M; s += 1) {
    const p = main.sampleOffset(s, -main.getTrackCentreAt(s) * (1 - smooth01((s - cross.from) / (cross.to - cross.from))));
    laid.push({ x: p.x, y: main.sampleAt(s).y, z: p.z, fwd: s });
  }

  // Round off the joints; the main line stays exactly on its rails
  const bump = (i: number, mid: number, half: number): number => smooth01(1 - Math.abs(i - mid) / half);
  const round = gaussian(laid, (i) => 9 * Math.max(bump(i, joint, 40), bump(i, turnoutAt, 30)));
  const plan = new PlanPath(resample(round, STEP_M), STEP_M);

  // Heights and labels belong to places, so look them up beside each new point
  let k = 0;
  const near = plan.pts.map((p) => {
    let best = Infinity;
    for (let i = k; i < Math.min(laid.length, k + 40); i++) {
      const d2 = (round[i].x - p.x) ** 2 + (round[i].z - p.z) ** 2;
      if (d2 < best) {
        best = d2;
        k = i;
      }
    }
    return k;
  });
  const rawY = near.map((i) => laid[i].y);
  const ys = rawY.map((y, i) => {
    if (near[i] > turnoutAt + 30) return y;
    let sw = 0;
    let sum = 0;
    for (let j = -6; j <= 6; j++) {
      const g = Math.exp((-j * j) / 10);
      sw += g;
      sum += g * rawY[Math.max(0, Math.min(rawY.length - 1, i + j))];
    }
    return sum / sw;
  });

  // On the second track the label is that of the drive line beside it
  const fwd = near.map((i, n) => {
    if (i < joint || i >= turnoutAt) return laid[i].fwd;
    const p = plan.pts[n];
    let best = Infinity;
    let label = 0;
    for (const m of drive.samples) {
      if (m.s < route.turnoutS) continue;
      const d2 = (m.x - p.x) ** 2 + (m.z - p.z) ** 2;
      if (d2 < best) {
        best = d2;
        label = route.worldS(m.s);
      }
    }
    return label;
  });

  const locate = (x: number, z: number): number => plan.nearest(x, z).d;
  const onDrive = (s: number): number => {
    const p = drive.sampleAt(s);
    return locate(p.x, p.z);
  };
  const onMain = (s: number): number => {
    const p = main.sampleOffset(s, -main.getTrackCentreAt(s) * (1 - smooth01((s - cross.from) / (cross.to - cross.from))));
    return locate(p.x, p.z);
  };
  const canopyClearS = onDrive(route.canopyS) + L;
  const rampFootS = onDrive(route.rampFootS);
  const rampTopS = onDrive(route.rampTopS);
  const turnoutS = onMain(route.turnoutFwdS + 1);
  const crossoverFromS = onMain(cross.from);
  const crossoverClearS = onMain(cross.to) + L;

  const samples = withGeometry(
    plan.pts.map((p, i) => {
      const s = i * STEP_M;
      const limitKmh =
        s < canopyClearS ? YARD_LIMITS.stabling
        : s < rampFootS + L ? YARD_LIMITS.yard
        : s < turnoutS ? YARD_LIMITS.spur
        : s < crossoverClearS ? CROSSOVER_KMH
        : main.limitAt(fwd[i]);
      return { x: p.x, y: ys[i], z: p.z, limitKmh };
    })
  );
  const spline = new TrackSpline({
    meta: {
      name: 'Muttom Yard → Muttom', osmRelation: 0, attribution: '© OpenStreetMap contributors (ODbL)', stepM: STEP_M,
      totalLengthM: plan.lengthM, sampleCount: samples.length, stationCount: 2,
      aluvaOrigin: { lat: 10.1102298, lon: 76.3493897 },
    },
    samples,
  });

  // The driver has changed cabs, so the nose is where the last coach stood
  const startS = onDrive(route.stopS) + L;
  const start = spline.sampleAt(startS);
  const yard = route.stations.find((st) => st.code === YARD_STATION_CODE)!;
  const signalS = onDrive(route.turnoutS + BRANCH_AFTER_TURNOUT_M + BRANCH_LENGTH_M) - 25;
  return {
    spline,
    stations: [
      { ...yard, index: 0, s: startS, x: start.x, y: start.y, z: start.z, tx: start.tx, tz: start.tz, schedSec: 0 },
      { ...mutt, index: 1, s: onMain(mutt.s), schedSec: EXIT_SEC, isDemoEnd: false, isTerminal: false },
    ],
    worldS: (s) => {
      const f = Math.max(0, Math.min(fwd.length - 1.000001, s / STEP_M));
      const i = Math.floor(f);
      return fwd[i] + (fwd[i + 1] - fwd[i]) * (f - i);
    },
    canopyClearS, rampFootS, rampTopS, turnoutS, crossoverFromS, crossoverClearS,
    signals: [{ id: 'MY3', s: signalS, armDistM: 210, settingSec: 8 }],
  };
}

/** Booked time from the stabling line to Muttom. */
export const EXIT_SEC = 230;
