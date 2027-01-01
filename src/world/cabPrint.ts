// SPDX-License-Identifier: GPL-3.0-or-later
//
// Everything printed in the driving cab, in one picture, so that the whole desk is drawn in one go: the black
// control plates with their yellow-green outlines, the gauge faces, the worktop, the keys round the side screens.
// Laid out after a photograph of a Kochi Metro cab, and named after it and a guide to the desk. A part that neither
// names carries no name here. Soft shade where parts meet is painted in as well.
import * as THREE from 'three';
import type { Notch } from '../types';
import { canvasTexture, screenSharpness, seededRandom } from './geoKit';

/** A piece of the picture, `px` units to the metre, showing what lies from `x0`, `y0` on. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
  px: number;
  x0: number;
  y0: number;
}
/** In units; the picture has more or fewer pixels than this, as the player's display can show. */
const SHEET = { w: 1896, h: 1416 };
/** Pixels to a unit that put one printed pixel on one pixel of a 4K display, looking down at the desk. */
const FOR_4K = 1.45;
const region = (x: number, y: number, px: number, x0: number, y0: number, wM: number, hM: number): Region => ({
  x, y, px, x0, y0, w: wM * px, h: hM * px,
});

/** Size of the two plates on the sloping panel, in metres, and where they start along the desk. */
export const PLATE = { w: 0.405, h: 0.275, left: -0.6, right: 0.195 };
export const SIDE_SCREEN = { w: 0.3, h: 0.235 };
export const NAME_PLATE = { w: 0.08, h: 0.02 };

export const REGIONS = {
  /** Straight part of the worktop: metres across, and metres ahead of the pivot line. */
  middle: region(4, 4, 1800, -0.5, 0.125, 1, 0.205),
  /** The two ends of the worktop, which turn back round the driver, each flat on its own. */
  wingLeft: region(4, 382, 1800, -0.21, 0.05, 0.52, 0.285),
  wingRight: region(949, 382, 1800, -0.31, 0.05, 0.52, 0.285),
  plateLeft: region(4, 904, 1800, 0, 0, PLATE.w, PLATE.h),
  plateRight: region(742, 904, 1800, 0, 0, PLATE.w, PLATE.h),
  breakers: region(1480, 904, 290, 0, 0, 0.8, 1),
  name: region(1721, 904, 2100, 0, 0, NAME_PLATE.w, NAME_PLATE.h),
  keys: region(1480, 1202, 900, 0, 0, SIDE_SCREEN.w, SIDE_SCREEN.h),
};

/** Texture coordinates of a place in a region. */
export const uvAt = (r: Region, x: number, y: number): [number, number] => [
  (r.x + (x - r.x0) * r.px) / SHEET.w,
  1 - (r.y + r.h - (y - r.y0) * r.px) / SHEET.h,
];

// --- Where things are. Hardware and lettering both read this, so they cannot part company ------------

export type At = readonly [number, number];

/** Controls of the left plate, in metres from its lower left corner. */
export const LEFT = {
  screen: { at: [0.2025, 0.107] as At, w: 0.27, h: 0.19 },
  knobY: 0.246,
  parking: 0.05,
  headlight: 0.126,
  wiper: 0.202,
  vent: 0.278,
  cabLight: 0.354,
};
/** And of the right one. */
export const RIGHT = {
  gaugeR: 0.031,
  reservoir: [0.053, 0.212] as At,
  cylinder: [0.14, 0.212] as At,
  pipe: [0.053, 0.092] as At,
  // Straight rows, level with the plate: they only look tilted in photographs taken from one side
  cylinderLamp: [0.262, 0.212] as At,
  backup: [0.337, 0.212] as At,
  bypass: [0.162, 0.122] as At,
  emergency: [0.237, 0.122] as At,
  loop: [0.312, 0.122] as At,
  deadman: [0.162, 0.048] as At,
  rescue: [0.237, 0.048] as At,
  reset: [0.312, 0.048] as At,
};
/** Worktop, straight part. */
export const TOP = {
  stick: [-0.418, 0.228] as At,
  mic: [-0.296, 0.291] as At,
  columns: [-0.296, -0.227, -0.158],
  rows: [0.291, 0.23, 0.172],
  lever: [0.2, 0.249] as At,
  key: [0.335, 0.282] as At,
  direction: [0.345, 0.196] as At,
};
/** Worktop, left end; the right end is its mirror image. */
export const WING = {
  outline: [[-0.19, 0.15], [0.205, 0.15], [0.205, 0.202], [0.108, 0.202], [0.116, 0.292], [0.062, 0.303], [-0.19, 0.196]] as At[],
  close: [0.093, 0.177] as At,
  open: [0.163, 0.177] as At,
  emergency: [0.026, 0.177] as At,
  far: [0.085, 0.267] as At,
  knob: [0.056, 0.232] as At,
  lamp: [-0.016, 0.226] as At,
  turn: [-0.045, 0.177] as At,
  end: [-0.118, 0.177] as At,
};

/** The power and brake handle turns about a pin `depth` under the worktop. */
export const LEVER = { depth: 0.1, length: 0.21 };
export const LEVER_ANGLE: Record<Notch, number> = {
  [3]: 30, [2]: 20, [1]: 10, [0]: 0, [-1]: -10, [-2]: -19, [-3]: -27, [-4]: -35,
};
export const NOTCHES: Notch[] = [3, 2, 1, 0, -1, -2, -3, -4];
/** Height of a notch on the printed scale, in metres ahead of the middle. */
export const slotY = (n: Notch): number => LEVER.depth * Math.tan((LEVER_ANGLE[n] * Math.PI) / 180);

// --- Colours -----------------------------------------------------------------------------------------

/** The moulded desk. The worktop is part of the picture and the rest is not, so both take it from here. */
export const DESK = 0xcfd0cf;
const DESK_INK = '#cfd0cf';
const BLACK = '#26282a';
const LIME = '#b7ca2c';
const LETTER = '#f1f6a4';
const WHITE = '#eef0ea';

type Ctx = CanvasRenderingContext2D;

/** Draws in the metres of a region. */
function pen(c: Ctx, r: Region) {
  const X = (x: number) => r.x + (x - r.x0) * r.px;
  const Y = (y: number) => r.y + r.h - (y - r.y0) * r.px;
  const S = (m: number) => m * r.px;
  const path = (pts: readonly At[], radius: number, closed = true) => {
    c.beginPath();
    const n = pts.length;
    if (closed) {
      const mid = [(pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2];
      c.moveTo(X(mid[0]), Y(mid[1]));
      for (let i = 0; i < n; i++) c.arcTo(X(pts[i][0]), Y(pts[i][1]), X(pts[(i + 1) % n][0]), Y(pts[(i + 1) % n][1]), S(radius));
      c.closePath();
    } else {
      c.moveTo(X(pts[0][0]), Y(pts[0][1]));
      for (let i = 1; i < n - 1; i++) c.arcTo(X(pts[i][0]), Y(pts[i][1]), X(pts[i + 1][0]), Y(pts[i + 1][1]), S(radius));
      c.lineTo(X(pts[n - 1][0]), Y(pts[n - 1][1]));
    }
  };
  const box = (x0: number, y0: number, x1: number, y1: number): At[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const api = {
    box,
    fill(color: string) {
      c.fillStyle = color;
      // A little over the edge, so that the small copies of the picture do not bleed
      c.fillRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
    },
    shape(pts: readonly At[], radius: number, color: string) {
      path(pts, radius);
      c.fillStyle = color;
      c.fill();
    },
    line(pts: readonly At[], radius: number, width: number, color: string, closed = true) {
      path(pts, radius, closed);
      c.strokeStyle = color;
      c.lineWidth = S(width);
      c.stroke();
    },
    disc(x: number, y: number, radius: number, color: string) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(X(x), Y(y), S(radius), 0, 7);
      c.fill();
    },
    /** Soft dark ring that something standing here would leave. */
    shade(x: number, y: number, radius: number, strength = 0.6) {
      const g = c.createRadialGradient(X(x), Y(y), S(radius * 0.55), X(x), Y(y), S(radius));
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(X(x) - S(radius), Y(y) - S(radius), S(radius) * 2, S(radius) * 2);
    },
    text(t: string, x: number, y: number, size: number, color = LETTER, o: { align?: CanvasTextAlign; on?: string; weight?: number } = {}) {
      c.font = `${o.weight ?? 800} ${S(size).toFixed(1)}px Inter, Arial, sans-serif`;
      c.textAlign = o.align ?? 'center';
      c.textBaseline = 'middle';
      if (o.on) {
        // Lettering stands in a gap of the outline
        const w = c.measureText(t).width + S(size * 0.9);
        c.fillStyle = o.on;
        c.fillRect(X(x) - w / 2, Y(y) - S(size * 0.6), w, S(size * 1.2));
      }
      c.fillStyle = color;
      c.fillText(t, X(x), Y(y));
    },
    screw(x: number, y: number, radius = 0.0032) {
      api.shade(x, y, radius * 1.9, 0.7);
      api.disc(x, y, radius, '#7e8282');
      api.disc(x - radius * 0.15, y + radius * 0.15, radius * 0.72, '#a9adac');
      api.disc(x, y, radius * 0.36, '#2a2c2d');
    },
    /** A plate lying on the desk: its shadow, its body, and the light along its edge. */
    plate(pts: readonly At[], radius: number, color: string) {
      c.save();
      c.shadowColor = 'rgba(0,0,0,0.55)';
      // Shadows do not follow the scale of the picture
      const k = c.getTransform().a;
      c.shadowBlur = S(0.006) * k;
      c.shadowOffsetY = S(0.0015) * k;
      api.shape(pts, radius, color);
      c.restore();
      api.line(pts, radius, 0.0009, 'rgba(255,255,255,0.16)');
    },
    X, Y, S, ctx: c, region: r,
  };
  return api;
}
type Pen = ReturnType<typeof pen>;

/** Lettering under a control, on up to two lines. */
function caption(p: Pen, at: At, drop: number, lines: string[], size = 0.0062): void {
  lines.forEach((t, i) => p.text(t, at[0], at[1] - drop - i * size * 1.1, size));
}

function gauge(p: Pen, at: At, max: number, name: string): void {
  const { ctx: c, S } = p;
  const R = RIGHT.gaugeR;
  p.shade(at[0], at[1], R * 1.55, 0.8);
  p.disc(at[0], at[1], R * 1.02, '#141516');
  c.save();
  c.translate(p.X(at[0]), p.Y(at[1]));
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = c.strokeStyle = WHITE;
  c.font = `800 ${S(R * 0.33).toFixed(1)}px Inter, Arial, sans-serif`;
  const marks = max * 5;
  for (let i = 0; i <= marks; i++) {
    const a = Math.PI * 0.75 + (i / marks) * Math.PI * 1.5;
    const big = i % 5 === 0;
    const from = S(R * (big ? 0.72 : 0.8));
    c.lineWidth = S(R * (big ? 0.04 : 0.018));
    c.beginPath();
    c.moveTo(Math.cos(a) * from, Math.sin(a) * from);
    c.lineTo(Math.cos(a) * S(R * 0.9), Math.sin(a) * S(R * 0.9));
    c.stroke();
    if (big && (max <= 6 || i % 10 === 0)) c.fillText(String(i / 5), Math.cos(a) * S(R * 0.54), Math.sin(a) * S(R * 0.54));
  }
  c.font = `800 ${S(R * 0.25).toFixed(1)}px Inter, Arial, sans-serif`;
  c.fillText(`${name} bar`, 0, S(R * 0.72));
  c.restore();
}

/** Faint dust and rubbing, so that a plate is not one flat black. */
function wear(p: Pen, seed: number, n: number, pts: readonly At[]): void {
  const rnd = seededRandom(seed);
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (let i = 0; i < n; i++) {
    const r = 0.004 + rnd() * 0.02;
    p.shape(
      (() => {
        const x = x0 + r + rnd() * (x1 - x0 - 2 * r);
        const y = y0 + r + rnd() * (y1 - y0 - 2 * r);
        const k = (rnd() - 0.5) * 0.006;
        return [[x - r, y], [x + r, y + k], [x + r, y + k + 0.0006], [x - r, y + 0.0006]] as At[];
      })(),
      0,
      'rgba(255,255,255,0.03)'
    );
  }
}

function drawPlateLeft(c: Ctx): void {
  const p = pen(c, REGIONS.plateLeft);
  const { w, h } = PLATE;
  const all = p.box(0, 0, w, h);
  p.fill(DESK_INK);
  p.shape(all, 0.014, BLACK);
  wear(p, 3, 60, all);
  p.line(p.box(0.001, 0.001, w - 0.001, h - 0.001), 0.013, 0.0014, 'rgba(255,255,255,0.14)');
  // The outline round the knobs is open at the foot
  p.line([[0.022, 0.222], [0.011, 0.222], [0.011, h - 0.009], [w - 0.011, h - 0.009], [w - 0.011, 0.222], [w - 0.022, 0.222]], 0.012, 0.0022, LIME, false);
  for (const x of [LEFT.parking, LEFT.headlight, LEFT.wiper, LEFT.vent, LEFT.cabLight]) p.shade(x, LEFT.knobY, 0.024, 0.75);
  for (const [x, t] of [[LEFT.parking, 'PARKING|BRAKE'], [LEFT.headlight, 'HEADLIGHT'], [LEFT.wiper, 'WIPER'], [LEFT.vent, 'CAB|VENTILATION'], [LEFT.cabLight, 'CAB LIGHT']] as const) {
    caption(p, [x, LEFT.knobY], t.includes('|') ? 0.0228 : 0.0265, t.split('|'), 0.0086);
    if (x === LEFT.parking) continue;
    for (const k of [-0.75, 0, 0.75]) {
      const at: At = [x + Math.sin(k) * 0.0205, LEFT.knobY + Math.cos(k) * 0.0205];
      p.line([at, [x + Math.sin(k) * 0.0235, LEFT.knobY + Math.cos(k) * 0.0235]], 0, 0.0012, LETTER, false);
    }
  }
  const s = LEFT.screen;
  const [sx, sy] = s.at;
  p.shape(p.box(sx - s.w / 2 - 0.003, sy - s.h / 2 - 0.003, sx + s.w / 2 + 0.003, sy + s.h / 2 + 0.003), 0.003, '#050606');
  p.line(p.box(sx - s.w / 2 - 0.004, sy - s.h / 2 - 0.004, sx + s.w / 2 + 0.004, sy + s.h / 2 + 0.004), 0.004, 0.0011, '#8f9596');
  // Soft keys on both sides of the screen
  ([[0.034, ['F1', 'F2', 'F3', 'F4']], [w - 0.034, ['F5', 'F6', 'F7', 'F8']]] as const).forEach(([x, names]) => {
    p.shape(p.box(x - 0.021, 0.024, x + 0.021, 0.19), 0.003, '#24292b');
    p.line(p.box(x - 0.021, 0.024, x + 0.021, 0.19), 0.003, 0.001, '#9aa09f');
    names.forEach((t, i) => {
      const y = 0.17 - i * 0.042;
      p.line(p.box(x - 0.015, y - 0.0095, x + 0.015, y + 0.0095), 0.002, 0.0012, LIME);
      p.text(t, x, y, 0.0115);
    });
  });
  for (const q of [[0.01, 0.01], [w - 0.01, 0.01], [0.014, 0.202], [w - 0.014, 0.202]]) p.screw(q[0], q[1]);
}

function drawPlateRight(c: Ctx): void {
  const p = pen(c, REGIONS.plateRight);
  const { w, h } = PLATE;
  const all = p.box(0, 0, w, h);
  p.fill(DESK_INK);
  p.shape(all, 0.014, BLACK);
  wear(p, 11, 60, all);
  p.line(p.box(0.001, 0.001, w - 0.001, h - 0.001), 0.013, 0.0014, 'rgba(255,255,255,0.14)');
  // One outline holds the three gauges, and steps round the buttons
  p.line([[0.01, 0.01], [0.118, 0.01], [0.118, 0.158], [0.226, 0.158], [0.226, h - 0.01], [0.01, h - 0.01]], 0.011, 0.0022, LIME);
  p.text('PRESSURE GAUGES', 0.118, h - 0.011, 0.0095, LETTER, { on: BLACK });
  gauge(p, RIGHT.reservoir, 10, 'MR');
  gauge(p, RIGHT.cylinder, 5, 'BC');
  gauge(p, RIGHT.pipe, 10, 'BP');
  p.text('MAIN RESERVOIR', RIGHT.reservoir[0], RIGHT.reservoir[1] - 0.0465, 0.0078);
  p.text('BRAKE CYLINDER', 0.172, 0.158, 0.0076, LETTER, { on: BLACK });
  p.text('BRAKE PIPE', 0.064, 0.011, 0.0092, LETTER, { on: BLACK });
  const named: Array<[At, string[]]> = [
    [RIGHT.cylinderLamp, ['BC']],
    [RIGHT.backup, ['BACKUP', 'BRAKE']],
    [RIGHT.bypass, ['BRAKE', 'BYPASS']],
    [RIGHT.emergency, ['EMERGENCY', 'BRAKE']],
    [RIGHT.loop, ['DOOR LOOP', 'BYPASS']],
    [RIGHT.deadman, ['DEADMAN']],
    [RIGHT.rescue, ['RESCUE', 'MODE']],
    [RIGHT.reset, ['RESET']],
  ];
  for (const [at, lines] of named) {
    p.shade(at[0], at[1], 0.0245, 0.75);
    caption(p, at, 0.0248, lines, 0.0096);
  }
  for (const q of [[w - 0.01, 0.01], [w - 0.01, h - 0.01]]) p.screw(q[0], q[1]);
}

/** Dark line where the worktop runs in under the sloping panel. */
const CREASE: Array<[number, string]> = [[0, 'rgba(20,16,10,0)'], [0.6, 'rgba(20,16,10,0.16)'], [1, 'rgba(20,16,10,0.62)']];
const CREASE_R: [number, number] = [0.272, 0.327];

function drawMiddle(c: Ctx): void {
  const p = pen(c, REGIONS.middle);
  p.fill(DESK_INK);
  const g = c.createLinearGradient(0, p.Y(CREASE_R[0]), 0, p.Y(CREASE_R[1]));
  for (const [k, color] of CREASE) g.addColorStop(k, color);
  c.fillStyle = g;
  c.fillRect(p.region.x - 3, p.region.y - 3, p.region.w + 6, p.Y(CREASE_R[0]) - p.region.y + 3);

  // Brake valve
  const [jx, jy] = TOP.stick;
  const stick = p.box(-0.494, 0.147, -0.346, 0.313);
  p.plate(stick, 0.006, BLACK);
  wear(p, 21, 26, stick);
  p.line(p.box(-0.483, 0.16, -0.357, 0.3), 0.009, 0.0024, LIME);
  p.text('BACKUP BRAKE VALVE', jx, 0.161, 0.0084, LETTER, { on: BLACK });
  p.shade(jx, jy, 0.034, 0.8);
  p.disc(jx, jy, 0.0205, '#c58a2a');
  p.disc(jx, jy, 0.0165, '#3a2408');
  for (const q of [[-0.488, 0.153], [-0.352, 0.153], [-0.488, 0.307], [-0.352, 0.307]]) p.screw(q[0], q[1], 0.0026);

  // Buttons, and the foot of the microphone
  const plate = p.box(-0.333, 0.143, -0.121, 0.319);
  p.plate(plate, 0.006, BLACK);
  wear(p, 22, 30, plate);
  const [c0, c1, c2] = TOP.columns;
  const [r0, r1, r2] = TOP.rows;
  const cell = (x: number, y: number) => p.line(p.box(x - 0.029, y - 0.024, x + 0.029, y + 0.024), 0.007, 0.0017, LIME);
  for (const [x, y] of [[c1, r0], [c2, r0], [c0, r1], [c1, r1], [c2, r1], [c2, r2]]) cell(x, y);
  for (const [x, y] of [[c2, r0], [c0, r1], [c2, r1], [c2, r2]]) {
    p.shape(p.box(x - 0.021, y - 0.0165, x + 0.021, y + 0.0165), 0.003, '#0b0c0d');
    p.line(p.box(x - 0.021, y - 0.0165, x + 0.021, y + 0.0165), 0.003, 0.0008, '#3c4041');
  }
  p.line(p.box(c0 - 0.029, r2 - 0.022, c1 + 0.029, r2 + 0.024), 0.008, 0.0019, LIME);
  p.text('ATO', (c0 + c1) / 2, r2 + 0.024, 0.0092, LETTER, { on: BLACK });
  p.text('START', c0, r2 - 0.0222, 0.0088, LETTER, { on: BLACK });
  p.text('OFF', c1, r2 - 0.0222, 0.0088, LETTER, { on: BLACK });
  p.text('PA', c1, r0 - 0.0222, 0.0088, LETTER, { on: BLACK });
  p.text('HORN', c1, r1 - 0.0222, 0.0088, LETTER, { on: BLACK });
  p.shade(...TOP.mic, 0.03, 0.8);
  for (const [x, y] of [[c1, r0], [c1, r1], [c0, r2], [c1, r2]]) p.shade(x, y, 0.021, 0.75);

  // Controller plate: satin grey metal, its right end cut at a slant
  const steel: At[] = [[-0.083, 0.145], [0.452, 0.145], [0.424, 0.285], [0.33, 0.315], [-0.083, 0.315]];
  p.plate(steel, 0.007, '#4b4c4b');
  c.save();
  p.shape(steel, 0.007, 'rgba(0,0,0,0)');
  c.clip();
  const sheen = c.createLinearGradient(p.X(-0.083), p.Y(0.315), p.X(0.45), p.Y(0.145));
  sheen.addColorStop(0, 'rgba(0,0,0,0.22)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.1)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.1)');
  c.fillStyle = sheen;
  c.fillRect(p.X(-0.09), p.Y(0.32), p.S(0.56), p.S(0.18));
  const rnd = seededRandom(5);
  for (let i = 0; i < 260; i++) {
    c.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.035)';
    c.fillRect(p.X(-0.09 + rnd() * 0.5), p.Y(0.145 + rnd() * 0.17), p.S(0.02 + rnd() * 0.08), 1);
  }
  c.restore();
  const [lx, ly] = TOP.lever;
  p.shade(lx, ly, 0.06, 0.3);
  p.shape(p.box(lx - 0.013, ly + slotY(-4) - 0.01, lx + 0.013, ly + slotY(3) + 0.004), 0.005, '#0a0b0b');
  p.line(p.box(lx - 0.013, ly + slotY(-4) - 0.01, lx + 0.013, ly + slotY(3) + 0.004), 0.005, 0.0012, 'rgba(0,0,0,0.55)');
  for (const n of NOTCHES) {
    const y = ly + slotY(n);
    const ink = n === -4 ? '#ffb0a0' : n === 0 ? '#ffffff' : '#fff45c';
    p.line([[lx - 0.036, y], [lx - 0.019, y]], 0, 0.0014, ink, false);
    p.text(n === 0 ? 'N' : n === -4 ? 'EB' : n > 0 ? `P${n}` : `B${-n}`, lx - 0.041, y, 0.0135, ink, { align: 'right', weight: 800 });
  }
  p.text('TRACTION', lx - 0.115, ly + slotY(2), 0.0115, '#fff45c');
  p.text('BRAKE', lx - 0.115, ly + slotY(-2), 0.0115, '#fff45c');
  const [dx, dy] = TOP.direction;
  p.shade(dx, dy, 0.03, 0.55);
  p.text('FWD', dx + 0.049, dy + 0.023, 0.0108, '#fff45c');
  p.text('REV', dx - 0.043, dy + 0.023, 0.0108, '#fff45c');
  p.text('DIRECTION', dx, dy - 0.036, 0.0105, '#fff45c');
  p.shade(...TOP.key, 0.025, 0.55);
  p.text('KEY', TOP.key[0] + 0.036, TOP.key[1], 0.0105, '#fff45c');
  for (const q of [[-0.074, 0.154], [-0.074, 0.306], [0.439, 0.154], [0.413, 0.281]]) p.screw(q[0], q[1], 0.0026);
}

function drawWing(c: Ctx, s: 1 | -1): void {
  const p = pen(c, s < 0 ? REGIONS.wingLeft : REGIONS.wingRight);
  // Everything is given for the left end
  const on = (q: At): At => [-s * q[0], q[1]];
  p.fill(DESK_INK);
  // The crease follows the arc near the middle of the desk, then runs straight
  const inner = s < 0 ? p.X(0) : p.region.x - 3;
  const outer = s < 0 ? p.region.x - 3 : p.X(0);
  c.save();
  c.beginPath();
  c.rect(inner, p.region.y - 3, (s < 0 ? p.region.x + p.region.w + 3 : p.X(0)) - inner, p.region.h + 6);
  c.clip();
  const ring = c.createRadialGradient(p.X(0), p.Y(0), p.S(CREASE_R[0]), p.X(0), p.Y(0), p.S(CREASE_R[1]));
  const bar = c.createLinearGradient(0, p.Y(CREASE_R[0]), 0, p.Y(CREASE_R[1]));
  for (const [k, color] of CREASE) {
    ring.addColorStop(k, color);
    bar.addColorStop(k, color);
  }
  c.fillStyle = ring;
  c.fillRect(p.region.x - 3, p.region.y - 3, p.region.w + 6, p.region.h + 6);
  c.restore();
  c.fillStyle = bar;
  c.fillRect(outer, p.region.y - 3, s < 0 ? inner - outer : p.region.x + p.region.w + 3 - outer, p.Y(CREASE_R[0]) - p.region.y + 3);

  const outline = WING.outline.map(on);
  p.plate(outline, 0.007, BLACK);
  wear(p, 31 + s, 34, p.box(-s * -0.18 - 0.05, 0.155, -s * -0.05 + 0.05, 0.19));
  const inset: At[] = [[-0.181, 0.158], [0.197, 0.158], [0.197, 0.194], [0.099, 0.194], [0.107, 0.286], [0.063, 0.294], [-0.181, 0.191]];
  p.line(inset.map(on), 0.006, 0.0022, LIME);
  p.line([on([0.128, 0.194]), on([0.06, 0.194]), on([0.06, 0.158])], 0.005, 0.0022, LIME, false);
  p.line([on([-0.09, 0.2]), on([0.098, 0.2])], 0, 0.0018, LIME, false);
  p.line([on([0.02, 0.248]), on([0.1, 0.248])], 0, 0.0018, LIME, false);
  for (const q of [WING.close, WING.open, WING.far, WING.lamp, WING.turn]) p.shade(...on(q), 0.021, 0.75);
  for (const q of [WING.emergency, WING.knob, WING.end]) p.shade(...on(q), 0.031, 0.8);
  const t = (q: At, text: string, size = 0.0085) => p.text(text, on(q)[0], q[1], size, LETTER, { on: BLACK });
  t([0.1265, 0.196], s < 0 ? 'DOORS L' : 'DOORS R', 0.0074);
  t([0.093, 0.158], 'CLOSE');
  t([0.163, 0.158], 'OPEN');
  t([0.026, 0.158], 'EMERGENCY');
  if (s < 0) {
    t([-0.045, 0.158], 'DEADMAN');
    t([-0.02, 0.2], 'UNCOUPLING');
  } else t([0.036, 0.262], 'LAMP TEST');
  for (const q of [[0.2, 0.154], [-0.185, 0.154]] as At[]) p.screw(...on(q), 0.0024);
}

function drawKeys(c: Ctx): void {
  const p = pen(c, REGIONS.keys);
  const { w, h } = SIDE_SCREEN;
  p.fill('#1b1d1f');
  p.line(p.box(0.003, 0.003, w - 0.003, h - 0.003), 0.008, 0.0015, 'rgba(255,255,255,0.1)');
  const key = (x: number, y: number) => {
    p.shape(p.box(x - 0.0075, y - 0.0075, x + 0.0075, y + 0.0075), 0.0015, '#0c0d0e');
    p.line(p.box(x - 0.0075, y - 0.0075, x + 0.0075, y + 0.0075), 0.0015, 0.0011, '#c9cdcc');
  };
  for (let i = 0; i < 9; i++) {
    key(0.054 + i * 0.024, 0.02);
    key(0.054 + i * 0.024, h - 0.02);
  }
  for (let i = 0; i < 6; i++) {
    key(0.02, 0.055 + i * 0.025);
    key(w - 0.02, 0.055 + i * 0.025);
  }
}

function drawBreakers(c: Ctx): void {
  const p = pen(c, REGIONS.breakers);
  p.fill('#d4d3cc');
  for (let r = 0; r < 5; r++) {
    const y = 0.86 - r * 0.185;
    p.shape(p.box(0.045, y - 0.05, 0.755, y + 0.05), 0, '#3a3c3c');
    for (let i = 0; i < 11; i++) {
      const x = 0.085 + i * 0.063;
      p.shape(p.box(x - 0.027, y - 0.042, x + 0.027, y + 0.042), 0, '#e9e8e2');
      p.shape(p.box(x - 0.011, y - 0.006, x + 0.011, y + 0.03), 0, (r * 11 + i) % 13 === 5 ? '#b8442e' : '#202324');
      p.text(`F${r * 11 + i + 1}`, x, y - 0.066, 0.025, '#4d5352');
    }
  }
}

function drawName(c: Ctx): void {
  const p = pen(c, REGIONS.name);
  p.fill('#1b1d1f');
  p.shape(p.box(0.016, 0.009, 0.064, 0.0185), 0.001, '#c9ccca');
  p.text('ALSTOM', 0.04, 0.0137, 0.0074, '#1d2a30', { weight: 800 });
  for (const [x, color] of [[0.016, '#ffb21e'], [0.04, '#e8ece9'], [0.064, '#8b9090']] as const) p.disc(x, 0.0042, 0.0015, color);
}

export function cabPrintTexture(): THREE.CanvasTexture {
  const k = FOR_4K * screenSharpness();
  return canvasTexture(Math.round(SHEET.w * k), Math.round(SHEET.h * k), (c) => {
    c.scale(k, k);
    drawMiddle(c);
    drawWing(c, -1);
    drawWing(c, 1);
    drawPlateLeft(c);
    drawPlateRight(c);
    drawKeys(c);
    drawBreakers(c);
    drawName(c);
  });
}
