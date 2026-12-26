import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GroundIndex, distanceToPolygon } from '../buildingIndex';

const square = [0, 0, 10, 0, 10, 10, 0, 10];

describe('GroundIndex', () => {
  it('measures distance to a footprint, zero inside', () => {
    expect(distanceToPolygon(square, 5, 5)).toBe(0);
    expect(distanceToPolygon(square, 13, 5)).toBeCloseTo(3);
    expect(distanceToPolygon(square, 13, 14)).toBeCloseTo(5);
  });

  it('keeps a tree crown clear of walls and carriageways, across cell borders', () => {
    const g = new GroundIndex();
    g.addPolygon(square.map((v) => v + 35));
    g.addRoad([100, 0, 200, 0], 8);
    expect(g.isBlocked(40, 40, 0.1)).toBe(true);
    expect(g.isBlocked(48, 40, 2.5)).toBe(false);
    expect(g.isBlocked(48, 40, 3.5)).toBe(true);
    expect(g.isBlocked(150, 6, 1.5)).toBe(false);
    expect(g.isBlocked(150, 6, 2.5)).toBe(true);
  });

  it('agrees with a full search over the real footprints', () => {
    const osm = JSON.parse(readFileSync('public/data/osm_corridor.json', 'utf8')) as {
      buildings: [number, number, number, number[]][];
    };
    const near = osm.buildings.filter((b) => b[0] < 2500).map((b) => b[3]);
    const g = new GroundIndex();
    near.forEach((f) => g.addPolygon(f));
    for (let i = 0; i < 300; i++) {
      const f = near[(i * 37) % near.length];
      const x = f[0] + ((i * 13) % 17) - 8;
      const z = f[1] + ((i * 7) % 19) - 9;
      expect(g.isBlocked(x, z, 3)).toBe(near.some((q) => distanceToPolygon(q, x, z) < 3));
    }
  });
});
