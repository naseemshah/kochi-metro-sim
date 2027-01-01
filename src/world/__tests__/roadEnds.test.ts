// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAirportLine } from '../../sim/airportLine';
import { pinkPoint } from '../../sim/pinkLine';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { HIGHWAY_HALF_M, HIGHWAY_ON, leavesHighwayC } from '../airportRoad';
import { buildHighway } from '../nh544';
import { PINK_ROAD } from '../pinkRoad';
import { roadsBesideBridges } from '../roadBridges';
import { ROAD_CENTRE_M, hasRoad, roadHalfAt } from '../roadPlan';
import type { OsmCorridorData } from '../scenery';
import { buildSouthRoad } from '../southRoad';

type P = readonly [number, number];
type MapRoad = OsmCorridorData['roads'][number];
const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')) as T;
const blue = new TrackSpline(read<TrackData>('track_blue_line.json'));
const airport = buildAirportLine(blue, read<StationData[]>('stations.json'));
const mapRoads = (f: string): MapRoad[] => read<{ roads: MapRoad[] }>(f).roads;
const osm = mapRoads('osm_corridor.json');

interface Strip {
  line: P[];
  half: number;
  isMain: boolean;
}
const strip = (r: MapRoad): Strip => ({ line: Array.from({ length: r[3].length >> 1 }, (_, i): P => [r[3][i * 2], r[3][i * 2 + 1]]), half: r[1] / 2, isMain: false });
/** Short strips of the road that the game draws along a line. */
function main(from: number, to: number, at: (c: number) => P, half: (c: number) => number, ok: (c: number) => boolean = () => true): Strip[] {
  const out: Strip[] = [];
  for (let c = from; c < to; c += 10) {
    const next = Math.min(to, c + 10);
    if (ok(c) && ok(next)) out.push({ line: [at(c), at(next)], half: half(c), isMain: true });
  }
  return out;
}

const CELL = 60;
function paving(all: Strip[]): (x: number, z: number, room: number, except?: Strip) => Strip | undefined {
  const cells = new Map<string, Array<{ s: Strip; a: P; b: P }>>();
  for (const s of all) {
    for (let i = 0; i + 1 < s.line.length; i++) {
      const [a, b] = [s.line[i], s.line[i + 1]];
      const pad = s.half + 2;
      for (let u = Math.floor((Math.min(a[0], b[0]) - pad) / CELL); u <= Math.floor((Math.max(a[0], b[0]) + pad) / CELL); u++) {
        for (let v = Math.floor((Math.min(a[1], b[1]) - pad) / CELL); v <= Math.floor((Math.max(a[1], b[1]) + pad) / CELL); v++) {
          const k = `${u},${v}`;
          const list = cells.get(k);
          if (list) list.push({ s, a, b });
          else cells.set(k, [{ s, a, b }]);
        }
      }
    }
  }
  return (x, z, room, except) => cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)?.find(({ s, a, b }) => {
    if (s === except) return false;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < s.half + room;
  })?.s;
}

interface End {
  s: Strip;
  at: P;
  /** Unit vector along the road, out of its end. */
  out: P;
}
/** Ends that touch no other road. */
function openEnds(all: Strip[]): { ends: End[]; on: ReturnType<typeof paving> } {
  const on = paving(all);
  const ends: End[] = [];
  for (const s of all) {
    if (s.isMain || s.line.length < 2) continue;
    for (const line of [s.line, [...s.line].reverse()]) {
      const at = line[0];
      const back = line.find((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) > 4) ?? line[line.length - 1];
      const l = Math.hypot(at[0] - back[0], at[1] - back[1]);
      if (l < 0.5) continue;
      const out: P = [(at[0] - back[0]) / l, (at[1] - back[1]) / l];
      if (!on(at[0], at[1], 0.8, s) && !on(at[0] + out[0] * s.half, at[1] + out[1] * s.half, 0.3, s)) ends.push({ s, at, out });
    }
  }
  return { ends, on };
}

/** Dead ends on the real map too: lanes that stop near another one or near the main road without reaching it. */
const DEAD_ENDS: P[] = [
  [-830.9, 2650.7], [-3994.2, 8951.5], [-4431.4, 8844.8], [-4884.6, 12242.7], [-5775.2, 16125.9], [-5758, 16103.4], [-772.7, 17570.3],
  [-4680, 12427.5], [-2791.6, 10837.5], [-459.7, 10470.1],
  [-812.8, -1837.5], [603.4, -5208.9], [906.6, -5433.8],
];
const isDeadEnd = (p: P): boolean => DEAD_ENDS.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1);

/** Places where a road stops and goes on, in line with itself, a little further. */
function breaks(all: Strip[]): string[] {
  const ends = openEnds(all).ends.filter((e) => !isDeadEnd(e.at));
  const out: string[] = [];
  ends.forEach((e, i) => {
    for (const f of ends.slice(i + 1)) {
      const [dx, dz] = [f.at[0] - e.at[0], f.at[1] - e.at[1]];
      const d = Math.hypot(dx, dz);
      if (d > 60 || d < 0.5 || e.s === f.s || e.s.half !== f.s.half) continue;
      if ((dx * e.out[0] + dz * e.out[1]) / d > 0.97 && -(dx * f.out[0] + dz * f.out[1]) / d > 0.97) out.push(`${Math.round(d)} m at ${e.at}`);
    }
  });
  return out;
}

/** Roads that run up to the road along the line and stop this close to its edge. */
function stopsShort(all: Strip[], reach: number): string[] {
  const { ends, on } = openEnds(all);
  return ends.flatMap(({ at, out, s }) => {
    if (isDeadEnd(at)) return [];
    for (let d = s.half; d < reach; d++) if (on(at[0] + out[0] * d, at[1] + out[1] * d, 0, s)?.isMain) return [`${d} m at ${at}`];
    return [];
  });
}

describe('mapped roads', () => {
  const highway = buildHighway(blue);
  const south = buildSouthRoad(blue);
  const under = main(0, blue.totalLengthM, (s) => {
    const p = blue.sampleAt(s);
    return [p.x + p.rx * ROAD_CENTRE_M, p.z + p.rz * ROAD_CENTRE_M];
  }, roadHalfAt, hasRoad);
  const blueRoads = [...[...osm, ...highway.roads, ...highway.ownCourse, ...south.joints].map(strip), ...under];
  const pinkRoads = [
    ...mapRoads('pink_corridor.json').map(strip),
    ...main(PINK_ROAD.from, PINK_ROAD.to, (c) => [pinkPoint(c).x, pinkPoint(c).z], () => PINK_ROAD.half),
  ];
  const airportRoads = [
    ...mapRoads('airport_corridor.json').map(strip),
    ...main(716, leavesHighwayC(airport), (c) => [airport.pointAt(c, 0).x, airport.pointAt(c, 0).z], () => HIGHWAY_HALF_M),
    { line: [...HIGHWAY_ON], half: HIGHWAY_HALF_M, isMain: true },
  ];

  it('do not stop and go on again', () => {
    expect(breaks(blueRoads), 'Blue Line').toEqual([]);
    expect(breaks(airportRoads), 'Airport Line').toEqual([]);
    expect(breaks([...blueRoads, ...pinkRoads]), 'Pink Line, with the Blue Line beside it').toEqual([]);
  });

  it('reach the road along the line', () => {
    expect(stopsShort(blueRoads, 14), 'Blue Line').toEqual([]);
    expect(stopsShort(pinkRoads, 26), 'Pink Line').toEqual([]);
    expect(stopsShort(airportRoads, 26), 'Airport Line').toEqual([]);
  });

  it('carry the highway on where the Airport Line leaves it', () => {
    const c = leavesHighwayC(airport);
    const [end, before] = [airport.pointAt(c, 0), airport.pointAt(c - 10, 0)];
    const [[x0, z0], [x1, z1]] = HIGHWAY_ON;
    expect(Math.hypot(x0 - end.x, z0 - end.z)).toBeLessThan(2);
    const turn = Math.atan2(z1 - z0, x1 - x0) - Math.atan2(end.z - before.z, end.x - before.x);
    expect(Math.abs(turn)).toBeLessThan(0.1);
  });

  it('go on beside the viaduct where they had gaps', () => {
    const on = paving(osm.map(strip));
    // Near S. N. Junction, before Vyttila, beside Aluva station, and at Edappally and CUSAT
    for (const [x, z] of [[-2442, 17167], [-4361, 15885], [23, 267], [-4395, 9682], [-3300, 6990]]) expect(on(x, z, 0), `${x}, ${z}`).toBeDefined();
  });

  it('stay whole where bridges take the place of some', () => {
    const cut = roadsBesideBridges(blue);
    expect(osm.filter((r) => cut(r)[0] !== r).length).toBeLessThan(30);
  });
});
