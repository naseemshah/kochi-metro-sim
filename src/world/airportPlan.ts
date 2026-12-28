// SPDX-License-Identifier: GPL-3.0-or-later
//
// Spatial plan for the Phase 3 Aluva -> Airport surroundings: maps OSM footprints, highlighted
// landmarks, roads, canals, CIAL greenery and procedural infill into a shared FootprintIndex.
import { AIRPORT_STOPS, type AirportLine } from '../sim/airportLine';
import { TrackSpline } from '../sim/spline';
import type { TrackSample } from '../types';
import { AIRPORT_SITES, type AirportSite } from './airportSites';
import { createFootprintIndex, type FootprintIndex } from './footprints';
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
  const krydEnd = line.stationC('KRYD') + 66;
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
  const buildings: AirportCorridorData['buildings'] = [];
  const footprints = createFootprintIndex();

  for (let i = 0; i < data.buildings.length; i++) {
    const b = data.buildings[i];
    if (!takenWays.has(b[4]) && !plots.some((p) => overlap(p, b[3]))) {
      buildings.push(b);
      footprints.addPolygon(b[3], 0.5);
    }
    if (i % 150 === 149) yield;
  }
  for (const b of sites) footprints.addPolygon(boxCorners(b), b.site.pad ?? 2);
  for (const r of data.roads) footprints.addPolyline(r[3], r[1] / 2);
  for (const w of data.waters) footprints.addPolygon(w[1], 0.8);
  for (const c of data.canals) footprints.addPolyline(c[2], c[1] / 2 + 0.5);
  yield;

  const krydEnd = line.stationC('KRYD') + 66;
  // Reserve viaduct, dual highway up to Kariyad, open cutting trench and station boxes
  footprints.addTrackStrip(land, 0, krydEnd, 0, 14.5);
  footprints.addTrackStrip(land, krydEnd, line.cuttingC - 10, 0, 7.5);
  footprints.addTrackStrip(land, line.cuttingC - 12, line.mouthC + 14, 0, 12.5);
  for (const st of AIRPORT_STOPS.slice(1)) {
    const c = line.stationC(st.code);
    if (st.underground) {
      // Reserve surface entrance glazed halls at ARLY and AIRP
      for (const side of [1, -1]) {
        footprints.addTrackStrip(land, c + side * 26 - 9, c + side * 26 + 9, side * 13, 6.5);
      }
    } else {
      footprints.addTrackStrip(land, c - 64, c + 64, 0, 16);
    }
  }
  for (const g of data.greens) if (g[1] === 4) footprints.addPolygon(g[2]);
  if (data.airfield) {
    for (const a of data.airfield.aprons) footprints.addPolygon(a);
    for (const [w, linePts] of data.airfield.runways) footprints.addPolyline(linePts, w / 2 + 4);
    for (const t of data.airfield.terminals) footprints.addPolygon(t.g, 2);
    for (const s of data.airfield.solars) footprints.addPolygon(s, 1);
  }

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
    // Leave Aluva town & Periyar north bank to Aluva / aluva_north
    if (z > -460 && x > -760 && x < 480) return true;
    return distToBlue(x, z) < 360 + margin;
  };

  const infill: InfillSource = {
    spline: land,
    sampleLandCover: cover,
    footprints: { ...footprints, isBlocked },
    osm: {
      buildings: buildings.map((b) => [b[0], b[1], b[2], b[3]] as const),
      roads: data.roads.map((r) => [r[0], r[1], r[2] ? 1 : 0, r[3]] as [number, number, number, number[]]),
      waters: data.waters,
      parks: data.greens.map((g) => [g[0], g[2]] as const),
    },
    heightAt: () => 0,
    profile: AIRPORT_INFILL,
    seed: 17,
  };

  return { land, footprints, buildings, sites, infill, cover, plantCover, isBlocked };
}
