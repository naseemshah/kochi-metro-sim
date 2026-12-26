// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Procedural plants. Broadleaf trees grow by space colonisation: points are scattered through a
 * crown shape and the branches grow towards them, which gives forks and spacing like those of a
 * real tree. Leaves are textured cards on the twigs, lit as if they were the crown's surface.
 *
 * Every geometry stands on y = 0, is in metres, and has position, normal, uv, color (baked shade)
 * and `sway` (how far the wind moves the vertex, 0 to about 1).
 */
import * as THREE from 'three';
import { atlasUv, type AtlasName } from './foliageTextures';
import { seededRandom } from './vegRandom';

export type TreeSpecies = 'rainTree' | 'mango' | 'jackfruit' | 'gulmohar' | 'coconut' | 'areca';
export type FarShape = 'umbrella' | 'dome' | 'palm';

export interface TreeModel {
  /** Crown radius at scale 1: the clearance the tree needs. */
  crownR: number;
  heightM: number;
  far: FarShape;
  near: THREE.BufferGeometry;
  mid: THREE.BufferGeometry;
}

export interface PlantLibrary {
  trees: Record<TreeSpecies, TreeModel>;
  far: Record<FarShape, THREE.BufferGeometry>;
  /** Unit-sized grounds for scaling the far shapes. */
  farSize: Record<FarShape, { crownR: number; heightM: number }>;
  grove: THREE.BufferGeometry;
  shrub: THREE.BufferGeometry;
  banana: THREE.BufferGeometry;
  dispose(): void;
}

const UP = new THREE.Vector3(0, 1, 0);
type Rng = () => number;

class MeshBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly sway: number[] = [];
  readonly idx: number[] = [];

  vertex(p: THREE.Vector3, n: THREE.Vector3, uv: [number, number], shade: number, sway: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(uv[0], uv[1]);
    this.col.push(shade, shade, shade);
    this.sway.push(sway);
    return this.sway.length - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Tapered tube through `points`. */
function addTube(
  m: MeshBuilder,
  points: THREE.Vector3[],
  radii: number[],
  sides: number,
  swayAt: (p: THREE.Vector3) => number,
  shade = 0.9,
  texture: AtlasName = 'bark'
): void {
  const dir = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3();
  let prev: number[] = [];
  points.forEach((p, i) => {
    dir.subVectors(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
    a.set(1, 0, 0).addScaledVector(dir, -dir.x);
    if (a.lengthSq() < 0.05) a.set(0, 0, 1).addScaledVector(dir, -dir.z);
    a.normalize();
    b.crossVectors(dir, a);
    const ring: number[] = [];
    for (let k = 0; k <= sides; k++) {
      const t = (k / sides) * Math.PI * 2;
      n.copy(a).multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
      ring.push(
        m.vertex(p.clone().addScaledVector(n, radii[i]), n, atlasUv(texture, k / sides, i % 2 ? 1 : 0), shade, swayAt(p))
      );
    }
    for (let k = 0; k < sides && i > 0; k++) m.quad(prev[k], ring[k], ring[k + 1], prev[k + 1]);
    prev = ring;
  });
}

/** Square leaf card facing `facing`; its normals come from `lit`, not from the card itself. */
function addCard(
  m: MeshBuilder,
  c: THREE.Vector3,
  facing: THREE.Vector3,
  size: number,
  roll: number,
  tex: AtlasName,
  lit: (p: THREE.Vector3, out: THREE.Vector3) => number,
  sway: number
): void {
  const r = new THREE.Vector3().crossVectors(Math.abs(facing.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : UP, facing).normalize();
  const u = new THREE.Vector3().crossVectors(facing, r);
  const right = r.clone().multiplyScalar(Math.cos(roll)).addScaledVector(u, Math.sin(roll));
  const up = u.multiplyScalar(Math.cos(roll)).addScaledVector(r, -Math.sin(roll));
  const n = new THREE.Vector3();
  const v = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) => {
    const p = c.clone().addScaledVector(right, x * size * 0.5).addScaledVector(up, y * size * 0.5);
    const shade = lit(p, n);
    return m.vertex(p, n, atlasUv(tex, (x + 1) / 2, (1 - y) / 2), shade, sway);
  });
  m.quad(v[0], v[1], v[2], v[3]);
}

interface CrownSpec {
  seed: number;
  heightM: number;
  crownR: number;
  /** Height at which the crown starts. */
  baseM: number;
  trunkR: number;
  /** Relative radius of the crown at height t (0 at its base, 1 at its top). */
  profile: (t: number) => number;
  /** 0 fills the crown with branches, 1 keeps them to its outer shell. */
  shell: number;
  /** How flat the leaf cards lie: 0 upright, 1 level. */
  layered: number;
  cardM: number;
  cards: number;
  leaf: AtlasName;
  flower?: { texture: AtlasName; share: number };
  fruit?: number;
}

interface Node {
  p: THREE.Vector3;
  parent: number;
  kids: number[];
  r: number;
}

function growSkeleton(spec: CrownSpec, rnd: Rng): Node[] {
  const depth = spec.heightM - spec.baseM;
  const lobes = 3 + Math.floor(rnd() * 3);
  const phase = rnd() * 6.28;
  const points: THREE.Vector3[] = [];
  while (points.length < 240) {
    const t = rnd();
    const a = rnd() * Math.PI * 2;
    const edge = spec.profile(t) * (0.88 + 0.14 * Math.sin(a * lobes + phase + t * 2));
    const d = edge * Math.pow(rnd(), 0.5 * (1 - spec.shell) + 0.12);
    points.push(new THREE.Vector3(Math.cos(a) * d * spec.crownR, spec.baseM + t * depth, Math.sin(a) * d * spec.crownR));
  }

  const step = 0.09 * Math.max(spec.crownR, depth);
  const nodes: Node[] = [{ p: new THREE.Vector3(), parent: -1, kids: [], r: 0 }];
  const add = (p: THREE.Vector3, parent: number): void => {
    nodes[parent].kids.push(nodes.length);
    nodes.push({ p, parent, kids: [], r: 0 });
  };
  const leanX = (rnd() - 0.5) * 0.16;
  const leanZ = (rnd() - 0.5) * 0.16;
  const trunkTop = spec.baseM + depth * 0.12;
  for (let y = step; y < trunkTop; y += step) {
    add(new THREE.Vector3(leanX * y + Math.sin(y * 0.9) * 0.07, y, leanZ * y + Math.cos(y * 0.8) * 0.07), nodes.length - 1);
  }

  const alive = new Set(points.keys());
  const reach = Math.max(spec.crownR, depth) * 1.6;
  const pull = new Map<number, THREE.Vector3>();
  const dir = new THREE.Vector3();
  for (let iter = 0; iter < 40 && alive.size > 0 && nodes.length < 520; iter++) {
    pull.clear();
    for (const i of alive) {
      let best = -1;
      let bestD = reach * reach;
      for (let k = Math.max(0, Math.floor(trunkTop / step) - 3); k < nodes.length; k++) {
        const d = nodes[k].p.distanceToSquared(points[i]);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      if (best < 0) continue;
      if (bestD < step * step * 2.4) {
        alive.delete(i);
        continue;
      }
      dir.subVectors(points[i], nodes[best].p).normalize();
      const sum = pull.get(best);
      if (sum) sum.add(dir);
      else pull.set(best, dir.clone());
    }
    for (const [k, sum] of pull) {
      sum.normalize();
      sum.x += (rnd() - 0.5) * 0.35;
      sum.y += (rnd() - 0.35) * 0.3;
      sum.z += (rnd() - 0.5) * 0.35;
      add(nodes[k].p.clone().addScaledVector(sum.normalize(), step), k);
    }
  }

  // Pipe model: a branch is as thick as the twigs it feeds.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    n.r = n.kids.length ? Math.pow(n.kids.reduce((s, k) => s + Math.pow(nodes[k].r, 2.2), 0), 1 / 2.2) : 1;
  }
  const k = spec.trunkR / nodes[0].r;
  for (const n of nodes) n.r *= k;
  return nodes;
}

function addBranches(m: MeshBuilder, nodes: Node[], minR: number, sides: number, swayAt: (p: THREE.Vector3) => number): void {
  const starts: Array<[number, number]> = [[0, -1]];
  while (starts.length) {
    const [first, from] = starts.pop()!;
    const pts: THREE.Vector3[] = [];
    const radii: number[] = [];
    if (from >= 0) {
      pts.push(nodes[from].p);
      radii.push(Math.min(nodes[from].r * 0.8, nodes[first].r * 1.25));
    }
    let i = first;
    let count = 0;
    for (;;) {
      const n = nodes[i];
      const next = n.kids.reduce((best, k) => (best < 0 || nodes[k].r > nodes[best].r ? k : best), -1);
      for (const k of n.kids) if (k !== next && nodes[k].r > minR) starts.push([k, i]);
      const last = next < 0 || nodes[next].r < minR;
      // Every other ring is enough for the curve; trunk flare at the root.
      if (last || count % 2 === 0) {
        pts.push(n.p);
        radii.push(i === 0 ? n.r * 1.5 : n.r);
      }
      count++;
      if (last) break;
      i = next;
    }
    if (pts.length > 1) addTube(m, pts, radii, radii[0] > 0.16 ? sides : 3, swayAt);
  }
}

/** Orders candidate twigs so that any prefix is spread evenly over the crown. */
function spreadOrder(points: THREE.Vector3[], count: number): THREE.Vector3[] {
  const best = points.map(() => Infinity);
  const out: THREE.Vector3[] = [];
  let cur = points.reduce((hi, p, i) => (p.y > points[hi].y ? i : hi), 0);
  while (out.length < Math.min(count, points.length)) {
    out.push(points[cur]);
    best[cur] = -1;
    let next = 0;
    for (let i = 0; i < points.length; i++) {
      if (best[i] < 0) continue;
      best[i] = Math.min(best[i], points[i].distanceToSquared(points[cur]));
      if (best[i] > best[next]) next = i;
    }
    cur = next;
  }
  return out;
}

function makeBroadleaf(spec: CrownSpec): { near: THREE.BufferGeometry; mid: THREE.BufferGeometry; far: THREE.BufferGeometry } {
  const rnd = seededRandom(spec.seed);
  const nodes = growSkeleton(spec, rnd);
  const depth = spec.heightM - spec.baseM;
  const core = new THREE.Vector3(0, spec.baseM + depth * 0.25, 0);
  const swayAt = (p: THREE.Vector3): number => Math.pow(Math.max(0, p.y / spec.heightM), 2) * 0.55;
  const twigs = nodes.filter((n) => n.p.y > spec.baseM * 0.9 && n.kids.length < 2).map((n) => n.p);
  const anchors = spreadOrder(twigs, spec.cards);

  const lit = (p: THREE.Vector3, out: THREE.Vector3): number => {
    out.subVectors(p, core);
    out.y *= spec.crownR / depth;
    const outer = Math.min(1, out.length() / spec.crownR);
    out.normalize();
    out.y += 0.3;
    out.normalize();
    const high = Math.max(0, Math.min(1, (p.y - spec.baseM) / depth));
    return 0.42 + 0.34 * outer * outer + 0.32 * high;
  };

  const leaves = (m: MeshBuilder, count: number, size: number): void => {
    const r2 = seededRandom(spec.seed + 1);
    const face = new THREE.Vector3();
    for (let i = 0; i < Math.min(count, anchors.length); i++) {
      const c = anchors[i].clone();
      face.subVectors(c, core).normalize();
      face.x += (r2() - 0.5) * 1.1;
      face.z += (r2() - 0.5) * 1.1;
      face.y += (r2() - 0.5) * 0.7 + spec.layered * 1.4;
      face.normalize();
      c.y = Math.max(c.y + size * 0.05, size * 0.5);
      const s = size * (0.8 + r2() * 0.45);
      const flower = spec.flower && r2() < spec.flower.share && c.y > spec.baseM + depth * 0.45;
      addCard(m, c, face, s, r2() * 6.28, flower ? spec.flower!.texture : spec.leaf, lit, swayAt(c) + 0.25);
    }
  };

  const near = new MeshBuilder();
  addBranches(near, nodes, spec.trunkR * 0.21, 6, swayAt);
  leaves(near, spec.cards, spec.cardM);
  if (spec.fruit) {
    for (let i = 0; i < spec.fruit; i++) {
      const y = 1.2 + rnd() * (spec.baseM + 0.8);
      const a = rnd() * 6.28;
      const c = new THREE.Vector3(Math.cos(a) * (spec.trunkR + 0.16), y, Math.sin(a) * (spec.trunkR + 0.16));
      addTube(near, [-0.26, 0, 0.26].map((o) => c.clone().setY(y + o)), [0.03, 0.17, 0.03], 4, () => 0, 0.75, 'creeper');
    }
  }

  const mid = new MeshBuilder();
  addBranches(mid, nodes, spec.trunkR * 0.42, 4, swayAt);
  leaves(mid, Math.round(spec.cards * 0.3), spec.cardM * 1.62);

  const far = new MeshBuilder();
  addTube(far, [new THREE.Vector3(), new THREE.Vector3(0, spec.baseM + depth * 0.4, 0)], [spec.trunkR, spec.trunkR * 0.7], 3, () => 0);
  leaves(far, 13, spec.cardM * 2.5);
  return { near: near.build(), mid: mid.build(), far: far.build() };
}

interface PalmSpec {
  seed: number;
  heightM: number;
  trunkR: number;
  bend: number;
  fronds: number;
  frondM: number;
  frondHalfW: number;
  /** Elevation of the youngest and the oldest frond, in radians. */
  top: number;
  low: number;
  texture: AtlasName;
  dead: number;
  nuts: number;
  shaft: boolean;
}

/** One arching frond with its leaflets folded down on both sides of the midrib. */
function addFrond(
  m: MeshBuilder,
  crown: THREE.Vector3,
  yaw: number,
  elev: number,
  spec: { frondM: number; frondHalfW: number; texture: AtlasName },
  segs: number,
  folded: boolean,
  droop: number,
  shade: number
): void {
  const out = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  const side = new THREE.Vector3(-out.z, 0, out.x);
  const p = crown.clone();
  const n = new THREE.Vector3();
  let prev: number[] = [];
  let e = elev;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const rowSway = 0.5 + 0.5 * t;
    n.copy(out).multiplyScalar(-Math.sin(e) * 0.6 + 0.25).addScaledVector(UP, 0.9).normalize();
    const sh = shade * (0.78 + 0.3 * t);
    const w = spec.frondHalfW;
    const edge = (s: number): THREE.Vector3 =>
      p.clone().addScaledVector(side, s * w * (folded ? 0.82 : 1)).addScaledVector(UP, folded ? -w * 0.56 : -w * 0.25);
    const ring = [m.vertex(edge(-1), n.clone().addScaledVector(side, -0.4).normalize(), atlasUv(spec.texture, t, 0), sh, rowSway)];
    if (folded) ring.push(m.vertex(p.clone(), n, atlasUv(spec.texture, t, 0.5), sh, rowSway));
    ring.push(m.vertex(edge(1), n.clone().addScaledVector(side, 0.4).normalize(), atlasUv(spec.texture, t, 1), sh, rowSway));
    for (let k = 0; k + 1 < ring.length && i > 0; k++) m.quad(prev[k], ring[k], ring[k + 1], prev[k + 1]);
    prev = ring;
    const seg = spec.frondM / segs;
    p.addScaledVector(out, Math.cos(e) * seg).addScaledVector(UP, Math.sin(e) * seg);
    e -= (droop * (0.6 + 0.8 * t)) / segs;
  }
}

function addPalm(m: MeshBuilder, spec: PalmSpec, level: 0 | 1 | 2, at = new THREE.Vector3(), scale = 1): void {
  const rnd = seededRandom(spec.seed);
  const H = spec.heightM * scale;
  const swayAt = (p: THREE.Vector3): number => Math.pow(Math.max(0, p.y / H), 2) * 0.5;
  const rings = [7, 4, 2][level];
  const pts: THREE.Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    pts.push(new THREE.Vector3(at.x + spec.bend * scale * t * t, at.y + H * t, at.z + spec.bend * scale * 0.35 * Math.sin(t * 2.4)));
    radii.push(spec.trunkR * scale * (i === 0 ? 1.55 : 1.05 - 0.4 * t));
  }
  addTube(m, pts, radii, [6, 4, 3][level], swayAt, 1.05);
  const crown = pts[rings];
  if (spec.shaft && level < 2) {
    addTube(m, [crown, crown.clone().add(new THREE.Vector3(0, 1.1 * scale, 0))], [0.1, 0.05], 4, () => 0.5, 1, 'arecaFrond');
    crown.y += 0.9 * scale;
  }
  const count = Math.round(spec.fronds * [1, 0.72, 0.4][level]);
  const shape = {
    frondM: spec.frondM * scale,
    frondHalfW: spec.frondHalfW * scale * [1, 1.1, 1.2][level],
    texture: spec.texture,
  };
  for (let i = 0; i < count; i++) {
    const age = (i + 0.5) / count;
    const elev = spec.top + (spec.low - spec.top) * age + (rnd() - 0.5) * 0.16;
    addFrond(m, crown, i * 2.39996 + rnd() * 0.3, elev, shape, [4, 2, 2][level], level === 0, 1.0 + rnd() * 0.35, 1.02 - age * 0.3);
  }
  if (level > 0) return;
  for (let i = 0; i < spec.dead; i++) {
    addFrond(m, crown, i * 2.7 + 1, -0.95 - rnd() * 0.25, { ...shape, texture: 'deadFrond', frondM: shape.frondM * 0.85 }, 2, false, 0.45, 0.85);
  }
  for (let i = 0; i < spec.nuts; i++) {
    const a = rnd() * 6.28;
    const c = crown.clone().add(new THREE.Vector3(Math.cos(a) * 0.38, -0.3 - rnd() * 0.35, Math.sin(a) * 0.38));
    addTube(m, [-0.17, 0, 0.17].map((o) => c.clone().setY(c.y + o)), [0.03, 0.15, 0.03], 4, () => 0.5, 0.85, 'jackfruit');
  }
}

const palmGeo = (spec: PalmSpec, level: 0 | 1 | 2): THREE.BufferGeometry => {
  const m = new MeshBuilder();
  addPalm(m, spec, level);
  return m.build();
};

/** A mound of leaf cards from the ground up. */
function addMound(m: MeshBuilder, rnd: Rng, cards: number, r: number, h: number, size: number, tex: (i: number) => AtlasName, at = new THREE.Vector3()): void {
  const lit = (p: THREE.Vector3, out: THREE.Vector3): number => {
    out.subVectors(p, at);
    out.y = out.y * (r / h) + 0.35 * r;
    out.normalize();
    return 0.5 + 0.55 * Math.max(0, Math.min(1, (p.y - at.y) / h));
  };
  for (let i = 0; i < cards; i++) {
    const a = i * 2.39996;
    const t = (i + 0.5) / cards;
    const y = 1 - t;
    const ring = Math.sqrt(1 - y * y * 0.94);
    const out = new THREE.Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring);
    const c = new THREE.Vector3(out.x * r * 0.74, Math.max(size * 0.32, y * h * 0.8), out.z * r * 0.74).add(at);
    out.x += (rnd() - 0.5) * 0.7;
    out.z += (rnd() - 0.5) * 0.7;
    out.y += 0.15;
    addCard(m, c, out.normalize(), size * (0.8 + rnd() * 0.45), rnd() * 6.28, tex(i), lit, 0.2 + y * 0.25);
  }
}

export function buildPlantLibrary(): PlantLibrary {
  const dome = (t: number): number => Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t - 0.32) / 0.7, 2.2)));
  const specs: Record<Exclude<TreeSpecies, 'coconut' | 'areca'>, CrownSpec> = {
    rainTree: {
      seed: 11, heightM: 13.5, crownR: 8.6, baseM: 5.2, trunkR: 0.52, shell: 0.75, layered: 0.75, cardM: 3.5, cards: 170, leaf: 'rainTree',
      profile: (t) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.78))), 0.55) * (1 - 0.35 * t),
    },
    mango: {
      seed: 23, heightM: 11.5, crownR: 5.4, baseM: 2.6, trunkR: 0.36, shell: 0.65, layered: 0.1, cardM: 2.7, cards: 165, leaf: 'mango',
      profile: dome,
    },
    jackfruit: {
      seed: 37, heightM: 13, crownR: 4.1, baseM: 2.8, trunkR: 0.3, shell: 0.55, layered: 0.05, cardM: 2.3, cards: 150, leaf: 'jackfruit', fruit: 6,
      profile: (t) => Math.pow(Math.max(0, Math.sin(Math.PI * (0.1 + t * 0.88))), 0.7) * (1 - 0.28 * t),
    },
    gulmohar: {
      seed: 53, heightM: 8.8, crownR: 6.2, baseM: 3.6, trunkR: 0.3, shell: 0.7, layered: 0.9, cardM: 2.9, cards: 125, leaf: 'gulmohar',
      flower: { texture: 'gulmoharFlower', share: 0.3 },
      profile: (t) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, 0.3 + t * 0.7))), 0.5) * (1 - 0.4 * t),
    },
  };
  const coconut: PalmSpec = {
    seed: 71, heightM: 12.5, trunkR: 0.17, bend: 1.5, fronds: 26, frondM: 4.9, frondHalfW: 0.7, top: 1.3, low: -0.5,
    texture: 'coconutFrond', dead: 2, nuts: 7, shaft: false,
  };
  const areca: PalmSpec = {
    seed: 83, heightM: 9, trunkR: 0.075, bend: 0.3, fronds: 9, frondM: 2.1, frondHalfW: 0.5, top: 1.2, low: 0.05,
    texture: 'arecaFrond', dead: 0, nuts: 0, shaft: true,
  };

  const made = { rainTree: makeBroadleaf(specs.rainTree), mango: makeBroadleaf(specs.mango), jackfruit: makeBroadleaf(specs.jackfruit), gulmohar: makeBroadleaf(specs.gulmohar) };
  made.jackfruit.far.dispose();
  made.gulmohar.far.dispose();
  const broad = (s: keyof typeof specs, far: FarShape): TreeModel => ({
    crownR: specs[s].crownR, heightM: specs[s].heightM, far, near: made[s].near, mid: made[s].mid,
  });
  const palm = (s: PalmSpec, crownR: number): TreeModel => ({
    crownR, heightM: s.heightM, far: 'palm', near: palmGeo(s, 0), mid: palmGeo(s, 1),
  });
  const trees: Record<TreeSpecies, TreeModel> = {
    rainTree: broad('rainTree', 'umbrella'),
    mango: broad('mango', 'dome'),
    jackfruit: broad('jackfruit', 'dome'),
    gulmohar: broad('gulmohar', 'umbrella'),
    coconut: palm(coconut, 4.4),
    areca: palm(areca, 1.7),
  };

  // A distant stand of trees as one instance, about 24 m across.
  const grove = new MeshBuilder();
  const rg = seededRandom(97);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257 + rg() * 0.6;
    const d = i === 0 ? 0 : 6.5 + rg() * 2;
    addMound(grove, rg, 5, 5.6 + rg() * 1.5, 8 + rg() * 4.5, 7.6, () => (['mango', 'rainTree', 'jackfruit'] as const)[i % 3], new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d));
  }
  addPalm(grove, { ...coconut, fronds: 16 }, 2, new THREE.Vector3(4, 0, -3), 0.95);

  const shrub = new MeshBuilder();
  const rs = seededRandom(101);
  addMound(shrub, rs, 13, 0.85, 1.5, 1.05, () => 'shrub');
  addMound(shrub, rs, 9, 1.35, 0.6, 0.95, () => 'creeper');

  const banana = new MeshBuilder();
  const rb = seededRandom(113);
  for (const [x, z, k] of [[0, 0, 1], [0.8, 0.5, 0.72], [-0.6, 0.7, 0.55]]) {
    const h = 1.9 * k;
    const crown = new THREE.Vector3(x, h, z);
    addTube(banana, [new THREE.Vector3(x, 0, z), crown], [0.13 * k, 0.08 * k], 4, () => 0.1, 1, 'arecaFrond');
    for (let i = 0; i < 6; i++) {
      addFrond(banana, crown, i * 2.4 + x, 1.25 - i * 0.16, { frondM: 2.2 * k, frondHalfW: 0.36 * k, texture: 'bananaLeaf' }, 3, false, 1.5 + rb() * 0.5, 1);
    }
  }

  const lib: PlantLibrary = {
    trees,
    far: { umbrella: made.rainTree.far, dome: made.mango.far, palm: palmGeo(coconut, 2) },
    farSize: {
      umbrella: { crownR: specs.rainTree.crownR, heightM: specs.rainTree.heightM },
      dome: { crownR: specs.mango.crownR, heightM: specs.mango.heightM },
      palm: { crownR: 4.4, heightM: coconut.heightM },
    },
    grove: grove.build(),
    shrub: shrub.build(),
    banana: banana.build(),
    dispose: () => {
      for (const t of Object.values(trees)) {
        t.near.dispose();
        t.mid.dispose();
      }
      for (const g of [...Object.values(lib.far), lib.grove, lib.shrub, lib.banana]) g.dispose();
    },
  };
  return lib;
}
