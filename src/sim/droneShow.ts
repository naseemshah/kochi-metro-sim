// SPDX-License-Identifier: GPL-3.0-or-later
//
// A fleet of drones with a lamp each, which draws pictures in the sky for Diwali Sky. Nothing here
// draws on the screen: this says where each drone is and what colour it shows.
import { seededRandom } from '../world/geoKit';

export const DRONES = 300;
export type DroneFigure = 'lantern' | 'lotus' | 'train' | 'boat' | 'diya' | 'rangoli' | 'peacock' | 'greeting';

/** Seconds to climb into the first picture, from one picture to the next, to show one, and to go home. */
export const RISE_SEC = 5;
export const MORPH_SEC = 3.2;
export const HOLD_SEC = 6.8;
export const LEAVE_SEC = 4.5;

type V3 = readonly [number, number, number];

/** A picture is drawn with lines; drones are shared out among them by weight. */
interface Line {
  /** From 0 at one end of the line to 1 at the other. The picture is about 2 wide; +z is towards the viewer. */
  at: (f: number) => V3;
  colour: V3 | ((f: number) => V3);
  weight: number;
  /** How much this part moves in the picture's own way: a flame that flickers, oars that row. */
  move?: number;
}

export interface Figure {
  /** For each drone x, y, z and how much it moves. */
  points: Float32Array;
  colours: Float32Array;
  /** Radians a second about the upright axis, or in the plane of the picture. */
  turn: number;
  roll: number;
  moves: 'flame' | 'oars' | null;
}

const AMBER: V3 = [1, 0.5, 0.1];
const GOLD: V3 = [1, 0.74, 0.26];
const CREAM: V3 = [1, 0.92, 0.7];
const PINK: V3 = [1, 0.25, 0.55];
const ROSE: V3 = [1, 0.62, 0.78];
const GREEN: V3 = [0.2, 1, 0.4];
const TEAL: V3 = [0.08, 0.85, 0.85];
const BLUE: V3 = [0.2, 0.42, 1];
const VIOLET: V3 = [0.68, 0.32, 1];
const RED: V3 = [1, 0.18, 0.12];

const TAU = Math.PI * 2;
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const smooth = (x: number): number => {
  const k = Math.max(0, Math.min(1, x));
  return k * k * (3 - 2 * k);
};
/** Along a row of corners, evenly by length. */
function path(corners: readonly V3[]): (f: number) => V3 {
  const ends = [0];
  for (let i = 1; i < corners.length; i++) ends.push(ends[i - 1] + Math.hypot(...corners[i].map((c, k) => c - corners[i - 1][k])));
  const all = ends[ends.length - 1];
  return (f) => {
    const d = Math.max(0, Math.min(1, f)) * all;
    let i = 1;
    while (i < ends.length - 1 && ends[i] < d) i++;
    return mix(corners[i - 1], corners[i], (d - ends[i - 1]) / (ends[i] - ends[i - 1] || 1));
  };
}

/** A petal or a flame: round below and pointed above, `lean` from upright. */
const drop = (x: number, y: number, long: number, wide: number, lean = 0, z = 0): ((f: number) => V3) => (f) => {
  const a = f * TAU;
  const up = (1 - Math.cos(a)) / 2;
  const side = Math.sin(a) * wide * Math.sin(Math.PI * Math.min(1, up * 0.92 + 0.08)) ** 0.8;
  const [c, s] = [Math.cos(lean), Math.sin(lean)];
  return [x + side * c + up * long * s, y - side * s + up * long * c, z];
};

function lantern(): Line[] {
  // A star of paper with a light in it, as hung over doors, and its tassels
  const lines: Line[] = [];
  const star = Array.from({ length: 11 }, (_, i): V3 => {
    const a = (i / 10) * TAU + Math.PI / 2;
    const r = i % 2 ? 0.3 : 0.74;
    return [Math.cos(a) * r, 0.24 + Math.sin(a) * r, 0];
  });
  lines.push({ at: path(star), colour: (f) => mix(AMBER, RED, Math.abs(((f * 5) % 1) - 0.5) * 2), weight: 5 });
  // Folds from the points and the corners towards the middle, which stands out in front
  for (let i = 0; i < 10; i++) lines.push({ at: path([mix(star[i], [0, 0.24, 0.3], 0.16), mix(star[i], [0, 0.24, 0.3], i % 2 ? 0.55 : 0.8)]), colour: (f) => mix(PINK, GOLD, f), weight: i % 2 ? 0.2 : 0.75 });
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.17;
    lines.push({ at: path([[x, -0.42 + Math.abs(i) * 0.05, 0], [x * 1.15, -0.96 + Math.abs(i) * 0.1, 0]]), colour: (f) => (Math.floor(f * 9) % 3 ? GOLD : PINK), weight: 0.7 });
  }
  return lines;
}

function lotus(): Line[] {
  const lines: Line[] = [];
  const petals = (n: number, spread: number, long: number, wide: number, z: number, from: V3, to: V3): void => {
    for (let i = 0; i < n; i++) {
      const lean = ((i / (n - 1)) * 2 - 1) * spread;
      lines.push({ at: drop(0, -0.42, long * (1 - Math.abs(lean) * 0.08), wide, lean, z), colour: (f) => mix(from, to, (1 - Math.cos(f * TAU)) / 2), weight: long });
    }
  };
  petals(6, 1.22, 1.02, 0.2, -0.12, VIOLET, PINK);
  petals(5, 0.78, 0.86, 0.2, 0.12, PINK, ROSE);
  lines.push({ at: drop(0, -0.4, 0.4, 0.13, 0, 0.2), colour: GOLD, weight: 0.5 });
  for (const w of [0.95, 0.66]) lines.push({ at: (f) => [(f * 2 - 1) * w, -0.5 - (1 - (f * 2 - 1) ** 2) * 0.14 * w, 0.1], colour: (f) => mix(TEAL, GREEN, f), weight: 0.75 * w });
  return lines;
}

function train(): Line[] {
  // The metro itself on its viaduct, nose to the left, the way the player goes
  const lines: Line[] = [
    { at: path([[1, 0.02, 0], [-0.72, 0.02, 0], [-0.94, 0.08, 0], [-0.98, 0.17, 0], [-0.8, 0.42, 0], [1, 0.42, 0]]), colour: TEAL, weight: 4.2 },
    { at: path([[1, 0.1, 0], [-0.9, 0.1, 0]]), colour: (f) => mix(TEAL, BLUE, f), weight: 1.7 },
    { at: path([[-0.93, 0.2, 0], [-0.79, 0.37, 0]]), colour: CREAM, weight: 0.3 },
    { at: path([[-1, 0.1, 0.02], [-1.02, 0.07, 0.02]]), colour: [1, 1, 1], weight: 0.12 },
    { at: path([[-1.08, -0.08, 0], [1.08, -0.08, 0]]), colour: VIOLET, weight: 1.7 },
    { at: path([[-1.08, -0.17, 0], [1.08, -0.17, 0]]), colour: VIOLET, weight: 1.7 },
  ];
  for (const x of [-0.13, 0.44]) lines.push({ at: path([[x, 0.05, 0], [x, 0.4, 0]]), colour: TEAL, weight: 0.35 });
  for (const x of [-0.66, -0.47, -0.28, 0.01, 0.17, 0.32, 0.56, 0.72, 0.88]) {
    lines.push({ at: path([[x - 0.055, 0.2, 0], [x + 0.055, 0.2, 0], [x + 0.055, 0.33, 0], [x - 0.055, 0.33, 0], [x - 0.055, 0.2, 0]]), colour: GOLD, weight: 0.5 });
  }
  for (const x of [-0.7, 0, 0.7]) {
    for (const side of [-0.045, 0.045]) lines.push({ at: path([[x + side, -0.2, 0], [x + side, -0.7, 0]]), colour: (f) => mix(VIOLET, BLUE, f), weight: 0.5 });
  }
  return lines;
}

function boat(): Line[] {
  // A snake boat: a long low hull, a high stern, and a row of oars
  const keel = (x: number): number => -0.2 + 0.1 * x * x + (x > 0.55 ? (x - 0.55) ** 2 * 3.4 : 0);
  const lines: Line[] = [
    { at: (f) => [f * 2 - 1, keel(f * 2 - 1), 0], colour: (f) => mix(AMBER, GOLD, f), weight: 3.2 },
    { at: (f) => [f * 1.86 - 0.96, keel(f * 1.86 - 0.96) + 0.1, 0], colour: AMBER, weight: 2.6 },
    { at: (f) => [1.0 + 0.05 * Math.sin(f * 3), keel(1) + f * 0.2, 0], colour: RED, weight: 0.4 },
  ];
  for (let i = 0; i < 13; i++) {
    const x = -0.78 + i * 0.108;
    const y = keel(x) + 0.15;
    // The rower, head and body, and his oar
    lines.push({ at: path([[x, y, 0], [x, y + 0.15, 0]]), colour: (f) => (f > 0.8 ? CREAM : ROSE), weight: 0.3 });
    lines.push({ at: path([[x - 0.02, y + 0.04, 0.05], [x - 0.13, y - 0.38, 0.05]]), colour: (f) => mix(CREAM, TEAL, f), weight: 0.42, move: 1 });
  }
  for (const [y, w, c] of [[-0.62, 1.05, TEAL], [-0.76, 0.8, BLUE]] as const) {
    lines.push({ at: (f) => [(f * 2 - 1) * w, y + Math.sin(f * w * 26) * 0.03, 0], colour: c, weight: 1.6 * w });
  }
  return lines;
}

function diya(): Line[] {
  const bowl = (w: number, h: number, y: number) => (f: number): V3 => {
    const a = Math.PI * (1 + f);
    return [Math.cos(a) * w, y + Math.sin(a) * h, 0];
  };
  const rim = (f: number): V3 => [Math.cos(f * TAU) * 0.94, -0.1 + Math.sin(f * TAU) * 0.1, Math.sin(f * TAU) * -0.3];
  return [
    { at: bowl(0.94, 0.66, -0.12), colour: (f) => mix(AMBER, RED, Math.sin(f * Math.PI) * 0.7), weight: 2.6 },
    { at: rim, colour: GOLD, weight: 2.6 },
    { at: (f) => [(f * 2 - 1) * 0.76, -0.33 - Math.sin(f * Math.PI) * 0.1 + Math.sin(f * 44) * 0.035, 0.1], colour: (f) => (Math.floor(f * 24) % 3 ? PINK : CREAM), weight: 1.7 },
    { at: bowl(0.5, 0.36, -0.28), colour: AMBER, weight: 1.1 },
    { at: path([[-0.26, -0.79, 0], [0.26, -0.79, 0]]), colour: GOLD, weight: 0.45 },
    { at: drop(0, -0.02, 0.98, 0.27), colour: (f) => mix(AMBER, RED, (1 - Math.cos(f * TAU)) / 2.6), weight: 2.2, move: 1 },
    { at: drop(0, 0.03, 0.68, 0.17), colour: GOLD, weight: 1.4, move: 0.8 },
    { at: drop(0, 0.08, 0.36, 0.08), colour: CREAM, weight: 0.8, move: 0.6 },
  ];
}

function rangoli(): Line[] {
  const ring = (r: (a: number) => number): ((f: number) => V3) => (f) => [Math.cos(f * TAU) * r(f * TAU), Math.sin(f * TAU) * r(f * TAU), 0];
  const lines: Line[] = [
    { at: ring(() => 0.13), colour: CREAM, weight: 0.8 },
    { at: ring((a) => 0.3 + 0.07 * Math.cos(a * 8)), colour: GOLD, weight: 2 },
    { at: ring((a) => 0.95 + 0.05 * Math.cos(a * 16)), colour: (f) => (Math.floor(f * 32) % 2 ? TEAL : BLUE), weight: 5 },
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    lines.push({ at: drop(Math.sin(a) * 0.38, Math.cos(a) * 0.38, 0.42, 0.15, a), colour: (f) => mix(i % 2 ? PINK : VIOLET, i % 2 ? AMBER : ROSE, (1 - Math.cos(f * TAU)) / 2), weight: 1.25 });
    const b = a + TAU / 16;
    lines.push({ at: ((x, y) => (f: number): V3 => [x + Math.cos(f * TAU) * 0.055, y + Math.sin(f * TAU) * 0.055, 0])(Math.sin(b) * 0.7, Math.cos(b) * 0.7), colour: GREEN, weight: 0.45 });
  }
  return lines;
}

function peacock(): Line[] {
  const lines: Line[] = [];
  for (let i = 0; i < 11; i++) {
    const a = ((i / 10) * 2 - 1) * 1.45;
    const at = (r: number, z = -0.08): V3 => [Math.sin(a) * r, -0.52 + Math.cos(a) * r, z];
    const eye = at(1.05);
    lines.push({ at: path([at(0.34), at(0.94)]), colour: (f) => mix(TEAL, GREEN, f), weight: 0.95 });
    lines.push({ at: (f) => [eye[0] + Math.cos(f * TAU) * 0.075, eye[1] + Math.sin(f * TAU) * 0.075, -0.08], colour: GOLD, weight: 0.62 });
    lines.push({ at: () => eye, colour: BLUE, weight: 0.14 });
  }
  lines.push(
    { at: drop(0, -0.86, 0.66, 0.2, 0, 0.08), colour: (f) => mix(BLUE, TEAL, (1 - Math.cos(f * TAU)) / 2), weight: 2 },
    { at: path([[-0.035, -0.24, 0.1], [-0.045, 0.02, 0.1], [0, 0.1, 0.1], [0.05, 0.02, 0.1], [0.035, -0.24, 0.1]]), colour: BLUE, weight: 1 },
    { at: path([[-0.07, 0.24, 0.1], [0, 0.13, 0.1], [0.07, 0.24, 0.1]]), colour: GOLD, weight: 0.35 },
  );
  return lines;
}

/** Letters five dots wide and seven high, one number a row. */
const LETTERS: Record<string, readonly number[]> = {
  H: [17, 17, 17, 31, 17, 17, 17], A: [14, 17, 17, 31, 17, 17, 17], P: [30, 17, 17, 30, 16, 16, 16], Y: [17, 17, 10, 4, 4, 4, 4],
  D: [30, 17, 17, 17, 17, 17, 30], I: [14, 4, 4, 4, 4, 4, 14], W: [17, 17, 17, 21, 21, 27, 17], L: [16, 16, 16, 16, 16, 16, 31],
};

function greeting(): { dots: V3[]; colours: V3[]; rest: Line[] } {
  const dots: V3[] = [];
  const colours: V3[] = [];
  const step = 0.049;
  for (const [word, y0, from, to] of [['HAPPY', 0.42, GOLD, AMBER], ['DIWALI', -0.06, ROSE, PINK]] as const) {
    const wide = word.length * 6 - 1;
    [...word].forEach((c, n) => LETTERS[c].forEach((row, r) => {
      for (let b = 0; b < 5; b++) {
        if (!(row & (16 >> b))) continue;
        dots.push([(n * 6 + b - (wide - 1) / 2) * step, y0 - r * step, 0]);
        colours.push(mix(from, to, r / 6));
      }
    }));
  }
  const rest: Line[] = [{
    at: (f) => [Math.cos(f * TAU) * (1.12 + 0.035 * Math.cos(f * TAU * 18)), 0.02 + Math.sin(f * TAU) * (0.68 + 0.035 * Math.cos(f * TAU * 18)), 0],
    colour: (f) => [GREEN, GOLD, TEAL, VIOLET][Math.floor(f * 36) % 4], weight: 1,
  }];
  return { dots, colours, rest };
}

/** Shares the drones out: every line gets at least one, and none is left over. */
function draw(lines: readonly Line[], drones: number): Array<{ p: V3; c: V3; move: number }> {
  const all = lines.reduce((n, l) => n + l.weight, 0);
  const share = lines.map((l) => Math.max(1, Math.floor((l.weight / all) * drones)));
  for (let left = drones - share.reduce((n, k) => n + k, 0), i = 0; left !== 0; i = (i + 1) % share.length) {
    if (left > 0) { share[i]++; left--; } else if (share[i] > 1) { share[i]--; left++; }
  }
  return lines.flatMap((l, k) => {
    const [a, b] = [l.at(0), l.at(1)];
    const closed = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;
    return Array.from({ length: share[k] }, (_, i) => {
      const f = share[k] === 1 ? 0.5 : i / (closed ? share[k] : share[k] - 1);
      return { p: l.at(f), c: typeof l.colour === 'function' ? l.colour(f) : l.colour, move: l.move ?? 0 };
    });
  });
}

const DRAWN: Record<Exclude<DroneFigure, 'greeting'>, () => Line[]> = { lantern, lotus, train, boat, diya, rangoli, peacock };
const made = new Map<DroneFigure, Figure>();

export function droneFigure(id: DroneFigure): Figure {
  const had = made.get(id);
  if (had) return had;
  let all: Array<{ p: V3; c: V3; move: number }>;
  if (id === 'greeting') {
    const g = greeting();
    all = [...g.dots.map((p, i) => ({ p, c: g.colours[i], move: 0 })), ...draw(g.rest, DRONES - g.dots.length)];
  } else all = draw(DRAWN[id](), DRONES);
  // In the same order across every picture, so that few drones cross on the way to the next
  all.sort((a, b) => a.p[0] + a.p[1] * 0.35 - (b.p[0] + b.p[1] * 0.35));
  const figure: Figure = {
    points: new Float32Array(all.flatMap(({ p, move }) => [...p, move])),
    colours: new Float32Array(all.flatMap(({ c }) => c)),
    turn: id === 'lantern' ? 0.55 : 0,
    roll: id === 'rangoli' ? 0.2 : 0,
    moves: id === 'diya' ? 'flame' : id === 'boat' ? 'oars' : null,
  };
  made.set(id, figure);
  return figure;
}

export class DroneFleet {
  /** x, y, z for each drone, in halves of the picture's width. */
  readonly at = new Float32Array(DRONES * 3);
  readonly colour = new Float32Array(DRONES * 3);
  private figures: readonly DroneFigure[] = [];
  private startAt = 0;
  private leaveAt = Infinity;
  private readonly odd: Float32Array;

  /** `floor` is how far below the picture the drones start from. */
  constructor(private readonly floor = -1.9) {
    const r = seededRandom(20261108);
    this.odd = Float32Array.from({ length: DRONES }, () => r());
  }

  get flying(): boolean {
    return this.figures.length > 0;
  }

  begin(figures: readonly DroneFigure[], now: number): void {
    this.figures = figures;
    this.startAt = now;
    this.leaveAt = Infinity;
  }

  /** They put out their lamps and go down. */
  leave(now: number): void {
    if (this.flying && this.leaveAt === Infinity) this.leaveAt = now;
  }

  clear(): void {
    this.figures = [];
  }

  /** The picture shown at a time, and the one they came from: null is the ground. */
  scene(now: number): { from: DroneFigure | null; to: DroneFigure; k: number } {
    const t = now - this.startAt;
    if (t < RISE_SEC + HOLD_SEC || this.figures.length < 2) return { from: null, to: this.figures[0], k: t / RISE_SEC };
    const later = t - RISE_SEC - HOLD_SEC;
    const n = Math.min(this.figures.length - 2, Math.floor(later / (MORPH_SEC + HOLD_SEC)));
    // The last picture stays until they are told to leave
    return { from: this.figures[n], to: this.figures[n + 1], k: (later - n * (MORPH_SEC + HOLD_SEC)) / MORPH_SEC };
  }

  update(now: number): void {
    if (!this.flying) return;
    const gone = (now - this.leaveAt) / LEAVE_SEC;
    if (gone >= 1) return this.clear();
    const { from, to, k } = this.scene(now);
    const a = from ? droneFigure(from) : null;
    const b = droneFigure(to);
    const p: [number, number, number] = [0, 0, 0];
    const q: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < DRONES; i++) {
      const odd = this.odd[i];
      // Not all at once: each sets off a little after another
      const own = smooth(k * 1.4 - odd * 0.4);
      this.pose(b, i, now, q);
      if (a) this.pose(a, i, now, p);
      else {
        // Rows on the ground, first to rise from the middle
        p[0] = ((i % 25) / 24 - 0.5) * 1.5;
        p[1] = this.floor;
        p[2] = (Math.floor(i / 25) / 11 - 0.5) * 0.8;
      }
      const swing = Math.sin(own * Math.PI) * (a ? 0.32 : 0.12) * (odd - 0.5);
      const down = gone > 0 ? smooth(gone * 1.3 - odd * 0.3) : 0;
      this.at[i * 3] = p[0] + (q[0] - p[0]) * own + swing * 0.5 + Math.sin(now * 1.3 + odd * 40) * 0.0035;
      this.at[i * 3 + 1] = p[1] + (q[1] - p[1]) * own + swing + Math.cos(now * 1.1 + odd * 31) * 0.0035 - down * 0.7;
      this.at[i * 3 + 2] = p[2] + (q[2] - p[2]) * own + swing * 2;
      const lit = (a ? 1 - 0.45 * Math.sin(own * Math.PI) : smooth(k * 1.6 - odd * 0.3)) * (1 - down);
      for (let c = 0; c < 3; c++) {
        const was = a ? a.colours[i * 3 + c] : 0.8;
        this.colour[i * 3 + c] = (was + (b.colours[i * 3 + c] - was) * own) * lit;
      }
    }
  }

  private pose(f: Figure, i: number, now: number, out: [number, number, number]): void {
    let x = f.points[i * 4];
    let y = f.points[i * 4 + 1];
    let z = f.points[i * 4 + 2];
    const move = f.points[i * 4 + 3];
    if (move && f.moves === 'flame') {
      const high = Math.max(0, y);
      x += (Math.sin(now * 3.1 + high * 3.5) + 0.5 * Math.sin(now * 5.3 + high * 6)) * 0.07 * high * move;
      y += Math.sin(now * 4.1) * 0.035 * high * move;
    } else if (move) x += Math.sin(now * 3.4) * Math.max(0, -y) * 0.24;
    if (f.turn) {
      // Swings to and fro, and is never seen edge on
      const a = Math.sin(now * f.turn) * 0.75;
      [x, z] = [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)];
    }
    if (f.roll) {
      const a = now * f.roll;
      [x, y] = [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
    }
    out[0] = x;
    out[1] = y;
    out[2] = z;
  }
}
