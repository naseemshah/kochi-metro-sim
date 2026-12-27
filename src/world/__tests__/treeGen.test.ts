// SPDX-License-Identifier: GPL-3.0-or-later
import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { buildPlantLibrary } from '../treeGen';

const tris = (g: BufferGeometry): number => g.index!.count / 3;

describe('procedural plants', () => {
  const lib = buildPlantLibrary();
  const all: Array<[string, BufferGeometry]> = [
    ...Object.entries(lib.trees).flatMap(([k, t]): Array<[string, BufferGeometry]> => [[`${k} near`, t.near], [`${k} mid`, t.mid]]),
    ...Object.entries(lib.far),
    ['grove', lib.grove],
    ['shrub', lib.shrub],
    ['banana', lib.banana],
  ];

  it('stays within the triangle budget and gets cheaper with distance', () => {
    if (process.env.VEG_VERBOSE) console.log(all.map(([k, g]) => `${k}:${tris(g)}`).join('  '));
    for (const t of Object.values(lib.trees)) {
      expect(tris(t.near)).toBeLessThan(1100);
      expect(tris(t.mid)).toBeLessThan(260);
      expect(tris(t.mid)).toBeLessThan(tris(t.near) * 0.45);
      expect(tris(lib.far[t.far])).toBeLessThan(60);
    }
    expect(tris(lib.grove)).toBeLessThan(140);
  });

  it('has finite geometry, stands on the ground and fits its stated crown', () => {
    for (const [name, g] of all) {
      for (const a of ['position', 'normal', 'uv', 'color', 'sway']) {
        expect(Array.from(g.attributes[a].array).every(Number.isFinite), `${name} ${a}`).toBe(true);
      }
      g.computeBoundingBox();
      // Corners of the big distant cards may dip below ground, where nobody sees them.
      expect(g.boundingBox!.min.y, name).toBeGreaterThan(name in lib.far || name === 'grove' ? -3.5 : -0.9);
    }
    for (const [name, t] of Object.entries(lib.trees)) {
      const p = t.near.attributes.position;
      let inside = 0;
      for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i), p.getZ(i)) <= t.crownR * 1.1) inside++;
      expect(inside / p.count, name).toBeGreaterThan(0.9);
      expect(t.near.boundingBox!.max.y, name).toBeGreaterThan(t.heightM * 0.85);
      expect(t.near.boundingBox!.max.y, name).toBeLessThan(t.heightM * 1.45);
    }
  });

  it('is repeatable', () => {
    const again = buildPlantLibrary();
    expect(Array.from(again.trees.mango.near.attributes.position.array)).toEqual(
      Array.from(lib.trees.mango.near.attributes.position.array)
    );
  });
});
