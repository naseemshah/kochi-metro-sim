// SPDX-License-Identifier: GPL-3.0-or-later
//
// Phase 3 of the Kochi Metro, a proposal: Aluva to the airport. Nothing here comes from KMRL, which has
// published no alignment and last said that the whole line would be elevated. This is the game's own
// design: on a viaduct along the median of NH 544 to Kariyad, then underground to the airport.
//
// Distances along the line ("chainage", c) are metres from the middle of Aluva's platforms. Trains keep
// left: the airport-bound track carries on from the platform where Blue Line trains end their trip,
// and the Aluva-bound one runs into the platform where they begin it.
import { NOSE_TO_PLATFORM_END_M, PLATFORM_LENGTH_M, platformEnds } from './berth';
import { TRAIN_CONSTANTS } from './physics';
import { TURNBACK_CODE, buildCrossoverTrack, gradeProfile, withGeometry } from './pinkLine';
import { TrackSpline } from './spline';
import type { StationData, TrackSample } from '../types';
import { gaussian, type PathPoint } from './yardRoute';

export const AIRPORT_NOTICE = 'Preview of a proposed line. Not approved. Unofficial. The tunnel is our own idea.';

const STEP_M = 5;
const FRONT_FROM_CENTRE_M = PLATFORM_LENGTH_M / 2 - NOSE_TO_PLATFORM_END_M;
/** Beyond Aluva platform, keep the first 22 m straight along the existing dead-end stub before easing into curves. */
const DEAD_END_M = 22;
const EASE_M = 14;

/**
 * Where the straights of the centre line meet [x, z] on the game's map, and the radius of the curve
 * that joins them. The first straight is the Blue Line's own, carried on past Aluva. Up to Kariyad
 * they are fitted to the median of NH 544 in OpenStreetMap; from there on they are our own.
 */
const BENDS: ReadonlyArray<readonly [number, number, number]> = [
  [-79.7, -177.8, 250], [-247.6, -298, 700], [-427.7, -505.8, 750], [-673.4, -999.1, 1725], [-993.4, -1439.1, 470],
  [-1038.3, -1550, 160], [-1023.5, -1645.2, 181], [-947.2, -1744.9, 888], [-837, -1854.3, 2500], [-570.6, -2132.1, 662],
  [-484.4, -2197.6, 293], [-370.9, -2232.6, 310], [-222, -2222.9, 2500], [288.3, -2196, 165], [388.3, -2395.4, 344],
  [402.3, -2433.4, 1022], [462.8, -2619.5, 298], [435.5, -2945.4, 687], [448.2, -3075, 816], [432.4, -3360.3, 2472],
  [375.5, -3699.6, 547], [373.7, -3782.2, 402], [388.2, -3864.5, 567], [521.3, -4271, 537], [525.5, -4497.1, 900],
  [594.2, -4767.2, 291], [553.5, -5029.5, 274], [574.5, -5130.7, 190], [646.9, -5216.7, 291], [810.6, -5306.9, 876],
  [977.9, -5450.2, 255], [1218.8, -5519, 333], [1381.5, -5644, 351], [1863.8, -5787.1, 500], [2358.9, -5789.1, 300],
  [3154, -5431.1, 300], [3674.1, -5429.1, 800], [4044.2, -5464.1, 300], [4284.2, -5371.1, 300],
];
/** End of the last straight, past the turnback beyond the airport platforms. */
const LAST: readonly [number, number] = [4740, -5371.1];

interface AirportStop {
  code: string;
  name: string;
  nameMl: string;
  nameHi: string;
  lat: number;
  lon: number;
  /** Arrival from Aluva, and from the airport, in seconds, with 30 s stops. */
  sched: readonly [number, number];
  underground?: boolean;
}

/** Positions are estimates from the places the stations are named after. */
export const AIRPORT_STOPS: readonly AirportStop[] = [
  { code: 'ALVA', name: 'Aluva', nameMl: 'ആലുവാ', nameHi: 'आलुवा', lat: 10.1102298, lon: 76.3493897, sched: [0, 1018] },
  { code: 'TKKA', name: 'Thottakkattukara', nameMl: 'തോട്ടക്കാട്ടുകര', nameHi: 'तोट्टक्काट्टुकरा', lat: 10.114, lon: 76.3464, sched: [58, 932] },
  { code: 'KNPM', name: 'Kunnampuram', nameMl: 'കുന്നുംപുറം', nameHi: 'कुन्नुमपुरम', lat: 10.1301, lon: 76.3455, sched: [230, 760] },
  { code: 'PRBM', name: 'Parambayam', nameMl: 'പറമ്പയം', nameHi: 'परम्बयम', lat: 10.1355, lon: 76.3535, sched: [380, 610] },
  { code: 'NDBY', name: 'Nedumbassery', nameMl: 'നെടുമ്പാശേരി', nameHi: 'नेडुम्बाश्शेरी', lat: 10.1456, lon: 76.3532, sched: [494, 496] },
  { code: 'ATHN', name: 'Athani', nameMl: 'അത്താണി', nameHi: 'अत्ताणी', lat: 10.1564, lon: 76.3543, sched: [602, 388] },
  { code: 'KRYD', name: 'Kariyad', nameMl: 'കരിയാട്', nameHi: 'करियाड', lat: 10.16228, lon: 76.36746, sched: [764, 224] },
  { code: 'ARLY', name: 'Airport Railway Station', nameMl: 'എയർപോർട്ട് റെയിൽവേ സ്റ്റേഷൻ', nameHi: 'एयरपोर्ट रेलवे स्टेशन', lat: 10.15907, lon: 76.37952, sched: [894, 92], underground: true },
  { code: 'AIRP', name: 'Airport', nameMl: 'വിമാനത്താവളം', nameHi: 'हवाई अड्डा', lat: 10.15853, lon: 76.39022, sched: [1018, 0], underground: true },
];

/** Stations moved along the line (m) from the spot opposite, off a sharp curve. */
const SHIFTS: Readonly<Record<string, number>> = { KNPM: -175, ATHN: -220 };

/** Highest speed for a curve, in steps of 5 km/h, as the project report sets it for the other lines. */
export const curveKmh = (radius: number): number => Math.min(80, Math.floor((3.75 * Math.sqrt(radius)) / 5) * 5);

/** The straights and curves of the table, every metre from the end of the Blue Line. */
function tracePlan(start: PathPoint): Array<PathPoint & { radius: number }> {
  const turns = BENDS.map(([x, z, r], i) => {
    const a = i ? { x: BENDS[i - 1][0], z: BENDS[i - 1][1] } : start;
    const [nx, nz] = i < BENDS.length - 1 ? BENDS[i + 1] : LAST;
    const h1 = Math.atan2(z - a.z, x - a.x);
    const h2 = Math.atan2(nz - z, nx - x);
    const turn = Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1));
    const t = r * Math.tan(Math.abs(turn) / 2);
    return { h1, turn, r, from: { x: x - t * Math.cos(h1), z: z - t * Math.sin(h1) }, len: r * Math.abs(turn) };
  });
  const raw: Array<PathPoint & { radius: number }> = [{ ...start, radius: Infinity }];
  for (const { h1, turn, r, from, len } of turns) {
    const side = Math.sign(turn);
    const mid = { x: from.x - side * r * Math.sin(h1), z: from.z + side * r * Math.cos(h1) };
    const n = Math.max(2, Math.ceil(len));
    for (let k = 0; k <= n; k++) {
      const h = h1 + (turn * k) / n;
      raw.push({ x: mid.x + side * r * Math.sin(h), z: mid.z - side * r * Math.cos(h), radius: k < n ? r : Infinity });
    }
  }
  raw.push({ x: LAST[0], z: LAST[1], radius: Infinity });

  const out = [raw[0]];
  let need = 1;
  for (let i = 1; i < raw.length; i++) {
    const [a, b] = [raw[i - 1], raw[i]];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    for (; need <= len; need++) {
      const t = need / len;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, radius: a.radius });
    }
    need -= len;
  }
  return out;
}

export interface PlanPose extends PathPoint {
  rx: number;
  rz: number;
}

/** What carries the track: columns, solid walls, an open cutting or a tunnel. */
export type Structure = 'viaduct' | 'ramp' | 'cutting' | 'tunnel';

export interface AirportRoute {
  spline: TrackSpline;
  stations: StationData[];
  /** Chainage from Aluva of a position along this route, and the reverse. */
  cAt: (s: number) => number;
  sAt: (c: number) => number;
  /** Position on the forward Blue Line, carried on with negative distances past its end. */
  blueS: (s: number) => number;
}

export interface AirportLine {
  /** The right-hand track seen from Aluva. Everything beside the line is placed by distance along it. */
  axis: AirportRoute;
  /** Aluva to the airport. */
  out: AirportRoute;
  /** The airport to Aluva. */
  back: AirportRoute;
  /** The outbound track, crossing to the other one in the turnback beyond the airport. */
  turn: AirportRoute;
  /** Where it crosses over, as chainages. */
  crossover: { from: number; to: number };
  /** Between the two tracks. */
  trackCentreM: number;
  /** Chainage where the Blue Line's own track ends. */
  joinC: number;
  /** End of the track, past the airport platforms. */
  endC: number;
  /** Middle of the deck: a point `right` metres to the right of it, seen towards the airport. */
  pointAt: (c: number, right?: number) => PlanPose;
  /** Rail above the street; negative underground. */
  railAt: (c: number) => number;
  structureAt: (c: number) => Structure;
  /** Where the solid ramp, the cutting and the tunnel begin. */
  rampC: number;
  cuttingC: number;
  mouthC: number;
  /** Middle of a station's platforms. */
  stationC: (code: string) => number;
  isUnderground: (code: string) => boolean;
}

const RAIL_M = 12.5;
/**
 * The line leaves Aluva at the Blue Line's height, which clears the arches of the Periyar bridge. The
 * next station is too close behind the bridge to come down before it, so the easing starts after it.
 */
const TOP_AFTER_TKKA_M = 110;
const EASE_DOWN = 0.02;
/** The descent past Kariyad, and the depths it leads to. */
const DESCENT = 0.035;
const TOP_AFTER_KARIYAD_M = 340;
const PLATFORM_DEPTH_M = 15;
const LOW_POINT_M = 16.5;
/** Rail below the street where the roof begins, and above it where columns give way to solid walls. */
const MOUTH_DEPTH_M = 6.5;
const RAMP_FROM_M = 4.2;
/** Below this the track lies in a cutting: its slab is under the street. */
const CUTTING_FROM_M = 0.75;
/** The crossover lies this far past the middle of the airport platforms, as the one at Infopark does. */
const CROSSOVER_FROM_M = 80;
const CROSSOVER_LENGTH_M = 66;
/** Between the crossover and the last coach of a train that stands in the turnback. */
const CLEAR_OF_POINTS_M = 12;
/** From the platforms to the end of the track: the crossover, a whole train, and room before the buffers. */
const OVERRUN_M = 182;
/** The world along the Blue Line reaches this far past Aluva. */
const BLUE_LAND_M = -560;

export function buildAirportLine(blue: TrackSpline, blueStations: StationData[]): AirportLine {
  const aluva = blueStations.find((s) => s.code === 'ALVA')!;
  const platform = platformEnds(aluva);
  const joinC = (platform.from + platform.to) / 2;
  const trackCentreM = blue.getTrackCentreAt(0);
  const half = trackCentreM / 2;

  // Behind the join the line is the Blue Line itself, so a whole train has rails under it at Aluva
  const behindS = platform.to + 45;
  const plan = tracePlan(blue.sampleOffset(0, -half));
  const eased = gaussian(plan, (i) => Math.max(0, Math.min(EASE_M, (i - (DEAD_END_M + 2)) * 0.45)));
  const centre: Array<PathPoint & { radius: number }> = [];
  for (let s = Math.floor(behindS); s > 0; s--) {
    const p = blue.sampleOffset(s, -blue.getTrackCentreAt(s) / 2);
    centre.push({ x: p.x, z: p.z, radius: p.pose.radius });
  }
  const joinI = centre.length;
  eased.forEach((p, i) => centre.push({ ...p, radius: plan[i].radius }));
  const poses: PlanPose[] = centre.map((p, i) => {
    const a = centre[Math.max(0, i - 1)];
    const b = centre[Math.min(centre.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: p.x, z: p.z, rx: -(b.z - a.z) / l, rz: (b.x - a.x) / l };
  });
  // Samples are a metre apart, give or take the easing, so chainage runs along the real length
  const cs = new Float64Array(centre.length);
  cs[joinI] = joinC;
  const gap = (i: number): number => Math.hypot(centre[i].x - centre[i - 1].x, centre[i].z - centre[i - 1].z);
  for (let i = joinI + 1; i < cs.length; i++) cs[i] = cs[i - 1] + gap(i);
  for (let i = joinI - 1; i >= 0; i--) cs[i] = cs[i + 1] - gap(i + 1);

  const indexAt = (list: ArrayLike<number>, v: number): number => {
    const down = list[list.length - 1] < list[0];
    let lo = 0;
    let hi = list.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (list[m] <= v !== down) lo = m;
      else hi = m;
    }
    return lo + Math.max(0, Math.min(1, (v - list[lo]) / (list[hi] - list[lo] || 1)));
  };
  const pointAt = (c: number, right = 0): PlanPose => {
    const f = Math.min(poses.length - 1.0001, indexAt(cs, c));
    const i = Math.floor(f);
    const [a, b] = [poses[i], poses[i + 1]];
    const mix = (p: number, q: number): number => p + (q - p) * (f - i);
    const [rx, rz] = [mix(a.rx, b.rx), mix(a.rz, b.rz)];
    return { x: mix(a.x, b.x) + rx * right, z: mix(a.z, b.z) + rz * right, rx, rz };
  };

  // --- Stations, each opposite the place it is named after -------------------------------------------
  const home = blueStations.find((s) => s.code === 'ALVA')!;
  const rad = Math.PI / 180;
  const middles = new Map<string, number>([['ALVA', 0]]);
  for (const st of AIRPORT_STOPS.slice(1)) {
    const x = (st.lon - home.lon) * rad * 6371000 * Math.cos(home.lat * rad);
    const z = -(st.lat - home.lat) * rad * 6371000;
    let best = Infinity;
    for (let i = joinI; i < centre.length; i++) {
      const d = Math.hypot(centre[i].x - x, centre[i].z - z);
      if (d < best) {
        best = d;
        middles.set(st.code, Math.round(cs[i]));
      }
    }
  }
  for (const [code, shift] of Object.entries(SHIFTS)) middles.set(code, middles.get(code)! + shift);
  const stationC = (code: string): number => middles.get(code)!;

  // --- Levels ------------------------------------------------------------------------------------------
  const [rail, air] = [stationC('ARLY'), stationC('AIRP')];
  const endC = air + PLATFORM_LENGTH_M / 2 + OVERRUN_M;
  const top = stationC('KRYD') + TOP_AFTER_KARIYAD_M;
  const aluvaRailM = blue.sampleAt(0).y;
  const high = stationC('TKKA') + TOP_AFTER_TKKA_M;
  const knots = [
    [0, aluvaRailM], [high, aluvaRailM], [high + Math.max(1, Math.abs(aluvaRailM - RAIL_M) / EASE_DOWN), RAIL_M], [top, RAIL_M], [top + (RAIL_M + PLATFORM_DEPTH_M) / DESCENT, -PLATFORM_DEPTH_M], [rail + 75, -PLATFORM_DEPTH_M],
    [(rail + air) / 2, -LOW_POINT_M], [air - 75, -PLATFORM_DEPTH_M], [endC + 50, -PLATFORM_DEPTH_M],
  ] as const;
  const railAt = (c: number): number => (c <= joinC ? blue.sampleAt(joinC - c).y : gradeProfile(knots, c));
  const reaches = (y: number): number => top + (RAIL_M - y) / DESCENT;
  const [rampC, cuttingC, mouthC] = [RAMP_FROM_M, CUTTING_FROM_M, -MOUTH_DEPTH_M].map(reaches);
  const structureAt = (c: number): Structure => (c < rampC ? 'viaduct' : c < cuttingC ? 'ramp' : c < mouthC ? 'cutting' : 'tunnel');

  // --- The two tracks -------------------------------------------------------------------------------------
  const limits = centre.map((p) => (Number.isFinite(p.radius) ? curveKmh(p.radius) : 80));
  const last = indexAt(cs, endC);
  /** The track on the right (1) or the left (-1) of the middle seen from Aluva, for trains towards the airport or back. */
  const layTrack = (side: 1 | -1, up: boolean): AirportRoute => {
    const pts = poses.slice(0, Math.floor(last) + 1).map((p, i) => ({
      x: p.x + p.rx * half * side, z: p.z + p.rz * half * side, c: cs[i], y: railAt(cs[i]), limitKmh: limits[i],
    }));
    if (!up) pts.reverse();
    const at: typeof pts = [pts[0]];
    let need = STEP_M;
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (; need <= len; need += STEP_M) {
        const mix = (p: number, q: number): number => p + ((q - p) * need) / len;
        at.push({ x: mix(a.x, b.x), z: mix(a.z, b.z), c: mix(a.c, b.c), y: mix(a.y, b.y), limitKmh: Math.min(a.limitKmh, b.limitKmh) });
      }
      need -= len;
    }
    const samples: TrackSample[] = withGeometry(at);
    const spline = new TrackSpline(
      {
        meta: {
          name: up ? 'Airport Line: Aluva → Airport' : 'Airport Line: Airport → Aluva',
          osmRelation: 0,
          attribution: 'Our own design along roads in OpenStreetMap; not published by KMRL',
          stepM: STEP_M,
          totalLengthM: (samples.length - 1) * STEP_M,
          sampleCount: samples.length,
          stationCount: AIRPORT_STOPS.length,
          aluvaOrigin: { lat: home.lat, lon: home.lon },
        },
        samples,
      },
      trackCentreM
    );
    const along = at.map((p) => p.c);
    const cAt = (s: number): number => {
      const f = Math.max(0, Math.min(along.length - 1.000001, s / STEP_M));
      const i = Math.floor(f);
      return along[i] + (along[i + 1] - along[i]) * (f - i);
    };
    const sAt = (c: number): number => indexAt(along, c) * STEP_M;
    const list = up ? AIRPORT_STOPS : AIRPORT_STOPS.slice().reverse();
    const stations = list.map((p, index): StationData => {
      const s = sAt(stationC(p.code)) + FRONT_FROM_CENTRE_M;
      const q = spline.sampleAt(s);
      return {
        index, name: p.name, nameMl: p.nameMl, nameHi: p.nameHi, code: p.code, s,
        x: q.x, y: q.y, z: q.z, tx: q.tx, tz: q.tz,
        platformSide: 'both', hasIsland: false,
        schedSec: p.sched[up ? 0 : 1],
        isDemoEnd: false,
        isTerminal: index === 0 || index === list.length - 1,
        lat: p.lat, lon: p.lon,
      };
    });
    return { spline, stations, cAt, sAt, blueS: (s) => Math.max(BLUE_LAND_M, joinC - cAt(s)) };
  };

  const out = layTrack(-1, true);
  const crossover = { from: air + CROSSOVER_FROM_M, to: air + CROSSOVER_FROM_M + CROSSOVER_LENGTH_M };
  const turn = ((): AirportRoute => {
    const spline = buildCrossoverTrack(out.spline, out.sAt(crossover.from), out.sAt(crossover.to), 'leave');
    const last = out.stations[out.stations.length - 1];
    const s = out.sAt(crossover.to + TRAIN_CONSTANTS.lengthM + CLEAR_OF_POINTS_M);
    const q = spline.sampleAt(s);
    return {
      ...out,
      spline,
      stations: [
        { ...last, index: 0, schedSec: 0 },
        {
          ...last, index: 1, name: 'Airport turnback', nameMl: 'എയർപോർട്ട് ടേൺബാക്ക്', nameHi: 'एयरपोर्ट टर्नबैक', code: TURNBACK_CODE,
          s, x: q.x, y: q.y, z: q.z, tx: q.tx, tz: q.tz, schedSec: 90, isYard: true, isTurnback: true,
        },
      ],
    };
  })();

  return {
    axis: layTrack(1, true), out, back: layTrack(1, false), turn, crossover, trackCentreM, joinC, endC, pointAt, railAt, structureAt,
    rampC, cuttingC, mouthC, stationC,
    isUnderground: (code) => !!AIRPORT_STOPS.find((p) => p.code === code)?.underground,
  };
}
