// SPDX-License-Identifier: GPL-3.0-or-later
//
// A Kochi Water Metro boat, modelled in code after photographs: an electric catamaran about 24 m
// long. The bow points along +z and y = 0 is the waterline. No logos or lettering are copied.
import * as THREE from 'three';
import { GeoBatch, at } from './geoKit';

export const BOAT_L = 24;
export const BOAT_W = 6.4;
/** Middle of the side doors, from the middle of the boat. */
export const BOAT_DOOR_Z = -3;

const PURPLE = 0x7549bd;
const LILAC = 0x9a78d8;
const BOTTOM = 0x173f4c;
const WHITE = 0xf2f4f6;
const PALE = 0xdfe2ee;
const BLUE = 0x1668cf;
const ROOF_BLUE = 0x2583dd;
const PINK = 0xe5429a;
const DECK = 0xc3c6c6;
const STEEL = 0xeef0f1;
const DARK = 0x20262b;
const RED = 0xc7352f;
const ORANGE = 0xf08a24;
const YELLOW = 0xe4b92f;

const DECK_Y = 1.1;
type Pt = [number, number];

/** Straight-sided solid between two outlines in plan, [x, z], given clockwise or not. */
function loft(low: Pt[], y0: number, high: Pt[], y1: number): THREE.BufferGeometry {
  const area = low.reduce((a, [x, z], i) => { const [u, v] = low[(i + 1) % low.length]; return a + x * v - u * z; }, 0);
  const [lo, hi] = area > 0 ? [[...low].reverse(), [...high].reverse()] : [low, high];
  const pos: number[] = [];
  const tri = (...p: Array<[number, number, number]>): void => p.forEach((q) => pos.push(...q));
  const v = ([x, z]: Pt, y: number): [number, number, number] => [x, y, z];
  const n = lo.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tri(v(lo[i], y0), v(lo[j], y0), v(hi[j], y1), v(lo[i], y0), v(hi[j], y1), v(hi[i], y1));
    if (i > 0 && i < n - 1) {
      tri(v(hi[0], y1), v(hi[i], y1), v(hi[i + 1], y1));
      tri(v(lo[0], y0), v(lo[i + 1], y0), v(lo[i], y0));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The cabin's cross-section, with round shoulders, grown by `e`. */
function section(e = 0): THREE.Shape {
  const [w, top, r] = [2.95 + e, 3.62 + e, 0.62];
  const s = new THREE.Shape();
  s.moveTo(-w, DECK_Y);
  s.lineTo(w, DECK_Y);
  s.lineTo(w, top - r);
  s.quadraticCurveTo(w, top, w - r * 1.3, top);
  s.lineTo(-w + r * 1.3, top);
  s.quadraticCurveTo(-w, top, -w, top - r);
  return s;
}

/** Geometry of one boat: `paint` carries its colours at the vertices, `glass` has none. */
export function waterMetroBoat(): { paint: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const b = new GeoBatch();
  const paint = (g: THREE.BufferGeometry, color: number, m?: THREE.Matrix4): void => {
    b.add('paint', g, m, color);
    g.dispose();
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): void => {
    b.box('paint', w, h, d, at(x, y, z), color);
  };
  const cabin = (from: number, to: number, color: number, e = 0): void =>
    paint(new THREE.ExtrudeGeometry(section(e), { depth: to - from, bevelEnabled: false, curveSegments: 6 }), color, at(0, 0, from));
  /** A flat shape on both sides of the cabin, as [z, y]. */
  const side = (key: 'paint' | 'glass', pts: Pt[], color: number, off: number, curved = false): void => {
    for (const k of [1, -1]) {
      const line = pts.map(([z, y]) => new THREE.Vector2(-z * k, y));
      const s = new THREE.Shape(curved ? new THREE.SplineCurve(line).getPoints(40) : line);
      const g = new THREE.ShapeGeometry(s);
      b.add(key, g, at(k * (2.95 + off), 0, 0, 0, (k * Math.PI) / 2), color);
      g.dispose();
    }
  };

  // ---- hulls and deck: blunt bows, open between them ----------------------------------------
  for (const k of [1, -1]) {
    const plan = (o: number): Pt[] => [[3.2 * k + o * k, -12], [3.2 * k + o * k, 12], [2.85 * k, 12], [1.5 * k, 8.6], [1.5 * k, -12]];
    paint(loft(plan(-0.05), -0.7, plan(0), 0.3), BOTTOM);
    paint(loft(plan(0), 0.3, plan(0), 0.92), PURPLE);
    box(0.12, 0.16, 23.6, 3.22 * k, 0.72, 0, LILAC);
  }
  box(3.2, 0.5, 20, 0, 0.6, -2, 0x0d1417);
  box(BOAT_W, 0.2, BOAT_L, 0, 0.99, 0, PURPLE);
  box(6.1, 0.04, 23.7, 0, DECK_Y, 0, DECK);

  // ---- cabin ----------------------------------------------------------------------------------
  cabin(-8.9, 6.6, WHITE);
  cabin(6.45, 7.15, PINK, 0.05);
  cabin(7.1, 7.22, PALE, -0.06);
  // Blue waves low on the sides, one behind the other
  const wave = (z0: number, y0: number, lift: number): Pt[] => [
    [z0, DECK_Y + 0.02], [z0 - 0.9, y0 + 0.35 * lift], [z0 - 2.4, y0], [z0 - 4.2, y0 + 0.5 * lift], [z0 - 6, y0 + 0.1 * lift], [z0 - 8, y0 + 0.85 * lift], [-8.85, y0 + 0.6 * lift],
  ];
  const swash = (z0: number, y0: number, lift: number, color: number, off: number): void => {
    const top = new THREE.SplineCurve(wave(z0, y0, lift).map(([z, y]) => new THREE.Vector2(z, y))).getPoints(36);
    side('paint', [...top.map((p): Pt => [Math.max(-8.85, p.x), Math.max(DECK_Y + 0.02, p.y)]), [-8.85, DECK_Y + 0.02]], color, off);
  };
  swash(4.4, 1.62, 0.55, 0x9adbe2, 0.012);
  swash(3.6, 1.46, 0.5, 0x35a9cf, 0.02);
  swash(2.6, 1.32, 0.42, BLUE, 0.028);
  // Windows, then the doorway behind them
  side('paint', [[6.05, 3.2], [-0.95, 3.2], [-0.95, 1.72], [2.9, 1.72], [3.5, 1.52], [5.5, 1.52], [6.05, 2.05]], 0x0b1014, 0.034);
  side('glass', [[5.95, 3.12], [-0.85, 3.12], [-0.85, 1.8], [2.95, 1.8], [3.55, 1.6], [5.45, 1.6], [5.95, 2.1]], 0xffffff, 0.042);
  for (const z of [3.7, 1.4]) side('paint', [[z + 0.03, 3.12], [z - 0.03, 3.12], [z - 0.03, 1.8], [z + 0.03, 1.8]], 0x0b1014, 0.05);
  const door = BOAT_DOOR_Z;
  side('paint', [[door + 0.95, 3.3], [door - 0.95, 3.3], [door - 0.95, DECK_Y], [door + 0.95, DECK_Y]], BLUE, 0.036);
  side('paint', [[door + 0.75, 3.1], [door - 0.75, 3.1], [door - 0.75, DECK_Y], [door + 0.75, DECK_Y]], 0x2b3238, 0.044);
  for (let i = 0; i < 6; i++) side('paint', [[-5.6, 2.9 - i * 0.16], [-6.6, 2.9 - i * 0.16], [-6.6, 2.82 - i * 0.16], [-5.6, 2.82 - i * 0.16]], 0xaab2b8, 0.036);

  // ---- wheelhouse -----------------------------------------------------------------------------
  const house = (w: number, f: number): Pt[] => [[-w, 7.1], [-w, 8.4 + f * 0.4], [-w * 0.6, 9.5 + f], [w * 0.6, 9.5 + f], [w, 8.4 + f * 0.4], [w, 7.1]];
  paint(loft(house(1.6, 0), DECK_Y, house(1.62, 0.05), 2.2), BLUE);
  const [sill, head] = [house(1.6, 0.04), house(1.72, 0.32)];
  const pane = loft(sill, 2.2, head, 3.5);
  b.add('glass', pane);
  pane.dispose();
  for (let i = 0; i < 6; i++) {
    b.beam('paint', new THREE.Vector3(sill[i][0], 2.2, sill[i][1]), new THREE.Vector3(head[i][0], 3.5, head[i][1]), 0.13, 0.13, i === 0 || i === 5 ? BLUE : 0x0b1014);
  }
  for (const [x, z] of [[-1.66, 7.5], [1.66, 7.5]]) box(0.12, 1.32, 0.9, x, 2.84, z, BLUE);
  const brim = (e: number): Pt[] => [[-2.7 + e, 5.9], [-2.7 + e, 8.3 - e], [-1.6 + e * 0.5, 10.5 - e], [1.6 - e * 0.5, 10.5 - e], [2.7 - e, 8.3 - e], [2.7 - e, 5.9]];
  paint(loft(brim(0.12), 3.46, brim(0), 3.6), ROOF_BLUE);
  paint(loft(brim(0), 3.6, brim(0.4), 3.86), ROOF_BLUE);

  // ---- stern ------------------------------------------------------------------------------------
  paint(loft([[-2.95, -8.6], [-2.95, -12.2], [2.95, -12.2], [2.95, -8.6]], 3.3, [[-2.7, -8.6], [-2.7, -12.4], [2.7, -12.4], [2.7, -8.6]], 3.68), ROOF_BLUE);
  side('paint', [[-8.8, DECK_Y], [-8.8, 3.4], [-11.4, 3.4], [-9.6, 2.2], [-9.5, DECK_Y]], BLUE, 0);
  for (const x of [-2.75, 2.75]) box(0.14, 2.3, 0.14, x, 2.25, -11.7, BLUE);
  box(1, 1.95, 0.06, 0, 2.1, -8.93, 0x8f98a1);

  // ---- on the roof ------------------------------------------------------------------------------
  for (const z of [3.6, 0.9]) {
    box(1.7, 0.2, 2, 0, 3.72, z, 0xd3d7da);
    box(1.3, 0.05, 1.5, 0, 3.84, z, 0x8b949b);
  }
  for (const [x, z] of [[-1.7, 4.4], [1.7, 4.4], [-1.7, 2.2], [1.7, 2.2]]) {
    box(0.8, 0.08, 0.8, x, 3.66, z, WHITE);
    for (const d of [-0.2, 0, 0.2]) box(0.6, 0.04, 0.09, x, 3.71, z + d, DARK);
  }
  for (const [x, z] of [[-2, -4.6], [2, -4.6], [-2, -8], [2, -8]]) box(0.55, 0.34, 0.8, x, 3.76, z, WHITE);
  const round = (r0: number, r1: number, h: number, x: number, y: number, z: number, color: number, n = 10): void =>
    paint(new THREE.CylinderGeometry(r0, r1, h, n), color, at(x, y, z));
  round(0.05, 0.05, 0.7, 1.5, 4, 5.4, STEEL, 6);
  round(0.36, 0.36, 0.2, 1.5, 4.4, 5.4, WHITE, 14);
  // Mast with its lamps
  box(0.9, 0.3, 0.5, 0, 3.98, 8, BLUE);
  round(0.045, 0.06, 2.3, 0.1, 5.2, 7.9, STEEL, 6);
  box(0.8, 0.05, 0.05, -0.28, 5.75, 7.9, STEEL);
  round(0.09, 0.09, 0.2, -0.66, 5.9, 7.9, RED, 8);
  round(0.09, 0.09, 0.2, -0.4, 4.24, 8.1, RED, 8);
  round(0.09, 0.09, 0.2, 0.42, 4.24, 8.1, 0x1f7a4a, 8);
  for (const x of [-1.2, 1.2]) box(0.3, 0.24, 0.2, x, 3.98, 9.4, 0x5c656b);

  // ---- foredeck -----------------------------------------------------------------------------------
  const rail = (pts: Array<[number, number]>, top: number): void => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [p, q] = [pts[i], pts[i + 1]];
      for (const h of [0.35, 0.7, top]) b.beam('paint', new THREE.Vector3(p[0], DECK_Y + h, p[1]), new THREE.Vector3(q[0], DECK_Y + h, q[1]), 0.05, 0.05, STEEL);
      const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 1.4));
      for (let k = i ? 1 : 0; k <= n; k++) box(0.06, top, 0.06, p[0] + ((q[0] - p[0]) * k) / n, DECK_Y + top / 2, p[1] + ((q[1] - p[1]) * k) / n, STEEL);
    }
  };
  rail([[-3, 7.4], [-3, 11.75], [3, 11.75], [3, 7.4]], 1.05);
  rail([[-3, -9.7], [-3, -11.85], [3, -11.85], [3, -9.7]], 1.05);
  for (const x of [-2.2, 2.2]) {
    paint(new THREE.TorusGeometry(0.34, 0.095, 8, 18), ORANGE, at(x, DECK_Y + 0.7, 11.88));
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      box(0.2, 0.2, 0.21, x + Math.cos(a) * 0.34, DECK_Y + 0.7 + Math.sin(a) * 0.34, 11.88, WHITE);
    }
    box(0.86, 1.95, 0.05, x, 2.12, 7.24, 0xb9bfcc);
    box(0.76, 1.86, 0.07, x, 2.12, 7.25, WHITE);
    box(0.44, 0.44, 0.09, x, 2.6, 7.26, 0x18222a);
    box(0.5, 0.75, 0.4, x * 1.2, 1.5, 7.6, RED);
    box(0.6, 0.36, 0.5, x * 0.8, 1.28, 10.6, 0x636c72);
    round(0.13, 0.13, 0.7, x * 0.8, 1.42, 10.6, DARK, 8);
    paint(new THREE.TorusGeometry(0.28, 0.07, 6, 14).rotateX(Math.PI / 2), YELLOW, at(x * 0.55, 1.18, 11));
  }
  for (const k of [-1, 1]) for (const z of [8.2, 3.2, -1, -10.6]) round(0.19, 0.19, 0.75, k * 3.42, 0.62, z, DARK);

  const out = b.geometries(true);
  out.get('glass')!.deleteAttribute('color');
  return { paint: out.get('paint')!, glass: out.get('glass')! };
}
