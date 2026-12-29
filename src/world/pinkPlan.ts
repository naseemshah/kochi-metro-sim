// SPDX-License-Identifier: GPL-3.0-or-later
//
// What stands where along the Pink Line, worked out before anything is drawn: the mapped world, the
// hand-built landmarks and the flyover at Palarivattom, all in one footprint index. No canvas and no
// WebGL, so the tests check the very plan the game draws.
//
// Everything here is keyed by chainage `c`, metres from JLN Stadium along the middle of the line.
import { PINK_CENTRE, PINK_END_C, PINK_STOPS } from '../sim/pinkLine';
import { TrackSpline } from '../sim/spline';
import type { TrackSample } from '../types';
import { createFootprintIndex, type FootprintIndex } from './footprints';
import { planFrontageSteps, type FrontageData, type FrontagePlan } from './frontagePlan';
import type { InfillProfile, InfillSource } from './infillPlan';
import { BLUE_LAND_M, PINK_FLYOVER_C, PINK_ROAD, entranceSpan, isPinkLand, roadClearance } from './pinkRoad';
import { valueNoise } from './vegRandom';
import { PINK_SITES, type PinkSite } from './pinkSites';

/** `public/data/pink_corridor.json`, made by scripts/build-pink-corridor.ts. Outlines are [x0, z0, …]. */
export interface PinkCorridorData {
  meta: { source: string; taken: string; counts: Record<string, number> };
  /** Chainage, height, look, outline, OpenStreetMap id. */
  buildings: Array<[number, number, number, number[], number]>;
  /** Chainage, width, class (0 lane, 1 through road, 2 main road), line. */
  roads: Array<[number, number, number, number[]]>;
  waters: Array<[number, number[]]>;
  canals: Array<[number, number, number[]]>;
  /** Chainage, kind (0 lawn, 1 bare pitch, 2 trees, 3 rough grass, 4 paved yard), outline. */
  greens: Array<[number, number, number[]]>;
  flyover: number[];
}

/** A landmark's ground plan as a rectangle; its front looks along (sin yaw, cos yaw). */
export interface SiteBox {
  site: PinkSite;
  c: number;
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  /** True where the outline comes from the map, false where size and place are estimated. */
  mapped: boolean;
}

export interface FlyoverPose {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
}

export interface PinkFlyover {
  length: number;
  /** Distance along it at which it crosses the middle of the Pink Line. */
  crossing: number;
  /** Half the width of the deck. */
  half: number;
  /** Top of the road surface, with the right-hand normal. */
  sampleAt: (d: number) => FlyoverPose;
  /** Distances along it at which piers stand. */
  piers: number[];
}

export interface PinkPlan {
  /** The street under the line: `s` is the chainage, `y` the ground. */
  land: TrackSpline;
  footprints: FootprintIndex;
  buildings: PinkCorridorData['buildings'];
  sites: SiteBox[];
  /** The first line of buildings, walls and plants, as noted by eye. */
  front: FrontagePlan | null;
  flyover: PinkFlyover;
  infill: InfillSource;
  /** Land cover with the mapped woods, lawns and yards drawn in. */
  cover?: (x: number, z: number) => number;
  /** The same for plants: what lies unbuilt between the houses here is mostly grass and trees. */
  plantCover?: (x: number, z: number) => number;
  /** Nothing of the Blue Line's own ground, and nothing within `margin` of a footprint. */
  isBlocked: FootprintIndex['isBlocked'];
  distToBlue: (x: number, z: number) => number;
}

export interface PinkPlanSource {
  data: PinkCorridorData;
  blue: TrackSpline;
  heightAt: (x: number, z: number) => number;
  sampleLandCover?: (x: number, z: number) => number;
  /** Notes on the first line of buildings, `public/data/pink_frontage.json`. */
  frontage?: FrontageData | null;
}

/** Distance to the Blue Line, looked up only near JLN Stadium; far away it is reported as far. */
export function blueDistance(blue: TrackSpline): (x: number, z: number) => number {
  const home = PINK_CENTRE[150];
  const near: number[] = [];
  for (let s = 0; s <= blue.totalLengthM; s += 20) {
    const p = blue.sampleAt(s);
    if (Math.hypot(p.x - home.x, p.z - home.z) < 3200) near.push(p.x, p.z);
  }
  return (x, z) => {
    if (Math.hypot(x - home.x, z - home.z) > 2600) return 1e4;
    let d = Infinity;
    for (let i = 0; i < near.length; i += 2) {
      const dx = near[i] - x;
      const dx2 = dx * dx;
      if (dx2 < d) {
        const dz = near[i + 1] - z;
        const d2 = dx2 + dz * dz;
        if (d2 < d) d = d2;
      }
    }
    return Math.sqrt(d);
  };
}

export function buildLandSpline(heightAt: (x: number, z: number) => number): TrackSpline {
  const step = 5;
  const samples: TrackSample[] = [];
  for (let c = 0; c <= PINK_END_C; c += step) {
    const i = 150 + c;
    const p = PINK_CENTRE[i];
    const [a, b] = [PINK_CENTRE[Math.max(0, i - 5)], PINK_CENTRE[Math.min(PINK_CENTRE.length - 1, i + 5)]];
    const turn = Math.abs(a.rx * b.rz - a.rz * b.rx);
    samples.push({ s: c, x: p.x, y: heightAt(p.x, p.z), z: p.z, tx: p.rz, ty: 0, tz: -p.rx, radius: turn > 1e-5 ? 10 / turn : 1e5, grade: 0, limitKmh: 80 } as TrackSample);
  }
  return new TrackSpline({ meta: { stepM: step, totalLengthM: PINK_END_C }, samples } as ConstructorParameters<typeof TrackSpline>[0], 1e-6);
}

/** Smallest rectangle round an outline, with its front on the side nearest the road. */
export function boxOf(flat: readonly number[], roadX: number, roadZ: number): { x: number; z: number; w: number; d: number; yaw: number } {
  let best = { area: Infinity, x: 0, z: 0, w: 0, d: 0, yaw: 0 };
  const n = flat.length >> 1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const yaw = Math.atan2(flat[j * 2] - flat[i * 2], flat[j * 2 + 1] - flat[i * 2 + 1]);
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < n; k++) {
      const [x, z] = [flat[k * 2], flat[k * 2 + 1]];
      const [a, b] = [x * fz - z * fx, x * fx + z * fz];
      [a0, a1, b0, b1] = [Math.min(a0, a), Math.max(a1, a), Math.min(b0, b), Math.max(b1, b)];
    }
    const area = (a1 - a0) * (b1 - b0);
    if (area >= best.area - 0.01) continue;
    const [am, bm] = [(a0 + a1) / 2, (b0 + b1) / 2];
    best = { area, x: am * fz + bm * fx, z: -am * fx + bm * fz, w: a1 - a0, d: b1 - b0, yaw };
  }
  // Of the four sides, the front is the one that looks most directly at the road
  let front = best;
  let score = -Infinity;
  for (let q = 0; q < 4; q++) {
    const yaw = best.yaw + (q * Math.PI) / 2;
    const v = Math.sin(yaw) * (roadX - best.x) + Math.cos(yaw) * (roadZ - best.z);
    if (v > score) {
      score = v;
      front = { ...best, yaw, w: q % 2 ? best.d : best.w, d: q % 2 ? best.w : best.d };
    }
  }
  return { x: front.x, z: front.z, w: front.w, d: front.d, yaw: front.yaw };
}

export function boxCorners(b: { x: number; z: number; w: number; d: number; yaw: number }, pad = 0): number[] {
  const [fx, fz] = [Math.sin(b.yaw), Math.cos(b.yaw)];
  const [hw, hd] = [b.w / 2 + pad, b.d / 2 + pad];
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].flatMap(([a, c]) => [b.x + fz * a + fx * c, b.z - fx * a + fz * c]);
}

const inside = (p: readonly number[], x: number, z: number): boolean => {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  }
  return hit;
};
const crosses = (a: readonly number[], b: readonly number[]): boolean => {
  for (let i = 0; i < a.length; i += 2) {
    const [ax, az, bx, bz] = [a[i], a[i + 1], a[(i + 2) % a.length], a[(i + 3) % a.length]];
    for (let j = 0; j < b.length; j += 2) {
      const [cx, cz, dx, dz] = [b[j], b[j + 1], b[(j + 2) % b.length], b[(j + 3) % b.length]];
      const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
      if (side(ax, az, bx, bz, cx, cz) > 0 !== side(ax, az, bx, bz, dx, dz) > 0 && side(cx, cz, dx, dz, ax, az) > 0 !== side(cx, cz, dx, dz, bx, bz) > 0) return true;
    }
  }
  return false;
};
/** Whether two outlines share any ground. */
export const overlap = (a: readonly number[], b: readonly number[]): boolean => inside(a, b[0], b[1]) || inside(b, a[0], a[1]) || crosses(a, b);

/** Room in front of a landmark for its canopy and signs, beyond the footpath or station. */
const SIGNS_M = 2.8;

/** Takes the front of a rectangle back until it and its signs stand clear of the road and stations. */
function pullBack(b: SiteBox): SiteBox {
  const clear = (): boolean => {
    const p = boxCorners(b);
    for (let i = 0; i < 8; i += 2) {
      const n = Math.ceil(Math.hypot(p[(i + 2) % 8] - p[i], p[(i + 3) % 8] - p[i + 1]) / 2);
      for (let k = 0; k < n; k++) {
        const x = p[i] + ((p[(i + 2) % 8] - p[i]) * k) / n;
        const z = p[i + 1] + ((p[(i + 3) % 8] - p[i + 1]) * k) / n;
        let [best, d] = [0, Infinity];
        const from = Math.max(0, 150 + Math.round(b.c) - 160);
        for (let j = from; j < Math.min(PINK_CENTRE.length, from + 320); j += 2) {
          const q = (PINK_CENTRE[j].x - x) ** 2 + (PINK_CENTRE[j].z - z) ** 2;
          if (q < d) [best, d] = [j, q];
        }
        const q = PINK_CENTRE[best];
        const side = Math.sign((x - q.x) * q.rx + (z - q.z) * q.rz) || 1;
        if (Math.sqrt(d) < roadClearance(best - 150, side) + SIGNS_M) return false;
      }
    }
    return true;
  };
  for (let i = 0; i < 60 && b.d > 6 && !clear(); i++) {
    b.d -= 0.5;
    b.x -= Math.sin(b.yaw) * 0.25;
    b.z -= Math.cos(b.yaw) * 0.25;
  }
  return b;
}

function planSites(data: PinkCorridorData): SiteBox[] {
  const outline = new Map(data.buildings.map((b) => [b[4], b[3]]));
  return PINK_SITES.map((site) => {
    const p = PINK_CENTRE[150 + Math.round(site.c)];
    const flat = site.way ? outline.get(site.way) : undefined;
    if (flat && !site.size) {
      const b = boxOf(flat, p.x, p.z);
      const k = site.trim ?? 1;
      return pullBack({ site, c: site.c, ...b, w: b.w * k, d: b.d * k, mapped: true });
    }
    const [w, d] = site.size!;
    const yaw = Math.atan2(-Math.sign(site.right) * p.rx, -Math.sign(site.right) * p.rz) + (site.turn ?? 0);
    return pullBack({ site, c: site.c, x: p.x + p.rx * site.right, z: p.z + p.rz * site.right, w, d, yaw, mapped: false });
  });
}

/** NH 66 over the junction at Alinchuvadu. Its ends lie on the ground, its middle clears a bus by 2 m. */
function planFlyover(line: readonly number[], heightAt: (x: number, z: number) => number): PinkFlyover {
  const at: Array<{ d: number; x: number; z: number }> = [];
  let d = 0;
  for (let i = 0; i < line.length; i += 2) {
    if (i) d += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
    at.push({ d, x: line[i], z: line[i + 1] });
  }
  const length = d;
  const flat = (s: number): { x: number; z: number } => {
    const k = Math.max(1, at.findIndex((q) => q.d >= s) < 0 ? at.length - 1 : at.findIndex((q) => q.d >= s));
    const [a, b] = [at[k - 1], at[k]];
    const t = (s - a.d) / (b.d - a.d);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  };
  const mid = PINK_CENTRE[150 + PINK_FLYOVER_C];
  let crossing = 0;
  let best = Infinity;
  for (let s = 0; s <= length; s += 0.5) {
    const p = flat(s);
    const q = Math.hypot(p.x - mid.x, p.z - mid.z);
    if (q < best) [best, crossing] = [q, s];
  }
  const level = heightAt(mid.x, mid.z) + 7.3;
  const ramp = Math.min(crossing, length - crossing) - 84;
  const sampleAt = (s: number): FlyoverPose => {
    const p = flat(Math.max(0, Math.min(length, s)));
    const [a, b] = [flat(Math.max(0, s - 6)), flat(Math.min(length, s + 6))];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const t = Math.max(0, Math.min(1, (Math.abs(s - crossing) - 84) / ramp));
    const ground = heightAt(p.x, p.z) + 0.16;
    return { ...p, y: level + (ground - level) * t * t * (3 - 2 * t), rx: -(b.z - a.z) / l, rz: (b.x - a.x) / l };
  };
  const piers: number[] = [];
  for (const side of [-1, 1]) {
    for (let o = 15.5; ; o += 24) {
      const s = crossing + side * o;
      if (s < 8 || s > length - 8) break;
      const p = sampleAt(s);
      if (p.y - heightAt(p.x, p.z) > 3.4) piers.push(s);
    }
  }
  return { length, crossing, half: 8.3, sampleAt, piers: piers.sort((a, b) => a - b) };
}

export const PINK_INFILL: InfillProfile = {
  roadCentre: 0,
  roadHalf: PINK_ROAD.half,
  minSetback: 4.5,
  reachM: 300,
  // Walls, trees and open ground instead of shops, from Street View
  quiet: [[1250, 1500], [4820, 5160], [5560, 6000], [6130, 6680], [7650, 8160], [8180, 9000], [9200, 10640]],
  drawnSites: [],
  city: (s) => (s < 2600 ? 0.9 : 0.55),
};

const COVER = [30, 60, 10, 20, 60];

/** Incremental generator version of `planPinkLine`, yielding periodically so frames stay short. */
export function* planPinkLineSteps(src: PinkPlanSource): Generator<void, PinkPlan> {
  const { data, heightAt } = src;
  const land = buildLandSpline(heightAt);
  const distToBlue = blueDistance(src.blue);
  yield;
  const sites = planSites(data);
  const taken = new Set(PINK_SITES.flatMap((s) => [s.way ?? 0, ...(s.also ?? [])]));
  const flyover = planFlyover(data.flyover, heightAt);
  const deck: number[] = [];
  for (const side of [1, -1]) {
    for (let k = 0; k <= 30; k++) {
      const p = flyover.sampleAt(((side > 0 ? k : 30 - k) / 30) * flyover.length);
      deck.push(p.x + p.rx * side * (flyover.half + 1.5), p.z + p.rz * side * (flyover.half + 1.5));
    }
  }
  yield;
  const plots = sites.map((b) => boxCorners(b, 1.5));
  let buildings: PinkCorridorData['buildings'] = [];
  for (let i = 0; i < data.buildings.length; i++) {
    const b = data.buildings[i];
    if (!taken.has(b[4]) && !plots.some((p) => overlap(p, b[3])) && !overlap(deck, b[3])) buildings.push(b);
    if (i % 150 === 149) yield;
  }
  /** Everything solid but the buildings; the road under the line takes `half` metres on each side. */
  const solid = (half: number): FootprintIndex => {
    const index = createFootprintIndex();
    for (const b of sites) index.addPolygon(boxCorners(b), b.site.pad ?? 1.5);
    index.addPolygon(deck);
    for (const r of data.roads) index.addPolyline(r[3], r[1] / 2);
    for (const w of data.waters) index.addPolygon(w[1], 0.8);
    for (const w of data.canals) index.addPolyline(w[2], w[1] / 2 + 0.5);
    index.addTrackStrip(land, PINK_ROAD.from - 10, PINK_ROAD.to + 20, 0, half);
    // Past the end of the road the tail tracks still need their room, and so do the piers on the way in
    index.addTrackStrip(land, PINK_ROAD.to, PINK_END_C, 0, 8.5);
    index.addTrackStrip(land, 0, PINK_ROAD.from, 0, 8.5);
    for (const st of PINK_STOPS.slice(1)) {
      index.addTrackStrip(land, st.c - 62, st.c + 62, 0, 12.4);
      const [from, to] = entranceSpan(st.c);
      for (const side of [1, -1]) {
        const [a, b] = [st.c + side * from, st.c + side * to];
        index.addTrackStrip(land, Math.min(a, b), Math.max(a, b), side * 13.5, 4);
      }
    }
    return index;
  };
  const onPinkLand = (index: FootprintIndex): FootprintIndex['isBlocked'] => (x, z, margin) => {
    if (index.isBlocked(x, z, margin)) return true;
    const dBlue = distToBlue(x, z);
    return dBlue < BLUE_LAND_M + 20 && !isPinkLand(x, z, dBlue, margin);
  };

  let front: FrontagePlan | null = null;
  if (src.frontage) {
    // Trees and low walls stand on the footpath's outer half, so only the road itself counts here
    const obstacles = solid(PINK_ROAD.half + 0.2);
    yield;
    front = yield* planFrontageSteps({
      spline: land,
      road: { centre: 0, halfAt: () => PINK_ROAD.half },
      data: src.frontage,
      outlines: buildings.map((b) => b[3]),
      obstacles: { ...obstacles, isBlocked: onPinkLand(obstacles) },
      stationHalfAt: roadClearance,
    });
    const { takesOutline } = front;
    buildings = buildings.filter((b) => !takesOutline(b[3]));
  }
  yield;
  const footprints = solid(PINK_ROAD.path + 0.2);
  // Tiled roofs overhang their walls by about half a metre
  for (const b of buildings) footprints.addPolygon(b[3], 0.5);
  for (const b of front?.buildings ?? []) footprints.addPolygon(b.flat, 0.5);
  for (const e of front?.edges ?? []) footprints.addPolyline(e.line, 0.25);
  for (const g of front?.grounds ?? []) footprints.addPolygon(g.quad);
  yield;

  const yards = data.greens.map((g) => {
    const xs = g[2].filter((_, i) => i % 2 === 0);
    const zs = g[2].filter((_, i) => i % 2 === 1);
    return { cls: COVER[g[1]], flat: g[2], x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  for (const g of data.greens) if (g[1] === 4) footprints.addPolygon(g[2]);
  const base = src.sampleLandCover;
  const cover = base && ((x: number, z: number): number => {
    for (const y of yards) if (x > y.x0 && x < y.x1 && z > y.z0 && z < y.z1 && inside(y.flat, x, z)) return y.cls;
    return base(x, z);
  });

  const plantCover = cover && ((x: number, z: number): number => {
    const c = cover(x, z);
    if (c !== 50) return c;
    const v = valueNoise(x / 70, z / 70, 91);
    return v > 0.62 ? 10 : v > 0.3 ? 30 : 50;
  });

  const isBlocked = onPinkLand(footprints);

  const infill: InfillSource = {
    spline: land,
    sampleLandCover: cover,
    footprints: { ...footprints, isBlocked },
    osm: {
      buildings: [
        ...buildings.map((b) => [b[0], b[1], b[2], b[3]] as const),
        ...(front?.buildings ?? []).map((b) => [b.s, b.h, 0, b.flat] as const),
      ],
      // Lanes get houses along them; through roads do not
      roads: data.roads.map((r) => [r[0], r[1], r[2] ? 1 : 0, r[3]] as [number, number, number, number[]]),
      waters: data.waters,
      parks: data.greens.map((g) => [g[0], g[2]] as const),
    },
    heightAt,
    isNoted: front?.isFront,
    profile: PINK_INFILL,
    seed: 5,
  };
  return { land, footprints, buildings, sites, front, flyover, infill, cover, plantCover, isBlocked, distToBlue };
}

export function planPinkLine(src: PinkPlanSource): PinkPlan {
  const g = planPinkLineSteps(src);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
