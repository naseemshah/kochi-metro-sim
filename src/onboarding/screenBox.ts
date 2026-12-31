// SPDX-License-Identifier: GPL-3.0-or-later
//
// Where something is on the screen: a part of the page, or a thing in the 3D world.
import * as THREE from 'three';
import type { Box } from './placeCard';

export function boxOfElements(els: ReadonlyArray<Element | null>): Box | null {
  const rects = els.filter((e): e is Element => !!e).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.left));
  const y = Math.min(...rects.map((r) => r.top));
  return { x, y, w: Math.max(...rects.map((r) => r.right)) - x, h: Math.max(...rects.map((r) => r.bottom)) - y };
}

const corner = new THREE.Vector3();

/** Null if any of it is behind the viewer or most of it off the screen. */
export function boxOfObjects(objects: readonly THREE.Object3D[], camera: THREE.PerspectiveCamera, view: { w: number; h: number }): Box | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  camera.updateMatrixWorld();
  for (const o of objects) {
    o.updateWorldMatrix(true, true);
    let behind = false;
    o.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const g = m.geometry as THREE.BufferGeometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(m.matrixWorld).project(camera);
        if (corner.z > 1) behind = true;
        x0 = Math.min(x0, corner.x);
        x1 = Math.max(x1, corner.x);
        y0 = Math.min(y0, corner.y);
        y1 = Math.max(y1, corner.y);
      }
    });
    if (behind) return null;
  }
  if (!Number.isFinite(x0)) return null;
  const px = (v: number): number => ((v + 1) / 2) * view.w;
  const py = (v: number): number => ((1 - v) / 2) * view.h;
  const [l, r, t, b] = [Math.max(4, px(x0)), Math.min(view.w - 4, px(x1)), Math.max(4, py(y1)), Math.min(view.h - 4, py(y0))];
  const all = (px(x1) - px(x0)) * (py(y0) - py(y1));
  return r - l < 6 || b - t < 6 || (r - l) * (b - t) < all * 0.4 ? null : { x: l, y: t, w: r - l, h: b - t };
}
