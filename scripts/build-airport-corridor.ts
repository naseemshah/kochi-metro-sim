// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Builds `public/data/airport_corridor.json` from an Overpass API extract: OpenStreetMap
 * buildings, roads, waterways, parks, greens and named landmark sites along the Phase 3
 * Aluva -> Airport corridor (from north of the Periyar / Marthanda Varma Bridge to CIAL).
 *
 * Map data (c) OpenStreetMap contributors, Open Database Licence (ODbL).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AIRPORT_STOPS, buildAirportLine } from '../src/sim/airportLine';
import { TrackSpline } from '../src/sim/spline';
import type { StationData, TrackData } from '../src/types';
import { HIGHWAY_HALF_M, HIGHWAY_ON } from '../src/world/airportRoad';
import { type Fate, type MainRoad, pointsCut, runsToMain } from './road-ends';

type P = [number, number];
interface El {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lon: number; lat: number }>;
  members?: Array<{ role: string; geometry?: Array<{ lon: number; lat: number }> }>;
}

const root = process.cwd();
const rawPath = process.argv[2] ?? '/tmp/airport_overpass.json';
const raw = JSON.parse(readFileSync(rawPath, 'utf8')) as { elements: El[]; osm3s?: { timestamp_osm_base?: string } };
const readData = <T>(name: string): T => JSON.parse(readFileSync(join(root, 'public/data', name), 'utf8')) as T;

const blue = new TrackSpline(readData<TrackData>('track_blue_line.json'));
const stations = readData<StationData[]>('stations.json');
const air = buildAirportLine(blue, stations);

const EARTH_M = 6371000;
const RAD = Math.PI / 180;
const proj = (p: { lon: number; lat: number }): P => [
  (p.lon - 76.3493897) * RAD * EARTH_M * Math.cos(10.1102298 * RAD),
  -(p.lat - 10.1102298) * RAD * EARTH_M,
];

const BUILDING_REACH_M = 520;
const AIRPORT_BUILDING_REACH_M = 920;
const ROAD_REACH_M = 500;
const AREA_REACH_M = 620;
/** Keep clear of Aluva & `aluva_north.json` (Marthanda Varma Bridge & Paravoor Kavala sit here). */
const ALUVA_NORTH_CUTOFF_C = 720;

const linePts: Array<{ c: number; x: number; z: number; rx: number; rz: number }> = [];
for (let c = 0; c <= air.endC + 200; c += 2) {
  linePts.push({ c, ...air.pointAt(Math.min(air.endC, c)) });
}
const lineAt = (c: number) => linePts[Math.max(0, Math.min(linePts.length - 1, Math.round(c / 2)))];

function locate(x: number, z: number): { c: number; dist: number; lat: number } {
  let best = Infinity;
  let bc = 0;
  for (let i = 0; i < linePts.length; i += 5) {
    const p = linePts[i];
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) [best, bc] = [d, p.c];
  }
  const lo = Math.max(0, Math.round(bc / 2) - 6);
  const hi = Math.min(linePts.length - 1, Math.round(bc / 2) + 6);
  for (let i = lo; i <= hi; i++) {
    const p = linePts[i];
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) [best, bc] = [d, p.c];
  }
  const p = lineAt(bc);
  return { c: bc, dist: Math.sqrt(best), lat: (x - p.x) * p.rx + (z - p.z) * p.rz };
}

const stationCs = AIRPORT_STOPS.slice(1).map((st) => ({ c: air.stationC(st.code), under: Boolean(st.underground) }));
function clearanceAt(c: number): number {
  const st = stationCs.find((s) => Math.abs(c - s.c) < 88);
  if (st) return st.under ? 19 : 16.5;
  if (c >= air.cuttingC - 12 && c <= air.mouthC + 10) return 11;
  if (c <= air.stationC('KRYD') + 66) return 14;
  return 6;
}

const centroid = (g: P[]): P => [g.reduce((a, q) => a + q[0], 0) / g.length, g.reduce((a, q) => a + q[1], 0) / g.length];
const areaOf = (g: P[]): number => {
  let a = 0;
  g.forEach((p, i) => (a += p[0] * g[(i + 1) % g.length][1] - g[(i + 1) % g.length][0] * p[1]));
  return a / 2;
};

function heightOf(tags: Record<string, string>, id: number, area: number): number {
  const h = parseFloat(tags.height ?? '');
  if (h > 2) return Math.min(90, Math.max(3.5, h));
  const lv = parseFloat(tags['building:levels'] ?? '');
  if (lv > 0) return Math.min(90, Math.max(3.8, lv * 3.3));
  const r = ((id * 2654435761) % 4294967296) / 4294967296;
  const t = tags.building;
  if (t === 'apartments') return 22 + r * 18;
  if (/^(commercial|office|hotel|hospital|mall|airport_terminal)$/.test(t)) return 11 + r * 9;
  if (/^(industrial|warehouse|shed|roof|garage|hut)$/.test(t)) return t === 'industrial' || t === 'warehouse' ? 8 + r * 3 : 3.6;
  if (/^(house|residential|detached|semidetached_house)$/.test(t)) return 4.2 + Math.round(r) * 3.2;
  if (area > 650) return 9 + r * 8;
  if (area > 260) return 7 + r * 6;
  return area < 60 ? 3.8 : r < 0.42 ? 4.4 : 7.4;
}

function simplify(g: P[], tol: number): P[] {
  const out = g.slice();
  for (let i = 0; out.length > 4 && i < out.length; ) {
    const a = out[(i + out.length - 1) % out.length];
    const b = out[(i + 1) % out.length];
    const p = out[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d = l < 0.01 ? 0 : Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
    if (d < tol) out.splice(i, 1);
    else i++;
  }
  return out;
}

const flatOf = (g: P[]): number[] => g.flatMap((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);

function intrusion(g: P[]): { by: number; c: number; side: number } {
  let worst = { by: -Infinity, c: 0, side: 1 };
  const [mx, mz] = centroid(g);
  const side = Math.sign(locate(mx, mz).lat) || 1;
  g.forEach((a, i) => {
    const b = g[(i + 1) % g.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
    for (let k = 0; k < n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n;
      const z = a[1] + ((b[1] - a[1]) * k) / n;
      const l = locate(x, z);
      if (l.dist > 36) continue;
      const by = clearanceAt(l.c) - l.lat * side;
      if (by > worst.by) worst = { by, c: l.c, side };
    }
  });
  return worst;
}

// --- Buildings -------------------------------------------------------------------------------------

interface Building {
  id: number;
  c: number;
  h: number;
  look: number;
  g: P[];
  area: number;
}

const kept: Building[] = [];
const count = { buildings: 0, moved: 0, dropped: 0, overlapping: 0 };

for (const e of raw.elements) {
  if (!e.tags?.building || e.tags.building === 'no' || e.tags.construction) continue;
  const ring = (e.geometry ?? e.members?.filter((m) => m.role === 'outer' && m.geometry).sort((a, b) => b.geometry!.length - a.geometry!.length)[0]?.geometry)?.map(proj);
  if (!ring || ring.length < 4) continue;
  ring.pop();
  let g = simplify(ring, 0.25);
  const area = Math.abs(areaOf(g));
  if (area < 14) continue;
  const [mx, mz] = centroid(g);
  const at = locate(mx, mz);
  const maxReach = at.c > 9800 ? AIRPORT_BUILDING_REACH_M : BUILDING_REACH_M;
  if (at.dist > maxReach || at.c < ALUVA_NORTH_CUTOFF_C || at.c > air.endC + 750) continue;
  // Avoid placing inside the Aluva/Periyar `aluva_north` zone
  if (mz > -520 && mx > -750 && mx < 450) continue;

  let hit = intrusion(g);
  if (hit.by > 0) {
    for (let tries = 0; hit.by > 0 && tries < 5; tries++) {
      const p = lineAt(hit.c);
      const by = (hit.by + 0.2) * hit.side;
      g = g.map(([x, z]): P => [x + p.rx * by, z + p.rz * by]);
      hit = intrusion(g);
    }
    const [nx, nz] = centroid(g);
    if (hit.by > 0 || Math.hypot(nx - mx, nz - mz) > 18) {
      count.dropped++;
      continue;
    }
    count.moved++;
  }
  if (areaOf(g) < 0) g.reverse();
  const t = e.tags.building;
  const look = /^(commercial|retail|office|mall|hotel|airport_terminal)$/.test(t)
    ? 3
    : t === 'apartments'
      ? 1
      : e.id % 5 === 0
        ? 2
        : e.id % 3 === 0
          ? 4
          : 0;
  kept.push({ id: e.id, c: at.c, h: Math.round(heightOf(e.tags, e.id, area) * 10) / 10, look, g, area });
}

const inside = (g: P[], x: number, z: number): boolean => {
  let r = false;
  for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
    if (g[i][1] > z !== g[j][1] > z && x < ((g[j][0] - g[i][0]) * (z - g[i][1])) / (g[j][1] - g[i][1]) + g[i][0]) r = !r;
  }
  return r;
};
kept.sort((a, b) => b.area - a.area);
const buildings: Building[] = [];
for (const b of kept) {
  const [x, z] = centroid(b.g);
  const clash = buildings.some((o) => {
    if (Math.abs(o.g[0][0] - x) > 180 || Math.abs(o.g[0][1] - z) > 180) return false;
    return inside(o.g, x, z) || b.g.filter((p) => inside(o.g, p[0], p[1])).length >= Math.max(2, b.g.length / 2);
  });
  if (clash) count.overlapping++;
  else buildings.push(b);
}
buildings.sort((a, b) => a.c - b.c);
count.buildings = buildings.length;

// --- Roads -----------------------------------------------------------------------------------------

const WIDTH: Record<string, number> = {
  trunk: 9,
  primary: 9,
  secondary: 8.5,
  tertiary: 7,
  unclassified: 5.2,
  residential: 4.8,
  living_street: 4.2,
  service: 3.6,
  trunk_link: 6,
  primary_link: 6,
  secondary_link: 6,
};

const krydHighwayEndC = air.stationC('KRYD') + 66;
const roads: Array<[number, number, number, number[]]> = [];
/** A mapped bridge up to this long crosses a stream: on the game's level ground the road just goes on. So it does above the tunnel. */
const SHORT_BRIDGE_M = 30;
const lengthOf = (g: P[]): number => g.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - g[i - 1][0], p[1] - g[i - 1][1]) : 0), 0);
/** Whether a point lies on the highway past Kariyad that airportWorld.ts draws, up to just before its end. */
function onDrawnHighway([x, z]: P): boolean {
  const last = HIGHWAY_ON[HIGHWAY_ON.length - 1];
  if (Math.hypot(x - last[0], z - last[1]) < 14) return false;
  return HIGHWAY_ON.slice(1).some((b, i) => {
    const a = HIGHWAY_ON[i];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < HIGHWAY_HALF_M;
  });
}
const laid: Array<{ hw: string; line: P[]; fate: Fate[] }> = [];
for (const e of raw.elements) {
  const hw = e.tags?.highway;
  if (!hw || !WIDTH[hw] || !e.geometry?.length || e.tags!.tunnel) continue;
  const pts = e.geometry.map(proj);
  // The raised drive of the terminal is left out everywhere
  if (e.tags!.bridge && lengthOf(pts) > SHORT_BRIDGE_M && (hw === 'unclassified' || locate(pts[0][0], pts[0][1]).c < air.mouthC + 60)) continue;
  const fate = pts.map((p, i): Fate => {
    const q = pts[i + 1] ?? pts[i - 1];
    const l = locate(p[0], p[1]);
    const t = lineAt(l.c);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const along = Math.abs((q[0] - p[0]) * t.rz - (q[1] - p[1]) * t.rx) / len;
    const inCutting = l.c >= air.cuttingC - 8 && l.c <= air.mouthC + 3 && l.dist < 12;
    if (l.dist > ROAD_REACH_M || l.c < ALUVA_NORTH_CUTOFF_C || inCutting) return 'out';
    // The game draws the highway itself, also where the line has left it
    if (hw === 'trunk' && i < pts.length - 1 && onDrawnHighway(p) && onDrawnHighway(q)) return 'out';
    if (l.c >= krydHighwayEndC || l.dist >= 16 || along <= 0.72) return 'keep';
    // The highway itself is not led anywhere; what joins it is
    return hw === 'trunk' ? 'out' : 'main';
  });
  laid.push({ hw, line: pts, fate });
}
const highway: MainRoad = { half: HIGHWAY_HALF_M, locate, at: (c, right) => [lineAt(c).x + lineAt(c).rx * right, lineAt(c).z + lineAt(c).rz * right] };
const cut = pointsCut(laid);
for (const { hw, line, fate } of laid) {
  for (const run of runsToMain(line, fate, WIDTH[hw], cut, highway)) {
    const mid = run[run.length >> 1];
    roads.push([Math.round(locate(mid[0], mid[1]).c), WIDTH[hw], /trunk|primary|secondary/.test(hw) ? 2 : /tertiary/.test(hw) ? 1 : 0, flatOf(run)]);
  }
}
roads.sort((a, b) => a[0] - b[0]);

// --- Water, canals and green areas -----------------------------------------------------------------

const waters: Array<[number, number[]]> = [];
const canals: Array<[number, number, number[]]> = [];
const greens: Array<[number, number, number[]]> = [];
const aprons: Array<number[]> = [];
const runways: Array<[number, number[]]> = [];
const jetBridges: Array<number[]> = [];
const solars: Array<number[]> = [];
const terminals: Array<{ id: number; kind: string; h: number; g: number[] }> = [];

const AIRPORT_WAY_ROLES: Readonly<Record<number, { kind: string; h: number }>> = {
  254109738: { kind: 't1', h: 15.5 },
  254109742: { kind: 't2', h: 14.5 },
  452201953: { kind: 't3', h: 18.5 },
  254094568: { kind: 'cargo', h: 12.5 },
  254106123: { kind: 'hangar', h: 13 },
  254106126: { kind: 'hangar', h: 13 },
};

for (const e of raw.elements) {
  const t = e.tags ?? {};
  const pts = (e.geometry ?? e.members?.find((m) => m.role === 'outer' && m.geometry)?.geometry)?.map(proj);
  if (!pts) continue;
  if (AIRPORT_WAY_ROLES[e.id]) {
    const ring = pts.slice();
    if (ring.length > 3 && Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 0.8) ring.pop();
    if (ring.length >= 3) {
      const g = simplify(ring, 0.4);
      if (areaOf(g) < 0) g.reverse();
      const spec = AIRPORT_WAY_ROLES[e.id];
      terminals.push({ id: e.id, kind: spec.kind, h: spec.h, g: flatOf(g) });
    }
    continue;
  }
  if (t.aeroway === 'jet_bridge') {
    jetBridges.push(flatOf(pts));
    continue;
  }
  if (t['generator:source'] === 'solar' && t.amenity === 'parking') {
    const ring = pts.slice();
    if (ring.length > 3) ring.pop();
    if (ring.length >= 3) solars.push(flatOf(ring));
    continue;
  }
  if (t.aeroway === 'apron') {
    const ring = pts.slice();
    if (ring.length > 3) ring.pop();
    if (ring.length >= 3) aprons.push(flatOf(simplify(ring, 0.8)));
    continue;
  }
  if (t.aeroway === 'runway' || t.aeroway === 'taxiway') {
    runways.push([t.aeroway === 'runway' ? 45 : 22, flatOf(pts)]);
    continue;
  }
  if (t.building || t.highway) continue;
  const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.8;
  if (closed) pts.pop();
  if (pts.length < 2) continue;
  const [mx, mz] = centroid(pts);
  const l = locate(mx, mz);
  if (l.c < 360 || l.dist > AREA_REACH_M) continue;
  if (closed && t.natural === 'water') {
    if (l.c > ALUVA_NORTH_CUTOFF_C) waters.push([Math.round(l.c), flatOf(simplify(pts, 0.8))]);
  } else if (!closed && /^(river|canal|stream|drain)$/.test(t.waterway ?? '') && !t.tunnel && l.c > ALUVA_NORTH_CUTOFF_C) {
    canals.push([Math.round(l.c), t.waterway === 'canal' || t.waterway === 'river' ? 8 : 2.6, flatOf(pts)]);
  } else if (closed) {
    // 0 park/golf/lawn, 1 pitch, 2 woods/trees, 3 scrub/grassland/farmland, 4 parking/paved
    const kind =
      /^(park|garden|golf_course)$/.test(t.leisure ?? '') ||
      /^(grass|village_green|recreation_ground|cemetery)$/.test(t.landuse ?? '') ||
      t.amenity === 'college'
        ? 0
        : /^(pitch|playground)$/.test(t.leisure ?? '')
          ? 1
          : t.natural === 'wood' || /^(forest|orchard|plant_nursery)$/.test(t.landuse ?? '')
            ? 2
            : /^(scrub|grassland|wetland)$/.test(t.natural ?? '') || /^(meadow|farmland)$/.test(t.landuse ?? '')
              ? 3
              : t.amenity === 'parking'
                ? 4
                : -1;
    if (kind >= 0) greens.push([Math.round(l.c), kind, flatOf(simplify(pts, 0.8))]);
  }
}

const out = {
  meta: {
    source: 'OpenStreetMap (c) OpenStreetMap contributors, ODbL',
    taken: raw.osm3s?.timestamp_osm_base ?? '',
    counts: {
      buildings: buildings.length,
      roads: roads.length,
      waters: waters.length,
      canals: canals.length,
      greens: greens.length,
      terminals: terminals.length,
      aprons: aprons.length,
      runways: runways.length,
    },
  },
  buildings: buildings.map((b) => [Math.round(b.c), b.h, b.look, flatOf(b.g), b.id]),
  roads,
  waters,
  canals,
  greens,
  airfield: { terminals, aprons, runways, jetBridges, solars },
};

const text = JSON.stringify(out);
writeFileSync(join(root, 'public/data/airport_corridor.json'), text);
console.log(`${(text.length / 1024).toFixed(0)} KB`, out.meta.counts, count);
