// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Mends the roads in `public/data/osm_corridor.json` that stop in the open although the map goes on.
 *
 *   npx tsx scripts/mend-osm-roads.ts <overpass.json>
 *
 * fetch-osm-corridor.py thinned long roads to every second point, which lost the last point of some, and
 * left out every road whose middle lies far from the line, also where it crosses or joins streets close by.
 * This puts the lost points back and adds the roads that lead on from an end that hangs in the air, as
 * far as the corridor reaches; also from roads of the Pink Line's map that stop where this one's land begins.
 * At HMT Junction it puts NAD Road in the place of the slips to the highway's bridge, which the game does not have.
 * Everything else in the file stays as it is; a second run changes nothing.
 *
 * The extract is the `out geom` answer of the Overpass API to QUERY below. Map data
 * © OpenStreetMap contributors, Open Database Licence (ODbL).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PINK_CENTRE } from '../src/sim/pinkLine';
import { TrackSpline } from '../src/sim/spline';
import { buildHighway } from '../src/world/nh544';
import { buildNorthRoad } from '../src/world/northRoad';
import { isPinkLand } from '../src/world/pinkRoad';
import { ROAD_CENTRE_M, hasRoad, roadHalfAt } from '../src/world/roadPlan';

export const QUERY = `[out:json][timeout:170];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](9.940,76.275,10.120,76.365);out geom;`;

type P = [number, number];
type Road = [number, number, number, number[]];

/** Roads are kept as far as this from the line. */
const REACH_M = 280;
/** Ends further out than this are left: nobody sees them between the houses. */
const MEND_M = 240;
const WIDTH: Record<string, number> = {
  motorway: 18, trunk: 18, primary: 13, secondary: 10, tertiary: 7.5, residential: 5.2, unclassified: 5.2, living_street: 3.8, service: 3.8,
  motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 6, tertiary_link: 6,
};

/** NAD Road at Kalamassery, and the slips from HMT Junction up to the bridge over the railway, which end at it. */
const NAD_ROAD = 136532846;
const HMT_SLIPS = [1013173727, 1039339146, 1537091992];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const file = join(root, 'public/data/osm_corridor.json');
const osm = read(file) as { meta: { counts: { roads: number } }; roads: Road[] };
const raw = read(process.argv[2]) as { elements: Array<{ id: number; tags: Record<string, string>; geometry: Array<{ lon: number; lat: number }> }> };
const metro = new TrackSpline(read(join(root, 'public/data/track_blue_line.json')));
const north = buildNorthRoad(metro, read(join(root, 'public/data/aluva_north.json')));
const highway = buildHighway(metro);

const EARTH_M = 6371000;
const RAD = Math.PI / 180;
const tenth = (v: number): number => Math.round(v * 10) / 10;
const proj = (p: { lon: number; lat: number }): P => [
  tenth((p.lon - 76.3493897) * RAD * EARTH_M * Math.cos(10.1102298 * RAD)),
  tenth(-(p.lat - 10.1102298) * RAD * EARTH_M),
];
const points = (f: readonly number[]): P[] => Array.from({ length: f.length >> 1 }, (_, i) => [f[i * 2], f[i * 2 + 1]]);
const key = (p: P): string => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;

const track = Array.from({ length: Math.floor(metro.totalLengthM / 10) + 1 }, (_, i) => ({ ...metro.sampleAt(i * 10), s: i * 10 }));
function toLine(x: number, z: number): { d: number; s: number } {
  let [d, s] = [Infinity, 0];
  for (const p of track) {
    const q = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (q < d) [d, s] = [q, p.s];
  }
  return { d: Math.sqrt(d), s };
}
const pink = PINK_CENTRE.filter((_, i) => i >= 150 && i < 150 + 1900 && i % 20 === 0);
const toPink = (x: number, z: number): number => Math.min(...pink.map((p) => Math.hypot(p.x - x, p.z - z)));
const beside = (x: number, z: number): boolean => toPink(x, z) < 260;
/** Where the Pink Line turns off, this map goes on until that line's own begins. */
const isInReach = (x: number, z: number): boolean => {
  const { d } = toLine(x, z);
  return d <= REACH_M || (d < 460 && toPink(x, z) < 440 && !isPinkLand(x, z, d, 12));
};

// --- All that is paved, in squares ------------------------------------------------------------------

interface Piece {
  owner: unknown;
  a: P;
  b: P;
  half: number;
}
const CELL_M = 50;
const paved = new Map<string, Piece[]>();
function pave(owner: unknown, line: P[], half: number): void {
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    for (let u = Math.floor((Math.min(a[0], b[0]) - half - 2) / CELL_M); u <= Math.floor((Math.max(a[0], b[0]) + half + 2) / CELL_M); u++) {
      for (let v = Math.floor((Math.min(a[1], b[1]) - half - 2) / CELL_M); v <= Math.floor((Math.max(a[1], b[1]) + half + 2) / CELL_M); v++) {
        const k = `${u},${v}`;
        paved.set(k, [...(paved.get(k) ?? []), { owner, a, b, half }]);
      }
    }
  }
}
function isPaved(p: P, except: unknown): boolean {
  return (paved.get(`${Math.floor(p[0] / CELL_M)},${Math.floor(p[1] / CELL_M)}`) ?? []).some(({ owner, a, b, half }) => {
    if (owner === except) return false;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]) < half + 0.5;
  });
}
for (let s = 0; s + 10 <= metro.totalLengthM; s += 10) {
  if (!hasRoad(s) || !hasRoad(s + 10)) continue;
  const [a, b] = [metro.sampleAt(s), metro.sampleAt(s + 10)];
  pave('main', [[a.x + a.rx * ROAD_CENTRE_M, a.z + a.rz * ROAD_CENTRE_M], [b.x + b.rx * ROAD_CENTRE_M, b.z + b.rz * ROAD_CENTRE_M]], roadHalfAt(s));
}
const pinkRoads = (read(join(root, 'public/data/pink_corridor.json')) as { roads: Road[] }).roads;
for (const r of [...highway.ownCourse, ...highway.roads, ...north.data.roads, ...pinkRoads]) pave(r, points(r[3]), r[1] / 2);

// --- The mapped ways and which of them the file has ---------------------------------------------------

interface Way {
  id: number;
  kind: string;
  line: P[];
}
const ways: Way[] = raw.elements.filter((e) => WIDTH[e.tags?.highway] && e.geometry?.length > 1).map((e) => ({ id: e.id, kind: e.tags.highway, line: e.geometry.map(proj) }));
const byStart = new Map<string, Way[]>();
const byPoint = new Map<string, Set<Way>>();
for (const w of ways) {
  byStart.set(key(w.line[0]), [...(byStart.get(key(w.line[0])) ?? []), w]);
  for (const p of w.line) byPoint.set(key(p), (byPoint.get(key(p)) ?? new Set()).add(w));
}
const thin = (line: P[]): P[] => (line.length > 20 ? line.filter((_, i) => i % 2 === 0) : line);
const same = (a: P[], b: P[]): boolean => a.length === b.length && a.every((p, i) => key(p) === key(b[i]));
/** The roads that stand for a way: one, or the parts of it inside the corridor. */
const known = new Map<Way, Road[]>();
const own = (w: Way, r: Road): void => void known.set(w, [...(known.get(w) ?? []), r]);
const count = { ends: 0, added: 0, whole: 0, pink: 0 };
for (const r of osm.roads) {
  const line = points(r[3]);
  const way = (byStart.get(key(line[0])) ?? []).find((w) => {
    const t = thin(w.line);
    return same(t, line) || same(w.line, line) || same([...t, w.line[w.line.length - 1]], line);
  });
  if (!way) {
    // A part of one, from an earlier run
    const keys = line.map(key);
    for (const w of new Set(keys.flatMap((k) => [...(byPoint.get(k) ?? [])]))) {
      if (w.line.some((p, i) => i > 0 && keys.includes(key(p)) && keys.includes(key(w.line[i - 1])))) own(w, r);
    }
    continue;
  }
  own(way, r);
  const last = way.line[way.line.length - 1];
  if (key(line[line.length - 1]) !== key(last)) {
    r[3].push(...last);
    count.ends++;
  }
}
/** The ground at HMT Junction: the slips only from NAD Road on, for what climbs to the bridge would stop in the open. */
const nad = ways.find((w) => w.id === NAD_ROAD);
if (!nad) throw new Error('The extract has no NAD Road');
const onNad = new Set(nad.line.map(key));
for (const w of ways.filter(({ id }) => HMT_SLIPS.includes(id))) {
  for (const r of known.get(w) ?? []) {
    const line = points(r[3]);
    const from = line.findIndex((p) => onNad.has(key(p)));
    if (from > 0) r[3] = line.slice(from).flat();
  }
}
osm.roads = osm.roads.filter((r) => r[3].length >= 4);
for (const r of osm.roads) pave(r, points(r[3]), r[1] / 2);
for (const r of [...highway.roads]) {
  const first = key(points(r[3])[0]);
  for (const w of byStart.get(first) ?? []) own(w, r);
}

/** The part of a way inside the corridor round one of its points, cut where the corridor ends. */
function clip(line: P[], at: number): P[] {
  const half = (step: 1 | -1): P[] => {
    const out: P[] = [];
    for (let i = at; i + step >= 0 && i + step < line.length; i += step) {
      const [a, b] = [line[i], line[i + step]];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
      for (let k = 1; k <= n; k++) {
        const p: P = [tenth(a[0] + ((b[0] - a[0]) * k) / n), tenth(a[1] + ((b[1] - a[1]) * k) / n)];
        if (!isInReach(p[0], p[1])) return out.concat(k > 1 ? [p] : []);
      }
      out.push(b);
    }
    return out;
  };
  return [...half(-1).reverse(), line[at], ...half(1)];
}

function add(w: Way, at: number): Road | undefined {
  const part = clip(w.line, at);
  if (part.length < 2) return undefined;
  const [x, z] = [part.reduce((a, p) => a + p[0], 0) / part.length, part.reduce((a, p) => a + p[1], 0) / part.length];
  const road: Road = [Math.round(toLine(x, z).s / 40) * 40, WIDTH[w.kind], /motorway|trunk|primary|secondary/.test(w.kind) ? 1 : 0, part.flat()];
  own(w, road);
  osm.roads.push(road);
  pave(road, part, road[1] / 2);
  count.added++;
  return road;
}

/** Adds what leads on from the open ends of these roads, and from the ends of what it adds. */
function leadOn(from: Road[]): void {
  const todo = [...from];
  while (todo.length) {
    const r = todo.pop()!;
    const line = points(r[3]);
    for (const end of [line[0], line[line.length - 1]]) {
      if (toLine(end[0], end[1]).d > MEND_M && !beside(end[0], end[1])) continue;
      if (!isInReach(end[0], end[1]) || isPaved(end, r)) continue;
      for (const w of byPoint.get(key(end)) ?? []) {
        if (HMT_SLIPS.includes(w.id)) continue;
        const parts = known.get(w) ?? [];
        if (parts.includes(r)) continue;
        const whole = parts.find((q) => key(points(q[3])[0]) === key(w.line[0]) && osm.roads.includes(q));
        if (whole && whole[3].length < w.line.length * 2 && !points(whole[3]).some((p) => key(p) === key(end))) {
          // It meets a road at a point that thinning took from it
          whole[3] = w.line.flat();
          pave(whole, w.line, whole[1] / 2);
          count.whole++;
          continue;
        }
        if (parts.some((q) => !osm.roads.includes(q) || points(q[3]).some((p) => key(p) === key(end)))) continue;
        const road = add(w, w.line.findIndex((p) => key(p) === key(end)));
        if (road) todo.push(road);
      }
    }
  }
}

if (!known.has(nad)) add(nad, 0);
leadOn(osm.roads);

// Roads of the Pink Line's map that were cut where this one's land begins. That map is eased sideways a little.
const joined: Road[] = [];
for (const r of pinkRoads) {
  const line = points(r[3]);
  for (const [end, before] of [[line[0], line[1]], [line[line.length - 1], line[line.length - 2]]]) {
    const l = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
    const [ux, uz] = [(end[0] - before[0]) / l, (end[1] - before[1]) / l];
    const on: P = [end[0] + ux * 14, end[1] + uz * 14];
    if (!beside(end[0], end[1]) || isPinkLand(on[0], on[1], toLine(on[0], on[1]).d) || !isInReach(on[0], on[1]) || isPaved(end, r) || isPaved(on, r)) continue;
    let best: { off: number; rest: P[]; kind: string } | null = null;
    for (const w of ways) {
      for (let i = 0; i + 1 < w.line.length; i++) {
        const [a, b] = [w.line[i], w.line[i + 1]];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const len = Math.hypot(dx, dz) || 1;
        const t = ((on[0] - a[0]) * dx + (on[1] - a[1]) * dz) / (len * len);
        const off = Math.hypot(a[0] + dx * t - on[0], a[1] + dz * t - on[1]);
        const along = (ux * dx + uz * dz) / len;
        if (t < 0 || t > 1 || off > 12 || Math.abs(along) < 0.9 || (best && off >= best.off)) continue;
        best = { off, kind: w.kind, rest: along > 0 ? w.line.slice(i + 1) : w.line.slice(0, i + 1).reverse() };
      }
    }
    if (!best) continue;
    const part = clip([end, ...best.rest], 0);
    if (part.length < 2) continue;
    const road: Road = [Math.round(toLine(end[0], end[1]).s / 40) * 40, r[1], r[2] > 0 ? 1 : 0, part.flat()];
    osm.roads.push(road);
    joined.push(road);
    pave(road, part, road[1] / 2);
    count.pink++;
  }
}
leadOn(joined);

osm.meta.counts.roads = osm.roads.length;
writeFileSync(file, JSON.stringify(osm));
console.log(`${osm.roads.length} roads:`, count);
