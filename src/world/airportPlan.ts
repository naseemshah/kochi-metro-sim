// SPDX-License-Identifier: GPL-3.0-or-later
//
// Spatial plan for the Phase 3 Aluva -> Airport surroundings: maps OSM footprints, highlighted
// landmarks, roads, canals, CIAL greenery and procedural infill into a shared FootprintIndex.
import { AIRPORT_STOPS, type AirportLine } from '../sim/airportLine';
import { TrackSpline } from '../sim/spline';
import type { TrackSample } from '../types';
import { HIGHWAY_HALF_M, HIGHWAY_ON, ROAD_EDGE_M, airportRoadHalf, airportStationHalf, leavesHighwayC } from './airportRoad';
import { AIRPORT_SITES, type AirportSite } from './airportSites';
import { createFootprintIndex, type FootprintIndex } from './footprints';
import { planFrontageSteps, type FrontageData, type FrontagePlan } from './frontagePlan';
import type { InfillProfile, InfillSource } from './infillPlan';
import { blueDistance, boxCorners, boxOf, overlap } from './pinkPlan';
import { valueNoise } from './vegRandom';

export interface AirfieldData {
  terminals: Array<{ id: number; kind: string; h: number; g: number[] }>;
  aprons: Array<number[]>;
  runways: Array<[number, number[]]>;
  jetBridges: Array<number[]>;
  solars: Array<number[]>;
}

export interface AirportCorridorData {
  meta: { source: string; taken: string; counts: Record<string, number> };
  buildings: Array<[number, number, number, number[], number]>;
  roads: Array<[number, number, number, number[]]>;
  waters: Array<[number, number[]]>;
  canals: Array<[number, number, number[]]>;
  greens: Array<[number, number, number[]]>;
  airfield?: AirfieldData;
}

export interface AirportSiteBox {
  site: AirportSite;
  c: number;
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  mapped: boolean;
}

export interface AirportPlan {
  land: TrackSpline;
  footprints: FootprintIndex;
  buildings: AirportCorridorData['buildings'];
  sites: AirportSiteBox[];
  /** The first line of buildings, walls and plants beside the highway, as noted by eye. */
  front: FrontagePlan | null;
  infill: InfillSource;
  cover?: (x: number, z: number) => number;
  plantCover?: (x: number, z: number) => number;
  isBlocked: FootprintIndex['isBlocked'];
}

export interface AirportPlanSource {
  data: AirportCorridorData;
  line: AirportLine;
  blue: TrackSpline;
  sampleLandCover?: (x: number, z: number) => number;
  /** Notes on the first line of buildings, `public/data/airport_frontage.json`. */
  frontage?: FrontageData | null;
}

export const AIRPORT_INFILL: InfillProfile = {
  roadCentre: 0,
  roadHalf: 13.5,
  minSetback: 5.5,
  reachM: 320,
  // Keep open fields and CIAL approach zones greener rather than wall-to-wall shops
  quiet: [[8300, 11200]],
  drawnSites: [],
  city: (c) => (c < 1600 ? 0.85 : c < 6600 ? 0.72 : 0.48),
};

const COVER = [30, 60, 10, 40, 60];

export function buildAirportLandSpline(line: AirportLine): TrackSpline {
  const step = 5;
  const samples: TrackSample[] = [];
  for (let c = 0; c <= line.endC; c += step) {
    const p = line.pointAt(c);
    const a = line.pointAt(Math.max(0, c - 5));
    const b = line.pointAt(Math.min(line.endC, c + 5));
    const turn = Math.abs(a.rx * b.rz - a.rz * b.rx);
    samples.push({
      s: c,
      x: p.x,
      y: 0,
      z: p.z,
      tx: p.rz,
      ty: 0,
      tz: -p.rx,
      radius: turn > 1e-5 ? 10 / turn : 1e5,
      grade: 0,
      limitKmh: 80,
    } as TrackSample);
  }
  return new TrackSpline({ meta: { stepM: step, totalLengthM: line.endC }, samples } as ConstructorParameters<typeof TrackSpline>[0], 1e-6);
}

function inside(p: readonly number[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  }
  return hit;
}

function planAirportSites(line: AirportLine, rawBuildings: AirportCorridorData['buildings']): AirportSiteBox[] {
  const outline = new Map(rawBuildings.map((b) => [b[4], b[3]]));
  const krydEnd = leavesHighwayC(line);
  const stops = AIRPORT_STOPS.slice(1).map((st) => ({ c: line.stationC(st.code), under: Boolean(st.underground) }));

  return AIRPORT_SITES.map((site) => {
    const p = line.pointAt(Math.min(line.endC, site.c));
    const flat = site.way ? outline.get(site.way) : undefined;
    const box: AirportSiteBox = flat
      ? { site, c: site.c, ...boxOf(flat, p.x, p.z), mapped: true }
      : {
          site,
          c: site.c,
          x: p.x + p.rx * site.right,
          z: p.z + p.rz * site.right,
          w: site.size[0],
          d: site.size[1],
          yaw: Math.atan2(-Math.sign(site.right) * p.rx, -Math.sign(site.right) * p.rz) + (site.turn ?? 0),
          mapped: false,
        };
    // Pull back slightly if a site edge intrudes on highway/cutting/station clearance
    if (!box.mapped && Math.abs(site.right) < 120) {
      const clear = (): boolean => {
        const st = stops.find((s) => Math.abs(site.c - s.c) < 88);
        const need = st ? (st.under ? 18 : 17) : site.c >= line.cuttingC - 12 && site.c <= line.mouthC + 10 ? 12 : site.c < krydEnd ? 15.5 : 8;
        const corners = boxCorners(box, 2);
        for (let i = 0; i < corners.length; i += 2) {
          const lat = ((corners[i] - p.x) * p.rx + (corners[i + 1] - p.z) * p.rz) * Math.sign(site.right || 1);
          if (lat < need) return false;
        }
        return true;
      };
      for (let k = 0; k < 40 && !clear(); k++) {
        box.x += p.rx * Math.sign(site.right || 1) * 0.5;
        box.z += p.rz * Math.sign(site.right || 1) * 0.5;
      }
    }
    return box;
  });
}

export function* planAirportLineSteps(src: AirportPlanSource): Generator<void, AirportPlan> {
  const { data, line } = src;
  const land = buildAirportLandSpline(line);
  const distToBlue = blueDistance(src.blue);
  yield;

  const sites = planAirportSites(line, data.buildings);
  const takenWays = new Set<number>([
    ...AIRPORT_SITES.flatMap((s) => [s.way ?? 0, s.clearWay ?? 0]),
    ...(data.airfield?.terminals.map((t) => t.id) ?? []),
  ].filter(Boolean));
  const plots = sites.map((b) => boxCorners(b, 2));
  let buildings: AirportCorridorData['buildings'] = [];
  for (let i = 0; i < data.buildings.length; i++) {
    const b = data.buildings[i];
    if (!takenWays.has(b[4]) && !plots.some((p) => overlap(p, b[3]))) buildings.push(b);
    if (i % 150 === 149) yield;
  }

  const leavesC = leavesHighwayC(line);
  /** Everything solid but the buildings and the street: landmarks, side roads, water, open cutting, station halls, airfield, and the highway past Kariyad. */
  const reserve = (): FootprintIndex => {
    const index = createFootprintIndex();
    for (const b of sites) index.addPolygon(boxCorners(b), b.site.pad ?? 2);
    for (const r of data.roads) index.addPolyline(r[3], r[1] / 2);
    index.addPolyline(HIGHWAY_ON.flat(), HIGHWAY_HALF_M + 0.2);
    for (const w of data.waters) index.addPolygon(w[1], 0.8);
    for (const c of data.canals) index.addPolyline(c[2], c[1] / 2 + 0.5);
    index.addTrackStrip(land, leavesC, line.cuttingC - 10, 0, 7.5);
    index.addTrackStrip(land, line.cuttingC - 12, line.mouthC + 14, 0, 12.5);
    for (const st of AIRPORT_STOPS.slice(1)) {
      if (!st.underground) continue;
      const c = line.stationC(st.code);
      // Reserve surface entrance glazed halls at ARLY and AIRP
      for (const side of [1, -1]) {
        index.addTrackStrip(land, c + side * 26 - 9, c + side * 26 + 9, side * 13, 6.5);
      }
    }
    if (data.airfield) {
      for (const a of data.airfield.aprons) index.addPolygon(a);
      for (const [w, linePts] of data.airfield.runways) index.addPolyline(linePts, w / 2 + 4);
      for (const t of data.airfield.terminals) index.addPolygon(t.g, 2);
      for (const s of data.airfield.solars) index.addPolygon(s, 1);
    }
    return index;
  };
  /** Aluva town and the Periyar's north bank, left to the Blue Line's own scenery there. */
  const isTown = (x: number, z: number): boolean => z > -460 && x > -760 && x < 480;

  let front: FrontagePlan | null = null;
  if (src.frontage) {
    // Low walls and trees may stand right beside the road, so only the road and the stations themselves count here
    const obstacles = reserve();
    for (let c = 0; c < line.cuttingC; c += 20) {
      const l = airportRoadHalf(line, c + 10, -1);
      const r = airportRoadHalf(line, c + 10, 1);
      obstacles.addTrackStrip(land, c, c + 20, (r - l) / 2, (r + l) / 2 + 0.2);
      for (const side of [-1, 1] as const) {
        const half = airportStationHalf(line, c + 10, side);
        if (half) obstacles.addTrackStrip(land, c, c + 20, (side * half) / 2, half / 2);
      }
    }
    yield;
    front = yield* planFrontageSteps({
      spline: land,
      road: { centre: 0, halfAt: (c, side) => airportRoadHalf(line, c, side), path: ROAD_EDGE_M },
      data: src.frontage,
      outlines: buildings.map((b) => b[3]),
      obstacles: { ...obstacles, isBlocked: (x, z, margin) => isTown(x, z) || obstacles.isBlocked(x, z, margin) },
      stationHalfAt: (c, side) => airportStationHalf(line, c, side),
    });
    const { takesOutline } = front;
    buildings = buildings.filter((b) => !takesOutline(b[3]));
  }

  const footprints = reserve();
  for (const b of buildings) footprints.addPolygon(b[3], 0.5);
  // Reserve the viaduct and dual highway up to Kariyad, and the stations over it
  footprints.addTrackStrip(land, 0, leavesC, 0, 14.5);
  for (const st of AIRPORT_STOPS.slice(1)) {
    const c = line.stationC(st.code);
    if (!st.underground) footprints.addTrackStrip(land, c - 64, c + 64, 0, 16);
  }
  for (const g of data.greens) if (g[1] === 4) footprints.addPolygon(g[2]);
  for (const b of front?.buildings ?? []) footprints.addPolygon(b.flat, 0.5);
  for (const e of front?.edges ?? []) footprints.addPolyline(e.line, 0.25);
  for (const g of front?.grounds ?? []) footprints.addPolygon(g.quad);
  yield;

  const greenBoxes = data.greens.map((g) => {
    const xs = g[2].filter((_, i) => i % 2 === 0);
    const zs = g[2].filter((_, i) => i % 2 === 1);
    return { cls: COVER[g[1]], flat: g[2], x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  const apronBoxes = (data.airfield?.aprons ?? []).map((flat) => {
    const xs = flat.filter((_, i) => i % 2 === 0);
    const zs = flat.filter((_, i) => i % 2 === 1);
    return { flat, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });

  const base = src.sampleLandCover;
  const cover =
    base &&
    ((x: number, z: number): number => {
      for (const a of apronBoxes) {
        if (x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1 && inside(a.flat, x, z)) return 60;
      }
      for (const y of greenBoxes) {
        if (x > y.x0 && x < y.x1 && z > y.z0 && z < y.z1 && inside(y.flat, x, z)) return y.cls;
      }
      return base(x, z);
    });

  const plantCover =
    cover &&
    ((x: number, z: number): number => {
      const c = cover(x, z);
      if (c !== 50) return c;
      const v = valueNoise(x / 75, z / 75, 43);
      return v > 0.6 ? 10 : v > 0.28 ? 30 : 50;
    });

  const isBlocked = (x: number, z: number, margin: number): boolean => {
    if (footprints.isBlocked(x, z, margin)) return true;
    if (isTown(x, z)) return true;
    return distToBlue(x, z) < 360 + margin;
  };

  const infill: InfillSource = {
    spline: land,
    sampleLandCover: cover,
    footprints: { ...footprints, isBlocked },
    osm: {
      buildings: [
        ...buildings.map((b) => [b[0], b[1], b[2], b[3]] as const),
        ...(front?.buildings ?? []).map((b) => [b.s, b.h, 0, b.flat] as const),
      ],
      roads: [
        ...data.roads.map((r) => [r[0], r[1], r[2] ? 1 : 0, r[3]] as [number, number, number, number[]]),
        [Math.round(leavesC), 2 * HIGHWAY_HALF_M, 1, HIGHWAY_ON.flat()],
      ],
      waters: data.waters,
      parks: data.greens.map((g) => [g[0], g[2]] as const),
    },
    heightAt: () => 0,
    isNoted: front?.isFront,
    profile: AIRPORT_INFILL,
    seed: 17,
  };

  return { land, footprints, buildings, sites, front, infill, cover, plantCover, isBlocked };
}
