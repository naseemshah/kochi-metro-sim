// SPDX-License-Identifier: GPL-3.0-or-later
//
// National Highway 544 from Aluva to Kalamassery. Most of the way the viaduct stands in its median and
// roadPlan.ts describes it. In three places the two part, and there each carriageway follows its mapped
// course (nh544.json, made by scripts/build-nh544.py from OpenStreetMap):
//   - beside Aluva station, on the twin flyover, until it passes under the viaduct south of the town;
//   - west round the Container Road junction past Muttom, with the northbound side on a flyover;
//   - west over the railway at Kalamassery, on two bridges side by side.
// Where the southbound side crosses under the line, the viaduct stands on pairs of columns astride it.
// No Three.js, so that the drawing, the traffic, the viaduct, the railway's wires and the tests agree.
import type { TrackSpline } from '../sim/spline';
import { distanceToPolygon } from './buildingIndex';
import type { PathLike } from './geoKit';
import data from './nh544.json';
import { ROAD_Y, WAY_MID_M, type Side } from './northRoad';
import { HIGHWAY_APART, ROAD_CENTRE_M, type RoadStretch } from './roadPlan';
import type { OsmCorridorData } from './scenery';
import { smoothstep } from './vegRandom';

type MapRoad = OsmCorridorData['roads'][number];

/** Chainages between which vehicles follow the highway's own course instead of the road round the viaduct. */
export const OWN_COURSE: readonly RoadStretch[] = [{ from: 0, to: HIGHWAY_APART[0].to }, HIGHWAY_APART[1], HIGHWAY_APART[2]];
/** From here on the mapped highway is drawn as OpenStreetMap has it. */
const SOUTH_END = 7760;

export interface Flyover {
  sides: readonly Side[];
  /** Feet of its two ramps. */
  from: number;
  to: number;
  /** Where it is level, and how high its road is there. */
  level: readonly [number, number];
  deckM: number;
  /** It stands on piers between these; its ramps beyond them are earth between walls. */
  open: readonly [number, number];
  /** Underside of its girders, below the road. */
  depth: number;
  piers: Record<Side, readonly number[]>;
}

/** From the middle of a flyover's road to its outer face. */
export const DECK_HALF = 5.6;

const every = (from: number, to: number, step: number): number[] => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

/** Clear of the two streets that pass below, near 347 and 605. */
const ALUVA_PIERS = [288, 312, 336, 359, 384, 411, 438, 465, 492, 519, 546, 570, 594, 618, 645, 672, 699, 730];

/** Aluva's, Muttom's northbound one and the railway bridges at Kalamassery. Deck ends and ramps as seen from the air. */
export const FLYOVERS: readonly Flyover[] = [
  { sides: ['south', 'north'], from: 122, to: 935, level: [300, 735], deckM: 6.5, open: [262, 760], depth: 1.4, piers: { south: ALUVA_PIERS, north: ALUVA_PIERS } },
  { sides: ['north'], from: 5815, to: 6180, level: [5945, 6020], deckM: 6.3, open: [5938, 6028], depth: 1.4, piers: { south: [], north: [5967, 6014] } },
  { sides: ['south', 'north'], from: 7085, to: 7450, level: [7225, 7305], deckM: 7.5, open: [7195, 7340], depth: 1.3, piers: { south: [7215, 7237, 7283, 7312], north: [7227, 7259, 7309] } },
];

const rows = data.rows as unknown as ReadonlyArray<readonly [number, number, number]>;
const stretches = OWN_COURSE.map((z) => ({ ...z, rows: rows.filter((r) => r[0] >= z.from && r[0] <= z.to) }));

/** Whether vehicles are on the highway's own course at a chainage. */
export function onOwnCourse(s: number): boolean {
  return OWN_COURSE.some((z) => s >= z.from && s <= z.to);
}

/** Middle of a carriageway, in metres to the right of the driving track. */
export function wayRight(side: Side, s: number): number {
  const z = stretches.find((q) => s >= q.from && s <= q.to);
  if (!z) return ROAD_CENTRE_M + (side === 'south' ? -WAY_MID_M : WAY_MID_M);
  const col = side === 'south' ? 1 : 2;
  const f = (s - z.from) / 10;
  const i = Math.min(z.rows.length - 2, Math.floor(f));
  const v = (k: number): number => z.rows[Math.max(0, Math.min(z.rows.length - 1, k))][col];
  const [a, b, c, d, t] = [v(i - 1), v(i), v(i + 1), v(i + 2), f - i];
  // A curve through the rows, so that the road has no corners
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

export function flyoverAt(side: Side, s: number): Flyover | undefined {
  return FLYOVERS.find((f) => f.sides.includes(side) && s >= f.from && s <= f.to);
}

/** Height of a carriageway's surface. */
export function wayHeight(side: Side, s: number): number {
  const f = flyoverAt(side, s);
  if (!f) return ROAD_Y;
  const up = smoothstep(0, 1, (s - f.from) / (f.level[0] - f.from));
  const down = smoothstep(0, 1, (f.to - s) / (f.to - f.level[1]));
  return ROAD_Y + (f.deckM - ROAD_Y) * Math.min(up, down);
}

/** A single column in the median needs this much between its middle and that of a carriageway. */
const COLUMN_ROOM_M = 5.7;
/** Middle of each column that stands astride a carriageway, from the middle of that road. */
export const LEG_M = 6.15;

/** Where a pier of the viaduct has a carriageway in its way: its two columns, right of the driving track. */
export function portalLegs(s: number): readonly [number, number] | null {
  if (!onOwnCourse(s)) return null;
  for (const side of ['south', 'north'] as const) {
    const r = wayRight(side, s);
    if (Math.abs(r - ROAD_CENTRE_M) < COLUMN_ROOM_M) return [r - LEG_M, r + LEG_M];
  }
  return null;
}

export interface Highway {
  /** A carriageway by chainage, with the height of its surface. */
  way(side: Side): PathLike;
  /** Mapped roads that the corridor's file lacks round the Container Road junction. */
  readonly roads: MapRoad[];
  /** What to draw of a mapped road: nothing for the highway itself; other trunk roads here have two lanes. */
  onGround(road: MapRoad): MapRoad[];
  /** The three stretches, as mapped roads. */
  readonly ownCourse: MapRoad[];
  /** The corridor's map data with this highway in it. */
  withMap(osm: OsmCorridorData): OsmCorridorData;
  /** Whether a building's outline stands on the highway. */
  isBlocking(flat: readonly number[]): boolean;
  /** Highest that the railway's wires may hang under the bridges at Kalamassery. */
  ceiling(x: number, z: number): number;
}

export function buildHighway(metro: TrackSpline): Highway {
  const place = (side: Side, s: number): { x: number; z: number } => {
    const p = metro.sampleAt(s);
    const r = wayRight(side, s);
    return { x: p.x + p.rx * r, z: p.z + p.rz * r };
  };
  const way = (side: Side): PathLike => ({
    sampleAt: (s) => {
      const [a, b] = [place(side, s - 3), place(side, s + 3)];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      return { ...place(side, s), y: wayHeight(side, s), rx: -(b.z - a.z) / l, rz: (b.x - a.x) / l };
    },
  });

  const line = (side: Side, from: number, to: number): number[] => {
    const out: number[] = [];
    for (let s = from; s < to; s += 10) out.push(...Object.values(place(side, s)));
    out.push(...Object.values(place(side, to)));
    return out;
  };
  const pieces = (from: number, to: number, width: number): MapRoad[] =>
    (['south', 'north'] as const).flatMap((side) => {
      const n = Math.max(1, Math.round((to - from) / 400));
      return Array.from({ length: n }, (_, i): MapRoad => {
        const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
        return [Math.round((a + b) / 2), width, 1, line(side, a, b)];
      });
    });
  const ownCourse = OWN_COURSE.flatMap((z) => pieces(Math.max(120, z.from), z.to, 12));
  const between = OWN_COURSE.flatMap((z, i) => pieces(z.to, OWN_COURSE[i + 1]?.from ?? SOUTH_END, 10));
  const roads = data.roads as unknown as MapRoad[];

  // Points of both carriageways, to tell which mapped roads are this highway and what stands on it
  const spots = Array.from({ length: SOUTH_END / 6 + 1 }, (_, i) => i * 6).flatMap((s) => (['south', 'north'] as const).map((side) => ({ s, ...place(side, s) })));
  const own = spots.filter((p) => p.s >= 120 && onOwnCourse(p.s));
  const offHighway = (x: number, z: number): number => {
    let best = Infinity;
    for (const p of spots) best = Math.min(best, (p.x - x) ** 2 + (p.z - z) ** 2);
    return Math.sqrt(best);
  };

  const metroSpots = every(0, SOUTH_END + 1500, 20).map((s) => ({ ...metro.sampleAt(s), s }));
  const metroAt = (x: number, z: number): number =>
    metroSpots.reduce((a, b) => ((b.x - x) ** 2 + (b.z - z) ** 2 < (a.x - x) ** 2 + (a.z - z) ** 2 ? b : a)).s;

  const deck = FLYOVERS[2].sides.flatMap((side) => every(FLYOVERS[2].open[0], FLYOVERS[2].open[1], 4).map((s) => way(side).sampleAt(s)));

  const onGround = (road: MapRoad): MapRoad[] => {
    const [s, width, major, f] = road;
    if (width < 18 || s > SOUTH_END + 400) return [road];
    const keep: number[] = [];
    const isNear: boolean[] = [];
    for (let i = 0; i < f.length; i += 2) isNear.push(offHighway(f[i], f[i + 1]) < 12);
    if (isNear.every(Boolean)) return [];
    // One that goes on south of here keeps its other part
    const past = isNear.map((_, i) => metroAt(f[i * 2], f[i * 2 + 1]) > SOUTH_END + 30);
    if (isNear.filter(Boolean).length > 1 && (past[0] || past[past.length - 1])) {
      past.forEach((ok, i) => ok && keep.push(f[i * 2], f[i * 2 + 1]));
      return keep.length >= 4 ? [[s, width, major, keep]] : [];
    }
    return [s > SOUTH_END ? road : [s, 9, major, f]];
  };

  return {
    way,
    roads,
    onGround,
    ownCourse,
    withMap: (osm) => ({ ...osm, roads: [...osm.roads.flatMap(onGround), ...roads, ...ownCourse, ...between] }),
    isBlocking: (flat) => own.some((p) => Math.abs(p.x - flat[0]) < 150 && Math.abs(p.z - flat[1]) < 150 && distanceToPolygon(flat, p.x, p.z) < DECK_HALF + 0.4),
    ceiling: (x, z) => {
      let best = Infinity;
      let y = Infinity;
      for (const p of deck) {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < best) [best, y] = [d, p.y];
      }
      return best > 60 ? Infinity : y - FLYOVERS[2].depth - 0.12 + Math.max(0, best - DECK_HALF - 2) * 0.1;
    },
  };
}
