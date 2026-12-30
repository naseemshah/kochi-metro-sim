// SPDX-License-Identifier: GPL-3.0-or-later
//
// The land north of Aluva, where the metro stops and the highway goes on over the Periyar. The
// game keys everything by distance along the line, so the line is carried on here with negative
// distances: down to the ground at the dead end, across to the highway and along the middle of it.
import type { TrackSpline } from '../sim/spline';
import type { SplinePose } from '../types';
import type { PathLike } from './geoKit';
import type { OsmCorridorData } from './scenery';
import { INNER_LANE_M, LANE_M, ROAD_CENTRE_M } from './roadPlan';
import { smoothstep } from './vegRandom';

export interface NorthData {
  /** Tops of the river banks, as closed rings [x0, z0, ...]. */
  river: number[][];
  /** Every 10 m: [along the first stretch of track, right offset of the southbound and of the northbound carriageway]. */
  highway: Array<[number, number, number]>;
  roads: OsmCorridorData['roads'];
  buildings: OsmCorridorData['buildings'];
  pitches: number[][];
}

/** Where this drawing of the highway stops, at the foot of Aluva's flyover, and that of nh544Road.ts takes over. */
export const HIGHWAY_END = 120;
/** The mapped highway is left out as far as this; the rest of it is nh544.ts's to replace. */
const MAPPED_END = 260;
/** Middle between the two lanes of one direction, from the middle of the road under the viaduct. */
export const WAY_MID_M = INNER_LANE_M + LANE_M / 2;
/** Half of a two-lane carriageway, kerb to kerb. */
export const CARRIAGEWAY_HALF = 4.6;
/** The road under the station swings over to the highway between these distances. */
const SWING = [-24, -130] as const;
/** Its two slip roads reach the carriageways between these, before the climb to the bridges. */
const SLIP = [-11, -80] as const;

/** Hotel Periyar: along and right of the first stretch of track. */
export const HOTEL = [-94, 94] as const;

export type Side = 'south' | 'north';

/** The two bridges over the Periyar, as distances along the carriageways. */
export const BRIDGE_ENDS: Record<Side, readonly [number, number]> = { north: [-245, -106], south: [-250, -102] };
/** From the middle of a bridge's road to the outside of its footways, which lie beyond the arches. */
export const BRIDGE_HALF: Record<Side, number> = { north: 6.35, south: 7.225 };
export const ROAD_Y = 0.15;
/** The bridge decks stand this much above the streets, reached over this length. */
export const DECK_Y = 1.7;
export const APPROACH_M = 44;

export function deckHeight(side: Side, a: number): number {
  const [from, to] = BRIDGE_ENDS[side];
  const near = a > to ? 1 - (a - to) / APPROACH_M : a < from ? 1 - (from - a) / APPROACH_M : 1;
  return ROAD_Y + (DECK_Y - ROAD_Y) * smoothstep(0, 1, near);
}

export interface NorthRoad {
  data: NorthData;
  /** The metro line with the highway as its continuation for negative distances. */
  line: TrackSpline;
  /** A carriageway, followed by distance along the first stretch of track; `mid` is halfway between. */
  carriageway(side: Side | 'mid'): PathLike;
  /** Half the distance between the two carriageways. */
  halfGap(a: number): number;
  /** A lane that leaves the road under the viaduct for its carriageway, followed by distance along
   *  the first stretch of track. `underViaduct` is where it lies right of the track at 0. */
  lane(dir: 1 | -1, underViaduct: number): PathLike;
  /** Distance along the first stretch of track of a negative chainage. */
  alongAt(s: number): number;
  /** Height and roof for a mapped building whose real look is known: [height, colour, roof]. */
  look(flat: number[]): [number, number, number] | null;
  /** True for a mapped road that the drawn highway stands in for. */
  isReplaced(road: OsmCorridorData['roads'][number]): boolean;
  /** The corridor's map data with this area added, for maps and for keeping plants off roads. */
  withMap(osm: OsmCorridorData | null): OsmCorridorData;
}

export function buildNorthRoad(spline: TrackSpline, data: NorthData): NorthRoad {
  const o = spline.sampleAt(0);
  const [tx, tz] = [o.rz, -o.rx];
  const rows = data.highway;
  const first = rows[0][0];
  const step = rows[1][0] - first;
  const at = (a: number, col: 1 | 2): number => {
    const f = Math.max(0, Math.min(rows.length - 1.001, (a - first) / step));
    const i = Math.floor(f);
    return rows[i][col] + (rows[i + 1][col] - rows[i][col]) * (f - i);
  };
  const right = (a: number, side: Side | 'mid'): number =>
    side === 'mid' ? (at(a, 1) + at(a, 2)) / 2 : at(a, side === 'south' ? 1 : 2);
  const halfGap = (a: number): number => (at(a, 2) - at(a, 1)) / 2;

  const place = (a: number, r: (a: number) => number): { x: number; z: number; rx: number; rz: number } => {
    const v = r(a);
    const slope = (r(a + 6) - r(a - 6)) / 12;
    const l = Math.hypot(1, slope);
    // Unit vector along the road, then a quarter turn to its right
    const [ux, uz] = [(tx + o.rx * slope) / l, (tz + o.rz * slope) / l];
    return { x: o.x + tx * a + o.rx * v, z: o.z + tz * a + o.rz * v, rx: -uz, rz: ux };
  };

  const swing = (a: number): number => smoothstep(0, 1, (a - SWING[0]) / (SWING[1] - SWING[0]));
  const lineRight = (a: number): number => (a >= SWING[0] ? 0 : right(a, 'mid') * swing(a));

  // Distance along the continued line against `a`
  const table: number[] = [0];
  const TABLE = 5;
  for (let a = 0; a > first + 4; a -= TABLE) {
    table.push(table[table.length - 1] + Math.hypot(TABLE, lineRight(a) - lineRight(a - TABLE)));
  }
  const alongAt = (s: number): number => {
    let i = 0;
    while (i < table.length - 2 && table[i + 1] < -s) i++;
    return -TABLE * (i + Math.min(1, (-s - table[i]) / (table[i + 1] - table[i])));
  };
  const startM = -Math.floor(table[table.length - 1]);

  const line = Object.assign(Object.create(spline) as TrackSpline, {
    startM,
    sampleAt: (s: number): SplinePose => {
      if (s >= 0) return spline.sampleAt(s);
      const p = place(alongAt(Math.max(s, startM)), lineRight);
      return { ...o, ...p, s, tx: p.rz, tz: -p.rx, yaw: Math.atan2(p.rz, -p.rx) };
    },
  });

  const carriageway = (side: Side | 'mid'): PathLike => ({
    sampleAt: (a) => ({ ...place(a, (v) => right(v, side)), y: 0 }),
  });
  const polyline = (side: Side): number[] => {
    const path = carriageway(side);
    const out: number[] = [];
    for (let a = first; a <= HIGHWAY_END; a += step) {
      const p = path.sampleAt(a);
      out.push(p.x, p.z);
    }
    return out;
  };

  const isReplaced = (road: OsmCorridorData['roads'][number]): boolean => replaced(road, o, tx, tz);

  return {
    data,
    isReplaced,
    alongAt: (s) => alongAt(Math.max(s, startM)),
    // Hotel Periyar, by the south end of the old bridge
    look: (f) => (Math.hypot(f[0] - o.x - tx * HOTEL[0] - o.rx * HOTEL[1], f[1] - o.z - tz * HOTEL[0] - o.rz * HOTEL[1]) < 45 && f.length < 12 ? [10.2, 0, 0] : null),
    line,
    carriageway,
    halfGap,
    lane: (dir, underViaduct) => {
      const outer = Math.abs(underViaduct - ROAD_CENTRE_M) - WAY_MID_M;
      const r = (a: number): number => {
        const k = smoothstep(0, 1, (a - SLIP[0]) / (SLIP[1] - SLIP[0]));
        return underViaduct * (1 - k) + (right(a, 'mid') - dir * (halfGap(a) + outer)) * k;
      };
      return { sampleAt: (a) => ({ ...place(a, r), y: deckHeight(dir === 1 ? 'south' : 'north', a) }) };
    },
    withMap: (osm) => ({
      meta: osm?.meta,
      buildings: osm?.buildings ?? [],
      waters: [...(osm?.waters ?? []), ...data.river.map((r) => [0, r] as [number, number[]])],
      parks: [...(osm?.parks ?? []), ...data.pitches.map((r) => [0, r] as [number, number[]])],
      roads: [
        ...(osm?.roads ?? []).filter((r) => !isReplaced(r)),
        ...data.roads,
        ...(['south', 'north'] as const).map((side) => [0, 13, 1, polyline(side)] as [number, number, number, number[]]),
      ],
    }) as OsmCorridorData,
  };
}

/** The mapped highway north of the point where the drawn one ends. */
function replaced(road: OsmCorridorData['roads'][number], o: { x: number; z: number; rx: number; rz: number }, tx: number, tz: number): boolean {
  if (road[1] < 18) return false;
  const f = road[3];
  let max = -Infinity;
  for (let i = 0; i < f.length; i += 2) max = Math.max(max, (f[i] - o.x) * tx + (f[i + 1] - o.z) * tz);
  return max < MAPPED_END + 2;
}

export async function loadNorthData(): Promise<NorthData | null> {
  try {
    const res = await fetch('/data/aluva_north.json');
    return res.ok ? ((await res.json()) as NorthData) : null;
  } catch {
    return null;
  }
}
