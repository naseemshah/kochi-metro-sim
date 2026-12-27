// SPDX-License-Identifier: GPL-3.0-or-later
//
// Plain ground under the pink line. It follows the street level the line was planned against, so the
// real gradients keep the real height over the road. Roads and buildings come in a later stage.
import * as THREE from 'three';
import { PINK_END_C, PINK_PAIRED_C, pinkGroundAt, pinkPoint } from '../sim/pinkLine';
import { smooth01 } from '../sim/yardRoute';
import type { GeoMeta } from './geoLayers';
import type { GroundCorridor } from './scene';

const CELL_M = 20;
/** Fine ground reaches this far from the line; the coarse terrain is held just below it. */
const REACH_M = 170;
const SINK_M = 1.6;

const hash = (i: number, j: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export function buildPinkGround(): GroundCorridor {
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

  const shape = (x: number, z: number, height: number, distToBlue: number): number => {
    const { y, dist } = near(x, z);
    if (dist > 1100) return height;
    // The Blue Line's own streets, houses and trees stand on the level they were placed at
    const own = smooth01((distToBlue - 420) / 200);
    const blend = smooth01((dist - 420) / 650);
    // Never as low as the plain base ground, which lies 1.2 m down
    const mine = Math.max(-0.35, y - SINK_M) * (1 - blend) + height * blend;
    return height + (mine - height) * own;
  };

  function patch(bounds: GeoMeta['bounds']): THREE.BufferGeometry {
    const cells = new Set<string>();
    for (const p of pts) {
      const n = Math.ceil(REACH_M / CELL_M);
      const [ci, cj] = [Math.floor(p.x / CELL_M), Math.floor(p.z / CELL_M)];
      for (let i = -n; i <= n; i++) {
        for (let j = -n; j <= n; j++) {
          const [x, z] = [(ci + i + 0.5) * CELL_M, (cj + j + 0.5) * CELL_M];
          if (Math.hypot(x - p.x, z - p.z) < REACH_M) cells.add(`${ci + i},${cj + j}`);
        }
      }
    }
    const index = new Map<string, number>();
    const pos: number[] = [];
    const uv: number[] = [];
    const color: number[] = [];
    const idx: number[] = [];
    const vertex = (i: number, j: number): number => {
      const key = `${i},${j}`;
      const known = index.get(key);
      if (known !== undefined) return known;
      const [x, z] = [i * CELL_M, j * CELL_M];
      const { y, dist } = near(x, z);
      const edge = smooth01((dist - 115) / 50);
      // Just under the Blue Line's own ground until it starts to climb
      pos.push(x, y - 0.09 - edge * 3, z);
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
      const [i, j] = key.split(',').map(Number);
      const [a, b, c, d] = [vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)];
      idx.push(a, d, c, a, c, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  return { shape, patch };
}
