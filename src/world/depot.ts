// SPDX-License-Identifier: GPL-3.0-or-later
//
// Muttom Metro Yard and the spur viaduct into it.
//
// Track plan: real OpenStreetMap centrelines (src/sim/yardOsm.ts). The line the player drives is the
// yard route's own spline, so the rails are always exactly under the train. Building positions follow
// satellite imagery; heights, colours and what each smaller building is used for are estimates.
import { finish } from './steps';
import { NOSE_TO_PLATFORM_END_M, SIGNAL_PAST_PLATFORM_M } from '../sim/berth';
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { TrackSpline } from '../sim/spline';
import {
  YARD_LIMITS,
  WASH_LENGTH_M,
  YARD_RAIL_Y,
  buildPlanPath,
  spurStartS,
  yardTrackPoints,
  type PathPoint,
  type YardInterlocking,
  type YardRoute,
} from '../sim/yardRoute';
import { buildYardSouth, type YardExit } from '../sim/yardExit';
import { MAINLINE_RAIL, YARD_BOUNDARY, type YardTrackName } from '../sim/yardOsm';
import { COACH_LAYOUT, HALF_BOGIE_M } from './corridor';
import { GeoBatch, type Profile } from './geoKit';
import { dirtyPaint, grimeMap, paintGrime } from './grime';
import type { MetroTrainKit } from './metroTrain';
import type { TrackMaterials } from './trackShapes';
import { WALL_RUN_M } from './rainStains';
import { buildTrainWash } from './trainWash';
import { buildYardSpur } from './yardSpur';
import { isNight, isRain } from '../sim/weather';
import { chainageBeside, type WallOpening } from './wallCables';
import { Bucket, cutViaductForTracks, cutViaductForTracksSteps, flattenTerrain, insidePolygon, type Line, type LinePose } from './yardGeometry';
import {
  TrackProximityIndex,
  clippedBallastProfile,
  evaluateMergedRail,
  hermiteBlendLine,
  lineTangent,
  shapedRailProfile,
  snapPointToLine,
  splitActiveRuns,
  trimmedSleeperSpan,
  type TangentJoin,
} from './trackMerge';

export interface DepotFrame {
  camera: THREE.Vector3;
  elapsedSec: number;
  /** Train position on the yard route, or null on the other routes. */
  yardS: number | null;
  /** The yard is kept for a rescue: the washer and the signals of the other way out are off. */
  rescue?: boolean;
  /** Muttom northbound starter signal is held at red. */
  starterRed: boolean;
  interlocking: Pick<YardInterlocking, 'signals'>;
  /** Train position and signals on the way out of the yard, or null on the other routes. */
  exit: { s: number; interlocking: YardInterlocking } | null;
}

export interface DepotSystem {
  group: THREE.Group;
  /** Areas the random scenery must leave empty. */
  exclusionZones: Array<{ x: number; z: number; r: number }>;
  /** Opens the main viaduct's edge wall for the turnout and levels the ground under the yard. */
  fitIntoWorld: (scene: THREE.Object3D, viaduct: THREE.Object3D) => void;
  /** The stretch of the main viaduct's edge wall that makes way for the yard tracks. */
  wallOpening: WallOpening;
  /** Opens the edge wall in a piece of viaduct built later, if the turnout runs through it. */
  openViaduct: (piece: THREE.Object3D, fromS: number, toS: number) => void;
  openViaductSteps: (piece: THREE.Object3D, fromS: number, toS: number) => Generator<void, void>;
  update: (f: DepotFrame) => void;
  setWeather: (mode: WeatherMode) => void;
  /** Whether the small things on the ramp's deck are drawn. */
  setKit: (on: boolean) => void;
  dispose: () => void;
}

/** Ground level inside the fence. */
const GROUND_Y = 0.24;
/** Half the rail gauge plus half a rail head. */
const RAIL_X = 0.7525;
const YARD_CENTRE = new THREE.Vector3(-900, 0, 3620);
const SPUR_CENTRE = new THREE.Vector3(-1400, 0, 3960);
const HIDE_M = 1750;

/** The yard's own axes: u runs along the stabling lines (north-east), n across them (south-east). */
const at = (u: number, n: number): PathPoint => ({ x: 0.747 * u + 0.665 * n, z: -0.665 * u + 0.747 * n });
const YARD_YAW = Math.atan2(0.747, -0.665);

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function speckle(base: string, lo: number, span: number, tint: [number, number, number], count: number): THREE.CanvasTexture {
  const tex = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    let seed = 2026;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const v = lo + Math.floor(rand() * span);
      ctx.fillStyle = `rgb(${v + tint[0]},${v + tint[1]},${v + tint[2]})`;
      ctx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 3, 2 + rand() * 3);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function solarTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#12294a';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#7f9cc4';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 256; i += 32) {
      ctx.strokeRect(i, 0, 32, 64);
      ctx.strokeRect(i, 64, 32, 64);
      ctx.strokeRect(i, 128, 32, 64);
      ctx.strokeRect(i, 192, 32, 64);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function cladTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    for (let x = 0; x < 64; x += 8) ctx.fillRect(x, 0, 2, 64);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** `opts.railway`: draw the Indian Railways tracks under the spur here, when nothing else does. */
export function* buildMuttomDepotSteps(main: TrackSpline, route: YardRoute, opts: { railway: boolean; trains: MetroTrainKit; track: TrackMaterials; exit: YardExit }): Generator<void, DepotSystem> {
  const group = new THREE.Group();
  group.name = 'muttom-yard';
  const spurGroup = new THREE.Group();
  const yardGroup = new THREE.Group();
  group.add(spurGroup, yardGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const tex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const std = (p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial(p);
    materials.push(m);
    return m;
  };
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const addBucket = (parent: THREE.Group, b: Bucket, mat: THREE.Material): THREE.Mesh | null => {
    if (b.empty) return null;
    const m = new THREE.Mesh(geo(b.build()), mat);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const DS = THREE.DoubleSide;
  const cladTex = tex(cladTexture());
  const concreteMat = opts.track.concrete.clone();
  concreteMat.side = DS;
  materials.push(concreteMat);
  const apronMat = std({ map: tex(speckle('#a9aaa4', 158, 22, [0, 0, -4], 900)), roughness: 0.55, side: DS });
  const ballastMat = std({ map: tex(speckle('#77726a', 82, 66, [4, 0, -8], 4200)), roughness: 0.97, side: DS });
  const earthMat = std({ map: tex(speckle('#77785c', 104, 26, [2, 6, -20], 3600)), roughness: 1, side: DS });
  const pavingMat = std({ color: 0x8d8f8c, roughness: 0.93, side: DS });
  const sleeperMat = std({ color: 0xa3a19a, roughness: 0.92 });
  const thirdRailMat = std({ map: tex(grimeMap(0.25, 2)), color: 0xd8d3c4, roughness: 0.6 });
  const blueMat = std({ map: cladTex, color: 0x3f79b5, roughness: 0.55, metalness: 0.2, side: DS });
  const paleMat = std({ color: 0xe4e2da, roughness: 0.82, side: DS });
  const washPanelMat = std({ color: 0xc3c9c8, roughness: 0.6, side: DS });
  const roofMat = std({ map: cladTex, color: 0xaeb9c0, roughness: 0.55, metalness: 0.3, side: DS });
  const solarMat = std({ map: tex(solarTexture()), roughness: 0.3, metalness: 0.4, side: DS });
  const steelMat = std({ map: tex(grimeMap(0.5)), color: 0x8e999f, roughness: 0.55, metalness: 0.55 });
  const glassMat = std({ color: 0x1f4a57, roughness: 0.16, metalness: 0.6, emissive: new THREE.Color(0xffd79a) });
  const lampMat = std({ color: 0xfff8dc, emissive: new THREE.Color(0xffe6b8) });
  const redMat = std({ color: 0xd03a32, roughness: 0.55 });
  // Surfaces the floodlights reach: a faint glow at night stands in for dozens of real lights
  const floodlit = [ballastMat, earthMat, blueMat, paleMat, pavingMat, sleeperMat];
  for (const m of floodlit) {
    m.emissive.copy(m.color).multiply(new THREE.Color(0xffe9c8));
    m.emissiveMap = m.map;
  }
  // Canopies the train runs under turn see-through when the camera is above them
  const canopyMats = [
    std({ map: solarMat.map, roughness: 0.3, metalness: 0.4, side: DS }),
    std({ color: 0x9aa5ab, roughness: 0.6, metalness: 0.35, side: DS }),
  ];

  // ---------------------------------------------------------------- track centrelines
  const spline = route.spline;
  const mainNorthAt = (s: number) => {
    const p = main.sampleOffset(s, -main.getTrackCentreAt(s));
    return { x: p.x, y: p.y, z: p.z, rx: -p.pose.rx, rz: -p.pose.rz, yaw: Math.atan2(-p.pose.tx, -p.pose.tz) };
  };
  const driveFrom = spurStartS(main, route);
  const drive: Line = {
    name: 'drive',
    lengthM: spline.totalLengthM - driveFrom,
    at: (d) => spline.sampleAt(driveFrom + d),
  };
  const mainNorthFrom = route.worldS(driveFrom) + 10;
  const mainNorthTo = Math.max(0, route.worldS(driveFrom + 120) - 10);
  const mainNorth: Line = {
    name: 'mainNorth',
    lengthM: Math.max(10, mainNorthFrom - mainNorthTo),
    at: (d) => mainNorthAt(mainNorthFrom - d),
  };
  const planLine = (name: string, lines: PathPoint[][], yAt: (x: number, z: number) => number, sigma = 6): Line => {
    const p = buildPlanPath(lines, sigma);
    return {
      name,
      lengthM: p.lengthM,
      at: (d) => {
        const q = p.at(d);
        return { x: q.x, y: yAt(q.x, q.z), z: q.z, rx: q.rx, rz: q.rz, yaw: Math.atan2(q.tx, q.tz) };
      },
    };
  };
  // The second track on the ramp, by which trains leave the yard
  const second = buildYardSouth(route);
  const southRaw: Line = {
    name: 'south',
    lengthM: second.plan.lengthM,
    at: (d) => {
      const q = second.plan.at(d);
      return { x: q.x, y: second.yAt(d), z: q.z, rx: q.rx, rz: q.rz, yaw: Math.atan2(q.tx, q.tz) };
    },
  };
  const branchStartD = route.turnoutS + 18 - driveFrom;
  const driveAtBranch = drive.at(branchStartD);
  const driveT = lineTangent(driveAtBranch);
  const south = hermiteBlendLine(southRaw, {
    start: { x: driveAtBranch.x, y: driveAtBranch.y, z: driveAtBranch.z, tx: driveT.tx, tz: driveT.tz },
    leadM: 22,
  });

  // Build ground tracks in topological parent-before-child order so every turnout merges tangentially
  const GROUND_ORDER: YardTrackName[] = [
    'yardNorth', 'workshop1', 'throatB', 'workshopLead',
    'inspect1', 'inspect2', 'inspect3',
    'workshop2', 'workshop3', 'testTrack', 'testLink',
    'sideLine', 'shed2', 'shed1', 'shed3', 'shed4', 'shed5', 'shed6', 'shed7',
    'stable7', 'stable4', 'stable5', 'stable6', 'stable3', 'stable2',
  ];
  const snappedLines: Line[] = [drive, south];
  const findJoin = (pt: LinePose, rawDir: { tx: number; tz: number }): TangentJoin | undefined => {
    let best: ReturnType<typeof snapPointToLine> | null = null;
    for (const parent of snappedLines) {
      const s = snapPointToLine(parent, pt.x, pt.z, 2);
      if (s.dist < 2.8 && (!best || s.dist < best.dist)) best = s;
    }
    if (!best) return undefined;
    const sign = best.tx * rawDir.tx + best.tz * rawDir.tz >= 0 ? 1 : -1;
    return { x: best.x, y: YARD_RAIL_Y, z: best.z, tx: best.tx * sign, tz: best.tz * sign };
  };
  const groundLines: Line[] = GROUND_ORDER.map((name) => {
    const pts = yardTrackPoints(name);
    const raw = planLine(name, [name === 'yardNorth' ? pts.slice(1) : pts], () => YARD_RAIL_Y);
    const p0 = raw.at(0);
    const p1 = raw.at(raw.lengthM);
    const start = findJoin(p0, lineTangent(p0));
    const end = findJoin(p1, lineTangent(p1));
    const line = hermiteBlendLine(raw, { start, end, leadM: 22 });
    snappedLines.push(line);
    return line;
  });
  const lines: Line[] = snappedLines;
  const byName = new Map(lines.map((l) => [l.name, l]));

  // Grid of centreline points for quick "how close is the nearest track" questions
  const CELL = 6;
  const cells = new Map<number, Array<{ x: number; z: number; line: number }>>();
  const cellKey = (cx: number, cz: number): number => (cx + 2000) * 8192 + cz + 2000;
  lines.forEach((l, li) => {
    for (let d = 0; d <= l.lengthM; d += 0.5) {
      const p = l.at(d);
      const k = cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      let c = cells.get(k);
      if (!c) cells.set(k, (c = []));
      c.push({ x: p.x, z: p.z, line: li });
    }
  });
  /** Distance to the nearest track centre (up to 6 m), optionally leaving one line out. */
  const trackDist = (x: number, z: number, skip = -1): number => {
    let best = 36;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const p of cells.get(cellKey(cx + i, cz + j)) ?? []) {
          if (p.line !== skip) best = Math.min(best, (p.x - x) ** 2 + (p.z - z) ** 2);
        }
      }
    }
    return Math.sqrt(best);
  };

  const deckPts = Array.from({ length: 95 }, (_, i) => {
    const s = route.turnoutFwdS - 300 + i * 5;
    return { ...main.sampleAt(s), half: main.getTrackCentreAt(s) / 2 };
  });
  /** Distance to the side of the main viaduct's centre line. */
  const deckLateral = (x: number, z: number): number => {
    let best = Infinity;
    let lat = 0;
    for (const p of deckPts) {
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d2 < best) {
        best = d2;
        lat = Math.abs((x - p.x) * p.rx + (z - p.z) * p.rz + p.half);
      }
    }
    return Math.max(lat, best > 2500 ? 50 : 0);
  };

  // ---------------------------------------------------------------- rails, sleepers, ballast
  const spurB = { concrete: new Bucket(), apron: new Bucket(), steel: new Bucket() };
  const yardB = {
    ballast: new Bucket(), paving: new Bucket(), rail: new Bucket(), web: new Bucket(), third: new Bucket(),
    concrete: new Bucket(), blue: new Bucket(), pale: new Bucket(), roof: new Bucket(), solar: new Bucket(),
    steel: new Bucket(), glass: new Bucket(), lamp: new Bucket(), red: new Bucket(),
    canopyTop: new Bucket(), canopySteel: new Bucket(),
  };
  const headProfileZero: Array<[number, number]> = [[-0.036, 0.02], [-0.036, 0.063], [0.036, 0.063], [0.036, 0.02]];
  const webProfileZero: Array<[number, number]> = [[-0.07, -0.08], [-0.02, -0.05], [-0.02, 0.022], [0.02, 0.022], [0.02, -0.05], [0.07, -0.08]];

  const sleepers: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const laidIndex = new TrackProximityIndex(10);
  /** Ballasted track at yard level, merged cleanly against earlier tracks. */
  const layTrack = (l: Line, li: number, d0: number, d1: number): void => {
    if (d1 - d0 < 1) return;
    // Dense steps near junctions/crossings so turnout leads and clipped edges stay smooth
    const steps: number[] = [d0];
    let cur = d0;
    while (cur < d1 - 0.01) {
      const p = l.at(cur);
      const t = lineTangent(p);
      const nearEnd = cur - d0 < 30 || d1 - cur < 30;
      const nearOther = laidIndex.nearestTrack(p.x, p.z, p.rx, p.rz, t.tx, t.tz, li)?.dist ?? 99;
      const step = nearEnd || nearOther < 4.5 ? 1.25 : 5;
      cur = Math.min(d1, cur + step);
      steps.push(cur);
    }

    for (const c of [-RAIL_X, RAIL_X]) {
      const shapeAt = (d: number) => {
        const p = l.at(d);
        const t = lineTangent(p);
        const q = laidIndex.nearestRail(p.x + p.rx * c, p.z + p.rz * c, p.rx, p.rz, t.tx, t.tz, RAIL_X, li);
        return evaluateMergedRail(q?.lat ?? null, q?.dist ?? Infinity, q?.sinAngle ?? 0);
      };
      for (const run of splitActiveRuns(steps, (d) => shapeAt(d).keep)) {
        yardB.rail.ribbon(l, run[0], run[run.length - 1], 1.25, (d) => shapedRailProfile(headProfileZero, c, shapeAt(d)), { steps: run });
        yardB.web.ribbon(l, run[0], run[run.length - 1], 1.25, (d) => shapedRailProfile(webProfileZero, c, shapeAt(d)), { steps: run });
      }
    }

    // Third rail: omit short isolated stubs inside complex switchwork/throat crossings
    const thirdOpen = (d: number): boolean => {
      const p = l.at(d);
      return trackDist(p.x + p.rx * 1.08, p.z + p.rz * 1.08, li) > 2.15;
    };
    for (const run of splitActiveRuns(steps, thirdOpen)) {
      if (run[run.length - 1] - run[0] < 12) continue;
      yardB.third.ribbon(l, run[0], run[run.length - 1], 2.5, [[1.02, 0.1], [1.02, 0.2], [1.14, 0.2], [1.14, 0.1]], {
        closed: true,
        steps: run,
      });
    }

    const ballastAt = (d: number) => {
      const p = l.at(d);
      const t = lineTangent(p);
      const q = laidIndex.nearestTrack(p.x, p.z, p.rx, p.rz, t.tx, t.tz, li);
      return clippedBallastProfile(q?.lat ?? null, q?.sinAngle ?? 0, 1.6, 2.3, -0.1, GROUND_Y - YARD_RAIL_Y);
    };
    for (const run of splitActiveRuns(steps, (d) => ballastAt(d) !== null)) {
      yardB.ballast.ribbon(
        l,
        run[0],
        run[run.length - 1],
        2.5,
        (d) => ballastAt(d) ?? [[-2.3, GROUND_Y - YARD_RAIL_Y], [-1.6, -0.1], [1.6, -0.1], [2.3, GROUND_Y - YARD_RAIL_Y]],
        { uvPerM: 0.25, steps: run }
      );
    }

    for (let d = d0 + 0.3; d < d1; d += 0.7) {
      const p = l.at(d);
      const t = lineTangent(p);
      const q = laidIndex.nearestTrack(p.x, p.z, p.rx, p.rz, t.tx, t.tz, li);
      const span = trimmedSleeperSpan(q?.lat ?? null, q?.sinAngle ?? 0, 1.2);
      if (!span) continue;
      const w = span[1] - span[0];
      const midR = (span[0] + span[1]) * 0.5;
      dummy.position.set(p.x + p.rx * midR, p.y - 0.15, p.z + p.rz * midR);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(w / 2.4, 1, 1);
      dummy.updateMatrix();
      sleepers.push(dummy.matrix.clone());
    }
    laidIndex.addSampled(li, (d) => l.at(d), Math.max(0, d0 - 15), d1, 1.5);
  };

  // Where each spur track touches down
  const footD = (l: Line): number => {
    for (let d = 0; d < l.lengthM; d += 1) if (l.at(d).y < YARD_RAIL_Y + 0.02) return d;
    return l.lengthM;
  };
  // Both ramp tracks share one wide slab through the washer
  const slabFrom = spline.sampleAt(route.washS - 16);
  const slabTo = spline.sampleAt(route.washS + WASH_LENGTH_M + 16);
  const nearestD = (l: Line, p: { x: number; z: number }): number => {
    let best = Infinity;
    let at = 0;
    for (let d = 0; d < l.lengthM; d += 0.5) {
      const q = l.at(d);
      const d2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d2 < best) {
        best = d2;
        at = d;
      }
    }
    return at;
  };
  const spurs = [drive, south].map((l, i) => ({ l, i, foot: footD(l), slab: [nearestD(l, slabFrom), nearestD(l, slabTo)] }));
  for (const { l, i, foot } of spurs) {
    layTrack(l, i, foot, l.lengthM);
    yield;
  }
  for (const [i, l] of groundLines.entries()) {
    layTrack(l, i + 2, 0, l.lengthM);
    yield;
  }

  // Only the top and the two long sides ever show
  const sleeperGeo = geo(new THREE.BoxGeometry(2.4, 0.16, 0.24));
  const faces = Array.from(sleeperGeo.index!.array);
  sleeperGeo.setIndex([...faces.slice(12, 18), ...faces.slice(24, 36)]);
  sleeperGeo.clearGroups();
  const sleeperMesh = new THREE.InstancedMesh(sleeperGeo, sleeperMat, sleepers.length);
  sleepers.forEach((m, i) => sleeperMesh.setMatrixAt(i, m));
  yardGroup.add(sleeperMesh);

  // Buffer stops at the dead ends
  for (const [l, d] of lines.flatMap((l): Array<[Line, number]> => [[l, 0.6], [l, l.lengthM - 0.6]])) {
    const e = l.at(d);
    if (e.y > YARD_RAIL_Y + 0.02 || trackDist(e.x, e.z, lines.indexOf(l)) < 2) continue;
    yardB.red.box(e.x, YARD_RAIL_Y + 0.55, e.z, 2.3, 0.42, 0.35, e.yaw);
    for (const c of [-0.75, 0.75]) yardB.steel.box(e.x + e.rx * c, YARD_RAIL_Y - 0.1, e.z + e.rz * c, 0.18, 0.9, 1, e.yaw);
  }

  // ---------------------------------------------------------------- spur viaduct
  /** The walls of the washer's slab, which the rain marks like those of the ramp. */
  const slabWalls = new GeoBatch();
  for (const { l, i, slab } of spurs) {
    const dy = i * 0.006;
    // Washer slab: open outer edge with a railing, solid wall below, closed off at both ends
    const edge = i === 0 ? -5.3 : 4.4;
    const inside = i === 0 ? 4.6 : -4.6;
    const top: Array<[number, number]> = [[Math.min(edge, inside), -0.29 - dy], [Math.max(edge, inside), -0.29 - dy]];
    spurB.apron.ribbon(l, slab[0], slab[1], 2.5, top, { uvPerM: 0.2 });
    const n = Math.ceil((slab[1] - slab[0]) / 2.5);
    const along = Array.from({ length: n + 1 }, (_, k) => slab[0] + ((slab[1] - slab[0]) * k) / n);
    slabWalls.ribbon('concrete', { sampleAt: l.at }, along, (d) => {
      const wall: Profile = [[edge, -0.29], [edge, -l.at(d).y]];
      return edge > 0 ? wall : wall.reverse();
    }, { rainRunM: WALL_RUN_M });
    for (const h of [0.35, 0.85]) {
      spurB.steel.ribbon(l, slab[0], slab[1], 2.5, [[edge - 0.03, h], [edge - 0.03, h + 0.06], [edge + 0.03, h + 0.06], [edge + 0.03, h]], { closed: true });
    }
    for (let d = slab[0]; d <= slab[1]; d += 2.5) {
      const p = l.at(d);
      spurB.steel.box(p.x + p.rx * edge, p.y - 0.3, p.z + p.rz * edge, 0.06, 1.2, 0.06, p.yaw);
    }
    for (const d of slab) {
      const p = l.at(d);
      const pt = (r: number, y: number): number[] => [p.x + p.rx * r, y, p.z + p.rz * r];
      spurB.concrete.quad(pt(edge, 0), pt(inside, 0), pt(inside, p.y - 0.3), pt(edge, p.y - 0.3));
      // Railing along the slab's end, outside the track
      const mid = (edge + Math.sign(edge) * 2.4) / 2;
      const w = Math.abs(edge) - 2.4;
      for (const h of [0.35, 0.85]) spurB.steel.box(p.x + p.rx * mid, p.y + h, p.z + p.rz * mid, w, 0.06, 0.06, p.yaw);
    }
  }

  const railPts = MAINLINE_RAIL.flatMap((l) => {
    const p = buildPlanPath([l.map(([x, z]) => ({ x, z }))], 8, 4);
    return p.pts;
  });
  const railClear = (x: number, z: number, m: number): boolean => railPts.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > m * m);
  yield;
  const spur = buildYardSpur(
    {
      drive,
      south,
      mainNorth,
      branchStartD,
      driveFoot: spurs[0].foot,
      southFoot: spurs[1].foot,
      slab: [spurs[0].slab[0], spurs[0].slab[1]],
      deckLateral,
      trackDist,
      pierClear: (x, z) => railClear(x, z, 6.2),
    },
    opts.track
  );
  spurGroup.add(spur.group);
  yield;

  // Indian Railways double track under the spur
  if (opts.railway) MAINLINE_RAIL.forEach((r) => {
    const l = planLine('ir', [r.map(([x, z]) => ({ x, z }))], () => 0.62, 8);
    yardB.ballast.ribbon(l, 0, l.lengthM, 8, [[-3, -0.62], [-1.9, -0.09], [1.9, -0.09], [3, -0.62]], { uvPerM: 0.2 });
    // Broad gauge: 1676 mm
    for (const c of [-0.875, 0.875]) {
      yardB.rail.ribbon(l, 0, l.lengthM, 8, headProfileZero.map(([x, u]) => [c + x, u]));
      yardB.web.ribbon(l, 0, l.lengthM, 8, webProfileZero.map(([x, u]) => [c + x, u]));
    }
  });

  // ---------------------------------------------------------------- ground and fence
  const fence = YARD_BOUNDARY.slice(0, -1).map(([x, z]) => ({ x, z }));
  // The polygon's western corner reaches under the main road; the ground plane starts past the spur
  const groundB = new Bucket();
  groundB.polygon(fence, GROUND_Y - 0.02, 0.16);
  addBucket(yardGroup, groundB, earthMat);
  fence.forEach((a, i) => {
    const b = fence[(i + 1) % fence.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.ceil(len / 4);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (trackDist(x, z) < 5 || !railClear(x, z, 5)) continue;
      yardB.pale.box(x, 0, z, 0.22, 2.3, len / n + 0.02, Math.atan2(b.x - a.x, b.z - a.z));
    }
  });

  yield;
  // ---------------------------------------------------------------- buildings
  const blocks: Array<{ x: number; z: number; r: number }> = [];
  const wallRun = (a: PathPoint, b: PathPoint, y0: number, h: number, bucket: Bucket): void => {
    // Walls open automatically where a track goes through
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.round(len / 1.1));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const open = trackDist(x, z) < 2.65;
      bucket.box(x, open ? y0 + 5.6 : y0, z, 0.25, open ? h - 5.6 : h, len / n, Math.atan2(b.x - a.x, b.z - a.z), 0.5);
    }
  };
  interface Footprint { a: PathPoint; b: PathPoint; w: number }
  /** Corners of a rectangle given by its long axis a-b and width. */
  const corners = ({ a, b, w }: Footprint): PathPoint[] => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const h = w / 2;
    return [
      { x: a.x + nx * h, z: a.z + nz * h },
      { x: b.x + nx * h, z: b.z + nz * h },
      { x: b.x - nx * h, z: b.z - nz * h },
      { x: a.x - nx * h, z: a.z - nz * h },
    ];
  };
  const axis = (f: Footprint) => ({
    x: (f.a.x + f.b.x) / 2,
    z: (f.a.z + f.b.z) / 2,
    len: Math.hypot(f.b.x - f.a.x, f.b.z - f.a.z),
    yaw: Math.atan2(f.b.x - f.a.x, f.b.z - f.a.z),
  });
  const footprint = (u0: number, u1: number, n0: number, n1: number): Footprint => ({
    a: at(u0, (n0 + n1) / 2),
    b: at(u1, (n0 + n1) / 2),
    w: n1 - n0,
  });

  /** Train shed: clad walls that open for the tracks, flat roof with solar panels. */
  const shed = (f: Footprint, h: number): void => {
    const c = corners(f);
    c.forEach((p, i) => wallRun(p, c[(i + 1) % 4], GROUND_Y, h, yardB.blue));
    const m = axis(f);
    yardB.paving.box(m.x, GROUND_Y, m.z, f.w - 0.4, 0.34, m.len - 0.4, m.yaw);
    yardB.roof.box(m.x, GROUND_Y + h, m.z, f.w + 1.2, 0.5, m.len + 1.2, m.yaw, 0.3);
    yardB.solar.box(m.x, GROUND_Y + h + 0.62, m.z, f.w - 3, 0.08, m.len - 4, m.yaw, 0.12);
    for (let k = 0; k < m.len / 9; k++) {
      const t = (k + 0.5) / Math.ceil(m.len / 9);
      yardB.lamp.box(f.a.x + (f.b.x - f.a.x) * t, GROUND_Y + h - 0.5, f.a.z + (f.b.z - f.a.z) * t, f.w * 0.7, 0.1, 0.3, m.yaw);
    }
    blocks.push({ x: m.x, z: m.z, r: Math.hypot(m.len, f.w) / 2 });
  };

  /** Open solar canopy; columns only stand where every track is well clear of them. */
  const canopy = (f: Footprint, h: number, overTrain: boolean): void => {
    const m = axis(f);
    const top = overTrain ? yardB.canopyTop : yardB.solar;
    const frame = overTrain ? yardB.canopySteel : yardB.steel;
    top.box(m.x, GROUND_Y + h + 0.4, m.z, f.w, 0.1, m.len, m.yaw, 0.12);
    const [p0, p1, p2, p3] = corners(f);
    const rows = Math.max(2, Math.round(m.len / 7));
    for (let r = 0; r <= rows; r++) {
      const t = 0.02 + (0.96 * r) / rows;
      const a = { x: p0.x + (p1.x - p0.x) * t, z: p0.z + (p1.z - p0.z) * t };
      const b = { x: p3.x + (p2.x - p3.x) * t, z: p3.z + (p2.z - p3.z) * t };
      frame.box((a.x + b.x) / 2, GROUND_Y + h, (a.z + b.z) / 2, f.w, 0.4, 0.22, m.yaw);
      let last = -99;
      for (let k = 0; k <= f.w; k += 0.2) {
        const x = a.x + ((b.x - a.x) * k) / f.w;
        const z = a.z + ((b.z - a.z) * k) / f.w;
        if (k - last < 8 || trackDist(x, z) < 2.12) continue;
        yardB.steel.box(x, GROUND_Y, z, 0.22, h, 0.22, m.yaw);
        last = k;
      }
      if (r % 2 === 0) yardB.lamp.box((a.x + b.x) / 2, GROUND_Y + h - 0.12, (a.z + b.z) / 2, f.w * 0.6, 0.08, 0.16, m.yaw);
    }
  };

  // Main sheds beside the stabling lines
  shed(footprint(-2803, -2719, 2061, 2089), 9);
  shed(footprint(-2803, -2637, 2089, 2112.6), 9);
  // Solar canopies over the stabling lines, the throat and the approach
  canopy(footprint(-2800, -2637, 2114, 2145), 8.2, true);
  canopy(footprint(-2963, -2935, 2075, 2110), 7.8, true);
  canopy(footprint(-3088, -2966, 2092, 2107), 7.4, true);
  canopy({ a: { x: -1080, z: 3800 }, b: { x: -999, z: 3716 }, w: 31 }, 7.6, false);
  canopy({ a: { x: -1013, z: 3658 }, b: { x: -880, z: 3550 }, w: 15 }, 4.2, false);
  // Workshop
  shed({ a: { x: -1191, z: 3903.5 }, b: { x: -1085, z: 3809 }, w: 30 }, 11);

  /** Plain building with window bands and, optionally, solar panels. */
  const block = (x: number, z: number, w: number, l: number, h: number, yaw: number, solar = false): void => {
    yardB.pale.box(x, 0, z, w, h, l, yaw);
    yardB.roof.box(x, h, z, w + 0.8, 0.35, l + 0.8, yaw, 0.3);
    for (let y = 1.3; y + 1.6 < h; y += 3.4) yardB.glass.box(x, y, z, w + 0.12, 1.5, l + 0.12, yaw);
    // Corner piers break the window bands into bays
    for (let k = -Math.floor(l / 9); k <= Math.floor(l / 9); k++) {
      const o = (k * 4.4 * l) / (Math.floor(l / 9) * 9 + 4);
      yardB.pale.box(x + Math.sin(yaw) * o, 0, z + Math.cos(yaw) * o, w + 0.3, h, 0.9, yaw);
    }
    if (solar) yardB.solar.box(x, h + 0.5, z, w - 1.5, 0.08, l - 1.5, yaw, 0.12);
    blocks.push({ x, z, r: Math.hypot(w, l) / 2 });
  };
  const offices = at(-3177, 2120.5);
  block(offices.x, offices.z, 14, 60, 8, YARD_YAW, true);
  block(-898, 3652, 9, 20, 5, YARD_YAW);
  block(-1112, 3866, 11, 32, 7, Math.atan2(106, -94.5));
  block(-1252, 3945, 36, 38, 15, YARD_YAW, true);
  block(-1285, 4003, 28, 32, 10, YARD_YAW, true);
  block(-1213, 3909, 24, 26, 8, YARD_YAW);
  block(-1338, 3961, 20, 22, 7, YARD_YAW);
  // Offices along the workshop wall that faces the washer
  {
    const yaw = Math.atan2(106, -94.5);
    const ax = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const n = { x: -ax.z, z: ax.x };
    block(-1191 + ax.x * 60 - n.x * 19.4, 3903.5 + ax.z * 60 - n.z * 19.4, 7.6, 106, 7, yaw);
  }
  // Washer's pump room, water tank and service road on the fence side of the ramp
  {
    const p = spline.sampleAt(route.washS + 4);
    block(p.x - p.rx * 19, p.z - p.rz * 19, 9, 14, 5, p.yaw);
    const tank = new THREE.Mesh(geo(new THREE.CylinderGeometry(2.4, 2.4, 2.6, 20)), std({ color: 0x2b3135, roughness: 0.7 }));
    const q = spline.sampleAt(route.washS + 19);
    tank.position.set(q.x - q.rx * 18, 1.3, q.z - q.rz * 18);
    yardGroup.add(tank);
    const road: Line = { name: 'road', lengthM: 200, at: (d) => ({ ...spline.sampleAt(route.washS - 60 + d), y: GROUND_Y + 0.02 }) };
    yardB.paving.ribbon(road, 0, 200, 5, [[-11.6, 0], [-7, 0]]);
  }
  // Small shed over the line beside the main sheds (use unknown)
  {
    const f = { a: { x: -767, z: 3445 }, b: { x: -748, z: 3421 }, w: 9 };
    const c = corners(f);
    c.forEach((p, i) => wallRun(p, c[(i + 1) % 4], GROUND_Y, 7, yardB.blue));
    const m = axis(f);
    yardB.roof.box(m.x, GROUND_Y + 7, m.z, f.w + 0.6, 0.35, m.len + 0.6, m.yaw, 0.3);
  }

  // Ground-mounted solar fields
  const solarField = (x: number, z: number, w: number, l: number): void => {
    for (let k = -Math.floor(l / 2 / 5); k <= Math.floor(l / 2 / 5); k++) {
      const c = Math.cos(0.18);
      const s = Math.sin(0.18);
      const z0 = z + k * 5;
      if (trackDist(x - w / 2, z0) < 4 || trackDist(x, z0) < 4 || trackDist(x + w / 2, z0) < 4) continue;
      if (!insidePolygon(x - w / 2, z0, fence) || !insidePolygon(x + w / 2, z0, fence)) continue;
      const y = GROUND_Y + 1.1;
      yardB.solar.quad(
        [x - w / 2, y - 1.6 * s, z0 + 1.6 * c], [x + w / 2, y - 1.6 * s, z0 + 1.6 * c],
        [x + w / 2, y + 1.6 * s, z0 - 1.6 * c], [x - w / 2, y + 1.6 * s, z0 - 1.6 * c], w * 0.12, 0.4
      );
      for (let px = -w / 2 + 2; px < w / 2; px += 8) yardB.steel.box(x + px, GROUND_Y - 0.05, z0, 0.1, 1.15, 0.1);
    }
    blocks.push({ x, z, r: Math.hypot(w, l) / 2 });
  };
  solarField(-1047, 3480, 40, 44);
  solarField(-860, 3462, 60, 26);
  solarField(-862, 3506, 44, 34);
  solarField(-990, 3600, 46, 50);
  solarField(-1078, 3568, 36, 60);
  solarField(-1150, 3738, 44, 24);
  solarField(-1112, 3650, 60, 60);
  solarField(-1058, 3668, 34, 40);

  // Floodlight masts
  const masts = [
    [-3020, 2126], [-2935, 2128], [-2880, 2136], [-2826, 2150], [-2826, 2056], [-2905, 2064], [-3010, 2070],
    [-3100, 2084], [-3190, 2142], [-3270, 2150], [-3300, 2085], [-2960, 2150], [-2740, 2152], [-2660, 2152],
  ]
    .map(([u, n]) => at(u, n))
    .filter((p) => trackDist(p.x, p.z) > 3 && insidePolygon(p.x, p.z, fence));
  for (const p of masts) {
    yardB.steel.box(p.x, 0, p.z, 0.35, 18, 0.35, YARD_YAW);
    yardB.steel.box(p.x, 18, p.z, 2.8, 0.2, 0.5, YARD_YAW);
    yardB.lamp.box(p.x, 17.6, p.z, 2.6, 0.4, 0.7, YARD_YAW);
  }

  const slabSides = slabWalls.build({ concrete: opts.track.concrete });
  slabSides.traverse((o) => o instanceof THREE.Mesh && geo(o.geometry as THREE.BufferGeometry));
  spurGroup.add(slabSides);
  addBucket(spurGroup, spurB.concrete, concreteMat);
  addBucket(spurGroup, spurB.apron, apronMat);
  addBucket(spurGroup, spurB.steel, steelMat);
  addBucket(yardGroup, yardB.ballast, ballastMat);
  addBucket(yardGroup, yardB.paving, pavingMat);
  addBucket(yardGroup, yardB.rail, opts.track.railHead);
  addBucket(yardGroup, yardB.web, opts.track.railWeb);
  addBucket(yardGroup, yardB.third, thirdRailMat);
  addBucket(yardGroup, yardB.concrete, concreteMat);
  addBucket(yardGroup, yardB.blue, blueMat);
  addBucket(yardGroup, yardB.pale, paleMat);
  addBucket(yardGroup, yardB.roof, roofMat);
  addBucket(yardGroup, yardB.solar, solarMat);
  addBucket(yardGroup, yardB.steel, steelMat);
  addBucket(yardGroup, yardB.glass, glassMat);
  addBucket(yardGroup, yardB.lamp, lampMat);
  addBucket(yardGroup, yardB.red, redMat);
  const canopyMeshes = [
    addBucket(yardGroup, yardB.canopyTop, canopyMats[0]),
    addBucket(yardGroup, yardB.canopySteel, canopyMats[1]),
  ];

  // ---------------------------------------------------------------- parked trains
  // [line, distance of the train's middle from the line's dead end]
  const parked: Array<[string, number]> = [
    ['stable2', 47], ['stable3', 52], ['stable5', -47], ['stable6', 50], ['stable7', 48],
    ['shed3', 45], ['shed6', 44], ['workshop1', 50], ['inspect2', 48], ['testTrack', 140],
  ];
  const frames: [THREE.Matrix4[], THREE.Matrix4[], THREE.Matrix4[]] = [[], [], []];
  for (const [name, fromEnd] of parked) {
    const l = byName.get(name)!;
    const mid = fromEnd < 0 ? -fromEnd : l.lengthM - fromEnd;
    COACH_LAYOUT.forEach((c, i) => {
      // Sit each coach on its two bogies, so it follows curved track
      const d = mid + COACH_LAYOUT[1].centre - c.centre;
      const a = l.at(d - HALF_BOGIE_M);
      const b = l.at(d + HALF_BOGIE_M);
      dummy.position.set((a.x + b.x) / 2, YARD_RAIL_Y, (a.z + b.z) / 2);
      dummy.rotation.set(0, Math.atan2(b.x - a.x, b.z - a.z), 0);
      dummy.updateMatrix();
      frames[i].push(dummy.matrix.clone());
    });
  }
  const stabled = opts.trains.createParked(frames);
  yardGroup.add(stabled.group);
  const darkMat = std({ map: tex(dirtyPaint('#14181b', 43, 256, 2)), roughness: 0.9 });

  // ---------------------------------------------------------------- signals and boards
  const lens = geo(new THREE.CircleGeometry(0.14, 16));
  const poleGeo = geo(new THREE.CylinderGeometry(0.06, 0.08, 1, 8));
  poleGeo.translate(0, 0.5, 0);
  const headGeo = geo(new THREE.BoxGeometry(0.44, 1.02, 0.26));
  const boardMat = (t: THREE.Texture): THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial({ map: tex(t) });
    materials.push(m);
    return m;
  };
  const boardBack = new THREE.MeshBasicMaterial({ color: 0x7b8387, side: THREE.BackSide });
  materials.push(boardBack);
  /** Group standing beside the route at `s`, its +z side facing the approaching driver. */
  const post = (s: number, lateral: number, path = spline): THREE.Group => {
    const p = path.sampleAt(s);
    const g = new THREE.Group();
    g.position.set(p.x + p.rx * lateral, p.y, p.z + p.rz * lateral);
    g.rotation.y = p.yaw + Math.PI;
    (path !== spline || s < route.rampFootS ? spurGroup : yardGroup).add(g);
    return g;
  };
  const pole = (g: THREE.Group, y0: number, y1: number): void => {
    const m = new THREE.Mesh(poleGeo, steelMat);
    m.position.y = y0;
    m.scale.y = y1 - y0;
    g.add(m);
  };
  const board = (g: THREE.Group, w: number, h: number, y: number, t: THREE.Texture): void => {
    const shape = geo(new THREE.PlaneGeometry(w, h));
    for (const mat of [boardMat(t), boardBack]) {
      const m = new THREE.Mesh(shape, mat);
      m.position.set(0, y, 0.09);
      g.add(m);
    }
  };
  const plate = (text: string, sub: string, bg: string, fg: string, w = 256, h = 160): THREE.CanvasTexture =>
    canvasTexture(w, h, (ctx) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = fg;
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(h * (sub ? 0.42 : 0.62))}px Inter, sans-serif`;
      ctx.fillText(text, w / 2, sub ? h * 0.38 : h * 0.54, w - 40);
      if (sub) {
        ctx.font = `700 ${Math.round(h * 0.2)}px Inter, "Noto Sans Malayalam", sans-serif`;
        ctx.fillText(sub, w / 2, h * 0.76, w - 40);
      }
      paintGrime(ctx, { seed: w + h + text.length, amount: 0.75 });
    });

  const RED_ON = 0xff3b30;
  const GREEN_ON = 0x2ee86b;
  const OFF = 0x151a1d;
  const makeSignal = (s: number, lateral: number, id: string, base: number, path = spline): ((clear: boolean, shown?: boolean) => void) => {
    const g = post(s, lateral, path);
    pole(g, base, 2.9);
    const head = new THREE.Mesh(headGeo, darkMat);
    head.position.y = 3.3;
    const lamps = [3.55, 3.05].map((y) => {
      const m = new THREE.MeshBasicMaterial({ color: OFF });
      materials.push(m);
      const mesh = new THREE.Mesh(lens, m);
      mesh.position.set(0, y, 0.14);
      g.add(mesh);
      return m;
    });
    g.add(head);
    board(g, 0.5, 0.3, 2.45, plate(id, '', '#f4f6f7', '#10202b', 160, 96));
    return (clear, shown = true) => {
      g.visible = shown;
      lamps[0].color.setHex(clear ? GREEN_ON : OFF);
      lamps[1].color.setHex(clear ? OFF : RED_ON);
    };
  };
  const muttomS = route.stations[1].s;
  const setStarter = makeSignal(muttomS + NOSE_TO_PLATFORM_END_M + SIGNAL_PAST_PLATFORM_M, 1.85, 'MT2', 0.2);
  // The ramp foot signal stands on the ground outside the ramp wall
  const wash = buildTrainWash(spline, route.washS, steelMat, washPanelMat);
  spurGroup.add(wash.group);
  const washBoard = post(route.washS - 24, -3.4);
  pole(washBoard, 0.8, 1.7);
  board(washBoard, 1.1, 0.62, 2, plate('TRAIN WASH', 'ട്രെയിൻ വാഷ്', '#0b5fa5', '#ffffff', 448, 256));
  const setYardSignals = [
    makeSignal(route.rampFootS - 15, -2.85, 'MY1', GROUND_Y - spline.sampleAt(route.rampFootS - 15).y),
    makeSignal(route.throatS - 22, -2.45, 'MY2', GROUND_Y - YARD_RAIL_Y),
  ];

  // On the way out, before the spur joins the main line
  const setExitSignals = opts.exit.signals.map((sig) => makeSignal(sig.s, -1.95, sig.id, 0.2, opts.exit.spline));

  const speedBoard = (s: number, kmh: number, lateral: number): void => {
    const g = post(s, lateral);
    const low = s < route.rampFootS - 1 ? -0.3 : GROUND_Y - YARD_RAIL_Y;
    pole(g, low, 1.95);
    board(g, 0.72, 0.72, 2.25, plate(String(kmh), 'km/h', '#ffd21f', '#14181b', 160, 160));
  };
  speedBoard(route.turnoutS - 4, YARD_LIMITS.spur, -2.02);
  speedBoard(route.rampSlowS, YARD_LIMITS.yard, -2.02);
  speedBoard(route.washSlowS, YARD_LIMITS.washApproach, -2.02);
  speedBoard(route.washS - 5, YARD_LIMITS.wash, -2.02);
  speedBoard(route.washClearS, YARD_LIMITS.yard, -2.02);
  speedBoard(route.canopyS, YARD_LIMITS.stabling, -2.4);

  const name = post(route.rampFootS + 34, -4.2);
  pole(name, GROUND_Y - YARD_RAIL_Y, 2.2);
  board(name, 3.3, 1.1, 2.5, plate('MUTTOM YARD', 'മുട്ടം യാർഡ്', '#0a4a52', '#ffffff', 768, 256));

  const stopPlate = (): THREE.CanvasTexture => plate('3C', 'STOP', '#ffd21f', '#14181b', 160, 200);
  const muttomStop = post(muttomS, -1.85);
  pole(muttomStop, 0.2, 2);
  board(muttomStop, 0.56, 0.7, 2.35, stopPlate());
  const yardStop = post(route.stopS, 2.2);
  pole(yardStop, GROUND_Y - YARD_RAIL_Y, 2);
  board(yardStop, 0.56, 0.7, 2.35, stopPlate());

  // ---------------------------------------------------------------- space kept free of random scenery
  const exclusionZones: Array<{ x: number; z: number; r: number }> = [];
  for (let x = -1480; x <= -490; x += 45) {
    for (let z = 3240; z <= 4180; z += 45) {
      if (insidePolygon(x, z, fence)) exclusionZones.push({ x, z, r: 38 });
    }
  }
  for (const { l, foot } of spurs) {
    for (let d = 0; d < foot; d += 14) {
      const p = l.at(d);
      exclusionZones.push({ x: p.x, z: p.z, r: 16 });
    }
  }
  for (let i = 0; i < railPts.length; i += 4) exclusionZones.push({ x: railPts[i].x, z: railPts[i].z, r: 13 });

  // ---------------------------------------------------------------- per-frame state
  let canopyOpacity = 1;
  function update(f: DepotFrame): void {
    yardGroup.visible = f.camera.distanceTo(YARD_CENTRE) < HIDE_M;
    spurGroup.visible = f.camera.distanceTo(SPUR_CENTRE) < HIDE_M;
    if (!yardGroup.visible && !spurGroup.visible) return;

    if (yardGroup.visible) stabled.update(f.camera);
    if (spurGroup.visible) spur.update(f.camera);
    concreteMat.color.copy(opts.track.concrete.color);
    concreteMat.roughness = opts.track.concrete.roughness;
    // Only on the yard run: on other routes the line's own starter signal stands here
    setStarter(!f.starterRed, f.yardS !== null);
    wash.update(f.rescue ? null : f.yardS, f.elapsedSec);
    f.interlocking.signals.forEach((sig, i) => setYardSignals[i](sig.clear));

    setExitSignals.forEach((set, i) => set(f.exit?.interlocking.signals[i].clear ?? false, !f.rescue));

    const beneath = f.exit ? f.exit.s < opts.exit.canopyClearS + 260 : f.yardS !== null && f.yardS > route.throatS - 60;
    const under = beneath && f.camera.y > 7.5;
    canopyOpacity += ((under ? 0.16 : 1) - canopyOpacity) * 0.08;
    const solid = canopyOpacity > 0.985;
    canopyMats.forEach((m, i) => {
      if (m.transparent === solid) {
        m.transparent = !solid;
        m.depthWrite = solid;
        m.needsUpdate = true;
      }
      m.opacity = solid ? 1 : canopyOpacity;
      if (canopyMeshes[i]) canopyMeshes[i]!.renderOrder = solid ? 0 : 5;
    });
  }

  function setWeather(mode: WeatherMode): void {
    lampMat.emissiveIntensity = isNight(mode) ? 3.4 : isRain(mode) ? 1.6 : 0.1;
    for (const m of floodlit) m.emissiveIntensity = isNight(mode) ? 0.13 : 0;
    glassMat.emissiveIntensity = isNight(mode) ? 0.55 : isRain(mode) ? 0.2 : 0;
  }
  setWeather('day');

  const cutRange: [number, number] = [route.turnoutFwdS - 220, route.turnoutFwdS + 120];
  // The spur runs against the chainage, on the left
  const [takeover, restart] = spur.mainWallOpen.map((p) => chainageBeside(main, p.x, p.z, cutRange[0], cutRange[1]));
  const wallOpening: WallOpening = { side: -1, from: restart, to: takeover, joined: 'to' };
  function fitIntoWorld(scene: THREE.Object3D, viaduct: THREE.Object3D): void {
    cutViaductForTracks(viaduct, main, [drive, south], cutRange);
    flattenTerrain(scene, fence);
  }

  function* openViaductSteps(piece: THREE.Object3D, fromS: number, toS: number): Generator<void, void> {
    if (toS < cutRange[0] || fromS > cutRange[1]) return;
    yield* cutViaductForTracksSteps(piece, main, [drive, south], cutRange);
  }

  function openViaduct(piece: THREE.Object3D, fromS: number, toS: number): void {
    if (toS < cutRange[0] || fromS > cutRange[1]) return;
    cutViaductForTracks(piece, main, [drive, south], cutRange);
  }

  function dispose(): void {
    wash.dispose();
    spur.dispose();
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  }

  return { group, exclusionZones, fitIntoWorld, wallOpening, openViaduct, openViaductSteps, update, setWeather, setKit: spur.setKit, dispose };
}

export const buildMuttomDepot = (...args: Parameters<typeof buildMuttomDepotSteps>): DepotSystem => finish(buildMuttomDepotSteps(...args));
