// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 siddharth2798 and Kochi Metro Blue Line Simulator contributors
// Jawaharlal Nehru International Stadium, Kaloor: at its mapped place and size, some 265 m from the
// line at its nearest. Outline and pitch © OpenStreetMap contributors (ODbL), ways 37768684 and
// 363018492. Shape and colours follow photos of the place; heights are judged by eye.

import * as THREE from 'three';
import { GeoBatch, canvasTexture } from './geoKit';

type Pt = readonly [number, number];

/** Edge of the roof and edge of the pitch, in world metres. */
const OUTLINE: Pt[] = [
  [-5387.4, 12455], [-5402.4, 12466.7], [-5413, 12480.7], [-5422.9, 12498.4], [-5431.1, 12522], [-5432.6, 12561.5],
  [-5425.8, 12595.8], [-5414.3, 12626.9], [-5382.1, 12669.9], [-5353.4, 12688.6], [-5324.2, 12693.6], [-5293.4, 12695],
  [-5263.1, 12686.5], [-5235.2, 12669.1], [-5213.8, 12645.4], [-5201.9, 12621.2], [-5197.9, 12597.8], [-5198.2, 12577.3],
  [-5201.5, 12552], [-5211.5, 12520.5], [-5222.8, 12494.1], [-5232.5, 12476.1], [-5248.1, 12461.2], [-5265.6, 12448.7],
  [-5282.9, 12442.2], [-5300.2, 12436.8], [-5319.4, 12434], [-5343.5, 12437.2], [-5366, 12443.5],
];
const PITCH: Pt[] = [
  [-5326.4, 12479.2], [-5298.8, 12483.4], [-5280, 12496.1], [-5261.5, 12515.6], [-5245.4, 12554.8], [-5242, 12588.1],
  [-5247.5, 12614.8], [-5263.3, 12636.5], [-5287.7, 12646.8], [-5314.9, 12646.7], [-5344.8, 12636.7], [-5367.3, 12604.5],
  [-5378.9, 12570.4], [-5383.1, 12538.5], [-5373.4, 12508.8], [-5354.7, 12488.8],
];
export const STADIUM_CENTRE: Pt = [-5315, 12564];
/** Bays of the ring, counted from the east and turning towards the south. */
export const SEGMENTS = 72;
/** The shop wall stands this far inside the edge of the roof. */
export const WALL_M = 11;

/** The bowl, its forecourt and the ring road. */
export const JLN_STADIUM_ZONE = { x: STADIUM_CENTRE[0], z: STADIUM_CENTRE[1], r: 146 };

/** Distance from the centre to a polygon in each of the evenly spaced directions. */
function radii(poly: Pt[]): number[] {
  return Array.from({ length: SEGMENTS }, (_, i) => {
    const a = (i / SEGMENTS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let best = 0;
    for (let k = 0; k < poly.length; k++) {
      const x0 = poly[k][0] - STADIUM_CENTRE[0];
      const z0 = poly[k][1] - STADIUM_CENTRE[1];
      const ex = poly[(k + 1) % poly.length][0] - STADIUM_CENTRE[0] - x0;
      const ez = poly[(k + 1) % poly.length][1] - STADIUM_CENTRE[1] - z0;
      const det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const r = (x0 * ez - z0 * ex) / det;
      const t = (x0 * dz - z0 * dx) / det;
      if (r > best && t >= -1e-6 && t <= 1 + 1e-6) best = r;
    }
    return best;
  });
}

const OUTER = radii(OUTLINE);
const INNER = radii(PITCH);

/** Point beside the stadium, from its centre: `u` counts bays round the ring, `out` is metres beyond the roof edge. */
export function rim(u: number, out: number): Pt {
  const k = ((u % SEGMENTS) + SEGMENTS) % SEGMENTS;
  const i = Math.floor(k);
  const r = OUTER[i] + (OUTER[(i + 1) % SEGMENTS] - OUTER[i]) * (k - i) + out;
  const a = (k / SEGMENTS) * Math.PI * 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** Level under the stadium: the lowest ground along its wall, so that no part of it hovers. */
export function stadiumGround(groundAt: (x: number, z: number) => number): number {
  return Math.min(...OUTLINE.map(([x, z]) => groundAt(x, z)));
}

export interface StadiumMaterials {
  dark: THREE.Material;
  steel: THREE.Material;
  bulbs: THREE.Material;
}

type Track = <T extends THREE.BufferGeometry>(g: T) => T;
type TrackMat = <T extends THREE.Material>(m: T) => T;

const TEAL = 0x86cdc6;
const SEAT_COLOURS = [0xe8c21f, 0x2456b5, 0xc8402f, 0xe8c21f, 0x2f8f6b, 0x2456b5];

export function buildJlnStadium(mats: StadiumMaterials, y: number, trackGeo: Track, trackMat: TrackMat): THREE.Group {
  const g = new THREE.Group();
  g.name = 'jln-stadium';
  g.position.set(STADIUM_CENTRE[0], y, STADIUM_CENTRE[1]);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true): THREE.Mesh => {
    const m = new THREE.Mesh(trackGeo(geo), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  /** A point at direction `i`: `t` runs from the roof edge (0) to the pitch (1); `out` is metres beyond. */
  const at = (i: number, t: number, out = 0): Pt => {
    const k = i % SEGMENTS;
    const a = (k / SEGMENTS) * Math.PI * 2;
    const r = OUTER[k] + (INNER[k] - OUTER[k]) * t + out;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  type Node = readonly [t: number, y: number, out?: number];
  /** Surface swept round the bowl; profile and colour may change from bay to bay. */
  const sweep = (profile: Node[] | ((i: number) => Node[]), colour?: (i: number, k: number) => number): THREE.BufferGeometry => {
    const at0 = typeof profile === 'function' ? profile : () => profile;
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const c3 = new THREE.Color();
    for (let i = 0; i < SEGMENTS; i++) {
      const p = at0(i);
      const q = at0((i + 1) % SEGMENTS);
      for (let k = 0; k + 1 < p.length; k++) {
        const a = at(i, p[k][0], p[k][2]);
        const b = at(i + 1, q[k][0], q[k][2]);
        const c = at(i + 1, q[k + 1][0], q[k + 1][2]);
        const d = at(i, p[k + 1][0], p[k + 1][2]);
        const [ya, yb, yc, yd] = [p[k][1], q[k][1], q[k + 1][1], p[k + 1][1]];
        pos.push(a[0], ya, a[1], d[0], yd, d[1], b[0], yb, b[1], b[0], yb, b[1], d[0], yd, d[1], c[0], yc, c[1]);
        uv.push(i, k, i, k + 1, i + 1, k, i + 1, k, i, k + 1, i + 1, k + 1);
        if (colour) {
          c3.setHex(colour(i, k));
          for (let v = 0; v < 6; v++) col.push(c3.r, c3.g, c3.b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (colour) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  };

  const painted = trackMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }));
  const teal = trackMat(new THREE.MeshStandardMaterial({ color: TEAL, roughness: 0.75, side: THREE.DoubleSide }));
  const pale = trackMat(new THREE.MeshStandardMaterial({ color: 0xcfd6d3, roughness: 0.85, side: THREE.DoubleSide }));
  const grass = trackMat(new THREE.MeshStandardMaterial({ color: 0x4c8f3a, roughness: 0.95, side: THREE.DoubleSide }));
  // Steel lattice under the roof
  const lattice = canvasTexture(128, 128, (c) => {
    c.fillStyle = '#4b4540';
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = '#8b857b';
    c.lineWidth = 5;
    for (const k of [0, 64, 128]) {
      c.beginPath();
      c.moveTo(k, 0);
      c.lineTo(k, 128);
      c.moveTo(0, k);
      c.lineTo(128, k);
      c.stroke();
    }
    c.lineWidth = 3;
    for (const [x, z] of [[0, 0], [64, 0], [0, 64], [64, 64]]) {
      c.beginPath();
      c.moveTo(x, z);
      c.lineTo(x + 64, z + 64);
      c.moveTo(x + 64, z);
      c.lineTo(x, z + 64);
      c.stroke();
    }
  }, true);
  const under = trackMat(new THREE.MeshStandardMaterial({ map: lattice, roughness: 0.9, side: THREE.DoubleSide }));
  under.addEventListener('dispose', () => lattice.dispose());

  // Open storeys above the shops: slab edges, ring beams and the back of the stands behind them
  const wall = -WALL_M;
  add(sweep([[0, -3, wall - 0.3], [0, 12.4, wall - 0.3]]), mats.dark, false);
  add(sweep([[0, 12.4, wall - 0.3], [0, 12.4, wall + 1.3], [0, 13.7, wall + 1.3], [0, 13.7, wall - 9]]), teal);
  for (const h of [17.4, 21.6]) add(sweep([[0, h, wall - 1], [0, h, wall + 0.3], [0, h + 0.9, wall + 0.3], [0, h + 0.9, wall - 1]]), teal, false);
  add(sweep([[0, 13, wall - 9], [0, 24.5, wall - 5]]), mats.dark, false);

  // Three tiers of coloured seats, each ending in a parapet
  const seat = (i: number, k: number): number => SEAT_COLOURS[(Math.floor(i / 6) + k * 2) % SEAT_COLOURS.length];
  add(sweep([[0.3, 24.5], [0.4, 21], [0.5, 17.5], [0.58, 14.6]], seat), painted, false);
  add(sweep([[0.58, 15.6], [0.58, 11.6], [0.6, 11.6]]), pale, false);
  add(sweep([[0.56, 11.4], [0.66, 9], [0.78, 6]], seat), painted, false);
  add(sweep([[0.78, 7], [0.78, 3.4]]), pale, false);
  add(sweep([[0.76, 4.6], [0.86, 3], [0.95, 1.6]], seat), painted, false);
  add(sweep([[0.95, 2.5], [0.95, 0]]), pale, false);

  // Wide roof of folded panels: ridges and valleys alternate, which gives the edge its zigzag
  const fold = (i: number): number => (i % 2 ? 0 : i % 4 ? 1 : -1);
  const top = (i: number): Node[] => {
    const f = fold(i);
    return [[0, 28.8 + f * 1.25, f], [0.45, 26.6 + f * 0.5], [0.87, 27.4 - f * 0.9, f]];
  };
  add(sweep(top, (i) => [0xc98a6c, 0xc18064, 0xcd9072, 0xc4866a][Math.floor(i / 2) % 4]), painted);
  const soffit = (i: number): Node[] => top(i).map(([t, h, o]) => [t, h - 1.3, o] as const);
  add(sweep(soffit), under, false);
  for (const e of [0, 2]) add(sweep((i) => [top(i)[e], soffit(i)[e]]), pale, false);

  // Columns, and the raking arms that carry the roof out over the street
  const b = new GeoBatch();
  const v = (i: number, h: number, out: number): THREE.Vector3 => {
    const p = rim(i, out);
    return new THREE.Vector3(p[0], h, p[1]);
  };
  for (let i = 0; i < SEGMENTS; i++) {
    b.beam('teal', v(i, 13, wall - 0.3), v(i, 25, wall - 0.3), 0.7, 0.9);
    if (i % 2) continue;
    b.beam('teal', v(i, 14.4, wall), v(i, 22.6, wall + 6.4), 0.8, 1.1);
    b.beam('teal', v(i, 21.8, wall), v(i, 22.8, wall + 6.6), 0.8, 0.9);
    b.beam('teal', v(i, 22.4, wall + 6.2), v(i, 27.2 + fold(i), wall + 7.4), 0.7, 0.8);
  }

  // Floodlight frames that lean in over the roof
  for (const i of [6, 22, 42, 58]) {
    const [cx, cz] = at(i, 0.45);
    const a = (i / SEGMENTS) * Math.PI * 2;
    const p = (side: number, h: number, lean: number): THREE.Vector3 =>
      new THREE.Vector3(cx - Math.cos(a) * lean - Math.sin(a) * side, h, cz - Math.sin(a) * lean + Math.cos(a) * side);
    for (const s of [-5, 5]) {
      b.beam('steel', p(s, 25.5, -5), p(s, 45, 6), 0.7);
      b.beam('steel', p(s, 25.5, 4), p(s, 38, 2.2), 0.4);
    }
    b.beam('steel', p(-5, 33, -0.7), p(5, 33, -0.7), 0.5);
    b.beam('steel', p(-5, 33, -0.7), p(5, 41, 3.8), 0.3);
    b.beam('steel', p(5, 33, -0.7), p(-5, 41, 3.8), 0.3);
    for (const h of [0, 1.7, 3.4]) b.beam('bulbs', p(-7.5, 42.2 + h, 5 + h * 0.4), p(7.5, 42.2 + h, 5 + h * 0.4), 1.1, 1.2);
  }
  for (const [key, geo] of b.geometries()) add(geo, { teal, steel: mats.steel, bulbs: mats.bulbs }[key]!, key === 'teal');

  const field = new THREE.ShapeGeometry(new THREE.Shape(Array.from({ length: SEGMENTS }, (_, i) => {
    const p = at(i, 0.96);
    return new THREE.Vector2(p[0], -p[1]);
  })));
  field.rotateX(-Math.PI / 2);
  add(field, grass, false).position.y = 0.6;
  const marks = canvasTexture(1024, 662, (c) => {
    for (let k = 0; k < 14; k++) {
      c.fillStyle = k % 2 ? '#4a9636' : '#569f40';
      c.fillRect((k * 1024) / 14, 0, 1024 / 14 + 1, 662);
    }
    c.strokeStyle = '#eef5ea';
    c.lineWidth = 3;
    const M = 9.4;
    const box = (x: number, w: number, h: number): void => c.strokeRect(x, 331 - (h * M) / 2, w * M, h * M);
    c.strokeRect(20, 12, 984, 638);
    c.beginPath();
    c.moveTo(512, 12);
    c.lineTo(512, 650);
    c.stroke();
    c.beginPath();
    c.arc(512, 331, 9.15 * M, 0, Math.PI * 2);
    c.stroke();
    for (const [w, h] of [[16.5, 40.3], [5.5, 18.3]]) {
      box(20, w, h);
      box(1004 - w * M, w, h);
    }
  });
  const marksMat = trackMat(new THREE.MeshStandardMaterial({ map: marks, roughness: 0.95 }));
  marksMat.addEventListener('dispose', () => marks.dispose());
  const lines = new THREE.PlaneGeometry(109, 70.5);
  lines.rotateX(-Math.PI / 2);
  const m = add(lines, marksMat, false);
  m.position.set(3, 0.68, 0);
  // Its long side follows the mapped pitch, about 13 degrees off north to south
  m.rotation.y = -Math.PI / 2 + 0.22;
  return g;
}
