import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { PathLike } from '../geoKit';
import { buildSwitchPoints } from '../switchPoints';
import { HALF_GAUGE, type TrackMaterials } from '../trackShapes';
import { stepsOutside } from '../viaduct';

// Looking along -z, so right is +x
const pose = (x: number, d: number) => ({ x, y: 0, z: -d, tx: 0, ty: 0, tz: -1, rx: 1, ry: 0, rz: 0 });
const through = { sampleAt: (d: number) => pose(0, d) } as unknown as PathLike;
const leaving = { sampleAt: (d: number) => pose(0.4 * (d / 24) ** 2, d) } as unknown as PathLike;

describe('switch points', () => {
  const headOf = (hand: 1 | -1, path: PathLike): THREE.Mesh => buildSwitchPoints(through, path, { galv: new THREE.MeshStandardMaterial() } as TrackMaterials, hand).group.children
    .map((o) => o as THREE.Mesh)
    .find((m) => {
      if (!m.geometry.morphAttributes.position) return false;
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox!.min.y > 0.05;
    })!;
  const right = headOf(1, leaving);

  /** Middle of each blade's running surface at a distance from the tips, left one first. */
  const blades = (position: number, d: number, head = right): number[] => {
    const a = head.geometry.attributes.position;
    const b = head.geometry.morphAttributes.position![0];
    const xs: number[] = [];
    for (let i = 0; i < a.count; i++) {
      if (Math.abs(a.getZ(i) + d) < 1e-3) xs.push(a.getX(i) + (b.getX(i) - a.getX(i)) * position);
    }
    const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    return [mean(xs.filter((x) => x < 0)), mean(xs.filter((x) => x > 0))];
  };

  it('closes one blade on its rail and opens the other, for each route', () => {
    const [leftBlue, rightBlue] = blades(0, 0);
    expect(rightBlue).toBeCloseTo(HALF_GAUGE, 3);
    expect(leftBlue).toBeGreaterThan(-HALF_GAUGE + 0.2);
    const [leftPink, rightPink] = blades(1, 0);
    expect(leftPink).toBeCloseTo(-HALF_GAUGE, 3);
    expect(rightPink).toBeLessThan(HALF_GAUGE - 0.2);
  });

  it('works the other way about for a route that leaves to the left', () => {
    const mirrored = { sampleAt: (d: number) => pose(-0.4 * (d / 24) ** 2, d) } as unknown as PathLike;
    const [leftBlue, rightBlue] = blades(0, 0, headOf(-1, mirrored));
    expect(leftBlue).toBeCloseTo(-HALF_GAUGE, 3);
    expect(rightBlue).toBeLessThan(HALF_GAUGE - 0.2);
    const [leftPink, rightPink] = blades(1, 0, headOf(-1, mirrored));
    expect(rightPink).toBeCloseTo(HALF_GAUGE, 3);
    expect(leftPink).toBeGreaterThan(-HALF_GAUGE + 0.2);
  });

  it('keeps the far ends of the blades still', () => {
    const [l0, r0] = blades(0, 24);
    const [l1, r1] = blades(1, 24);
    expect(l1).toBeCloseTo(l0, 4);
    expect(r1).toBeCloseTo(r0, 4);
  });
});

describe('stepsOutside', () => {
  it('leaves a gap where the zone lies', () => {
    expect(stepsOutside([0, 10, 20, 30], { from: 12, to: 24 })).toEqual([[0, 10, 12], [24, 30]]);
    expect(stepsOutside([0, 10], { from: 12, to: 24 })).toEqual([[0, 10]]);
    expect(stepsOutside([14, 20], { from: 12, to: 24 })).toEqual([]);
    expect(stepsOutside([10, 20, 30], { from: 5, to: 24 })).toEqual([[24, 30]]);
  });
});
