// SPDX-License-Identifier: GPL-3.0-or-later
//
// LuLu Mall with its skywalk to Edappally station, Pothys at Kaloor and Seematti near MG Road.
//
// Ground plans are OpenStreetMap outlines (ODbL). Looks follow photographs; heights and details that
// the photographs do not show are estimates. Every sign is drawn here from scratch to resemble the
// real one: no logo file, advertisement or photograph is copied.
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { TrackSpline } from '../sim/spline';
import { GeoBatch, at, canvasTexture, frameAt, ribbonSteps, seededRandom, type PathLike, type Profile } from './geoKit';

type Pt = readonly [number, number];
type Ctx = CanvasRenderingContext2D;

const LULU: Pt[] = [
  [-4617.9, 9113.0], [-4498.5, 9088.2], [-4488.8, 9120.9], [-4489.0, 9129.6], [-4490.9, 9136.0], [-4493.6, 9142.3],
  [-4494.0, 9151.4], [-4493.2, 9163.6], [-4490.2, 9179.2], [-4496.8, 9180.0], [-4496.2, 9184.7], [-4493.2, 9205.5],
  [-4498.3, 9208.1], [-4495.4, 9226.4], [-4492.6, 9236.8], [-4480.3, 9234.5], [-4486.6, 9244.3], [-4477.6, 9252.8],
  [-4489.4, 9254.7], [-4486.3, 9267.5], [-4483.7, 9280.4], [-4448.8, 9305.8], [-4494.3, 9372.8], [-4500.3, 9368.4],
  [-4565.6, 9322.0], [-4576.9, 9310.2], [-4589.3, 9242.5], [-4602.3, 9185.9],
];
const LULU_PARKING: Pt[] = [
  [-4646.6, 9359.1], [-4611.7, 9332.4], [-4604.0, 9326.2], [-4586.9, 9346.1], [-4571.9, 9361.6], [-4552.5, 9381.0],
  [-4568.6, 9395.8], [-4592.5, 9417.7],
];
/** The station's street building on the mall's side of the road. */
const ENTRANCE: Pt[] = [
  [-4511.9, 9437.5], [-4509.7, 9434.3], [-4505.9, 9429.0], [-4499.5, 9420.1], [-4504.9, 9416.0], [-4513.1, 9410.4],
  [-4532.5, 9396.6], [-4538.0, 9392.7], [-4550.4, 9410.2], [-4531.5, 9423.6],
];
const SKYWALK: [Pt, Pt] = [[-4505.3, 9417.5], [-4500.6, 9369.4]];
const MARRIOTT: Pt[] = [
  [-4585.9, 9020.4], [-4582.1, 8988.4], [-4561.8, 8965.2], [-4576.1, 8955.5], [-4600.1, 8976.2], [-4606.7, 9018.1],
];
const POTHYS: Pt[] = [
  [-6545.1, 12940.9], [-6480.0, 12917.6], [-6457.7, 12980.0], [-6481.0, 12988.3], [-6492.4, 12956.6], [-6534.1, 12971.6],
];
/** Moved 13 m off its mapped spot, because the game's road is wider than the real one here. */
const SEEMATTI: Pt[] = ([
  [-7365.9, 13892.4], [-7359.7, 13929.4], [-7321.9, 13923.1], [-7322.6, 13918.5], [-7319.0, 13917.9], [-7317.3, 13927.7],
  [-7262.2, 13918.5], [-7269.9, 13872.3], [-7322.3, 13881.0], [-7320.8, 13890.0], [-7331.9, 13891.9], [-7332.7, 13886.9],
] as Pt[]).map(([x, z]) => [x + 13, z - 2] as const);

const EDAPPALLY_STOP_M = 10841.44;
/** Where the covered bridge leaves the station concourse for the street building. */
const CROSSING_M = 10838.5;
const LULU_H = 23;
const POTHYS_H = 33;
const SEEMATTI_H = 13.5;

/** Circles that keep mapped, invented and planted things off these sites. */
export function mallZones(): Array<{ x: number; z: number; r: number }> {
  const out: Array<{ x: number; z: number; r: number }> = [];
  for (const poly of [LULU, LULU_PARKING, ENTRANCE, MARRIOTT, POTHYS, SEEMATTI]) {
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    for (let x = Math.min(...xs); x <= Math.max(...xs) + 8; x += 16) {
      for (let z = Math.min(...zs); z <= Math.max(...zs) + 8; z += 16) if (inside(poly, x, z)) out.push({ x, z, r: 14 });
    }
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9));
      for (let k = 0; k < n; k++) out.push({ x: a[0] + ((b[0] - a[0]) * k) / n, z: a[1] + ((b[1] - a[1]) * k) / n, r: 9 });
    });
  }
  const [a, b] = SKYWALK;
  for (let k = 0; k <= 6; k++) out.push({ x: a[0] + ((b[0] - a[0]) * k) / 6, z: a[1] + ((b[1] - a[1]) * k) / 6, r: 6 });
  return out;
}

function inside(poly: readonly Pt[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

const signedArea = (p: readonly Pt[]): number =>
  p.reduce((a, [x, z], i) => a + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * z, 0) / 2;

/** One side of a building: runs left to right as seen from outside. */
interface Edge {
  len: number;
  /** +X to the right along the wall, +Y up, +Z out; the origin is the middle of the wall's foot. */
  m: THREE.Matrix4;
}

function edgesOf(poly: readonly Pt[]): Edge[] {
  const flip = signedArea(poly) > 0;
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    // With x east and z south, walking left to right as seen from outside keeps the inside behind
    const [a, b] = flip ? [q, p] : [p, q];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const x = new THREE.Vector3((b[0] - a[0]) / len, 0, (b[1] - a[1]) / len);
    const m = new THREE.Matrix4().makeBasis(x, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-x.z, 0, x.x));
    m.setPosition((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
    return { len, m };
  });
}

/** The outline pushed outwards by `d` metres. */
function grow(poly: readonly Pt[], d: number): Pt[] {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n];
    const b = poly[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]);
    const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const n1 = [((p[1] - a[1]) / l1) * s, (-(p[0] - a[0]) / l1) * s];
    const n2 = [((b[1] - p[1]) / l2) * s, (-(b[0] - p[0]) / l2) * s];
    const k = d / Math.max(0.4, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k] as const;
  });
}

const PLANE = new THREE.PlaneGeometry(1, 1);

/** Flat panel on a wall, `x` metres right of its middle, bottom at `y`. UVs in tiles, or 0 to 1. */
function panel(b: GeoBatch, key: string, e: Edge, x: number, y: number, w: number, h: number, out: number, tile?: [number, number]): void {
  const g = PLANE.clone();
  if (tile) {
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * (w / tile[0]), uv.getY(i) * (h / tile[1]));
  }
  b.add(key, g, e.m.clone().multiply(at(x, y + h / 2, out)).scale(new THREE.Vector3(w, h, 1)));
  g.dispose();
}

function walls(b: GeoBatch, key: string, poly: readonly Pt[], y0: number, y1: number, tile: [number, number]): void {
  for (const e of edgesOf(poly)) panel(b, key, e, 0, y0, e.len, y1 - y0, 0, tile);
}

function roof(b: GeoBatch, key: string, poly: readonly Pt[], y: number, up = true): void {
  const g = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, up ? -z : z))));
  g.rotateX(up ? -Math.PI / 2 : Math.PI / 2);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 8, uv.getY(i) / 8);
  b.add(key, g, at(0, y, 0));
  g.dispose();
}

/** A slab with an edge all round: cornices, canopies, parapet caps. */
function slab(b: GeoBatch, key: string, poly: readonly Pt[], y0: number, y1: number): void {
  walls(b, key, poly, y0, y1, [4, 4]);
  roof(b, key, poly, y1);
  roof(b, key, poly, y0, false);
}

// --- Signs ------------------------------------------------------------------------------------------------

const LULU_BLUE = '#1f3f8f';

/** The slanted script of the mall's name, stroked by hand so it looks the same on every computer. */
function script(ctx: Ctx, x: number, y: number, size: number, color: string): number {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = ctx.lineJoin = 'round';
  const big = (ox: number) => {
    const p = (u: number, v: number): [number, number] => [x + (ox + u) * size, y + v * size];
    ctx.lineWidth = size * 0.13;
    ctx.beginPath();
    ctx.moveTo(...p(0.8, 0.2));
    ctx.bezierCurveTo(...p(0.86, -0.02), ...p(0.62, -0.02), ...p(0.52, 0.22));
    ctx.bezierCurveTo(...p(0.42, 0.46), ...p(0.4, 0.66), ...p(0.24, 0.86));
    ctx.bezierCurveTo(...p(0.14, 0.99), ...p(-0.04, 0.95), ...p(0.0, 0.85));
    ctx.bezierCurveTo(...p(0.05, 0.75), ...p(0.24, 0.82), ...p(0.36, 0.9));
    ctx.bezierCurveTo(...p(0.52, 1.0), ...p(0.7, 0.96), ...p(0.82, 0.8));
    ctx.stroke();
  };
  const small = (ox: number) => {
    const p = (u: number, v: number): [number, number] => [x + (ox + u) * size, y + v * size];
    ctx.lineWidth = size * 0.12;
    ctx.beginPath();
    ctx.moveTo(...p(0.16, 0.46));
    ctx.bezierCurveTo(...p(0.06, 0.74), ...p(0.0, 0.95), ...p(0.16, 0.93));
    ctx.bezierCurveTo(...p(0.28, 0.91), ...p(0.38, 0.72), ...p(0.46, 0.46));
    ctx.bezierCurveTo(...p(0.38, 0.72), ...p(0.32, 0.95), ...p(0.44, 0.93));
    ctx.bezierCurveTo(...p(0.52, 0.92), ...p(0.56, 0.86), ...p(0.6, 0.8));
    ctx.stroke();
  };
  big(0);
  small(0.86);
  big(1.5);
  small(2.36);
  ctx.restore();
  return size * 3.05;
}

/** Ring of coloured figures beside the mall's name. */
function burst(ctx: Ctx, x: number, y: number, r: number): void {
  const cols = ['#d8402f', '#e58a2b', '#2f8f4e', '#1f7f9c', '#1f3f8f', '#7a3b8f', '#c22f63', '#2b5fae'];
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  cols.forEach((c, i) => {
    ctx.save();
    ctx.rotate((i / cols.length) * Math.PI * 2 + 0.2);
    ctx.strokeStyle = ctx.fillStyle = c;
    ctx.lineWidth = r * 0.13;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.28);
    ctx.quadraticCurveTo(r * 0.12, -r * 0.5, 0, -r * 0.7);
    ctx.moveTo(-r * 0.2, -r * 0.86);
    ctx.quadraticCurveTo(0, -r * 0.6, r * 0.2, -r * 0.86);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -r * 0.92, r * 0.085, 0, 7);
    ctx.fill();
    ctx.restore();
  });
  ctx.fillStyle = '#c22f63';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.13, 0, 7);
  ctx.fill();
  ctx.restore();
}

function word(ctx: Ctx, text: string, x: number, y: number, font: string, color: string, spacing = 0): void {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let cx = x;
  for (const ch of spacing ? [...text] : [text]) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

const luluMallSign = (color: string) => (ctx: Ctx): void => {
  burst(ctx, 118, 128, 104);
  const w = script(ctx, 250, 34, 172, color);
  word(ctx, 'MALL', 262 + w, 196, '800 104px "Arial Narrow", Arial, sans-serif', color, 8);
};

const hypermarketSign = (ctx: Ctx): void => {
  ctx.fillStyle = '#c8332c';
  ctx.beginPath();
  ctx.ellipse(52, 62, 40, 46, -0.3, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(62, 70, 19, 26, -0.5, 0, 7);
  ctx.fill();
  const w = script(ctx, 112, 14, 84, '#1c7a43');
  word(ctx, 'HYPERMARKET', 118 + w, 96, '800 44px "Arial Narrow", Arial, sans-serif', '#1c7a43', 3);
};

const pothysOval = (ctx: Ctx): void => {
  const oval = (rx: number, ry: number, c: string) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.ellipse(128, 160, rx, ry, 0, 0, 7);
    ctx.fill();
  };
  oval(124, 156, '#f1efe6');
  oval(114, 146, '#0d4a35');
  oval(104, 136, '#e9e6d8');
  oval(100, 132, '#0f5a40');
  ctx.strokeStyle = '#f6f3e8';
  ctx.lineCap = 'round';
  // A tall P whose bowl curls back into its stem
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.moveTo(104, 84);
  ctx.bezierCurveTo(106, 130, 104, 190, 98, 236);
  ctx.stroke();
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(72, 104);
  ctx.bezierCurveTo(88, 62, 176, 62, 178, 116);
  ctx.bezierCurveTo(178, 168, 126, 172, 124, 142);
  ctx.moveTo(74, 240);
  ctx.lineTo(124, 236);
  ctx.stroke();
};

function seemattiSign(ctx: Ctx): void {
  ctx.strokeStyle = ctx.fillStyle = '#3d4b63';
  // Fan of petals over a small base
  ctx.lineWidth = 7;
  for (let i = -3; i <= 3; i++) {
    ctx.save();
    ctx.translate(86, 128);
    ctx.rotate(i * 0.36);
    ctx.beginPath();
    ctx.ellipse(0, -46, 11, 38, 0, 0, 7);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillRect(56, 134, 60, 8);
  word(ctx, 'S', 176, 148, '700 150px Georgia, "Times New Roman", serif', '#3d4b63');
  word(ctx, 'EEMATTI', 268, 148, '700 118px Georgia, "Times New Roman", serif', '#3d4b63', 9);
}

// --- Surfaces ---------------------------------------------------------------------------------------------

function grain(ctx: Ctx, w: number, h: number, n: number, a: number, seed: number): void {
  const rand = seededRandom(seed);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(40,25,10,${a})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 9);
  }
}

const COACH_PX = [1024, 176] as const;

/** Side of one skywalk section, painted like a metro coach. `lit` draws only what glows at night. */
function coachSide(lit: boolean, logo: boolean): (ctx: Ctx) => void {
  return (ctx) => {
    const [w, h] = COACH_PX;
    ctx.fillStyle = lit ? '#000000' : '#1d2226';
    ctx.fillRect(0, 0, w, h);
    const windows: Array<[number, number]> = [
      [60, 132], [212, 40], [262, 40], [330, 140], [500, 44], [556, 44], [640, 140], [806, 40], [856, 40], [912, 82],
    ];
    if (!lit) {
      ctx.fillStyle = '#0f9a93';
      ctx.beginPath();
      ctx.roundRect(8, 0, w - 16, 46, [16, 16, 0, 0]);
      ctx.roundRect(8, 116, w - 16, 60, [0, 0, 30, 30]);
      ctx.fill();
      // White patch leaning across both teal bands
      ctx.fillStyle = '#eef1f0';
      const slant = (y0: number, y1: number) => {
        const x = (y: number) => 300 + (176 - y) * 0.75;
        ctx.beginPath();
        ctx.moveTo(x(y1), y1);
        ctx.lineTo(x(y0), y0);
        ctx.lineTo(x(y0) + 340, y0);
        ctx.lineTo(x(y1) + 340, y1);
        ctx.fill();
      };
      slant(4, 46);
      slant(116, 174);
      ctx.fillStyle = '#2c3338';
      ctx.fillRect(0, 48, w, 66);
      ctx.strokeStyle = 'rgba(10,20,22,0.35)';
      ctx.lineWidth = 2;
      for (let x = 92; x < w; x += 92) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    }
    for (const [x, ww] of windows) {
      const g = ctx.createLinearGradient(0, 54, 0, 108);
      g.addColorStop(0, lit ? '#fff0cc' : '#7f9fb8');
      g.addColorStop(1, lit ? '#d9b877' : '#3d5a73');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x, 55, ww, 52, 6);
      ctx.fill();
    }
    if (logo && !lit) {
      ctx.save();
      ctx.translate(392, 121);
      ctx.scale(0.36, 0.4);
      hypermarketSign(ctx);
      ctx.restore();
    }
  };
}

function curtain(glass: string, frame: string, cols: number, rows: number, lit: boolean, seed: number): (ctx: Ctx) => void {
  return (ctx) => {
    const rand = seededRandom(seed);
    ctx.fillStyle = lit ? '#000' : frame;
    ctx.fillRect(0, 0, 256, 256);
    const w = 256 / cols;
    const h = 256 / rows;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const on = rand() > 0.45;
        ctx.fillStyle = lit ? (on ? '#ffe2ab' : '#0a0a0a') : glass;
        ctx.fillRect(i * w + 1.5, j * h + 1.5, w - 3, h - 3);
        if (!lit) {
          ctx.fillStyle = `rgba(255,255,255,${0.03 + rand() * 0.09})`;
          ctx.fillRect(i * w + 1.5, j * h + 1.5, w - 3, h - 3);
        }
      }
    }
  };
}

/** Invented shop posters: no real brand, photograph or person. */
function posters(ctx: Ctx): void {
  const looks: Array<[string, string, string, string]> = [
    ['#6d1f3c', '#e7b04b', 'ONAM', 'new season sarees'],
    ['#0f4c5c', '#9ad1c4', 'WEEKEND', 'family offers inside'],
    ['#e8dcc4', '#b5532c', 'LINEN', 'light for the rains'],
    ['#1b2a49', '#f2c14e', 'GOLD FEST', 'level 1'],
  ];
  looks.forEach(([bg, fg, title, sub], i) => {
    const x = i * 256;
    const g = ctx.createLinearGradient(x, 0, x + 256, 512);
    g.addColorStop(0, bg);
    g.addColorStop(1, i === 2 ? '#d3bd94' : '#101014');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 256, 512);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, 0, 256, 512);
    ctx.clip();
    // Falling drape of cloth
    for (let k = 0; k < 9; k++) {
      ctx.strokeStyle = fg;
      ctx.globalAlpha = 0.2 + k * 0.07;
      ctx.lineWidth = 15 - k;
      ctx.beginPath();
      ctx.moveTo(x + 40 + k * 20, 60);
      ctx.bezierCurveTo(x + 150 + k * 10, 170, x + k * 16, 260, x + 90 + k * 20, 400);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, 420, 256, 92);
    ctx.fillStyle = bg === '#e8dcc4' ? fg : bg;
    ctx.textAlign = 'center';
    ctx.font = '800 38px Inter, Arial, sans-serif';
    ctx.fillText(title, x + 128, 464, 236);
    ctx.font = '600 20px Inter, Arial, sans-serif';
    ctx.fillText(sub, x + 128, 494, 236);
  });
}

/** Pale stone panels: fluted strips, fine lattice and a heavy frame, one bay wide and full height. */
function pothysBay(ctx: Ctx): void {
  ctx.fillStyle = '#d5cdbb';
  ctx.fillRect(0, 0, 256, 1024);
  for (const x of [6, 226]) {
    ctx.fillStyle = '#e6e0d1';
    ctx.fillRect(x, 0, 24, 1024);
    ctx.fillStyle = 'rgba(80,70,50,0.3)';
    for (const dx of [4, 11, 18]) ctx.fillRect(x + dx, 0, 2, 1024);
  }
  ctx.fillStyle = '#b9ae97';
  ctx.fillRect(44, 60, 168, 904);
  ctx.fillStyle = '#dcd5c5';
  ctx.fillRect(54, 72, 148, 880);
  ctx.strokeStyle = 'rgba(110,96,70,0.55)';
  ctx.lineWidth = 2;
  for (let y = 80; y < 950; y += 22) {
    for (let x = 62; x < 196; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x + 11, y);
      ctx.lineTo(x + 21, y + 11);
      ctx.lineTo(x + 11, y + 21);
      ctx.lineTo(x + 1, y + 11);
      ctx.closePath();
      ctx.stroke();
    }
  }
  grain(ctx, 256, 1024, 500, 0.05, 41);
}

/** Loose interlocking shapes in the line's colours; an original pattern, not the real mural. */
function bandPattern(ctx: Ctx): void {
  const cols = ['#19a7a0', '#eef2ef', '#1d3a7a', '#8fbf3f', '#19a7a0', '#2f6fb5', '#eef2ef', '#0f7f86'];
  cols.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(0, i * 128, 128, 129);
  });
  cols.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(44 + (i % 3) * 18, i * 128 + (i % 2 ? -12 : 140), 26, 0, 7);
    ctx.fill();
  });
}

export interface MallSystem {
  /** One group per site, so each can be hidden on its own when far away. */
  groups: THREE.Group[];
  setWeather: (mode: WeatherMode) => void;
  dispose: () => void;
}

export function buildMalls(spline: TrackSpline): MallSystem {
  const textures: THREE.Texture[] = [];
  const tex = (w: number, h: number, draw: (c: Ctx) => void, repeat = false): THREE.CanvasTexture => {
    const t = canvasTexture(w, h, draw, repeat);
    textures.push(t);
    return t;
  };
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const glow: Array<{ m: THREE.MeshStandardMaterial; day: number; wet: number; night: number }> = [];
  const lit = (m: THREE.MeshStandardMaterial, day: number, wet: number, night: number) => {
    m.emissive.setHex(0xffffff);
    glow.push({ m, day, wet, night });
    return m;
  };
  /** Cut-out letters and logos, lit from inside at night. */
  const letters = (w: number, h: number, draw: (c: Ctx) => void, night = 0.9) => {
    const map = tex(w, h, draw);
    return lit(std({ map, emissiveMap: map, transparent: true, alphaTest: 0.35, roughness: 0.5 }), 0.08, 0.25, night);
  };
  const glass = (g: string, f: string, c: number, r: number, seed: number) =>
    lit(
      std({ map: tex(256, 256, curtain(g, f, c, r, false, seed), true), emissiveMap: tex(256, 256, curtain(g, f, c, r, true, seed), true), roughness: 0.18, metalness: 0.55 }),
      0, 0.25, 0.8
    );
  const coachMat = (logo: boolean) =>
    lit(std({ map: tex(...COACH_PX, coachSide(false, logo)), emissiveMap: tex(...COACH_PX, coachSide(true, logo)), roughness: 0.32, metalness: 0.25 }), 0, 0.35, 1);

  const posterTex = tex(1024, 512, posters);
  const mats: Record<string, THREE.Material> = {
    ochre: std({
      map: tex(256, 256, (ctx) => {
        ctx.fillStyle = '#d3a263';
        ctx.fillRect(0, 0, 256, 256);
        grain(ctx, 256, 256, 260, 0.04, 9);
        ctx.fillStyle = 'rgba(90,55,20,0.35)';
        for (const y of [0, 85, 170]) ctx.fillRect(0, y, 256, 2);
        for (const x of [0, 128]) ctx.fillRect(x, 0, 2, 256);
      }, true),
      roughness: 0.82,
    }),
    ochreDark: std({ color: 0xb07f3c, roughness: 0.8 }),
    gold: std({ color: 0xa98424, roughness: 0.45, metalness: 0.4 }),
    blueGlass: glass('#24425f', '#13202e', 8, 6, 5),
    hotel: glass('#2b3a46', '#8b949c', 6, 6, 6),
    shopGlass: glass('#3b3a34', '#6a5a3a', 5, 1, 7),
    roofing: std({ color: 0x8d8c86, roughness: 0.95 }),
    tent: std({ color: 0x2c2f33, roughness: 0.75, side: THREE.DoubleSide }),
    white: std({ color: 0xe9ebe8, roughness: 0.55 }),
    steel: std({ color: 0xaeb5b8, roughness: 0.45, metalness: 0.6 }),
    dark: std({ color: 0x24282b, roughness: 0.7, metalness: 0.2 }),
    tealRoof: std({ color: 0x7fc9c6, roughness: 0.3, metalness: 0.3 }),
    teal: std({ color: 0x149c96, roughness: 0.38, metalness: 0.2 }),
    louvre: std({
      map: tex(64, 64, (ctx) => {
        ctx.fillStyle = '#d9dddc';
        ctx.fillRect(0, 0, 64, 64);
        ctx.fillStyle = '#7e8686';
        for (let y = 0; y < 64; y += 8) ctx.fillRect(0, y, 64, 3);
      }, true),
      roughness: 0.6,
    }),
    posters: lit(std({ map: posterTex, emissiveMap: posterTex, roughness: 0.6 }), 0.03, 0.2, 0.6),
    coach: coachMat(false),
    coachLogo: coachMat(true),
    band: std({ map: tex(128, 1024, bandPattern, true), roughness: 0.6 }),
    girderBlue: std({ color: 0x213c69, roughness: 0.5, metalness: 0.3 }),
    luluMall: letters(1408, 256, luluMallSign(LULU_BLUE), 2.2),
    luluMallWall: letters(1408, 256, luluMallSign('#233a7a'), 2.2),
    hypermarket: letters(720, 128, hypermarketSign, 1.6),
    marriott: letters(768, 128, (ctx) => word(ctx, 'MARRIOTT', 20, 104, '700 112px Georgia, serif', '#b3202c', 10), 1.2),
    stone: lit(std({ color: 0xe2d8c4, map: tex(256, 1024, pothysBay, true), roughness: 0.85 }), 0, 0, 0),
    stonePlain: std({ color: 0xcbc1ab, roughness: 0.8 }),
    pothysOval: letters(256, 320, pothysOval),
    pothysName: letters(640, 128, (ctx) => word(ctx, 'POTHYS', 14, 108, '900 112px Georgia, "Times New Roman", serif', '#b81f2d', 9), 1.2),
    pothysMl: letters(640, 128, (ctx) => {
      ctx.font = '800 92px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
      ctx.fillStyle = '#b81f2d';
      ctx.textAlign = 'center';
      ctx.fillText('പോത്തീസ്', 320, 96, 600);
    }, 1.2),
    silver: std({
      map: tex(256, 256, (ctx) => {
        ctx.fillStyle = '#b4babd';
        ctx.fillRect(0, 0, 256, 256);
        const rand = seededRandom(3);
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < 8; j++) {
            ctx.fillStyle = `rgba(255,255,255,${rand() * 0.16})`;
            ctx.fillRect(i * 64 + 1, j * 32 + 1, 62, 30);
          }
        }
        ctx.fillStyle = '#8b9295';
        for (let i = 0; i < 4; i++) ctx.fillRect(i * 64, 0, 2, 256);
        for (let j = 0; j < 8; j++) ctx.fillRect(0, j * 32, 256, 1.5);
      }, true),
      roughness: 0.42,
      metalness: 0.45,
    }),
    seematti: letters(1024, 192, seemattiSign, 1.1),
  };
  // The stone front is washed with warm light after dark
  (mats.stone as THREE.MeshStandardMaterial).emissiveMap = (mats.stone as THREE.MeshStandardMaterial).map;
  (mats.stone as THREE.MeshStandardMaterial).emissive.setHex(0xffd48a);
  glow.find((g) => g.m === mats.stone)!.night = 0.55;
  // Street and sign light on the other walls
  for (const [key, hex, night] of [['ochre', 0x8a5a24, 0.3], ['stonePlain', 0xb08a4c, 0.35], ['silver', 0x6f7d88, 0.22]] as const) {
    const m = lit(mats[key] as THREE.MeshStandardMaterial, 0, 0, night);
    m.emissive.setHex(hex);
  }

  const groups: THREE.Group[] = [];
  const finish = (b: GeoBatch, name: string): void => {
    const g = b.build(mats, ['luluMall', 'luluMallWall', 'hypermarket', 'marriott', 'pothysOval', 'pothysName', 'pothysMl', 'seematti', 'posters']);
    g.name = name;
    groups.push(g);
  };
  /** Framed hoarding on a wall; `i` picks the poster. */
  const hoarding = (b: GeoBatch, e: Edge, x: number, y: number, w: number, h: number, i: number, frame = 'gold') => {
    b.box(frame, w + 1.6, h + 1.6, 0.7, e.m.clone().multiply(at(x, y + h / 2, 0.35)));
    const g = PLANE.clone();
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < 4; k++) uv.setX(k, (i + uv.getX(k)) / 4);
    b.add('posters', g, e.m.clone().multiply(at(x, y + h / 2, 0.74)).scale(new THREE.Vector3(w, h, 1)));
    g.dispose();
  };

  // ---------------------------------------------------------------- LuLu Mall
  {
    const b = new GeoBatch();
    walls(b, 'ochre', LULU, 0, LULU_H, [6, 6]);
    slab(b, 'ochreDark', grow(LULU, 0.35), LULU_H - 0.2, LULU_H + 0.9);
    roof(b, 'roofing', LULU, LULU_H + 0.95);
    walls(b, 'ochreDark', grow(LULU, 0.25), 0, 1.4, [4, 4]);
    const E = edgesOf(LULU);
    const front = E[21]; // along the highway, 81 m
    const north = E[20]; // the step back from it
    const south = E[23]; // over the canal, facing the station
    // Highway front: deep piers, a long blue glass storey, hoardings at the station end
    for (const [e, xs] of [[front, [-39, -24, -9, 6, 21, 39]], [south, [-36, -22, -8, 6, 20, 36]]] as const) {
      for (const x of xs) b.box('ochre', 2.2, LULU_H - 1.5, 1.4, e.m.clone().multiply(at(x, (LULU_H - 1.5) / 2, 0.6)));
    }
    for (const e of [front, north]) {
      const w = e === front ? 28 : 26;
      const x = e === front ? 7 : 0;
      b.box('dark', w + 1, 9.6, 0.6, e.m.clone().multiply(at(x, 16, 0.3)));
      panel(b, 'blueGlass', e, x, 11.5, w, 9, 1.4, [16, 9]);
      panel(b, 'shopGlass', e, x, 0.6, w, 4.2, 0.2, [12, 4.2]);
      b.box('white', w + 2, 0.4, 3.4, e.m.clone().multiply(at(x, 5.2, 1.7)));
    }
    hoarding(b, front, -31.5, 6.5, 9.5, 14, 0);
    hoarding(b, front, -16.5, 6.5, 9.5, 14, 1);
    hoarding(b, front, 30, 6.5, 11, 14, 2);
    hoarding(b, south, 29, 6.5, 10, 14, 3);
    hoarding(b, south, 13, 6.5, 9, 14, 0);
    // Blue glass volumes along the entrance side
    for (const i of [10, 12, 15]) {
      const e = E[i];
      panel(b, 'blueGlass', e, 0, 6, e.len - 2, 14, 0.2, [16, 9]);
    }
    // Paved forecourt behind a low boundary wall, with a gap for the drive
    b.box('roofing', front.len, 0.16, 15, front.m.clone().multiply(at(0, 0.1, 7.5)));
    for (const [x, w] of [[-25, 30], [19, 42]]) {
      b.box('ochre', w, 1.7, 0.35, front.m.clone().multiply(at(x, 0.85, 15)));
      b.box('ochreDark', w + 0.2, 0.18, 0.55, front.m.clone().multiply(at(x, 1.79, 15)));
    }
    // Names on the walls and over the roof edge
    panel(b, 'luluMallWall', front, 7, 6.2, 22, 4, 1.5);
    panel(b, 'hypermarket', north, 0, 6.6, 20, 3.55, 0.25);
    const rooftop = (e: Edge, x: number, w: number) => {
      const h = (w * 256) / 1408;
      panel(b, 'luluMall', e, x, LULU_H + 1.6, w, h, 0.2);
      for (let k = 0; k <= 8; k++) b.box('steel', 0.12, h * 0.75, 0.12, e.m.clone().multiply(at(x - w / 2 + (w * k) / 8, LULU_H + 0.9 + h * 0.375, -0.15)));
      for (const u of [0.25, 0.6]) b.box('steel', w, 0.1, 0.1, e.m.clone().multiply(at(x, LULU_H + 1.6 + h * u, -0.15)));
    };
    rooftop(front, -18, 34);
    rooftop(south, 20, 34);
    rooftop(E[0], 0, 40);
    // Black tensile roofs between white masts
    const tent = new THREE.ConeGeometry(1, 1, 4, 5, true).rotateY(Math.PI / 4);
    const tp = tent.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < tp.count; i++) {
      // Pull the sides in, as stretched cloth hangs
      const u = tp.getY(i) + 0.5;
      const k = (1 - u) ** 0.9 / Math.max(1e-3, 1 - u);
      if (u < 1) tp.setXYZ(i, tp.getX(i) * k * (0.6 + 0.4 * (1 - u)), tp.getY(i), tp.getZ(i) * k * (0.6 + 0.4 * (1 - u)));
    }
    tent.computeVertexNormals();
    for (const [e, xs] of [[front, [-30, -17, -4]], [south, [10, 23]]] as const) {
      for (const x of xs) {
        const m = e.m.clone().multiply(at(x, LULU_H + 1, -16));
        b.add('tent', tent, m.clone().multiply(at(0, 5, 0)).scale(new THREE.Vector3(9, 7, 9)));
        for (const [dx, dz] of [[0, 0], [-6.4, 6.4], [6.4, 6.4]]) b.box('white', 0.35, dx ? 7.5 : 10.5, 0.35, m.clone().multiply(at(dx, dx ? 3.75 : 5.25, dz)));
      }
    }
    // Plant rooms, chillers and the atrium's roof light
    for (const [x, z, w, h, d] of [[-4545, 9170, 26, 5, 34], [-4560, 9260, 18, 4, 22], [-4525, 9110, 14, 3.4, 10]]) {
      b.box('white', w, h, d, at(x, LULU_H + 1 + h / 2, z, 0, -0.2));
    }
    b.box('blueGlass', 16, 3.4, 60, at(-4524, LULU_H + 2.6, 9235, 0, -0.1));

    // Car park behind
    for (let k = 0; k < 5; k++) slab(b, 'ochreDark', LULU_PARKING, k * 4 + 3, k * 4 + 4.2);
    walls(b, 'dark', grow(LULU_PARKING, -1.2), 0, 20, [6, 6]);
    roof(b, 'roofing', LULU_PARKING, 20.25);
    finish(b, 'lulu-mall');
  }

  // ---------------------------------------------------------------- station crossing, street building, skywalk
  {
    const b = new GeoBatch();
    const floorY = spline.sampleAt(CROSSING_M).y - 5.4;
    // Street building, white panels and teal trim like the station itself
    const H = floorY + 5.6;
    walls(b, 'white', ENTRANCE, 0, H, [1.5, 1.5]);
    slab(b, 'teal', grow(ENTRANCE, 0.5), H, H + 0.7);
    roof(b, 'roofing', ENTRANCE, H + 0.75);
    for (const e of edgesOf(ENTRANCE)) {
      if (e.len < 5) continue;
      panel(b, 'shopGlass', e, 0, 0.4, e.len - 1.5, 3.6, 0.06, [12, 3.6]);
      panel(b, 'blueGlass', e, 0, floorY + 0.8, e.len - 1.5, 2.6, 0.06, [16, 9]);
      b.box('teal', e.len - 1, 0.35, 0.3, e.m.clone().multiply(at(0, 4.4, 0.15)));
    }

    const pathOf = (a: THREE.Vector3, c: THREE.Vector3): { path: PathLike; len: number } => {
      const len = Math.hypot(c.x - a.x, c.z - a.z);
      const tx = (c.x - a.x) / len;
      const tz = (c.z - a.z) / len;
      return { len, path: { sampleAt: (d) => ({ x: a.x + tx * d, y: a.y + ((c.y - a.y) * d) / len, z: a.z + tz * d, rx: -tz, rz: tx }) } };
    };
    const box = (r: number, u0: number, u1: number): Profile => [[-r, u1], [r, u1], [r, u0], [-r, u0]];
    const sides = (key: string, p: PathLike, d0: number, d1: number, r: number, u0: number, u1: number, tile: number) => {
      for (const side of [1, -1] as const) {
        const m = frameAt(p, (d0 + d1) / 2, side * r, 0, (side * Math.PI) / 2);
        // Follow the slope of the walkway
        const rise = p.sampleAt(d1).y - p.sampleAt(d0).y;
        const g = PLANE.clone();
        const pos = g.attributes.position as THREE.BufferAttribute;
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < 4; i++) {
          const x = pos.getX(i);
          pos.setXY(i, x * (d1 - d0), (pos.getY(i) > 0 ? u1 : u0) + side * x * rise);
          uv.setX(i, uv.getX(i) * tile);
        }
        b.add(key, g, m);
        g.dispose();
      }
    };

    // Covered bridge over the carriageway, from the concourse to the street building
    const from = spline.sampleAt(CROSSING_M);
    const near = 7.4;
    const far = 34;
    const cross = pathOf(
      new THREE.Vector3(from.x + from.rx * near, floorY, from.z + from.rz * near),
      new THREE.Vector3(from.x + from.rx * far, floorY, from.z + from.rz * far)
    );
    b.ribbon('dark', cross.path, [0, cross.len], box(1.9, -1.1, 0), { closed: true, caps: true });
    b.ribbon('white', cross.path, [0, cross.len], box(2.05, 0, 0.9), { closed: true });
    b.ribbon('white', cross.path, [0, cross.len], box(2.05, 2.6, 3.3), { closed: true });
    sides('blueGlass', cross.path, 0, cross.len, 1.98, 0.9, 2.6, 2);
    b.ribbon('teal', cross.path, [0, cross.len], box(2.35, 3.3, 3.55), { closed: true, caps: true });
    b.box('white', 1.5, floorY - 1.1, 1.5, frameAt(cross.path, 10, 0, -(floorY + 1.1) / 2 - 0.55));

    // Skywalk: three sections painted like metro coaches, on one dark box girder
    const [p, q] = SKYWALK;
    const sky = pathOf(new THREE.Vector3(p[0], floorY, p[1]), new THREE.Vector3(q[0], floorY + 1.3, q[1]));
    const W = 1.75;
    const BASE = 0.25;
    const TOP = 3.35;
    const cap: Profile = [
      [-W, TOP], [-W + 0.12, TOP + 0.22], [-W + 0.45, TOP + 0.42], [-0.7, TOP + 0.54], [0.7, TOP + 0.54],
      [W - 0.45, TOP + 0.42], [W - 0.12, TOP + 0.22], [W, TOP],
    ];
    const joints = [0, 17.6, 35.2, sky.len - 1.2];
    for (let i = 0; i < 3; i++) {
      const d0 = joints[i] + (i ? 0.45 : 0);
      const d1 = joints[i + 1] - (i < 2 ? 0.45 : 0);
      sides(i === 2 ? 'coachLogo' : 'coach', sky.path, d0, d1, W, BASE, TOP, i === 2 ? 1 : 1);
      b.ribbon('tealRoof', sky.path, [d0, d1], cap);
    }
    // Dark joints, set in a little, and the girder with its splayed underside
    b.ribbon('dark', sky.path, [0, sky.len], box(W - 0.14, BASE - 0.1, TOP + 0.3), { closed: true, caps: true });
    b.ribbon('dark', sky.path, [0, sky.len], [[-W - 0.08, BASE], [W + 0.08, BASE], [W + 0.08, -0.5], [0.9, -1.35], [-0.9, -1.35], [-W - 0.08, -0.5]], { closed: true, caps: true });
    // One broad pier with a flared head
    const pierD = sky.len - 15;
    const deckY = sky.path.sampleAt(pierD).y;
    b.box('dark', 2.3, deckY - 2.4, 1.5, frameAt(sky.path, pierD, 0, -deckY + (deckY - 2.4) / 2));
    const flare = new THREE.CylinderGeometry(2.45, 1.62, 1.2, 4, 1, false, Math.PI / 4).scale(1, 1, 0.65);
    b.add('dark', flare, frameAt(sky.path, pierD, 0, -1.9));
    flare.dispose();
    // White louvred collar where it meets the mall
    b.ribbon('louvre', sky.path, [sky.len - 1.4, sky.len + 0.9], box(2.5, -0.9, 4.4), { closed: true, caps: true, uv: [1, 1] });

    // Painted band and blue steel sides on the approach viaduct beside the mall
    const steps = ribbonSteps(spline, EDAPPALLY_STOP_M - 330, EDAPPALLY_STOP_M - 96, 10);
    const offset = (s: number) => -spline.getTrackCentreAt(s) * 0.5;
    for (const side of [1, -1] as const) {
      const strip = (r0: number, u0: number, r1: number, u1: number): Profile =>
        side === 1 ? [[r0, u0], [r1, u1]] : [[-r1, u1], [-r0, u0]];
      b.ribbon('band', spline, steps, strip(4.55, 0.98, 4.66, -0.82), { offset, uv: [1 / 1.804, 1 / 14] });
      b.ribbon('girderBlue', spline, steps, strip(4.0, -0.72, 4.0, -2.3), { offset });
      b.ribbon('girderBlue', spline, steps, strip(4.0, -0.86, 4.6, -0.84), { offset });
    }
    finish(b, 'lulu-skywalk');
  }

  // ---------------------------------------------------------------- Marriott tower
  {
    const b = new GeoBatch();
    walls(b, 'hotel', MARRIOTT, 9, 83, [20, 20]);
    slab(b, 'ochreDark', grow(MARRIOTT, 3), 0, 9);
    slab(b, 'white', grow(MARRIOTT, 0.4), 83, 84.4);
    const pad = new THREE.CylinderGeometry(9, 9, 0.6, 24);
    b.add('roofing', pad, at(-4590, 86.5, 8996));
    pad.dispose();
    for (const i of [0, 4]) panel(b, 'marriott', edgesOf(MARRIOTT)[i], 0, 77, 22, 3.7, 0.3);
    finish(b, 'marriott');
  }

  // ---------------------------------------------------------------- Pothys, Kaloor
  {
    const b = new GeoBatch();
    const LOW = 7.2;
    const E = edgesOf(POTHYS);
    for (const e of E) {
      const bays = Math.max(2, Math.round(e.len / 5.2));
      panel(b, 'stone', e, 0, LOW + 1.2, e.len, POTHYS_H - LOW - 1.2, 0, [e.len / bays, POTHYS_H - LOW - 1.2]);
      panel(b, 'shopGlass', e, 0, 0.3, e.len, LOW - 0.3, -0.9, [12, LOW - 0.3]);
      for (let k = 0; k <= bays; k += 2) {
        const x = Math.max(-e.len / 2 + 0.6, Math.min(e.len / 2 - 0.6, -e.len / 2 + (e.len * k) / bays));
        b.box('stonePlain', 1.1, LOW, 1.1, e.m.clone().multiply(at(x, LOW / 2, -0.5)));
      }
    }
    slab(b, 'stonePlain', grow(POTHYS, 1.3), LOW - 0.1, LOW + 1.3);
    // Cornice: three courses, each further out than the last
    [0.35, 0.8, 1.35].forEach((d, i) => slab(b, 'stonePlain', grow(POTHYS, d), POTHYS_H + i * 0.7, POTHYS_H + (i + 1) * 0.7));
    roof(b, 'roofing', POTHYS, POTHYS_H + 2.15);
    b.box('stonePlain', 14, 4, 10, at(-6500, POTHYS_H + 4, 12936, 0, 0.35));
    // Signs on the wing end facing the road and on both walls of the forecourt
    for (const [i, x] of [[1, -23], [2, 0], [3, 4], [4, -8]] as const) {
      const e = E[i];
      const m = e.m.clone().multiply(at(x, 19, 0.4));
      const disc = new THREE.CylinderGeometry(1, 1, 0.7, 32).rotateX(Math.PI / 2);
      b.add('dark', disc, m.clone().multiply(at(0, 0, -0.05)).scale(new THREE.Vector3(2.5, 3.15, 1)));
      disc.dispose();
      panel(b, 'pothysOval', e, x, 15.8, 5.2, 6.5, 0.85);
      const w = Math.min(9, e.len * 0.36);
      panel(b, 'pothysMl', e, -e.len * 0.24, LOW - 0.1, w, w / 5, 1.42);
      panel(b, 'pothysName', e, e.len * 0.24, LOW - 0.1, w, w / 5, 1.42);
    }
    // Paved forecourt in the angle of the L
    b.box('roofing', 41, 0.14, 31, at(-6507, 0.12, 12980, 0, 0.345));
    finish(b, 'pothys');
  }

  // ---------------------------------------------------------------- Seematti
  {
    const b = new GeoBatch();
    walls(b, 'silver', SEEMATTI, 0, SEEMATTI_H, [6, 6]);
    slab(b, 'silver', grow(SEEMATTI, 0.25), SEEMATTI_H, SEEMATTI_H + 0.6);
    roof(b, 'roofing', SEEMATTI, SEEMATTI_H + 0.65);
    const E = edgesOf(SEEMATTI);
    const show = (e: Edge, x: number) => {
      const w = 22;
      const h = (w * 192) / 1024;
      panel(b, 'seematti', e, x, SEEMATTI_H + 1, w, h, -0.6);
      for (let k = 0; k <= 6; k++) b.box('steel', 0.1, 1.6, 0.1, e.m.clone().multiply(at(x - w / 2 + (w * k) / 6, SEEMATTI_H + 1, -0.8)));
      // Four framed posters and a deep glazed entrance under a flat canopy
      for (const [dx, y, i] of [[-3, 9, 0], [3, 9, 1], [-3, 5.2, 2], [3, 5.2, 3]]) hoarding(b, e, x + dx, y, 2, 2.7, i, 'steel');
      b.box('dark', 17, 3.9, 0.4, e.m.clone().multiply(at(x, 1.95, 0.1)));
      panel(b, 'shopGlass', e, x, 0.3, 16, 3.4, 0.35, [12, 3.4]);
      b.box('silver', 19, 0.5, 3.2, e.m.clone().multiply(at(x, 4.1, 1.6)));
    };
    show(E[0], 0);
    show(E[1], 0);
    show(E[7], 6);
    b.box('white', 10, 2.6, 8, at(-7285, SEEMATTI_H + 1.9, 13896, 0, 0.16));
    finish(b, 'seematti');
  }

  function setWeather(mode: WeatherMode): void {
    for (const g of glow) g.m.emissiveIntensity = mode === 'night' ? g.night : mode === 'monsoon' ? g.wet : g.day;
  }
  setWeather('day');

  return {
    groups,
    setWeather,
    dispose: () => {
      groups.forEach((g) => g.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose()));
      Object.values(mats).forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
