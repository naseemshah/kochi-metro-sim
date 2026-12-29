// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Models and textures of the infill buildings. Everything is built in code. All models share one
 * layered texture and therefore one material; each comes in a detailed and a plain version.
 *
 * Models stand on y = 0 around the origin and look along +z. Vertex attribute `part` holds the
 * texture layer, the tint slot and a number that tells windows, shutters and signs apart.
 */
import * as THREE from 'three';
import { INFILL_KINDS, INFILL_SIZE, type InfillKind } from './infillPlan';
import { seededRandom } from './vegRandom';

export const LAYER = {
  plaster: 0, tile: 1, terrace: 2, sheet: 3, window: 4, door: 5, shutter: 6, shopfront: 7, glazing: 8, dark: 9, paving: 10, sign: 11,
} as const;
const SIGN_LAYERS = 4;
const SIGNS_PER_LAYER = 4;
export const SIGN_COUNT = SIGN_LAYERS * SIGNS_PER_LAYER;
/** Metres covered by one repeat of the tiling layers; the others fit their panel exactly. */
const REPEAT: Record<number, number> = { [LAYER.plaster]: 4, [LAYER.tile]: 2.6, [LAYER.terrace]: 5, [LAYER.sheet]: 2.4, [LAYER.paving]: 6 };

const NONE = 0;
const WALL = 1;
const ROOF = 2;
const ACCENT = 3;

type V3 = readonly [number, number, number];

/** 0 = front (+z), 1 = right (+x), 2 = back, 3 = left. */
type Side = 0 | 1 | 2 | 3;

class Shell {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private part: number[] = [];
  private idx: number[] = [];
  private nextId = 1;

  constructor(readonly fine: boolean) {}

  /** Quad with corners counter-clockwise from outside; u runs a to b, v runs a to d. */
  quad(a: V3, b: V3, c: V3, d: V3, layer: number, tint: number, id = 0): void {
    const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v: V3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = new THREE.Vector3(...u).cross(new THREE.Vector3(...v)).normalize();
    const rep = REPEAT[layer];
    const base = this.pos.length / 3;
    const ul = Math.hypot(...u);
    const ux: V3 = [u[0] / ul, u[1] / ul, u[2] / ul];
    const vl = Math.hypot(...v);
    for (const [i, p] of [a, b, c, d].entries()) {
      this.pos.push(...p);
      this.nor.push(n.x, n.y, n.z);
      if (rep) {
        const r: V3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
        const along = r[0] * ux[0] + r[1] * ux[1] + r[2] * ux[2];
        const up = Math.sqrt(Math.max(0, r[0] ** 2 + r[1] ** 2 + r[2] ** 2 - along ** 2));
        this.uv.push(along / rep, (i < 2 ? 0 : up || vl) / rep);
      } else this.uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
      this.part.push(layer, tint, id);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  tri(a: V3, b: V3, c: V3, layer: number, tint: number): void {
    // A quad with its upper edge collapsed; the empty second triangle is dropped again.
    this.quad(a, b, c, c, layer, tint);
    this.idx.length -= 3;
  }

  /** Axis-aligned box. `skip` leaves out faces: any of f, r, b, l, t, u (underside). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, layer: number, tint: number, skip = 'u', topLayer = layer, topTint = tint): void {
    const has = (f: string): boolean => !skip.includes(f);
    if (has('f')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], layer, tint);
    if (has('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], layer, tint);
    if (has('b')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], layer, tint);
    if (has('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], layer, tint);
    if (has('t')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], topLayer, topTint);
    if (has('u')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], layer, tint);
  }

  /** Panel on a wall plane. `along` is x on the front and back, z on the sides; `wall` its coordinate. */
  panel(side: Side, wall: number, along: number, y: number, w: number, h: number, layer: number, tint: number, id = this.nextId++): void {
    const out = this.fine ? 0.05 : 0.16; // Far away the depth buffer is too coarse for less.
    const a = along - w / 2;
    const b = along + w / 2;
    const p = wall + (side === 0 || side === 1 ? out : -out);
    if (side === 0) this.quad([a, y, p], [b, y, p], [b, y + h, p], [a, y + h, p], layer, tint, id);
    else if (side === 2) this.quad([b, y, p], [a, y, p], [a, y + h, p], [b, y + h, p], layer, tint, id);
    else if (side === 1) this.quad([p, y, b], [p, y, a], [p, y + h, a], [p, y + h, b], layer, tint, id);
    else this.quad([p, y, a], [p, y, b], [p, y + h, b], [p, y + h, a], layer, tint, id);
  }

  /** Window with the concrete sunshade that nearly every window here has. */
  window(side: Side, wall: number, along: number, y: number, w = 1.5, h = 1.3): void {
    this.panel(side, wall, along, y, w, h, LAYER.window, NONE);
    if (!this.fine) return;
    const [a, b, t] = [along - w / 2 - 0.2, along + w / 2 + 0.2, y + h + 0.1];
    const o = 0.55;
    if (side === 0) this.box(a, t, wall, b, t + 0.09, wall + o, LAYER.plaster, NONE, 'b');
    else if (side === 2) this.box(a, t, wall - o, b, t + 0.09, wall, LAYER.plaster, NONE, 'f');
    else if (side === 1) this.box(wall, t, a, wall + o, t + 0.09, b, LAYER.plaster, NONE, 'l');
    else this.box(wall - o, t, a, wall, t + 0.09, b, LAYER.plaster, NONE, 'r');
  }

  /** Tiled roof with four slopes over a rectangle, ridge along the longer side. */
  hip(x0: number, z0: number, x1: number, z1: number, y: number, over: number, slope: number, layer: number, tint: number): void {
    const [a, b, c, d] = [x0 - over, x1 + over, z0 - over, z1 + over];
    const [w, l] = [b - a, d - c];
    const half = Math.min(w, l) / 2;
    const e = y - over * slope * 0.55;
    const t = e + half * slope;
    const [mx, mz] = [(a + b) / 2, (c + d) / 2];
    const r0: V3 = w >= l ? [a + half, t, mz] : [mx, t, c + half];
    const r1: V3 = w >= l ? [b - half, t, mz] : [mx, t, d - half];
    if (w >= l) {
      this.quad([a, e, d], [b, e, d], r1, r0, layer, tint);
      this.quad([b, e, c], [a, e, c], r0, r1, layer, tint);
      this.tri([b, e, d], [b, e, c], r1, layer, tint);
      this.tri([a, e, c], [a, e, d], r0, layer, tint);
    } else {
      this.quad([b, e, d], [b, e, c], r0, r1, layer, tint);
      this.quad([a, e, c], [a, e, d], r1, r0, layer, tint);
      this.tri([a, e, d], [b, e, d], r1, layer, tint);
      this.tri([b, e, c], [a, e, c], r0, layer, tint);
    }
    if (this.fine) this.box(a + 0.02, e - 0.2, c + 0.02, b - 0.02, e, d - 0.02, LAYER.plaster, NONE, 't');
  }

  /** Roof with two slopes. `ridge` is the direction of the ridge; the gable walls are plastered. */
  gable(x0: number, z0: number, x1: number, z1: number, y: number, over: number, slope: number, ridge: 'x' | 'z', layer: number, tint: number, wall = LAYER.plaster as number, wallTint = WALL): void {
    const [a, b, c, d] = [x0 - over, x1 + over, z0 - over, z1 + over];
    const e = y - over * slope;
    const t = 0.12;
    if (ridge === 'x') {
      const mz = (z0 + z1) / 2;
      const top = e + ((d - c) / 2) * slope;
      this.quad([a, e, d], [b, e, d], [b, top, mz], [a, top, mz], layer, tint);
      this.quad([b, e, c], [a, e, c], [a, top, mz], [b, top, mz], layer, tint);
      this.tri([x1, y, z1], [x1, y, z0], [x1, top - t, mz], wall, wallTint);
      this.tri([x0, y, z0], [x0, y, z1], [x0, top - t, mz], wall, wallTint);
    } else {
      const mx = (x0 + x1) / 2;
      const top = e + ((b - a) / 2) * slope;
      this.quad([b, e, d], [b, e, c], [mx, top, c], [mx, top, d], layer, tint);
      this.quad([a, e, c], [a, e, d], [mx, top, d], [mx, top, c], layer, tint);
      this.tri([x0, y, z1], [x1, y, z1], [mx, top - t, z1], wall, wallTint);
      this.tri([x1, y, z0], [x0, y, z0], [mx, top - t, z0], wall, wallTint);
    }
  }

  /** Flat roof with a low wall around it. */
  terrace(x0: number, z0: number, x1: number, z1: number, y: number, h = 0.85): void {
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], LAYER.terrace, NONE);
    const t = 0.16;
    if (!this.fine) {
      // Seen from the train the inner faces matter as much as the outer ones.
      this.box(x0, y, z0, x1, y + h, z1, LAYER.plaster, WALL, 'tu');
      // Swapping two corners turns a box inside out.
      this.box(x1 - t, y, z0 + t, x0 + t, y + h, z1 - t, LAYER.plaster, WALL, 'tu');
      return;
    }
    this.box(x0, y, z1 - t, x1, y + h, z1, LAYER.plaster, WALL);
    this.box(x0, y, z0, x1, y + h, z0 + t, LAYER.plaster, WALL);
    this.box(x0, y, z0 + t, x0 + t, y + h, z1 - t, LAYER.plaster, WALL, 'fbu');
    this.box(x1 - t, y, z0 + t, x1, y + h, z1 - t, LAYER.plaster, WALL, 'fbu');
  }

  /** Black plastic water tank on a stand. */
  tank(x: number, y: number, z: number): void {
    const n = this.fine ? 8 : 4;
    const r = 0.62;
    if (this.fine) this.box(x - 0.6, y, z - 0.6, x + 0.6, y + 0.45, z + 0.6, LAYER.plaster, NONE);
    const [lo, hi] = [y + 0.45, y + 1.7];
    for (let i = 0; i < n; i++) {
      const [a, b] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
      const p = (t: number, h: number, k = 1): V3 => [x + Math.sin(t) * r * k, h, z + Math.cos(t) * r * k];
      this.quad(p(a, lo), p(b, lo), p(b, hi), p(a, hi), LAYER.dark, NONE);
      this.tri(p(a, hi), p(b, hi), [x, hi + 0.2, z], LAYER.dark, NONE);
    }
  }

  /** Stair head on a flat roof. */
  stairHead(x: number, y: number, z: number): void {
    this.box(x - 1.3, y, z - 1.6, x + 1.3, y + 2.3, z + 1.6, LAYER.plaster, WALL, 'u', LAYER.terrace, NONE);
    if (this.fine) this.box(x - 1.5, y + 2.3, z - 1.8, x + 1.5, y + 2.42, z + 1.8, LAYER.plaster, NONE, '', LAYER.terrace, NONE);
  }

  posts(xs: number[], z: number, y0: number, y1: number, r = 0.13): void {
    if (this.fine) for (const x of xs) this.box(x - r, y0, z - r, x + r, y1, z + r, LAYER.plaster, NONE, 'tu');
  }

  /** Shutters or open shops side by side, each with its own sign above. */
  bays(z: number, w: number, n: number, y: number, h: number, signY: number, signH: number): void {
    const bay = w / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + bay * (i + 0.5);
      this.panel(0, z, x, y, bay - 0.5, h, LAYER.shutter, ACCENT);
      this.panel(0, z, x, signY, bay - 0.3, signH, LAYER.sign, NONE);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('part', new THREE.Float32BufferAttribute(this.part, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const P = LAYER.plaster;

/** Each builder fills the ground plan w by d given in INFILL_SIZE. */
const BUILD: Record<InfillKind, (m: Shell, w: number, d: number) => void> = {
  // One storey under a hipped tile roof, with a gabled porch.
  tileHouse1(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2 - 2];
    const h = 3.35;
    m.box(-x, 0, back, x, h, front, P, WALL, 'tu');
    m.hip(-x, back, x, front, h, 0.7, 0.58, LAYER.tile, ROOF);
    const [p0, p1] = [-0.6, 3.4];
    m.gable(p0, front - 1.6, p1, d / 2, h - 0.35, 0.45, 0.62, 'z', LAYER.tile, ROOF);
    m.posts([p0 + 0.2, p1 - 0.2], d / 2 - 0.2, 0, h - 0.35, 0.16);
    if (m.fine) m.box(p0, 0, front, p1, 0.4, d / 2, LAYER.terrace, NONE, 'bu');
    m.panel(0, front, 0.7, 0.4, 1.1, 2.15, LAYER.door, NONE);
    m.window(0, front, 2.4, 1.1, 1.3);
    m.window(0, front, -3, 1.05, 1.9);
    for (const s of [1, 3] as const) for (const z of [back + 1.7, front - 1.7]) m.window(s, s === 1 ? x : -x, z, 1.1);
    for (const u of [-2.6, 2.6]) m.window(2, back, u, 1.1);
  },
  // Two storeys: tiled skirt roof over the ground floor, hipped roof on top.
  tileHouse2(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2 - 1.8];
    const [h1, h2] = [3.25, 6.35];
    m.box(-x, 0, back, x, h2, front, P, WALL, 'tu');
    m.hip(-x, back, x, front, h2, 0.7, 0.58, LAYER.tile, ROOF);
    const e = h1 - 0.45;
    m.quad([-x - 0.4, e, d / 2 + 0.3], [x + 0.4, e, d / 2 + 0.3], [x, h1 + 0.65, front], [-x, h1 + 0.65, front], LAYER.tile, ROOF);
    m.tri([x + 0.4, e, d / 2 + 0.3], [x, e, front], [x, h1 + 0.65, front], P, WALL);
    m.tri([-x, e, front], [-x - 0.4, e, d / 2 + 0.3], [-x, h1 + 0.65, front], P, WALL);
    m.posts([-x + 0.2, -1.4, 1.4, x - 0.2], d / 2 - 0.2, 0, e + 0.1, 0.15);
    m.panel(0, front, 0, 0.35, 1.2, 2.15, LAYER.door, NONE);
    for (const u of [-3, 3]) {
      m.window(0, front, u, 1, 1.7);
      m.window(0, front, u, h1 + 1, 1.6, 1.3);
      m.window(2, back, u * 0.85, 1.1);
      m.window(2, back, u * 0.85, h1 + 1);
    }
    for (const s of [1, 3] as const) for (const y of [1.1, h1 + 1]) for (const z of [back + 1.8, front - 1.8]) m.window(s, s === 1 ? x : -x, z, y);
  },
  // Small old house: long ridge, low veranda on thin posts.
  gableHouse(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2 - 1.7];
    const h = 2.75;
    m.box(-x, 0, back, x, h, front, P, WALL, 'tu');
    m.gable(-x, back, x, front, h, 0.55, 0.66, 'x', LAYER.tile, ROOF);
    m.quad([-x - 0.4, h - 0.75, d / 2 + 0.35], [x + 0.4, h - 0.75, d / 2 + 0.35], [x + 0.4, h + 0.02, front - 0.02], [-x - 0.4, h + 0.02, front - 0.02], LAYER.tile, ROOF);
    m.posts([-x + 0.1, -x / 3, x / 3, x - 0.1], d / 2 - 0.1, 0, h - 0.65, 0.09);
    m.panel(0, front, 0.3, 0.25, 1, 1.85, LAYER.door, NONE);
    for (const u of [-2.4, 2.6]) m.window(0, front, u, 0.85, 1.2, 1.05);
    for (const s of [1, 3] as const) m.window(s, s === 1 ? x : -x, back + 2.6, 0.95, 1.2, 1.1);
    m.window(2, back, -1.8, 0.95, 1.2, 1.1);
  },
  // One storey, flat concrete roof.
  flatHouse1(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2 - 1.8];
    const h = 3.4;
    m.box(-x, 0, back, x, h, front, P, WALL, 'tu');
    m.terrace(-x, back, x, front, h);
    m.box(-x + 0.4, h - 0.55, front, 1.2, h - 0.35, d / 2, P, NONE, 'b', LAYER.terrace, NONE);
    m.posts([-x + 0.7, 0.9], d / 2 - 0.25, 0, h - 0.55, 0.14);
    m.stairHead(x - 1.6, h, back + 1.9);
    m.tank(-x + 1.4, h, back + 1.4);
    m.panel(0, front, -0.6, 0.35, 1.1, 2.15, LAYER.door, NONE);
    m.window(0, front, -2.7, 1.1, 1.5);
    m.window(0, front, 2.6, 1.05, 2);
    for (const s of [1, 3] as const) for (const z of [back + 1.8, front - 1.6]) m.window(s, s === 1 ? x : -x, z, 1.1);
    for (const u of [-2.2, 2.2]) m.window(2, back, u, 1.1);
  },
  // Two storeys of concrete boxes: balcony, open terrace, a wall in a second colour.
  flatHouse2(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2 - 1.6];
    const [h1, h2] = [3.3, 6.5];
    const split = x - 3;
    m.box(-x, 0, back, x, h1, front, P, WALL, 'tu');
    m.box(-x, h1, back, split, h2, front, P, WALL, 'tu');
    m.terrace(-x, back, split, front, h2, 0.6);
    m.terrace(split, back, x, front, h1, 0.95);
    // Balcony over the porch.
    m.box(-x + 0.3, h1 - 0.15, front, 0.6, h1 + 0.85, d / 2, P, NONE, 'b', LAYER.terrace, NONE);
    m.posts([-x + 0.6, 0.35], d / 2 - 0.2, 0, h1 - 0.15, 0.16);
    m.box(split - 1.5, 0, front, split - 0.5, h2 + 0.9, front + 0.35, P, ACCENT, 'bu');
    if (m.fine) m.box(-x - 0.25, h2 + 0.6, back - 0.25, split + 0.25, h2 + 0.72, front + 0.5, P, NONE, 't');
    m.tank(-x + 1.5, h2, back + 1.5);
    m.stairHead(split - 1.6, h2, back + 1.9);
    m.panel(0, front, -1.6, 0.35, 1.2, 2.2, LAYER.door, NONE);
    m.window(0, front, -3.5, 1, 1.6, 1.4);
    m.window(0, front, x - 1.6, 1, 2, 1.4);
    m.panel(0, front, -3.4, h1 + 0.1, 1.9, 2.2, LAYER.window, NONE);
    m.window(0, front, -0.9, h1 + 1, 1.4, 1.3);
    for (const z of [back + 2, front - 2]) {
      m.window(3, -x, z, 1.1);
      m.window(3, -x, z, h1 + 1);
      m.window(1, x, z, 1.1);
    }
    for (const u of [-3, 0.6]) {
      m.window(2, back, u, 1.1);
      m.window(2, back, u, h1 + 1);
    }
  },
  // Three small shops under one slab.
  shopRow1(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2];
    const h = 3.7;
    m.box(-x, 0, back, x, h, front, P, WALL, 'tu');
    m.terrace(-x, back, x, front, h, 0.95);
    m.bays(front, w, 3, 0.15, 2.6, h, 0.85);
    m.box(-x, 2.95, front, x, 3.1, front + 1.3, LAYER.sheet, ROOF, 'b');
    if (m.fine) m.box(-x, 0, front, x, 0.15, front + 0.7, LAYER.terrace, NONE, 'bu');
    m.tank(x - 1.6, h, back + 1.6);
    for (const s of [1, 3] as const) m.window(s, s === 1 ? x : -x, back + 2, 1.7, 1.2, 0.9);
    for (const u of [-3, 3]) m.panel(2, back, u, 0.2, 1, 2, LAYER.door, NONE);
  },
  // Shops below, rooms or offices above.
  shopRow2(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2];
    const [h1, h2] = [3.6, 6.9];
    m.box(-x, 0, back, x, h2, front, P, WALL, 'tu');
    m.terrace(-x, back, x, front, h2);
    m.bays(front, w, 3, 0.15, 2.6, h1 - 0.1, 0.85);
    m.box(-x, 2.95, front, x, 3.1, front + 1.2, P, NONE, 'b', LAYER.terrace, NONE);
    m.box(-x - 0.05, h2 - 0.25, front, x + 0.05, h2 - 0.05, front + 0.5, P, ACCENT, 'b');
    if (m.fine) m.box(-x, 0, front, x, 0.15, front + 0.7, LAYER.terrace, NONE, 'bu');
    for (const u of [-4.4, -1.5, 1.5, 4.4]) {
      m.panel(0, front, u, h1 + 1.15, 1.8, 1.45, LAYER.window, NONE);
      m.window(2, back, u, h1 + 0.9, 1.4);
    }
    for (const s of [1, 3] as const) {
      for (const z of [-2, 2]) m.window(s, s === 1 ? x : -x, z, h1 + 0.9, 1.4);
      m.window(s, s === 1 ? x : -x, 0, 1.2, 1.4);
    }
    for (const u of [-3, 3]) m.panel(2, back, u, 0.2, 1, 2, LAYER.door, NONE);
    m.stairHead(-x + 1.8, h2, back + 1.9);
    m.tank(x - 1.6, h2, back + 1.6);
  },
  // Large glass-fronted shop.
  showroom(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2];
    const h = 5.6;
    m.box(-x, 0, back, x, h, front, P, WALL, 'tu');
    m.terrace(-x, back, x, front, h, 0.7);
    for (let i = 0; i < 4; i++) m.panel(0, front, (i - 1.5) * (w / 4), 0.2, w / 4 - 0.15, 3.5, LAYER.glazing, NONE);
    m.box(-x - 0.1, 3.85, front, x + 0.1, h + 1.35, front + 0.45, P, ACCENT, 'b');
    m.panel(0, front + 0.45, 0, 4.25, 9.5, 2.3, LAYER.sign, NONE);
    for (const s of [1, 3] as const) for (const z of [-3, 0.5]) m.window(s, s === 1 ? x : -x, z, 2.8, 1.8, 1);
    m.panel(2, back, 2, 0.1, 2.6, 2.6, LAYER.shutter, ACCENT);
    m.tank(-x + 2, h, back + 2);
  },
  // Workshop or store: block walls, metal sheet above and on the roof.
  shed(m, w, d) {
    const [x, back, front] = [w / 2, -d / 2, d / 2];
    const h = 4.7;
    m.box(-x, 0, back, x, 1.5, front, P, NONE, 'tu');
    m.box(-x, 1.5, back, x, h, front, LAYER.sheet, ROOF, 'tu');
    m.gable(-x, back, x, front, h, 0.45, 0.24, 'z', LAYER.sheet, ROOF, LAYER.sheet, ROOF);
    m.panel(0, front, -1.2, 0, 5, 3.9, LAYER.dark, NONE);
    m.panel(0, front, 3.9, 0.05, 1.1, 2.1, LAYER.door, NONE);
    m.panel(0, front, 3.6, 2.7, 3, 0.95, LAYER.sign, NONE);
    for (const s of [1, 3] as const) for (const z of [-5, 0, 5]) m.panel(s, s === 1 ? x : -x, z, 2.7, 1.8, 0.9, LAYER.window, NONE);
  },
};

/** Highest point of each model, for culling. */
export const INFILL_HEIGHT: Record<InfillKind, number> = {
  tileHouse1: 6, tileHouse2: 9.2, gableHouse: 5.2, flatHouse1: 6, flatHouse2: 9.2, shopRow1: 5.7, shopRow2: 9.5, showroom: 7.5, shed: 6.4,
};

export function buildInfillModels(): Array<{ near: THREE.BufferGeometry; far: THREE.BufferGeometry }> {
  return INFILL_KINDS.map((kind) => {
    const [w, d] = INFILL_SIZE[kind];
    const make = (fine: boolean): THREE.BufferGeometry => {
      const m = new Shell(fine);
      BUILD[kind](m, w, d);
      return m.geometry();
    };
    return { near: make(true), far: make(false) };
  });
}

/** Unit square on the ground, from the front of a shop (z = 0) towards the road (z = 1). */
export function buildForecourt(): THREE.BufferGeometry {
  const m = new Shell(true);
  m.quad([-0.5, 0, 1], [0.5, 0, 1], [0.5, 0, 0], [-0.5, 0, 0], LAYER.paving, NONE);
  return m.geometry();
}

// --- Textures -------------------------------------------------------------------------------

/** Pixels along each side of a layer. */
export const LAYER_PX = 256;
const SIZE = LAYER_PX;

/** Generic trades only, so that no real business appears. */
const SIGNS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['BAKERY & COOL BAR', 'ബേക്കറി', '#b3261e', '#fff4d6'], ['MEDICALS', 'മെഡിക്കൽസ്', '#0b6e4f', '#ffffff'],
  ['TYRES & WHEEL ALIGNMENT', 'ടയർ', '#f2b705', '#1c1c1c'], ['HARDWARE & PAINTS', 'ഹാർഡ്‌വെയർ', '#1d4e89', '#ffffff'],
  ['HOTEL · MEALS READY', 'ഹോട്ടൽ', '#e9e4d4', '#a11d1d'], ['TEA STALL', 'ചായക്കട', '#7a1f3d', '#ffe9b0'],
  ['MOBILE SERVICE', 'മൊബൈൽ', '#111d4a', '#5fd0ff'], ['AUTO SPARES', 'ഓട്ടോ സ്പെയേഴ്സ്', '#d9480f', '#ffffff'],
  ['TILES & SANITARY', 'ടൈൽസ്', '#e8eef2', '#17456b'], ['STATIONERY · PHOTOSTAT', 'സ്റ്റേഷനറി', '#ffd43b', '#23307a'],
  ['VEGETABLES & FRUITS', 'പച്ചക്കറി', '#2b8a3e', '#fff9db'], ['FURNITURE', 'ഫർണിച്ചർ', '#5b3a1e', '#ffe3b3'],
  ['ELECTRICALS', 'ഇലക്ട്രിക്കൽസ്', '#f8f9fa', '#c2255c'], ['WORKSHOP', 'വർക്ക്ഷോപ്പ്', '#343a40', '#ffd43b'],
  ['SUPER MARKET', 'സൂപ്പർ മാർക്കറ്റ്', '#c92a2a', '#ffffff'], ['TEXTILES', 'തുണിക്കട', '#862e9c', '#ffffff'],
];

/** Draws one layer: colour on `c`, light and gloss mask in white on `m`. Canvas y runs downwards. */
export type Painter = (c: CanvasRenderingContext2D, m: CanvasRenderingContext2D, rnd: () => number) => void;

export function speckle(c: CanvasRenderingContext2D, rnd: () => number, n: number, size: number, strength: number): void {
  for (let i = 0; i < n; i++) {
    const a = strength * rnd();
    c.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(30,28,24,${a})`;
    const s = size * (0.4 + rnd());
    c.fillRect(rnd() * SIZE, rnd() * SIZE, s, s);
  }
}

export function fill(c: CanvasRenderingContext2D, colour: string, x = 0, y = 0, w = SIZE, h = SIZE): void {
  c.fillStyle = colour;
  c.fillRect(x, y, w, h);
}

/** One painter for each layer; the surveyed front row borrows some of them. */
export const PAINT: Painter[] = [];
PAINT[LAYER.plaster] = (c, _m, rnd) => {
  fill(c, '#f1efe9');
  speckle(c, rnd, 900, 5, 0.05);
  for (let i = 0; i < 34; i++) {
    // Rain streaks; full height, so that the layer repeats without a seam.
    fill(c, `rgba(70,66,56,${0.01 + 0.03 * rnd()})`, rnd() * SIZE, 0, 2 + rnd() * 9, SIZE);
  }
};
PAINT[LAYER.tile] = (c, _m, rnd) => {
  fill(c, '#d9d2cc');
  const [rows, cols] = [8, 12];
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const [x, y, w, h] = [(k * SIZE) / cols, (r * SIZE) / rows, SIZE / cols, SIZE / rows];
      const v = 150 + rnd() * 95;
      fill(c, `rgb(${v},${v * 0.97},${v * 0.94})`, x, y, w + 1, h + 1);
      fill(c, 'rgba(20,14,10,0.42)', x, y, 3, h);
      fill(c, 'rgba(255,250,240,0.3)', x + w * 0.45, y, 4, h);
      fill(c, 'rgba(15,10,8,0.55)', x, y + h - 5, w + 1, 5);
    }
  }
  speckle(c, rnd, 260, 9, 0.16);
};
PAINT[LAYER.terrace] = (c, _m, rnd) => {
  fill(c, '#8f8d86');
  speckle(c, rnd, 1400, 7, 0.09);
  for (let i = 0; i < 14; i++) {
    const [x, y, r] = [40 + rnd() * 176, 40 + rnd() * 176, 12 + rnd() * 28];
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(38,40,36,0.3)');
    g.addColorStop(1, 'rgba(38,40,36,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
};
PAINT[LAYER.sheet] = (c, _m, rnd) => {
  for (let x = 0; x < SIZE; x++) {
    const v = 206 + 40 * Math.sin((x / SIZE) * Math.PI * 2 * 12);
    fill(c, `rgb(${v},${v},${v})`, x, 0, 1, SIZE);
  }
  for (let i = 0; i < 26; i++) fill(c, `rgba(110,62,30,${0.05 + 0.12 * rnd()})`, rnd() * SIZE, 0, 2 + rnd() * 9, SIZE);
  fill(c, 'rgba(20,20,20,0.3)', 0, 0, SIZE, 3);
};
PAINT[LAYER.window] = (c, m, rnd) => {
  fill(c, '#e9e5da');
  fill(c, '#5c3d26', 12, 12, 232, 232);
  for (let i = 0; i < 3; i++) {
    const x = 22 + i * 74;
    const g = c.createLinearGradient(0, 22, 0, 234);
    g.addColorStop(0, '#22333d');
    g.addColorStop(1, '#3a4f59');
    c.fillStyle = g;
    c.fillRect(x, 22, 64, 212);
    fill(m, '#ffffff', x, 22, 64, 212);
    // Curtain and grille.
    fill(c, `rgba(190,170,140,${0.15 + 0.25 * rnd()})`, x, 22, 18, 212);
    for (let y = 44; y < 232; y += 27) {
      fill(c, '#d5d2c8', x, y, 64, 3);
      fill(m, '#000000', x, y, 64, 3);
    }
  }
};
PAINT[LAYER.door] = (c, _m) => {
  fill(c, '#ddd6c8');
  fill(c, '#4a2c18', 18, 10, 220, 246);
  for (const x of [32, 134]) {
    for (const [y, h] of [[26, 92], [134, 108]]) {
      fill(c, '#2f1a0d', x, y, 88, h);
      fill(c, '#69411f', x + 7, y + 7, 74, h - 14);
    }
  }
  fill(c, '#cda434', 122, 128, 9, 16);
};
PAINT[LAYER.shutter] = (c, _m, rnd) => {
  for (let y = 0; y < SIZE; y += 12) {
    fill(c, '#d4d6d6', 0, y, SIZE, 12);
    fill(c, 'rgba(255,255,255,0.55)', 0, y + 1, SIZE, 3);
    fill(c, 'rgba(20,24,28,0.45)', 0, y + 9, SIZE, 3);
  }
  for (let i = 0; i < 18; i++) fill(c, `rgba(80,50,30,${0.04 + 0.1 * rnd()})`, rnd() * SIZE, 0, 2 + rnd() * 12, SIZE);
  fill(c, '#5a5d60', 0, 0, 10, SIZE);
  fill(c, '#5a5d60', SIZE - 10, 0, 10, SIZE);
  fill(c, '#3b3e42', 0, SIZE - 12, SIZE, 12);
};
PAINT[LAYER.shopfront] = (c, m, rnd) => {
  fill(c, '#3a332b');
  fill(m, '#9a9a9a');
  const goods = ['#d9480f', '#f2b705', '#2b8a3e', '#1d4e89', '#e9e4d4', '#c2255c', '#74c0fc', '#8a5a2b'];
  for (let r = 0; r < 5; r++) {
    const y = 28 + r * 34;
    for (let x = 14; x < 238; ) {
      const w = 7 + rnd() * 16;
      const h = 14 + rnd() * 13;
      fill(c, goods[Math.floor(rnd() * goods.length)], x, y + 28 - h, w, h);
      x += w + 1 + rnd() * 5;
    }
    fill(c, '#8a7a63', 8, y + 28, 240, 4);
  }
  // Tube light above, counter below.
  fill(c, '#f6f4e6', 40, 10, 176, 7);
  fill(m, '#ffffff', 40, 10, 176, 7);
  fill(c, '#7a6348', 20, 200, 150, 56);
  fill(c, '#a98c68', 16, 196, 158, 8);
  fill(m, '#404040', 16, 196, 158, 60);
};
PAINT[LAYER.glazing] = (c, m, rnd) => {
  const g = c.createLinearGradient(0, 0, 0, SIZE);
  g.addColorStop(0, '#43606c');
  g.addColorStop(1, '#26363e');
  c.fillStyle = g;
  c.fillRect(0, 0, SIZE, SIZE);
  fill(m, '#ffffff');
  for (let i = 0; i < 5; i++) fill(c, `rgba(210,205,190,${0.12 + 0.2 * rnd()})`, 20 + rnd() * 190, 130 + rnd() * 50, 18 + rnd() * 34, 80);
  for (const [x, y, w, h] of [[0, 0, SIZE, 9], [0, SIZE - 12, SIZE, 12], [0, 0, 8, SIZE], [SIZE - 8, 0, 8, SIZE], [124, 0, 8, SIZE], [0, 70, SIZE, 7]]) {
    fill(c, '#b9bec2', x, y, w, h);
    fill(m, '#000000', x, y, w, h);
  }
};
PAINT[LAYER.dark] = (c, _m, rnd) => {
  fill(c, '#1b1c1d');
  speckle(c, rnd, 200, 14, 0.06);
};
PAINT[LAYER.paving] = (c, _m, rnd) => {
  fill(c, '#8c7d68');
  speckle(c, rnd, 2200, 5, 0.12);
  for (let i = 0; i < 16; i++) {
    const [x, y, r] = [45 + rnd() * 166, 45 + rnd() * 166, 14 + rnd() * 30];
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const tone = rnd() > 0.5 ? '116,84,58' : '64,62,58';
    g.addColorStop(0, `rgba(${tone},0.34)`);
    g.addColorStop(1, `rgba(${tone},0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
};
for (let l = 0; l < SIGN_LAYERS; l++) {
  PAINT[LAYER.sign + l] = (c, m) => {
    const h = SIZE / SIGNS_PER_LAYER;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < SIGNS_PER_LAYER; i++) {
      const [latin, malayalam, back, ink] = SIGNS[l * SIGNS_PER_LAYER + i];
      fill(c, back, 0, i * h, SIZE, h);
      fill(m, '#8c8c8c', 0, i * h, SIZE, h);
      c.fillStyle = ink;
      c.font = '700 27px "Noto Sans Malayalam", "Malayalam MN", sans-serif';
      c.fillText(malayalam, SIZE / 2, i * h + 21, SIZE - 20);
      c.font = '800 19px Inter, Arial, sans-serif';
      c.fillText(latin, SIZE / 2, i * h + 48, SIZE - 20);
    }
  };
}

/** All layers in one array texture; alpha marks glass and whatever glows at night. */
export function makeInfillTexture(): THREE.DataArrayTexture {
  return makeLayerTexture(PAINT, 4200);
}

export function makeLayerTexture(painters: readonly Painter[], seed: number): THREE.DataArrayTexture {
  const count = painters.length;
  const data = new Uint8Array(SIZE * SIZE * 4 * count);
  const canvas = (): CanvasRenderingContext2D => {
    const el = document.createElement('canvas');
    el.width = el.height = SIZE;
    return el.getContext('2d', { willReadFrequently: true })!;
  };
  const [colour, mask] = [canvas(), canvas()];
  for (let l = 0; l < count; l++) {
    fill(mask, '#000000');
    painters[l](colour, mask, seededRandom(seed + l));
    const c = colour.getImageData(0, 0, SIZE, SIZE).data;
    const m = mask.getImageData(0, 0, SIZE, SIZE).data;
    for (let y = 0; y < SIZE; y++) {
      // Array textures are not flipped on upload, so turn the rows over here: v = 0 is the bottom.
      const from = (SIZE - 1 - y) * SIZE * 4;
      const to = (l * SIZE + y) * SIZE * 4;
      for (let x = 0; x < SIZE * 4; x += 4) {
        data[to + x] = c[from + x];
        data[to + x + 1] = c[from + x + 1];
        data[to + x + 2] = c[from + x + 2];
        data[to + x + 3] = m[from + x];
      }
    }
  }
  const tex = new THREE.DataArrayTexture(data, SIZE, SIZE, count);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
