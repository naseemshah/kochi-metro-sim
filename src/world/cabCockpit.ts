// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Notch, WeatherMode } from '../types';
import { createCabLight } from './cabLight';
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
 * origin. The desk is one cross-section swept across the cab and round both sides of the driver;
 * everything mounted on it is placed by distance along that sweep.
 */

export type CabAction =
  | 'doorsOpen'
  | 'doorsClose'
  | 'horn'
  | 'emergency'
  | 'ato'
  | 'direction'
  | 'headlight'
  | 'cabLight'
  | 'wiper'
  | 'lever';

export interface CabState {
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
  placeCamera: (camera: THREE.PerspectiveCamera, look: CabLook, speedMs: number, elapsedSec: number) => void;
  /** Call once the camera is final, just before drawing. */
  syncLight: (camera: THREE.Camera) => void;
  setWeather: (mode: WeatherMode) => void;
  /** Rain on the windscreen, 0 to 1. */
  setRain: (k: number) => void;
  /** `dt` is the time of the world, for wiper and rain; `handDt` the player's own, for what they work. */
  update: (state: CabState, dt: number, handDt: number) => void;
  /** Stands a glass of tea on the desk, or takes it away. */
  setTea: (tea: TeaGlassState | null, dt: number) => void;
  /** Where the glass stands, in the world. */
  teaAt: (target: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

type V3 = THREE.Vector3;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Where the driver sits, in the coach frame, and eye height above the track datum. */
const EYE_COACH_Z = 9.45;
const EYE_Y = 2.68;
const EYE = v3(0, EYE_Y, 0);
/** Resting gaze: far enough down to take in the displays. */
export const CAB_REST_PITCH = -0.2;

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

const FASCIA_LOW: [number, number] = [0.34, 2.1];
const FASCIA_HIGH: [number, number] = [0.48, 2.335];
const FASCIA_LEN = Math.hypot(0.14, 0.235);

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
function fasciaPatch(d0: number, d1: number, v0: number, v1: number, lift: number): THREE.BufferGeometry {
  const ds = steps(d0, d1, 14);
  return sheet(
    steps(v0, v1, 1).map((v) =>
      ds.map((d) => v3(0, 0, 0).setFromMatrixPosition(fasciaFrame(d, v, lift)))
    ),
    EYE,
    { unitUv: true }
  );
}

// --- Printed surfaces ------------------------------------------------------------------------------

/** Side panels: `d` range along the desk, `v` range up the fascia. */
const PANEL_W = 0.44;
const PANEL_V: [number, number] = [0.035, 0.965];
const LEFT_D0 = -0.985;
const RIGHT_D0 = 0.545;
const PANEL_PX = { w: 1408, h: Math.round((1408 * FASCIA_LEN * 0.93) / PANEL_W) };

const LEVER = { a: 0.17, depth: 0.16, length: 0.252 };
const LEVER_ANGLE: Record<Notch, number> = {
  [3]: 30, [2]: 20, [1]: 10, [0]: 0, [-1]: -10, [-2]: -19, [-3]: -27, [-4]: -35,
};
const NOTCHES: Notch[] = [3, 2, 1, 0, -1, -2, -3, -4];
/** Height of a notch on the scale, in metres up the fascia from the middle. */
const slotY = (n: Notch) => LEVER.depth * Math.tan((LEVER_ANGLE[n] * Math.PI) / 180);
const nearestNotch = (y: number) =>
  NOTCHES.reduce((best, n) => (Math.abs(slotY(n) - y) < Math.abs(slotY(best) - y) ? n : best), 0 as Notch);

const PAINT = '#515c63';
const INK = '#ffffff';

function panelBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = PAINT;
  ctx.fillRect(0, 0, w, h);
  const rnd = seededRandom(7);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 7;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  for (const [x, y] of [[30, 30], [w - 30, 30], [30, h - 30], [w - 30, h - 30]]) {
    ctx.fillStyle = '#8b9498';
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, 7);
    ctx.fill();
    ctx.fillStyle = '#30373b';
    ctx.fillRect(x - 7, y - 2, 14, 4);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
}

interface Legend {
  a: number;
  v: number;
  lines: string[];
}
function legends(ctx: CanvasRenderingContext2D, w: number, h: number, list: Legend[]): void {
  ctx.fillStyle = INK;
  ctx.font = '700 40px Inter, Arial, sans-serif';
  for (const l of list) {
    l.lines.forEach((t, i) => ctx.fillText(t, l.a * w, (1 - l.v) * h + i * 42));
  }
}

/** Panel height fraction of a fascia height, for lettering that must line up with hardware. */
const panelV = (v: number) => (v - PANEL_V[0]) / (PANEL_V[1] - PANEL_V[0]);

const ROW_HIGH = 0.72;
const ROW_LOW = 0.27;

function leftPanelTexture(): THREE.CanvasTexture {
  const { w, h } = PANEL_PX;
  return canvasTexture(w, h, (ctx) => {
    panelBase(ctx, w, h);
    ctx.strokeStyle = 'rgba(223,230,232,0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(w * 0.775, h * 0.07, w * 0.185, h * 0.86);
    legends(ctx, w, h, [
      { a: 0.867, v: panelV(ROW_HIGH) - 0.21, lines: ['OPEN'] },
      { a: 0.867, v: panelV(ROW_LOW) - 0.2, lines: ['CLOSE'] },
      { a: 0.66, v: panelV(ROW_HIGH) - 0.21, lines: ['HORN'] },
      { a: 0.66, v: panelV(ROW_LOW) - 0.2, lines: ['WIPER'] },
      { a: 0.46, v: panelV(ROW_HIGH) - 0.21, lines: ['HEADLIGHT'] },
      { a: 0.46, v: panelV(ROW_LOW) - 0.2, lines: ['CAB LIGHT'] },
      { a: 0.17, v: 0.13, lines: ['BRAKE CYL.'] },
    ]);
    ctx.font = '700 34px Inter, Arial, sans-serif';
    ctx.fillText('DOORS', w * 0.867, h * 0.115);
  });
}

function rightPanelTexture(): THREE.CanvasTexture {
  const { w, h } = PANEL_PX;
  return canvasTexture(w, h, (ctx) => {
    panelBase(ctx, w, h);
    const x0 = LEVER.a * w;
    const mid = h / 2;
    const px = h / (FASCIA_LEN * 0.93);
    ctx.font = '800 52px Inter, Arial, sans-serif';
    for (const n of NOTCHES) {
      const y = mid - slotY(n) * px;
      ctx.fillStyle = n > 0 ? '#7dffb4' : n === 0 ? '#ffffff' : n === -4 ? '#ff8078' : '#ffc97a';
      ctx.fillRect(x0 + 100, y - 3, 42, 6);
      ctx.textAlign = 'left';
      ctx.fillText(n === 0 ? 'N' : n === -4 ? 'EB' : n > 0 ? `P${n}` : `B${-n}`, x0 + 156, y + 2);
    }
    ctx.textAlign = 'center';
    legends(ctx, w, h, [
      { a: 0.56, v: panelV(ROW_HIGH) - 0.21, lines: ['AUTO'] },
      { a: 0.56, v: panelV(ROW_LOW) - 0.2, lines: ['REV   FWD'] },
      { a: 0.83, v: 0.13, lines: ['EMERGENCY'] },
    ]);
  });
}

function gaugeTexture(): THREE.CanvasTexture {
  return canvasTexture(384, 384, (ctx) => {
    ctx.translate(192, 192);
    ctx.fillStyle = '#eef0ea';
    ctx.beginPath();
    ctx.arc(0, 0, 192, 0, 7);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ctx.strokeStyle = '#14191c';
    ctx.font = '700 32px Inter, Arial, sans-serif';
    for (let i = 0; i <= 25; i++) {
      const a = Math.PI * 0.75 + (i / 25) * Math.PI * 1.5;
      const big = i % 5 === 0;
      ctx.lineWidth = big ? 7 : 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (big ? 138 : 152), Math.sin(a) * (big ? 138 : 152));
      ctx.lineTo(Math.cos(a) * 170, Math.sin(a) * 170);
      ctx.stroke();
      if (big) ctx.fillText(String(i / 5), Math.cos(a) * 108, Math.sin(a) * 108);
    }
    ctx.font = '700 28px Inter, Arial, sans-serif';
    ctx.fillText('bar', 0, 92);
  });
}

function rearDoorTexture(): THREE.CanvasTexture {
  // Lit saloon seen through the small window in the back wall
  return canvasTexture(256, 460, (ctx) => {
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

function breakerTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 640, (ctx) => {
    ctx.fillStyle = '#d4d8d5';
    ctx.fillRect(0, 0, 512, 640);
    ctx.font = '600 15px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    for (let r = 0; r < 5; r++) {
      ctx.fillStyle = '#3a4246';
      ctx.fillRect(28, 40 + r * 118, 456, 66);
      for (let c = 0; c < 11; c++) {
        const x = 34 + c * 41;
        ctx.fillStyle = '#eceeeb';
        ctx.fillRect(x, 46 + r * 118, 36, 54);
        ctx.fillStyle = (r * 11 + c) % 13 === 5 ? '#b8442e' : '#20272a';
        ctx.fillRect(x + 11, 54 + r * 118, 14, 24);
        ctx.fillStyle = '#4d575b';
        ctx.fillText(`F${r * 11 + c + 1}`, x + 18, 124 + r * 118);
      }
    }
  });
}

function timetableTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 360, (ctx) => {
    ctx.fillStyle = '#f7f5ec';
    ctx.fillRect(0, 0, 512, 360);
    ctx.fillStyle = '#0a8f93';
    ctx.fillRect(0, 0, 512, 62);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 32px Inter, Arial, sans-serif';
    ctx.fillText('BLUE LINE', 20, 43);
    ctx.fillStyle = '#23303a';
    ctx.font = '600 24px Inter, Arial, sans-serif';
    ctx.fillText('Aluva – Thrippunithura', 20, 104);
    ctx.font = '500 20px Inter, Arial, sans-serif';
    ['Line speed 80 km/h', 'Three-coach stop board', 'Doors: left-hand side'].forEach((t, i) =>
      ctx.fillText(t, 20, 150 + i * 34)
    );
    ctx.strokeStyle = '#c4c9c4';
    for (let y = 262; y < 350; y += 26) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(492, y);
      ctx.stroke();
    }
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

function grainTexture(): THREE.CanvasTexture {
  const t = canvasTexture(
    256,
    256,
    (ctx) => {
      const rnd = seededRandom(21);
      const img = ctx.createImageData(256, 256);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = 118 + rnd() * 40;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    },
    true
  );
  t.colorSpace = THREE.NoColorSpace;
  t.repeat.set(3, 3);
  return t;
}

// --- Assembly --------------------------------------------------------------------------------------

const WALL_PALE = 0xc6cac6;
const WALL_DARK = 0x596367;
const DESK_DARK = 0x616b70;
const HOOD = 0x343a3d;
const TEAL = 0x12a3a6;
const RUBBER = 0x0b0e10;

function buildStatic(b: GeoBatch): void {
  const rounded = (key: string, w: number, h: number, d: number, r: number, m: THREE.Matrix4, color: number) => {
    const g = new RoundedBoxGeometry(w, h, d, 3, r);
    b.add(key, g, m, color);
    g.dispose();
  };
  const tube = (key: string, pts: V3[], r: number, color: number) => {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 5, r, 10);
    b.add(key, g, undefined, color);
    g.dispose();
  };
  const cyl = (key: string, r0: number, r1: number, h: number, m: THREE.Matrix4, color: number, seg = 28) => {
    const g = new THREE.CylinderGeometry(r0, r1, h, seg);
    b.add(key, g, m, color);
    g.dispose();
  };

  // Lining: dark below the waist, pale above, charcoal round the windscreen
  for (const s of [1, -1] as const) {
    const span = (a: number, c: number): [number, number] => (s > 0 ? [a, c] : [-c, -a]);
    const holes = [quarter(s), doorWindow(s)];
    b.add('trim', wallSheet(...span(0.42, 2.12), FLOOR, 1.95, holes), undefined, WALL_DARK);
    b.add('trim', wallSheet(...span(0.42, 0.6), 1.95, WALL_TOP), undefined, 0x4d5659);
    b.add('shell', wallSheet(...span(0.6, 2.12), 1.95, WALL_TOP, holes), undefined, WALL_PALE);
  }
  b.add('trim', wallSheet(-0.42, 0.42, SCREEN.y1, WALL_TOP), undefined, 0x4d5659);

  // Window surrounds: a moulded frame with rounded corners, then rubber running out to the glass
  const surround = (o: Opening, width: number, radius: number, color: number) => {
    const outer = openingLoop(o, -0.012, 0.002, LINING + 0.004);
    const crest = openingLoop(o, width * 0.35, radius, LINING + 0.02);
    const inner = openingLoop(o, width, radius, LINING + 0.012);
    const out = openingLoop(o, width + 0.004, radius, 0.035);
    b.add('trim', sheet([outer, crest, inner]), undefined, color);
    b.add('trim', sheet([inner, out]), undefined, RUBBER);
  };
  surround(SCREEN, 0.045, 0.13, 0x353c40);
  for (const s of [1, -1] as const) {
    surround(quarter(s), 0.05, 0.1, 0x4a5357);
    surround(doorWindow(s), 0.045, 0.07, 0x4a5357);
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
    0xd9dcd6
  );
  rounded('trim', 1.24, 0.09, 0.2, 0.03, at(0, 3.135, -0.62, 0.35), 0x23292d);
  for (const x of [-0.42, 0.42]) {
    for (let i = 0; i < 7; i++) b.box('trim', 0.26, 0.006, 0.012, at(x, 3.098 + i * 0.009, -0.505 - i * 0.004, 0.35), 0x0c0f11);
  }
  rounded('trim', 0.24, 0.05, 1.25, 0.02, at(0, 3.225, 0.55), 0xb9bebb);
  for (const x of [-0.72, 0.72]) {
    rounded('trim', 0.34, 0.025, 0.34, 0.01, at(x, 3.2, 0.75), 0xaeb4b1);
    for (let i = 0; i < 9; i++) b.box('trim', 0.28, 0.01, 0.012, at(x, 3.184, 0.62 + i * 0.033, 0.5), 0x3f474a);
  }

  // Desk, from the lip nearest the driver up and over to the windscreen
  b.add('trim', deskSheet([[0.125, 1.965], [0.112, 1.985], [0.113, 2.008], [0.13, 2.025]], v3(0, 2.3, 0.6)), undefined, 0x69747a);
  b.add('trim', deskSheet([[0.13, 2.025], [0.33, 2.085]]), undefined, 0x7a858a);
  b.add('trim', deskSheet([[0.33, 2.085], FASCIA_LOW, FASCIA_HIGH]), undefined, DESK_DARK);
  b.add('trim', deskSheet([FASCIA_HIGH, [0.458, 2.341], [0.453, 2.355], [0.465, 2.366], [0.5, 2.37], [0.62, 2.335]]), undefined, HOOD);
  b.add('accent', deskSheet([[0.1115, 1.99], [0.1115, 2.0]], v3(0, 2, 0.6)), undefined, TEAL);
  b.add('trim', deskSheet([[0.125, 1.965], [0.3, 1.9], [0.38, 1.38], [0.38, FLOOR]], v3(0, 1.7, 0.6)), undefined, 0x343b3e);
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
    const line = [[0.125, 1.965], [0.112, 1.99], [0.13, 2.025], [0.33, 2.085], FASCIA_LOW, FASCIA_HIGH, [0.453, 2.355], [0.5, 2.37], [0.62, 2.335]]
      .map(([r, y]) => desk(s * DESK_END, r, y));
    line.push(...brow.slice(1).map((row) => row[s > 0 ? row.length - 1 : 0]));
    b.add('trim', sheet([line, line.map((p) => v3(p.x, FLOOR, p.z))], v3(s * 0.6, 2, 2)), undefined, 0x3d4549);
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

  // Bezels round the displays
  for (const d of [-0.325, 0, 0.325]) {
    const f = fasciaFrame(d, 0.5, 0.008);
    const put = (w: number, h: number, x: number, y: number) =>
      rounded('gloss', w, h, 0.024, 0.006, f.clone().multiply(at(x, y, 0.004)), 0x15191c);
    put(0.322, 0.013, 0, 0.1105);
    put(0.322, 0.018, 0, -0.1135);
    put(0.013, 0.235, -0.1545, 0);
    put(0.013, 0.235, 0.1545, 0);
    b.box('gloss', 0.31, 0.22, 0.004, f.clone().multiply(at(0, 0, -0.004)), 0x030405);
    b.box('lampGreen', 0.006, 0.003, 0.002, f.clone().multiply(at(0.14, -0.1135, 0.0168)));
  }

  // Fixed parts of the side panels
  const onLeft = (a: number, v: number) => fasciaFrame(LEFT_D0 + a * PANEL_W, v, 0.002);
  const onRight = (a: number, v: number) => fasciaFrame(RIGHT_D0 + a * PANEL_W, v, 0.002);
  const upright = at(0, 0, 0, Math.PI / 2);
  const collar = (m: THREE.Matrix4, r: number) => {
    const g = new THREE.TorusGeometry(r, 0.0035, 10, 32);
    b.add('metal', g, m.clone().multiply(at(0, 0, 0.004)), 0xb9c1c4);
    g.dispose();
    cyl('trim', r, r, 0.006, m.clone().multiply(at(0, 0, 0.001)).multiply(upright), 0x0d1012);
  };
  for (const v of [ROW_HIGH, ROW_LOW]) {
    for (const a of [0.867, 0.66, 0.46]) collar(onLeft(a, v), 0.021);
    collar(onRight(0.56, v), 0.021);
  }
  const gauge = onLeft(0.17, 0.56);
  const bezel = new THREE.LatheGeometry(
    [[0.05, 0.0], [0.0615, 0.0], [0.0615, 0.016], [0.058, 0.021], [0.053, 0.021], [0.051, 0.014]].map(([r, y]) => new THREE.Vector2(r, y)),
    48
  );
  b.add('metal', bezel, gauge.clone().multiply(upright), 0xc3cacc);
  bezel.dispose();
  const eb = onRight(0.83, 0.54);
  cyl('accent', 0.048, 0.05, 0.012, eb.clone().multiply(at(0, 0, 0.006)).multiply(upright), 0xf0b90b, 40);
  cyl('metal', 0.018, 0.018, 0.03, eb.clone().multiply(at(0, 0, 0.02)).multiply(upright), 0x9aa2a5);
  // Controller gate
  const gate = onRight(LEVER.a, 0.5);
  rounded('metal', 0.052, 0.252, 0.008, 0.003, gate.clone().multiply(at(0, 0, 0.002)), 0x9da5a8);
  b.box('gloss', 0.018, 0.236, 0.002, gate.clone().multiply(at(0, 0, 0.0068)), 0x020303);
  for (const n of NOTCHES) b.box('gloss', 0.012, 0.0016, 0.001, gate.clone().multiply(at(0.02, slotY(n), 0.0066)), 0x101416);

  // On the worktop: clipboard, radio handset, steel tumbler
  const top = (d: number, r: number, lift: number, turn = 0) => {
    const p = desk(d, r, 2.025 + ((r - 0.13) / 0.2) * 0.06 + lift);
    const a = Math.sign(d) * Math.min(1, Math.max(0, (Math.abs(d) - DESK_HALF) / DESK_ARC)) * DESK_TURN;
    return at(p.x, p.y, p.z, 0, -a + turn, 0).multiply(at(0, 0, 0, 0.29));
  };
  rounded('metal', 0.2, 0.004, 0.145, 0.0015, top(0.02, 0.23, 0.003), 0x5e6a6e);
  rounded('metal', 0.05, 0.01, 0.014, 0.003, top(0.02, 0.292, 0.009), 0xb4bcbf);
  const radio = top(-0.72, 0.23, 0.012, 0.2);
  rounded('trim', 0.19, 0.026, 0.05, 0.01, radio, 0x14181a);
  for (const x of [-0.072, 0.072]) rounded('trim', 0.052, 0.036, 0.058, 0.014, radio.clone().multiply(at(x, -0.002, 0)), 0x14181a);
  tube('trim', [desk(-0.8, 0.2, 2.06), desk(-0.86, 0.16, 2.055), desk(-0.92, 0.2, 2.065), desk(-0.98, 0.25, 2.075)], 0.0045, 0x0c0f10);
  const cup = desk(1.02, 0.24, 2.115);
  cyl('metal', 0.031, 0.027, 0.11, at(cup.x, cup.y, cup.z), 0xc6cdd0);
  cyl('trim', 0.027, 0.027, 0.002, at(cup.x, cup.y + 0.0555, cup.z), 0x33231a);

  // Floor and raised footwell
  b.box('floor', 2.8, 0.04, 3.9, at(0, FLOOR - 0.02, 0.6), 0x687175);
  b.box('floor', 1.5, 0.23, 1.62, at(0, FLOOR + 0.115, 0.0), 0x596266);
  b.box('accent', 1.5, 0.012, 0.035, at(0, FLOOR + 0.232, 0.795), 0xe0b01e);
  rounded('trim', 0.62, 0.03, 0.3, 0.01, at(0, 1.45, -0.42, 0.42), 0x272d30);

  // Seat: pedestal, cushion, back, armrests
  const seatC = 0x176a70;
  cyl('trim', 0.2, 0.25, 0.05, at(0, 1.385, 0.2), 0x1a1f22);
  cyl('metal', 0.055, 0.055, 0.42, at(0, 1.6, 0.2), 0x7e878a);
  rounded('trim', 0.4, 0.08, 0.4, 0.03, at(0, 1.8, 0.19), 0x1d2225);
  rounded('fabric', 0.5, 0.12, 0.48, 0.05, at(0, 1.885, 0.14, 0.05), seatC);
  rounded('fabric', 0.48, 0.6, 0.11, 0.05, at(0, 2.21, 0.44, 0.13), seatC);
  rounded('trim', 0.44, 0.56, 0.05, 0.02, at(0, 2.2, 0.5, 0.13), 0x1d2225);
  for (const s of [1, -1]) {
    rounded('fabric', 0.07, 0.62, 0.14, 0.03, at(s * 0.235, 2.2, 0.42, 0.13), 0x12555a);
    rounded('trim', 0.06, 0.04, 0.3, 0.018, at(s * 0.31, 2.08, 0.24), 0x1a1f22);
    b.box('metal', 0.02, 0.26, 0.035, at(s * 0.31, 1.95, 0.38), 0x6d7679);
  }

  // Side doors, grab rails beside them and on the windscreen pillars
  for (const s of [1, -1] as const) {
    const x = (y: number) => s * (halfWidth(y) - LINING - 0.008);
    for (const z of [1.0, 1.7]) {
      b.box('trim', 0.03, 1.9, 0.03, at(x(2), FLOOR + 0.95, z), 0x9aa19f);
      b.box('trim', 0.006, 1.86, 0.006, at(x(2) - s * 0.016, FLOOR + 0.95, z), 0x22282b);
    }
    b.box('trim', 0.05, 0.05, 0.73, at(x(3.04), 3.04, 1.35), 0x9aa19f);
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
    rounded('trim', 0.05, 1.98, 0.05, 0.012, at(s * 0.4, FLOOR + 0.99, back - 0.015), 0x596266);
    rounded('shell', 0.84, 1.62, 0.26, 0.015, at(s * 0.87, FLOOR + 1.12, back - 0.13), 0xb9beba);
    b.box('trim', 0.82, 0.16, 0.22, at(s * 0.87, FLOOR + 0.2, back - 0.11), 0x2c3336);
    b.box('trim', 0.004, 1.5, 0.004, at(s * 0.87, FLOOR + 1.12, back - 0.261), s > 0 ? 0x3a4246 : 0xb9beba);
    rounded('metal', 0.02, 0.1, 0.02, 0.006, at(s * 0.55, FLOOR + 1.1, back - 0.268), 0x9aa2a5);
  }
  rounded('trim', 0.85, 0.05, 0.05, 0.012, at(0, FLOOR + 2.0, back - 0.015), 0x596266);
  b.box('shell', 0.74, 1.95, 0.03, at(0, FLOOR + 0.98, back - 0.005), 0xaab1ae);
  rounded('trim', 0.42, 0.78, 0.024, 0.01, at(0, 2.52, back - 0.022), 0x2a3034);
  rounded('metal', 0.03, 0.13, 0.04, 0.01, at(0.29, 2.05, back - 0.04), 0xb4bcbf);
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
  press?: (t: number) => void;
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
  const shellMats: Record<string, THREE.Material> = {
    trim: std({ vertexColors: true, roughness: 0.78, metalness: 0, bumpMap: grain, bumpScale: 0.35 }),
    shell: std({ vertexColors: true, roughness: 0.6, metalness: 0, bumpMap: grain, bumpScale: 0.15 }),
    gloss: std({ vertexColors: true, roughness: 0.22, metalness: 0.1 }),
    metal: std({ vertexColors: true, roughness: 0.3, metalness: 0.85 }),
    accent: std({ vertexColors: true, roughness: 0.42, metalness: 0 }),
    floor: std({ vertexColors: true, roughness: 0.92, metalness: 0, bumpMap: grain, bumpScale: 0.9 }),
    fabric: std({ vertexColors: true, roughness: 0.95, metalness: 0, bumpMap: grain, bumpScale: 1.4 }),
    lampGreen: basic({ color: 0x35e08a }),
  };
  const body = b.build(shellMats);
  body.traverse((o) => (o.castShadow = false));
  cab.add(body);

  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = cab, frame?: THREE.Matrix4) => {
    const o = new THREE.Mesh(g, m);
    if (frame) o.applyMatrix4(frame);
    if (m instanceof THREE.MeshStandardMaterial && !m.transparent) o.receiveShadow = true;
    parent.add(o);
    return o;
  };

  // Ceiling light bar
  const lampMat = basic({ color: 0x2c3032 });
  mesh(new THREE.BoxGeometry(0.12, 0.012, 1.1), lampMat, cab, at(0, 3.196, 0.55));

  // Printed panels
  mesh(fasciaPatch(LEFT_D0, LEFT_D0 + PANEL_W, ...PANEL_V, 0.002), std({ map: keep(leftPanelTexture()), roughness: 0.55 }));
  mesh(fasciaPatch(RIGHT_D0, RIGHT_D0 + PANEL_W, ...PANEL_V, 0.002), std({ map: keep(rightPanelTexture()), roughness: 0.55 }));
  const breakers = std({ map: keep(breakerTexture()), roughness: 0.5 });
  mesh(new THREE.PlaneGeometry(0.62, 0.78), breakers, cab, at(-0.87, 2.4, 2.155, 0, Math.PI, 0));
  const card = desk(0.02, 0.222, 2.0615);
  mesh(new THREE.PlaneGeometry(0.17, 0.1195), std({ map: keep(timetableTexture()), roughness: 0.85 }), cab, at(card.x, card.y, card.z, -Math.PI / 2 + 0.29));
  mesh(new THREE.PlaneGeometry(0.36, 0.72), basic({ map: keep(rearDoorTexture()), color: 0xb8b8b8 }), cab, at(0, 2.52, 2.384, 0, Math.PI, 0));

  // Displays, set back inside their bezels
  const scrGeo = new THREE.PlaneGeometry(0.297, 0.2088);
  const tcmsMat = basic({ map: tcmsTex });
  const speedoMat = basic({ map: speedoTex });
  mesh(scrGeo, tcmsMat, cab, fasciaFrame(-0.325, 0.5, 0.0072));
  const dial = mesh(scrGeo, speedoMat, cab, fasciaFrame(0, 0.5, 0.0072));
  mesh(scrGeo, cctvMat, cab, fasciaFrame(0.325, 0.5, 0.0072));
  const cctvOverlayMesh = mesh(
    new THREE.PlaneGeometry(0.297, 0.0209),
    basic({ map: cctvOverlayTex, transparent: true, depthWrite: false }),
    cab,
    fasciaFrame(0.325, 0.5, 0.0082).multiply(at(0, 0.094, 0))
  );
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
  const register = (spot: CabHotspot, mats: Control['mats'], press?: Control['press']) =>
    controls.set(spot.action, { spot, mats, on: false, press, t: 0 });
  const onLeft = (a: number, v: number) => fasciaFrame(LEFT_D0 + a * PANEL_W, v, 0.002);
  const onRight = (a: number, v: number) => fasciaFrame(RIGHT_D0 + a * PANEL_W, v, 0.002);
  const mount = (frame: THREE.Matrix4) => {
    const g = new THREE.Group();
    g.applyMatrix4(frame);
    cab.add(g);
    return g;
  };

  const capGeo = new THREE.LatheGeometry(
    [[0.0175, -0.004], [0.0175, 0], [0.0165, 0.0095], [0.0135, 0.012], [0, 0.012]].map(([r, y]) => new THREE.Vector2(r, y)),
    32
  );
  capGeo.rotateX(Math.PI / 2);
  const hitGeo = new THREE.CylinderGeometry(0.029, 0.029, 0.03, 16);
  hitGeo.rotateX(Math.PI / 2);

  const pushButton = (frame: THREE.Matrix4, color: number, spot: CabHotspot) => {
    const root = mount(frame);
    const mat = std({ color, roughness: 0.32, emissive: color, emissiveIntensity: 0.1 });
    const cap = mesh(capGeo, mat, root);
    target(spot, hitGeo, root, at(0, 0, 0.008));
    register(spot, [{ mat, base: 0.1, lit: 0.95 }], (t) => (cap.position.z = -0.007 * t));
  };
  pushButton(onLeft(0.867, ROW_HIGH), 0x1fae63, { action: 'doorsOpen', label: 'Open doors', key: 'E' });
  pushButton(onLeft(0.867, ROW_LOW), 0xd9a514, { action: 'doorsClose', label: 'Close doors', key: 'E' });
  // Small pilot LED centered between the Open and Close buttons inside the DOORS box
  const doorLedRoot = mount(onLeft(0.867, 0.42));
  const doorLedBezel = new THREE.CylinderGeometry(0.0082, 0.0088, 0.0035, 24);
  doorLedBezel.rotateX(Math.PI / 2);
  mesh(doorLedBezel, std({ color: 0x1c2226, roughness: 0.4, metalness: 0.6 }), doorLedRoot, at(0, 0, 0.0018));
  const doorLedMat = std({ color: 0x3b1208, roughness: 0.22, emissive: 0xff451a, emissiveIntensity: 0 });
  const doorLedDome = new THREE.SphereGeometry(0.0058, 20, 12);
  mesh(doorLedDome, doorLedMat, doorLedRoot, at(0, 0, 0.0035).scale(new THREE.Vector3(1, 1, 0.65)));
  pushButton(onLeft(0.66, ROW_HIGH), 0x2b6fd0, { action: 'horn', label: 'Horn (hold)', key: 'H' });
  pushButton(onRight(0.56, ROW_HIGH), 0x16b3a8, { action: 'ato', label: 'Autopilot', key: 'A' });

  const knobMat = std({ color: 0x15191b, roughness: 0.5 });
  const pointerMat = basic({ color: 0xe8edee });
  const knobGeo = new THREE.CylinderGeometry(0.0145, 0.0172, 0.016, 28);
  knobGeo.rotateX(Math.PI / 2);
  const gripGeo = new RoundedBoxGeometry(0.0085, 0.036, 0.013, 2, 0.003);
  const lineGeo = new THREE.BoxGeometry(0.002, 0.013, 0.001);
  const knobs: Partial<Record<CabAction, THREE.Object3D>> = {};
  const rotary = (frame: THREE.Matrix4, spot: CabHotspot) => {
    const root = mount(frame);
    const knob = new THREE.Group();
    root.add(knob);
    mesh(knobGeo, knobMat, knob, at(0, 0, 0.008));
    const gripMat = std({ color: 0x2b3134, roughness: 0.45, emissive: 0x2fb7b2, emissiveIntensity: 0 });
    mesh(gripGeo, gripMat, knob, at(0, 0, 0.021));
    mesh(lineGeo, pointerMat, knob, at(0, 0.0105, 0.0282));
    knobs[spot.action] = knob;
    target(spot, hitGeo, root, at(0, 0, 0.012));
    register(spot, [{ mat: gripMat, base: 0, lit: 0 }]);
  };
  rotary(onLeft(0.66, ROW_LOW), { action: 'wiper', label: 'Wiper', key: '' });
  rotary(onLeft(0.46, ROW_HIGH), { action: 'headlight', label: 'Headlights', key: '' });
  rotary(onLeft(0.46, ROW_LOW), { action: 'cabLight', label: 'Cab light', key: '' });
  rotary(onRight(0.56, ROW_LOW), { action: 'direction', label: 'Forward / reverse', key: 'R' });

  // Emergency brake mushroom
  const ebRoot = mount(onRight(0.83, 0.54));
  const ebGeo = new THREE.LatheGeometry(
    [[0.016, 0.02], [0.02, 0.028], [0.036, 0.031], [0.0375, 0.038], [0.033, 0.045], [0.02, 0.0505], [0, 0.052]].map(([r, y]) => new THREE.Vector2(r, y)),
    44
  );
  ebGeo.rotateX(Math.PI / 2);
  const ebMat = std({ color: 0xc4161c, roughness: 0.3, emissive: 0xff1a12, emissiveIntensity: 0.06 });
  const ebCap = mesh(ebGeo, ebMat, ebRoot);
  const ebSpot: CabHotspot = { action: 'emergency', label: 'Emergency brake', key: 'Space' };
  const ebHit = new THREE.CylinderGeometry(0.045, 0.05, 0.05, 20);
  ebHit.rotateX(Math.PI / 2);
  target(ebSpot, ebHit, ebRoot, at(0, 0, 0.026));
  register(ebSpot, [{ mat: ebMat, base: 0.06, lit: 0.55 }], (t) => (ebCap.position.z = -0.011 * t));

  // Master controller: pivots below the fascia, so the handle swings through a true arc
  const leverRoot = mount(onRight(LEVER.a, 0.5));
  const lever = new THREE.Group();
  lever.position.z = -LEVER.depth;
  leverRoot.add(lever);
  const gripMat = std({ color: 0x14181a, roughness: 0.6, emissive: 0x2fb7b2, emissiveIntensity: 0 });
  const stem = new THREE.CylinderGeometry(0.0062, 0.0075, LEVER.length - LEVER.depth + 0.02, 18);
  stem.rotateX(Math.PI / 2);
  mesh(stem, std({ color: 0xc3cacd, roughness: 0.2, metalness: 0.9 }), lever, at(0, 0, (LEVER.length + LEVER.depth) / 2 - 0.01));
  const grip = new THREE.CapsuleGeometry(0.0145, 0.062, 8, 24);
  grip.rotateZ(Math.PI / 2);
  mesh(grip, gripMat, lever, at(0, 0, LEVER.length));
  const band = new THREE.CylinderGeometry(0.0152, 0.0152, 0.006, 28);
  band.rotateZ(Math.PI / 2);
  const bandMat = std({ color: TEAL, roughness: 0.35 });
  for (const x of [-0.026, 0.026]) mesh(band, bandMat, lever, at(x, 0, LEVER.length));
  const leverSpot: CabHotspot = { action: 'lever', label: 'Power / brake (drag)', key: 'W S' };
  const gripHit = target(leverSpot, new THREE.BoxGeometry(0.12, 0.045, 0.1), lever, at(0, 0, LEVER.length - 0.025));
  const scaleHit = target(leverSpot, new THREE.BoxGeometry(0.13, 0.25, 0.006), leverRoot, at(0.032, 0, 0.003));
  register(leverSpot, [{ mat: gripMat, base: 0, lit: 0 }]);

  // Brake gauge
  const gaugeRoot = mount(onLeft(0.17, 0.56));
  mesh(new THREE.CircleGeometry(0.052, 48), std({ map: keep(gaugeTexture()), roughness: 0.6 }), gaugeRoot, at(0, 0, 0.009));
  const needle = new THREE.Group();
  needle.position.z = 0.0135;
  gaugeRoot.add(needle);
  const needleMat = std({ color: 0xd0211c, roughness: 0.4 });
  mesh(new THREE.BoxGeometry(0.052, 0.0024, 0.0012), needleMat, needle, at(0.016, 0, 0));
  const hub = new THREE.CylinderGeometry(0.0055, 0.0055, 0.004, 20);
  hub.rotateX(Math.PI / 2);
  mesh(hub, knobMat, needle);

  // Glass
  const glassMat = std({ color: 0xffffff, map: keep(screenTintTexture()), transparent: true, roughness: 0.05, metalness: 0, depthWrite: false, envMapIntensity: 0.6 });
  const sideGlassMat = std({ color: 0x18302f, opacity: 0.12, transparent: true, roughness: 0.05, metalness: 0, depthWrite: false, envMapIntensity: 0.6 });
  const paneSheet = (o: Opening, inset: number) => sheet(
    steps(o.y0, o.y1, 8).map((y) => steps(o.u0, o.u1, 24).map((u) => wall(u, y, inset))),
    EYE,
    { unitUv: true }
  );
  const pane = (o: Opening, mat: THREE.Material) => {
    mesh(paneSheet(o, 0.04), mat).renderOrder = 4;
  };
  pane(SCREEN, glassMat);
  for (const s of [1, -1] as const) {
    pane(quarter(s), sideGlassMat);
    pane(doorWindow(s), sideGlassMat);
  }
  const lens = mesh(new THREE.CircleGeometry(0.051, 40), std({ color: 0xffffff, opacity: 0.07, transparent: true, roughness: 0.04, depthWrite: false }), gaugeRoot, at(0, 0, 0.0195));
  lens.renderOrder = 5;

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
  let wipePhase = 0;
  let lampOn = -1;

  function setLamps(on: boolean): void {
    const key = (on ? 1 : 0) + (isNight(weather) ? 2 : isRain(weather) ? 4 : 0);
    if (key === lampOn) return;
    lampOn = key;
    const night = isNight(weather);
    light.setLamps(on ? (night ? 4.6 : 6.4) : night ? 0.12 : 0, night ? 0.07 : 0.02);
    lampMat.color.setHex(on ? 0xfff4e2 : 0x2c3032);
  }

  function update(st: CabState, dt: number, handDt: number): void {
    setLamps(st.cabLight);
    const k = 1 - Math.exp(-handDt * 16);
    leverAngle += ((-LEVER_ANGLE[st.notch] * Math.PI) / 180 - leverAngle) * k;
    lever.rotation.x = leverAngle;

    // Brake cylinder pressure builds and bleeds rather than jumping
    const want = st.notch < 0 ? 0.6 + (-st.notch / 4) * 3.2 : 0;
    brakeBar += (want - brakeBar) * (1 - Math.exp(-dt * 4));
    needle.rotation.z = -(Math.PI * 0.75 + (brakeBar / 5) * Math.PI * 1.5);

    const lit: Partial<Record<CabAction, boolean>> = {
      doorsOpen: st.doorsOpen,
      doorsClose: !st.doorsOpen,
      ato: st.atoActive,
      emergency: st.notch === -4,
    };
    for (const [action, c] of controls) {
      const down = pressed === action || (action === 'emergency' && st.notch === -4);
      c.t += ((down ? 1 : 0) - c.t) * (1 - Math.exp(-handDt * 30));
      c.press?.(c.t);
      for (const m of c.mats) m.mat.emissiveIntensity = (lit[action] ? m.lit : m.base) + (hover === action ? 0.3 : 0);
    }
    const ledLit = Boolean(st.doorClosingAnnouncing);
    doorLedMat.color.setHex(ledLit ? 0xff7b47 : 0x3b1208);
    doorLedMat.emissiveIntensity = ledLit ? 3.2 : 0;
    const turn: Array<[CabAction, boolean]> = [
      ['wiper', st.wiper],
      ['headlight', st.headlight],
      ['cabLight', st.cabLight],
      ['direction', st.direction === 1],
    ];
    for (const [action, right] of turn) {
      const o = knobs[action]!;
      o.rotation.z += ((right ? -0.75 : 0.75) - o.rotation.z) * k;
    }

    // Blades finish their sweep before parking
    if (st.wiper || wipePhase > 0) {
      wipePhase += dt / WIPER.periodSec;
      if (wipePhase >= 1) wipePhase = st.wiper ? wipePhase % 1 : 0;
    }
    const sweep = WIPER.rest + (0.5 - 0.5 * Math.cos(wipePhase * Math.PI * 2)) * WIPER.turn;
    for (const w of wipers) w.set(sweep);
    rainOnGlass.update(wipePhase, dt);
  }

  let tea: TeaGlass | null = null;
  // On top of the desk, against the windscreen, clear of the displays and of the track ahead
  const teaSpot = v3(-0.42, 2.352, -0.9);

  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const eye = v3(0, 0, 0);

  return {
    group,
    cctvOverlayMesh,
    dial,
    targets,
    hotspotOf: (o) => spots.get(o) ?? null,
    notchAt: (hit) => {
      if (hit.object !== scaleHit || hit.object === gripHit) return null;
      return nearestNotch(leverRoot.worldToLocal(hit.point.clone()).y);
    },
    dragNotch: (from, up, camera, viewH) => {
      const a = leverRoot.localToWorld(v3(0, -0.1, 0.09)).project(camera);
      const c = leverRoot.localToWorld(v3(0, 0.1, 0.09)).project(camera);
      const perMetre = Math.max(80, (Math.abs(c.y - a.y) * viewH) / 2 / 0.2);
      return nearestNotch(slotY(from) + up / perMetre);
    },
    setHover: (a) => (hover = a),
    setPressed: (a) => (pressed = a),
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
    syncLight: (camera) => {
      camera.updateMatrixWorld();
      light.sync(camera, cab.matrixWorld);
    },
    setWeather: (mode) => {
      weather = mode;
      const night = isNight(mode);
      // Displays dim themselves after dark
      for (const m of [tcmsMat, speedoMat, cctvMat]) m.color.setScalar(night ? 0.72 : 1);
      pointerMat.color.setHex(night ? 0x9aa4a6 : 0xe8edee);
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
    dispose: () => {
      tea?.dispose();
      disposeGroup(group);
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
