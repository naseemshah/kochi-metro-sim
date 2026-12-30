// SPDX-License-Identifier: GPL-3.0-or-later
//
// Helpers for buildings that stand on a mapped ground plan: walls, roofs, slabs, wall panels, cut-out
// signs and lit windows. Used by malls.ts and brandSites.ts.
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import { GeoBatch, at, canvasTexture, seededRandom, type PathLike } from './geoKit';
import { byWeather, rainOf } from '../sim/weather';

export type Pt = readonly [number, number];
export type Ctx = CanvasRenderingContext2D;
export type Zone = { x: number; z: number; r: number };

/** Circles that cover some ground plans, to keep mapped, invented and planted things off them. */
export function zonesFor(polys: ReadonlyArray<readonly Pt[]>): Zone[] {
  const out: Zone[] = [];
  for (const poly of polys) {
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
export interface Edge {
  len: number;
  /** +X to the right along the wall, +Y up, +Z out; the origin is the middle of the wall's foot. */
  m: THREE.Matrix4;
}

export function edgesOf(poly: readonly Pt[]): Edge[] {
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
export function grow(poly: readonly Pt[], d: number): Pt[] {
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

/** Follows mapped points by distance; its sideways direction turns smoothly from one to the next. */
export function polyPath(pts: readonly Pt[], heightAt: (s: number) => number = () => 0): PathLike & { length: number } {
  const at0 = [0];
  for (let i = 1; i < pts.length; i++) at0.push(at0[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const n = pts.length - 1;
  const dir = pts.map((_, i) => {
    const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(n, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  });
  return {
    length: at0[n],
    sampleAt: (s) => {
      let i = 0;
      while (i < n - 1 && s > at0[i + 1]) i++;
      const t = (s - at0[i]) / (at0[i + 1] - at0[i]);
      const [tx, tz] = [0, 1].map((k) => dir[i][k] + (dir[i + 1][k] - dir[i][k]) * Math.min(1, Math.max(0, t)));
      const l = Math.hypot(tx, tz);
      return {
        x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, y: heightAt(s), z: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t,
        rx: -tz / l, rz: tx / l,
      };
    },
  };
}

export const PLANE = new THREE.PlaneGeometry(1, 1);

/** Flat panel on a wall, `x` metres right of its middle, bottom at `y`. UVs in tiles, or 0 to 1. */
export function panel(b: GeoBatch, key: string, e: Edge, x: number, y: number, w: number, h: number, out: number, tile?: [number, number]): void {
  const g = PLANE.clone();
  if (tile) {
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * (w / tile[0]), uv.getY(i) * (h / tile[1]));
  }
  b.add(key, g, e.m.clone().multiply(at(x, y + h / 2, out)).scale(new THREE.Vector3(w, h, 1)));
  g.dispose();
}

export function walls(b: GeoBatch, key: string, poly: readonly Pt[], y0: number, y1: number, tile: [number, number]): void {
  for (const e of edgesOf(poly)) panel(b, key, e, 0, y0, e.len, y1 - y0, 0, tile);
}

export function roof(b: GeoBatch, key: string, poly: readonly Pt[], y: number, up = true): void {
  const g = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, up ? -z : z))));
  g.rotateX(up ? -Math.PI / 2 : Math.PI / 2);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 8, uv.getY(i) / 8);
  b.add(key, g, at(0, y, 0));
  g.dispose();
}

/** A slab with an edge all round: cornices, canopies, parapet caps. */
export function slab(b: GeoBatch, key: string, poly: readonly Pt[], y0: number, y1: number): void {
  walls(b, key, poly, y0, y1, [4, 4]);
  roof(b, key, poly, y1);
  roof(b, key, poly, y0, false);
}

/** The wall that looks most directly at a point, long walls first. */
export function facing(edges: readonly Edge[], x: number, z: number, minLen = 8): Edge {
  let best = edges[0];
  let score = -Infinity;
  for (const e of edges) {
    if (e.len < minLen) continue;
    const m = e.m.elements;
    const dx = x - m[12];
    const dz = z - m[14];
    const v = (dx * m[8] + dz * m[10]) / Math.hypot(dx, dz) + e.len * 0.002;
    if (v > score) {
      score = v;
      best = e;
    }
  }
  return best;
}

export function word(ctx: Ctx, text: string, x: number, y: number, font: string, color: string, spacing = 0): void {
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

export function grain(ctx: Ctx, w: number, h: number, n: number, a: number, seed: number): void {
  const rand = seededRandom(seed);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(40,25,10,${a})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 9);
  }
}

export function curtain(glass: string, frame: string, cols: number, rows: number, lit: boolean, seed: number): (ctx: Ctx) => void {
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

/** Materials for one set of sites, with the day, rain and night glow of each. */
export class SiteMaterials {
  readonly mats: Record<string, THREE.Material> = {};
  private readonly textures: THREE.Texture[] = [];
  private readonly glow: Array<{ m: THREE.MeshStandardMaterial; day: number; wet: number; night: number }> = [];

  readonly tex = (w: number, h: number, draw: (c: Ctx) => void, repeat = false): THREE.CanvasTexture => {
    const t = canvasTexture(w, h, draw, repeat);
    this.textures.push(t);
    return t;
  };

  readonly std = (p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial(p);

  readonly lit = (m: THREE.MeshStandardMaterial, day: number, wet: number, night: number, hex = 0xffffff): THREE.MeshStandardMaterial => {
    m.emissive.setHex(hex);
    this.glow.push({ m, day, wet, night });
    return m;
  };

  /** Cut-out letters and logos, lit from inside at night. */
  readonly letters = (w: number, h: number, draw: (c: Ctx) => void, night = 0.9): THREE.MeshStandardMaterial => {
    const map = this.tex(w, h, draw);
    return this.lit(this.std({ map, emissiveMap: map, transparent: true, alphaTest: 0.35, roughness: 0.5 }), 0.08, 0.25, night);
  };

  readonly glass = (glass: string, frame: string, cols: number, rows: number, seed: number): THREE.MeshStandardMaterial =>
    this.lit(
      this.std({
        map: this.tex(256, 256, curtain(glass, frame, cols, rows, false, seed), true),
        emissiveMap: this.tex(256, 256, curtain(glass, frame, cols, rows, true, seed), true),
        roughness: 0.18,
        metalness: 0.55,
      }),
      0, 0.25, 0.8
    );

  setWeather(mode: WeatherMode, wet = rainOf(mode)): void {
    for (const g of this.glow) g.m.emissiveIntensity = byWeather(mode, wet, g.day, g.wet, g.night);
  }

  dispose(): void {
    Object.values(this.mats).forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }
}
