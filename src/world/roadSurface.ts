// SPDX-License-Identifier: GPL-3.0-or-later
//
// Draws the road below the Blue Line as roadPlan.ts lays it out: asphalt with edge lines, and a broken
// line between the two lanes of each direction where there are two.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { canvasTexture, ribbonSteps, seededRandom } from './geoKit';
import { heightCanvasToNormalMap } from './pbrTextures';
import { FOUR_LANE_HALF_M, INNER_LANE_M, LANES_FROM_M, LANE_M, ROAD_CENTRE_M, TWO_LANE, isTwoLane, spreadAt, waysHalfAt } from './roadPlan';

/** One tile: the full width of the four-lane road by one dash and gap of its lane line. */
const TILE_W_M = FOUR_LANE_HALF_M * 2;
const TILE_L_M = 9;
const DASH_M = 3;
const LINE_M = 0.13;
const Y = 0.14;

export interface RoadSurface {
  /** Meshes for a stretch of the line; the caller owns their geometry. */
  build: (from: number, to: number) => THREE.Mesh[];
  setWeather: (night: boolean, wet: boolean) => void;
  dispose: () => void;
}

function paint(lanes: 1 | 2): THREE.CanvasTexture {
  const [w, h] = [1024, 512];
  return canvasTexture(w, h, (ctx) => {
    const rand = seededRandom(80 + lanes);
    const px = w / TILE_W_M;
    ctx.fillStyle = '#31363b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 16000; i++) {
      const v = 34 + Math.floor(rand() * 40);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.5)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    const strip = (r: number, wide: number, y = 0, len = h): void => {
      for (const side of [-1, 1]) ctx.fillRect(w / 2 + side * r * px - (wide * px) / 2, y, wide * px, len);
    };
    // Tyres darken two tracks in every lane
    ctx.fillStyle = 'rgba(16,19,23,0.2)';
    for (let k = 0; k < lanes; k++) for (const t of [-0.82, 0.82]) strip(INNER_LANE_M + k * LANE_M + t, 0.6);
    ctx.fillStyle = '#d9dcd8';
    strip(LANES_FROM_M - 0.1, LINE_M);
    strip(LANES_FROM_M + lanes * LANE_M + 0.1, LINE_M);
    if (lanes === 2) strip(LANES_FROM_M + LANE_M, LINE_M, 0, (h * DASH_M) / TILE_L_M);
  }, true);
}

export function createRoadSurface(spline: TrackSpline): RoadSurface {
  const grain = document.createElement('canvas');
  grain.width = grain.height = 256;
  const g = grain.getContext('2d')!;
  g.fillStyle = '#787878';
  g.fillRect(0, 0, 256, 256);
  const rand = seededRandom(8088);
  for (let i = 0; i < 4200; i++) {
    const v = 80 + Math.floor(rand() * 96);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(rand() * 256, rand() * 256, 1.5, 1.5);
  }
  const normalMap = heightCanvasToNormalMap(grain, 2.4);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(4, 2);
  const mats = ([1, 2] as const).map((lanes) => {
    const map = paint(lanes);
    map.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide });
  });

  function build(from: number, to: number): THREE.Mesh[] {
    const cuts = [from, ...TWO_LANE.flatMap((z) => [z.from, z.to]).filter((s) => s > from && s < to).sort((a, b) => a - b), to];
    const v0 = Math.floor(from / TILE_L_M) * TILE_L_M;
    return cuts.slice(0, -1).map((a, i) => {
      const b = cuts[i + 1];
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      ribbonSteps(spline, a, b, 8).forEach((s, n) => {
        const p = spline.sampleAt(s);
        const half = waysHalfAt(s);
        const spread = spreadAt(s);
        // The two directions, and between them the gap that opens around a wide pier
        for (const [r, out] of [[-half, -spread], [0, -spread], [0, spread], [half, spread]]) {
          const right = ROAD_CENTRE_M + r + out;
          pos.push(p.x + p.rx * right, Y, p.z + p.rz * right);
          uv.push(0.5 + r / TILE_W_M, (s - v0) / TILE_L_M);
        }
        for (let k = 0; k < 3 && n > 0; k++) {
          const [a0, b0] = [n * 4 - 4 + k, n * 4 + k];
          idx.push(a0, b0 + 1, b0, a0, a0 + 1, b0 + 1);
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mats[isTwoLane((a + b) / 2) ? 0 : 1]);
      mesh.receiveShadow = true;
      return mesh;
    });
  }

  return {
    build,
    setWeather: (night, wet) => {
      for (const m of mats) {
        m.roughness = wet ? 0.24 : night ? 0.56 : 0.92;
        m.metalness = wet ? 0.26 : night ? 0.12 : 0.05;
      }
    },
    dispose: () => {
      normalMap.dispose();
      for (const m of mats) {
        m.map?.dispose();
        m.dispose();
      }
    },
  };
}
