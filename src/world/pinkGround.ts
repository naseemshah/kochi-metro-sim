// SPDX-License-Identifier: GPL-3.0-or-later
//
// Ground under the pink line. It follows the street level the line was planned against, so the real
// gradients keep the real height over the road. Everything along the line stands on `heightAt`.
import * as THREE from 'three';
import { PINK_END_C, PINK_PAIRED_C, pinkGroundAt, pinkPoint } from '../sim/pinkLine';
import { smooth01 } from '../sim/yardRoute';
import type { GeoMeta } from './geoLayers';
import type { GroundCorridor } from './scene';

/** Vertices lie on a world-aligned grid, so that the grass sheet can use the very same triangles. */
export const PINK_CELL_M = 20;
/** Fine ground reaches this far from the line; the coarse terrain is held just below it. */
const REACH_M = 470;
const EDGE_M = 425;
const SINK_M = 1.6;
/** The mesh lies this much below `heightAt`, as the Blue Line's terrain does below its streets. */
const UNDER_M = 0.09;

const hash = (i: number, j: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export interface PinkGround extends GroundCorridor {
  /** Street level at a spot: exactly parallel to the drawn ground, triangle by triangle. */
  heightAt: (x: number, z: number) => number;
}

/** `distToBlue` gives the metres from a spot to the Blue Line, whose own land stays level. */
export function buildPinkGround(distToBlue: (x: number, z: number) => number = () => Infinity): PinkGround {
  const pts: Array<{ x: number; z: number; y: number }> = [];
  for (let c = PINK_PAIRED_C - 60; c <= PINK_END_C + 40; c += 20) pts.push({ ...pinkPoint(c), y: pinkGroundAt(c) });
  /** Street level near the line, evened out where a sharp curve brings two stretches together. */
  const near = (x: number, z: number): { y: number; dist: number } => {
    let w = 0;
    let y = 0;
    let d2 = Infinity;
    for (const p of pts) {
      const q = (p.x - x) ** 2 + (p.z - z) ** 2;
      d2 = Math.min(d2, q);
      if (q > 1e6) continue;
      const k = 1 / (q + 300) ** 2;
      w += k;
      y += k * p.y;
    }
    return { y: w > 0 ? y / w : 0, dist: Math.sqrt(d2) };
  };

  const corners = new Map<number, { y: number; dist: number }>();
  const corner = (i: number, j: number): { y: number; dist: number } => {
    const key = (i + 32768) * 65536 + j + 32768;
    let v = corners.get(key);
    if (!v) {
      const [x, z] = [i * PINK_CELL_M, j * PINK_CELL_M];
      v = near(x, z);
      // Beside the Blue Line the street climbs between houses that stand on its level
      const aside = smooth01((v.dist - 55) / 70);
      if (aside > 0) v.y *= 1 - aside * (1 - smooth01((distToBlue(x, z) - 240) / 190));
      corners.set(key, v);
    }
    return v;
  };
  const heightAt = (x: number, z: number): number => {
    const [u, v] = [x / PINK_CELL_M, z / PINK_CELL_M];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [fx, fz] = [u - i, v - j];
    const b = corner(i + 1, j).y;
    const c = corner(i, j + 1).y;
    if (fx + fz <= 1) {
      const a = corner(i, j).y;
      return a + (b - a) * fx + (c - a) * fz;
    }
    const d = corner(i + 1, j + 1).y;
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  };

  const shape = (x: number, z: number, height: number, blueM: number): number => {
    const { y, dist } = near(x, z);
    if (dist > 1100) return height;
    // The Blue Line's own streets, houses and trees stand on the level they were placed at
    const own = smooth01((blueM - 420) / 200);
    const blend = smooth01((dist - 560) / 540);
    // Never as low as the plain base ground, which lies 1.2 m down
    const mine = Math.max(-0.35, y - SINK_M) * (1 - blend) + height * blend;
    return height + (mine - height) * own;
  };

  function patch(bounds: GeoMeta['bounds']): THREE.BufferGeometry {
    const cells = new Set<number>();
    const n = Math.ceil(REACH_M / PINK_CELL_M);
    for (let k = 0; k < pts.length; k += 2) {
      const p = pts[k];
      const [ci, cj] = [Math.floor(p.x / PINK_CELL_M), Math.floor(p.z / PINK_CELL_M)];
      for (let i = -n; i <= n; i++) {
        for (let j = -n; j <= n; j++) {
          const [x, z] = [(ci + i + 0.5) * PINK_CELL_M, (cj + j + 0.5) * PINK_CELL_M];
          const d = Math.hypot(x - p.x, z - p.z);
          // Beside the Blue Line only the strip it leaves free
          if (d < 170 || (d < REACH_M && distToBlue(x, z) > 430)) cells.add((ci + i + 32768) * 65536 + cj + j + 32768);
        }
      }
    }
    const index = new Map<number, number>();
    const pos: number[] = [];
    const uv: number[] = [];
    const color: number[] = [];
    const idx: number[] = [];
    const vertex = (i: number, j: number): number => {
      const key = (i + 32768) * 65536 + j + 32768;
      const known = index.get(key);
      if (known !== undefined) return known;
      const [x, z] = [i * PINK_CELL_M, j * PINK_CELL_M];
      const { y, dist } = corner(i, j);
      const blueM = distToBlue(x, z);
      const edge = Math.max(smooth01((dist - EDGE_M) / 40), blueM < 440 ? smooth01((dist - 130) / 40) : 0);
      // Just under the Blue Line's own ground until it starts to climb
      pos.push(x, y - UNDER_M - edge * 3, z);
      // Earth and grass in patches, fading into the plain terrain
      const patchy = 0.5 + 0.25 * Math.sin(x * 0.021 + Math.sin(z * 0.017) * 2) + 0.25 * Math.sin(z * 0.027 + Math.sin(x * 0.013) * 2);
      const grit = 0.93 + 0.14 * hash(i, j);
      const tint = (earth: number, grass: number): number => 1 + ((earth + (grass - earth) * patchy) * grit - 1) * (1 - edge);
      color.push(tint(1.22, 0.72), tint(1.02, 0.98), tint(0.78, 0.5));
      uv.push((x - bounds.xMin) / (bounds.xMax - bounds.xMin), 1 - (z - bounds.zMin) / (bounds.zMax - bounds.zMin));
      index.set(key, pos.length / 3 - 1);
      return pos.length / 3 - 1;
    };
    for (const key of cells) {
      const [i, j] = [Math.floor(key / 65536) - 32768, (key % 65536) - 32768];
      const [a, b, d, c] = [vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)];
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  return { shape, patch, heightAt };
}
