import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GeoBatch } from '../geoKit';
import {
  MovingParts, PITCH, addEscalator, addLift, addStairs, addStreetHall, ceilingGap, hallExtent, liftCycle, pieces, platformAccess, within,
} from '../stationAccess';

const boxOf = (gs: Iterable<THREE.BufferGeometry>): THREE.Box3 => {
  const box = new THREE.Box3();
  for (const g of gs) box.union(new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute));
  return box;
};
const finite = (b: GeoBatch) => [...b.geometries().values()].every((g) => (g.attributes.position.array as Float32Array).every(Number.isFinite));
const still = new THREE.Matrix4();

describe('Stairs, escalators and lifts on a platform', () => {
  it('fits every opening between two columns', () => {
    for (const bays of [15, 16]) {
      const bay = 120 / bays;
      for (const side of [1, -1] as const) {
        const a = platformAccess(1000, 1120, bays, side, false);
        for (const r of [a.lift, ...a.flights.map((f) => f.taken)]) {
          for (let k = 0; k <= bays; k++) expect(within(1000 + k * bay, r, 0.4), `column ${k}`).toBe(false);
        }
        expect(new Set(a.flights.map((f) => f.dir)).size).toBe(2);
        expect(within(a.liftS, a.all)).toBe(true);
      }
    }
  });

  it('cuts a floor into pieces that cover it once', () => {
    const cut = pieces(0, 100, [[20, 30], [25, 40], [-5, 3]]);
    expect(cut.reduce((n, [a, b]) => n + b - a, 0)).toBeCloseTo(100);
    expect(cut[0]).toEqual([0, 3]);
  });

  it('leaves the ceiling out wherever a flight has less than standing height under it', () => {
    const [a, b] = ceilingGap(6.4, 6.4 / PITCH, 4.5);
    const height = (z: number) => 6.4 - z * PITCH;
    expect(height(b) + 2.39).toBeLessThan(4.5);
    expect(height(a)).toBeGreaterThan(4.5);
  });
});

describe('Shapes', () => {
  it('lands stairs on both floors, with a landing or without', () => {
    for (const landing of [0, 1.1]) {
      const b = new GeoBatch();
      addStairs(b, still, { x0: -1, x1: 1, rise: 6, run: 6 / PITCH, landing });
      expect(finite(b)).toBe(true);
      const box = boxOf([b.geometries().get('granite')!]);
      expect(box.max.y).toBeCloseTo(0);
      expect(box.min.y).toBeCloseTo(-6);
      expect(box.max.z).toBeCloseTo(6 / PITCH);
    }
  });

  it('brings every escalator step to the place of the next, and hides it under the plates at the ends', () => {
    for (const up of [true, false]) {
      const parts = new MovingParts();
      addEscalator(new GeoBatch(), parts, still, { x: 0, width: 0.8, rise: 7, run: 7 / PITCH, up });
      const tread = parts.build({ tread: new THREE.MeshBasicMaterial(), yellow: new THREE.MeshBasicMaterial() })[0].geometry;
      const [p, m] = [tread.attributes.position, tread.attributes.aMove];
      expect(m.getY(0) > 0).toBe(up);
      for (const u of [0, 0.5, 1]) {
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i) + m.getY(i) * u;
          const z = p.getZ(i) + m.getZ(i) * u;
          if (z < 0.4) expect(y).toBeLessThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(0);
          expect(z).toBeGreaterThan(-0.05);
        }
      }
    }
  });

  it('opens the lift doors only while the car stands at that floor', () => {
    let [a, b] = [0, 0];
    for (let t = 0; t < 90; t += 0.05) {
      const l = liftCycle(t);
      if (l.doorA > 0) expect(l.car).toBe(0);
      if (l.doorB > 0) expect(l.car).toBe(1);
      a = Math.max(a, l.doorA);
      b = Math.max(b, l.doorB);
    }
    expect([a, b]).toEqual([1, 1]);
  });

  it('keeps a street entrance behind the kerb and inside the ground kept free for it', () => {
    for (const rise of [3, 6, 9, 11]) {
      const [shell, detail] = [new GeoBatch(), new GeoBatch()];
      addStreetHall(shell, detail, new MovingParts(), still, { rise, inward: -1, reach: 4.3 });
      expect(finite(shell) && finite(detail)).toBe(true);
      const box = boxOf([...shell.geometries().values(), ...detail.geometries().values()]);
      // Its middle is 13.4 m from the middle of the road: kerb at 10.8 m, buildings from 18 m
      expect(box.max.x).toBeLessThan(18 - 13.4);
      const street = boxOf([shell.geometries().get('teal')!]);
      expect(street.max.x).toBeLessThan(13.4 - 10.8);
      const [z0, z1] = hallExtent(rise);
      expect(box.min.z).toBeGreaterThan(z0 - 0.05);
      expect(box.max.z).toBeLessThan(z1 + 0.05);
    }
  });

  it('draws a lift with doors at both floors', () => {
    const b = new GeoBatch();
    const parts = new MovingParts();
    addLift(b, parts, still, { size: [1.9, 1.9], door: 1, drop: 6, glass: [-6, 3], floors: ['upper', 'lower'], startsLow: false, cap: true });
    expect(finite(b)).toBe(true);
    const mats = Object.fromEntries(['stainless', 'clear', 'led', 'tread'].map((k) => [k, new THREE.MeshBasicMaterial()]));
    const drives = new Set(parts.build(mats).flatMap((x) => Array.from({ length: x.geometry.attributes.aMove.count }, (_, i) => x.geometry.attributes.aMove.getW(i))));
    expect(drives).toEqual(new Set([1, 2, 3]));
  });
});
