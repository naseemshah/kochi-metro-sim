// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Notch, WeatherMode } from '../types';
import { loadCabDriver, type CabDriver } from './cabDriver';
import { createCabLight } from './cabLight';
import {
  DESK, LEFT, LEVER, LEVER_ANGLE, NAME_PLATE, NOTCHES, PLATE, REGIONS, RIGHT, SIDE_SCREEN, TOP, WING, cabPrintTexture, slotY, uvAt, type At, type Region,
} from './cabPrint';
import { GeoBatch, at, canvasTexture, disposeGroup, seededRandom } from './geoKit';
import { cabShake } from '../sim/cabShake';
import { buildTeaGlass, type TeaGlass, type TeaGlassState } from './teaGlass';
import { buildWindscreenRain } from './windscreenRain';
import { FLOOR, NOSE_Z, halfWidth, noseReach, noseZ } from './metroTrain';
import { isNight, isRain } from '../sim/weather';

/**
 * Driving cab, modelled at full size inside the nose of the leading coach.
 *
 * Cab space is +X right, +Y up from the track datum and -Z ahead, with the driver's eye above the
 * origin. The desk is one cross-section swept across the cab and round both sides of the driver. What is on
 * it, and where, follows a photograph of a Kochi Metro cab; `cabPrint` has the places and the lettering.
 */

export type CabAction =
  | 'doorsOpen'
  | 'doorsClose'
  | 'horn'
  | 'emergency'
  | 'ato'
  | 'atoOff'
  | 'doors'
  | 'pa'
  | 'lampTest'
  | 'key'
  | 'direction'
  | 'headlight'
  | 'cabLight'
  | 'wiper'
  | 'lever';

export interface CabState {
  /** The key is turned. Without it every screen, lamp and button is dark. */
  on: boolean;
  notch: Notch;
  doorsOpen: boolean;
  doorClosingAnnouncing?: boolean;
  atoActive: boolean;
  direction: 1 | -1;
  headlight: boolean;
  cabLight: boolean;
  wiper: boolean;
  elapsedSec: number;
}

export interface CabLook {
  /** Radians, positive to the left. */
  yaw: number;
  /** Radians, positive upwards. */
  pitch: number;
}

export interface CabHotspot {
  action: CabAction;
  label: string;
  key: string;
  /** A second control for the same thing, which lessons do not point at. */
  spare?: boolean;
}

export interface CabCockpit {
  /** Place in the leading coach's frame. */
  group: THREE.Group;
  cctvOverlayMesh: THREE.Mesh;
  /** The screen with the speed. */
  dial: THREE.Object3D;
  /** Invisible targets for picking; `hotspotOf` says what each one is. */
  targets: THREE.Object3D[];
  hotspotOf: (o: THREE.Object3D) => CabHotspot | null;
  /** Notch under a point on the controller's scale, or null when the lever itself was hit. */
  notchAt: (hit: THREE.Intersection) => Notch | null;
  /** Notch reached by dragging the lever `up` pixels from `from`. */
  dragNotch: (from: Notch, up: number, camera: THREE.PerspectiveCamera, viewH: number) => Notch;
  setHover: (action: CabAction | null) => void;
  setPressed: (action: CabAction | null) => void;
  /** The key has been turned: the desk lights up bit by bit, all its lamps at first. */
  wake: () => void;
  placeCamera: (camera: THREE.PerspectiveCamera, look: CabLook, speedMs: number, elapsedSec: number) => void;
  /** Call once the camera is final, just before drawing. */
  syncLight: (camera: THREE.Camera, renderer?: THREE.WebGLRenderer, sun?: THREE.DirectionalLight) => void;
  setWeather: (mode: WeatherMode) => void;
  /** Rain on the windscreen, 0 to 1. */
  setRain: (k: number) => void;
  /** `dt` is the time of the world, for wiper and rain; `handDt` the player's own, for what they work. */
  update: (state: CabState, dt: number, handDt: number) => void;
  /** Stands a glass of tea on the desk, or takes it away. */
  setTea: (tea: TeaGlassState | null, dt: number) => void;
  /** Where the glass stands, in the world. */
  teaAt: (target: THREE.Vector3) => THREE.Vector3;
  /** Call before the cab is first drawn. */
  prepare: (renderer: THREE.WebGLRenderer) => void;
  /** Fetches the driver and sits them down. The cab can be used without. */
  seatDriver: () => Promise<void>;
  dispose: () => void;
}

type V3 = THREE.Vector3;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Where the driver sits, in the coach frame, and eye height above the track datum. */
const EYE_COACH_Z = 9.45;
const EYE_Y = 2.68;
const EYE = v3(0, EYE_Y, 0);
/** Resting gaze: far enough down to take in the displays. */
export const CAB_REST_PITCH = -0.28;

// --- Shapes ----------------------------------------------------------------------------------------

/**
 * Grid of points turned into a surface that faces `ref`. Everything here is seen from inside, so
 * facing the driver is nearly always the right way round. Texture coordinates are in metres unless
 * `unitUv` is set.
 */
function sheet(
  rows: V3[][],
  ref: V3 = EYE,
  opts: { skip?: (i: number, j: number) => boolean; unitUv?: boolean } = {}
): THREE.BufferGeometry {
  const nu = rows[0].length;
  const nv = rows.length;
  const pos: number[] = [];
  const uv: number[] = [];
  rows.forEach((row, j) => {
    let run = 0;
    row.forEach((p, i) => {
      if (i > 0) run += p.distanceTo(row[i - 1]);
      pos.push(p.x, p.y, p.z);
      if (opts.unitUv) uv.push(i / (nu - 1), j / (nv - 1));
      else uv.push(run, j === 0 ? 0 : uv[((j - 1) * nu + i) * 2 + 1] + p.distanceTo(rows[j - 1][i]));
    });
  });
  const nor = new Float32Array(pos.length);
  const idx: number[] = [];
  const e1 = v3(0, 0, 0);
  const e2 = v3(0, 0, 0);
  const n = v3(0, 0, 0);
  const mid = v3(0, 0, 0);
  const tri = (a: number, b: number, c: number, P: V3, Q: V3, R: V3) => {
    n.crossVectors(e1.subVectors(Q, P), e2.subVectors(R, P));
    if (n.lengthSq() < 1e-14) return;
    mid.copy(P).add(Q).add(R).divideScalar(3);
    const flip = n.dot(mid.subVectors(ref, mid)) < 0;
    if (flip) n.negate();
    idx.push(a, flip ? c : b, flip ? b : c);
    for (const k of [a, b, c]) {
      nor[k * 3] += n.x;
      nor[k * 3 + 1] += n.y;
      nor[k * 3 + 2] += n.z;
    }
  };
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < nu - 1; i++) {
      if (opts.skip?.(i, j)) continue;
      const a = j * nu + i;
      tri(a, a + 1, a + nu + 1, rows[j][i], rows[j][i + 1], rows[j + 1][i + 1]);
      tri(a, a + nu + 1, a + nu, rows[j][i], rows[j + 1][i + 1], rows[j + 1][i]);
    }
  }
  for (let k = 0; k < nor.length; k += 3) {
    const l = Math.hypot(nor[k], nor[k + 1], nor[k + 2]) || 1;
    nor[k] /= l;
    nor[k + 1] /= l;
    nor[k + 2] /= l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const steps = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

/**
 * Point on the body lining. `u` runs round the cab: 0 dead ahead, +-1 where the nose meets the
 * straight sides, +-2 near the back wall. `inset` is the distance in from the outer skin.
 */
function wall(u: number, y: number, inset: number): V3 {
  const w = halfWidth(y) - inset;
  const au = Math.abs(u);
  const s = Math.sign(u);
  if (au >= 1) return v3(s * w, y, EYE_COACH_Z - NOSE_Z + (au - 1) * 2.2);
  const q = Math.pow(Math.sin((au * Math.PI) / 2), 0.72);
  const z = NOSE_Z + (noseReach(y) - inset) * Math.pow(Math.max(0, 1 - q ** 3.2), 1 / 2.1);
  return v3(s * q * w, y, EYE_COACH_Z - z);
}

interface Opening {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}
const LINING = 0.1;
const WALL_TOP = 3.12;
const SCREEN: Opening = { u0: -0.42, u1: 0.42, y0: 2.05, y1: 3.07 };
const quarter = (s: 1 | -1): Opening =>
  s > 0 ? { u0: 0.6, u1: 1.17, y0: 2.22, y1: 3.0 } : { u0: -1.17, u1: -0.6, y0: 2.22, y1: 3.0 };
const doorWindow = (s: 1 | -1): Opening =>
  s > 0 ? { u0: 1.4, u1: 1.645, y0: 1.95, y1: 2.8 } : { u0: -1.645, u1: -1.4, y0: 1.95, y1: 2.8 };

function wallSheet(u0: number, u1: number, y0: number, y1: number, holes: Opening[] = []): THREE.BufferGeometry {
  const lines = (a: number, b: number, step: number, extra: number[]) => {
    const all = [...steps(a, b, Math.max(1, Math.round((b - a) / step))), ...extra.filter((v) => v > a && v < b)];
    return [...new Set(all.map((v) => Math.round(v * 1e4) / 1e4))].sort((p, q) => p - q);
  };
  const us = lines(u0, u1, 0.05, holes.flatMap((h) => [h.u0, h.u1]));
  const ys = lines(y0, y1, 0.12, holes.flatMap((h) => [h.y0, h.y1]));
  return sheet(ys.map((y) => us.map((u) => wall(u, y, LINING))), EYE, {
    skip: (i, j) => {
      const u = (us[i] + us[i + 1]) / 2;
      const y = (ys[j] + ys[j + 1]) / 2;
      return holes.some((h) => u > h.u0 && u < h.u1 && y > h.y0 && y < h.y1);
    },
  });
}

/** Rounded rectangle in lining coordinates, always with the same number of points. */
function openingLoop(o: Opening, shrink: number, radius: number, inset: number): V3[] {
  const K = 2.2; // metres per unit of u, near enough
  const u0 = o.u0 + shrink / K;
  const u1 = o.u1 - shrink / K;
  const y0 = o.y0 + shrink;
  const y1 = o.y1 - shrink;
  const out: V3[] = [];
  const corners: Array<[number, number, number]> = [
    [u1 - radius / K, y0 + radius, -Math.PI / 2],
    [u1 - radius / K, y1 - radius, 0],
    [u0 + radius / K, y1 - radius, Math.PI / 2],
    [u0 + radius / K, y0 + radius, Math.PI],
  ];
  corners.forEach(([cu, cy, a0], c) => {
    const arc = steps(a0, a0 + Math.PI / 2, 6).map(
      (a) => [cu + (Math.cos(a) * radius) / K, cy + Math.sin(a) * radius] as [number, number]
    );
    const [nu, ny, na] = corners[(c + 1) % 4];
    const next: [number, number] = [nu + (Math.cos(na) * radius) / K, ny + Math.sin(na) * radius];
    const last = arc[arc.length - 1];
    for (const [u, y] of arc) out.push(wall(u, y, inset));
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      out.push(wall(last[0] + (next[0] - last[0]) * t, last[1] + (next[1] - last[1]) * t, inset));
    }
  });
  out.push(out[0].clone());
  return out;
}

// The desk's plan: straight across the middle, then an arc round the driver, then a short return
const DESK_HALF = 0.5;
const DESK_PIVOT = 0.3;
const DESK_ARC = 0.45;
const DESK_TURN = (65 * Math.PI) / 180;
const DESK_END = 1.15;

/** Point on the desk: `d` along the sweep, `r` ahead of the pivot line, `y` high. */
function desk(d: number, r: number, y: number): V3 {
  const s = Math.sign(d) || 1;
  const a = Math.abs(d);
  if (a <= DESK_HALF) return v3(d, y, -(DESK_PIVOT + r));
  const t = Math.min(1, (a - DESK_HALF) / DESK_ARC) * DESK_TURN;
  const ext = Math.max(0, a - DESK_HALF - DESK_ARC);
  return v3(
    s * (DESK_HALF + r * Math.sin(t) + ext * Math.cos(t)),
    y,
    -(DESK_PIVOT + r * Math.cos(t) - ext * Math.sin(t))
  );
}

const DESK_LINE = [
  ...steps(-DESK_END, -DESK_HALF, 18),
  ...steps(-DESK_HALF, DESK_HALF, 8).slice(1, -1),
  ...steps(DESK_HALF, DESK_END, 18),
];
const deskSheet = (profile: Array<[number, number]>, ref?: V3) =>
  sheet(profile.map(([r, y]) => DESK_LINE.map((d) => desk(d, r, y))), ref);

const FASCIA_LOW: [number, number] = [0.331, 2.085];
const FASCIA_HIGH: [number, number] = [0.48, 2.335];
const FASCIA_LEN = Math.hypot(0.149, 0.25);

/** Frame on the sloping fascia: X along the desk, Y up the slope, Z out towards the driver. */
function fasciaFrame(d: number, v: number, lift = 0): THREE.Matrix4 {
  const lo = desk(d, ...FASCIA_LOW);
  const hi = desk(d, ...FASCIA_HIGH);
  const y = hi.clone().sub(lo).normalize();
  const x = desk(d + 0.01, 0.41, 2.2).sub(desk(d - 0.01, 0.41, 2.2)).normalize();
  const z = v3(0, 0, 0).crossVectors(x, y).normalize();
  const o = lo.lerp(hi, v).addScaledVector(z, lift);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(o);
}
/** A control plate lying on the curved fascia, from `d0` along the desk, with its corners rounded off. */
function fasciaPlate(d0: number, reg: Region): THREE.BufferGeometry {
  const { w, h } = PLATE;
  const R = 0.0138;
  const corner = steps(0, Math.PI / 2, 5).map((a) => R * (1 - Math.cos(a)));
  const xs = [...corner, ...steps(R, w - R, 8).slice(1, -1), ...corner.map((c) => w - c).reverse()];
  const inset = (x: number) => {
    const k = Math.max(0, R - Math.min(x, w - x));
    return R - Math.sqrt(Math.max(0, R * R - k * k));
  };
  const ys = [inset, (x: number) => h - inset(x)];
  const g = sheet(ys.map((y) => xs.map((x) => v3(0, 0, 0).setFromMatrixPosition(onFascia(d0 + x, y(x))))));
  const { uv } = g.attributes;
  ys.forEach((y, j) => xs.forEach((x, i) => uv.setXY(j * xs.length + i, ...uvAt(reg, x, y(x)))));
  return g;
}

// The worktop: nearly flat, rising a little towards the fascia
const TOP_NEAR = 0.13;
const TOP_FAR = 0.325;
const TOP_SLOPE = Math.atan2(0.05, TOP_FAR - TOP_NEAR);
const topY = (r: number) => 2.025 + (r - TOP_NEAR) * Math.tan(TOP_SLOPE);

/** Frame on the worktop's straight part: X to the right, Y away from the driver, Z up. */
function topFrame([x, r]: At, lift = 0): THREE.Matrix4 {
  return at(x, topY(r), -(DESK_PIVOT + r), TOP_SLOPE - Math.PI / 2).multiply(at(0, 0, lift));
}
/** Flat axes of one end of the worktop: along the edge, and away from the driver. */
const wingAxes = (s: 1 | -1) => ({
  pivot: v3(s * DESK_HALF, 0, -DESK_PIVOT),
  along: v3(Math.cos(DESK_TURN), 0, s * Math.sin(DESK_TURN)),
  away: v3(s * Math.sin(DESK_TURN), 0, -Math.cos(DESK_TURN)),
});
/** The same on one end. Places are given for the left end and mirrored for the right. */
function wingFrame(s: 1 | -1, [q, b]: At, lift = 0): THREE.Matrix4 {
  const { pivot, along, away } = wingAxes(s);
  const a = -s * q;
  const out = along.clone().multiplyScalar(a).addScaledVector(away, b);
  // Towards the middle the end is an arc, and rises away from its centre
  const inArc = s * a < 0;
  const r = inArc ? out.length() : b;
  const up = (inArc ? out.clone().normalize() : away).clone().multiplyScalar(-Math.sin(TOP_SLOPE)).setY(Math.cos(TOP_SLOPE));
  const x = along.clone().addScaledVector(up, -along.dot(up)).normalize();
  const m = new THREE.Matrix4().makeBasis(x, v3(0, 0, 0).crossVectors(up, x), up);
  return m.setPosition(pivot.add(out).setY(topY(r)).addScaledVector(up, lift));
}

/** Turns the 0-to-1 texture coordinates of a shape into a place in the printed picture. */
function printed(g: THREE.BufferGeometry, r: Region): THREE.BufferGeometry {
  const { uv } = g.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ...uvAt(r, r.x0 + (uv.getX(i) * r.w) / r.px, r.y0 + (uv.getY(i) * r.h) / r.px));
  return g;
}

const nearest = (y: number, where: (n: Notch) => number) =>
  NOTCHES.reduce((best, n) => (Math.abs(where(n) - y) < Math.abs(where(best) - y) ? n : best), 0 as Notch);
/** How far the handle itself stands from the middle at a notch. */
const reach = (n: Notch) => LEVER.length * Math.sin((LEVER_ANGLE[n] * Math.PI) / 180);

// --- Textures --------------------------------------------------------------------------------------

function rearDoorTexture(): THREE.CanvasTexture {
  // Lit saloon seen through the small window in the back wall
  return canvasTexture(128, 230, (ctx) => {
    ctx.scale(0.5, 0.5);
    const g = ctx.createLinearGradient(0, 0, 0, 460);
    g.addColorStop(0, '#f2f4ee');
    g.addColorStop(0.45, '#cfd6d2');
    g.addColorStop(1, '#8b9492');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 460);
    ctx.fillStyle = '#ffffff';
    for (const x of [70, 170]) ctx.fillRect(x, 0, 16, 120);
    for (const s of [0, 1]) {
      ctx.fillStyle = '#5d7d8c';
      ctx.fillRect(s ? 206 : 0, 130, 50, 150);
      ctx.fillStyle = '#14a5a6';
      ctx.fillRect(s ? 188 : 0, 330, 68, 60);
    }
    ctx.fillStyle = '#aeb6b6';
    ctx.fillRect(84, 60, 6, 400);
    ctx.fillRect(168, 60, 6, 400);
    ctx.fillStyle = 'rgba(20,32,36,0.28)';
    ctx.fillRect(0, 0, 256, 460);
  });
}

/** Smoked band along the top of the windscreen and the black printed edge round it. */
function screenTintTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 256, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(8,26,30,0.6)');
    g.addColorStop(0.1, 'rgba(12,40,44,0.3)');
    g.addColorStop(0.17, 'rgba(16,48,52,0.04)');
    g.addColorStop(1, 'rgba(16,48,52,0.03)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
  });
}

/** Moulded grain: small raised pebbles with furrows between, kept as slopes so that one look-up is enough. */
function grainTexture(): THREE.CanvasTexture {
  const N = 256;
  const CELLS = 36;
  const rnd = seededRandom(21);
  const at0 = Array.from({ length: CELLS * CELLS * 2 }, () => 0.15 + rnd() * 0.7);
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const gx = (x / N) * CELLS;
      const gy = (y / N) * CELLS;
      let a = 9;
      let b = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const cx = Math.floor(gx) + i;
          const cy = Math.floor(gy) + j;
          const k = (((cy + CELLS) % CELLS) * CELLS + ((cx + CELLS) % CELLS)) * 2;
          const d = (cx + at0[k] - gx) ** 2 + (cy + at0[k + 1] - gy) ** 2;
          if (d < a) [a, b] = [d, a];
          else if (d < b) b = d;
        }
      }
      height[y * N + x] = Math.min(0.5, Math.sqrt(b) - Math.sqrt(a));
    }
  }
  const t = canvasTexture(
    N,
    N,
    (ctx) => {
      const img = ctx.createImageData(N, N);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const h = (i: number, j: number) => height[((y + j + N) % N) * N + ((x + i + N) % N)];
          const k = (y * N + x) * 4;
          img.data[k] = 128 - (h(1, 0) - h(-1, 0)) * 110;
          img.data[k + 1] = 128 + (h(0, 1) - h(0, -1)) * 110;
          img.data[k + 2] = 250;
          img.data[k + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    true
  );
  t.colorSpace = THREE.NoColorSpace;
  t.repeat.set(9, 9);
  return t;
}

/** Joins a few coloured parts of one moving thing, so that it is drawn in one go. */
function fuse(build: (b: GeoBatch) => void): THREE.BufferGeometry {
  const b = new GeoBatch();
  build(b);
  return b.geometries(true).get('x')!;
}

const smooth = (a: number, b: number, v: number) => THREE.MathUtils.smoothstep(v, a, b);

/** Soft shade where floor, walls and ceiling meet, worked out once and kept in the corners of the model. */
function shadeCab(g: THREE.BufferGeometry): void {
  const { position, normal, color } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const z = position.getZ(i);
    const ny = normal.getY(i);
    const gap = halfWidth(Math.min(3, y)) - LINING - Math.abs(position.getX(i));
    let k = 1 - 0.3 * smooth(1.95, 2.4, z);
    if (Math.abs(ny) > 0.6) k *= y > 2.9 || y < 1.5 ? 0.66 + 0.34 * smooth(0, 0.4, gap) : 1;
    else k *= (1 - 0.45 * (1 - smooth(FLOOR, FLOOR + 0.6, y))) * (1 - 0.3 * smooth(2.85, 3.14, y));
    color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
  }
}

// --- Assembly --------------------------------------------------------------------------------------

const WALL_PALE = 0xcdcdcb;
const WALL_DARK = 0x6b6a66;
const PILLAR = 0x57554f;
const HOOD = 0x8f908f;
const CASE = 0x1b1d1f;
const RUBBER = 0x0b0b0c;
const GRIP = 0x1c1d1f;

/** The plates stand this far up the fascia. */
const PLATE_V = 0.008;
const onFascia = (d: number, y: number) => fasciaFrame(d, (PLATE_V + y) / FASCIA_LEN, 0.002);
const onLeft = ([x, y]: At) => onFascia(PLATE.left + x, y);
const onRight = ([x, y]: At) => onFascia(PLATE.right + x, y);
/** Middle of the centre display, in metres up the fascia. */
const CENTRE_Y = 0.134;
/** Front of a side screen. It is flat and the desk curves, so it stands out from it. */
const sideFrame = (s: 1 | -1) => fasciaFrame(s * 0.9, 0.5, 0.034);

/**
 * Soft shade that things leave on the pale panel where they keep the light of the windows off it. It never
 * changes, so it is worked out once, as how dark each corner of a thin sheet over the panel is.
 */
function contactShade(): THREE.BufferGeometry {
  /** Half sizes, how far the shade reaches and how dark it gets; places are metres along the desk and up the panel. */
  const items: Array<{ at: At; half: At; reach: number; dark: number }> = [
    { at: [PLATE.left + PLATE.w / 2, PLATE_V + PLATE.h / 2], half: [PLATE.w / 2, PLATE.h / 2], reach: 0.014, dark: 0.34 },
    { at: [PLATE.right + PLATE.w / 2, PLATE_V + PLATE.h / 2], half: [PLATE.w / 2, PLATE.h / 2], reach: 0.014, dark: 0.34 },
    { at: [0, CENTRE_Y], half: [0.16, 0.118], reach: 0.03, dark: 0.5 },
    { at: [-0.674, FASCIA_LEN / 2 + 0.006], half: [0.02, 0.098], reach: 0.046, dark: 0.62 },
    { at: [-0.632, FASCIA_LEN / 2 - 0.055], half: [0.004, 0.066], reach: 0.02, dark: 0.34 },
    { at: [-0.9, FASCIA_LEN / 2], half: [0.14, 0.108], reach: 0.06, dark: 0.6 },
    { at: [0.9, FASCIA_LEN / 2], half: [0.14, 0.108], reach: 0.06, dark: 0.6 },
  ];
  const ds = steps(-DESK_END + 0.01, DESK_END - 0.01, 320);
  const ms = steps(0.001, FASCIA_LEN - 0.001, 40);
  const shade = (d: number, m: number) => {
    let light = 1;
    for (const { at: [x, y], half, reach: r, dark } of items) {
      const dx = Math.abs(d - x) - half[0];
      // The light comes from above, so more of the shade lies below
      const dy = Math.abs(m + r * 0.16 - y) - half[1];
      const far = Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy));
      light *= 1 - dark * (1 - smooth(-r * 0.4, r, far)) ** 1.6;
    }
    return 1 - light;
  };
  const dark = ms.map((m) => ds.map((d) => shade(d, m)));
  const g = sheet(ms.map((m) => ds.map((d) => v3(0, 0, 0).setFromMatrixPosition(fasciaFrame(d, m / FASCIA_LEN, 0.0009)))), EYE, {
    skip: (i, j) => Math.max(dark[j][i], dark[j][i + 1], dark[j + 1][i], dark[j + 1][i + 1]) < 0.006,
  });
  const color = new Float32Array(ds.length * ms.length * 4);
  dark.flat().forEach((k, i) => (color[i * 4 + 3] = k));
  g.setAttribute('color', new THREE.BufferAttribute(color, 4));
  return g;
}

/** Cap of a push button, its face a little domed. */
function capShape(): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry([[0.0125, -0.004], [0.0125, 0.0045], [0.0112, 0.0072], [0.007, 0.0084], [0, 0.0088]].map(([r, y]) => new THREE.Vector2(r, y)), 24);
  return g.rotateX(Math.PI / 2);
}
/** Round soft shade, lying flat: darkest in the middle. */
function softSpot(rx: number, ry: number, dark: number): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0, 1, 32, 8).scale(rx, ry, 1);
  const { position } = g.attributes;
  const color = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) color[i * 4 + 3] = dark * (1 - smooth(0, 1, Math.hypot(position.getX(i) / rx, position.getY(i) / ry)));
  g.setAttribute('color', new THREE.BufferAttribute(color, 4));
  return g;
}
/** Turning knob with a white line; `bar` is the extra length of its grip. */
function knobShape(bar: number): THREE.BufferGeometry {
  return fuse((b) => {
    const body = new THREE.CylinderGeometry(0.0112, 0.0125, 0.01, 24);
    b.add('x', body.rotateX(Math.PI / 2), at(0, 0, 0.005), 0x17191a);
    b.add('x', new RoundedBoxGeometry(0.0078, 0.0235 + bar, 0.011, 1, 0.0025), at(0, bar / 4, 0.0145), 0x25282a);
    b.box('x', 0.0018, 0.0095, 0.0008, at(0, 0.006 + bar / 2, 0.0202), 0xf2f4f2);
  });
}
/** Curve wound round another one. */
class Coil extends THREE.Curve<V3> {
  constructor(private readonly path: THREE.Curve<V3>, private readonly turns: number, private readonly radius: number) {
    super();
  }
  override getPoint(t: number, target = v3(0, 0, 0)): V3 {
    const tangent = this.path.getTangentAt(t);
    const side = v3(0, 1, 0.3).cross(tangent).normalize();
    const other = tangent.cross(side);
    const a = t * this.turns * Math.PI * 2;
    return target.copy(this.path.getPointAt(t)).addScaledVector(side, Math.cos(a) * this.radius).addScaledVector(other, Math.sin(a) * this.radius);
  }
}

function buildStatic(b: GeoBatch): void {
  const rounded = (key: string, w: number, h: number, d: number, r: number, m: THREE.Matrix4, color: number) => {
    const g = new RoundedBoxGeometry(w, h, d, r > 0.025 ? 3 : r > 0.006 ? 2 : 1, r);
    b.add(key, g, m, color);
    g.dispose();
  };
  const tube = (key: string, pts: V3[], r: number, color: number) => {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 5, r, 8);
    b.add(key, g, undefined, color);
    g.dispose();
  };
  const cyl = (key: string, r0: number, r1: number, h: number, m: THREE.Matrix4, color: number, seg = 28) => {
    const g = new THREE.CylinderGeometry(r0, r1, h, seg);
    b.add(key, g, m, color);
    g.dispose();
  };

  /** A sheet whose rows run from one shade to another. */
  const shaded = (key: string, profile: Array<[number, number, number]>, color: number, ref?: V3) => {
    const g = deskSheet(profile.map(([r, y]) => [r, y]), ref);
    const c = new THREE.Color(color);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length / 3; i++) {
      const k = profile[Math.floor(i / DESK_LINE.length)][2];
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    b.add(key, g);
  };

  // Lining: dark below the waist, pale above, charcoal round the windscreen
  for (const s of [1, -1] as const) {
    const span = (a: number, c: number): [number, number] => (s > 0 ? [a, c] : [-c, -a]);
    const holes = [quarter(s), doorWindow(s)];
    b.add('trim', wallSheet(...span(0.42, 2.12), FLOOR, 1.95, holes), undefined, WALL_DARK);
    b.add('trim', wallSheet(...span(0.42, 0.6), 1.95, WALL_TOP), undefined, PILLAR);
    b.add('shell', wallSheet(...span(0.6, 2.12), 1.95, WALL_TOP, holes), undefined, WALL_PALE);
  }
  b.add('trim', wallSheet(-0.42, 0.42, SCREEN.y1, WALL_TOP), undefined, PILLAR);

  // Window surrounds: a moulded frame with rounded corners, then rubber running out to the glass
  const surround = (o: Opening, width: number, radius: number, color: number) => {
    const outer = openingLoop(o, -0.012, 0.002, LINING + 0.004);
    const crest = openingLoop(o, width * 0.35, radius, LINING + 0.02);
    const inner = openingLoop(o, width, radius, LINING + 0.012);
    const out = openingLoop(o, width + 0.004, radius, 0.035);
    b.add('trim', sheet([outer, crest, inner]), undefined, color);
    b.add('trim', sheet([inner, out]), undefined, RUBBER);
  };
  surround(SCREEN, 0.045, 0.13, 0x3a3936);
  for (const s of [1, -1] as const) {
    surround(quarter(s), 0.05, 0.1, 0x504e49);
    surround(doorWindow(s), 0.045, 0.07, 0x504e49);
  }

  // Ceiling, coved into the walls
  const us = steps(-2.12, 2.12, 84);
  b.add(
    'shell',
    sheet(
      steps(0, 1, 8).map((t) =>
        us.map((u) => {
          const p = wall(u, WALL_TOP, LINING);
          return v3(p.x * (1 - t), WALL_TOP + 0.11 * Math.sin((t * Math.PI) / 2), p.z + (Math.max(p.z, -0.55) - p.z) * t);
        })
      ),
      v3(0, 2, 0.6)
    ),
    undefined,
    0xdadad8
  );
  rounded('trim', 1.24, 0.09, 0.2, 0.03, at(0, 3.135, -0.62, 0.35), 0x292826);
  for (const x of [-0.42, 0.42]) {
    for (let i = 0; i < 7; i++) b.box('trim', 0.26, 0.006, 0.012, at(x, 3.098 + i * 0.009, -0.505 - i * 0.004, 0.35), 0x0c0f11);
  }
  rounded('trim', 0.24, 0.05, 1.25, 0.02, at(0, 3.225, 0.55), 0xbdbbb4);
  for (const x of [-0.72, 0.72]) {
    rounded('trim', 0.34, 0.025, 0.34, 0.01, at(x, 3.2, 0.75), 0xb1afa8);
    for (let i = 0; i < 9; i++) b.box('trim', 0.28, 0.01, 0.012, at(x, 3.184, 0.62 + i * 0.033, 0.5), 0x454441);
  }

  // Desk, from the front panel up over the lip, and from the sloping fascia over to the windscreen
  shaded('shell', [[0.122, 1.83, 0.5], [0.118, 1.94, 0.82], [0.125, 1.965, 0.9]], DESK, v3(0, 1.9, 0.6));
  shaded('shell', [[0.125, 1.965, 0.9], [0.112, 1.985, 1], [0.113, 2.008, 1], [0.13, 2.025, 1]], DESK, v3(0, 2.3, 0.6));
  const up = (v: number, k: number): [number, number, number] => [FASCIA_LOW[0] + 0.149 * v, FASCIA_LOW[1] + 0.25 * v, k];
  shaded('shell', [[TOP_FAR, topY(TOP_FAR), 0.5], up(0, 0.55), up(0.05, 0.8), up(0.16, 1), up(0.84, 1), up(0.95, 0.74), up(1, 0.5)], DESK);
  shaded('shell', [[...FASCIA_HIGH, 0.6], [0.458, 2.341, 0.8], [0.453, 2.355, 1], [0.465, 2.366, 1], [0.5, 2.37, 1], [0.62, 2.335, 0.92]], HOOD);
  b.add('trim', deskSheet([[0.122, 1.83], [0.3, 1.8], [0.38, 1.38], [0.38, FLOOR]], v3(0, 1.7, 0.6)), undefined, 0x36342f);

  // The worktop is printed, control plates and all: a straight part and two ends, each flat on its own
  const topSheet = (d0: number, d1: number, n: number, place: (p: V3) => [number, number], reg: Region) => {
    const g = sheet([TOP_NEAR, TOP_FAR].map((r) => steps(d0, d1, n).map((d) => desk(d, r, topY(r)))));
    const { position, uv } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ...uvAt(reg, ...place(v3(0, 0, 0).fromBufferAttribute(position, i))));
    b.add('print', g);
  };
  // As many steps as the lip has, or hairline gaps show between them
  topSheet(-DESK_HALF, DESK_HALF, 8, (p) => [p.x, -p.z - DESK_PIVOT], REGIONS.middle);
  for (const s of [1, -1] as const) {
    const { pivot, along, away } = wingAxes(s);
    topSheet(s * DESK_HALF, s * DESK_END, 18, (p) => [p.sub(pivot).dot(along), p.dot(away)], s < 0 ? REGIONS.wingLeft : REGIONS.wingRight);
  }
  const browAt = (t: number, d: number) => {
    const k = d / DESK_END;
    const from = desk(d, 0.62, 2.335);
    const to = wall(k * 0.86, 2.04 + 0.17 * k * k, LINING);
    const p = from.clone().lerp(to, t);
    p.y = from.y + (to.y - from.y) * (t * t * (3 - 2 * t));
    return p;
  };
  const brow = steps(0, 1, 7).map((t) => DESK_LINE.map((d) => browAt(t, d)));
  b.add('trim', sheet(brow), undefined, HOOD);
  // Closed ends of the desk, down to the floor
  for (const s of [1, -1]) {
    const line = [[0.122, 1.83], [0.125, 1.965], [0.112, 1.99], [0.13, 2.025], [TOP_FAR, topY(TOP_FAR)], FASCIA_LOW, FASCIA_HIGH, [0.453, 2.355], [0.5, 2.37], [0.62, 2.335]]
      .map(([r, y]) => desk(s * DESK_END, r, y));
    line.push(...brow.slice(1).map((row) => row[s > 0 ? row.length - 1 : 0]));
    b.add('trim', sheet([line, line.map((p) => v3(p.x, FLOOR, p.z))], v3(s * 0.6, 2, 2)), undefined, 0x8a867d);
  }
  // Demister slots along the top of the desk
  for (const c of [-0.36, 0, 0.36]) {
    for (let i = 0; i < 4; i++) {
      const edge = (t: number) =>
        steps(c - 0.13, c + 0.13, 8).map((d) => {
          const p = browAt(t, d);
          p.y += 0.0025;
          return p;
        });
      const t = 0.3 + i * 0.075;
      b.add('gloss', sheet([edge(t), edge(t + 0.028)]), undefined, 0x050607);
    }
  }

  // Centre display: a deep black frame with a name plate along its top
  const up0 = CENTRE_Y / FASCIA_LEN;
  const f = fasciaFrame(0, up0, 0.008);
  const put = (w: number, h: number, x: number, y: number) => rounded('gloss', w, h, 0.026, 0.005, f.clone().multiply(at(x, y, 0.005)), CASE);
  put(0.334, 0.033, 0, 0.1205);
  put(0.334, 0.016, 0, -0.112);
  put(0.0185, 0.25, -0.1578, 0.008);
  put(0.0185, 0.25, 0.1578, 0.008);
  b.box('gloss', 0.31, 0.22, 0.004, f.clone().multiply(at(0, 0, -0.004)), 0x030405);
  const flat = (w: number, h: number, reg: Region, m: THREE.Matrix4) => b.add('print', printed(new THREE.PlaneGeometry(w, h), reg), m);
  flat(NAME_PLATE.w, NAME_PLATE.h, REGIONS.name, f.clone().multiply(at(0, 0.1215, 0.0184)));

  // Side screens, turned to the driver, with keys all round
  for (const s of [1, -1] as const) {
    const m = sideFrame(s);
    rounded('gloss', SIDE_SCREEN.w + 0.006, SIDE_SCREEN.h + 0.006, 0.05, 0.005, m.clone().multiply(at(0, 0, -0.0255)), CASE);
    flat(SIDE_SCREEN.w, SIDE_SCREEN.h, REGIONS.keys, m);
    b.box('lamp', 0.005, 0.005, 0.001, m.clone().multiply(at(0.138, 0.104, 0.0005)), 0xffa51e);
  }

  // The two plates on the fascia, and what is fixed to them
  b.add('print', fasciaPlate(PLATE.left, REGIONS.plateLeft));
  b.add('print', fasciaPlate(PLATE.right, REGIONS.plateRight));
  const upright = at(0, 0, 0, Math.PI / 2);
  const ring = new THREE.LatheGeometry([[0.0172, 0], [0.0169, 0.0034], [0.0152, 0.0046], [0.0128, 0.0036], [0.0122, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 24);
  ring.rotateX(Math.PI / 2);
  const cap = capShape();
  const collar = (m: THREE.Matrix4) => b.add('metal', ring, m, 0xe2e4e2);
  /** A button that is there to be looked at. */
  const button = (m: THREE.Matrix4, color: number) => {
    collar(m);
    b.add('caps', cap, m, color);
  };
  const knob = (m: THREE.Matrix4) => {
    collar(m);
    b.add('gloss', knobShape(0), m.clone().multiply(at(0, 0, 0, 0, 0, 0.5)));
  };
  const RED = 0xb8221c;
  const PALE = 0xdcdcd2;
  button(onLeft([LEFT.parking, LEFT.knobY]), RED);
  knob(onLeft([LEFT.vent, LEFT.knobY]));
  for (const x of [LEFT.headlight, LEFT.wiper, LEFT.cabLight]) collar(onLeft([x, LEFT.knobY]));
  button(onRight(RIGHT.bypass), RED);
  button(onRight(RIGHT.loop), RED);
  for (const q of [RIGHT.cylinderLamp, RIGHT.deadman, RIGHT.reset]) button(onRight(q), RED);
  for (const q of [RIGHT.backup, RIGHT.rescue]) button(onRight(q), 0x1f5cc4);
  collar(onRight(RIGHT.emergency));

  // Pressure gauges: a deep black rim round a printed face
  const R = RIGHT.gaugeR;
  const rim = new THREE.LatheGeometry([[R * 0.98, 0], [R * 1.02, 0.013], [R * 1.1, 0.016], [R * 1.2, 0.012], [R * 1.22, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 40);
  rim.rotateX(Math.PI / 2);
  for (const q of [RIGHT.reservoir, RIGHT.cylinder, RIGHT.pipe]) b.add('gloss', rim, onRight(q), 0x2a2b2d);
  // Red hands mark the least pressure there should be
  for (const [q, share] of [[RIGHT.reservoir, 0.7], [RIGHT.pipe, 0.35]] as const) {
    const m = onRight(q).multiply(at(0, 0, 0.0045, 0, 0, -(Math.PI * 0.75 + share * Math.PI * 1.5)));
    b.box('accent', R * 0.95, 0.0017, 0.0008, m.multiply(at(R * 0.33, 0, 0)), 0xc8281e);
  }

  // Telephone handset in its cradle, with a coiled cord
  const phone = fasciaFrame(-0.674, 0.5, 0);
  rounded('trim', 0.05, 0.15, 0.02, 0.008, phone.clone().multiply(at(0, 0.02, 0.008)), 0x232425);
  rounded('gloss', 0.044, 0.2, 0.026, 0.012, phone.clone().multiply(at(0, 0.012, 0.034)), GRIP);
  rounded('gloss', 0.056, 0.062, 0.036, 0.016, phone.clone().multiply(at(0, 0.094, 0.032)), GRIP);
  rounded('gloss', 0.054, 0.05, 0.034, 0.015, phone.clone().multiply(at(0, -0.082, 0.032)), GRIP);
  const cord = new THREE.CatmullRomCurve3(
    [[0, -0.106, 0.034], [0.006, -0.134, 0.04], [0.026, -0.14, 0.036], [0.041, -0.118, 0.028], [0.045, -0.06, 0.02], [0.044, 0, 0.014], [0.04, 0.03, 0.004]]
      .map(([x, y, z]) => v3(x, y, z).applyMatrix4(phone))
  );
  const coil = new THREE.TubeGeometry(new Coil(cord, 34, 0.0052), 272, 0.0019, 4);
  b.add('gloss', coil, undefined, GRIP);

  // Brake valve: a tall black grip on a steel stem
  const stick = topFrame(TOP.stick).multiply(upright);
  cyl('metal', 0.0045, 0.0055, 0.05, stick.clone().multiply(at(0, 0.02, 0)), 0xc9cccc, 14);
  const stickGrip = new THREE.LatheGeometry([[0.009, 0.038], [0.0105, 0.05], [0.0125, 0.1], [0.0145, 0.126], [0.0135, 0.134], [0.006, 0.138], [0, 0.138]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
  b.add('gloss', stickGrip, stick, GRIP);

  // Button plate, and a microphone on a bent neck
  const [c0, c1] = TOP.columns;
  const [r0, r1, r2] = TOP.rows;
  for (const q of [[c1, r0], [c1, r1], [c0, r2], [c1, r2]] as At[]) collar(topFrame(q, 0.001));
  const foot = topFrame(TOP.mic);
  cyl('metal', 0.0185, 0.021, 0.008, foot.clone().multiply(at(0, 0, 0.004)).multiply(upright), 0xb9bdbd, 28);
  cyl('gloss', 0.008, 0.0105, 0.03, foot.clone().multiply(at(0, 0, 0.02)).multiply(upright), GRIP, 18);
  tube('trim', [v3(-0.296, 2.085, -0.585), v3(-0.293, 2.115, -0.582), v3(-0.281, 2.15, -0.566), v3(-0.26, 2.168, -0.54), v3(-0.241, 2.162, -0.514)], 0.0046, GRIP);
  const mic = new THREE.Matrix4().lookAt(EYE, v3(-0.241, 2.162, -0.514), v3(0, 1, 0)).setPosition(-0.238, 2.163, -0.508);
  cyl('gloss', 0.0165, 0.013, 0.026, mic.clone().multiply(upright), GRIP, 24);
  cyl('accent', 0.0128, 0.0128, 0.002, mic.clone().multiply(at(0, 0, 0.0128)).multiply(upright), 0x9a9c9a, 24);

  // Controller plate: the lock of the key, and the collar under the direction switch
  const key = topFrame(TOP.key, 0.001);
  cyl('metal', 0.0125, 0.014, 0.012, key.clone().multiply(at(0, 0, 0.006)).multiply(upright), 0xb4b8b8, 24);
  cyl('gloss', 0.0175, 0.019, 0.005, topFrame(TOP.direction).multiply(at(0, 0, 0.0025)).multiply(upright), 0x1d1f20, 28);

  // Both ends of the worktop
  const mushroom = new THREE.LatheGeometry([[0.0085, 0], [0.0085, 0.016], [0.0195, 0.0175], [0.0205, 0.0225], [0.018, 0.0265], [0, 0.0285]].map(([r, y]) => new THREE.Vector2(r, y)), 28);
  mushroom.rotateX(Math.PI / 2);
  for (const s of [1, -1] as const) {
    const on = (q: At) => wingFrame(s, q, 0.001);
    // Platforms are on the left of the train, so only that pair does anything
    if (s < 0) {
      collar(on(WING.close));
      collar(on(WING.open));
    } else {
      button(on(WING.close), RED);
      button(on(WING.open), 0x1f9e6c);
    }
    if (s < 0) button(on(WING.far), PALE);
    else collar(on(WING.far));
    button(on(WING.lamp), s < 0 ? PALE : RED);
    cyl('metal', 0.0085, 0.0085, 0.018, on(WING.emergency).multiply(at(0, 0, 0.009)).multiply(upright), 0xb9b49c, 20);
    if (s > 0) button(on(WING.knob), RED);
    else b.add('gloss', mushroom, on(WING.knob), 0x2a2b2d);
    b.add('gloss', mushroom, on(WING.end), 0x2a2b2d);
    knob(on(WING.turn));
  }

  // Grab handle let into the front of the desk
  const recess = at(0.3, 1.905, -0.4195);
  rounded('trim', 0.15, 0.062, 0.006, 0.002, recess, 0x2a2926);
  const bar = new THREE.CylinderGeometry(0.0075, 0.0075, 0.15, 16);
  bar.rotateZ(Math.PI / 2);
  b.add('metal', bar, recess.clone().multiply(at(0, 0, 0.018)), 0xd6d9d9);
  for (const x of [-0.07, 0.07]) b.box('metal', 0.008, 0.014, 0.02, recess.clone().multiply(at(x, 0, 0.01)), 0xc4c8c8);

  // Camera that watches the driver, on top of the desk
  rounded('gloss', 0.05, 0.05, 0.05, 0.008, at(-0.99, 2.385, -0.7, -0.1, 0.95), GRIP);
  cyl('metal', 0.013, 0.013, 0.004, at(-0.99, 2.385, -0.7, -0.1, 0.95).multiply(at(0, 0, 0.026)).multiply(upright), 0x3a3d3d, 20);

  // Floor and raised footwell
  b.box('floor', 2.8, 0.04, 3.9, at(0, FLOOR - 0.02, 0.6), 0x565a53);
  b.box('floor', 1.5, 0.23, 1.62, at(0, FLOOR + 0.115, 0.0), 0x4b4f49);
  b.box('accent', 1.5, 0.012, 0.035, at(0, FLOOR + 0.232, 0.795), 0xe0b01e);
  rounded('trim', 0.62, 0.03, 0.3, 0.01, at(0, 1.45, -0.42, 0.42), 0x2b2a27);

  // Seat: pedestal, cushion, back, armrests
  const seatC = 0x3b372f;
  cyl('trim', 0.2, 0.25, 0.05, at(0, 1.385, 0.2), 0x1a1f22);
  cyl('metal', 0.055, 0.055, 0.42, at(0, 1.6, 0.2), 0x7e878a);
  rounded('trim', 0.4, 0.08, 0.4, 0.03, at(0, 1.8, 0.19), 0x1d2225);
  rounded('fabric', 0.5, 0.12, 0.48, 0.05, at(0, 1.885, 0.14, 0.05), seatC);
  rounded('fabric', 0.48, 0.6, 0.11, 0.05, at(0, 2.21, 0.44, 0.13), seatC);
  rounded('trim', 0.44, 0.56, 0.05, 0.02, at(0, 2.2, 0.5, 0.13), 0x1d2225);
  for (const s of [1, -1]) {
    rounded('fabric', 0.07, 0.62, 0.14, 0.03, at(s * 0.235, 2.2, 0.42, 0.13), 0x322f28);
    rounded('trim', 0.06, 0.04, 0.3, 0.018, at(s * 0.31, 2.08, 0.24), 0x1a1f22);
    b.box('metal', 0.02, 0.26, 0.035, at(s * 0.31, 1.95, 0.38), 0x6d7679);
  }

  // Side doors, grab rails beside them and on the windscreen pillars
  for (const s of [1, -1] as const) {
    const x = (y: number) => s * (halfWidth(y) - LINING - 0.008);
    for (const z of [1.0, 1.7]) {
      b.box('trim', 0.03, 1.9, 0.03, at(x(2), FLOOR + 0.95, z), 0xa09f99);
      b.box('trim', 0.006, 1.86, 0.006, at(x(2) - s * 0.016, FLOOR + 0.95, z), 0x22282b);
    }
    b.box('trim', 0.05, 0.05, 0.73, at(x(3.04), 3.04, 1.35), 0xa09f99);
    rounded('metal', 0.03, 0.03, 0.14, 0.01, at(s * 1.29, 1.86, 1.12), 0xb4bcbf);
    for (const z of [0.93, 1.78]) {
      tube('metal', [v3(s * 1.31, 1.75, z), v3(s * 1.26, 1.79, z), v3(s * 1.26, 2.3, z), v3(s * 1.26, 2.76, z), v3(s * 1.31, 2.8, z)], 0.013, 0xc5ccce);
    }
    const on = (y: number, inset: number) => wall(s * 0.51, y, inset);
    tube('metal', [on(2.45, 0.1), on(2.47, 0.15), on(2.65, 0.155), on(2.83, 0.15), on(2.85, 0.1)], 0.011, 0xc5ccce);
  }

  // Back wall: door to the saloon between two cabinets
  const back = 2.42;
  b.box('shell', 2.8, 2.15, 0.04, at(0, FLOOR + 1.06, back + 0.02), WALL_PALE);
  for (const s of [1, -1]) {
    rounded('trim', 0.05, 1.98, 0.05, 0.012, at(s * 0.4, FLOOR + 0.99, back - 0.015), 0x5b5a55);
    rounded('shell', 0.84, 1.62, 0.26, 0.015, at(s * 0.87, FLOOR + 1.12, back - 0.13), 0xc2c2c0);
    b.box('trim', 0.82, 0.16, 0.22, at(s * 0.87, FLOOR + 0.2, back - 0.11), 0x2f2e2b);
    b.box('trim', 0.004, 1.5, 0.004, at(s * 0.87, FLOOR + 1.12, back - 0.261), s > 0 ? 0x403f3c : 0xc2c2c0);
    rounded('metal', 0.02, 0.1, 0.02, 0.006, at(s * 0.55, FLOOR + 1.1, back - 0.268), 0x9aa2a5);
  }
  rounded('trim', 0.85, 0.05, 0.05, 0.012, at(0, FLOOR + 2.0, back - 0.015), 0x5b5a55);
  b.box('shell', 0.74, 1.95, 0.03, at(0, FLOOR + 0.98, back - 0.005), 0xb6b6b4);
  rounded('trim', 0.42, 0.78, 0.024, 0.01, at(0, 2.52, back - 0.022), 0x2c2b29);
  rounded('metal', 0.03, 0.13, 0.04, 0.01, at(0.29, 2.05, back - 0.04), 0xb4bcbf);
  flat(0.62, 0.78, REGIONS.breakers, at(-0.87, 2.4, 2.155, 0, Math.PI, 0));
  // Extinguisher on its bracket
  const red = 0xb71c1c;
  cyl('accent', 0.06, 0.06, 0.36, at(-1.12, FLOOR + 0.6, back - 0.33), red);
  const dome = new THREE.SphereGeometry(0.06, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  b.add('accent', dome, at(-1.12, FLOOR + 0.78, back - 0.33), red);
  dome.dispose();
  cyl('metal', 0.014, 0.014, 0.07, at(-1.12, FLOOR + 0.86, back - 0.33), 0x2b3033);
  b.box('metal', 0.03, 0.02, 0.1, at(-1.12, FLOOR + 0.9, back - 0.36), 0x2b3033);
  b.box('trim', 0.135, 0.02, 0.09, at(-1.12, FLOOR + 0.68, back - 0.3), 0x1a1f22);
}

/** Where the blades turn, how long they are, and how they sweep. */
const WIPER = { pivots: [-0.72, 0.02] as [number, number], baseY: 2.07, from: 0.04, to: 0.7, rest: 0.06, turn: 1.62, periodSec: 1.5 };

/** One blade: a strip kept on the outside of the curved glass at any angle. */
function makeWiper(px: number, mat: THREE.Material): { mesh: THREE.Mesh; set: (angle: number) => void } {
  const N = 14;
  const base = WIPER.baseY;
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array((N + 1) * 2 * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos);
  const idx: number[] = [];
  for (let i = 0; i < N; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  let last = NaN;
  return {
    mesh,
    set: (angle) => {
      if (angle === last) return;
      last = angle;
      const cx = Math.cos(angle);
      const cy = Math.sin(angle);
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const l = WIPER.from + t * (WIPER.to - WIPER.from);
        // The arm is slim; the blade over its outer half is wider
        const w = t < 0.42 ? 0.008 : 0.013;
        for (const k of [0, 1]) {
          const x = px + cx * l - cy * (k ? w : -w);
          const y = base + cy * l + cx * (k ? w : -w);
          pos.setXYZ(i * 2 + k, x, y, EYE_COACH_Z - noseZ(x, y, -0.012));
        }
      }
      pos.needsUpdate = true;
    },
  };
}

interface Control {
  spot: CabHotspot;
  mats: Array<{ mat: THREE.MeshStandardMaterial; base: number; lit: number }>;
  on: boolean;
  /** Moves the part for a press, 0 to 1. */
  press: Array<((t: number) => void) | undefined>;
  t: number;
}

export function buildCabCockpit(
  tcmsTex: THREE.Texture,
  speedoTex: THREE.Texture,
  cctvMat: THREE.MeshBasicMaterial,
  cctvOverlayTex: THREE.Texture
): CabCockpit {
  const group = new THREE.Group();
  group.name = 'cab';
  // Turned to face the way the driver does
  const cab = new THREE.Group();
  cab.position.z = EYE_COACH_Z;
  cab.rotation.y = Math.PI;
  group.add(cab);

  const light = createCabLight();
  const textures: THREE.Texture[] = [];
  const keep = <T extends THREE.Texture>(t: T) => {
    textures.push(t);
    return t;
  };
  const materials: THREE.Material[] = [];
  const std = (p: THREE.MeshStandardMaterialParameters) => {
    const m = light.apply(new THREE.MeshStandardMaterial(p));
    materials.push(m);
    return m;
  };
  const basic = (p: THREE.MeshBasicMaterialParameters) => {
    const m = new THREE.MeshBasicMaterial(p);
    materials.push(m);
    return m;
  };

  const grain = keep(grainTexture());
  const b = new GeoBatch();
  buildStatic(b);
  const bumpy = (k: number) => ({ normalMap: grain, normalScale: new THREE.Vector2(k, k) });
  /** Buttons that are only looked at, lit together by the lamp test. */
  const capsMat = std({ vertexColors: true, roughness: 0.3, metalness: 0 });
  const shellMats: Record<string, THREE.Material> = {
    caps: capsMat,
    trim: std({ vertexColors: true, roughness: 0.68, metalness: 0, ...bumpy(0.28) }),
    shell: std({ vertexColors: true, roughness: 0.5, metalness: 0 }),
    gloss: std({ vertexColors: true, roughness: 0.3, metalness: 0 }),
    metal: std({ vertexColors: true, roughness: 0.3, metalness: 0.85 }),
    accent: std({ vertexColors: true, roughness: 0.42, metalness: 0 }),
    floor: std({ vertexColors: true, roughness: 0.9, metalness: 0, ...bumpy(1) }),
    fabric: std({ vertexColors: true, roughness: 0.95, metalness: 0, ...bumpy(1.4) }),
    print: light.print(std({ map: keep(cabPrintTexture()), roughness: 0.5, metalness: 0 })),
    lamp: basic({ vertexColors: true }),
  };
  const body = b.build(shellMats);
  body.traverse((o) => {
    o.castShadow = false;
    const { geometry, material } = o as THREE.Mesh;
    if (material === shellMats.trim || material === shellMats.shell || material === shellMats.floor) shadeCab(geometry);
  });
  cab.add(body);
  // What stands on the desk or is part of it; the worktop itself and the plates lie flat
  for (const o of body.children as THREE.Mesh[]) {
    if (['trim', 'shell', 'gloss', 'metal', 'caps'].some((k) => o.material === shellMats[k])) light.shadow.addFixed(o.geometry);
  }

  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = cab, frame?: THREE.Matrix4) => {
    const o = new THREE.Mesh(g, m);
    if (frame) o.applyMatrix4(frame);
    if (m instanceof THREE.MeshStandardMaterial && !m.transparent) o.receiveShadow = true;
    parent.add(o);
    return o;
  };

  const shadeMat = basic({ vertexColors: true, transparent: true, depthWrite: false });
  mesh(contactShade(), shadeMat).renderOrder = -1;

  // Ceiling light bar
  const lampMat = basic({ color: 0x2c3032 });
  mesh(new THREE.BoxGeometry(0.12, 0.012, 1.1), lampMat, cab, at(0, 3.196, 0.55));

  const saloonMat = basic({ map: keep(rearDoorTexture()), color: 0xb8b8b8 });
  mesh(new THREE.PlaneGeometry(0.36, 0.72), saloonMat, cab, at(0, 2.52, 2.384, 0, Math.PI, 0));

  // Displays. The small one on the left shows the line, and the platform while there is a picture of it
  const screenOf = (w: number) => new THREE.PlaneGeometry(w, w * 0.7031);
  const tcmsMat = light.screen(basic({ map: tcmsTex }));
  const speedoMat = light.screen(basic({ map: speedoTex }));
  light.screen(cctvMat);
  const smallFrame = onLeft(LEFT.screen.at).multiply(at(0, 0, 0.0022));
  const small = mesh(screenOf(LEFT.screen.w), tcmsMat, cab, smallFrame);
  const dial = mesh(screenOf(0.297), speedoMat, cab, fasciaFrame(0, CENTRE_Y / FASCIA_LEN, 0.0072));
  const sideW = 0.213;
  mesh(screenOf(sideW), tcmsMat, cab, sideFrame(-1).multiply(at(0, 0, 0.001)));
  const rightFrame = sideFrame(1).multiply(at(0, 0, 0.001));
  mesh(screenOf(sideW), cctvMat, cab, rightFrame);
  const overlayMat = basic({ map: cctvOverlayTex, transparent: true, depthWrite: false });
  const strip = (w: number) => new THREE.PlaneGeometry(w, w * 0.0704);
  const onScreen = (w: number) => at(0, w * 0.3165, 0.001);
  const cctvOverlayMesh = mesh(strip(sideW), overlayMat, cab, rightFrame.clone().multiply(onScreen(sideW)));
  mesh(strip(LEFT.screen.w), overlayMat, cctvOverlayMesh, cctvOverlayMesh.matrix.clone().invert().multiply(smallFrame).multiply(onScreen(LEFT.screen.w))).renderOrder = 1;
  cctvOverlayMesh.renderOrder = 1;
  cctvOverlayMesh.visible = false;

  // --- Moving parts ---
  const targets: THREE.Object3D[] = [];
  const controls = new Map<CabAction, Control>();
  const spots = new Map<THREE.Object3D, CabHotspot>();
  const hitMat = basic({ visible: false });
  const target = (spot: CabHotspot, geo: THREE.BufferGeometry, parent: THREE.Object3D, frame?: THREE.Matrix4) => {
    const o = mesh(geo, hitMat, parent, frame);
    o.visible = false;
    targets.push(o);
    spots.set(o, spot);
    return o;
  };
  const register = (spot: CabHotspot, mats: Control['mats'], press?: (t: number) => void) => {
    const had = controls.get(spot.action);
    if (!had) controls.set(spot.action, { spot, mats, on: false, press: [press], t: 0 });
    else {
      // The same thing can be worked from two places, and both move
      had.mats.push(...mats);
      had.press.push(press);
    }
  };
  const mount = (frame: THREE.Matrix4) => {
    const g = new THREE.Group();
    g.applyMatrix4(frame);
    cab.add(g);
    return g;
  };

  const capGeo = capShape();
  const hitGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.02, 12);
  hitGeo.rotateX(Math.PI / 2);
  const pushButton = (frame: THREE.Matrix4, color: number, spot: CabHotspot) => {
    const root = mount(frame);
    const mat = std({ color, roughness: 0.3, emissive: color, emissiveIntensity: 0.1 });
    const cap = mesh(capGeo, mat, root);
    target(spot, hitGeo, root, at(0, 0, 0.006));
    register(spot, [{ mat, base: 0.1, lit: 0.95 }], (t) => (cap.position.z = -0.0045 * t));
  };
  const openSpot: CabHotspot = { action: 'doorsOpen', label: 'Open doors', key: 'E' };
  const closeSpot: CabHotspot = { action: 'doorsClose', label: 'Close doors', key: 'E' };
  const hornSpot: CabHotspot = { action: 'horn', label: 'Horn (hold)', key: 'H' };
  const ebSpot: CabHotspot = { action: 'emergency', label: 'Emergency brake', key: 'Space' };
  const spare = (s: CabHotspot): CabHotspot => ({ ...s, spare: true });
  // Doors at the left end of the worktop: platforms are on the left of the train
  pushButton(wingFrame(-1, WING.open, 0.001), 0x1f9e6c, openSpot);
  pushButton(wingFrame(-1, WING.close, 0.001), 0xb8221c, closeSpot);
  // The small screen is a touch screen, and in view while driving, so it works the doors as well
  target({ action: 'doors', label: 'Doors', key: 'E' }, new THREE.PlaneGeometry(LEFT.screen.w, LEFT.screen.h), cab, smallFrame);
  const [matrixL, matrixR] = TOP.columns;
  const [rowFar, rowMid, rowNear] = TOP.rows;
  pushButton(topFrame([matrixR, rowFar], 0.001), 0xdcdcd2, { action: 'pa', label: 'Announce the next station', key: '' });
  pushButton(topFrame([matrixR, rowMid], 0.001), 0xb8221c, hornSpot);
  pushButton(topFrame([matrixL, rowNear], 0.001), 0x1f9e6c, { action: 'ato', label: 'Start autopilot', key: 'A' });
  pushButton(topFrame([matrixR, rowNear], 0.001), 0xb8221c, { action: 'atoOff', label: 'Autopilot off', key: 'A' });
  pushButton(wingFrame(1, WING.far, 0.001), 0xdcdcd2, { action: 'lampTest', label: 'Lamp test', key: '' });
  // Lights with the emergency brake, and is not pressed
  const ebLampMat = std({ color: 0xb8221c, roughness: 0.3, emissive: 0xb8221c, emissiveIntensity: 0.1 });
  mesh(capGeo, ebLampMat, cab, onRight(RIGHT.emergency));
  const knobs: Partial<Record<CabAction, THREE.Mesh>> = {};
  const rotary = (frame: THREE.Matrix4, geo: THREE.BufferGeometry, spot: CabHotspot, hit: THREE.BufferGeometry = hitGeo) => {
    const root = mount(frame);
    const mat = std({ vertexColors: true, roughness: 0.42, emissive: 0x2fb7b2, emissiveIntensity: 0 });
    light.shadow.addMoving((knobs[spot.action] = mesh(geo, mat, root)));
    target(spot, hit, root, at(0, 0, 0.01));
    register(spot, [{ mat, base: 0, lit: 0 }]);
  };
  const knobGeo = knobShape(0);
  rotary(onLeft([LEFT.wiper, LEFT.knobY]), knobGeo, { action: 'wiper', label: 'Wiper', key: '' });
  rotary(onLeft([LEFT.headlight, LEFT.knobY]), knobGeo, { action: 'headlight', label: 'Headlights', key: '' });
  rotary(onLeft([LEFT.cabLight, LEFT.knobY]), knobGeo, { action: 'cabLight', label: 'Cab light', key: '' });
  rotary(topFrame(TOP.direction, 0.004), knobShape(0.016), { action: 'direction', label: 'Forward / reverse', key: 'R' });
  // The key stands upright in its lock, so that it shows which way it is turned
  const keySpot: CabHotspot = { action: 'key', label: 'Turn the key', key: 'K' };
  const keyGeo = fuse((g) => {
    g.box('x', 0.0032, 0.0085, 0.014, at(0, 0, 0.005), 0xc9cccc);
    g.add('x', new THREE.TorusGeometry(0.0115, 0.0042, 8, 24).rotateY(Math.PI / 2), at(0, 0, 0.0235), GRIP);
  });
  rotary(topFrame(TOP.key, 0.013), keyGeo, keySpot, hitGeo.clone().scale(1, 1, 3).translate(0, 0, 0.006));
  // Amber, like the button that asks for it
  controls.get('key')!.mats[0].mat.emissive.setHex(0xffa51e);

  // Mushrooms: the emergency brake at both ends, with its turn-to-release arrows
  const ebHead = fuse((g) => {
    const head = new THREE.LatheGeometry([[0.009, 0.0155], [0.0205, 0.0165], [0.0218, 0.0215], [0.0195, 0.0255], [0.011, 0.0275], [0, 0.028]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
    g.add('x', head.rotateX(Math.PI / 2), undefined, 0xc41f17);
    for (const turn of [0.3, 0.3 + Math.PI]) {
      const m = at(0, 0, 0.0277, 0, 0, turn);
      g.add('x', new THREE.RingGeometry(0.0118, 0.0146, 14, 1, 0, 2.1), m, 0xf4f1ea);
      const tip = new THREE.CircleGeometry(0.0038, 3);
      g.add('x', tip, m.clone().multiply(at(Math.cos(2.2) * 0.0132, Math.sin(2.2) * 0.0132, 0, 0, 0, 2.2 + Math.PI / 2)), 0xf4f1ea);
    }
  });
  const headHit = new THREE.CylinderGeometry(0.0225, 0.0225, 0.03, 16);
  headHit.rotateX(Math.PI / 2);
  const mushroom = (frame: THREE.Matrix4, geo: THREE.BufferGeometry, emissive: number, base: number, spot: CabHotspot) => {
    const root = mount(frame);
    const mat = std({ vertexColors: true, roughness: 0.32, emissive, emissiveIntensity: base });
    const cap = mesh(geo, mat, root);
    target(spot, headHit, root, at(0, 0, 0.016));
    register(spot, [{ mat, base, lit: 0.55 }], (t) => (cap.position.z = -0.006 * t));
  };
  for (const s of [-1, 1] as const) mushroom(wingFrame(s, WING.emergency, 0.001), ebHead, 0xff1a12, 0.04, spare(ebSpot));

  // Power and brake handle: a tapered bar across a short neck, turning about a pin under the desk
  const leverRoot = mount(topFrame(TOP.lever));
  const lever = new THREE.Group();
  lever.position.z = -LEVER.depth;
  leverRoot.add(lever);
  const gripMat = std({ vertexColors: true, roughness: 0.28, emissive: 0x2fb7b2, emissiveIntensity: 0 });
  const handle = fuse((g) => {
    const L = LEVER.length;
    const across = (x: number, h: number, r0: number, r1: number) => {
      const c = new THREE.CylinderGeometry(r1, r0, h, 22);
      g.add('x', c.rotateZ(-Math.PI / 2), at(x, 0, L), GRIP);
    };
    g.add('x', new RoundedBoxGeometry(0.019, 0.022, L - LEVER.depth + 0.02, 1, 0.003), at(0, 0, (L + LEVER.depth) / 2 - 0.01), 0x0f1011);
    g.add('x', new RoundedBoxGeometry(0.026, 0.034, 0.034, 2, 0.006), at(0, 0, L), 0x111213);
    across(-0.033, 0.044, 0.0125, 0.0155);
    across(0.038, 0.054, 0.0155, 0.0125);
    across(-0.0565, 0.003, 0.009, 0.0125);
    across(0.0665, 0.003, 0.0125, 0.009);
    // Yellow pointer at the foot, against the scale
    const wedge = new THREE.CylinderGeometry(0.0006, 0.0065, 0.016, 4);
    g.add('x', wedge.rotateZ(Math.PI / 2), at(-0.0155, 0, LEVER.depth + 0.004), 0xf0dc1e);
  });
  light.shadow.addMoving(mesh(handle, gripMat, lever));
  // The handle stands well clear of the desk, so its shade there is faint and wide
  const underLever = mesh(softSpot(0.085, 0.05, 0.42), shadeMat, leverRoot, at(0, 0, 0.0016));
  underLever.renderOrder = -1;
  const leverSpot: CabHotspot = { action: 'lever', label: 'Power / brake (drag)', key: 'W S' };
  const gripHit = target(leverSpot, new THREE.BoxGeometry(0.145, 0.05, 0.05), lever, at(0, 0, LEVER.length));
  // Lessons point at the bar itself, which shows in the driver's resting view; the scale below it does not
  target(spare(leverSpot), new THREE.BoxGeometry(0.04, 0.04, 0.09), lever, at(0, 0, LEVER.length - 0.06));
  const scaleHit = target(spare(leverSpot), new THREE.BoxGeometry(0.1, 0.15, 0.004), leverRoot, at(-0.036, -0.005, 0.002));
  register(leverSpot, [{ mat: gripMat, base: 0, lit: 0 }]);

  // Needles of the three pressure gauges
  const needleGeo = fuse((g) => {
    const R = RIGHT.gaugeR;
    g.box('x', R * 0.95, 0.0017, 0.0008, at(R * 0.33, 0, 0.006), 0xeeeee8);
    g.add('x', new THREE.CylinderGeometry(0.0032, 0.0032, 0.002, 12).rotateX(Math.PI / 2), at(0, 0, 0.006), 0xeeeee8);
  });
  const needleMat = std({ vertexColors: true, roughness: 0.4 });
  const gaugeOf = (q: At, max: number) => {
    const needle = mesh(needleGeo, needleMat, mount(onRight(q)));
    return (bar: number) => (needle.rotation.z = -(Math.PI * 0.75 + (bar / max) * Math.PI * 1.5));
  };
  const showReservoir = gaugeOf(RIGHT.reservoir, 10);
  const showCylinder = gaugeOf(RIGHT.cylinder, 5);
  const showPipe = gaugeOf(RIGHT.pipe, 10);

  // Glass
  const glassMat = light.glass(basic({ map: keep(screenTintTexture()), transparent: true, depthWrite: false }));
  const sideGlassMat = light.glass(basic({ color: 0x0c1817, opacity: 0.1, transparent: true, depthWrite: false }));
  const paneSheet = (o: Opening, inset: number) => sheet(
    steps(o.y0, o.y1, 8).map((y) => steps(o.u0, o.u1, 24).map((u) => wall(u, y, inset))),
    EYE,
    { unitUv: true }
  );
  mesh(paneSheet(SCREEN, 0.04), glassMat).renderOrder = 4;
  const sides = new GeoBatch();
  for (const s of [1, -1] as const) for (const o of [quarter(s), doorWindow(s)]) sides.add('x', paneSheet(o, 0.04));
  mesh(sides.geometries().get('x')!, sideGlassMat).renderOrder = 4;

  const wiperMat = basic({ color: 0x0c0f11, side: THREE.DoubleSide });
  const wipers = WIPER.pivots.map((px) => makeWiper(px, wiperMat));
  for (const w of wipers) cab.add(w.mesh);
  const rainOnGlass = buildWindscreenRain(paneSheet(SCREEN, 0), WIPER);
  cab.add(rainOnGlass.mesh);

  // --- Behaviour ---
  let weather: WeatherMode = 'day';
  let hover: CabAction | null = null;
  let pressed: CabAction | null = null;
  let leverAngle = 0;
  let brakeBar = 0;
  let pipeBar = 5;
  let reservoirBar = 8.6;
  let testSec = 0;
  let wipePhase = 0;
  let lampOn = -1;
  let on = true;
  let waking = false;
  let glowSec = 0;
  /** From 0 as the key turns to 1 with the desk awake. */
  let awake = 1;
  const WAKE_SEC = 1.3;

  /** Displays dim themselves after dark, and come up last as the desk wakes. */
  function setScreens(): void {
    const k = (isNight(weather) ? 0.72 : 1) * (on ? smooth(0.55, 1, awake) : 0);
    for (const m of [tcmsMat, speedoMat, cctvMat]) m.color.setScalar(k);
  }

  function setLamps(lit: boolean): void {
    const key = (lit ? 1 : 0) + (isNight(weather) ? 2 : isRain(weather) ? 4 : 0) + (on ? 8 : 0);
    if (key === lampOn) return;
    lampOn = key;
    const night = isNight(weather);
    light.setLamps(lit ? (night ? 3.3 : 5) : night ? 0.12 : 0, !on ? 0 : night ? 0.07 : 0.02);
    (shellMats.lamp as THREE.MeshBasicMaterial).color.setScalar(on ? 1 : 0.15);
    saloonMat.color.setHex(on ? 0xb8b8b8 : 0x2a2c2c);
    light.setVeil(night ? 0.012 : isRain(weather) ? 0.4 : 0.62);
    lampMat.color.setHex(lit ? 0xfff4e2 : 0x2c3032);
  }

  function update(st: CabState, dt: number, handDt: number): void {
    const turned = st.on !== on;
    on = st.on;
    if (turned) awake = on && !waking ? 1 : 0;
    if (!on) waking = false;
    if (turned || awake < 1) {
      if (on) awake = Math.min(1, awake + handDt / WAKE_SEC);
      setScreens();
    }
    setLamps(st.cabLight && on);
    small.material = cctvOverlayMesh.visible ? cctvMat : tcmsMat;
    const k = 1 - Math.exp(-handDt * 16);
    const leverBy = ((-LEVER_ANGLE[st.notch] * Math.PI) / 180 - leverAngle) * k;
    leverAngle += leverBy;
    // The last hair of a movement does not show in the shadows
    if (Math.abs(leverBy) > 2e-4) light.shadow.touch();
    lever.rotation.x = leverAngle;
    holdLever();
    underLever.position.y = -Math.sin(leverAngle) * LEVER.length * 0.85 - 0.008;

    // Brake cylinder pressure builds and bleeds rather than jumping
    const want = st.notch < 0 ? 0.6 + (-st.notch / 4) * 3.2 : 0;
    brakeBar += (want - brakeBar) * (1 - Math.exp(-dt * 4));
    showCylinder(brakeBar);
    // The brake pipe is full with the brakes off, loses air as they go on, and empties in an emergency
    pipeBar += ((st.notch === -4 ? 0 : 5 - Math.max(0, -st.notch) * 0.5) - pipeBar) * (1 - Math.exp(-dt * (st.notch === -4 ? 5 : 2)));
    if (!on) pipeBar = 0;
    showPipe(pipeBar);
    // Braking draws on the main reservoir, and the compressor fills it again
    reservoirBar += (8.6 - brakeBar * 0.3 - reservoirBar) * (1 - Math.exp(-dt * 0.5));
    showReservoir(reservoirBar);

    if (pressed !== 'lampTest') testSec = Math.max(0, testSec - handDt);
    const test = on && testSec > 0;
    capsMat.color.setScalar(test ? 5 : 1);

    const lit: Partial<Record<CabAction, boolean>> = {
      doorsOpen: st.doorsOpen,
      doorsClose: !st.doorsOpen,
      ato: st.atoActive,
      atoOff: !st.atoActive,
      emergency: st.notch === -4,
    };
    for (const [action, c] of controls) {
      const down = pressed === action || (action === 'emergency' && st.notch === -4);
      c.t += ((down ? 1 : 0) - c.t) * (1 - Math.exp(-handDt * 30));
      for (const press of c.press) press?.(c.t);
      for (const m of c.mats) m.mat.emissiveIntensity = (!on ? 0 : lit[action] || test ? m.lit : m.base) + (hover === action ? 0.3 : 0);
    }
    // The one thing to do in a dark cab glows softly
    if (!on) controls.get('key')!.mats[0].mat.emissiveIntensity += 0.35 + 0.25 * Math.sin((glowSec += handDt) * 4);
    keySpot.label = on ? 'The train is on' : 'Turn the key';
    keySpot.key = on ? '' : 'K';
    ebLampMat.emissiveIntensity = !on ? 0 : st.notch === -4 || test ? 0.95 : 0.1;
    const turn: Array<[CabAction, boolean]> = [
      ['wiper', st.wiper],
      ['headlight', st.headlight],
      ['cabLight', st.cabLight],
      ['direction', st.direction === 1],
      ['key', on],
    ];
    for (const [action, right] of turn) {
      const o = knobs[action]!;
      const by = ((right ? -0.75 : 0.75) - o.rotation.z) * k;
      o.rotation.z += by;
      if (Math.abs(by) > 2e-3) light.shadow.touch();
    }

    // Blades finish their sweep before parking
    const wiping = st.wiper && on;
    if (wiping || wipePhase > 0) {
      wipePhase += dt / WIPER.periodSec;
      if (wipePhase >= 1) wipePhase = wiping ? wipePhase % 1 : 0;
    }
    const sweep = WIPER.rest + (0.5 - 0.5 * Math.cos(wipePhase * Math.PI * 2)) * WIPER.turn;
    for (const w of wipers) w.set(sweep);
    rainOnGlass.update(wipePhase, dt);
  }

  let driver: CabDriver | null = null;
  let gone = false;
  const gripAt = v3(0, 0, 0);
  function holdLever(): void {
    if (!driver) return;
    gripAt.set(0, -Math.sin(leverAngle) * LEVER.length, Math.cos(leverAngle) * LEVER.length - LEVER.depth).applyMatrix4(leverRoot.matrix);
    driver.hold(gripAt, leverAngle);
  }

  let tea: TeaGlass | null = null;
  // On top of the desk, against the windscreen, clear of the displays and of the track ahead
  const teaSpot = v3(-0.42, 2.352, -0.9);

  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const eye = v3(0, 0, 0);
  const toCab = new THREE.Matrix4();
  const toSun = v3(0, 0, 0);

  return {
    group,
    cctvOverlayMesh,
    dial,
    targets,
    hotspotOf: (o) => spots.get(o) ?? null,
    notchAt: (hit) => {
      if (hit.object !== scaleHit || hit.object === gripHit) return null;
      return nearest(leverRoot.worldToLocal(hit.point.clone()).y, slotY);
    },
    dragNotch: (from, up, camera, viewH) => {
      const a = leverRoot.localToWorld(v3(0, -0.1, 0.09)).project(camera);
      const c = leverRoot.localToWorld(v3(0, 0.1, 0.09)).project(camera);
      const perMetre = Math.max(80, (Math.abs(c.y - a.y) * viewH) / 2 / 0.2);
      return nearest(reach(from) + up / perMetre, reach);
    },
    setHover: (a) => (hover = a),
    setPressed: (a) => {
      pressed = a;
      // Started here, as a quick click can come and go between two frames
      if (a === 'lampTest') testSec = 2;
    },
    wake: () => {
      waking = true;
      testSec = WAKE_SEC;
    },
    placeCamera: (camera, look, speedMs, t) => {
      cab.updateWorldMatrix(true, false);
      // The head moves with the gaze, which is what makes near things slide against far ones
      const side = Math.sin(look.yaw);
      const down = Math.max(0, CAB_REST_PITCH - look.pitch);
      const shake = cabShake(t, speedMs);
      eye.set(
        -side * 0.17 + shake.x,
        EYE_Y + shake.y - down * 0.05,
        -Math.abs(side) * 0.05 - down * 0.16
      );
      camera.position.copy(eye).applyMatrix4(cab.matrixWorld);
      cab.getWorldQuaternion(q);
      camera.quaternion.copy(q).multiply(new THREE.Quaternion().setFromEuler(e.set(look.pitch, look.yaw, 0)));
      const fov = camera.aspect < 1 ? 74 : 62;
      if (Math.abs(camera.fov - fov) > 0.1) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld(true);
    },
    syncLight: (camera, renderer, sun) => {
      camera.updateMatrixWorld();
      if (renderer && group.visible) {
        const shines = sun && sun.castShadow && sun.intensity > 0.02;
        if (shines) {
          toCab.copy(cab.matrixWorld).invert();
          toSun.copy(sun.position).sub(sun.target.position).transformDirection(toCab);
        }
        light.shadow.update(renderer, shines ? toSun : null, cab);
      }
      light.sync(camera, cab.matrixWorld);
    },
    setWeather: (mode) => {
      weather = mode;
      setScreens();
    },
    setRain: (k) => rainOnGlass.set(k, isNight(weather)),
    update,
    setTea: (st, dt) => {
      if (st && !tea) {
        tea = buildTeaGlass(std);
        tea.group.position.copy(teaSpot);
        cab.add(tea.group);
      }
      if (!tea) return;
      tea.group.visible = !!st;
      if (st) tea.update(st, dt);
    },
    teaAt: (target) => {
      cab.updateWorldMatrix(true, false);
      return target.copy(teaSpot).applyMatrix4(cab.matrixWorld);
    },
    prepare: light.shadow.prepare,
    seatDriver: async () => {
      const made = await loadCabDriver(std({ vertexColors: true, roughness: 0.72, metalness: 0 }));
      if (gone) return made.dispose();
      driver = made;
      holdLever();
      cab.add(driver.group);
      light.shadow.addMoving(driver.mesh, driver.pose);
      light.shadow.touch();
    },
    dispose: () => {
      gone = true;
      driver?.dispose();
      tea?.dispose();
      light.shadow.dispose();
      disposeGroup(group);
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
