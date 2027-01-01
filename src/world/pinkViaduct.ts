// SPDX-License-Identifier: GPL-3.0-or-later
//
// Viaduct of the pink line: each track lies in its own concrete U-girder, two side by side on single
// round piers about every 25 m. Near JLN Stadium the two part company: one joins the Blue Line on its
// outer side and stays low, the other leaves it and climbs over both Blue Line tracks on portal frames.
import * as THREE from 'three';
import {
  INFOPARK_CROSSOVER,
  PINK_END_C,
  PINK_PAIRED_C,
  PINK_TRACK_CENTRE_M,
  pinkGroundAt,
  type PinkLine,
} from '../sim/pinkLine';
import type { TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { platformZone } from './corridor';
import { grimeMap } from './grime';
import { addPierColumn, addPierPart } from './pierLook';
import { WALL_RUN_M } from './rainStains';
import { GeoBatch, at, disposeGroup, frameAt, type PathLike, type Profile } from './geoKit';
import { buildLineSigns, type BoardMount, type LineSigns } from './lineSigns';
import {
  BRACKET_SPACING_M,
  CABLE_UPS,
  CLIP_SPACING_M,
  HALF_GAUGE,
  THIRD_RAIL_M,
  bracketGeometry,
  clipGeometry,
  columnGeometry,
  contactRail,
  plinthAt,
  railTop,
  railWeb,
  thirdCover,
  tube,
  type TrackMaterials,
} from './trackShapes';
import { BLADE_M, buildSwitchPoints } from './switchPoints';
import { addCrossoverRails, stepsOutside } from './viaduct';
import { addWallCables, chainageBeside, type WallOpening } from './wallCables';
import { BED_TILE_M, buildTrackKit, type DeckShape } from './trackKit';
import { cutViaductForTracks, cutViaductForTracksSteps, type Line } from './yardGeometry';
import { WALL_RESTART_M, WALL_TAKEOVER_M } from './yardSpur';
import { TrackProximityIndex, emitMergedMetroTrack, nearAnyRail } from './trackMerge';

export interface PinkViaduct {
  group: THREE.Group;
  signs: LineSigns;
  /** Where buildings, trees and street furniture must keep away. */
  exclusionZones: Array<{ x: number; z: number; r: number }>;
  isNear: (x: number, z: number, margin: number) => boolean;
  /** The stretches of the Blue Line's edge walls that make way for the two tracks. */
  wallOpenings: WallOpening[];
  /** Opens the Blue Line's edge walls where the two pink tracks leave its deck. */
  openViaduct: (piece: THREE.Object3D, fromS: number, toS: number) => void;
  openViaductSteps: (piece: THREE.Object3D, fromS: number, toS: number) => Generator<void, void>;
  /** `c` is the chainage of the viewpoint; far below zero when the train is nowhere near. */
  update: (c: number, budget?: number) => void;
  /** Points of the Infopark-bound track at JLN Stadium: 0 set for Aluva, 1 for Infopark. */
  setPoints: (position: number) => void;
  /** Whether the small things on the deck are drawn: walkways, cables, conduits, gates. */
  setKit: (on: boolean) => void;
  dispose: () => void;
}

const FLOOR = -0.42;
const SOFFIT = -0.75;
/** Track centre to the outer face of its girder, and to the inner face of its outer web. */
const OUTER_M = 2.9;
const WEB_IN_M = 2.35;
/** How wide the inner web is at its foot. */
const WEB_FOOT_M = 0.24;
/** The picture of a deck is this wide, as on the Blue Line, and lies a hair above the concrete. */
const BED_W_M = 8.48;
const UNDER_BED = FLOOR - 0.015;
/** Top of the outer web, with the handrail on it: how far out, and how high its two rails are. */
const WEB_TOP = 0.95;
const HANDRAIL_M = 2.6;
export const PINK_HANDRAIL_UPS = [1.35, 1.75];
/** Speed boards stand in line with the handrail, with the disc above it. */
export const ON_GIRDER: BoardMount = { lateralM: PINK_TRACK_CENTRE_M / 2 + HANDRAIL_M, upM: 2.25, footM: WEB_TOP };
/** Outer face of the Blue Line's edge wall and edge of its slab, from the middle of its deck. */
const BLUE_WALL_M = 4.62;
const BLUE_WALL_IN_M = 4.24;
const BLUE_SLAB_M = 4.35;
/** Columns beside the Blue Line stand past the edge of the road below it. */
const ROAD_EDGE_M = 13.5;
/** The far leg of the frame over it stands closer in, between the footpath and the low track. */
const FRAME_LEG_M = -12.3;
const CHUNK_M = 250;
const NEAR_M = 480;
const FAR_M = 3600;
const DETAIL_M = 140;
const PIER_M = 25;

/** U-shaped girder around one track; `inner` is how far it reaches towards the other track. */
const trough = (inner: number, side: 1 | -1, floor = FLOOR): Profile => {
  const p: Profile = [
    [-inner, 0.95], [-inner + 0.22, 0.95], [-inner + WEB_FOOT_M, floor], [WEB_IN_M, floor], [WEB_IN_M + 0.05, 0.68], [2.24, 0.78],
    [2.24, 0.95], [OUTER_M, 0.95], [OUTER_M, 0.78], [2.72, 0.66], [2.72, -0.3], [2.4, SOFFIT], [-inner, SOFFIT],
  ];
  return side === 1 ? p : p.map(([r, u]) => [-r, u] as [number, number]).reverse();
};
/** While the track is still beside the Blue Line's deck there is no inner web, only the slab between. */
const halfTrough = (inner: number, side: 1 | -1, floor = FLOOR): Profile => {
  const p: Profile = [
    [-inner, floor], [WEB_IN_M, floor], [WEB_IN_M + 0.05, 0.68], [2.24, 0.78], [2.24, 0.95], [OUTER_M, 0.95], [OUTER_M, 0.78],
    [2.72, 0.66], [2.72, -0.3], [2.4, SOFFIT], [-inner, SOFFIT],
  ];
  return side === 1 ? p : p.map(([r, u]) => [-r, u] as [number, number]).reverse();
};

/** Piers of the track over the flyover while it is on its own. */
export const PINK_OVER_PIERS = [184, 208, 232, 256, 280, 304, 328, 352, 376, 400, 422, 444, 490, 512, 531, 551, 575];

/**
 * How a pink track that is `lat` metres from the middle of the Blue Line's deck is carried: its columns
 * and the ends of their beam, measured the same way. The road below keeps all its lanes, so columns stand
 * past its kerbs only; the median belongs to the Blue Line's own piers. `low` is the track that stays
 * beside the Blue Line, for trains to JLN Stadium.
 */
export function columnsBesideBlue(lat: number, low: boolean): { columns: number[]; from: number; to: number } {
  // A frame over the road where the Blue Line passes underneath
  if (!low && Math.abs(lat) <= 5.4) return { columns: [ROAD_EDGE_M, FRAME_LEG_M], from: FRAME_LEG_M - 1.1, to: ROAD_EDGE_M + 1.1 };
  // Else one column, its crosshead reaching back under the girder
  const [near, far] = [Math.abs(lat) - 2.6, ROAD_EDGE_M + 1.2];
  return lat > 0 ? { columns: [ROAD_EDGE_M], from: near, to: far } : { columns: [-ROAD_EDGE_M], from: -far, to: -near };
}

export function buildPinkViaduct(pink: PinkLine, blue: TrackSpline, stations: StationData[], mats: TrackMaterials): PinkViaduct {
  const group = new THREE.Group();
  group.name = 'pink-viaduct';
  const { axis, out: over } = pink;
  const toeC = axis.cAt(axis.sAt(0)) + (axis.blueS(axis.sAt(0)) - pink.toeS);

  // Both tracks are followed by chainage, looking towards Infopark: the low one that trains to JLN Stadium
  // take, and the one over the flyover for trains to Infopark
  const O: PathLike = { sampleAt: (c) => axis.spline.sampleAt(axis.sAt(c)) };
  const B: PathLike = {
    sampleAt: (c) => {
      if (c >= PINK_PAIRED_C) {
        const p = axis.spline.sampleAt(axis.sAt(c));
        return { ...p, x: p.x - p.rx * PINK_TRACK_CENTRE_M, z: p.z - p.rz * PINK_TRACK_CENTRE_M };
      }
      return over.spline.sampleAt(over.sAt(c));
    },
  };
  const M: PathLike = {
    sampleAt: (c) => {
      const p = O.sampleAt(c);
      return { ...p, x: p.x - (p.rx * PINK_TRACK_CENTRE_M) / 2, z: p.z - (p.rz * PINK_TRACK_CENTRE_M) / 2 };
    },
  };

  // --- Beside the Blue Line --------------------------------------------------------------------
  const deckPts: Array<{ x: number; z: number; y: number; rx: number; rz: number; s: number }> = [];
  for (let s = pink.toeS + 40; s > pink.toeS - 640; s -= 2) {
    const p = blue.sampleAt(s);
    const off = -blue.getTrackCentreAt(s) / 2;
    deckPts.push({ x: p.x + p.rx * off, z: p.z + p.rz * off, y: p.y, rx: p.rx, rz: p.rz, s });
  }
  /** Position across the Blue Line's deck: distance from its middle, positive to the north-west. */
  const acrossBlue = (x: number, z: number): { lat: number; near: (typeof deckPts)[number] } => {
    let near = deckPts[0];
    let best = Infinity;
    for (const d of deckPts) {
      const d2 = (d.x - x) ** 2 + (d.z - z) ** 2;
      if (d2 < best) {
        best = d2;
        near = d;
      }
    }
    return { lat: (x - near.x) * near.rx + (z - near.z) * near.rz, near };
  };
  const table = (path: PathLike, side: 1 | -1): number[] =>
    Array.from({ length: PINK_PAIRED_C + 1 }, (_, c) => {
      const p = path.sampleAt(c);
      // Clear of the Blue Line once the pink rails are high enough to pass over its trains
      const a = acrossBlue(p.x, p.z);
      return p.y - a.near.y > 5.2 ? Infinity : -side * a.lat;
    });
  const latO = table(O, 1);
  const latB = table(B, -1);
  const gap = Array.from({ length: PINK_PAIRED_C + 1 }, (_, c) => {
    const p = O.sampleAt(c);
    let best = Infinity;
    for (let k = Math.max(0, c - 60); k <= Math.min(PINK_PAIRED_C, c + 60); k += 2) {
      const q = B.sampleAt(k);
      best = Math.min(best, Math.hypot(q.x - p.x, q.z - p.z));
    }
    return best;
  });
  const read = (t: number[], c: number): number => {
    const i = Math.max(0, Math.min(t.length - 2, Math.floor(c)));
    const [a, b] = [t[i], t[i + 1]];
    return Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * (c - i) : Infinity;
  };
  const lat = (side: 1 | -1, c: number): number => (c > PINK_PAIRED_C ? Infinity : read(side === 1 ? latO : latB, c));
  /** Has the girder its own inner web here? */
  const ownWeb = (side: 1 | -1, c: number): boolean => lat(side, c) - BLUE_WALL_M > 2.15;
  const innerAt = (side: 1 | -1, c: number): number => {
    const half = c >= PINK_PAIRED_C ? PINK_TRACK_CENTRE_M / 2 : read(gap, c) / 2;
    return Math.max(2.05, Math.min(OUTER_M - 0.3, half, lat(side, c) - BLUE_WALL_M - 0.06));
  };

  const near0 = (c: number, z: { from: number; to: number }): boolean => c > z.from && c < z.to;
  const zones = stations.map((st) => {
    const z = platformZone(st, axis.spline);
    return { from: axis.cAt(z.from), to: axis.cAt(z.to) };
  });

  const steps = (from: number, to: number, max: number): number[] => {
    const cs = [from];
    let c = from;
    while (c < to - 0.01) {
      const r = axis.spline.sampleAt(axis.sAt(c)).radius;
      c = Math.min(to, c + (c < PINK_PAIRED_C ? Math.min(max, 5) : Math.min(max, r < 260 ? 4 : r < 900 ? 6 : max)));
      cs.push(c);
    }
    return cs;
  };

  const girderFrom = (side: 1 | -1): number => {
    for (let c = Math.ceil(toeC); c < PINK_PAIRED_C; c++) if (lat(side, c) > WALL_TAKEOVER_M) return c;
    return toeC;
  };
  const start = { 1: girderFrom(1), [-1]: girderFrom(-1) } as Record<1 | -1, number>;
  const webFrom = { 1: 0, [-1]: 0 } as Record<1 | -1, number>;
  for (const side of [1, -1] as const) {
    let c = start[side];
    while (!ownWeb(side, c)) c++;
    webFrom[side] = c;
  }

  // The Blue Line's cables carry on along the girders, which hold them a little lower and further out
  const CABLE_JOIN_M = 6;
  const PINK_CABLE_UPS = [0.05, 0.2, 0.35];
  const joinT = (side: 1 | -1, c: number): number => {
    const t = Math.max(0, Math.min(1, (c - start[side]) / CABLE_JOIN_M));
    return t * t * (3 - 2 * t);
  };
  const cableWall = (side: 1 | -1, c: number): number => {
    const t = joinT(side, c);
    return t < 1 ? (BLUE_WALL_IN_M - lat(side, c)) * (1 - t) + WEB_IN_M * t : WEB_IN_M;
  };
  const cableUps = (side: 1 | -1, c: number): number[] => {
    const t = joinT(side, c);
    return PINK_CABLE_UPS.map((u, k) => CABLE_UPS[k] * (1 - t) + u * t);
  };

  const X = INFOPARK_CROSSOVER;

  function addGirders(b: GeoBatch, from: number, to: number, max: number, bed = false): void {
    const crossZone = { from: X.from - 2, to: X.to + 2 };
    const floor = bed ? UNDER_BED : FLOOR;
    /** The stained top of the deck, from the foot of one web to the other. */
    const addBed = (path: PathLike, side: 1 | -1, run: number[], inner: (c: number) => number): void => {
      if (!bed) return;
      b.ribbon('bed', path, run, (c) => (side === 1 ? [[-inner(c), FLOOR], [WEB_IN_M, FLOOR]] : [[-WEB_IN_M, FLOOR], [inner(c), FLOOR]]), {
        uv: [1 / BED_W_M, 1 / BED_TILE_M],
        // Both start at the outer web, where the picture has its algae
        u0: side === 1 ? (c) => 1 - (WEB_IN_M + inner(c)) / BED_W_M : 0,
      });
    };
    for (const side of [1, -1] as const) {
      const path = side === 1 ? O : B;
      const [f, w] = [Math.max(from, start[side]), webFrom[side]];
      if (f < Math.min(to, w)) {
        // From the edge of the Blue Line's slab
        const inner = (c: number): number => Math.max(-1.5, Math.abs(lat(side, c)) - BLUE_SLAB_M);
        const run = steps(f, Math.min(to, w), max);
        b.ribbon('concrete', path, run, (c) => halfTrough(inner(c), side, floor), { closed: true, caps: true, rainRunM: WALL_RUN_M });
        addBed(path, side, run, inner);
      }
      const wStart = Math.max(f, w);
      if (to > wStart) {
        const allSteps = steps(wStart, to, max);
        for (const run of stepsOutside(allSteps, crossZone)) {
          b.ribbon('concrete', path, run, (c) => trough(innerAt(side, c), side, floor), { closed: true, caps: true, rainRunM: WALL_RUN_M });
          addBed(path, side, run, (c) => innerAt(side, c) - WEB_FOOT_M);
        }
        // Open the central inner web wall across the Infopark crossover so tracks cross unobstructed
        const cx0 = Math.max(wStart, crossZone.from);
        const cx1 = Math.min(to, crossZone.to);
        if (cx1 > cx0) {
          b.ribbon('concrete', path, steps(cx0, cx1, max), (c) => halfTrough(innerAt(side, c), side, floor), { closed: true, caps: true, rainRunM: WALL_RUN_M });
          addBed(path, side, steps(cx0, cx1, max), (c) => innerAt(side, c));
        }
      }
    }
  }

  // --- Piers ---------------------------------------------------------------------------------------
  const column = columnGeometry();
  const columnFar = columnGeometry(8);
  const headShape = new THREE.Shape();
  for (const [i, [x, y]] of ([[-3.9, 0], [3.9, 0], [3.9, -0.55], [1.2, -1.7], [-1.2, -1.7], [-3.9, -0.55]] as const).entries()) {
    if (i === 0) headShape.moveTo(x, y);
    else headShape.lineTo(x, y);
  }
  const head = new THREE.ExtrudeGeometry(headShape, { depth: 2.0, bevelEnabled: false }).translate(0, 0, -1);

  /** `side` is the track that it carries, if only one. */
  type Pier = { c: number; side?: 1 | -1; build: (b: GeoBatch, far: boolean) => void };
  const piers: Pier[] = [];
  const feet: Array<{ x: number; z: number }> = [];
  /** Round column from the street up to `top`, `m` being a level frame at any height. */
  const addColumn = (b: GeoBatch, m: THREE.Matrix4, top: number, ground: number, far: boolean): void => {
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    const foot = m.clone().setPosition(p.x, ground, p.z);
    // The ground slopes, so the column starts a little below street level
    const h = top - ground + 1.2;
    addPierColumn(b, far ? columnFar : column, foot.clone().multiply(at(0, -1.2, 0)), h, 1.2);
    if (far) return;
    addPierPart(b, top + 1.5, ground, () => b.box('pier', 3.0, 0.9, 3.0, foot.clone().multiply(at(0, -0.2, 0))));
  };
  const single = (path: PathLike, c: number): void => {
    const p = path.sampleAt(c);
    const a = acrossBlue(p.x, p.z);
    const m = frameAt(path, c, 0, SOFFIT);
    const top = p.y + SOFFIT;
    const { near } = a;
    /** A frame across the Blue Line, `r` metres from the middle of its deck. */
    const across = (r: number, y: number): THREE.Matrix4 =>
      new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(near.rx, 0, near.rz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-near.rz, 0, near.rx))
        .setPosition(near.x + near.rx * r, y, near.z + near.rz * r);
    const beam = (r0: number, r1: number) => (b: GeoBatch) =>
      addPierPart(b, top, 0, () => b.box('pier', r1 - r0, 1.5, 2.0, across((r0 + r1) / 2, top - 0.75)));
    const stand = (r: number): void => void feet.push({ x: near.x + near.rx * r, z: near.z + near.rz * r });
    if (Math.abs(a.lat) >= ROAD_EDGE_M) {
      feet.push({ x: p.x, z: p.z });
      piers.push({
        c,
        side: path === O ? 1 : -1,
        build: (b, far) => {
          addPierPart(b, top, 0, () => b.add('pier', head, m.clone().multiply(new THREE.Matrix4().makeScale(0.74, 1, 1))));
          addColumn(b, m, top - 1.5, 0, far);
        },
      });
    } else {
      const { columns, from, to } = columnsBesideBlue(a.lat, path === O);
      columns.forEach(stand);
      piers.push({
        c,
        side: path === O ? 1 : -1,
        build: (b, far) => {
          beam(from, to)(b);
          for (const r of columns) addColumn(b, across(r, 0), top - 1.2, 0, far);
        },
      });
    }
  };
  for (let c = 172; c < 600; c += 24) single(O, c);
  // A long span over the Blue Line: from 446 to 488 a frame would have no room for its leg between the road
  // and the low track
  for (const c of PINK_OVER_PIERS) single(B, c);
  for (let c = 606; c < PINK_END_C - 4; c += PIER_M) {
    if (zones.some((z) => near0(c, z))) continue;
    const at0 = O.sampleAt(c);
    const other = B.sampleAt(c);
    const mid = c >= PINK_PAIRED_C ? M : { sampleAt: () => ({ ...at0, x: (at0.x + other.x) / 2, z: (at0.z + other.z) / 2 }) };
    const low = Math.min(at0.y, other.y);
    const wide = (Math.hypot(at0.x - other.x, at0.z - other.z) + 3.6) / 7.8;
    const m = frameAt(mid, c, 0, 0);
    m.elements[13] = low + SOFFIT;
    const ground = pinkGroundAt(c);
    feet.push({ x: m.elements[12], z: m.elements[14] });
    piers.push({
      c,
      build: (b, far) => {
        addPierPart(b, low + SOFFIT, ground, () => b.add('pier', head, m.clone().multiply(new THREE.Matrix4().makeScale(wide, 1, 1))));
        // Where one track is still a little higher it stands on a pedestal
        for (const [path, p] of [[O, at0], [B, other]] as const) {
          if (p.y - low > 0.05) b.box('pier', 2.6, p.y - low, 1.6, frameAt(path, c, 0, SOFFIT - (p.y - low) / 2));
        }
        addColumn(b, m, low + SOFFIT - 1.5, ground, far);
      },
    });
  }

  // --- Chunks --------------------------------------------------------------------------------------
  const first = Math.floor(toeC);
  interface Chunk {
    from: number;
    to: number;
    far: THREE.Group;
    near: THREE.Group | null;
  }
  const crossRails: PathLike = { sampleAt: (c) => pink.turn.spline.sampleAt(pink.turn.sAt(c)) };
  const juncMergeEndC = Math.ceil(toeC + 75);
  const blueRefIndex = new TrackProximityIndex(10);
  const blueMainPath: PathLike = { sampleAt: (s) => blue.sampleAt(s) };
  const blueOppPath: PathLike = {
    sampleAt: (s) => {
      const p = blue.sampleAt(s);
      const o = -blue.getTrackCentreAt(s);
      return { ...p, x: p.x + p.rx * o, z: p.z + p.rz * o };
    },
  };
  blueRefIndex.addSampled(0, (s) => blueMainPath.sampleAt(s), pink.toeS - 110, pink.toeS + 10, 1);
  blueRefIndex.addSampled(1, (s) => blueOppPath.sampleAt(s), pink.toeS - 110, pink.toeS + 10, 1);

  const fastenOverlapIndex = new TrackProximityIndex(10);
  fastenOverlapIndex.addSampled(0, (s) => blueMainPath.sampleAt(s), pink.toeS - 110, pink.toeS + 10, 1);
  fastenOverlapIndex.addSampled(1, (s) => blueOppPath.sampleAt(s), pink.toeS - 110, pink.toeS + 10, 1);
  fastenOverlapIndex.addSampled(2, (c) => crossRails.sampleAt(c), X.from, X.to, 1);

  function buildFar(from: number, to: number): THREE.Group {
    const b = new GeoBatch();
    addGirders(b, from, to, 25);
    for (const p of piers) if (p.c >= from && p.c < to) p.build(b, true);
    return b.build(mats as unknown as Record<string, THREE.Material>);
  }

  function buildNear(from: number, to: number): THREE.Group {
    const b = new GeoBatch();
    addGirders(b, from, to, 10, true);
    for (const side of [1, -1] as const) {
      const path = side === 1 ? O : B;
      const c0 = Math.max(from, toeC);
      if (c0 < Math.min(to, juncMergeEndC)) {
        const jTo = Math.min(to, juncMergeEndC);
        const jN = Math.max(1, Math.ceil(jTo - c0));
        const jSteps = Array.from({ length: jN + 1 }, (_, i) => c0 + ((jTo - c0) * i) / jN);
        // At the points of the track to Infopark one rail is a moving blade. The other lies still, and the
        // Blue Line has only a blade of its own beside it, so it starts here whole.
        const points = (r: number) => (side === -1 ? [{ r, from: toeC, to: toeC + BLADE_M }] : []);
        emitMergedMetroTrack(b, path, jSteps, blueRefIndex, { skipZones: points(HALF_GAUGE), stockZones: points(-HALF_GAUGE) });
        // Slide plates under the JLN-bound merge switch (O)
        if (side === 1 && c0 <= toeC + 18 && jTo >= toeC) {
          for (let d = 0.4; d < BLADE_M * 0.75; d += 1.2) {
            const c = toeC + d;
            if (c < c0 || c > jTo) continue;
            const s = pink.toeS - d;
            for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
              b.box('galv', 0.75, 0.02, 0.22, frameAt(blueOppPath, s, r - Math.sign(r) * 0.1, -0.112));
            }
          }
        }
      }
      if (to > Math.max(c0, juncMergeEndC)) {
        const cs = steps(Math.max(c0, juncMergeEndC), to, 10);
        for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
          b.ribbon('plinth', path, cs, plinthAt(r), { closed: true });
          b.ribbon('railWeb', path, cs, railWeb(r), { closed: true });
          b.ribbon('railHead', path, cs, railTop(r));
        }
      }
      for (const [f, t] of thirdSpans(side, from, to)) {
        const run = steps(f, t, 10);
        b.ribbon('third', path, run, thirdCover(-side * THIRD_RAIL_M), { closed: true });
        b.ribbon('railHead', path, run, contactRail(-side * THIRD_RAIL_M), { closed: true });
      }
      const w = Math.max(from, start[side]);
      if (w < to) {
        const run = steps(w, to, 10);
        const fine = Array.from({ length: CABLE_JOIN_M }, (_, k) => start[side] + k + 1).filter((c) => c > w && c < to);
        addWallCables(b, {
          path, side, steps: [...new Set([...run, ...fine])].sort((p, q) => p - q),
          wall: (c) => cableWall(side, c), ups: (c) => cableUps(side, c), ends: [false, to > PINK_END_C - 1.01],
        });
        // The handrail stops at the platforms, which reach over the girder's edge there
        for (const open of zones.reduce((runs, z) => runs.flatMap((r) => stepsOutside(r, z)), [run])) {
          for (const u of PINK_HANDRAIL_UPS) b.ribbon('galv', path, open, tube(side * HANDRAIL_M, u, 0.045), { closed: true, caps: true });
        }
        const posts = [start[side] + 0.03, ...zones.flatMap((z) => [z.from, z.to])].filter((c) => c >= w && c < to);
        for (let c = Math.ceil(w / 2.5) * 2.5; c < to; c += 2.5) if (!zones.some((z) => near0(c, z))) posts.push(c);
        for (const c of posts) b.box('galv', 0.05, 0.86, 0.05, frameAt(path, c, side * HANDRAIL_M, 1.36));
        for (let c = Math.ceil(w / PIER_M) * PIER_M; c < to; c += PIER_M) b.box('lamp', 0.1, 0.07, 0.3, frameAt(path, c, side * 2.3, 0.84));
      }
    }
    if (X.from < to && X.to > from) addCrossoverRails(b, crossRails, Math.max(from, X.from), Math.min(to, X.to), [O, B]);
    for (const p of piers) if (p.c >= from && p.c < to) p.build(b, false);
    return b.build(mats as unknown as Record<string, THREE.Material>, ['railHead', 'cable', 'lamp', 'bed']);
  }

  /** The third rail lies on the inner side of each track, with gaps at the points. */
  function thirdSpans(side: 1 | -1, from: number, to: number): Array<[number, number]> {
    const begin = webFrom[side] + 6;
    return ([[begin, X.from - 2], [X.to + 2, PINK_END_C - 6]] as const)
      .map(([a, z]): [number, number] => [Math.max(from, a), Math.min(to, z)])
      .filter(([a, z]) => z - a > 1);
  }

  const chunks: Chunk[] = [];
  for (let c = first; c < PINK_END_C - 1; ) {
    const to = Math.min(PINK_END_C - 1, (Math.floor(c / CHUNK_M) + 1) * CHUNK_M);
    const far = buildFar(c, to);
    chunks.push({ from: c, to, far, near: null });
    group.add(far);
    c = to;
  }

  // Buffer stops at the far end
  const endGroup = (() => {
    const b = new GeoBatch();
    for (const path of [O, B]) {
      const m = frameAt(path, PINK_END_C - 3, 0, 0);
      b.box('buffer', 2.3, 0.45, 0.35, m.clone().multiply(at(0, 0.95, 0)));
      for (const x of [-0.75, 0.75]) {
        b.box('clip', 0.2, 1.1, 0.25, m.clone().multiply(at(x, 0.45, -0.1)));
        b.box('clip', 0.16, 1.7, 0.16, m.clone().multiply(at(x, 0.45, -0.75, 0.95)));
      }
      b.box('lamp', 0.22, 0.22, 0.08, m.clone().multiply(at(0, 1.35, 0.2)));
    }
    return b;
  })();
  const buffer = new THREE.MeshStandardMaterial({ map: grimeMap(), color: 0xc8202b, roughness: 0.5, metalness: 0.2 });
  const end = endGroup.build({ ...(mats as unknown as Record<string, THREE.Material>), buffer });
  group.add(end);

  // Fastenings follow the viewpoint
  const clipGeo = clipGeometry();
  const bracketGeo = bracketGeometry();
  const clips = new THREE.InstancedMesh(clipGeo, mats.clip, Math.ceil((DETAIL_M * 2) / CLIP_SPACING_M) * 4 + 8);
  const brackets = new THREE.InstancedMesh(bracketGeo, mats.third, Math.ceil((DETAIL_M * 2) / BRACKET_SPACING_M) * 2 + 4);
  for (const m of [clips, brackets]) {
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
  }
  let clipsAt = -1e9;
  function placeFastenings(c0: number): void {
    if (Math.abs(c0 - clipsAt) < 25) return;
    clipsAt = c0;
    let n = 0;
    let k = 0;
    const [lo, hi] = [Math.max(toeC, c0 - DETAIL_M), Math.min(PINK_END_C - 2, c0 + DETAIL_M)];
    for (const side of [1, -1] as const) {
      const path = side === 1 ? O : B;
      for (let c = Math.ceil(lo / CLIP_SPACING_M) * CLIP_SPACING_M; c < hi; c += CLIP_SPACING_M) {
        if (c < toeC + BLADE_M) continue;
        const p = path.sampleAt(c);
        for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
          if (nearAnyRail(fastenOverlapIndex, p.x + p.rx * r, p.z + p.rz * r, HALF_GAUGE, 0.44)) continue;
          if (n < clips.instanceMatrix.count) clips.setMatrixAt(n++, frameAt(path, c, r, -0.098));
        }
      }
      for (const [f, t] of thirdSpans(side, lo, hi)) {
        for (let c = Math.ceil(f / BRACKET_SPACING_M) * BRACKET_SPACING_M; c < t; c += BRACKET_SPACING_M) {
          if (k < brackets.instanceMatrix.count) brackets.setMatrixAt(k++, frameAt(path, c, -side * (THIRD_RAIL_M + 0.12), -0.02));
        }
      }
    }
    clips.count = n;
    brackets.count = k;
    clips.instanceMatrix.needsUpdate = brackets.instanceMatrix.needsUpdate = true;
  }

  // What lies about on the deck: on both tracks where they run side by side, and before that on each by itself,
  // from where its girder is clear of the Blue Line
  const common = {
    leaving: () => false,
    bare: () => false,
    signals: [],
    materials: { slab: mats.slab, paint: mats.paint, railWeb: mats.railWeb, railHead: mats.railHead },
  };
  /** The webs of the two girders stand between the tracks, and the cables lie lower on the outer ones. */
  const deckShape = (middleM: number): DeckShape => ({
    wallM: middleM + WEB_IN_M,
    walkTop: -0.04,
    cablesUp: PINK_CABLE_UPS[1],
    pole: { at: middleM + HANDRAIL_M - 0.12, up: WEB_TOP },
    jointS: 606 % PIER_M,
    cabinets: false,
  });
  const kits = [
    buildTrackKit({
      ...common,
      line: O,
      from: PINK_PAIRED_C,
      to: PINK_END_C - 4,
      centre: () => -PINK_TRACK_CENTRE_M / 2,
      opposite: () => -PINK_TRACK_CENTRE_M,
      wallAt: (_, c) => !zones.some((z) => near0(c, z)),
      platforms: zones,
      points: [{ from: X.from, to: X.to, path: crossRails }],
      deck: deckShape(PINK_TRACK_CENTRE_M / 2),
    }),
    ...([1, -1] as const).map((side) =>
      buildTrackKit({
        ...common,
        line: side === 1 ? O : B,
        from: webFrom[side],
        to: PINK_PAIRED_C,
        centre: () => 0,
        opposite: () => 0,
        sides: [side],
        wallAt: (at) => at === side,
        wall: (at, c) => (at === side ? WEB_IN_M : innerAt(side, c) - WEB_FOOT_M),
        third: (_, c) => (c > webFrom[side] + 6 ? -side * THIRD_RAIL_M : null),
        platforms: [],
        points: [],
        joints: piers.filter((p) => p.side !== -side).map((p) => p.c),
        deck: deckShape(0),
      })
    ),
  ];
  kits.forEach((kit) => group.add(kit.group));

  const signs = buildLineSigns(axis.spline, stations, mats.galv, { boardMount: () => ON_GIRDER, boardsFrom: axis.sAt(PINK_PAIRED_C), turnback: true });
  group.add(signs.group);

  function update(c0: number, budget = 1): void {
    placeFastenings(c0);
    kits.forEach((kit) => kit.update(c0, budget > 1));
    let left = budget;
    const ordered = chunks.map((k) => ({ k, d: Math.max(0, k.from - c0, c0 - k.to) })).sort((p, q) => p.d - q.d);
    for (const { k, d } of ordered) {
      if (d < NEAR_M && !k.near && left > 0) {
        k.near = buildNear(k.from, k.to);
        group.add(k.near);
        left--;
      } else if (k.near && d > NEAR_M + 200) {
        group.remove(k.near);
        disposeGroup(k.near);
        k.near = null;
      }
      k.far.visible = !k.near && d < FAR_M;
    }
    end.visible = PINK_END_C - c0 < 700;
  }

  // --- The Blue Line's edge walls ---------------------------------------------------------------------
  const cutRange: [number, number] = [pink.toeS - 130, pink.toeS + 20];
  const cutLines: Line[] = [O, B].map((path, i) => ({
    name: i ? 'pink-over' : 'pink-low',
    lengthM: 130,
    at: (d) => {
      const p = path.sampleAt(toeC + d);
      return { x: p.x, y: p.y, z: p.z, rx: p.rx, rz: p.rz, yaw: 0 };
    },
  }));

  const beside = (path: PathLike, c: number, right = 0): number => {
    const p = path.sampleAt(c);
    return chainageBeside(blue, p.x + p.rx * right, p.z + p.rz * right, cutRange[0], cutRange[1]);
  };
  // Both run against the Blue Line's chainage: the low track leaves on the left, the other on the right
  const wallOpenings = ([1, -1] as const).map((side): WallOpening => {
    let c = start[side];
    while (lat(side, c) < WALL_RESTART_M) c += 0.25;
    const path = side === 1 ? O : B;
    return { side: side === 1 ? -1 : 1, from: beside(path, c), to: beside(path, start[side], side * cableWall(side, start[side])), joined: 'to' };
  });

  // --- The moving points in front of JLN Stadium's platform 1 ----------------------------------------
  const points = buildSwitchPoints(
    {
      sampleAt: (d) => {
        const s = pink.toeS - d;
        const p = blue.sampleAt(s);
        return { ...p, rx: -p.rx, rz: -p.rz };
      },
    },
    { sampleAt: (d) => B.sampleAt(toeC + d) },
    mats,
    -1
  );
  group.add(points.group);

  const nearPts: Array<{ x: number; z: number }> = [];
  const exclusionZones: PinkViaduct['exclusionZones'] = [];
  for (let c = Math.ceil(webFrom[1]); c <= 1500; c += 8) {
    // Plain ground starts where the two lines have parted; until then only the girders need room.
    // It climbs above the level the Blue Line's houses stand on, so they stop where it begins.
    const r = c < 560 ? 7 : Math.min(130, 14 + Math.max(0, c - 640) * 0.8);
    for (const path of [O, B]) {
      const p = path.sampleAt(c);
      nearPts.push({ x: p.x, z: p.z });
      exclusionZones.push({ x: p.x, z: p.z, r });
    }
  }
  for (const f of feet.slice(0, 80)) exclusionZones.push({ ...f, r: 3 });

  function dispose(): void {
    for (const k of chunks) {
      disposeGroup(k.far);
      if (k.near) disposeGroup(k.near);
    }
    disposeGroup(end);
    buffer.dispose();
    [column, columnFar, head, clipGeo, bracketGeo].forEach((g) => g.dispose());
    clips.dispose();
    brackets.dispose();
    points.dispose();
    kits.forEach((kit) => kit.dispose());
    signs.dispose();
  }

  return {
    group,
    signs,
    exclusionZones,
    wallOpenings,
    isNear: (x, z, margin) => nearPts.some((p) => Math.hypot(p.x - x, p.z - z) < margin + 5.5),
    openViaduct: (piece, fromS, toS) => {
      if (toS < cutRange[0] || fromS > cutRange[1]) return;
      cutViaductForTracks(piece, blue, cutLines, cutRange);
    },
    openViaductSteps: function* (piece, fromS, toS) {
      if (toS < cutRange[0] || fromS > cutRange[1]) return;
      yield* cutViaductForTracksSteps(piece, blue, cutLines, cutRange);
    },
    update: (c, budget) => {
      points.group.visible = Math.abs(c - toeC) < 500;
      update(c, budget);
    },
    setPoints: points.set,
    setKit: (on) => kits.forEach((kit) => kit.setOn(on)),
    dispose,
  };
}
