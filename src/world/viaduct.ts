// SPDX-License-Identifier: GPL-3.0-or-later
import { DEAD_END_M, extendedLine } from './aluva';
import { buildLineSigns, type LineSigns } from './lineSigns';
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import type { StationData, WeatherMode } from '../types';
import { boltedSteel, dirtyPaint, grimeMap, paintGrime, paintedSteel } from './grime';
import { portalLegs } from './nh544';
import { makeConcretePbrSet } from './pbrTextures';
import { addPierColumn, addPierPart, makePierTexture, makePlateTexture, plateKit } from './pierLook';
import { WALL_RUN_M, stained } from './rainStains';
import { BLUE_WALLS, CANTILEVER_SPAN, LONG_SPAN_PIERS, TRUSS_BRIDGE, longSpanDepth, platformZone, type Zone } from './corridor';
import {
  GeoBatch,
  at,
  canvasTexture,
  disposeGroup,
  frameAt,
  mixHex,
  ribbonSteps,
  seededRandom,
  type PathLike,
  type Profile,
} from './geoKit';
import {
  BRACKET_SPACING_M,
  CABLE_UPS,
  CLIP_SPACING_M,
  GIRDER_BOTTOM,
  HALF_GAUGE,
  HAMMERHEAD_W,
  HANDRAIL_UPS,
  PIER_FIRST_M,
  PIER_SPACING_M,
  THIRD_RAIL_M,
  pierAt,
  bracketGeometry,
  clipGeometry,
  columnGeometry,
  contactRail,
  hammerheadGeometry,
  iGirder,
  parapetAt,
  plinthAt,
  railTop,
  railWeb,
  thirdCover,
  troughAt,
  tube,
  type TrackMaterials,
} from './trackShapes';
import { starterSignalS } from '../sim/berth';
import { homeSignals } from '../sim/stationPoints';
import { byWeather, mix, rainOf } from '../sim/weather';
import { TrackProximityIndex, emitMergedMetroTrack, nearAnyRail } from './trackMerge';
import { BED_TILE_M, buildTrackKit, makeBedTextures, type Turnout } from './trackKit';
import { addWallCables, type WallOpening } from './wallCables';

/** A track that crosses from one side of the deck to the other, followed by forward chainage. */
export interface CrossoverPath extends Zone {
  path: PathLike;
}

export interface ViaductSystem {
  group: THREE.Group;
  /** Shared with the yard spur, so both follow the same weather. */
  materials: TrackMaterials;
  setWeather: (mode: WeatherMode, wet?: number) => void;
  /** Builds and drops detail around the viewpoint. Call every frame with the train's chainage. */
  update: (worldS: number, budget?: number) => void;
  updateSignals: LineSigns['update'];
  signs: Pick<LineSigns, 'setLesson' | 'holdHome' | 'lightsOf'>;
  /** Hides Aluva's north buffer stops when carrying on onto the Airport line. */
  setNorthOpen: (open: boolean) => void;
  /** Whether the small things on the deck are drawn: walkways, cables, conduits, gates, cabinets. */
  setKit: (on: boolean) => void;
  /** Leaves the edge wall out where other tracks leave the deck. Call before the first `update`. */
  openWalls: (openings: WallOpening[]) => void;
  /** Called with every piece of full-detail viaduct as it is built, before it is shown. May yield. */
  onChunkBuilt: (fn: (piece: THREE.Group, fromS: number, toS: number) => void | Generator<void, void>) => void;
  dispose: () => void;
}

/**
 * High-contrast photorealistic ballastless concrete track slab with crisp precast plinths,
 * dark weathered rail troughs, rusted Pandrol fastening clips, and centre brake-dust tone!
 */
function makeTrackBedTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Smooth concrete deck slab base
  ctx.fillStyle = '#c2bfb6';
  ctx.fillRect(0, 0, w, h);

  let seed = 777;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Concrete grain & brake-dust speckle
  for (let i = 0; i < 2400; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 135 + Math.floor(rand() * 68);
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`;
    ctx.fillRect(x, y, 2 + rand() * 5, 2 + rand() * 5);
  }

  // Subtle dark drainage channel straight down the middle of the gauge
  ctx.fillStyle = 'rgba(72, 65, 58, 0.25)';
  ctx.fillRect(w * 0.43, 0, w * 0.14, h);

  // Subtle rust-brown weathering bands right under the two running rails
  const railCenterL = w * 0.23;
  const railCenterR = w * 0.77;
  for (const rc of [railCenterL, railCenterR]) {
    const rg = ctx.createLinearGradient(rc - 36, 0, rc + 36, 0);
    rg.addColorStop(0, 'rgba(90,52,32,0)');
    rg.addColorStop(0.5, 'rgba(92,50,30,0.42)');
    rg.addColorStop(1, 'rgba(90,52,32,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(rc - 36, 0, 72, h);
  }

  // 8 crisp raised concrete sleepers / plinth blocks per tile (~0.625 m spacing!)
  for (let y = 0; y < h; y += 64) {
    // Deep cast shadow behind sleeper
    ctx.fillStyle = 'rgba(42,38,34,0.48)';
    ctx.fillRect(22, y + 36, w - 44, 10);

    // Light precast sleeper top
    ctx.fillStyle = '#dad8d0';
    ctx.fillRect(22, y + 10, w - 44, 27);
    ctx.fillStyle = '#eceae2';
    ctx.fillRect(22, y + 10, w - 44, 4);

    // Twin recessed centre cutout characteristic of Kochi Metro LVT/slab tracks
    ctx.fillStyle = '#8b877d';
    ctx.fillRect(w * 0.36, y + 15, w * 0.28, 17);

    // Heavy rusted steel baseplates + Pandrol e-clips on BOTH rails
    for (const rc of [railCenterL, railCenterR]) {
      ctx.fillStyle = '#382a24';
      ctx.fillRect(rc - 24, y + 13, 48, 22);
      ctx.fillStyle = '#8b4a26';
      ctx.fillRect(rc - 29, y + 17, 7, 13);
      ctx.fillRect(rc + 22, y + 17, 7, 13);
      ctx.fillStyle = '#1f1917';
      ctx.fillRect(rc - 16, y + 18, 6, 10);
      ctx.fillRect(rc + 10, y + 18, 6, 10);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Cobalt-blue wall panels: 1.5 m wide with thin dark joints. One tile is four panels long. */
function makePanelTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 512, (ctx) => {
    const rand = seededRandom(19);
    ['#1f4fb0', '#2153b6', '#1d4baa', '#2050b2'].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, i * 128, 128, 128);
    });
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 90; i++) ctx.fillRect(rand() * 128, rand() * 512, 20 + rand() * 60, 1 + rand() * 3);
    ctx.fillStyle = '#12264f';
    for (let i = 0; i < 4; i++) ctx.fillRect(0, i * 128, 128, 5);
    ctx.fillRect(62, 0, 3, 512);
    // Across the picture is down the wall
    paintGrime(ctx, { seed: 20, tiled: true, runs: 'across' });
  }, true);
}

const inside = (z: Zone, s: number): boolean => s >= z.from && s <= z.to;

export interface PierSpot {
  s: number;
  /** `portal`: two columns with a beam across, where the highway passes under the line. */
  kind: 'round' | 'long' | 'portal';
  /** Columns of a portal, in metres right of the driving track. */
  legs?: readonly [number, number];
  /** Bearing that a pier between railway tracks runs along. */
  along?: number;
}

/** Depth of the beam across a portal's columns. */
export const PORTAL_BEAM_H = 1.6;

/** Half length of the walls under the long span: across the deck, and between the railway tracks. */
export const LONG_PIER_HALF = [2.7, 3.6] as const;

/** Every main-line pier. Stations and the steel bridge bring their own. */
export function pierSpots(spline: TrackSpline, stations: StationData[]): PierSpot[] {
  const platforms = stations.map((st) => platformZone(st, spline));
  const out: PierSpot[] = [{ s: 5 - DEAD_END_M, kind: 'round' }];
  for (let k = PIER_FIRST_M; k < spline.totalLengthM - PIER_FIRST_M; k += PIER_SPACING_M) {
    const s = pierAt(k);
    if (s === null) continue;
    if (platforms.some((z) => inside(z, s))) continue;
    if ([TRUSS_BRIDGE, CANTILEVER_SPAN].some((z) => s > z.from - 10 && s < z.to + 10)) continue;
    const legs = portalLegs(s);
    out.push(legs ? { s, kind: 'portal', legs } : { s, kind: 'round' });
  }
  for (const s of [TRUSS_BRIDGE.from - 1.2, TRUSS_BRIDGE.to + 1.2]) out.push({ s, kind: 'round' });
  for (const p of LONG_SPAN_PIERS) out.push({ ...p, kind: 'long' });
  for (const s of [CANTILEVER_SPAN.from - 1, CANTILEVER_SPAN.to + 1]) out.push({ s, kind: 'round' });
  return out;
}

/** Colours of the long span and of the wall on the curve. */
const PALE = 0xd3d6d4;
const MINT = 0x86d8ae;
const YELLOW = 0xe9c63c;
const WHITE = 0xf3f5f4;

interface Chunk {
  from: number;
  to: number;
  far: THREE.Group;
  near: THREE.Group | null;
}

const DECK_DRY = 0x8f8b82;

const CHUNK_M = 250;
const NEAR_RANGE_M = 620;

/** The parts of a run of steps that lie outside a zone. */
export function stepsOutside(steps: number[], zone: Zone): number[][] {
  const [from, to] = [steps[0], steps[steps.length - 1]];
  if (zone.to <= from || zone.from >= to) return [steps];
  const out: number[][] = [];
  if (zone.from > from) out.push([...steps.filter((s) => s < zone.from), zone.from]);
  if (zone.to < to) out.push([zone.to, ...steps.filter((s) => s > zone.to)]);
  return out;
}

/** Rails of a track that wanders across the deck, trimmed and tapered cleanly into `throughPaths`. */
export function addCrossoverRails(
  b: GeoBatch,
  path: PathLike,
  from: number,
  to: number,
  throughPaths: PathLike[] = []
): void {
  const n = Math.max(1, Math.ceil(to - from));
  const steps = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  if (throughPaths.length > 0) {
    const refIndex = new TrackProximityIndex(10);
    throughPaths.forEach((tp, idx) => refIndex.addSampled(idx, (s) => tp.sampleAt(s), from - 4, to + 4, 1));
    emitMergedMetroTrack(b, path, steps, refIndex);
    return;
  }
  const sink = (p: Profile): Profile => p.map(([r, u]) => [r, u - 0.004]);
  for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
    b.ribbon('plinth', path, steps, sink(plinthAt(r)), { closed: true });
    b.ribbon('railWeb', path, steps, sink(railWeb(r)), { closed: true });
    b.ribbon('railHead', path, steps, sink(railTop(r)));
  }
}

/**
 * Kochi Metro elevated viaduct: concrete deck on four precast I-girders, round hammerhead piers,
 * ballastless twin standard-gauge track and a covered 750 V DC third rail on the inner side of
 * each track (away from the platforms). A light version of the whole line is always present;
 * full detail is built around the train and dropped behind it.
 */
export function buildViaduct(
  spline: TrackSpline,
  stations: StationData[] = [],
  crossovers: CrossoverPath[] = [],
  /** Stretch of the Aluva-bound track, the surveyed one, whose outer rail is a moving switch blade, drawn elsewhere. */
  blade: Zone | null = null,
  /** Where the tracks of other lines leave this one. */
  turnouts: readonly Turnout[] = []
): ViaductSystem {
  const group = new THREE.Group();
  group.name = 'viaduct';
  const total = spline.totalLengthM;
  const centre = (s: number) => -spline.getTrackCentreAt(s) * 0.5;
  const opposite = (s: number) => -spline.getTrackCentreAt(s);
  // The mapped line starts at the Aluva platform. Its track runs on a little way to a dead end.
  const line = extendedLine(spline);

  const concretePbr = makeConcretePbrSet(256);
  for (const t of [concretePbr.map, concretePbr.normalMap, concretePbr.roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  const trackBedTex = makeTrackBedTexture();
  const pierTex = makePierTexture();
  const plateTex = makePlateTexture();
  const panelTex = makePanelTexture();
  // Brake dust settles on the covers of the third rails, close beside the wheels
  const coverTex = dirtyPaint('#ffffff', 21, 256, 3);
  coverTex.repeat.set(3, 0.8);
  const steelTex = paintedSteel();
  steelTex.repeat.set(0.25, 0.25);
  const boltTex = boltedSteel();
  boltTex.repeat.set(1 / 0.6, 1 / 0.6);
  const bedTex = makeBedTextures(spline.getTrackCentreAt(0));
  // Boxes carry their texture coordinates in metres, and a tile of concrete is 4 m wide
  const slabTex = concretePbr.map.clone();
  slabTex.repeat.set(0.25, 0.25);
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const mats = {
    concrete: stained(std({
      map: concretePbr.map,
      normalMap: concretePbr.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughnessMap: concretePbr.roughnessMap,
      color: 0xc4c1b8,
      roughness: 1,
      metalness: 0,
    })),
    deck: std({ map: concretePbr.map, color: DECK_DRY, roughness: 0.95, metalness: 0 }),
    /** Top of the deck in full detail. */
    bed: std({ map: bedTex.map, roughnessMap: bedTex.roughnessMap, roughness: 1, metalness: 0 }),
    plinth: std({ map: concretePbr.map, color: 0x9c978c, roughness: 0.92, metalness: 0 }),
    /** Loose concrete pieces, each with a shade of its own. */
    slab: std({ map: slabTex, vertexColors: true, roughness: 0.95, metalness: 0 }),
    bedFar: std({ map: trackBedTex, color: 0xb9b5aa, roughness: 0.9, metalness: 0 }),
    railHead: std({ color: 0xdfe5ea, roughness: 0.18, metalness: 0.95 }),
    railWeb: std({ color: 0x54382a, roughness: 0.78, metalness: 0.4 }),
    third: std({ map: coverTex, color: 0xc2c3bc, roughness: 0.55, metalness: 0.25 }),
    galv: std({ map: grimeMap(), color: 0xa8b0b2, roughness: 0.45, metalness: 0.6 }),
    cable: std({ color: 0x23272a, roughness: 0.8, metalness: 0.1 }),
    pier: stained(std({ map: pierTex, roughness: 0.95, metalness: 0 })),
    plate: std({ map: plateTex, roughness: 0.6, metalness: 0 }),
    lamp: std({ color: 0xfff8dc, emissive: 0xffe7a8, emissiveIntensity: 0.2 }),
    clip: std({ color: 0x2c2724, roughness: 0.7, metalness: 0.5 }),
    bridgeSteel: std({ map: steelTex, color: 0xaeb4b4, vertexColors: true, roughness: 0.38, metalness: 0.5 }),
    bridgePlate: std({ map: boltTex, color: 0xa6acac, roughness: 0.42, metalness: 0.5 }),
    bridgeDeck: std({ map: steelTex, color: 0x989e9e, roughness: 0.6, metalness: 0.4 }),
    bridgeLed: std({ color: 0xe8ecec, emissive: 0xfff6ea, emissiveIntensity: 0, roughness: 0.4 }),
    paint: std({ map: grimeMap(0.5), vertexColors: true, roughness: 0.7, metalness: 0 }),
    panels: std({ map: panelTex, roughness: 0.42, metalness: 0.1 }),
  };

  const platforms = stations.map((st) => platformZone(st, spline));
  type Kind = 'open' | 'station' | 'truss' | 'cantilever';
  const kindAt = (s: number): Kind =>
    platforms.some((z) => inside(z, s))
      ? 'station'
      : inside(TRUSS_BRIDGE, s)
        ? 'truss'
        : inside(CANTILEVER_SPAN, s)
          ? 'cantilever'
          : 'open';
  let openings: WallOpening[] = [];
  /** Is there an edge wall on this side here? */
  const wallAt = (side: 1 | -1, s: number): boolean => {
    const kind = kindAt(s);
    return (kind === 'open' || kind === 'cantilever') && !openings.some((o) => o.side === side && inside(o, s));
  };
  /** Does the wall end here, seen from its own side, with nothing to lead its cables on? */
  const wallEnds = (side: 1 | -1, s: number, beyond: number): boolean =>
    s > -DEAD_END_M + 0.1 && s < total - 0.1 && !wallAt(side, s + beyond) &&
    !openings.some((o) => o.side === side && Math.abs(o[o.joined] - s) < 0.01);
  /** The cable trough and the third rails leave a gap where a crossover passes between the tracks. */
  const onCrossover = (s: number) => crossovers.some((z) => inside(z, s));
  const zoneEdges = [...platforms, TRUSS_BRIDGE, CANTILEVER_SPAN, ...BLUE_WALLS, ...crossovers].flatMap((z) => [z.from, z.to]);

  /** Splits a chunk wherever the structure underneath changes. */
  function sections(from: number, to: number): Array<Zone & { kind: Kind }> {
    const stub = from === 0 ? [{ from: -DEAD_END_M, to: 0, kind: 'open' as Kind }] : [];
    const cuts = [from, ...zoneEdges.filter((e) => e > from + 0.01 && e < to - 0.01).sort((a, b) => a - b), to];
    return [...stub, ...cuts.slice(0, -1).map((a, i) => ({ from: a, to: cuts[i + 1], kind: kindAt((a + cuts[i + 1]) / 2) }))];
  }

  // --- Cross-sections --------------------------------------------------------------------------
  const slab: Profile = [[-4.35, -0.42], [4.35, -0.42], [4.35, -0.7], [-4.35, -0.7]];

  /** Box girder that deepens over its piers and is slim at midspan. */
  const longGirder = (s: number): Profile => {
    const b = -0.7 - longSpanDepth(s);
    return [[-3.0, -0.7], [3.0, -0.7], [2.5, b], [-2.5, b]];
  };
  /** Panels over the outer face and top of the edge wall. */
  const blueRight: Profile = [[4.44, 1.05], [4.54, 1.05], [4.68, -0.9]];
  const blueLeft: Profile = [[-4.68, -0.9], [-4.54, 1.05], [-4.44, 1.05]];
  const blueAt = (side: number, sec: Zone) => BLUE_WALLS.some((z) => z.side === side && inside(z, (sec.from + sec.to) / 2));
  function addBlueWall(b: GeoBatch, sec: Zone, steps: number[]): void {
    for (const side of [1, -1]) {
      if (blueAt(side, sec)) b.ribbon('panels', line, steps, side > 0 ? blueRight : blueLeft, { offset: centre, uv: [1 / 2.05, 1 / 6] });
    }
  }
  function longSteps(from: number, to: number): number[] {
    const out: number[] = [];
    for (let s = from; s < to - 0.5; s += 5) out.push(s);
    return [...out, to];
  }

  const piers = pierSpots(spline, stations);

  const hammerhead = hammerheadGeometry();
  const column = columnGeometry();
  const columnFar = columnGeometry(7);
  const plates = plateKit();
  /** Piers are numbered from Aluva. */
  const pierNumbers = new Map([...piers].sort((p, q) => p.s - q.s).map((p, i) => [p, i + 1]));
  const geometries: THREE.BufferGeometry[] = [hammerhead, column, columnFar];

  /**
   * Pier of the long span: two mint-green blades with yellow edges, a gap between them. They rise
   * beside the girder to the edge wall, on brackets, and only a wall under the girder goes down to
   * the ground: the road's lanes and the railway tracks pass on both sides of it.
   */
  function addLongPier(b: GeoBatch, p: PierSpot): void {
    const y = line.sampleAt(p.s).y;
    const m = frameAt(line, p.s, centre(p.s), 0);
    const under = -0.7 - longSpanDepth(p.s);
    const block = (M: THREE.Matrix4, r0: number, r1: number, u0: number, u1: number) => {
      for (const z of [-0.95, 0.95]) {
        const put = (x: number, u: number, dz: number) => M.clone().multiply(at(x, u, z + dz));
        b.box('paint', r1 - r0, u1 - u0, 1.1, put((r0 + r1) / 2, (u0 + u1) / 2, 0), 0x9aa39f);
        for (const [x, dir] of [[r1, 1], [r0, -1]] as const) {
          b.box('paint', 0.06, u1 - u0, 1.1, put(x + dir * 0.03, (u0 + u1) / 2, 0), MINT);
          for (const e of [-0.5, 0.5]) b.box('paint', 0.05, u1 - u0, 0.12, put(x + dir * 0.075, (u0 + u1) / 2, e), YELLOW);
        }
      }
      b.box('paint', r1 - r0 - 0.5, u1 - u0 - 0.1, 0.8, M.clone().multiply(at((r0 + r1) / 2, (u0 + u1) / 2, 0)), 0x59625f);
    };
    // Beside the girder, outside the edge wall
    for (const side of [-1, 1]) {
      block(m, side > 0 ? 4.72 : -5.3, side > 0 ? 5.3 : -4.72, -2.7, 1.0);
      const [r0, r1] = side > 0 ? [2.6, 4.72] : [-4.72, -2.6];
      b.box('paint', r1 - r0, 1.7, 2.9, m.clone().multiply(at((r0 + r1) / 2, -1.75, 0)), PALE);
    }
    // Under it
    const c = line.sampleAt(p.s);
    const o = centre(p.s);
    const [half, M] = p.along === undefined
      ? [LONG_PIER_HALF[0], m]
      : [LONG_PIER_HALF[1], at(c.x + c.rx * o, y, c.z + c.rz * o, 0, -p.along)];
    block(M, -half, half, -y, under + 0.02);
  }

  function addPier(b: GeoBatch, spot: PierSpot, far: boolean): void {
    const { s } = spot;
    if (spot.kind === 'long') return addLongPier(b, spot);
    const y = line.sampleAt(s).y;
    const m = frameAt(line, s, centre(s), 0);
    const ground = m.clone().multiply(at(0, -y, 0));
    const top = GIRDER_BOTTOM;
    const part = (draw: () => void): void => addPierPart(b, y + top, 0, draw);
    if (spot.legs) {
      // A beam long enough for both columns and for the deck above
      const [r0, r1] = spot.legs.map((r) => r - centre(s));
      const [a, c] = [Math.min(r0 - 1.15, -HAMMERHEAD_W / 2), Math.max(r1 + 1.15, HAMMERHEAD_W / 2)];
      part(() => b.box('pier', c - a, PORTAL_BEAM_H, 2.1, m.clone().multiply(at((a + c) / 2, top - PORTAL_BEAM_H / 2, 0))));
      for (const r of [r0, r1]) {
        const foot = ground.clone().multiply(at(r, 0, 0));
        addPierColumn(b, far ? columnFar : column, foot, y + top - PORTAL_BEAM_H + 0.05);
        if (!far) plates.add(b, foot, pierNumbers.get(spot)!);
      }
      return;
    }
    part(() => b.add('pier', hammerhead, m.clone().multiply(at(0, top, 0))));
    const h = y + top - 1.55;
    addPierColumn(b, far ? columnFar : column, ground, h);
    if (far) return;
    plates.add(b, ground, pierNumbers.get(spot)!);
    part(() => b.box('pier', 3.4, 0.5, 3.4, ground.clone().multiply(at(0, 0.25, 0))));
  }

  const oppositeLine: PathLike = {
    sampleAt: (s) => {
      const p = line.sampleAt(s);
      const o = opposite(s);
      return { ...p, x: p.x + p.rx * o, z: p.z + p.rz * o };
    },
  };
  const crossoverIndex = new TrackProximityIndex(10);
  crossovers.forEach((x, idx) => crossoverIndex.addSampled(idx, (s) => x.path.sampleAt(s), x.from, x.to, 1));

  // --- Whole-line light version ----------------------------------------------------------------
  function buildFar(from: number, to: number): THREE.Group {
    const b = new GeoBatch();
    for (const sec of sections(from, to)) {
      const steps = ribbonSteps(spline, sec.from, sec.to, 25);
      if (sec.kind === 'open' || sec.kind === 'cantilever') {
        const low: Profile = sec.kind === 'open' ? [[3.6, -2.3], [-3.6, -2.3]] : [];
        b.ribbon('concrete', line, steps, [
          [-4.6, -0.85], [-4.5, 1.02], [-4.24, 1.02], [-4.24, -0.42], [4.24, -0.42], [4.24, 1.02],
          [4.5, 1.02], [4.6, -0.85], ...low,
        ], { closed: true, offset: centre, rainRunM: WALL_RUN_M });
        if (sec.kind === 'cantilever') b.ribbon('paint', line, longSteps(sec.from, sec.to), longGirder, { closed: true, caps: true, offset: centre, color: PALE });
        addBlueWall(b, sec, steps);
      } else {
        b.ribbon('deck', line, steps, slab, { closed: true, offset: centre });
      }
      for (const off of [undefined, opposite]) {
        b.ribbon('bedFar', line, steps, [[-1.32, -0.05], [1.32, -0.05]], { offset: off, uv: [1 / 2.64, 0.2] });
      }
    }
    for (const p of piers) if ((p.s >= from || from === 0) && p.s < to) addPier(b, p, true);
    if (TRUSS_BRIDGE.from >= from && TRUSS_BRIDGE.from < to) addTruss(b, true);
    return b.build(mats, ['bridgeLed']);
  }

  // --- Full detail -----------------------------------------------------------------------------
  function* buildNearSteps(from: number, to: number): Generator<void, THREE.Group> {
    const b = new GeoBatch();
    for (const sec of sections(from, to)) {
      const steps = ribbonSteps(spline, sec.from, sec.to);
      const C = { closed: true, offset: centre };
      const endCaps = { ...C, caps: true };
      if (sec.kind === 'truss') b.ribbon('deck', line, steps, slab, endCaps);
      else {
        // Its top is a picture of its own, a hair above the rest of it
        b.ribbon('deck', line, steps, slab.map(([r, u]): [number, number] => [r, u > -0.5 ? u - 0.015 : u]), endCaps);
        b.ribbon('bed', line, steps, [[-4.24, -0.42], [4.24, -0.42]], { offset: centre, uv: [1 / 8.48, 1 / BED_TILE_M] });
      }
      if (sec.kind === 'open' || sec.kind === 'cantilever') {
        for (const side of [1, -1] as const) {
          const [rail, color] = blueAt(side, sec) ? ['paint', WHITE] : ['galv', undefined];
          for (const run of openings.filter((o) => o.side === side).reduce((runs, o) => runs.flatMap((r) => stepsOutside(r, o)), [steps])) {
            const [a, z] = [run[0], run[run.length - 1]];
            b.ribbon('concrete', line, run, parapetAt(4.24, side), { ...endCaps, rainRunM: WALL_RUN_M });
            for (const u of HANDRAIL_UPS) b.ribbon(rail, line, run, tube(side * 4.37, u, 0.045), { ...endCaps, color });
            addWallCables(b, { path: line, steps: run, side, wall: 4.24, ups: CABLE_UPS, offset: centre, ends: [wallEnds(side, a, -0.05), wallEnds(side, z, 0.05)] });
            // A post where the wall opens, so that the railing does not end in the air
            for (const [s, inward] of [[a, 0.03], [z, -0.03]]) {
              if (openings.some((o) => o.side === side && (o.from === s || o.to === s))) {
                b.box(rail, 0.05, 0.86, 0.05, frameAt(line, s + inward, centre(s) + side * 4.37, 1.45), color);
              }
            }
          }
        }
        for (let s = Math.ceil(sec.from / 2) * 2; s < sec.to; s += 2) {
          for (const side of [1, -1] as const) {
            if (!wallAt(side, s)) continue;
            const [post, color] = blueAt(side, sec) ? ['paint', WHITE] : ['galv', undefined];
            b.box(post, 0.05, 0.86, 0.05, frameAt(line, s, centre(s) + side * 4.37, 1.45), color);
          }
        }
        for (let s = Math.ceil(sec.from / 25) * 25; s < sec.to; s += 25) {
          for (const side of [1, -1] as const) if (wallAt(side, s)) b.box('lamp', 0.1, 0.07, 0.3, frameAt(line, s, centre(s) + side * 4.18, 0.88));
        }
      }
      if (sec.kind === 'open') {
        for (const r of [-3.3, -1.1, 1.1, 3.3]) b.ribbon('concrete', line, steps, iGirder(r), sec.from < 0 ? endCaps : C);
      } else if (sec.kind === 'cantilever') {
        b.ribbon('paint', line, longSteps(sec.from, sec.to), longGirder, { ...endCaps, color: PALE });
      }
      if (sec.kind === 'open' || sec.kind === 'cantilever') addBlueWall(b, sec, steps);
      const gap = onCrossover((sec.from + sec.to) / 2);
      if (!gap) b.ribbon('plinth', line, steps, troughAt(0), C);
      for (const [off, inner] of [[undefined, -1], [opposite, 1]] as const) {
        for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
          b.ribbon('plinth', line, steps, plinthAt(r), { closed: true, offset: off });
          for (const run of blade && !off && r > 0 ? stepsOutside(steps, blade) : [steps]) {
            b.ribbon('railWeb', line, run, railWeb(r), { closed: true, offset: off });
            b.ribbon('railHead', line, run, railTop(r), { offset: off });
          }
        }
        if (gap) continue;
        b.ribbon('third', line, steps, thirdCover(inner * THIRD_RAIL_M), { closed: true, offset: off });
        b.ribbon('railHead', line, steps, contactRail(inner * THIRD_RAIL_M), { closed: true, offset: off });
      }
      yield;
    }
    for (const p of piers) if ((p.s >= from || from === 0) && p.s < to) addPier(b, p, false);
    if (TRUSS_BRIDGE.from >= from && TRUSS_BRIDGE.from < to) addTruss(b);
    for (const x of crossovers) {
      const [a, z] = [Math.max(from, x.from), Math.min(to, x.to)];
      if (z > a) addCrossoverRails(b, x.path, a, z, [line, oppositeLine]);
    }
    yield;
    return b.build(mats, ['railHead', 'cable', 'lamp', 'deck', 'bed', 'plate', 'bridgeLed']);
  }

  /**
   * The bridge itself is straight and the track curves through it, as on the real span: ten bays,
   * raked end posts, lattice over the tracks, pale grey paint. A strip of lights runs along every member
   * of both trusses, on the outside. From `far` only the trusses themselves are drawn.
   */
  function addTruss(b: GeoBatch, far = false): void {
    const { from, to } = TRUSS_BRIDGE;
    const mid = (from + to) / 2;
    const end = (s: number) => {
      const p = spline.sampleOffset(s, centre(s));
      return new THREE.Vector3(p.x, p.y, p.z);
    };
    const a = end(from);
    const z = end(to);
    const bow = end(mid).sub(a.clone().add(z).multiplyScalar(0.5));
    const axis = z.clone().sub(a);
    const len = Math.hypot(axis.x, axis.z);
    const fwd = new THREE.Vector3(axis.x / len, 0, axis.z / len);
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const shift = (bow.x * right.x + bow.z * right.z) * 0.55;
    const half = 5.75;
    const low = -0.95;
    const high = 6.9;
    const bays = 10;
    const P = (i: number, side: number, up: number) =>
      new THREE.Vector3(a.x, (a.y + z.y) / 2 + up, a.z)
        .addScaledVector(fwd, (len * i) / bays)
        .addScaledVector(right, shift + side * half);
    const S = 'bridgeSteel';
    /** The lights stand this far out from the middle of a truss, clear of the plates at its joints. */
    const ledOut = 0.33;
    /** A member `deep` metres across the truss and `tall` in its plane: a box, or two flanges and a web. */
    const member = (side: number, p: THREE.Vector3, q: THREE.Vector3, deep: number, tall: number, flanged: boolean) => {
      const along = q.clone().sub(p);
      const long = along.length();
      along.divideScalar(long);
      const m = new THREE.Matrix4().makeBasis(right, along.clone().cross(right), along);
      m.setPosition(p.clone().add(q).multiplyScalar(0.5));
      const part = (key: string, w: number, h: number, x: number) => b.box(key, w, h, long, m.clone().multiply(at(x, 0, 0)));
      if (flanged && !far) {
        for (const x of [-1, 1]) part(S, 0.04, tall, (x * (deep - 0.04)) / 2);
        part(S, deep - 0.08, 0.05, 0);
      } else part(S, deep, tall, 0);
      part('bridgeLed', ledOut - deep / 2, 0.09, side * (ledOut + deep / 2) * 0.5);
    };
    for (const side of [-1, 1]) {
      member(side, P(0, side, low), P(bays, side, low), 0.5, 0.62, false);
      member(side, P(1, side, high), P(bays - 1, side, high), 0.5, 0.55, false);
      member(side, P(0, side, low), P(1, side, high), 0.5, 0.5, false);
      member(side, P(bays, side, low), P(bays - 1, side, high), 0.5, 0.5, false);
      for (let i = 1; i < bays; i++) {
        member(side, P(i, side, low), P(i, side, high), 0.46, 0.4, true);
        // Diagonals fall towards midspan from both ends
        const right2 = i < bays / 2 ? i + 1 : i - 1;
        if (i !== bays / 2) member(side, P(i, side, high), P(right2, side, low), 0.46, 0.34, true);
      }
      if (far) continue;
      /** A plate on both faces of a truss, `tall` and `long`, turned to lie along a member. */
      const plate = (key: string, p: THREE.Vector3, along: THREE.Vector3, tall: number, long: number, face = 0.25) => {
        const m = new THREE.Matrix4().makeBasis(right, along.clone().cross(right), along);
        for (const x of [-face, face]) b.box(key, 0.03, tall, long, m.clone().setPosition(p.clone().addScaledVector(right, x)));
      };
      // The joints: plates that reach from the chords into the truss, flush with their outer edges
      for (let i = 1; i < bays; i++) {
        plate(S, P(i, side, low + 0.52), fwd, 0.5, 1.25, 0.225);
        plate(S, P(i, side, high - 0.5), fwd, 0.5, 1.25, 0.225);
        for (const t of [0.24, 0.76]) plate('bridgePlate', P(i, side, low + (high - low) * t), new THREE.Vector3(0, 1, 0), 0.3, 0.6, 0.225);
      }
      // Bolted splices along the chords and at both ends of the raked posts
      for (let i = 0; i < bays; i++) {
        plate('bridgePlate', P(i + 0.5, side, low), fwd, 0.45, 0.6);
        if (i > 0 && i < bays - 1) plate('bridgePlate', P(i + 0.5, side, high), fwd, 0.4, 0.6);
      }
      for (const [foot, head] of [[P(0, side, low), P(1, side, high)], [P(bays, side, low), P(bays - 1, side, high)]]) {
        for (const t of [0.14, 0.88]) plate('bridgePlate', foot.clone().lerp(head, t), head.clone().sub(foot).normalize(), 0.38, 0.6);
      }
      // Railing of the walkway
      for (const u of [0.05, 0.4, 0.75, 1.1]) b.beam('galv', P(0, side * 0.9, u), P(bays, side * 0.9, u), 0.05);
      for (let i = 0; i <= bays * 3; i++) b.beam('galv', P(i / 3, side * 0.9, -0.74), P(i / 3, side * 0.9, 1.12), 0.06);
    }
    if (far) return;
    for (let i = 0; i <= bays; i++) b.beam('bridgeDeck', P(i, -1, low - 0.15), P(i, 1, low - 0.15), 0.4, 0.75);
    for (const r of [-0.62, -0.2, 0.2, 0.62]) b.beam('bridgeDeck', P(0, r, low), P(bays, r, low), 0.3, 0.5);
    for (let i = 0; i < bays; i++) {
      b.beam('bridgeDeck', P(i, -1, low - 0.4), P(i + 1, 1, low - 0.4), 0.18, 0.14);
      b.beam('bridgeDeck', P(i, 1, low - 0.4), P(i + 1, -1, low - 0.4), 0.18, 0.14);
    }
    for (let i = 1; i < bays; i++) {
      b.beam(S, P(i, -1, high), P(i, 1, high), 0.3, 0.34);
      if (i < bays - 1) {
        b.beam(S, P(i, -1, high), P(i + 1, 1, high), 0.16, 0.16);
        b.beam(S, P(i, 1, high), P(i + 1, -1, high), 0.16, 0.16);
      }
    }
    // Portal bracing across the raked ends
    for (const [i0, i1] of [[0, 1], [bays, bays - 1]]) {
      const on = (side: number, t: number) => P(i0, side, low).lerp(P(i1, side, high), t);
      b.beam(S, on(-1, 0.8), on(1, 0.8), 0.24, 0.3);
      b.beam(S, on(-1, 0.8), on(0, 1), 0.16, 0.16);
      b.beam(S, on(1, 0.8), on(0, 1), 0.16, 0.16);
    }
    // Steel walkway plate between the trusses, under the track slab
    const m = new THREE.Matrix4().makeBasis(right, new THREE.Vector3(0, 1, 0), fwd.clone().negate());
    m.setPosition(P(bays / 2, 0, -0.74));
    b.box('bridgeDeck', half * 2 - 0.6, 0.06, len, m);
  }

  const chunks: Chunk[] = [];
  for (let s = 0; s < total; s += CHUNK_M) {
    const c: Chunk = { from: s, to: Math.min(total, s + CHUNK_M), far: buildFar(s, Math.min(total, s + CHUNK_M)), near: null };
    chunks.push(c);
    group.add(c.far);
  }

  // Rail fastenings and third-rail brackets only matter close up, so one small set follows the train
  const NEAR_CLIPS_M = 150;
  const clipGeo = clipGeometry();
  const bracketGeo = bracketGeometry();
  geometries.push(clipGeo, bracketGeo);
  const clips = new THREE.InstancedMesh(clipGeo, mats.clip, Math.ceil((NEAR_CLIPS_M * 2) / CLIP_SPACING_M) * 4 + 8);
  const brackets = new THREE.InstancedMesh(bracketGeo, mats.third, Math.ceil((NEAR_CLIPS_M * 2) / BRACKET_SPACING_M) * 2 + 4);
  clips.frustumCulled = brackets.frustumCulled = false;
  clips.receiveShadow = true;
  group.add(clips, brackets);
  let clipsAt = -1e9;
  function placeFastenings(worldS: number): void {
    if (Math.abs(worldS - clipsAt) < 25) return;
    clipsAt = worldS;
    let n = 0;
    const s0 = Math.ceil(Math.max(-DEAD_END_M + 1.2, worldS - NEAR_CLIPS_M) / CLIP_SPACING_M) * CLIP_SPACING_M;
    for (let s = s0; s < Math.min(total, worldS + NEAR_CLIPS_M); s += CLIP_SPACING_M) {
      if (blade && s >= blade.from && s <= blade.to) continue;
      for (const off of [0, opposite(s)]) {
        const p = line.sampleAt(s);
        for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
          const wx = p.x + p.rx * (off + r);
          const wz = p.z + p.rz * (off + r);
          if (nearAnyRail(crossoverIndex, wx, wz, HALF_GAUGE, 0.42)) continue;
          if (n < clips.instanceMatrix.count) clips.setMatrixAt(n++, frameAt(line, s, off + r, -0.098));
        }
      }
    }
    clips.count = n;
    clips.instanceMatrix.needsUpdate = true;
    let k = 0;
    for (let s = Math.ceil(Math.max(-DEAD_END_M + 1.2, worldS - NEAR_CLIPS_M) / BRACKET_SPACING_M) * BRACKET_SPACING_M; s < Math.min(total, worldS + NEAR_CLIPS_M); s += BRACKET_SPACING_M) {
      for (const r of [-1.32, opposite(s) + 1.32]) {
        if (!onCrossover(s) && k < brackets.instanceMatrix.count) brackets.setMatrixAt(k++, frameAt(line, s, r, -0.02));
      }
    }
    brackets.count = k;
    brackets.instanceMatrix.needsUpdate = true;
  }

  // Where another track leaves the deck it comes near the wall well before the wall opens for it
  const LEAVING_M = 40;
  const kit = buildTrackKit({
    line, centre, opposite, wallAt, from: -DEAD_END_M, to: total,
    leaving: (side, s) => openings.some((o) => o.side === side && s > o.from - LEAVING_M && s < o.to + LEAVING_M),
    bare: (s) => kindAt(s) === 'truss',
    platforms,
    points: crossovers,
    turnouts,
    signals: [...homeSignals(stations).map((h) => h.s), ...stations.flatMap((st) => [starterSignalS(st, false), starterSignalS(st, true)])],
    materials: { slab: mats.slab, paint: mats.paint, railWeb: mats.railWeb, railHead: mats.railHead },
  });
  // Nothing in it reaches into another track, so opening the walls leaves it alone
  kit.group.userData.keepWhole = true;
  group.add(kit.group);

  let chunkBuilt: ((piece: THREE.Group, fromS: number, toS: number) => void | Generator<void, void>) | null = null;
  let building: { chunk: Chunk; piece: THREE.Group | null; work: Generator<void, void> } | null = null;

  function* buildChunkJob(c: Chunk, jobRef: { piece: THREE.Group | null }): Generator<void, void> {
    const piece = yield* buildNearSteps(c.from, c.to);
    jobRef.piece = piece;
    const hook = chunkBuilt?.(piece, c.from, c.to);
    if (hook) yield* hook;
  }

  function finishSync(c: Chunk): void {
    const jobRef: { piece: THREE.Group | null } = { piece: null };
    const work = buildChunkJob(c, jobRef);
    while (!work.next().done) {
      // synchronous flush for boot / jumps
    }
    c.near = jobRef.piece!;
    group.add(c.near);
    c.far.visible = false;
  }

  function update(worldS: number, budget = 1): void {
    placeFastenings(worldS);
    kit.update(worldS, budget > 1);
    const ordered = chunks
      .map((c) => ({ c, d: Math.max(0, c.from - worldS, worldS - c.to) }))
      .sort((p, q) => p.d - q.d);

    for (const { c, d } of ordered) {
      if (d > NEAR_RANGE_M + 200) {
        if (building?.chunk === c) {
          if (building.piece) disposeGroup(building.piece);
          building = null;
        }
        if (c.near) {
          group.remove(c.near);
          disposeGroup(c.near);
          c.near = null;
        }
        c.far.visible = true;
      }
    }

    if (budget > 1) {
      if (building) {
        while (!building.work.next().done) {
          // drain active job
        }
        building.chunk.near = building.piece!;
        group.add(building.chunk.near);
        building.chunk.far.visible = false;
        building = null;
        budget--;
      }
      for (const { c, d } of ordered) {
        if (d < NEAR_RANGE_M && !c.near && budget > 0) {
          finishSync(c);
          budget--;
        }
        c.far.visible = !c.near;
      }
      return;
    }

    const deadline = performance.now() + 2.5;
    do {
      if (!building) {
        const next = ordered.find(({ c, d }) => d < NEAR_RANGE_M && !c.near);
        if (!next) break;
        const job = { chunk: next.c, piece: null as THREE.Group | null, work: null as unknown as Generator<void, void> };
        job.work = buildChunkJob(next.c, job);
        building = job;
      }
      if (building.work.next().done) {
        building.chunk.near = building.piece!;
        group.add(building.chunk.near);
        building.chunk.far.visible = false;
        building = null;
      }
    } while (performance.now() < deadline);
  }

  const signs = buildLineSigns(spline, stations, mats.galv, { homes: homeSignals(stations) });
  group.add(signs.group);

  // --- Buffer stops ---------------------------------------------------------------------------------
  const buffer = std({ map: grimeMap(), color: 0xc8202b, roughness: 0.5, metalness: 0.2 });
  const buildBuffers = (s: number, dir: 1 | -1): THREE.Group => {
    const b = new GeoBatch();
    for (const off of [0, opposite(s)]) {
      const m = frameAt(line, s, off, 0, dir === 1 ? Math.PI : 0);
      b.box('buffer', 2.3, 0.45, 0.35, m.clone().multiply(at(0, 0.95, 0)));
      b.box('clip', 0.2, 1.1, 0.25, m.clone().multiply(at(-0.75, 0.45, -0.1)));
      b.box('clip', 0.2, 1.1, 0.25, m.clone().multiply(at(0.75, 0.45, -0.1)));
      for (const x of [-0.75, 0.75]) b.box('clip', 0.16, 1.7, 0.16, m.clone().multiply(at(x, 0.45, -0.75, 0.95)));
      b.box('lamp', 0.22, 0.22, 0.08, m.clone().multiply(at(0, 1.35, 0.1)));
    }
    const g = b.build({ ...mats, buffer });
    group.add(g);
    return g;
  };
  const northBuffer = buildBuffers(2.6 - DEAD_END_M, 1);
  buildBuffers(total - 1.5, -1);

  function setWeather(mode: WeatherMode, wet = rainOf(mode)): void {
    mats.lamp.emissiveIntensity = byWeather(mode, wet, 0.2, 1.4, 2.8);
    mats.bridgeLed.emissiveIntensity = byWeather(mode, wet, 0, 0.5, 3);
    mixHex(mats.concrete.color, 0xc4c1b8, 0x98978f, wet);
    mats.concrete.roughness = mix(1, 0.6, wet);
    mixHex(mats.pier.color, 0xffffff, 0xc6c4be, wet);
    mats.pier.roughness = mix(0.95, 0.6, wet);
    mixHex(mats.deck.color, DECK_DRY, 0x62615b, wet);
    mats.deck.roughness = mix(0.95, 0.35, wet);
    mixHex(mats.bed.color, 0xffffff, 0xa4a6a6, wet);
    mats.bed.roughness = mix(1, 0.5, wet);
    mats.slab.roughness = mix(0.95, 0.4, wet);
    mats.plinth.roughness = mix(0.92, 0.45, wet);
    mats.bridgeSteel.roughness = mix(0.38, 0.25, wet);
    mats.paint.roughness = mix(0.7, 0.45, wet);
    mats.panels.roughness = mix(0.42, 0.2, wet);
  }

  function dispose(): void {
    if (building?.piece) disposeGroup(building.piece);
    building = null;
    for (const c of chunks) {
      disposeGroup(c.far);
      if (c.near) disposeGroup(c.near);
    }
    clips.dispose();
    brackets.dispose();
    geometries.forEach((g) => g.dispose());
    concretePbr.dispose();
    trackBedTex.dispose();
    pierTex.dispose();
    plateTex.dispose();
    plates.dispose();
    panelTex.dispose();
    coverTex.dispose();
    steelTex.dispose();
    boltTex.dispose();
    buffer.dispose();
    signs.dispose();
    kit.dispose();
    slabTex.dispose();
    bedTex.map.dispose();
    bedTex.roughnessMap.dispose();
    Object.values(mats).forEach((m) => m.dispose());
  }

  return {
    group,
    materials: mats,
    setWeather,
    update,
    updateSignals: signs.update,
    signs,
    setNorthOpen: (open) => {
      northBuffer.visible = !open;
    },
    setKit: kit.setOn,
    openWalls: (list) => {
      openings = list;
      signs.clearOpenings(list);
    },
    onChunkBuilt: (fn) => (chunkBuilt = fn),
    dispose,
  };
}
