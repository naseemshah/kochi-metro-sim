// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Decides where invented houses, shops and sheds stand on built-up land that the map data leaves
 * empty. Pure and seeded: the same map always gives the same buildings, whichever way the train
 * runs. The whole line is planned at once, so that every footprint is known before anything is
 * planted.
 *
 * Three passes, each keeping clear of the mapped world and of the passes before it:
 *  1. shops along the highway under the viaduct, facing it across a bare forecourt;
 *  2. houses along the mapped side roads, facing the road;
 *  3. houses, and a few sheds near the highway, on what is left.
 */
import type { TrackSpline } from '../sim/spline';
import { createFootprintIndex, type CorridorFootprintSources, type FootprintIndex } from './footprints';
import { coverClass, type PlacementSource } from './vegPlacement';
import { hashCell, smoothstep, valueNoise } from './vegRandom';

export const INFILL_KINDS = [
  'tileHouse1', 'tileHouse2', 'gableHouse', 'flatHouse1', 'flatHouse2', 'shopRow1', 'shopRow2', 'showroom', 'shed',
] as const;
export type InfillKind = (typeof INFILL_KINDS)[number];
export const INFILL_KIND = Object.fromEntries(INFILL_KINDS.map((k, i) => [k, i])) as Record<InfillKind, number>;

/** Ground plan at scale 1 in metres, porch included, eaves not: width along the front, then depth. */
export const INFILL_SIZE: Record<InfillKind, readonly [number, number]> = {
  tileHouse1: [10, 9], tileHouse2: [9.6, 9.6], gableHouse: [8.2, 7.4], flatHouse1: [9, 9.2], flatHouse2: [10, 10],
  shopRow1: [11, 7], shopRow2: [12, 9], showroom: [16, 12], shed: [12, 17],
};

export interface InfillBuilding {
  /** Index into INFILL_KINDS. */
  kind: number;
  /** Chainage that decides which scenery chunk shows it. */
  s: number;
  x: number;
  z: number;
  /** The front looks along (sin yaw, cos yaw). */
  yaw: number;
  /** Actual ground plan in metres. */
  w: number;
  d: number;
  /** Height relative to the model. */
  tall: number;
  /** Bare ground between a shop and the road, in metres from the front; 0 for none. */
  forecourt: number;
  /** Independent values in [0, 1) for colours, lit windows and signs. */
  wall: number;
  roof: number;
  seed: number;
}

export interface InfillSource {
  spline: TrackSpline;
  /** Without land cover there is no telling where buildings belong, so nothing is planned. */
  sampleLandCover?: (x: number, z: number) => number;
  /** Everything mapped; the new footprints and forecourts are added to it. */
  footprints: FootprintIndex;
  osm?: (NonNullable<CorridorFootprintSources['osm']> & { parks?: ReadonlyArray<readonly [number, number[]]> }) | null;
  msBuildings?: CorridorFootprintSources['msBuildings'];
  seed?: number;
  /** Another line's own measures; the Blue Line's without it. */
  profile?: InfillProfile;
  /** Height of the ground, for drawing. Level without it. */
  heightAt?: (x: number, z: number) => number;
  /** The front row as noted by eye, where nothing is invented. */
  isNoted?: (x: number, z: number, margin: number) => boolean;
}

export interface InfillProfile {
  /** Road under the viaduct: its centre to the right of the track, and half its width. */
  roadCentre: number;
  roadHalf: number;
  minSetback: number;
  reachM: number;
  /** Stretches with walls and trees instead of shops, and sites kept free: from, to, offset, half width. */
  quiet: ReadonlyArray<readonly [number, number]>;
  drawnSites: ReadonlyArray<readonly [number, number, number, number]>;
  /** 0 in a village, 1 in the city: flat roofs and taller shops. */
  city: (s: number) => number;
}

/** The highway under the viaduct, as in footprints.ts. */
const BLUE_ROAD_CENTRE = -1.85;
const BLUE_ROAD_HALF = 12.6;
/** Station buildings and their stairs stay within 18 m of the road centre, so nothing comes closer. */
const STATION_HALF = 18;
const MIN_SETBACK = 6.5;
const MAX_SETBACK = 32;
/** The terrain is only flat this close to the line. */
export const INFILL_REACH_M = 228;

/** Stretches where Street View shows trees and walls along the highway instead of shops. */
const QUIET_FRONTAGE: ReadonlyArray<readonly [number, number]> = [[1000, 2300]];
/**
 * Sites that depot.ts and landmarks.ts draw outside the map data and outside the landmarks' own
 * exclusion circles: from, to, centre offset, half width. Measured from the models; update them if
 * those move.
 */
const DRAWN_SITES: ReadonlyArray<readonly [number, number, number, number]> = [
  [10690, 10835, 44, 36], // LuLu Mall's forecourt, under the skywalk
  [205, 270, -34, 20], // forecourt at Aluva
  [7065, 7190, -50, 28],
  [12110, 12215, 46, 32],
  [15555, 15695, 12, 114], // railway crossing at Ernakulam Town
  [18015, 18105, 126, 28],
  [19050, 19225, 2, 130], // railway crossing at Ernakulam South
  [22505, 22645, -92, 52], // Vyttila hub and jetty
  [24765, 24895, -26, 28],
  [27795, 27915, 48, 18],
];

/** Corners of the ground plan as [x0, z0, ...], grown by `pad` on every side. */
export function infillCorners(b: { x: number; z: number; yaw: number; w: number; d: number }, pad = 0): number[] {
  const fx = Math.sin(b.yaw);
  const fz = Math.cos(b.yaw);
  const hw = b.w / 2 + pad;
  const hd = b.d / 2 + pad;
  const out: number[] = [];
  for (const [a, c] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) out.push(b.x + fz * a + fx * c, b.z - fx * a + fz * c);
  return out;
}

/** The bare ground in front of a shop, as a rectangle like a building's. */
export function forecourtRect(b: InfillBuilding): { x: number; z: number; yaw: number; w: number; d: number } {
  const o = (b.d + b.forecourt) / 2;
  return { x: b.x + Math.sin(b.yaw) * o, z: b.z + Math.cos(b.yaw) * o, yaw: b.yaw, w: b.w, d: b.forecourt };
}

/** Whether a rectangle stays `margin` metres clear: overlapping discs cover all of it. */
function rectClear(index: FootprintIndex, b: { x: number; z: number; yaw: number; w: number; d: number }, margin: number): boolean {
  if (index.isBlocked(b.x, b.z, Math.min(b.w, b.d) / 2 + margin)) return false;
  const fx = Math.sin(b.yaw);
  const fz = Math.cos(b.yaw);
  const nw = Math.ceil(b.w / 2.5);
  const nd = Math.ceil(b.d / 2.5);
  const r = Math.hypot(b.w / nw, b.d / nd) / 2 + margin;
  for (let i = 0; i < nw; i++) {
    const a = ((i + 0.5) / nw - 0.5) * b.w;
    for (let k = 0; k < nd; k++) {
      const c = ((k + 0.5) / nd - 0.5) * b.d;
      if (index.isBlocked(b.x + fz * a + fx * c, b.z - fx * a + fz * c, r)) return false;
    }
  }
  return true;
}

/** Counts mapped buildings around a spot. */
function makeCounter(src: InfillSource, radius: number): (x: number, z: number) => number {
  const cells = new Map<number, number[]>();
  const key = (ix: number, iz: number): number => ix * 100003 + iz;
  const add = (flat: number[]): void => {
    let x = 0;
    let z = 0;
    for (let i = 0; i < flat.length; i += 2) {
      x += flat[i];
      z += flat[i + 1];
    }
    x /= flat.length / 2;
    z /= flat.length / 2;
    const k = key(Math.floor(x / radius), Math.floor(z / radius));
    const cell = cells.get(k);
    if (cell) cell.push(x, z);
    else cells.set(k, [x, z]);
  };
  for (const b of src.osm?.buildings ?? []) add(b[3]);
  for (const b of src.msBuildings ?? []) add(b[4]);
  return (x, z) => {
    const cx = Math.floor(x / radius);
    const cz = Math.floor(z / radius);
    let n = 0;
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const c = cells.get(key(ix, iz));
        if (!c) continue;
        for (let i = 0; i < c.length; i += 2) if ((c[i] - x) ** 2 + (c[i + 1] - z) ** 2 < radius * radius) n++;
      }
    }
    return n;
  };
}

/** Incremental generator version of `planInfill`, yielding periodically so frames stay short. */
export function* planInfillSteps(src: InfillSource): Generator<void, InfillBuilding[]> {
  const out: InfillBuilding[] = [];
  const cover = src.sampleLandCover;
  if (!cover) return out;
  const { spline, footprints } = src;
  const ROAD_CENTRE = src.profile?.roadCentre ?? BLUE_ROAD_CENTRE;
  const ROAD_HALF = src.profile?.roadHalf ?? BLUE_ROAD_HALF;
  const setback = src.profile?.minSetback ?? MIN_SETBACK;
  const reachM = src.profile?.reachM ?? INFILL_REACH_M;
  const quietParts = src.profile?.quiet ?? QUIET_FRONTAGE;
  const drawnSites = src.profile?.drawnSites ?? DRAWN_SITES;
  const seed = (src.seed ?? 1) + 700;
  const lineEnd = spline.totalLengthM;
  // Same seed as the vegetation, so that houses and garden plants agree on where the town ends.
  const site: PlacementSource = { spline, sampleLandCover: cover, isBlocked: footprints.isBlocked, seed: src.seed ?? 1 };
  const mappedNear = makeCounter(src, 75);

  // Land that the map leaves free but buildings must not use.
  const open = createFootprintIndex();
  for (const p of src.osm?.parks ?? []) open.addPolygon(p[1], 2);
  open.addTrackStrip(spline, spline.startM, lineEnd, ROAD_CENTRE, STATION_HALF);
  for (const [from, to, centre, half] of drawnSites) if (to < lineEnd) open.addTrackStrip(spline, from, to, centre, half);

  /**
   * Chance that an unmapped building stands here: high on built-up land, lower on wooded squares
   * inside a suburb, nil on open land, and falling to nil where the map already shows a dense block.
   */
  const demand = (x: number, z: number): number => {
    const raw = cover(x, z);
    if ((raw !== 50 && raw !== 10) || coverClass(site, x, z) !== 50) return 0;
    return (raw === 50 ? 0.94 : 0.6) * (1 - smoothstep(3, 9, mappedNear(x, z)));
  };
  const onTownLand = (b: InfillBuilding): boolean => {
    const c = infillCorners(b);
    for (let i = 0; i < 8; i += 2) {
      const lc = cover(c[i], c[i + 1]);
      if (lc !== 50 && lc !== 10) return false;
    }
    return true;
  };
  const make = (kind: InfillKind, s: number, x: number, z: number, yaw: number, size: number, a: number, b: number): InfillBuilding => {
    const [w, d] = INFILL_SIZE[kind];
    const h = (n: number): number => hashCell(a, b, seed + n);
    return {
      kind: INFILL_KIND[kind], s, x, z, yaw, w: w * size * (0.95 + 0.1 * h(90)), d: d * size * (0.95 + 0.1 * h(91)),
      tall: 0.95 + 0.12 * h(92), forecourt: 0, wall: h(93), roof: h(94), seed: h(95),
    };
  };
  const fits = (b: InfillBuilding, margin: number): boolean =>
    !src.isNoted?.(b.x, b.z, Math.min(b.w, b.d) / 2) && onTownLand(b) && rectClear(open, b, 0) && rectClear(footprints, b, margin);
  const commit = (b: InfillBuilding): void => {
    out.push(b);
    footprints.addPolygon(infillCorners(b), 0.5); // eaves, as for mapped buildings
    if (b.forecourt > 0) footprints.addPolygon(infillCorners(forecourtRect(b)));
  };

  // 1. Shops, in rows that share a building line. The highway past Aluva comes after the line itself.
  const stretches = [[40, lineEnd - 40], ...(spline.startM < -200 ? [[spline.startM + 40, -290], [-88, -30]] : [])];
  for (const [side, [begin, end]] of stretches.flatMap((r) => [[-1, r], [1, r]] as Array<[number, number[]]>)) {
    let line = setback;
    for (let s = begin; s < end; ) {
      const i = Math.round(s * 2);
      const j = side * 17;
      const h = (n: number): number => hashCell(i, j, seed + n);
      const quiet = quietParts.some(([a, b]) => s > a && s < b);
      const lively = smoothstep(0.1, 0.3, valueNoise(s / 95, side * 7.3, seed + 1)) * (quiet ? 0.22 : 0.96);
      const pick = h(2);
      const city = src.profile?.city(s) ?? smoothstep(9000, 12500, s);
      const kind: InfillKind = pick < 0.48 - 0.26 * city ? 'shopRow1' : pick < 0.86 ? 'shopRow2' : pick < 0.93 ? 'showroom' : 'shed';
      const size = 0.92 + 0.16 * h(3);
      const w = INFILL_SIZE[kind][0] * size * 1.05;
      const p = spline.sampleAt(s + w / 2);
      const yaw = Math.atan2(-side * p.rx, -side * p.rz);
      const at = (o: number): InfillBuilding =>
        make(kind, s + w / 2, p.x + p.rx * (ROAD_CENTRE + side * o), p.z + p.rz * (ROAD_CENTRE + side * o), yaw, size, i, j);
      const probe = at(ROAD_HALF + 14);
      let placed: InfillBuilding | null = null;
      if (h(4) < lively * demand(probe.x, probe.z)) {
        // Carriageways and service roads beside the highway push the building line back.
        for (const start of line > setback ? [line, setback] : [setback]) {
          for (let set = start; set <= MAX_SETBACK && !placed; set += 1.5) {
            const b = at(ROAD_HALF + set + probe.d / 2);
            b.forecourt = 3;
            if (!fits(b, 0.3) || !rectClear(footprints, forecourtRect(b), 0.2)) continue;
            // Grow it half a metre at a time towards the road; only the new strip needs a test.
            while (b.forecourt < set && rectClear(footprints, forecourtRect({ ...b, d: b.d + 2 * b.forecourt, forecourt: 0.5 }), 0.2)) b.forecourt += 0.5;
            placed = b;
            line = set;
          }
          if (placed) break;
        }
      }
      if (placed) {
        commit(placed);
        s += placed.w + (h(5) < 0.7 ? 1.3 + h(6) : 4 + 9 * h(6));
      } else {
        s += 6;
        line = setback;
      }
    }
    yield;
  }

  const houseKind = (h: number, s: number): InfillKind => {
    // Flat concrete roofs take over from tiles towards the city.
    const t = h + 0.16 * (src.profile?.city(s) ?? smoothstep(9000, 13000, s));
    return t < 0.27 ? 'tileHouse1' : t < 0.45 ? 'tileHouse2' : t < 0.58 ? 'gableHouse' : t < 0.79 ? 'flatHouse1' : 'flatHouse2';
  };
  const HOUSE_GAP = 2.2;

  /** Chainage of the nearest track point, searched around a hint, and the distance to it. */
  const TRACK_STEP = 12;
  const before = Math.ceil(-spline.startM / TRACK_STEP);
  const track = Array.from({ length: before + Math.floor(lineEnd / TRACK_STEP) + 1 }, (_, i) => spline.sampleAt((i - before) * TRACK_STEP));
  const locate = (x: number, z: number, hint: number): [number, number] => {
    let best = Infinity;
    let at = 0;
    const last = Math.min(track.length - 1, before + Math.ceil((hint + 500) / TRACK_STEP));
    for (let i = Math.max(0, before + Math.floor((hint - 500) / TRACK_STEP)); i <= last; i++) {
      const d = (track[i].x - x) ** 2 + (track[i].z - z) ** 2;
      if (d < best) {
        best = d;
        at = i;
      }
    }
    return [(at - before) * TRACK_STEP, Math.sqrt(best)];
  };

  // 2. Houses along side roads.
  let roadId = 0;
  for (const [hint, width, major, line] of src.osm?.roads ?? []) {
    roadId++;
    if (major || width > 8) continue;
    if (roadId % 40 === 0) yield;
    for (let k = 0; k + 3 < line.length; k += 2) {
      const dx = line[k + 2] - line[k];
      const dz = line[k + 3] - line[k + 1];
      const len = Math.hypot(dx, dz);
      if (len < 9) continue;
      for (const side of [-1, 1]) {
        // Unit vector from the road to the plot.
        const nx = (-dz / len) * side;
        const nz = (dx / len) * side;
        for (let t = 6 + 5 * hashCell(roadId, k * 2 + side, seed + 30); t < len - 4; ) {
          const a = roadId * 64 + k;
          const b = Math.round(t * 4) * side;
          const h = (n: number): number => hashCell(a, b, seed + n);
          const cx = line[k] + (dx * t) / len;
          const cz = line[k + 1] + (dz * t) / len;
          t += 15.5 + 6 * h(31);
          const tx = cx + nx * 14;
          const tz = cz + nz * 14;
          if (h(32) > demand(tx, tz)) continue;
          const [s, lat] = locate(tx, tz, hint);
          if (lat > reachM) continue;
          const yaw = Math.atan2(-nx, -nz) + (h(33) - 0.5) * 0.07;
          const first = houseKind(h(34), s);
          for (const kind of first === 'gableHouse' ? [first] : [first, 'gableHouse' as const]) {
            const o = width / 2 + 3 + 4 * h(35) + INFILL_SIZE[kind][1] / 2;
            const house = make(kind, s, cx + nx * o, cz + nz * o, yaw, 0.92 + 0.2 * h(36), a, b);
            if (!fits(house, HOUSE_GAP)) continue;
            commit(house);
            break;
          }
        }
      }
    }
  }

  // 3. Everything behind, on a loose grid along the line.
  const rows = Math.floor((reachM - 36) / 19);
  const plots = Array.from({ length: Math.ceil((lineEnd - 20) / 19) - 1 }, (_, i) => i + 1);
  for (let i = 0; i * 19 > spline.startM + 20; i--) plots.push(i);
  for (let plotIdx = 0; plotIdx < plots.length; plotIdx++) {
    const i = plots[plotIdx];
    if (plotIdx > 0 && plotIdx % 35 === 0) yield;
    for (const side of [-1, 1]) {
      for (let r = 0; r <= rows; r++) {
        const j = side * (r + 1);
        const h = (n: number): number => hashCell(i, j, seed + n);
        const s = (i + 0.7 * (h(50) - 0.5)) * 19;
        const p = spline.sampleAt(s);
        const o = ROAD_CENTRE + side * (36 + (r + 0.6 * (h(51) - 0.5)) * 19);
        const x = p.x + p.rx * o;
        const z = p.z + p.rz * o;
        // Some plots stay empty, in patches.
        const lived = smoothstep(0.16, 0.36, valueNoise(x / 48, z / 48, seed + 52));
        if (h(53) > lived * demand(x, z)) continue;
        const shed = r < 5 && h(54) < 0.1 && !quietParts.some(([a, b]) => s > a && s < b);
        const first = shed ? 'shed' : houseKind(h(55), s);
        // Neighbours stand at similar angles; most look towards the highway.
        const drift = (valueNoise(x / 130, z / 130, seed + 56) - 0.5) * 1.1;
        const turn = h(57) < 0.55 ? 0 : h(57) < 0.75 ? 1 : h(57) < 0.95 ? -1 : 2;
        const yaw = Math.atan2(-side * p.rx, -side * p.rz) + drift + (turn * Math.PI) / 2;
        const size = 0.9 + 0.22 * h(58);
        for (const [kind, yy, k] of [[first, yaw, size], [first, yaw + Math.PI / 2, size], ['gableHouse', yaw, 0.9]] as const) {
          const house = make(kind, s, x, z, yy, k, i, j);
          if (!fits(house, HOUSE_GAP)) continue;
          commit(house);
          break;
        }
      }
    }
  }
  return out;
}

export function planInfill(src: InfillSource): InfillBuilding[] {
  const g = planInfillSteps(src);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
