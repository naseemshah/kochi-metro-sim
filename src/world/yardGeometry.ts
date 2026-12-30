// SPDX-License-Identifier: GPL-3.0-or-later
//
// Helpers for the depot: everything static is appended to a few shared buckets, so a whole yard of
// track, decks and sheds costs one draw call per material.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';

export interface LinePose {
  x: number;
  y: number;
  z: number;
  /** Unit vector to the right of travel, in plan. */
  rx: number;
  rz: number;
  yaw: number;
}

/** A centreline evaluated by distance from its own start. */
export interface Line {
  name: string;
  lengthM: number;
  at: (d: number) => LinePose;
}

/** Growing vertex/index lists for one material. */
export class Bucket {
  private pos: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /**
   * Sweeps a (right, up) profile along a line from d0 to d1. `keep` drops individual segments, for
   * walls that must open where another track passes.
   */
  ribbon(
    line: Line,
    d0: number,
    d1: number,
    stepM: number,
    profile: Array<[number, number]> | ((d: number) => Array<[number, number]>),
    opts: { closed?: boolean; uvPerM?: number; keep?: (p: LinePose) => boolean; groundY?: number; steps?: number[] } = {}
  ): void {
    const atD = typeof profile === 'function' ? profile : () => profile;
    const ds = opts.steps ?? (() => {
      const count = Math.max(1, Math.ceil((d1 - d0) / stepM - 1e-6));
      const out = [d0];
      for (let i = 1; i <= count; i++) out.push(Math.min(d1, d0 + i * stepM));
      return out;
    })();
    if (ds.length < 2) return;
    const nPts = atD(ds[0]).length;
    const segs = opts.closed ? nPts : nPts - 1;
    const uvScale = opts.uvPerM ?? 0.1;
    const row = (d: number): { p: LinePose; pts: number[] } => {
      const p = line.at(d);
      const pts: number[] = [];
      for (const [r, u] of atD(d)) {
        const y = opts.groundY !== undefined && u <= -99 ? opts.groundY : p.y + u;
        pts.push(p.x + p.rx * r, y, p.z + p.rz * r);
      }
      return { p, pts };
    };
    let prev = row(ds[0]);
    let prevD = ds[0];
    for (let i = 1; i < ds.length; i++) {
      const d = ds[i];
      const cur = row(d);
      if (!opts.keep || (opts.keep(prev.p) && opts.keep(cur.p))) {
        for (let j = 0; j < segs; j++) {
          const k = (j + 1) % nPts;
          const b = this.pos.length / 3;
          this.pos.push(
            prev.pts[j * 3], prev.pts[j * 3 + 1], prev.pts[j * 3 + 2],
            prev.pts[k * 3], prev.pts[k * 3 + 1], prev.pts[k * 3 + 2],
            cur.pts[k * 3], cur.pts[k * 3 + 1], cur.pts[k * 3 + 2],
            cur.pts[j * 3], cur.pts[j * 3 + 1], cur.pts[j * 3 + 2]
          );
          this.uv.push(0, prevD * uvScale, 1, prevD * uvScale, 1, d * uvScale, 0, d * uvScale);
          this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
      }
      prev = cur;
      prevD = d;
    }
  }

  /** Upright box, centred at (x, z) with its base at y0. `uvPerM` tiles the faces by real size. */
  box(x: number, y0: number, z: number, w: number, h: number, l: number, yaw = 0, uvPerM = 0.1): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
      x + lx * c + lz * s,
      y0 + ly,
      z - lx * s + lz * c,
    ];
    const hw = w / 2;
    const hl = l / 2;
    const face = (a: number[], b: number[], cc: number[], d: number[], u: number, v: number) => {
      this.quad(a, b, cc, d, u * uvPerM, v * uvPerM);
    };
    face(pt(-hw, 0, hl), pt(hw, 0, hl), pt(hw, h, hl), pt(-hw, h, hl), w, h);
    face(pt(hw, 0, -hl), pt(-hw, 0, -hl), pt(-hw, h, -hl), pt(hw, h, -hl), w, h);
    face(pt(hw, 0, hl), pt(hw, 0, -hl), pt(hw, h, -hl), pt(hw, h, hl), l, h);
    face(pt(-hw, 0, -hl), pt(-hw, 0, hl), pt(-hw, h, hl), pt(-hw, h, -hl), l, h);
    face(pt(-hw, h, hl), pt(hw, h, hl), pt(hw, h, -hl), pt(-hw, h, -hl), w, l);
    face(pt(-hw, 0, -hl), pt(hw, 0, -hl), pt(hw, 0, hl), pt(-hw, 0, hl), w, l);
  }

  quad(a: number[], b: number[], c: number[], d: number[], u = 1, v = 1): void {
    const i = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    this.uv.push(0, 0, u, 0, u, v, 0, v);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** Flat polygon at height y, facing up. */
  polygon(pts: Array<{ x: number; z: number }>, y: number, uvPerM = 0.05): void {
    const tris = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p.x, p.z)), []);
    const base = this.pos.length / 3;
    for (const p of pts) {
      this.pos.push(p.x, y, p.z);
      this.uv.push(p.x * uvPerM, p.z * uvPerM);
    }
    for (const [a, b, c] of tris) {
      const A = pts[a];
      const B = pts[b];
      const C = pts[c];
      const up = (B.z - A.z) * (C.x - A.x) - (B.x - A.x) * (C.z - A.z) > 0;
      if (up) this.idx.push(base + a, base + b, base + c);
      else this.idx.push(base + a, base + c, base + b);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

export function insidePolygon(x: number, z: number, poly: Array<{ x: number; z: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Opens the main viaduct's edge wall, coping and handrail where the depot tracks pass through it.
 *
 * It works on whatever meshes the viaduct built: triangles near the depot tracks are split until
 * they are small, then those inside the train's clearance are removed. Only the edge of the deck
 * (more than `EDGE_M` from its centre) is touched, so rails, track bed and walkway stay whole.
 * Whatever has `userData.keepWhole` is left alone, with all that is in it.
 */
/**
 * Incremental generator version of `cutViaductForTracks`, yielding periodically so large cuts can be
 * spread across frames without stalling.
 */
export function* cutViaductForTracksSteps(
  root: THREE.Object3D,
  main: TrackSpline,
  lines: Line[],
  fwdRange: [number, number]
): Generator<void, number> {
  const EDGE_M = 3.95;
  const HALF_CLEAR_M = 2.05;
  /** A strip of edge wall this close to two depot tracks is standing between them. */
  const BETWEEN_M = 3.6;
  const CELL = 12;
  const deck: Array<{ x: number; z: number; rx: number; rz: number }> = [];
  for (let s = fwdRange[0]; s <= fwdRange[1]; s += main.stepM) {
    const p = main.sampleAt(s);
    const off = -main.getTrackCentreAt(s) / 2;
    deck.push({ x: p.x + p.rx * off, z: p.z + p.rz * off, rx: p.rx, rz: p.rz });
  }
  const track: Array<{ p: LinePose; lineIdx: number }> = [];
  const box = new THREE.Box3();
  const lateral = (x: number, z: number): number => {
    let best = Infinity;
    let lat = 0;
    for (const d of deck) {
      const d2 = (d.x - x) ** 2 + (d.z - z) ** 2;
      if (d2 < best) {
        best = d2;
        lat = Math.abs((x - d.x) * d.rx + (z - d.z) * d.rz);
      }
    }
    return best > 900 ? Infinity : lat;
  };
  let minTrackY = Infinity;
  let maxTrackY = -Infinity;
  lines.forEach((l, lineIdx) => {
    for (let d = 0; d <= l.lengthM; d += 1) {
      const p = l.at(d);
      // Only the stretch where the depot track is still on or near the main deck matters
      const lat = lateral(p.x, p.z);
      if (lat < 8) {
        track.push({ p, lineIdx });
        minTrackY = Math.min(minTrackY, p.y);
        maxTrackY = Math.max(maxTrackY, p.y);
        box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
      }
    }
  });
  if (track.length === 0) return 0;
  box.expandByVector(new THREE.Vector3(3, 5, 3));
  const minCutY = minTrackY - 0.28;
  const maxCutY = maxTrackY + 4.6;

  // Spatial hash of track points for O(1) nearTrack and mustGo lookups
  const grid = new Map<number, Array<{ p: LinePose; lineIdx: number }>>();
  const cellKey = (ix: number, iz: number): number => (ix + 32768) * 65536 + (iz + 32768);
  for (const item of track) {
    const k = cellKey(Math.floor(item.p.x / CELL), Math.floor(item.p.z / CELL));
    let bucket = grid.get(k);
    if (!bucket) {
      bucket = [];
      grid.set(k, bucket);
    }
    bucket.push(item);
  }

  const lineCount = lines.length;
  const mustGo = (x: number, y: number, z: number): boolean => {
    if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z) return false;
    if (y <= minCutY || y >= maxCutY) return false;
    let best = Infinity;
    let bp: LinePose | null = null;
    let seenMask = 0;
    const m2 = BETWEEN_M * BETWEEN_M;
    const ix0 = Math.floor((x - BETWEEN_M) / CELL);
    const ix1 = Math.floor((x + BETWEEN_M) / CELL);
    const iz0 = Math.floor((z - BETWEEN_M) / CELL);
    const iz1 = Math.floor((z + BETWEEN_M) / CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const bucket = grid.get(cellKey(ix, iz));
        if (!bucket) continue;
        for (const item of bucket) {
          const p = item.p;
          const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d2 < best) {
            best = d2;
            bp = p;
          }
          if (d2 < m2) seenMask |= 1 << item.lineIdx;
        }
      }
    }
    if (!bp) return false;
    if (best > HALF_CLEAR_M * HALF_CLEAR_M) {
      if (lineCount < 2 || seenMask !== (1 << lineCount) - 1) return false;
    }
    return y > bp.y - 0.28 && y < bp.y + 4.6 && lateral(x, z) > EDGE_M;
  };

  /** Quick test: could any of this box lie in a train's way? */
  const nearTrack = (b: THREE.Box3): boolean => {
    const ix0 = Math.floor((b.min.x - BETWEEN_M) / CELL);
    const ix1 = Math.floor((b.max.x + BETWEEN_M) / CELL);
    const iz0 = Math.floor((b.min.z - BETWEEN_M) / CELL);
    const iz1 = Math.floor((b.max.z + BETWEEN_M) / CELL);
    if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) <= 16) {
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iz = iz0; iz <= iz1; iz++) {
          const bucket = grid.get(cellKey(ix, iz));
          if (!bucket) continue;
          for (const { p } of bucket) {
            if (
              p.x > b.min.x - BETWEEN_M && p.x < b.max.x + BETWEEN_M &&
              p.z > b.min.z - BETWEEN_M && p.z < b.max.z + BETWEEN_M &&
              b.max.y > p.y - 0.28
            ) return true;
          }
        }
      }
      return false;
    }
    return track.some(
      ({ p }) =>
        p.x > b.min.x - BETWEEN_M && p.x < b.max.x + BETWEEN_M &&
        p.z > b.min.z - BETWEEN_M && p.z < b.max.z + BETWEEN_M &&
        b.max.y > p.y - 0.28
    );
  };

  let removed = 0;
  const v = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const meshBox = new THREE.Box3();
  const triBox = new THREE.Box3();
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  root.updateMatrixWorld(true);

  const objects: THREE.Object3D[] = [];
  const collect = (o: THREE.Object3D): void => {
    if (o.userData.keepWhole) return;
    objects.push(o);
    o.children.forEach(collect);
  };
  collect(root);

  for (const o of objects) {
    if (o instanceof THREE.InstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m4);
        v.setFromMatrixPosition(m4).applyMatrix4(o.matrixWorld);
        if (mustGo(v.x, v.y, v.z)) {
          o.setMatrixAt(i, m4.makeScale(0, 0, 0));
          o.instanceMatrix.needsUpdate = true;
          removed++;
        }
      }
      continue;
    }
    if (!(o instanceof THREE.Mesh)) continue;
    const geo = o.geometry as THREE.BufferGeometry;
    const index = geo.getIndex();
    if (!index) continue;
    if (!geo.boundingBox) geo.computeBoundingBox();
    meshBox.copy(geo.boundingBox!).applyMatrix4(o.matrixWorld);
    if (!meshBox.intersectsBox(box) || meshBox.max.y <= minCutY || meshBox.min.y >= maxCutY) continue;

    // Read directly from typed arrays; only allocate extra midpoint storage if subdivided.
    const names = Object.keys(geo.attributes);
    const attrs = names.map((n) => geo.attributes[n]);
    const sizes = attrs.map((a) => a.itemSize);
    const srcArrays = attrs.map((a) => a.array as ArrayLike<number>);
    const posI = names.indexOf('position');
    const srcCount = attrs[posI].count;
    const extra: number[][] = names.map(() => []);
    let extraCount = 0;

    const readComp = (arrIdx: number, vertIdx: number, comp: number): number =>
      vertIdx < srcCount
        ? srcArrays[arrIdx][vertIdx * sizes[arrIdx] + comp]
        : extra[arrIdx][(vertIdx - srcCount) * sizes[arrIdx] + comp];

    const world = (i: number, out: THREE.Vector3): THREE.Vector3 =>
      out.set(readComp(posI, i, 0), readComp(posI, i, 1), readComp(posI, i, 2)).applyMatrix4(o.matrixWorld);

    const midpoint = (a: number, b: number): number => {
      const idx = srcCount + extraCount++;
      for (let k = 0; k < names.length; k++) {
        const s = sizes[k];
        const e = extra[k];
        for (let c = 0; c < s; c++) e.push((readComp(k, a, c) + readComp(k, b, c)) * 0.5);
      }
      return idx;
    };

    const keep: number[] = [];
    let cutHere = 0;
    const visit = (a: number, b: number, c: number, depth: number): void => {
      world(a, A);
      world(b, B);
      world(c, C);
      triBox.min.set(Math.min(A.x, B.x, C.x), Math.min(A.y, B.y, C.y), Math.min(A.z, B.z, C.z));
      triBox.max.set(Math.max(A.x, B.x, C.x), Math.max(A.y, B.y, C.y), Math.max(A.z, B.z, C.z));
      if (
        triBox.max.y <= minCutY ||
        triBox.min.y >= maxCutY ||
        !triBox.intersectsBox(box) ||
        !nearTrack(triBox)
      ) {
        keep.push(a, b, c);
        return;
      }
      const mx = (A.x + B.x + C.x) / 3;
      const mz = (A.z + B.z + C.z) / 3;
      const r2 = Math.max((A.x - mx) ** 2 + (A.z - mz) ** 2, (B.x - mx) ** 2 + (B.z - mz) ** 2, (C.x - mx) ** 2 + (C.z - mz) ** 2);
      if (lateral(mx, mz) + Math.sqrt(r2) + 0.35 < EDGE_M) {
        keep.push(a, b, c);
        return;
      }
      const ab = A.distanceTo(B);
      const bc = B.distanceTo(C);
      const ca = C.distanceTo(A);
      const longest = Math.max(ab, bc, ca);
      if (longest > 0.7 && depth < 14) {
        if (longest === ab) {
          const m = midpoint(a, b);
          visit(a, m, c, depth + 1);
          visit(m, b, c, depth + 1);
        } else if (longest === bc) {
          const m = midpoint(b, c);
          visit(a, b, m, depth + 1);
          visit(a, m, c, depth + 1);
        } else {
          const m = midpoint(c, a);
          visit(a, b, m, depth + 1);
          visit(m, b, c, depth + 1);
        }
        return;
      }
      if (mustGo(mx, (A.y + B.y + C.y) / 3, mz)) cutHere++;
      else keep.push(a, b, c);
    };

    for (let i = 0; i < index.count; i += 3) {
      visit(index.getX(i), index.getX(i + 1), index.getX(i + 2), 0);
      if ((i / 3) % 256 === 255) yield;
    }
    if (cutHere === 0) continue;
    removed += cutHere;
    names.forEach((n, k) => {
      const s = sizes[k];
      const merged = new Float32Array((srcCount + extraCount) * s);
      const src = srcArrays[k];
      for (let j = 0; j < srcCount * s; j++) merged[j] = src[j];
      if (extraCount > 0) merged.set(extra[k], srcCount * s);
      geo.setAttribute(n, new THREE.Float32BufferAttribute(merged, s));
    });
    geo.setIndex(keep);
    geo.computeBoundingSphere();
    yield;
  }
  return removed;
}

export function cutViaductForTracks(root: THREE.Object3D, main: TrackSpline, lines: Line[], fwdRange: [number, number]): number {
  const g = cutViaductForTracksSteps(root, main, lines, fwdRange);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

/** Levels the terrain mesh under a polygon, easing back to the natural ground outside it. */
export function flattenTerrain(scene: THREE.Object3D, poly: Array<{ x: number; z: number }>, marginM = 200, easeM = 350): void {
  const mesh = scene.getObjectByName('copernicus-worldcover-terrain') as THREE.Mesh | undefined;
  if (!mesh) return;
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y <= -0.04) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let dist = insidePolygon(x, z, poly) ? 0 : Infinity;
    for (let k = 0; k < poly.length && dist > 0; k++) dist = Math.min(dist, Math.hypot(poly[k].x - x, poly[k].z - z));
    const t = Math.max(0, Math.min(1, (dist - marginM) / easeM));
    pos.setY(i, -0.04 + (y + 0.04) * t * t * (3 - 2 * t));
  }
  pos.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}
