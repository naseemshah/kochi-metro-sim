// SPDX-License-Identifier: GPL-3.0-or-later
//
// Ways up and down in a station: stairs, escalators and lifts. Each builder works in a frame whose origin
// is the edge of the upper floor: +Y is up and +Z is the way down, so a flight ends at (run, -rise).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBatch, at, canvasTexture } from './geoKit';

/** Strip of the platform that the wells and the lift take up, in metres back from the edge. */
export const WELL_M = { from: 2.65, to: 4.27 } as const;
/** Slope of every escalator. */
export const PITCH = Math.tan(Math.PI / 6);
/** Half the length of a lift shaft along the platform. */
export const LIFT_HALF_M = 0.95;
/** Clear height kept over a flight. */
const HEADROOM_M = 2.4;
/** Level steps at either end of an escalator. */
const FLAT_M = 0.4;
/** From a column to the first step, and from the end of a well to the next column. */
const HEAD_M = 0.9;
const TAIL_M = 0.5;

export type Range = readonly [number, number];
type Side = 1 | -1;

export interface FlightPlan {
  kind: 'stairs' | 'escalators';
  /** Which way along the line it leads away from the lift. */
  dir: Side;
  /** Chainage where people step on, at platform level. */
  startS: number;
  /** Where people cannot stand: over the opening, or under the low end of a flight that goes up. */
  taken: Range;
}

export interface PlatformAccess {
  liftS: number;
  lift: Range;
  flights: FlightPlan[];
  /** Everything together, kept free of benches, plants and boards. */
  all: Range;
}

const range = (a: number, b: number): Range => (a < b ? [a, b] : [b, a]);
export const within = (s: number, r: Range, pad = 0): boolean => s > r[0] - pad && s < r[1] + pad;

/**
 * The lift stands in the bay in the middle of a platform, with the stairs leading away from it on one side
 * and the escalators on the other. In an elevated station every opening fits between two columns.
 */
export function platformAccess(from: number, to: number, bays: number, side: Side, under: boolean): PlatformAccess {
  const bay = (to - from) / bays;
  const liftS = from + bay * (Math.floor((bays - 1) / 2) + 0.5);
  const flights = ([['stairs', side], ['escalators', -side as Side]] as const).map(([kind, dir]): FlightPlan => {
    const startS = liftS + dir * (bay / 2 + HEAD_M);
    // Going up, there is room to stand below once the flight is overhead
    const length = under ? (HEADROOM_M + 0.6) / PITCH : bay - HEAD_M - TAIL_M;
    return { kind, dir, startS, taken: range(startS, startS + dir * length) };
  });
  const lift = range(liftS - LIFT_HALF_M, liftS + LIFT_HALF_M);
  const ends = [...lift, ...flights.flatMap((f) => f.taken)];
  return { liftS, lift, flights, all: [Math.min(...ends), Math.max(...ends)] };
}

/** Cuts a length at the ends of the given ranges, so that each piece lies wholly inside or outside of every one. */
export function pieces(from: number, to: number, cuts: readonly Range[]): Range[] {
  const at = [from, to, ...cuts.flat().filter((s) => s > from && s < to)].sort((a, b) => a - b);
  return at.slice(1).map((s, i): Range => [at[i], s]).filter(([a, b]) => b - a > 1e-3);
}

// --- Moving parts ---------------------------------------------------------------------------------------

/** What drives a part: the escalators, the lift cars, or the doors that open while the cars stand at either end. */
export type Drive = 'steps' | 'car' | 'doorA' | 'doorB';
const DRIVES: readonly Drive[] = ['steps', 'car', 'doorA', 'doorB'];

const STEP_SPEED = 1.05;
const LIFT = { rest: 13, travel: 8, door: 1.4 } as const;

/** Position of the cars (0 to 1) and opening of the doors at either end, after `t` seconds. */
export function liftCycle(t: number): { car: number; doorA: number; doorB: number } {
  const half = LIFT.rest + LIFT.travel;
  const u = ((t % (2 * half)) + 2 * half) % (2 * half);
  const back = u >= half;
  const v = back ? u - half : u;
  const moved = THREE.MathUtils.smootherstep((v - LIFT.rest) / LIFT.travel, 0, 1);
  const open = THREE.MathUtils.smoothstep(Math.min(v - 0.6, LIFT.rest - 0.6 - v) / LIFT.door, 0, 1);
  return { car: back ? 1 - moved : moved, doorA: back ? 0 : open, doorB: back ? open : 0 };
}

/**
 * Parts that slide along a straight line. Every vertex carries the way its part goes, and a handful of
 * numbers shared by all stations says how far along it is, so nothing is moved one by one.
 */
export class MovingParts {
  private readonly parts = new Map<string, THREE.BufferGeometry[]>();

  /** `move` is in the frame `m`, as are the shapes that `draw` adds. */
  add(drive: Drive, m: THREE.Matrix4, move: readonly [number, number, number], draw: (b: GeoBatch) => void): void {
    const b = new GeoBatch();
    draw(b);
    const v = new THREE.Vector3(...move).applyMatrix3(new THREE.Matrix3().setFromMatrix4(m));
    for (const [key, g] of b.geometries()) {
      const n = g.attributes.position.count;
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) a.set([v.x, v.y, v.z, DRIVES.indexOf(drive)], i * 4);
      g.setAttribute('aMove', new THREE.BufferAttribute(a, 4));
      const list = this.parts.get(key);
      if (list) list.push(g);
      else this.parts.set(key, [g]);
    }
  }

  build(materials: Record<string, THREE.Material>): THREE.Mesh[] {
    return [...this.parts].map(([key, list]) => {
      const g = mergeGeometries(list);
      list.forEach((x) => x.dispose());
      g.computeBoundingSphere();
      // A lift car leaves the place it was drawn at
      g.boundingSphere!.radius += 12;
      const mesh = new THREE.Mesh(g, materials[key]);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
  }
}

export interface Drives {
  material: (base: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial;
  update: (dt: number) => void;
}

export function makeDrives(): Drives {
  const uMove = { value: [0, 0, 1, 0] };
  let t = 3;
  return {
    material: (base) => {
      const m = base.clone();
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uMove = uMove;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec4 aMove;\nuniform float uMove[4];')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += aMove.xyz * uMove[int(aMove.w + 0.5)];');
      };
      m.customProgramCacheKey = () => 'station-moving';
      return m;
    },
    update: (dt) => {
      t += dt;
      const l = liftCycle(t);
      uMove.value[0] = (t * STEP_SPEED) % 1;
      uMove.value[1] = l.car;
      uMove.value[2] = l.doorA;
      uMove.value[3] = l.doorB;
    },
  };
}

// --- Shapes ---------------------------------------------------------------------------------------------

type Pt = readonly [z: number, y: number];

/** A side view, given as [z, y], drawn out from `x0` to `x1`. */
function slab(b: GeoBatch, key: string, m: THREE.Matrix4, outline: readonly Pt[], x0: number, x1: number): void {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y))), {
    depth: x1 - x0,
    bevelEnabled: false,
  });
  const turn = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0));
  b.add(key, g, m.clone().multiply(turn.setPosition(x1, 0, 0)));
  g.dispose();
}

/** A bar through a row of points in the side view at `x`. */
function rail(b: GeoBatch, key: string, m: THREE.Matrix4, x: number, line: readonly Pt[], w: number, h = w): void {
  const p = line.map(([z, y]) => new THREE.Vector3(x, y, z).applyMatrix4(m));
  for (let i = 1; i < p.length; i++) b.beam(key, p[i - 1], p[i], w, h);
}

/** Box given by its extents rather than its middle. */
function block(b: GeoBatch, key: string, m: THREE.Matrix4, x: Range, y: Range, z: Range): void {
  b.box(key, x[1] - x[0], y[1] - y[0], z[1] - z[0], m.clone().multiply(at((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2)));
}

const heightOn = (line: readonly Pt[], z: number): number => {
  let i = 0;
  while (i < line.length - 2 && line[i + 1][0] < z) i++;
  const [a, b] = [line[i], line[i + 1]];
  return a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0] || 1);
};

export interface StairsSpec {
  x0: number;
  x1: number;
  rise: number;
  run: number;
  /** Length of a level stretch half way. */
  landing?: number;
  /** Glass under the handrails. */
  glass?: boolean;
}

/** Stone steps with dark edges, yellow at the first and the last, and a double steel rail on either side. */
export function addStairs(b: GeoBatch, m: THREE.Matrix4, { x0, x1, rise, run, landing = 0, glass }: StairsSpec): void {
  const n = Math.max(3, Math.round(rise / 0.168));
  const r = rise / n;
  const g = (run - landing) / (n - 1);
  const half = Math.floor(n / 2);
  const outline: Pt[] = [[0, 0]];
  const edges: Pt[] = [[0, 0]];
  let z = 0;
  for (let i = 1; i < n; i++) {
    outline.push([z, -i * r]);
    z += g + (i === half ? landing : 0);
    outline.push([z, -i * r]);
    edges.push([z, -i * r]);
  }
  outline.push([run, -rise]);
  // Underside, parallel to the steps
  const under = (y: number, past: number) => past + g * ((-y - 0.18) / r - 1);
  outline.push([under(-rise, landing), -rise]);
  if (landing) {
    const y = -(half * r + 0.2);
    outline.push([under(y, landing), y], [under(y, 0), y]);
  }
  outline.push([0, -(r + 0.18)]);
  slab(b, 'granite', m, outline, x0, x1);

  edges.forEach(([ez, y], i) => {
    const key = i === 0 || i === edges.length - 1 ? 'yellow' : 'black';
    block(b, key, m, [x0, x1], [y, y + 0.012], [ez - 0.06, ez]);
  });
  const line: Pt[] = landing
    ? [[-0.3, 0], [0, 0], [g * (half - 1) + g, -half * r], [g * half + landing, -half * r], [run, -rise + r], [run + 0.3, -rise + r * 0.6]]
    : [[-0.3, 0], [0, 0], [run, -rise + r], [run + 0.3, -rise + r * 0.6]];
  const lifted = (d: number) => line.map(([a, y]): Pt => [a, y + d]);
  for (const x of [x0 + 0.05, x1 - 0.05]) {
    rail(b, 'stainless', m, x, lifted(0.94), 0.05);
    rail(b, 'stainless', m, x, lifted(0.62), 0.035);
    const posts = Math.max(2, Math.round((run + 0.6) / 1.4));
    for (let k = 0; k <= posts; k++) {
      const pz = -0.28 + ((run + 0.56) * k) / posts;
      const y = heightOn(line, pz);
      block(b, 'stainless', m, [x - 0.02, x + 0.02], [y - 0.1, y + 0.94], [pz - 0.02, pz + 0.02]);
    }
    if (glass) slab(b, 'clear', m, [...lifted(0.08), ...lifted(0.88).reverse()], x - 0.008, x + 0.008);
  }
}

export interface EscalatorSpec {
  /** Middle and overall width. */
  x: number;
  width: number;
  rise: number;
  run: number;
  up: boolean;
}

/** Glass sides under a black handrail, steel skirts, and dark steps with a yellow edge that never stop. */
export function addEscalator(b: GeoBatch, moving: MovingParts, m: THREE.Matrix4, { x, width, rise, run, up }: EscalatorSpec): void {
  const h = width / 2;
  const line = (d: number, ext: number, low = d): Pt[] => [[-ext, d], [FLAT_M, d], [run - FLAT_M, low - rise], [run + ext, low - rise]];
  const band = (y0: number, y1: number, ext: number, low = y0): Pt[] => [...line(y1, ext), ...line(y0, ext, low).reverse()];
  slab(b, 'white', m, band(-0.85, -0.3, 0, -0.31), x - h, x + h);

  // The handrail comes round at both ends
  const R = 0.36;
  const EXT = 0.4;
  const round = (end: 0 | 1, k: number, r: number): Pt => {
    const a = (k / 6) * Math.PI;
    const out = Math.sin(a) * r;
    return [end ? run + EXT + out : -EXT - out, 0.54 + Math.cos(a) * r - (end ? rise : 0)];
  };
  const turn = [0, 1, 2, 3, 4, 5, 6];
  const loop = (r: number): Pt[] => [
    ...turn.map((k) => round(0, 6 - k, r)),
    ...line(0.54 + r, EXT).slice(1, 3),
    ...turn.map((k) => round(1, k, r)),
  ];
  for (const s of [-1, 1]) {
    const side = x + s * (h - 0.065);
    slab(b, 'stainless', m, band(-0.32, 0.12, 0.62), side - 0.065, side + 0.065);
    slab(b, 'clear', m, [...loop(R - 0.02), ...line(0.12, EXT).reverse()], side - 0.01, side + 0.01);
    rail(b, 'black', m, side, loop(R), 0.075, 0.05);
  }
  for (const [z0, z1, y] of [[-0.75, FLAT_M + 0.05, 0], [run - FLAT_M - 0.05, run + 0.75, -rise]]) {
    block(b, 'stainless', m, [x - h, x + h], [y - 0.01, y + 0.012], [z0, z1]);
    const comb = y === 0 ? z1 : z0;
    block(b, 'yellow', m, [x - h + 0.13, x + h - 0.13], [y, y + 0.016], [comb - 0.03, comb + 0.03]);
  }

  const n = Math.round((run - 2 * FLAT_M) / 0.4);
  const p = (run - 2 * FLAT_M) / n;
  const q = rise / n;
  // One step's length down the slope brings each to the place of the next, and then all start again
  moving.add('steps', m, up ? [0, q, -p] : [0, -q, p], (s) => {
    for (let k = 0; k <= n; k++) {
      const i = up ? k + 1 : k;
      const z1 = FLAT_M + i * p;
      const top = -i * q - 0.012;
      block(s, 'tread', m, [x - h + 0.13, x + h - 0.13], [top - q - 0.04, top], [z1 - p, z1]);
      block(s, 'yellow', m, [x - h + 0.13, x + h - 0.13], [top, top + 0.004], [z1 - 0.035, z1 + 0.002]);
    }
  });
}

export interface LiftSpec {
  /** Along the doorway (Z) and away from it (X). */
  size: readonly [number, number];
  /** The doors are on this side of the shaft, along X. */
  door: Side;
  /** Height from the lower floor to the upper one, which is level with the frame. */
  drop: number;
  /** Extent of the glazed part of the shaft. */
  glass: Range;
  /** Extent of a closed shaft of concrete, if there is one. */
  shaft?: Range;
  /** Floors whose doors can be seen. */
  floors: ReadonlyArray<'upper' | 'lower'>;
  /** Cars that set out from the lower floor pass those that set out from the upper one. */
  startsLow: boolean;
  /** A roof on the glazed part. */
  cap: boolean;
}

/** A glazed shaft on a steel frame, with a lit car that goes up and down and doors that open for it. */
export function addLift(b: GeoBatch, moving: MovingParts, m: THREE.Matrix4, spec: LiftSpec): void {
  const { size, door, drop, glass, shaft, floors, startsLow, cap } = spec;
  const [Z, X] = [size[0] / 2, size[1] / 2];
  const t = 0.05;
  for (const x of [-1, 1]) for (const z of [-1, 1]) block(b, 'steel', m, centred(x * (X - t), t), glass, centred(z * (Z - t), t));
  const storeys = Math.max(1, Math.round((glass[1] - glass[0]) / 2.9));
  for (let k = 0; k <= storeys; k++) {
    const y = glass[0] + ((glass[1] - glass[0]) * k) / storeys;
    const band: Range = k === 0 ? [y, y + 0.08] : [y - 0.1, y];
    for (const z of [-1, 1]) block(b, 'steel', m, [-X, X], band, centred(z * (Z - t), t));
    for (const x of k === 0 ? [-door] : [-1, 1]) block(b, 'steel', m, centred(x * (X - t), t), band, [-Z, Z]);
  }
  for (const z of [-1, 1]) block(b, 'clear', m, [-X + 0.1, X - 0.1], glass, centred(z * (Z - t), 0.01));
  block(b, 'clear', m, centred(-door * (X - t), 0.01), glass, [-Z + 0.1, Z - 0.1]);
  if (cap) {
    block(b, 'white', m, [-X - 0.08, X + 0.08], [glass[1], glass[1] + 0.12], [-Z - 0.08, Z + 0.08]);
    block(b, 'teal', m, [-X - 0.1, X + 0.1], [glass[1] - 0.02, glass[1] + 0.06], [-Z - 0.1, Z + 0.1]);
  }
  if (shaft) {
    for (const x of [-1, 1]) block(b, 'concrete', m, centred(x * X, 0.02), shaft, [-Z, Z]);
    for (const z of [-1, 1]) block(b, 'concrete', m, [-X, X], shaft, centred(z * Z, 0.02));
    const end = shaft[1] > 0 ? shaft[1] : shaft[0];
    block(b, 'concrete', m, [-X, X], centred(end, 0.02), [-Z, Z]);
  }

  // Doorways: a steel surround with the sign over it, and two glazed leaves that slide apart
  const face = door * (X - t);
  const W = 0.5;
  const H = 2.1;
  const closed: Range[] = [];
  for (const floor of floors) {
    const y = floor === 'upper' ? 0 : -drop;
    closed.push([y, y + H + 0.4]);
    for (const z of [-1, 1]) {
      block(b, 'stainless', m, centred(face, 0.06), [y, y + H], centred(z * (W + 0.05), 0.05));
      block(b, 'clear', m, centred(face, 0.01), [y, y + H], range(z * (W + 0.1), z * (Z - 0.1)));
    }
    block(b, 'navy', m, centred(face, 0.07), [y + H, y + H + 0.4], [-Z + 0.1, Z - 0.1]);
    b.add('way', wayQuad('lift', 1.12, 0.32), m.clone().multiply(at(face + door * 0.08, y + H + 0.2, 0, 0, (door * Math.PI) / 2)));
    // A call button beside the door
    block(b, 'stainless', m, centred(face + door * 0.07, 0.015), [y + 0.95, y + 1.25], centred(W + 0.2, 0.06));
    block(b, 'led', m, centred(face + door * 0.09, 0.01), [y + 1.08, y + 1.13], centred(W + 0.2, 0.025));
    const drive: Drive = (floor === 'upper') === startsLow ? 'doorB' : 'doorA';
    for (const z of [-1, 1]) {
      moving.add(drive, m, [0, 0, z * (W - 0.05)], (s) => {
        const xr = centred(face - door * 0.07, 0.015);
        const outer = range(z * 0.005, z * W);
        for (const e of [outer[0], outer[1] - 0.05]) block(s, 'stainless', m, xr, [y + 0.02, y + H], [e, e + 0.05]);
        for (const e of [y + 0.02, y + 0.95, y + H - 0.08]) block(s, 'stainless', m, xr, [e, e + 0.08], outer);
        block(s, 'clear', m, centred(face - door * 0.07, 0.005), [y + 0.02, y + H], outer);
      });
    }
  }
  // Glass above and between the doorways
  for (const [a, c] of pieces(glass[0], glass[1], closed)) {
    if (!closed.some((r) => within((a + c) / 2, r))) block(b, 'clear', m, centred(face, 0.01), [a, c], [-Z + 0.1, Z - 0.1]);
  }

  const base = startsLow ? -drop : 0;
  const [cx, cz] = [X - 0.2, Z - 0.16];
  moving.add('car', m, [0, startsLow ? drop : -drop, 0], (s) => {
    block(s, 'tread', m, [-cx, cx], [base - 0.12, base], [-cz, cz]);
    block(s, 'stainless', m, [-cx, cx], [base + 2.25, base + 2.4], [-cz, cz]);
    block(s, 'led', m, [-cx + 0.2, cx - 0.2], [base + 2.22, base + 2.25], [-cz + 0.2, cz - 0.2]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) block(s, 'stainless', m, centred(x * (cx - 0.03), 0.03), [base, base + 2.25], centred(z * (cz - 0.03), 0.03));
    // Steel up to the handrail at the back, glass above
    const back = -door * (cx - 0.02);
    block(s, 'stainless', m, centred(back, 0.015), [base, base + 0.9], [-cz, cz]);
    block(s, 'stainless', m, centred(back + door * 0.08, 0.02), [base + 0.95, base + 0.99], [-cz + 0.1, cz - 0.1]);
    for (const z of [-1, 1]) block(s, 'stainless', m, [-cx, cx], [base, base + 0.25], centred(z * (cz - 0.02), 0.015));
  });
}

const centred = (c: number, half: number): Range => [c - half, c + half];

// --- Wells and tunnels ----------------------------------------------------------------------------------

/** Walls, sloping ceiling and lights around flights that go down through a floor, open for `open` metres. */
export function addShaftDown(b: GeoBatch, m: THREE.Matrix4, half: number, open: number, rise: number, run: number): void {
  const end = run + 1.6;
  const t = rise / run;
  const ceiling = (z: number) => -0.36 - t * (z - open);
  for (const s of [-1, 1]) block(b, 'white', m, centred(s * (half + 0.025), 0.025), [-rise, -0.02], [-0.06, end]);
  block(b, 'white', m, [-half, half], [-rise, -0.02], [-0.06, -0.02]);
  slab(b, 'white', m, [[open, -0.02], [open, -0.36], [end, ceiling(end)], [end, ceiling(end) + 0.4]], -half, half);
  block(b, 'granite', m, [-half, half], [-rise - 0.1, -rise], [0, end]);
  block(b, 'white', m, [-half, half], [-rise, ceiling(end) + 0.1], [end, end + 0.05]);
  for (const x of [-half * 0.5, half * 0.5]) rail(b, 'led', m, x, [[open + 0.3, ceiling(open + 0.3) - 0.02], [end - 0.3, ceiling(end - 0.3) - 0.02]], 0.1, 0.05);
}

/** Where a flight that goes up needs the ceiling left out, in metres along it from its top. */
export function ceilingGap(rise: number, run: number, ceiling: number): Range {
  const z = (y: number) => ((rise - y) / rise) * run;
  return [z(ceiling) - 0.4, z(ceiling - HEADROOM_M)];
}

/** The same for flights that go up through a ceiling `ceiling` metres over their lower floor. */
export function addShaftUp(b: GeoBatch, m: THREE.Matrix4, half: number, ceiling: number, rise: number, run: number): void {
  const [, z1] = ceilingGap(rise, run, ceiling);
  const c = ceiling - rise;
  const t = rise / run;
  const over = (z: number) => c + t * (z1 - z);
  const top = over(0);
  for (const s of [-1, 1]) block(b, 'white', m, centred(s * (half + 0.025), 0.025), [c, top], [-1.6, z1]);
  slab(b, 'white', m, [[z1, c], [0, top], [-1.6, top], [-1.6, top + 0.2], [0, top + 0.2], [z1, c + 0.2]], -half, half);
  block(b, 'white', m, [-half, half], [c, top], [-1.65, -1.6]);
  block(b, 'granite', m, [-half, half], [-0.1, 0], [-1.6, 0]);
  for (const x of [-half * 0.5, half * 0.5]) rail(b, 'led', m, x, [[0.2, over(0.2) - 0.02], [z1 - 0.3, over(z1 - 0.3) - 0.02]], 0.1, 0.05);
  // Closed in below, where nobody could walk upright
  const foot = run - 2.1 / t;
  slab(b, 'white', m, [[run - 0.3, -rise], [foot, -rise], [foot, -t * foot - 0.3]], -half + 0.02, half - 0.02);
}

/** Glass balustrade on steel along the open edges of a well: one long side, or both, and the far end. */
export function addWellGuard(b: GeoBatch, m: THREE.Matrix4, half: number, open: number, sides: readonly number[]): void {
  const run = (x: Range, z: Range) => {
    block(b, 'clear', m, x, [0.1, 1.03], z);
    const wide = (r: Range, d: number): Range => [r[0] - d, r[1] + d];
    block(b, 'stainless', m, wide(x, 0.02), [1.03, 1.09], wide(z, 0.02));
    block(b, 'black', m, wide(x, 0.02), [0, 0.12], wide(z, 0.02));
  };
  for (const s of sides) {
    run(centred(s * (half + 0.03), 0.012), [0, open]);
    for (let k = 0; k <= 4; k++) block(b, 'stainless', m, centred(s * (half + 0.03), 0.025), [0, 1.05], centred((open * k) / 4, 0.025));
  }
  run([-half, half], centred(open + 0.03, 0.012));
}

// --- Street entrances -----------------------------------------------------------------------------------

export interface HallSpec {
  /** Street up to the concourse floor. */
  rise: number;
  /** Towards the building, along X. */
  inward: Side;
  /** From the middle of the hall to the wall of the building. */
  reach: number;
  /** Greatest length of the flights, where it is not the usual one. */
  limit?: number;
}

const HALL_HALF_M = 2.2;
const LINK_M = 5.4;
const LOBBY_M = 4.2;

/** Length of the flights of an entrance: at the usual slope, or a little steeper where they would be too long. */
export const hallRun = (rise: number, limit = 16): number => Math.min(rise / PITCH, limit);
/** How far an entrance reaches from the head of its stairs: back to the lift tower, and on past the lobby. */
export const hallExtent = (rise: number, limit?: number): Range => [-LINK_M - 2.2, hallRun(rise, limit) + LOBBY_M + 0.6];

/**
 * A glazed hall with stairs and two escalators from the street to a bridge into the building, and a glass lift
 * tower behind it. The frame is at the head of the stairs. Large shapes go to `shell`, the rest to `detail`.
 */
export function addStreetHall(shell: GeoBatch, detail: GeoBatch, moving: MovingParts, m: THREE.Matrix4, spec: HallSpec): void {
  const { rise, inward, reach, limit } = spec;
  const run = hallRun(rise, limit);
  const end = run + LOBBY_M;
  const H = HALL_HALF_M;
  const line = (d: number, a = 0, z = end): Pt[] => [[a, d], [FLAT_M, d], [run, d - rise], [z, d - rise]];
  const band = (y0: number, y1: number, a?: number, z?: number): Pt[] => [...line(y1, a, z), ...line(y0, a, z).reverse()];

  // Roof, glass and the beams that carry the floor
  slab(shell, 'panel', m, band(2.95, 3.15, 0, end + 0.6), -H - 0.25, H + 0.25);
  // A pale ceiling, which glows a little under its lights at night
  slab(shell, 'white', m, band(2.9, 2.95, 0, end + 0.5), -H, H);
  for (const s of [-1, 1]) {
    slab(shell, 'teal', m, band(2.9, 3.2, 0, end + 0.62), s * (H + 0.28) - 0.03, s * (H + 0.28) + 0.03);
    slab(shell, 'clear', m, band(0.1, 2.95), s * H - 0.015, s * H + 0.015);
    slab(shell, 'panel', m, band(-0.5, 0.1), s * H - 0.07, s * H + 0.07);
    const posts = Math.round(end / 2.2);
    for (let k = 0; k <= posts; k++) {
      const z = 0.06 + ((end - 0.12) * k) / posts;
      const y = heightOn(line(0), z);
      block(shell, 'steel', m, centred(s * H, 0.05), [y - 0.1, y + 2.98], centred(z, 0.05));
    }
    rail(detail, 'steel', m, s * H, line(1.1), 0.05);
    for (let z = 1.2; z < run - 3; z += 4.6) {
      const y = heightOn(line(0), z);
      block(shell, 'concrete', m, centred(s * (H - 0.2), 0.16), [-rise, y - 0.4], centred(z, 0.16));
    }
  }
  // Floor of the lobby, on a base that reaches into the ground
  block(shell, 'concrete', m, [-H - 0.3, H + 0.3], [-rise - 0.9, -rise], [-LINK_M - 2.2, end + 0.6]);
  block(shell, 'navy', m, [-H, H], [-rise + 2.3, -rise + 2.95], [end - 0.04, end + 0.04]);
  for (const x of [-H, 0, H]) block(detail, 'steel', m, centred(x, 0.05), [-rise, -rise + 2.3], centred(end, 0.05));
  for (const [z0, z1] of [[0.6, run - 0.4], [run + 0.4, end - 0.4]]) {
    for (const x of [-1, 1]) rail(detail, 'led', m, x, [[z0, heightOn(line(2.9), z0)], [z1, heightOn(line(2.9), z1)]], 0.12, 0.06);
  }

  // Stairs on the side of the building, escalators beside them
  const [a, c] = inward === 1 ? [0.3, 2.05] : [-2.05, -0.3];
  addStairs(detail, m, { x0: a, x1: c, rise, run, landing: rise > 4 ? 1.1 : 0, glass: true });
  for (const [k, up] of [[0.3, true], [1.25, false]] as const) {
    addEscalator(detail, moving, m, { x: -inward * k, width: 0.92, rise, run, up });
  }

  // Bridge into the building
  const x: Range = range(inward * reach, -inward * H);
  const z: Range = [-LINK_M, 0];
  block(shell, 'panel', m, x, [-0.5, 0], z);
  block(shell, 'panel', m, x, [2.95, 3.15], z);
  block(shell, 'teal', m, x, [2.9, 3.2], [-LINK_M - 0.05, -LINK_M]);
  const open = inward * H;
  block(shell, 'clear', m, range(inward * reach, open), [0, 2.95], centred(0, 0.015));
  // Glass at the back too, but for the way to the lift
  for (const [p, q] of [[reach, -0.05], [-1.85, -H]]) block(shell, 'clear', m, range(inward * p, inward * q), [0, 2.95], centred(-LINK_M, 0.015));
  block(shell, 'clear', m, centred(-inward * H, 0.015), [0, 2.95], z);
  for (const pz of [-LINK_M, -LINK_M / 2, 0]) block(shell, 'steel', m, centred(-inward * H, 0.05), [-0.3, 2.98], centred(pz, 0.05));
  for (const pz of [-LINK_M, 0]) block(shell, 'steel', m, centred(open, 0.05), [-0.3, 2.98], centred(pz, 0.05));
  for (const s of [-1, 1]) block(shell, 'concrete', m, centred(s * (H - 0.2), 0.2), [-rise, -0.4], centred(-LINK_M + 0.4, 0.2));
  block(detail, 'led', m, centred((x[0] + x[1]) / 2, 1.8), [2.88, 2.95], centred(-LINK_M / 2, 0.1));

  // The lift opens towards the bridge above, and below it in the street
  const tower = m.clone().multiply(at(-inward * 0.9, 0, -LINK_M - 1.02, 0, -Math.PI / 2));
  addLift(detail, moving, tower, {
    size: [1.9, 1.9],
    door: 1,
    drop: rise,
    glass: [-rise, 3.1],
    floors: ['upper', 'lower'],
    startsLow: inward === 1,
    cap: true,
  });
}

/** The opening in the ground under a surface entrance, in its own frame. */
export const PIT = { z: -3.4, length: 9, half: 2.1 } as const;

/** Entrance of an underground station: a glass pavilion over stairs and escalators that lead down. */
export function addSurfaceHall(shell: GeoBatch, detail: GeoBatch, moving: MovingParts, m: THREE.Matrix4, startsLow: boolean): void {
  const FLOOR = 0.22;
  const base: Range = [-0.3, FLOOR];
  const [z0, z1] = [PIT.z, PIT.z + PIT.length];
  block(shell, 'concrete', m, [-4.5, 4.5], base, [-9, z0]);
  block(shell, 'concrete', m, [-4.5, 4.5], base, [z1, 10.4]);
  for (const s of [-1, 1]) block(shell, 'concrete', m, range(s * PIT.half, s * 4.5), base, [z0, z1]);
  block(shell, 'panel', m, [-3.5, 3.5], [4.12, 4.47], [-7.5, 7.5]);
  block(shell, 'teal', m, [-3.55, 3.55], [3.75, 4.15], [-7.55, 7.55]);
  const [X, Z] = [3.1, 6.8];
  const y: Range = [FLOOR, 3.8];
  for (const s of [-1, 1]) {
    block(shell, 'clear', m, centred(s * X, 0.015), y, [-Z, Z]);
    for (let k = 0; k <= 6; k++) block(shell, 'steel', m, centred(s * X, 0.05), y, centred(-Z + (2 * Z * k) / 6, 0.05));
    block(detail, 'steel', m, centred(s * X, 0.03), [1.25, 1.31], [-Z, Z]);
    block(detail, 'led', m, centred(s * 1.4, 0.12), [3.7, 3.76], [-Z + 0.6, Z - 0.6]);
  }
  block(shell, 'clear', m, [-X, X], y, centred(Z, 0.015));
  // The front stays open between two panes
  for (const s of [-1, 1]) block(shell, 'clear', m, range(s * 1.6, s * X), y, centred(-Z, 0.015));

  const rise = 6;
  const run = rise / PITCH;
  const head = m.clone().multiply(at(0, FLOOR, z0));
  addShaftDown(shell, head, PIT.half, PIT.length, rise, run);
  addWellGuard(detail, head, PIT.half, PIT.length, [1, -1]);
  addStairs(detail, head, { x0: -2.05, x1: -0.1, rise, run });
  addEscalator(detail, moving, head, { x: 0.45, width: 0.95, rise, run, up: true });
  addEscalator(detail, moving, head, { x: 1.5, width: 0.95, rise, run, up: false });
  // The lift stands at the back, with its doors to the street
  addLift(detail, moving, m.clone().multiply(at(0, FLOOR, 7.95, 0, Math.PI / 2)), {
    size: [1.9, 1.9],
    door: -1,
    drop: 3,
    glass: [0, 3.5],
    floors: ['upper'],
    startsLow,
    cap: true,
  });
}

// --- Signs ----------------------------------------------------------------------------------------------

const WAYS = ['stairs', 'escalators', 'lift'] as const;
export type Way = (typeof WAYS)[number];
const WAY_TEXT: Record<Way, [string, string]> = {
  stairs: ['Stairs', 'പടികൾ'],
  escalators: ['Escalator', 'എസ്കലേറ്റർ'],
  lift: ['Lift', 'ലിഫ്റ്റ്'],
};

/** Navy boards with a white pictogram, one above the other. */
export function makeWayTexture(): THREE.CanvasTexture {
  return canvasTexture(448, 384, (ctx) => {
    ctx.fillStyle = '#171f52';
    ctx.fillRect(0, 0, 448, 384);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    WAYS.forEach((way, i) => {
      ctx.save();
      ctx.translate(0, i * 128);
      ctx.fillStyle = '#fff';
      ctx.fillRect(14, 14, 100, 100);
      ctx.strokeStyle = ctx.fillStyle = '#171f52';
      ctx.lineWidth = 7;
      ctx.beginPath();
      if (way === 'lift') {
        ctx.rect(34, 50, 60, 52);
        for (const x of [54, 74]) {
          ctx.moveTo(x + 7, 100);
          ctx.arc(x, 72, 5, 0, Math.PI * 2);
          ctx.moveTo(x, 80);
          ctx.lineTo(x, 96);
        }
        ctx.stroke();
        for (const [x, d] of [[50, -1], [78, 1]]) {
          ctx.beginPath();
          ctx.moveTo(x - 9, 33 - d * 6);
          ctx.lineTo(x + 9, 33 - d * 6);
          ctx.lineTo(x, 33 + d * 8);
          ctx.fill();
        }
      } else if (way === 'stairs') {
        ctx.moveTo(26, 98);
        for (let k = 0; k < 4; k++) {
          ctx.lineTo(26 + k * 19, 98 - (k + 1) * 17);
          ctx.lineTo(26 + (k + 1) * 19, 98 - (k + 1) * 17);
        }
        ctx.stroke();
      } else {
        ctx.moveTo(24, 98);
        ctx.lineTo(42, 98);
        ctx.lineTo(84, 56);
        ctx.lineTo(104, 56);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(62, 64);
        ctx.lineTo(62, 44);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(62, 28, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      const [en, ml] = WAY_TEXT[way];
      ctx.fillStyle = '#fff';
      ctx.font = '700 48px Inter, Arial, sans-serif';
      ctx.fillText(en, 134, 44, 300);
      ctx.font = '600 34px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
      ctx.fillText(ml, 134, 94, 300);
      ctx.restore();
    });
  });
}

function wayQuad(way: Way, w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  const row = WAYS.length - 1 - WAYS.indexOf(way);
  for (let i = 0; i < uv.count; i++) uv.setY(i, (row + uv.getY(i)) / WAYS.length);
  return g;
}

/**
 * A board that hangs across the way to a flight, read from either side. `m` is at the floor, facing along it.
 * `hangFrom` is the height over that floor of what it hangs from, `x` metres to the right.
 */
export function addWayBoard(b: GeoBatch, m: THREE.Matrix4, way: Way, hangFrom: (x: number) => number): void {
  const y = 2.62;
  const [w, h] = [1.26, 0.36];
  block(b, 'black', m, centred(0, w / 2 + 0.025), centred(y, h / 2 + 0.025), centred(0, 0.03));
  const quad = wayQuad(way, w, h);
  b.add('way', quad, m.clone().multiply(at(0, y, 0.034)));
  b.add('way', quad, m.clone().multiply(at(0, y, -0.034, 0, Math.PI)));
  quad.dispose();
  for (const x of [-0.45, 0.45]) block(b, 'steel', m, centred(x, 0.02), [y + h / 2, hangFrom(x)], centred(0, 0.02));
}
