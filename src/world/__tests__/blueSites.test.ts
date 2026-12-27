// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { BLUE_FOOTPRINTS, PLANT_WALL, blueTrees, blueZones, buildBlueSites } from '../blueSites';
import { platformZone } from '../corridor';
import { buildCorridorFootprints, type CorridorFootprintSources } from '../footprints';
import { infillCorners, planInfill, type InfillSource } from '../infillPlan';
import type { RailwayData } from '../railway';
import type { Pt } from '../siteKit';
import { GIRDER_BOTTOM } from '../trackShapes';
import { CROWN_R, ChunkFrame, KINDS, planPlants, type PlacementSource, type Plant } from '../vegPlacement';
import { LONG_PIER_HALF, pierSpots } from '../viaduct';
import {
  CROSSING_M, DECK_DEPTH, DECK_HALF, DECK_TOP_Y, EDGE_H, FLYOVER_M, FLYOVER_PIERS, buildVyttilaFlyover, deckY, flyoverPath, flyoverZones,
} from '../vyttilaFlyover';

const load = <T,>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;
const spline = new TrackSpline(load<TrackData>('track_blue_line.json'));
const stations = load<StationData[]>('stations.json');
const osm = load<NonNullable<InfillSource['osm']>>('osm_corridor.json');
const railway = load<RailwayData>('railway.json');
const msBuildings = load<{ buildings: Array<[number, number, number, number, number[]]> }>('ms_buildings.json').buildings;
const meta = load<{ bounds: Record<string, number>; worldcover: { cols: number; rows: number } }>('geo_meta.json');
const wc = readFileSync('public/data/worldcover_kochi.bin');
const sampleLandCover = (x: number, z: number): number => {
  const { xMin, xMax, zMin, zMax } = meta.bounds;
  const { cols, rows } = meta.worldcover;
  const cx = Math.max(0, Math.min(cols - 1, Math.round(((x - xMin) / (xMax - xMin)) * (cols - 1))));
  const cy = Math.max(0, Math.min(rows - 1, Math.round(((z - zMin) / (zMax - zMin)) * (rows - 1))));
  return wc[cy * cols + cx];
};

// --- The line -----------------------------------------------------------------------------------------------

const line = Array.from({ length: Math.floor(spline.totalLengthM) + 1 }, (_, s) => spline.sampleAt(s));
/** Chainage and signed distance from the track, positive to the right. */
let lastS = 0;
function onLine(x: number, z: number): { s: number; r: number } {
  // The last answer is usually close to this one, and a close start lets the search skip nearly all of the line
  let best = lastS;
  let d = Math.hypot(line[best].x - x, line[best].z - z);
  for (let i = 0; i < line.length; ) {
    const q = Math.hypot(line[i].x - x, line[i].z - z);
    if (q < d) [d, best] = [q, i];
    i += Math.max(1, Math.floor((q - d) / 1.05));
  }
  lastS = best;
  const p = line[best];
  return { s: best, r: Math.sign((x - p.x) * p.rx + (z - p.z) * p.rz) * d };
}
const DECK_MID = -1.85;
/** How far trains, deck and piers, or a station, reach from the middle of the deck. */
const room = (s: number): number => (stations.some((st) => Math.abs(st.s - s) < 60) ? 18 : 5.3);

// --- Outlines ------------------------------------------------------------------------------------------------

function inside(poly: readonly Pt[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
/** Points along the edges, at most `gap` metres apart. */
function edge(poly: readonly Pt[], gap = 0.5): Pt[] {
  return poly.flatMap((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / gap);
    return Array.from({ length: n }, (_, k): Pt => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
}
/** Overlap by more than the `slack` that touching walls may share. */
const overlap = (a: readonly Pt[], b: readonly Pt[], slack = 0.3): boolean => {
  const deep = (p: readonly Pt[], q: readonly Pt[]) => edge(p).some(([x, z]) => inside(q, x, z) && awayFrom(q, x, z) > slack);
  return deep(a, b) || deep(b, a);
};
function segment(x: number, z: number, a: Pt, b: Pt): number {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
const awayFrom = (poly: readonly Pt[], x: number, z: number): number => Math.min(...poly.map((a, i) => segment(x, z, a, poly[(i + 1) % poly.length])));
const pairs = (flat: readonly number[]): Pt[] => Array.from({ length: flat.length / 2 }, (_, i): Pt => [flat[i * 2], flat[i * 2 + 1]]);

const rails = railway.lines.map((l) => pairs(l.p));
/** Metres from the middle of the nearest railway track. */
const toRail = (x: number, z: number): number =>
  Math.min(...rails.map((l) => l.slice(1).reduce((d, b, i) => Math.min(d, segment(x, z, l[i], b)), Infinity)));

/** Every fourth corner of what is drawn, in world coordinates. */
function drawn(groups: readonly THREE.Group[], visit: (v: THREE.Vector3, name: string) => void): number {
  let n = 0;
  const v = new THREE.Vector3();
  for (const g of groups) {
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        n++;
        visit(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld), g.name);
      }
    });
  }
  return n;
}

beforeAll(() => {
  // Enough of a canvas for the signs to be laid out without a browser
  const ctx: unknown = new Proxy({}, {
    get: (_, k) =>
      k === 'canvas' ? { width: 512, height: 128 } : k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop: () => {} }) : () => {},
    set: () => true,
  });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }) });
});
afterAll(() => void vi.unstubAllGlobals());

describe('places beside the Blue Line', () => {
  it('stand clear of the metro, its stations and the railway', () => {
    for (const [name, poly] of BLUE_FOOTPRINTS) {
      for (const [x, z] of edge(poly, 2)) {
        const { s, r } = onLine(x, z);
        // The road below the metro is the wider of the two outside stations
        expect(Math.abs(r - DECK_MID), `${name} at ${s}`).toBeGreaterThan(Math.max(room(s), 12.6));
        if (s < 7000) expect(toRail(x, z), `${name} at ${s}`).toBeGreaterThan(3);
      }
    }
  });

  it('do not stand in one another', () => {
    BLUE_FOOTPRINTS.forEach(([a, p], i) =>
      BLUE_FOOTPRINTS.slice(i + 1).forEach(([b, q]) => expect(overlap(p, q), `${a} and ${b}`).toBe(false))
    );
  });

  it('draw nothing in the room of the metro, signs and canopies included', () => {
    const sites = buildBlueSites(spline);
    const n = drawn(sites.groups, (v, name) => {
      const { s, r } = onLine(v.x, v.z);
      const off = Math.abs(r - DECK_MID);
      // Paint on the road lies flat between the piers
      if (v.y < 0.25) return;
      if (off < room(s)) expect.fail(`${name}: ${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)} is ${off.toFixed(1)} m from the deck's middle at ${s}`);
    });
    expect(n).toBeGreaterThan(5000);
    sites.dispose();
  });

  it('keep the traffic lights out of the lanes', () => {
    const sites = buildBlueSites(spline);
    drawn(sites.groups.filter((g) => g.name === 'panampilly-nagar'), (v) => {
      const { s, r } = onLine(v.x, v.z);
      if (s < 19800 || s > 19900 || v.y < 0.25 || v.y > 4.7) return;
      if (Math.abs(r - DECK_MID) < 10) expect.fail(`something ${v.y.toFixed(1)} m up at ${s}, ${r.toFixed(1)}`);
    });
    sites.dispose();
  });
});

describe('trees and other houses at these places', () => {
  const circles = [...blueZones(spline), ...flyoverZones()];
  const open = (extra: Partial<CorridorFootprintSources> = {}) => buildCorridorFootprints({ osm, msBuildings, spline, stations, circles, ...extra });
  const fixed = blueTrees(spline);

  it('puts no tree in a building', () => {
    const src: PlacementSource = { spline, sampleLandCover, isBlocked: open().isBlocked, seed: 1, fixed };
    const plants: Plant[] = [];
    for (const from of [2250, 5250, 5750, 6250, 6750, 8000, 19750, 20000, 22250]) {
      const job = planPlants(src, new ChunkFrame(spline, from, from + 500));
      for (let r = job.next(); ; r = job.next()) {
        if (!r.done) continue;
        plants.push(...r.value);
        break;
      }
    }
    expect(plants.length).toBeGreaterThan(300);
    for (const f of fixed) expect(plants.some((p) => Math.hypot(p.x - f.x, p.z - f.z) < 0.01), `${f.kind} at ${f.x.toFixed(0)}, ${f.z.toFixed(0)}`).toBe(true);
    for (const p of plants) {
      const kind = KINDS[p.kind];
      for (const [name, poly] of BLUE_FOOTPRINTS) {
        if (inside(poly, p.x, p.z)) expect.fail(`${kind} inside ${name}`);
        const near = awayFrom(poly, p.x, p.z);
        // A crown may brush a wall, but a trunk never stands against one
        if (near < CROWN_R[kind] * p.scale * 0.55) expect.fail(`${kind} ${near.toFixed(1)} m from ${name}`);
      }
    }
  });

  it('keeps the crowns of its own trees out of the metro', () => {
    for (const f of fixed) {
      const { s, r } = onLine(f.x, f.z);
      expect(Math.abs(r - DECK_MID) - CROWN_R[f.kind] * f.scale, `${f.kind} at ${s}`).toBeGreaterThan(5.3);
    }
  });

  it('puts no other house in a building', () => {
    const others = planInfill({ spline, sampleLandCover, footprints: open(), osm, msBuildings });
    expect(others.length).toBeGreaterThan(500);
    for (const b of others) {
      const p = pairs(infillCorners(b));
      for (const [name, poly] of BLUE_FOOTPRINTS) if (Math.hypot(p[0][0] - poly[0][0], p[0][1] - poly[0][1]) < 200) expect(overlap(p, poly), `house at ${b.s} and ${name}`).toBe(false);
      // Nor across the plant's wall and gate
      if (b.s < PLANT_WALL.from - 20 || b.s > PLANT_WALL.to + 20) continue;
      for (const [x, z] of edge(p)) {
        const l = onLine(x, z);
        if (l.s >= PLANT_WALL.from && l.s <= PLANT_WALL.to) expect(Math.abs(l.r - PLANT_WALL.r), `house at ${b.s} and the wall of the plant`).toBeGreaterThan(1);
      }
    }
  });
});

describe('Vyttila flyover', () => {
  const crossing = onLine(flyoverPath.sampleAt(CROSSING_M).x, flyoverPath.sampleAt(CROSSING_M).z).s;

  it('passes under the metro with room to spare, and over the road below', () => {
    for (let s = CROSSING_M - 30; s <= CROSSING_M + 30; s += 1) {
      for (const r of [-DECK_HALF, 0, DECK_HALF]) {
        const p = flyoverPath.sampleAt(s);
        const l = onLine(p.x + p.rx * r, p.z + p.rz * r);
        if (Math.abs(l.r - DECK_MID) < 6) expect(line[l.s].y + GIRDER_BOTTOM - deckY(s) - EDGE_H, `at ${s}`).toBeGreaterThan(0.2);
        if (Math.abs(l.r - DECK_MID) < 12.6) expect(deckY(s) - DECK_DEPTH - 0.45, `at ${s}`).toBeGreaterThan(3.7);
      }
    }
    expect(DECK_TOP_Y).toBeGreaterThan(4);
  });

  it('is crossed by no pier of the metro, and stands on none of its road', () => {
    for (const p of pierSpots(spline, stations)) {
      if (Math.abs(p.s - crossing) > 60) continue;
      const q = spline.sampleAt(p.s);
      const [x, z] = [q.x + q.rx * DECK_MID, q.z + q.rz * DECK_MID];
      let off = Infinity;
      for (let s = 0; s < FLYOVER_M; s++) off = Math.min(off, Math.hypot(flyoverPath.sampleAt(s).x - x, flyoverPath.sampleAt(s).z - z));
      expect(off, `metro pier at ${p.s}`).toBeGreaterThan(DECK_HALF + 1.2);
    }
    for (const s of FLYOVER_PIERS) {
      for (const r of [-3.2, 0, 3.2]) {
        const p = flyoverPath.sampleAt(s);
        expect(Math.abs(onLine(p.x + p.rx * r, p.z + p.rz * r).r - DECK_MID), `flyover pier at ${s}`).toBeGreaterThan(12.6 + 0.8);
      }
    }
  });

  it('draws nothing in the room of the trains, lamps and signs included', () => {
    const flyover = buildVyttilaFlyover();
    const n = drawn(flyover.groups, (v, name) => {
      const l = onLine(v.x, v.z);
      if (Math.abs(l.r - DECK_MID) < 6 && v.y > line[l.s].y + GIRDER_BOTTOM - 0.1) expect.fail(`${name} reaches ${v.y.toFixed(1)} m at ${l.s}`);
    });
    expect(n).toBeGreaterThan(2000);
    flyover.dispose();
  });

  it('stays clear of Vyttila station and of every named building', () => {
    for (let s = 0; s <= FLYOVER_M; s += 4) {
      const p = flyoverPath.sampleAt(s);
      for (const r of [-DECK_HALF, DECK_HALF]) {
        const [x, z] = [p.x + p.rx * r, p.z + p.rz * r];
        for (const [name, poly] of BLUE_FOOTPRINTS) expect(inside(poly, x, z), name).toBe(false);
        const l = onLine(x, z);
        for (const st of stations) {
          const zone = platformZone(st, spline);
          expect(l.s > zone.from - 5 && l.s < zone.to + 5 && Math.abs(l.r) < 18, st.name).toBe(false);
        }
      }
    }
  });
});

describe('piers at the Ernakulam Junction curve', () => {
  it('stand clear of the railway tracks', () => {
    for (const p of pierSpots(spline, stations)) {
      if (p.s < 19100 || p.s > 19600) continue;
      const q = spline.sampleAt(p.s);
      const c: Pt = [q.x + q.rx * DECK_MID, q.z + q.rz * DECK_MID];
      if (p.kind !== 'long') {
        // Half the width of a train is 1.65 m, and the column's radius is 0.95 m
        expect(toRail(...c), `pier at ${p.s}`).toBeGreaterThan(1.65 + 0.95 + 0.2);
        continue;
      }
      const [dx, dz] = p.along === undefined ? [q.rx, q.rz] : [Math.cos(p.along), Math.sin(p.along)];
      const half = LONG_PIER_HALF[p.along === undefined ? 0 : 1];
      for (let u = -half; u <= half; u += 0.3) {
        for (const v of [-0.9, 0.9]) expect(toRail(c[0] + dx * u - dz * v, c[1] + dz * u + dx * v), `long pier at ${p.s}`).toBeGreaterThan(1.65 + 0.2);
      }
    }
  });
});
