// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Turns an OpenStreetMap extract into `public/data/pink_corridor.json`: buildings, roads, water and
 * green areas along the Pink Line, from JLN Stadium to Infopark.
 *
 *   npx tsx scripts/build-pink-corridor.ts <overpass.json>
 *
 * The extract is the `out geom` answer of the Overpass API to QUERY below. Map data
 * © OpenStreetMap contributors, Open Database Licence (ODbL).
 *
 * The game's line was laid out from published plans and does not lie exactly over the mapped road. The
 * map is therefore eased sideways so that its main road runs under the viaduct; whatever would still
 * stand in the road or in a station is moved out a little, or left out.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PINK_CENTRE, PINK_END_C, PINK_STOPS } from '../src/sim/pinkLine';
import { PINK_ROAD, isPinkLand, roadClearance } from '../src/world/pinkRoad';
import { type Fate, type MainRoad, pointsCut, runsToMain } from './road-ends';

export const QUERY = `[out:json][timeout:120][bbox:9.990,76.303,10.020,76.372];
(way["building"];relation["building"];way["highway"];way["natural"="water"];relation["natural"="water"];
way["waterway"];way["leisure"~"^(park|pitch|garden|playground|sports_centre|stadium|golf_course|swimming_pool)$"];
way["landuse"];way["natural"~"^(wood|scrub|grassland|wetland)$"];
way["amenity"~"^(parking|fuel|school|college|university|hospital|prison)$"];way["man_made"];);out geom;`;

const BUILDING_REACH_M = 430;
const ROAD_REACH_M = 440;
const AREA_REACH_M = 440;

type P = [number, number];
interface El {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lon: number; lat: number }>;
  members?: Array<{ role: string; geometry?: Array<{ lon: number; lat: number }> }>;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { elements: El[]; osm3s?: { timestamp_osm_base?: string } };
const readData = (name: string) => JSON.parse(readFileSync(join(root, 'public/data', name), 'utf8'));

const EARTH_M = 6371000;
const RAD = Math.PI / 180;
const proj = (p: { lon: number; lat: number }): P => [
  (p.lon - 76.3493897) * RAD * EARTH_M * Math.cos(10.1102298 * RAD),
  -(p.lat - 10.1102298) * RAD * EARTH_M,
];

const line = PINK_CENTRE.slice(150, 150 + PINK_END_C + 1);
const lineAt = (c: number) => line[Math.max(0, Math.min(line.length - 1, Math.round(c)))];
/** Nearest point of the centreline: chainage, distance, and metres to the right. */
function locate(x: number, z: number): { c: number; dist: number; lat: number } {
  let best = Infinity;
  let bc = 0;
  for (let c = 0; c < line.length; c += 10) {
    const d = (line[c].x - x) ** 2 + (line[c].z - z) ** 2;
    if (d < best) [best, bc] = [d, c];
  }
  for (let c = Math.max(0, bc - 10); c <= Math.min(line.length - 1, bc + 10); c++) {
    const d = (line[c].x - x) ** 2 + (line[c].z - z) ** 2;
    if (d < best) [best, bc] = [d, c];
  }
  const p = line[bc];
  return { c: bc, dist: Math.sqrt(best), lat: (x - p.x) * p.rx + (z - p.z) * p.rz };
}

// --- Easing the map onto the line ------------------------------------------------------------------

const MAIN = /Banerji|Old NH 47|Civil Line|Palarivattom - Kakkanad|Collectorate|Seaport|InfoPark Express/i;
const isMain = (e: El, c: number): boolean => {
  const hw = e.tags?.highway ?? '';
  const name = e.tags?.name ?? '';
  if (/Express/i.test(name)) return hw === 'residential' || hw === 'construction';
  if (!/^(trunk|primary|secondary|construction)$/.test(hw)) return false;
  return MAIN.test(name) || (hw === 'primary' && !name && c > 2600 && c < 4700);
};

const ways = raw.elements.filter((e) => e.tags?.highway && e.geometry);
const wayPts = new Map(ways.map((e) => [e, e.geometry!.map(proj)]));

/** Sideways distance from the line to the middle of the mapped main road, every 10 m. */
function roadOffsets(): Float64Array {
  const found: Array<number | null> = [];
  for (let c = 0; c <= PINK_END_C; c += 10) {
    const p = lineAt(c);
    const hits: number[] = [];
    for (const [e, g] of wayPts) {
      if (!isMain(e, c)) continue;
      for (let i = 0; i + 1 < g.length; i++) {
        const [ax, az, bx, bz] = [g[i][0] - p.x, g[i][1] - p.z, g[i + 1][0] - p.x, g[i + 1][1] - p.z];
        const [ta, la] = [ax * p.rz - az * p.rx, ax * p.rx + az * p.rz];
        const [tb, lb] = [bx * p.rz - bz * p.rx, bx * p.rx + bz * p.rz];
        if (ta > 0 === tb > 0) continue;
        if (Math.abs(tb - ta) < 0.88 * Math.hypot(tb - ta, lb - la)) continue;
        const lat = la + ((lb - la) * ta) / (ta - tb);
        if (Math.abs(lat) < (c > 9400 && c < 10050 ? 105 : 42)) hits.push(lat);
      }
    }
    hits.sort((a, b) => a - b);
    found.push(hits.length ? (hits[0] + hits[hits.length - 1]) / 2 : null);
  }
  // Median over 90 m, then a smooth curve, so a side road or a gap does not pull the map about
  const median = found.map((_, i) => {
    const w = found.slice(Math.max(0, i - 4), i + 5).filter((v): v is number => v !== null).sort((a, b) => a - b);
    return w.length ? w[w.length >> 1] : null;
  });
  const out = new Float64Array(found.length);
  for (let i = 0; i < out.length; i++) {
    let [sum, w] = [0, 0];
    median.forEach((v, j) => {
      if (v === null || Math.abs(j - i) > 60) return;
      const k = Math.exp(-(((j - i) / 5) ** 2) / 2) + 1e-9;
      sum += v * k;
      w += k;
    });
    out[i] = w ? sum / w : 0;
  }
  return out;
}

const offsets = roadOffsets();
function ease(x: number, z: number): P {
  let [w, dx, dz, near] = [0, 0, 0, Infinity];
  for (let i = 0; i < offsets.length; i++) {
    const p = lineAt(i * 10);
    const q = (p.x - x) ** 2 + (p.z - z) ** 2;
    near = Math.min(near, q);
    const k = 1 / (q + 200) ** 2;
    w += k;
    dx += k * offsets[i] * p.rx;
    dz += k * offsets[i] * p.rz;
  }
  const t = Math.max(0, Math.min(1, (Math.sqrt(near) - 150) / 320));
  const f = (1 - t * t * (3 - 2 * t)) / w;
  return [x - dx * f, z - dz * f];
}

// --- Buildings -------------------------------------------------------------------------------------

const blueTrack = (readData('track_blue_line.json').samples as Array<{ x: number; z: number }>).filter((_, i) => i % 4 === 0);
const toBlue = (x: number, z: number): number => {
  let d = Infinity;
  for (const s of blueTrack) d = Math.min(d, (s.x - x) ** 2 + (s.z - z) ** 2);
  return Math.sqrt(d);
};
const centroid = (g: P[]): P => [g.reduce((a, q) => a + q[0], 0) / g.length, g.reduce((a, q) => a + q[1], 0) / g.length];
function heightOf(tags: Record<string, string>, id: number, area: number): number {
  const h = parseFloat(tags.height ?? '');
  if (h > 2) return Math.min(120, Math.max(3.5, h));
  const lv = parseFloat(tags['building:levels'] ?? '');
  if (lv > 0) return Math.min(120, Math.max(3.8, lv * 3.3));
  const r = ((id * 2654435761) % 4294967296) / 4294967296;
  const t = tags.building;
  if (t === 'apartments') return 24 + r * 22;
  if (/^(commercial|office|hotel|hospital|mall)$/.test(t)) return 11 + r * 9;
  if (/^(industrial|warehouse|shed|roof|garage|hut)$/.test(t)) return t === 'industrial' || t === 'warehouse' ? 8 + r * 3 : 3.6;
  if (/^(house|residential|detached|semidetached_house)$/.test(t)) return 4.2 + Math.round(r) * 3.2;
  // Untagged: large outlines are blocks and shops, small ones houses of one or two floors
  if (area > 600) return 9 + r * 9;
  if (area > 260) return 7 + r * 6;
  return area < 60 ? 3.6 : r < 0.42 ? 4.2 : 7.4;
}
const areaOf = (g: P[]): number => {
  let a = 0;
  g.forEach((p, i) => (a += p[0] * g[(i + 1) % g.length][1] - g[(i + 1) % g.length][0] * p[1]));
  return a / 2;
};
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

/** How far a footprint reaches into the space kept for the road and the stations, and to which side it lies. */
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
      if (l.dist > 40) continue;
      const by = roadClearance(l.c, side) - l.lat * side;
      if (by > worst.by) worst = { by, c: l.c, side };
    }
  });
  return worst;
}

interface Building {
  id: number;
  c: number;
  h: number;
  look: number;
  g: P[];
  area: number;
  name?: string;
}
const kept: Building[] = [];
const count = { buildings: 0, blue: 0, moved: 0, dropped: 0, overlapping: 0 };
for (const e of raw.elements) {
  if (!e.tags?.building || e.tags.building === 'no' || e.tags.construction) continue;
  const ring = (e.geometry ?? e.members?.filter((m) => m.role === 'outer' && m.geometry).sort((a, b) => b.geometry!.length - a.geometry!.length)[0]?.geometry)?.map(proj);
  if (!ring || ring.length < 4) continue;
  ring.pop();
  const [mx, mz] = centroid(ring);
  let at = locate(mx, mz);
  if (at.dist > BUILDING_REACH_M + 60) continue;
  const [ex, ez] = ease(mx, mz);
  let g = simplify(ring.map(([x, z]): P => [x + ex - mx, z + ez - mz]), 0.25);
  const area = Math.abs(areaOf(g));
  if (area < 14) continue;
  at = locate(ex, ez);
  if (at.dist > BUILDING_REACH_M || at.c <= 0 || at.c >= PINK_END_C) continue;
  let hit = intrusion(g);
  if (hit.by > 0) {
    for (let tries = 0; hit.by > 0 && tries < 4; tries++) {
      const p = lineAt(hit.c);
      const by = (hit.by + 0.15) * hit.side;
      g = g.map(([x, z]): P => [x + p.rx * by, z + p.rz * by]);
      hit = intrusion(g);
    }
    const [nx, nz] = centroid(g);
    if (hit.by > 0 || Math.hypot(nx - ex, nz - ez) > 9.5) {
      count.dropped++;
      continue;
    }
    count.moved++;
  }
  // Houses beside the Blue Line are its own, and stand on its level
  if (g.some(([x, z]) => !isPinkLand(x, z, toBlue(x, z), 3))) {
    count.blue++;
    continue;
  }
  if (areaOf(g) < 0) g.reverse();
  const t = e.tags.building;
  const look = /^(commercial|retail|office|mall|hotel)$/.test(t) ? 3 : t === 'apartments' ? 1 : e.id % 5 === 0 ? 2 : e.id % 3 === 0 ? 4 : 0;
  kept.push({ id: e.id, c: at.c, h: Math.round(heightOf(e.tags, e.id, area) * 10) / 10, look, g, area, name: e.tags.name });
}

// A building pushed back from the road can end up inside its neighbour: the smaller of the two goes
const inside = (g: P[], x: number, z: number): boolean => {
  let r = false;
  for (let i = 0, j = g.length - 1; i < g.length; j = i++) if (g[i][1] > z !== g[j][1] > z && x < ((g[j][0] - g[i][0]) * (z - g[i][1])) / (g[j][1] - g[i][1]) + g[i][0]) r = !r;
  return r;
};
kept.sort((a, b) => b.area - a.area);
const buildings: Building[] = [];
for (const b of kept) {
  const [x, z] = centroid(b.g);
  const clash = buildings.some((o) => {
    if (Math.abs(o.g[0][0] - x) > 160 || Math.abs(o.g[0][1] - z) > 160) return false;
    return inside(o.g, x, z) || b.g.filter((p) => inside(o.g, p[0], p[1])).length >= Math.max(2, b.g.length / 2);
  });
  if (clash) count.overlapping++;
  else buildings.push(b);
}
buildings.sort((a, b) => a.c - b.c);
count.buildings = buildings.length;

// --- Roads -----------------------------------------------------------------------------------------

const WIDTH: Record<string, number> = {
  trunk: 9, primary: 9, secondary: 8.5, tertiary: 7, unclassified: 5.2, residential: 4.8, living_street: 4.2, service: 3.6,
  trunk_link: 6, primary_link: 6, secondary_link: 6,
};
const roads: Array<[number, number, number, number[]]> = [];
const laid: Array<{ hw: string; line: P[]; fate: Fate[] }> = [];
for (const [e, pts] of wayPts) {
  const hw = e.tags!.highway;
  // Bridges over the main road are built by hand; so is the main road itself
  if (!WIDTH[hw] || (e.tags!.tunnel && e.tags!.tunnel !== 'building_passage') || (e.tags!.bridge && hw === 'trunk')) continue;
  const g: P[] = [];
  pts.forEach((p, i) => {
    const q = pts[i + 1];
    if (!q) return void g.push(ease(p[0], p[1]));
    // Straight parts keep a vertex every 10 m, for the ground they lie on is not flat
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 10));
    for (let k = 0; k < n; k++) g.push(ease(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n));
  });
  const fate = g.map((p, i): Fate => {
    const q = g[i + 1] ?? g[i - 1];
    const l = locate(p[0], p[1]);
    const t = lineAt(l.c);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const along = Math.abs((q[0] - p[0]) * t.rz - (q[1] - p[1]) * t.rx) / len;
    if (l.dist > ROAD_REACH_M || l.c <= 0 || !isPinkLand(p[0], p[1], toBlue(p[0], p[1]))) return 'out';
    const underMain = l.c > PINK_ROAD.from && l.c < PINK_ROAD.to && l.dist < (isMain(e, l.c) || /^(trunk|primary|secondary)/.test(hw) ? 40 : 14) && along > 0.75;
    return underMain ? 'main' : 'keep';
  });
  laid.push({ hw, line: g, fate });
}
const pinkRoad: MainRoad = {
  half: PINK_ROAD.half,
  locate,
  at: (c, right) => {
    const p = lineAt(c);
    return [p.x + p.rx * right, p.z + p.rz * right];
  },
};
const cut = pointsCut(laid);
for (const { hw, line: g, fate } of laid) {
  for (const run of runsToMain(g, fate, WIDTH[hw], cut, pinkRoad)) {
    const mid = run[run.length >> 1];
    roads.push([locate(mid[0], mid[1]).c, WIDTH[hw], /trunk|primary|secondary/.test(hw) ? 2 : /tertiary/.test(hw) ? 1 : 0, flatOf(run)]);
  }
}
roads.sort((a, b) => a[0] - b[0]);

// --- Water and green areas -------------------------------------------------------------------------

const waters: Array<[number, number[]]> = [];
const canals: Array<[number, number, number[]]> = [];
const greens: Array<[number, number, number[]]> = [];
for (const e of raw.elements) {
  const t = e.tags ?? {};
  const pts = (e.geometry ?? e.members?.find((m) => m.role === 'outer' && m.geometry)?.geometry)?.map(proj);
  if (!pts || t.building || t.highway) continue;
  const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.5;
  const eased = pts.map(([x, z]) => ease(x, z));
  if (closed) eased.pop();
  const [mx, mz] = centroid(eased);
  const l = locate(mx, mz);
  if (Math.min(l.dist, ...eased.map((p) => locate(p[0], p[1]).dist)) > AREA_REACH_M || !isPinkLand(mx, mz, toBlue(mx, mz), 20)) continue;
  if (closed && t.natural === 'water') waters.push([l.c, flatOf(simplify(eased, 0.8))]);
  else if (!closed && /^(river|canal|stream|drain)$/.test(t.waterway ?? '') && !t.tunnel) {
    canals.push([l.c, t.waterway === 'canal' || t.waterway === 'river' ? 9 : 2.4, flatOf(eased)]);
  } else if (closed) {
    // 0 park or lawn, 1 bare pitch, 2 trees, 3 wet or rough grass, 4 paved yard
    const kind = /^(park|garden|golf_course)$/.test(t.leisure ?? '') || /^(grass|village_green|recreation_ground|cemetery)$/.test(t.landuse ?? '') ? 0
      : /^(pitch|playground)$/.test(t.leisure ?? '') ? 1
      : t.natural === 'wood' || /^(forest|orchard|plant_nursery)$/.test(t.landuse ?? '') ? 2
      : /^(scrub|grassland|wetland)$/.test(t.natural ?? '') || /^(meadow|farmland)$/.test(t.landuse ?? '') ? 3
      : t.amenity === 'parking' ? 4 : -1;
    if (kind >= 0) greens.push([l.c, kind, flatOf(simplify(eased, 0.6))]);
  }
}

/** Middle of the two carriageways of NH 66 where they pass over the road at Palarivattom. */
function flyover(): number[] {
  const lanes = [896039579, 896039580].map((id) => wayPts.get(ways.find((e) => e.id === id)!)!);
  const near = (g: P[], x: number, z: number): P => {
    let best: P = g[0];
    let d = Infinity;
    for (let i = 0; i + 1 < g.length; i++) {
      const [dx, dz] = [g[i + 1][0] - g[i][0], g[i + 1][1] - g[i][1]];
      const t = Math.max(0, Math.min(1, ((x - g[i][0]) * dx + (z - g[i][1]) * dz) / (dx * dx + dz * dz)));
      const q: P = [g[i][0] + dx * t, g[i][1] + dz * t];
      if (Math.hypot(q[0] - x, q[1] - z) < d) [best, d] = [q, Math.hypot(q[0] - x, q[1] - z)];
    }
    return best;
  };
  const [a, b] = lanes;
  return flatOf(a.map(([x, z]) => {
    const q = near(b, x, z);
    return ease((x + q[0]) / 2, (z + q[1]) / 2);
  }));
}

const out = {
  meta: {
    source: 'OpenStreetMap (© OpenStreetMap contributors, ODbL), eased onto the game’s line',
    taken: raw.osm3s?.timestamp_osm_base ?? '',
    counts: { buildings: buildings.length, roads: roads.length, waters: waters.length, canals: canals.length, greens: greens.length },
  },
  buildings: buildings.map((b) => [Math.round(b.c), b.h, b.look, flatOf(b.g), b.id]),
  roads,
  waters,
  canals,
  greens,
  flyover: flyover(),
};
const text = JSON.stringify(out);
writeFileSync(join(root, 'public/data/pink_corridor.json'), text);
console.log(`${(text.length / 1024).toFixed(0)} KB`, out.meta.counts, count);
for (let c = 0; c <= PINK_END_C; c += 500) console.log(c, 'road offset', offsets[c / 10].toFixed(1));
console.log(PINK_STOPS.map((s) => `${s.code} ${s.c}`).join('  '));
