// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import type { StationData, WeatherMode } from '../types';
import { TRAIN_CONSTANTS } from '../sim/physics';
import { makeConcretePbrSet } from './pbrTextures';
import { CANTILEVER_SPAN, TRUSS_BRIDGE, platformZone, type Zone } from './corridor';
import {
  GeoBatch,
  at,
  canvasTexture,
  disposeGroup,
  frameAt,
  ribbonSteps,
  seededRandom,
  type Profile,
} from './geoKit';

export interface ViaductSystem {
  group: THREE.Group;
  setWeather: (mode: WeatherMode) => void;
  /** Builds and drops detail around the viewpoint. Call every frame with the train's chainage. */
  update: (worldS: number, budget?: number) => void;
  updateSignals: (
    worldS: number,
    targetStationIdx: number,
    holdRedSignal: boolean,
    scoredIndices: Set<number>,
    reversed: boolean
  ) => void;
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

function makeSpeedSignTexture(limitKmh: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#dc2626';
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 50px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(limitKmh), 64, 67);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Hand-painted geometric mural that KMRL uses around the feet of its piers. */
function makePierMuralTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 128, (ctx) => {
    ctx.fillStyle = '#c9c6bd';
    ctx.fillRect(0, 0, 512, 128);
    const rand = seededRandom(5);
    const cols = ['#2fa8a0', '#e8a33a', '#5b9e4d', '#d7d3c6', '#3d7f9c', '#c8653c'];
    for (let i = 0; i < 16; i++) {
      const x = i * 32;
      ctx.fillStyle = cols[Math.floor(rand() * cols.length)];
      ctx.beginPath();
      ctx.moveTo(x, 128);
      ctx.lineTo(x + 32, 128);
      ctx.lineTo(x + (i % 2 ? 32 : 0), 34 + rand() * 40);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(70,62,50,0.16)';
    for (let i = 0; i < 160; i++) ctx.fillRect(rand() * 512, rand() * 128, 2 + rand() * 12, 1 + rand() * 3);
  }, true);
}

interface StarterSignal {
  s: number;
  stationIdx: number;
  reversed: boolean;
  green: THREE.MeshBasicMaterial;
  red: THREE.MeshBasicMaterial;
  group: THREE.Group;
}

interface Chunk {
  from: number;
  to: number;
  far: THREE.Group;
  near: THREE.Group | null;
}

const HALF_GAUGE = 1.435 / 2 + 0.036;
const CHUNK_M = 250;
const NEAR_RANGE_M = 620;
const PIER_SPACING_M = 25;

/**
 * Kochi Metro elevated viaduct: concrete deck on four precast I-girders, round hammerhead piers,
 * ballastless twin standard-gauge track and a covered 750 V DC third rail on the inner side of
 * each track (away from the platforms). A light version of the whole line is always present;
 * full detail is built around the train and dropped behind it.
 */
export function buildViaduct(spline: TrackSpline, stations: StationData[] = []): ViaductSystem {
  const group = new THREE.Group();
  group.name = 'viaduct';
  const total = spline.totalLengthM;
  const centre = (s: number) => -spline.getTrackCentreAt(s) * 0.5;
  const opposite = (s: number) => -spline.getTrackCentreAt(s);

  const concretePbr = makeConcretePbrSet(256);
  for (const t of [concretePbr.map, concretePbr.normalMap, concretePbr.roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  const trackBedTex = makeTrackBedTexture();
  const muralTex = makePierMuralTexture();
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const mats = {
    concrete: std({
      map: concretePbr.map,
      normalMap: concretePbr.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughnessMap: concretePbr.roughnessMap,
      color: 0xc4c1b8,
      roughness: 1,
      metalness: 0,
    }),
    deck: std({ map: concretePbr.map, color: 0xa9a69d, roughness: 0.95, metalness: 0 }),
    plinth: std({ map: concretePbr.map, color: 0xb9b6ac, roughness: 0.92, metalness: 0 }),
    bedFar: std({ map: trackBedTex, color: 0xe2dfd6, roughness: 0.9, metalness: 0 }),
    railHead: std({ color: 0xdfe5ea, roughness: 0.18, metalness: 0.95 }),
    railWeb: std({ color: 0x54382a, roughness: 0.78, metalness: 0.4 }),
    third: std({ color: 0x9a9d9a, roughness: 0.55, metalness: 0.25 }),
    galv: std({ color: 0xa8b0b2, roughness: 0.45, metalness: 0.6 }),
    cable: std({ color: 0x23272a, roughness: 0.8, metalness: 0.1 }),
    mural: std({ map: muralTex, roughness: 0.9, metalness: 0 }),
    lamp: std({ color: 0xfff8dc, emissive: 0xffe7a8, emissiveIntensity: 0.2 }),
    clip: std({ color: 0x2c2724, roughness: 0.7, metalness: 0.5 }),
    bridgeSteel: std({ color: 0xc3c6c0, vertexColors: true, roughness: 0.55, metalness: 0.35 }),
    bridgeDeck: std({ color: 0x7b7f7c, roughness: 0.75, metalness: 0.3 }),
  };

  const platforms = stations.map((st) => platformZone(st, spline));
  const inZone = (z: Zone, s: number) => s >= z.from && s <= z.to;
  type Kind = 'open' | 'station' | 'truss' | 'cantilever';
  const kindAt = (s: number): Kind =>
    platforms.some((z) => inZone(z, s))
      ? 'station'
      : inZone(TRUSS_BRIDGE, s)
        ? 'truss'
        : inZone(CANTILEVER_SPAN, s)
          ? 'cantilever'
          : 'open';
  const zoneEdges = [...platforms, TRUSS_BRIDGE, CANTILEVER_SPAN].flatMap((z) => [z.from, z.to]);

  /** Splits a chunk wherever the structure underneath changes. */
  function sections(from: number, to: number): Array<Zone & { kind: Kind }> {
    const cuts = [from, ...zoneEdges.filter((e) => e > from + 0.01 && e < to - 0.01).sort((a, b) => a - b), to];
    return cuts.slice(0, -1).map((a, i) => ({ from: a, to: cuts[i + 1], kind: kindAt((a + cuts[i + 1]) / 2) }));
  }

  // --- Cross-sections --------------------------------------------------------------------------
  const slab: Profile = [[-4.35, -0.42], [4.35, -0.42], [4.35, -0.7], [-4.35, -0.7]];
  const parapet = (side: 1 | -1): Profile => {
    const p: Profile = [[4.24, 1.02], [4.5, 1.02], [4.62, -0.85], [4.24, -0.85]];
    return side === 1 ? p : p.map(([r, u]) => [-r, u] as [number, number]).reverse();
  };
  const iGirder = (r: number): Profile => [
    [r - 0.4, -0.7], [r + 0.4, -0.7], [r + 0.4, -0.84], [r + 0.11, -1.0], [r + 0.11, -1.85],
    [r + 0.31, -2.02], [r + 0.31, -2.3], [r - 0.31, -2.3], [r - 0.31, -2.02], [r - 0.11, -1.85],
    [r - 0.11, -1.0], [r - 0.4, -0.84],
  ];
  const tube = (r: number, u: number, d = 0.05): Profile => [
    [r - d / 2, u + d / 2], [r + d / 2, u + d / 2], [r + d / 2, u - d / 2], [r - d / 2, u - d / 2],
  ];
  const plinthAt = (r: number): Profile => [[r - 0.3, -0.12], [r + 0.3, -0.12], [r + 0.34, -0.42], [r - 0.34, -0.42]];
  const railWeb = (r: number): Profile => [
    [r - 0.036, 0.056], [r + 0.036, 0.056], [r + 0.036, 0.022], [r + 0.009, 0.004], [r + 0.009, -0.09],
    [r + 0.075, -0.118], [r - 0.075, -0.118], [r - 0.009, -0.09], [r - 0.009, 0.004], [r - 0.036, 0.022],
  ];
  const railTop = (r: number): Profile => [[r - 0.034, 0.062], [r + 0.034, 0.062]];
  const thirdCover = (r: number): Profile => [
    [r - 0.09, 0.24], [r + 0.09, 0.24], [r + 0.1, 0.1], [r + 0.075, 0.1], [r + 0.06, 0.2], [r - 0.06, 0.2],
    [r - 0.075, 0.1], [r - 0.1, 0.1],
  ];
  const contactRail = (r: number): Profile => [[r - 0.035, 0.17], [r + 0.035, 0.17], [r + 0.035, 0.09], [r - 0.035, 0.09]];
  const trough: Profile = [[-0.42, -0.08], [0.42, -0.08], [0.42, -0.42], [-0.42, -0.42]];

  /** Box girder that deepens over its piers and is slim at midspan. */
  const cantDepth = (s: number) => {
    const { from, to } = CANTILEVER_SPAN;
    const pierA = from + 30;
    const pierB = to - 30;
    const d = Math.min(Math.abs(s - pierA), Math.abs(s - pierB));
    const t = Math.min(1, d / ((pierB - pierA) / 2));
    return 1.9 + 3.3 * (1 - t) * (1 - t);
  };
  const cantGirder = (s: number): Profile => {
    const b = -0.7 - cantDepth(s);
    return [[-3.0, -0.7], [3.0, -0.7], [2.4, b], [-2.4, b]];
  };

  const piers: Array<{ s: number; tall: boolean }> = [];
  for (let s = 12; s < total - 12; s += PIER_SPACING_M) {
    if (kindAt(s) !== 'open') continue;
    if ([TRUSS_BRIDGE, CANTILEVER_SPAN].some((z) => s > z.from - 10 && s < z.to + 10)) continue;
    piers.push({ s, tall: false });
  }
  for (const s of [TRUSS_BRIDGE.from - 1.2, TRUSS_BRIDGE.to + 1.2]) piers.push({ s, tall: false });
  for (const s of [CANTILEVER_SPAN.from + 30, CANTILEVER_SPAN.to - 30]) piers.push({ s, tall: true });
  for (const s of [CANTILEVER_SPAN.from - 1, CANTILEVER_SPAN.to + 1]) piers.push({ s, tall: false });

  const hammerhead = (() => {
    const sh = new THREE.Shape();
    sh.moveTo(-4.1, 0);
    sh.lineTo(4.1, 0);
    sh.lineTo(4.1, -0.75);
    sh.lineTo(1.25, -1.75);
    sh.lineTo(-1.25, -1.75);
    sh.lineTo(-4.1, -0.75);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 2.1, bevelEnabled: false });
    g.translate(0, 0, -1.05);
    return g;
  })();
  const column = new THREE.CylinderGeometry(0.95, 0.95, 1, 20, 1, true).translate(0, 0.5, 0);
  const columnFar = new THREE.CylinderGeometry(0.95, 0.95, 1, 7, 1, true).translate(0, 0.5, 0);
  const muralRing = new THREE.CylinderGeometry(0.965, 0.965, 2.4, 20, 1, true).translate(0, 1.2, 0);
  const geometries: THREE.BufferGeometry[] = [hammerhead, column, columnFar, muralRing];

  function addPier(b: GeoBatch, s: number, tall: boolean, far: boolean): void {
    const y = spline.sampleAt(s).y;
    const m = frameAt(spline, s, centre(s), 0);
    const ground = m.clone().multiply(at(0, -y, 0));
    if (tall) {
      const h = y - 0.7 - cantDepth(s);
      b.box('concrete', 4.6, h, 2.4, ground.clone().multiply(at(0, h / 2, 0)));
      return;
    }
    const top = -2.3;
    b.add('concrete', hammerhead, m.clone().multiply(at(0, top, 0)));
    const h = y + top - 1.6;
    b.add('concrete', far ? columnFar : column, ground.clone().multiply(new THREE.Matrix4().makeScale(1, h, 1)));
    if (far) return;
    b.add('mural', muralRing, ground);
    b.box('concrete', 3.4, 0.5, 3.4, ground.clone().multiply(at(0, 0.25, 0)));
  }

  // --- Whole-line light version ----------------------------------------------------------------
  function buildFar(from: number, to: number): THREE.Group {
    const b = new GeoBatch();
    for (const sec of sections(from, to)) {
      const steps = ribbonSteps(spline, sec.from, sec.to, 25);
      if (sec.kind === 'open' || sec.kind === 'cantilever') {
        b.ribbon('concrete', spline, steps, [
          [-4.6, -0.85], [-4.5, 1.02], [-4.24, 1.02], [-4.24, -0.42], [4.24, -0.42], [4.24, 1.02],
          [4.5, 1.02], [4.6, -0.85], [3.6, -2.3], [-3.6, -2.3],
        ], { closed: true, offset: centre });
      } else {
        b.ribbon('deck', spline, steps, slab, { closed: true, offset: centre });
      }
      for (const off of [undefined, opposite]) {
        b.ribbon('bedFar', spline, steps, [[-1.32, -0.05], [1.32, -0.05]], { offset: off, uv: [1 / 2.64, 0.2] });
      }
    }
    for (const p of piers) if (p.s >= from && p.s < to) addPier(b, p.s, p.tall, true);
    return b.build(mats);
  }

  // --- Full detail -----------------------------------------------------------------------------
  function buildNear(from: number, to: number): THREE.Group {
    const b = new GeoBatch();
    for (const sec of sections(from, to)) {
      const steps = ribbonSteps(spline, sec.from, sec.to);
      const C = { closed: true, offset: centre };
      const endCaps = { ...C, caps: true };
      b.ribbon('deck', spline, steps, slab, endCaps);
      if (sec.kind === 'open' || sec.kind === 'cantilever') {
        for (const side of [1, -1] as const) {
          b.ribbon('concrete', spline, steps, parapet(side), endCaps);
          for (const u of [1.3, 1.58, 1.86]) b.ribbon('galv', spline, steps, tube(side * 4.37, u, 0.045), C);
          for (const u of [0.35, 0.5, 0.65]) b.ribbon('cable', spline, steps, tube(side * 4.19, u, 0.07), C);
        }
        for (let s = Math.ceil(sec.from / 2) * 2; s < sec.to; s += 2) {
          for (const side of [1, -1]) {
            b.box('galv', 0.05, 0.86, 0.05, frameAt(spline, s, centre(s) + side * 4.37, 1.45));
          }
        }
        for (let s = Math.ceil(sec.from / 25) * 25; s < sec.to; s += 25) {
          for (const side of [1, -1]) b.box('lamp', 0.1, 0.07, 0.3, frameAt(spline, s, centre(s) + side * 4.18, 0.88));
        }
      }
      if (sec.kind === 'open') {
        for (const r of [-3.3, -1.1, 1.1, 3.3]) b.ribbon('concrete', spline, steps, iGirder(r), C);
      } else if (sec.kind === 'cantilever') {
        const fine: number[] = [];
        for (let s = sec.from; s < sec.to; s += 5) fine.push(s);
        fine.push(sec.to);
        b.ribbon('concrete', spline, fine, cantGirder, endCaps);
      }
      b.ribbon('plinth', spline, steps, trough, C);
      for (const [off, inner] of [[undefined, -1], [opposite, 1]] as const) {
        for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
          b.ribbon('plinth', spline, steps, plinthAt(r), { closed: true, offset: off });
          b.ribbon('railWeb', spline, steps, railWeb(r), { closed: true, offset: off });
          b.ribbon('railHead', spline, steps, railTop(r), { offset: off });
        }
        b.ribbon('third', spline, steps, thirdCover(inner * 1.2), { closed: true, offset: off });
        b.ribbon('railHead', spline, steps, contactRail(inner * 1.2), { closed: true, offset: off });
      }
    }
    for (const p of piers) if (p.s >= from && p.s < to) addPier(b, p.s, p.tall, false);
    if (TRUSS_BRIDGE.from >= from && TRUSS_BRIDGE.from < to) addTruss(b);
    return b.build(mats, ['railHead', 'cable', 'lamp', 'deck']);
  }

  /**
   * The bridge itself is straight and the track curves through it, as on the real span: ten bays,
   * raked end posts, lattice over the tracks, pale grey paint.
   */
  function addTruss(b: GeoBatch): void {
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
    for (const side of [-1, 1]) {
      b.beam(S, P(0, side, low), P(bays, side, low), 0.5, 0.62);
      b.beam(S, P(1, side, high), P(bays - 1, side, high), 0.5, 0.55);
      b.beam(S, P(0, side, low), P(1, side, high), 0.5, 0.5);
      b.beam(S, P(bays, side, low), P(bays - 1, side, high), 0.5, 0.5);
      for (let i = 1; i < bays; i++) {
        b.beam(S, P(i, side, low), P(i, side, high), 0.34, 0.4, 0xf4f6f2);
        // Diagonals fall towards midspan from both ends
        const right2 = i < bays / 2 ? i + 1 : i - 1;
        if (i !== bays / 2) b.beam(S, P(i, side, high), P(right2, side, low), 0.36, 0.3);
      }
      const plate = (i: number, up: number) => {
        const m = new THREE.Matrix4().makeBasis(right, new THREE.Vector3(0, 1, 0), fwd.clone().negate());
        m.setPosition(P(i, side, up).addScaledVector(right, side * 0.27));
        b.box(S, 0.03, 1.15, 1.5, m, 0xb4b8b2);
      };
      for (let i = 0; i <= bays; i++) plate(i, low + 0.25);
      for (let i = 1; i < bays; i++) plate(i, high - 0.25);
      for (const u of [0.2, 0.65, 1.1]) b.beam('galv', P(0, side * 0.93, u), P(bays, side * 0.93, u), 0.05);
    }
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
  const clipGeo = new THREE.BoxGeometry(0.34, 0.05, 0.16);
  const bracketGeo = new THREE.BoxGeometry(0.3, 0.34, 0.07).translate(0, -0.06, 0);
  geometries.push(clipGeo, bracketGeo);
  const clips = new THREE.InstancedMesh(clipGeo, mats.clip, Math.ceil((NEAR_CLIPS_M * 2) / 0.65) * 4 + 8);
  const brackets = new THREE.InstancedMesh(bracketGeo, mats.third, Math.ceil((NEAR_CLIPS_M * 2) / 3) * 2 + 4);
  clips.frustumCulled = brackets.frustumCulled = false;
  clips.receiveShadow = true;
  group.add(clips, brackets);
  let clipsAt = -1e9;
  function placeFastenings(worldS: number): void {
    if (Math.abs(worldS - clipsAt) < 25) return;
    clipsAt = worldS;
    let n = 0;
    const s0 = Math.ceil(Math.max(0, worldS - NEAR_CLIPS_M) / 0.65) * 0.65;
    for (let s = s0; s < Math.min(total, worldS + NEAR_CLIPS_M); s += 0.65) {
      for (const off of [0, opposite(s)]) {
        for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
          if (n < clips.instanceMatrix.count) clips.setMatrixAt(n++, frameAt(spline, s, off + r, -0.098));
        }
      }
    }
    clips.count = n;
    clips.instanceMatrix.needsUpdate = true;
    let k = 0;
    for (let s = Math.ceil(Math.max(0, worldS - NEAR_CLIPS_M) / 3) * 3; s < Math.min(total, worldS + NEAR_CLIPS_M); s += 3) {
      for (const r of [-1.32, opposite(s) + 1.32]) {
        if (k < brackets.instanceMatrix.count) brackets.setMatrixAt(k++, frameAt(spline, s, r, -0.02));
      }
    }
    brackets.count = k;
    brackets.instanceMatrix.needsUpdate = true;
  }

  function update(worldS: number, budget = 1): void {
    placeFastenings(worldS);
    let left = budget;
    const ordered = chunks
      .map((c) => ({ c, d: Math.max(0, c.from - worldS, worldS - c.to) }))
      .sort((p, q) => p.d - q.d);
    for (const { c, d } of ordered) {
      if (d < NEAR_RANGE_M && !c.near && left > 0) {
        c.near = buildNear(c.from, c.to);
        group.add(c.near);
        left--;
      } else if (c.near && d > NEAR_RANGE_M + 200) {
        group.remove(c.near);
        disposeGroup(c.near);
        c.near = null;
      }
      c.far.visible = !c.near;
    }
  }

  // --- Starter signals, one per direction at each station -----------------------------------------
  const signals: StarterSignal[] = [];
  const sigMats: THREE.Material[] = [];
  const sigBody = std({ color: 0x11161c, roughness: 0.5, metalness: 0.5 });
  const mTex = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#090d12';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 44px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('M', 32, 34);
  });
  const mMat = new THREE.MeshBasicMaterial({ map: mTex });
  sigMats.push(sigBody, mMat);
  const lensGeo = new THREE.CircleGeometry(0.13, 18);
  geometries.push(lensGeo);
  const textures: THREE.Texture[] = [mTex, muralTex];
  const sigShell = (() => {
    const b = new GeoBatch();
    b.box('galv', 0.12, 4.0, 0.12, at(0, 1.6, 0));
    b.box('body', 0.44, 1.2, 0.26, at(0, 3.25, 0));
    b.box('body', 0.44, 0.42, 0.24, at(0, 4.1, 0));
    const visor = new THREE.CylinderGeometry(0.15, 0.15, 0.2, 16, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
    visor.rotateX(Math.PI / 2);
    for (const y of [3.62, 3.25, 2.88]) b.add('body', visor, at(0, y, 0.23));
    b.add('m', new THREE.PlaneGeometry(0.36, 0.34), at(0, 4.1, 0.125));
    visor.dispose();
    return b.geometries();
  })();
  sigShell.forEach((g) => geometries.push(g));
  stations.forEach((st, i) => {
    for (const reversed of [false, true]) {
      if (i === (reversed ? 0 : stations.length - 1)) continue;
      const s = reversed ? st.s - TRAIN_CONSTANTS.lengthM - 18 : st.s + 18;
      const g = new THREE.Group();
      g.applyMatrix4(frameAt(spline, s, centre(s), -0.1, reversed ? Math.PI : 0));
      for (const [key, geo] of sigShell) {
        g.add(new THREE.Mesh(geo, key === 'galv' ? mats.galv : key === 'm' ? mMat : sigBody));
      }
      const green = new THREE.MeshBasicMaterial({ color: 0x22c55e });
      const red = new THREE.MeshBasicMaterial({ color: 0x450a0a });
      sigMats.push(green, red);
      const gl = new THREE.Mesh(lensGeo, green);
      gl.position.set(0, 3.62, 0.14);
      const rl = new THREE.Mesh(lensGeo, red);
      rl.position.set(0, 2.88, 0.14);
      g.add(gl, rl);
      group.add(g);
      signals.push({ s, stationIdx: i, reversed, green, red, group: g });
    }
  });

  // --- Speed boards where a lower limit starts, for both directions ---------------------------------
  const boardGeo = new THREE.CircleGeometry(0.42, 28);
  const boardPole = new THREE.BoxGeometry(0.07, 2.1, 0.07);
  geometries.push(boardGeo, boardPole);
  const boardMats = new Map<number, THREE.MeshBasicMaterial>();
  const boards: Array<{ s: number; group: THREE.Group }> = [];
  function addBoard(s: number, limit: number, reversed: boolean): void {
    const z = platforms.find((p) => s > p.from - 3 && s < p.to + 3);
    if (z) s = reversed ? z.to + 4 : z.from - 4;
    let m = boardMats.get(limit);
    if (!m) {
      const tex = makeSpeedSignTexture(limit);
      textures.push(tex);
      m = new THREE.MeshBasicMaterial({ map: tex });
      boardMats.set(limit, m);
      sigMats.push(m);
    }
    const lateral = reversed ? centre(s) - 4.0 : centre(s) + 4.0;
    const g = new THREE.Group();
    g.applyMatrix4(frameAt(spline, s, lateral, 0, reversed ? Math.PI : 0));
    const pole = new THREE.Mesh(boardPole, mats.galv);
    pole.position.set(0, 0.63, -0.05);
    const disc = new THREE.Mesh(boardGeo, m);
    disc.position.y = 1.95;
    g.add(pole, disc);
    group.add(g);
    boards.push({ s, group: g });
  }
  for (let i = 1; i < spline.samples.length; i++) {
    const a = spline.samples[i - 1];
    const b = spline.samples[i];
    if (b.limitKmh < a.limitKmh) addBoard(b.s, b.limitKmh, false);
    if (a.limitKmh < b.limitKmh) addBoard(a.s, a.limitKmh, true);
  }

  // --- Buffer stops ---------------------------------------------------------------------------------
  {
    const b = new GeoBatch();
    for (const [s, dir] of [[2.5, 1], [total - 1.5, -1]] as const) {
      for (const off of [0, opposite(s)]) {
        const m = frameAt(spline, s, off, 0, dir === 1 ? Math.PI : 0);
        b.box('buffer', 2.3, 0.45, 0.35, m.clone().multiply(at(0, 0.95, 0)));
        b.box('clip', 0.2, 1.1, 0.25, m.clone().multiply(at(-0.75, 0.45, -0.1)));
        b.box('clip', 0.2, 1.1, 0.25, m.clone().multiply(at(0.75, 0.45, -0.1)));
        for (const x of [-0.75, 0.75]) b.box('clip', 0.16, 1.7, 0.16, m.clone().multiply(at(x, 0.45, -0.75, 0.95)));
        b.box('lamp', 0.22, 0.22, 0.08, m.clone().multiply(at(0, 1.35, 0.1)));
      }
    }
    const buffer = std({ color: 0xc8202b, roughness: 0.5, metalness: 0.2 });
    sigMats.push(buffer);
    group.add(b.build({ ...mats, buffer }));
  }

  function setWeather(mode: WeatherMode): void {
    const wet = mode === 'monsoon';
    mats.lamp.emissiveIntensity = mode === 'night' ? 2.8 : wet ? 1.4 : 0.2;
    mats.concrete.color.setHex(wet ? 0x98978f : 0xc4c1b8);
    mats.concrete.roughness = wet ? 0.6 : 1;
    mats.deck.color.setHex(wet ? 0x74736d : 0xa9a69d);
    mats.deck.roughness = wet ? 0.35 : 0.95;
    mats.plinth.roughness = wet ? 0.45 : 0.92;
    mats.bridgeSteel.roughness = wet ? 0.3 : 0.55;
  }

  function updateSignals(
    worldS: number,
    targetStationIdx: number,
    holdRedSignal: boolean,
    scoredIndices: Set<number>,
    reversed: boolean
  ): void {
    const n = stations.length;
    for (const sig of signals) {
      const near = Math.abs(sig.s - worldS) < 1500;
      sig.group.visible = near;
      if (!near) continue;
      let showRed = false;
      if (sig.reversed === reversed) {
        // Red on the approach to a booked stop, while berthed, and until the route is set again
        const idx = reversed ? n - 1 - sig.stationIdx : sig.stationIdx;
        const ahead = reversed ? worldS - sig.s : sig.s - worldS;
        showRed =
          (idx === targetStationIdx && !scoredIndices.has(idx)) ||
          (holdRedSignal && ahead > -8 && ahead < 60);
      }
      sig.green.color.setHex(showRed ? 0x05281a : 0x2bff8a);
      sig.red.color.setHex(showRed ? 0xff3626 : 0x2a0606);
    }
    for (const b of boards) b.group.visible = Math.abs(b.s - worldS) < 700;
  }

  function dispose(): void {
    for (const c of chunks) {
      disposeGroup(c.far);
      if (c.near) disposeGroup(c.near);
    }
    clips.dispose();
    brackets.dispose();
    geometries.forEach((g) => g.dispose());
    concretePbr.dispose();
    trackBedTex.dispose();
    textures.forEach((t) => t.dispose());
    sigMats.forEach((m) => m.dispose());
    Object.values(mats).forEach((m) => m.dispose());
  }

  return { group, setWeather, update, updateSignals, dispose };
}
