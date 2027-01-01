// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { STAIN, reachAt, type Stain } from './rainStains';
import type { TrackSpline } from '../sim/spline';

const from = new THREE.Color();
const to = new THREE.Color();
/** Gives `target` a colour on the way from one to another. */
export const mixHex = (target: THREE.Color, a: number, b: number, k: number): THREE.Color => target.lerpColors(from.setHex(a), to.setHex(b), k);

/** Anything that can be followed by distance: the metro track, or a railway line beside it. */
export interface PathLike {
  sampleAt: (s: number) => { x: number; y: number; z: number; rx: number; rz: number };
}

/** Cross-section points as [right, up] in metres. Closed sections run clockwise seen from behind. */
export type Profile = Array<[number, number]>;

export interface RibbonOptions {
  closed?: boolean;
  /** Lateral shift of the whole section from the driving track, by chainage. */
  offset?: (s: number) => number;
  /** Texture tiles per metre across and along. */
  uv?: [number, number];
  /** Close the two ends of a closed section. */
  caps?: boolean;
  color?: number;
  /** Where the texture starts across the section, in tiles; by chainage if the section's first edge moves. */
  u0?: number | ((s: number) => number);
  /** Chainage where the texture starts along the sweep. */
  v0?: number;
  /** Rain runs down the upright faces from the section's top edge, this many metres at most. */
  rainRunM?: number;
}

interface Bucket {
  pos: number[];
  nor: number[];
  uv: number[];
  col: number[];
  idx: number[];
  /** Only on pieces that the rain has marked. */
  stain?: number[];
}

const UP = new THREE.Vector3(0, 1, 0);
const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const vC = new THREE.Vector3();
const tmpColor = new THREE.Color();
const nMat = new THREE.Matrix3();

/**
 * Local frame on the track: +X right, +Y up, +Z back towards a train approaching from Aluva,
 * so a plain PlaneGeometry faces an oncoming driver.
 */
export function frameAt(spline: PathLike, s: number, right = 0, up = 0, yaw = 0): THREE.Matrix4 {
  const p = spline.sampleAt(s);
  const m = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(p.rx, 0, p.rz),
    UP,
    new THREE.Vector3(-p.rz, 0, p.rx)
  );
  m.setPosition(p.x + p.rx * right, p.y + up, p.z + p.rz * right);
  if (yaw !== 0) m.multiply(new THREE.Matrix4().makeRotationY(yaw));
  return m;
}

export function at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeRotationFromEuler(new THREE.Euler(rx, ry, rz))
    .setPosition(x, y, z);
}

/** Chainages for a ribbon: coarse on straights, fine enough on curves to stay within ~2 cm. */
export function ribbonSteps(spline: TrackSpline, from: number, to: number, coarse = 10): number[] {
  const out = [from];
  let s = from;
  while (s < to - 0.01) {
    const r = Math.min(spline.sampleAt(s).radius, spline.sampleAt(Math.min(to, s + coarse)).radius);
    s = Math.min(to, s + Math.min(coarse, r < 260 ? 4 : r < 900 ? 5 : coarse));
    out.push(s);
  }
  return out;
}

/** Collects many small shapes into one mesh per material, which is what keeps draw calls low. */
export class GeoBatch {
  private readonly buckets = new Map<string, Bucket>();

  private bucket(key: string): Bucket {
    let b = this.buckets.get(key);
    if (!b) {
      b = { pos: [], nor: [], uv: [], col: [], idx: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  private vert(b: Bucket, p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color): number {
    b.pos.push(p.x, p.y, p.z);
    b.nor.push(n.x, n.y, n.z);
    b.uv.push(u, v);
    b.col.push(c.r, c.g, c.b);
    return b.pos.length / 3 - 1;
  }

  /** How many corners the pieces of this material have so far. */
  count(key: string): number {
    return (this.buckets.get(key)?.pos.length ?? 0) / 3;
  }

  /** Marks the corners added since `from`. */
  stain(key: string, from: number, at: (p: THREE.Vector3, n: THREE.Vector3, i: number) => Stain): this {
    const b = this.bucket(key);
    for (let i = from; i < b.pos.length / 3; i++) this.mark(b, i, at(vA.fromArray(b.pos, i * 3), vB.fromArray(b.nor, i * 3), i - from));
    return this;
  }

  private mark(b: Bucket, i: number, stain: Stain): void {
    const list = (b.stain ??= []);
    while (list.length < i * 3) list.push(0);
    for (let k = 0; k < 3; k++) list[i * 3 + k] = stain[k];
  }

  /** Adds any geometry; its own vertex colours are kept unless `color` is given. */
  add(key: string, geo: THREE.BufferGeometry, m?: THREE.Matrix4, color?: number): this {
    const b = this.bucket(key);
    const base = b.pos.length / 3;
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const col = color === undefined ? geo.attributes.color : undefined;
    tmpColor.set(color ?? 0xffffff);
    if (m) nMat.getNormalMatrix(m);
    for (let i = 0; i < pos.count; i++) {
      vA.fromBufferAttribute(pos, i);
      vB.fromBufferAttribute(nor, i);
      if (m) {
        vA.applyMatrix4(m);
        vB.applyMatrix3(nMat).normalize();
      }
      b.pos.push(vA.x, vA.y, vA.z);
      b.nor.push(vB.x, vB.y, vB.z);
      b.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      if (col) b.col.push(col.getX(i), col.getY(i), col.getZ(i));
      else b.col.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
    const flip = m ? m.determinant() < 0 : false;
    const index = geo.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const a = index ? index.getX(i) : i;
      const c = index ? index.getX(i + 1) : i + 1;
      const d = index ? index.getX(i + 2) : i + 2;
      if (flip) b.idx.push(base + a, base + d, base + c);
      else b.idx.push(base + a, base + c, base + d);
    }
    return this;
  }

  /** Box centred on the frame's origin, with texture coordinates in metres. */
  box(key: string, w: number, h: number, d: number, m: THREE.Matrix4, color = 0xffffff): this {
    const b = this.bucket(key);
    const c = tmpColor.set(color);
    const X = w / 2;
    const Y = h / 2;
    const Z = d / 2;
    nMat.getNormalMatrix(m);
    const face = (n: [number, number, number], q: Array<[number, number, number]>, fu: number, fv: number) => {
      vB.set(n[0], n[1], n[2]).applyMatrix3(nMat).normalize();
      const uvs = [0, 0, fu, 0, fu, fv, 0, fv];
      const i0 = b.pos.length / 3;
      q.forEach((p, i) => {
        vA.set(p[0], p[1], p[2]).applyMatrix4(m);
        this.vert(b, vA, vB, uvs[i * 2], uvs[i * 2 + 1], c);
      });
      b.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    };
    face([0, 0, 1], [[-X, -Y, Z], [X, -Y, Z], [X, Y, Z], [-X, Y, Z]], w, h);
    face([0, 0, -1], [[X, -Y, -Z], [-X, -Y, -Z], [-X, Y, -Z], [X, Y, -Z]], w, h);
    face([1, 0, 0], [[X, -Y, Z], [X, -Y, -Z], [X, Y, -Z], [X, Y, Z]], d, h);
    face([-1, 0, 0], [[-X, -Y, -Z], [-X, -Y, Z], [-X, Y, Z], [-X, Y, -Z]], d, h);
    face([0, 1, 0], [[-X, Y, Z], [X, Y, Z], [X, Y, -Z], [-X, Y, -Z]], w, d);
    face([0, -1, 0], [[-X, -Y, -Z], [X, -Y, -Z], [X, -Y, Z], [-X, -Y, Z]], w, d);
    return this;
  }

  /** Straight member between two points, `w` wide and `h` deep. */
  beam(key: string, a: THREE.Vector3, b: THREE.Vector3, w: number, h = w, color = 0xffffff): this {
    const dir = vC.subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) return this;
    const z = dir.clone().divideScalar(len);
    const ref = Math.abs(z.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : UP;
    const x = new THREE.Vector3().crossVectors(ref, z).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    m.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    return this.box(key, w, h, len, m, color);
  }

  /** Sweeps a cross-section along the track. Edges stay crisp; the sweep direction is smooth. */
  ribbon(
    key: string,
    spline: PathLike,
    steps: number[],
    profile: Profile | ((s: number) => Profile),
    opts: RibbonOptions = {}
  ): this {
    const b = this.bucket(key);
    const [us, vs] = opts.uv ?? [0.25, 0.25];
    const c = tmpColor.set(opts.color ?? 0xffffff);
    const at0 = typeof profile === 'function' ? profile : () => profile;
    const n = at0(steps[0]).length;
    const segs = opts.closed ? n : n - 1;
    const base = b.pos.length / 3;
    steps.forEach((s) => {
      const pose = spline.sampleAt(s);
      const shift = opts.offset ? opts.offset(s) : 0;
      const pr = at0(s);
      const top = opts.rainRunM ? Math.max(...pr.map(([, u]) => u)) : 0;
      const start = typeof opts.u0 === 'function' ? opts.u0(s) : (opts.u0 ?? 0);
      let run = 0;
      for (let j = 0; j < segs; j++) {
        const [r0, u0] = pr[j];
        const [r1, u1] = pr[(j + 1) % n];
        const len = Math.hypot(r1 - r0, u1 - u0) || 1e-6;
        const nr = -(u1 - u0) / len;
        const nu = (r1 - r0) / len;
        vB.set(pose.rx * nr, nu, pose.rz * nr);
        for (const [r, u, d] of [[r0, u0, 0], [r1, u1, len]]) {
          vA.set(pose.x + pose.rx * (shift + r), pose.y + u, pose.z + pose.rz * (shift + r));
          const i = this.vert(b, vA, vB, start + (run + d) * us, (s - (opts.v0 ?? 0)) * vs, c);
          if (opts.rainRunM && Math.abs(nu) < 0.5) this.mark(b, i, [s, reachAt(top - u, opts.rainRunM), 0]);
        }
        run += len;
      }
    });
    const row = segs * 2;
    for (let i = 0; i < steps.length - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const a = base + i * row + j * 2;
        const d = a + row;
        b.idx.push(a, a + 1, d + 1, a, d + 1, d);
      }
    }
    if (opts.caps && opts.closed) {
      for (const [k, s] of [steps[0], steps[steps.length - 1]].entries()) {
        const pose = spline.sampleAt(s);
        const shift = opts.offset ? opts.offset(s) : 0;
        const pr = at0(s);
        const sgn = k === 0 ? -1 : 1;
        vB.set(-pose.rz * -sgn, 0, pose.rx * -sgn);
        const tris = THREE.ShapeUtils.triangulateShape(pr.map(([r, u]) => new THREE.Vector2(r, u)), []);
        const i0 = b.pos.length / 3;
        for (const [r, u] of pr) {
          vA.set(pose.x + pose.rx * (shift + r), pose.y + u, pose.z + pose.rz * (shift + r));
          this.vert(b, vA, vB, r * us, u * vs, c);
        }
        const cw = THREE.ShapeUtils.area(pr.map(([r, u]) => new THREE.Vector2(r, u))) < 0;
        for (const [p, q, t] of tris) {
          // (right, up) seen from behind is a right-handed view, so counter-clockwise faces the rear
          const rear = cw ? [p, t, q] : [p, q, t];
          if (k === 0) b.idx.push(i0 + rear[0], i0 + rear[1], i0 + rear[2]);
          else b.idx.push(i0 + rear[0], i0 + rear[2], i0 + rear[1]);
        }
      }
    }
    return this;
  }

  /** One BufferGeometry per material key. */
  geometries(withColor = false): Map<string, THREE.BufferGeometry> {
    const out = new Map<string, THREE.BufferGeometry>();
    for (const [key, b] of this.buckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      if (withColor) g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      if (b.stain) {
        while (b.stain.length < b.pos.length) b.stain.push(0);
        g.setAttribute(STAIN, new THREE.Float32BufferAttribute(b.stain, 3));
      }
      g.setIndex(b.idx);
      g.computeBoundingSphere();
      out.set(key, g);
    }
    return out;
  }

  /** Meshes parented under a new group. Dispose with `disposeGroup`. */
  build(materials: Record<string, THREE.Material>, noShadowKeys: string[] = []): THREE.Group {
    const group = new THREE.Group();
    for (const [key, g] of this.geometries(true)) {
      const mat = materials[key];
      if (!mat) throw new Error(`GeoBatch: no material "${key}"`);
      if (!(mat as THREE.MeshStandardMaterial).vertexColors) g.deleteAttribute('color');
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = !noShadowKeys.includes(key);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    group.matrixAutoUpdate = false;
    return group;
  }
}

export function disposeGroup(group: THREE.Object3D): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
}

/** Deterministic random numbers, so the same place always looks the same. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How sharp the player's display is beside a 4K one, 1 at most: text need not be drawn finer than it can show. */
export function screenSharpness(): number {
  if (typeof window === 'undefined' || !window.screen) return 0.6;
  const across = Math.max(window.screen.width, window.screen.height) * Math.min(window.devicePixelRatio || 1, 2);
  return Math.min(1, Math.max(0.6, across / 3840));
}

export function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  repeat = false
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
