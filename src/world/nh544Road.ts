// SPDX-License-Identifier: GPL-3.0-or-later
//
// Draws National Highway 544 where it leaves the viaduct (nh544.ts has its course): the two carriageways
// with their lanes, kerbs, footpaths and median, Aluva's twin flyover, the northbound flyover over the
// Container Road junction, and the two bridges over the railway at Kalamassery. Shapes and lengths of the
// flyovers follow aerial photographs.
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import { isNight, mix, rainOf } from '../sim/weather';
import { createFootprintIndex } from './footprints';
import { GeoBatch, at, disposeGroup, frameAt, type PathLike, type Profile } from './geoKit';
import { DECK_HALF, FLYOVERS, OWN_COURSE, flyoverAt, wayHeight, wayRight, type Highway } from './nh544';
import { CARRIAGEWAY_HALF, HIGHWAY_END, ROAD_Y, WAY_MID_M, type Side } from './northRoad';
import { FOUR_LANE_HALF_M, HIGHWAY_APART, LANE_M, MEDIAN_HALF_M, ROAD_CENTRE_M, roadHalfAt } from './roadPlan';
import type { OsmCorridorData } from './scenery';
import { SiteMaterials, grain } from './siteKit';
import type { TrackSpline } from '../sim/spline';
import { asphalt as drying } from './asphalt';
import { smoothstep } from './vegRandom';

const PIECE_M = 230;
const RANGE_M = 1500;
/** The road keeps kerbs and footpaths until its ramp is this high; from there on it has walls. */
const WALLS_FROM_M = 0.35;
/** Wider than this between the carriageways, each has its own edge instead of a median. */
const MEDIAN_MAX_M = 9;
const SIDES = ['south', 'north'] as const;

export interface HighwayDrawing {
  group: THREE.Group;
  /** Shows what lies near a place on the line. */
  update: (s: number) => void;
  setWeather: (mode: WeatherMode, wet?: number) => void;
  dispose: () => void;
}

/** From the middle of a carriageway to its edges, as [inner, outer]: as under the viaduct where it joins that road. */
function edges(s: number): [number, number] {
  let near = Infinity;
  HIGHWAY_APART.forEach((z, i) => {
    near = Math.min(near, Math.abs(s - z.to));
    if (i > 0) near = Math.min(near, Math.abs(s - z.from));
  });
  const k = 1 - smoothstep(0, 1, (near - 10) / 40);
  return [CARRIAGEWAY_HALF + (WAY_MID_M - MEDIAN_HALF_M - CARRIAGEWAY_HALF) * k, CARRIAGEWAY_HALF + (FOUR_LANE_HALF_M - WAY_MID_M - CARRIAGEWAY_HALF) * k];
}

const steps = (from: number, to: number, step: number): number[] => {
  const n = Math.max(1, Math.ceil((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

/** The parts of a run that pass a test. */
function runs(list: number[], ok: (s: number) => boolean): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  for (const s of list) {
    if (ok(s)) run.push(s);
    else {
      if (run.length > 1) out.push(run);
      run = [];
    }
  }
  if (run.length > 1) out.push(run);
  return out;
}

/** `others` are the mapped roads that meet the highway; its kerbs and median open for them. */
export function drawHighway(highway: Highway, metro: TrackSpline, others: OsmCorridorData['roads']): HighwayDrawing {
  const site = new SiteMaterials();
  const { std, tex, lit } = site;
  const asphalt = drying(std({
    map: tex(256, 256, (ctx) => {
      ctx.fillStyle = '#31363b';
      ctx.fillRect(0, 0, 256, 256);
      grain(ctx, 256, 256, 2600, 0.05, 544);
    }, true),
    roughness: 0.92, metalness: 0.05,
  }));
  const mats = Object.assign(site.mats, {
    asphalt,
    line: std({ color: 0xd9dcd8, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    kerb: std({
      map: tex(32, 64, (ctx) => {
        ctx.fillStyle = '#e4e2da';
        ctx.fillRect(0, 0, 32, 64);
        ctx.fillStyle = '#1d1e20';
        ctx.fillRect(0, 0, 32, 32);
      }, true),
      roughness: 0.85,
    }),
    concrete: std({
      map: tex(256, 256, (ctx) => {
        ctx.fillStyle = '#b7b4aa';
        ctx.fillRect(0, 0, 256, 256);
        grain(ctx, 256, 256, 1500, 0.06, 545);
        // Joints between the wall panels, with streaks below
        ctx.fillStyle = 'rgba(60,58,52,0.35)';
        for (const y of [0, 128]) ctx.fillRect(0, y, 256, 3);
        for (const x of [0, 128]) ctx.fillRect(x, 0, 3, 256);
        ctx.fillStyle = 'rgba(70,72,62,0.10)';
        for (let i = 0; i < 14; i++) ctx.fillRect((i * 73) % 256, 0, 5 + ((i * 31) % 11), 256);
      }, true),
      roughness: 0.93,
    }),
    paint: std({ vertexColors: true, roughness: 0.8 }),
    lamp: lit(std({ color: 0xf6f3e6, roughness: 0.4 }), 0, 0.5, 3, 0xfff0cc),
  });

  const meets = createFootprintIndex();
  for (const [, width, , f] of others) meets.addPolyline(f, width / 2);
  // The road under the viaduct, where it still runs beside the highway
  for (let s = 860; s < HIGHWAY_APART[0].from; s += 20) meets.addTrackStrip(metro, s, Math.min(HIGHWAY_APART[0].from, s + 20), ROAD_CENTRE_M, roadHalfAt(s));

  const ways = { south: highway.way('south'), north: highway.way('north') };
  const middle: PathLike = {
    sampleAt: (s) => {
      const [a, b] = [ways.south.sampleAt(s), ways.north.sampleAt(s)];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      return { x: (a.x + b.x) / 2, y: ROAD_Y, z: (a.z + b.z) / 2, rx: (b.x - a.x) / l, rz: (b.z - a.z) / l };
    },
  };
  const gapHalf = (s: number): number => (wayRight('north', s) - wayRight('south', s)) / 2 - edges(s)[0];
  const open = (path: PathLike, r: number) => (s: number): boolean => {
    const p = path.sampleAt(s);
    return !meets.isBlocked(p.x + p.rx * r, p.z + p.rz * r, 0.4);
  };

  const group = new THREE.Group();
  group.name = 'nh-544-own-course';
  const parts: { from: number; to: number; g: THREE.Group }[] = [];

  for (const z of OWN_COURSE) {
    const start = Math.max(HIGHWAY_END, z.from);
    const n = Math.max(1, Math.round((z.to - start) / PIECE_M));
    for (let i = 0; i < n; i++) {
      const [from, to] = [start + ((z.to - start) * i) / n, start + ((z.to - start) * (i + 1)) / n];
      const b = new GeoBatch();
      for (const side of SIDES) drawWay(b, side, from, to);
      drawMedian(b, from, to);
      if (from < HIGHWAY_APART[0].from + 70 && to > HIGHWAY_APART[0].from) drawJunction(b);
      const g = b.build(mats, ['asphalt', 'line', 'lamp']);
      g.name = `nh-544-${Math.round(from)}`;
      group.add(g);
      parts.push({ from, to, g });
    }
  }

  function drawWay(b: GeoBatch, side: Side, from: number, to: number): void {
    const path = ways[side];
    /** The outer side: left of the southbound carriageway, right of the northbound one, looking south. */
    const out = side === 'south' ? -1 : 1;
    const mirror = (p: Profile): Profile => (out === 1 ? p : (p.map(([r, u]) => [-r, u]) as Profile).reverse());
    const walled = (s: number): boolean => wayHeight(side, s) > WALLS_FROM_M;
    const all = steps(from, to, 5);
    b.ribbon('asphalt', path, all, (s) => {
      const [inner, outer] = edges(s);
      // Lies just under the drawing north of here, with which it overlaps a little
      return mirror([[-inner, 0], [outer, 0]]);
    }, { uv: [0.2, 0.2] });
    for (const r of [-LANE_M - 0.1, LANE_M + 0.1]) b.ribbon('line', path, all, [[r - 0.065, 0.015], [r + 0.065, 0.015]]);
    for (let s = Math.ceil(from / 9) * 9; s + 3 <= to; s += 9) b.ribbon('line', path, [s, s + 3], [[-0.065, 0.015], [0.065, 0.015]]);

    // Kerb and footpath outside, as along the road under the viaduct
    const outside = (list: Profile) => (s: number): Profile => mirror(list.map(([r, u]) => [edges(s)[1] + r, u]));
    for (const run of runs(all, (s) => !walled(s) && open(path, out * (edges(s)[1] + 1.2))(s))) {
      b.ribbon('kerb', path, run, outside([[-0.1, -0.05], [-0.1, 0.19], [0.15, 0.19]]), { uv: [1, 0.5] });
      b.ribbon('concrete', path, run, outside([[0.15, 0.17], [2.35, 0.17], [2.35, -0.2]]), { uv: [0.25, 0.25] });
    }
    // A plain verge inside, where the other carriageway is far
    const inside = (list: Profile) => (s: number): Profile => mirror(list.map(([r, u]) => [-edges(s)[0] - r, u] as [number, number]).reverse());
    for (const run of runs(all, (s) => !walled(s) && 2 * gapHalf(s) > MEDIAN_MAX_M && open(path, -out * (edges(s)[0] + 0.8))(s))) {
      b.ribbon('kerb', path, run, inside([[-0.1, -0.05], [-0.1, 0.19], [0.15, 0.19]]), { uv: [1, 0.5] });
      b.ribbon('paint', path, run, inside([[0.15, 0.17], [1.2, 0.12], [2, -0.2]]), { color: 0x7d6a4e });
    }

    drawFlyover(b, side, path, all, walled);

    // Lamps: between twin decks for both, otherwise on the outer side; none below the viaduct
    const twin = (s: number): boolean => (flyoverAt(side, s)?.sides.length ?? 0) > 1 && walled(s);
    for (let s = Math.ceil((from - 14) / 30) * 30 + 14; s < to; s += 30) {
      const shared = twin(s);
      if (shared && side === 'north') continue;
      const r = shared ? DECK_HALF - 0.25 : out * (walled(s) ? DECK_HALF - 0.25 : edges(s)[1] + 0.55);
      if (Math.abs(wayRight(side, s) + r - ROAD_CENTRE_M) < 7.5 || (!walled(s) && !open(path, r)(s))) continue;
      const f = frameAt(path, s, r);
      const h = 8.6;
      b.box('paint', 0.18, h, 0.18, f.clone().multiply(at(0, h / 2, 0)), 0x8f989c);
      for (const d of shared ? [-1, 1] : [-out]) {
        b.box('paint', 2.2, 0.09, 0.1, f.clone().multiply(at(d * 1.1, h, 0)), 0x8f989c);
        b.box('lamp', 0.85, 0.1, 0.3, f.clone().multiply(at(d * 2.1, h - 0.08, 0)));
      }
    }
  }

  /** What carries the road where it is up: earth between walls, then a deck on piers; and the walls beside its lanes. */
  function drawFlyover(b: GeoBatch, side: Side, path: PathLike, all: number[], walled: (s: number) => boolean): void {
    const [from, to] = [all[0], all[all.length - 1]];
    const H = DECK_HALF;
    const caps = { closed: true, caps: true };
    for (const f of FLYOVERS) {
      if (!f.sides.includes(side) || f.to < from || f.from > to) continue;
      const cut = (a: number, c: number): number[] => {
        const [lo, hi] = [Math.max(from, a), Math.min(to, c)];
        return lo < hi - 0.01 ? [lo, ...all.filter((s) => s > lo + 0.01 && s < hi - 0.01), hi] : [];
      };
      const up = all.filter(walled);
      if (!up.length) continue;
      // To the metre where the walls begin
      const first = steps(f.from, f.to, 1).find(walled)!;
      const last = steps(f.from, f.to, 1).reverse().find(walled)!;
      const raised = cut(first, last);
      for (const [a, c] of [[first, f.open[0]], [f.open[1], last]]) {
        const run = cut(a, c);
        if (run.length > 1) b.ribbon('concrete', path, run, (s) => [[-H, -0.03], [H, -0.03], [H, -wayHeight(side, s)], [-H, -wayHeight(side, s)]], { ...caps, uv: [0.2, 0.2] });
      }
      const span = cut(f.open[0], f.open[1]);
      if (span.length > 1) {
        b.ribbon('concrete', path, span, [[-H, -0.03], [H, -0.03], [H, -0.4], [3.6, -0.55], [3.1, -f.depth], [-3.1, -f.depth], [-3.6, -0.55], [-H, -0.4]], { ...caps, uv: [0.2, 0.2] });
      }
      if (raised.length > 1) {
        b.ribbon('asphalt', path, raised, [[-H + 0.4, 0.004], [H - 0.4, 0.004]], { uv: [0.2, 0.2] });
        for (const e of [-1, 1]) {
          // Low wall with painted foot, and a steel rail on it
          const r = e * (H - 0.22);
          b.ribbon('kerb', path, raised, [[r - 0.2, -0.03], [r - 0.2, 0.32], [r + 0.2, 0.32], [r + 0.2, -0.03]], { uv: [1, 0.5] });
          b.ribbon('concrete', path, raised, [[r - 0.11, 0.8], [r + 0.11, 0.8], [r + 0.2, 0.3], [r - 0.2, 0.3]], { ...caps, uv: [0.2, 0.2] });
          b.ribbon('paint', path, raised, [[r - 0.04, 1.12], [r + 0.04, 1.12], [r + 0.04, 1.04], [r - 0.04, 1.04]], { ...caps, color: 0x9aa3a6 });
          for (let s = Math.ceil(raised[0] / 2.5) * 2.5; s < raised[raised.length - 1]; s += 2.5) b.box('paint', 0.07, 0.3, 0.07, frameAt(path, s, r, 0.92), 0x9aa3a6);
        }
      }
      for (const s of f.piers[side]) {
        if (s < from || s >= to) continue;
        const under = wayHeight(side, s) - f.depth;
        const m = frameAt(path, s, 0, -wayHeight(side, s));
        b.box('concrete', 7.6, 0.75, 1.7, m.clone().multiply(at(0, under - 0.375, 0)));
        b.box('concrete', 4.6, 0.6, 1.6, m.clone().multiply(at(0, under - 1.02, 0)));
        b.box('concrete', 1.9, under - 1.2, 1.4, m.clone().multiply(at(0, (under - 1.2) / 2, 0)));
        b.box('kerb', 2, 1.1, 1.5, m.clone().multiply(at(0, 0.55, 0)));
      }
    }
  }

  function drawMedian(b: GeoBatch, from: number, to: number): void {
    const level = (s: number): boolean => SIDES.every((side) => wayHeight(side, s) <= WALLS_FROM_M);
    const fits = (s: number): boolean => level(s) && gapHalf(s) > 0.5 && 2 * gapHalf(s) <= MEDIAN_MAX_M && open(middle, 0)(s) && Math.abs(s - CROSSING_S) > 6;
    for (const run of runs(steps(from, to, 4), fits)) {
      const half = (s: number): number => gapHalf(s) + 0.02;
      b.ribbon('kerb', middle, run, (s) => [[-half(s), -0.05], [-half(s), 0.17], [-half(s) + 0.2, 0.17]], { uv: [1, 0.5] });
      b.ribbon('kerb', middle, run, (s) => [[half(s) - 0.2, 0.17], [half(s), 0.17], [half(s), -0.05]], { uv: [1, 0.5] });
      b.ribbon('paint', middle, run, (s) => [[-half(s) + 0.2, 0.165], [half(s) - 0.2, 0.165]], { color: 0x5c6b38 });
    }
  }

  /** South of Aluva the road under the station runs into the southbound carriageway, and people cross. */
  function drawJunction(b: GeoBatch): void {
    const s0 = HIGHWAY_APART[0].from;
    const ground: PathLike = { sampleAt: (s) => ({ ...metro.sampleAt(s), y: 0.135 }) };
    b.ribbon('asphalt', ground, steps(s0, s0 + 62, 3), (s) => {
      const t = smoothstep(0, 1, (s - s0) / 60);
      const left = ROAD_CENTRE_M - roadHalfAt(s0);
      const edge = wayRight('south', s) - CARRIAGEWAY_HALF;
      return [[left + (edge - left) * t, 0], [edge + 2, 0]];
    }, { uv: [0.2, 0.2] });
    for (const side of SIDES) {
      for (let r = -CARRIAGEWAY_HALF + 0.7; r < CARRIAGEWAY_HALF - 0.3; r += 1) b.box('line', 0.5, 0.012, 3, frameAt(ways[side], CROSSING_S, r, 0.008));
    }
  }

  site.setWeather('day');
  return {
    group,
    update: (s) => {
      for (const p of parts) p.g.visible = s > p.from - RANGE_M && s < p.to + RANGE_M;
    },
    setWeather: (mode, wet = rainOf(mode)) => {
      site.setWeather(mode, wet);
      asphalt.roughness = mix(isNight(mode) ? 0.56 : 0.92, 0.24, wet);
      asphalt.metalness = mix(isNight(mode) ? 0.12 : 0.05, 0.26, wet);
    },
    dispose: () => {
      disposeGroup(group);
      site.dispose();
    },
  };
}

/** Zebra crossing at the junction south of Aluva's flyover. */
const CROSSING_S = 1106;
