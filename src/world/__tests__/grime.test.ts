// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { grimeMap, paintGrime } from '../grime';
import { buildStations } from '../stations';

const line = new TrackSpline(JSON.parse(readFileSync('public/data/track_blue_line.json', 'utf8')) as TrackData);
const all = JSON.parse(readFileSync('data/processed/stations.json', 'utf8')) as StationData[];

beforeAll(() => {
  const ctx: unknown = new Proxy({}, {
    get: (_, k) =>
      k === 'canvas' ? { width: 64, height: 64 } : k === 'measureText' ? () => ({ width: 10 }) : () => ({ addColorStop: () => undefined }),
    set: () => true,
  });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx, width: 64, height: 64 }) });
});
afterAll(() => void vi.unstubAllGlobals());

describe('painted dirt', () => {
  it('is one picture in the graphics memory, however many materials wear it', () => {
    const [a, b] = [grimeMap(), grimeMap(3, 0.5)];
    expect(a).not.toBe(b);
    expect(a.source).toBe(b.source);
    expect(b.repeat.toArray()).toEqual([3, 0.5]);
  });

  it('stays inside the part of a picture that it is given', () => {
    const clips: number[][] = [];
    const ctx = new Proxy({}, {
      get: (_, k) => (k === 'rect' ? (...r: number[]) => void clips.push(r) : () => ({ addColorStop: () => undefined })),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    paintGrime(ctx, { seed: 1, area: [10, 20, 30, 40] });
    expect(clips).toEqual([[10, 20, 30, 40]]);
  });
});

describe('what hangs over a platform', () => {
  it('is held by the roof, and does not come out of it', () => {
    const st = all.find((s) => s.code === 'PNCU')!;
    const { group } = buildStations(line, [st]);
    const at = group.children.findIndex((c) => c.name === 'station-PNCU');
    const meshes: THREE.Mesh[] = [];
    group.children[at + 1].traverse((o) => void ((o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh)));
    const steel = meshes.find((m) => (m.material as THREE.MeshStandardMaterial).color?.getHex() === 0x7d9691)!;
    const roof: THREE.Mesh[] = [];
    group.children[at].traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.MeshStandardMaterial).color?.getHex() === 0xc9d0cf) roof.push(m);
    });
    group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const pos = steel.geometry.attributes.position;
    // Boxes come as 24 corners each; the rods of the signs are the upright ones 4 or 5 cm thick
    let rods = 0;
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i + 24 <= pos.count; i++) {
      box.makeEmpty();
      for (let k = 0; k < 24; k++) box.expandByPoint(v.fromBufferAttribute(pos, i + k));
      const size = box.getSize(new THREE.Vector3());
      if (Math.max(size.x, size.z) > 0.075 || size.y < 2 || Math.min(size.x, size.z) < 0.038) continue;
      rods++;
      const mid = box.getCenter(new THREE.Vector3());
      ray.set(new THREE.Vector3(mid.x, box.max.y + 20, mid.z), new THREE.Vector3(0, -1, 0));
      const sheet = ray.intersectObjects(roof)[0].point.y;
      const where = `rod at ${mid.x.toFixed(1)}, ${mid.z.toFixed(1)}`;
      expect(box.max.y, where).toBeLessThan(sheet);
      expect(box.max.y, where).toBeGreaterThan(sheet - 0.25);
      i += 23;
    }
    expect(rods).toBeGreaterThanOrEqual(24);
  });
});
