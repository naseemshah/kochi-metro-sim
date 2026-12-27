// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 siddharth2798 and Kochi Metro Blue Line Simulator contributors
// Jawaharlal Nehru International Stadium, Kaloor: at its mapped place and size, some 265 m from the
// line at its nearest. Outline and pitch © OpenStreetMap contributors (ODbL), ways 37768684 and
// 363018492. Heights, tiers and roof are estimates; no drawings or height data were found.

import * as THREE from 'three';

type Pt = readonly [number, number];

/** Outer wall and edge of the pitch, in world metres. */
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
const CENTRE: Pt = [-5315, 12564];
const SEGMENTS = 72;

export const JLN_STADIUM_ZONE = { x: CENTRE[0], z: CENTRE[1], r: 138 };

/** Distance from the centre to a polygon in each of the evenly spaced directions. */
function radii(poly: Pt[]): number[] {
  return Array.from({ length: SEGMENTS }, (_, i) => {
    const a = (i / SEGMENTS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let best = 0;
    for (let k = 0; k < poly.length; k++) {
      const x0 = poly[k][0] - CENTRE[0];
      const z0 = poly[k][1] - CENTRE[1];
      const ex = poly[(k + 1) % poly.length][0] - CENTRE[0] - x0;
      const ez = poly[(k + 1) % poly.length][1] - CENTRE[1] - z0;
      const det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const r = (x0 * ez - z0 * ex) / det;
      const t = (x0 * dz - z0 * dx) / det;
      if (r > best && t >= -1e-6 && t <= 1 + 1e-6) best = r;
    }
    return best;
  });
}

/** Level under the stadium: the lowest ground along its wall, so that no part of it hovers. */
export function stadiumGround(groundAt: (x: number, z: number) => number): number {
  return Math.min(...OUTLINE.map(([x, z]) => groundAt(x, z)));
}

export interface StadiumMaterials {
  dark: THREE.Material;
  steel: THREE.Material;
  bulbs: THREE.Material;
  sign: THREE.Material;
}

export function buildJlnStadium(
  mats: StadiumMaterials,
  y: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'jln-stadium';
  g.position.set(CENTRE[0], y, CENTRE[1]);
  const outer = radii(OUTLINE);
  const inner = radii(PITCH);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true): THREE.Mesh => {
    const m = new THREE.Mesh(trackGeo(geo), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  /** A point at direction `i`: `t` runs from the outer wall (0) to the pitch (1); `out` is metres beyond. */
  const at = (i: number, t: number, out = 0): Pt => {
    const k = i % SEGMENTS;
    const a = (k / SEGMENTS) * Math.PI * 2;
    const r = outer[k] + (inner[k] - outer[k]) * t + out;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  /** Surface swept round the bowl along a profile of [t, height, metres beyond]. */
  const sweep = (profile: Array<readonly [number, number, number?]>): THREE.BufferGeometry => {
    const pos: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      for (let k = 0; k + 1 < profile.length; k++) {
        const [t0, y0, o0 = 0] = profile[k];
        const [t1, y1, o1 = 0] = profile[k + 1];
        const a = at(i, t0, o0);
        const b = at(i + 1, t0, o0);
        const c = at(i + 1, t1, o1);
        const d = at(i, t1, o1);
        pos.push(a[0], y0, a[1], d[0], y1, d[1], b[0], y0, b[1], b[0], y0, b[1], d[0], y1, d[1], c[0], y1, c[1]);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  };

  const seats = trackMat(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.75, side: THREE.DoubleSide }));
  const roof = trackMat(new THREE.MeshStandardMaterial({ color: 0x5ab4e5, roughness: 0.38, metalness: 0.25, side: THREE.DoubleSide }));
  const shell = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e7ea, roughness: 0.78, side: THREE.DoubleSide }));
  const grass = trackMat(new THREE.MeshStandardMaterial({ color: 0x3f8f3a, roughness: 0.95, side: THREE.DoubleSide }));

  // Set-back wall behind an open concrete frame, with a slab edge at every floor
  add(sweep([[0.12, -3], [0.12, 21]]), mats.dark, false);
  for (const h of [5.2, 10.4, 15.6]) add(sweep([[0.12, h - 0.6], [0, h - 0.6], [0, h + 0.5], [0.12, h + 0.5]]), shell, false);
  add(sweep([[0.12, 20], [0, 20.4, 2.5], [0, 23.4, 3.2], [0.06, 23.4]]), shell);
  // Three tiers of seats, each ending in a parapet
  add(sweep([[0.06, 23], [0.36, 14.6]]), seats, false);
  add(sweep([[0.36, 15.6], [0.36, 11.6], [0.4, 11.6]]), shell, false);
  add(sweep([[0.34, 11.4], [0.64, 6]]), seats, false);
  add(sweep([[0.64, 7], [0.64, 3.4]]), shell, false);
  add(sweep([[0.62, 4.6], [0.93, 1.6]]), seats, false);
  add(sweep([[0.93, 2.5], [0.93, 0]]), shell, false);
  // Roof over the upper tier
  add(sweep([[0, 27.2, 4], [0.42, 30.4]]), roof);
  add(sweep([[0.42, 30.4], [0.42, 29.2]]), shell, false);

  const pitch = new THREE.Shape(Array.from({ length: SEGMENTS }, (_, i) => {
    const p = at(i, 0.94);
    return new THREE.Vector2(p[0], -p[1]);
  }));
  const pitchGeo = new THREE.ShapeGeometry(pitch);
  pitchGeo.rotateX(-Math.PI / 2);
  add(pitchGeo, grass, false).position.y = 0.6;

  // Columns of the frame, and struts that carry the roof
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const columns = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(1.5, 24, 0.8)), shell, SEGMENTS);
  const struts = new THREE.InstancedMesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 6, 6)), mats.steel, SEGMENTS);
  for (let i = 0; i < SEGMENTS; i++) {
    q.setFromAxisAngle(up, -(i / SEGMENTS) * Math.PI * 2);
    const c = at(i, 0, -0.6);
    columns.setMatrixAt(i, m4.compose(new THREE.Vector3(c[0], 9, c[1]), q, one));
    const s = at(i, 0.06);
    struts.setMatrixAt(i, m4.compose(new THREE.Vector3(s[0], 25.4, s[1]), q, one));
  }
  columns.castShadow = true;
  g.add(columns, struts);

  // Four floodlight towers outside the bowl
  const mast = trackGeo(new THREE.CylinderGeometry(0.9, 1.7, 58, 8));
  const head = trackGeo(new THREE.BoxGeometry(13, 8, 1.6));
  for (let i = 0; i < 4; i++) {
    const p = at(Math.round(SEGMENTS * (0.125 + i * 0.25)), 0, 6);
    const m = new THREE.Mesh(mast, mats.steel);
    m.position.set(p[0], 29, p[1]);
    m.castShadow = true;
    const h = new THREE.Mesh(head, mats.bulbs);
    h.position.set(p[0], 60, p[1]);
    h.rotation.set(0.35, Math.atan2(-p[0], -p[1]), 0, 'YXZ');
    g.add(m, h);
  }

  // Name on the side that faces the station
  const p = at(Math.round(SEGMENTS * 0.68), 0, 5.6);
  const sign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(56, 7.9)), mats.sign);
  sign.position.set(p[0], 18.5, p[1]);
  sign.rotation.y = Math.atan2(p[0], p[1]);
  g.add(sign);
  return g;
}
