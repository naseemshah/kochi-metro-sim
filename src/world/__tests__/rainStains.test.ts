// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { GeoBatch, at, type PathLike } from '../geoKit';
import { addPierColumn, addPierPart } from '../pierLook';
import { STAIN, WALL_RUN_M, streakRow } from '../rainStains';
import { columnGeometry, hammerheadGeometry, parapetAt } from '../trackShapes';

const straight = { sampleAt: (s: number) => ({ x: 0, y: 12, z: -s, rx: 1, rz: 0, tx: 0, tz: -1 }) } as unknown as PathLike;
/** Every corner of a batch's only piece: where it is, where it faces, and its stain. */
function corners(b: GeoBatch, key: string) {
  const { position, normal, [STAIN]: stain } = b.geometries().get(key)!.attributes;
  return Array.from({ length: position.count }, (_, i) => ({
    y: position.getY(i), up: normal.getY(i), reach: stain?.getY(i) ?? 0, dust: stain?.getZ(i) ?? 0, along: stain?.getX(i) ?? 0,
  }));
}

describe('rain stains', () => {
  it('run down the upright faces of an edge wall, from its top', () => {
    const b = new GeoBatch().ribbon('concrete', straight, [0, 10], parapetAt(4.24, 1), { closed: true, caps: true, rainRunM: WALL_RUN_M });
    for (const c of corners(b, 'concrete')) {
      if (Math.abs(c.up) > 0.5) expect(c.reach).toBe(0);
      else if (c.reach) expect(c.reach).toBeCloseTo(1 - (12 + 1.02 - c.y) / WALL_RUN_M, 5);
    }
    expect(Math.max(...corners(b, 'concrete').map((c) => c.reach))).toBeCloseTo(1, 5);
  });

  it('leave pieces alone that do not ask for them', () => {
    const b = new GeoBatch().ribbon('concrete', straight, [0, 10], parapetAt(4.24, 1), { closed: true });
    expect(b.geometries().get('concrete')!.attributes[STAIN]).toBeUndefined();
    b.ribbon('concrete', straight, [10, 20], parapetAt(4.24, 1), { closed: true, rainRunM: WALL_RUN_M });
    b.box('concrete', 1, 1, 1, at(0, 0, 0));
    const { position, [STAIN]: stain } = b.geometries().get('concrete')!.attributes;
    expect(stain.count).toBe(position.count);
    expect([stain.getX(0), stain.getY(0), stain.getZ(0)]).toEqual([0, 0, 0]);
    expect(stain.getY(stain.count - 1)).toBe(0);
  });

  it('go on from a crosshead to its column, with dust at the foot only', () => {
    const b = new GeoBatch();
    const top = 10;
    addPierPart(b, top, 0, () => b.add('pier', hammerheadGeometry(), at(50, top, 30)));
    addPierColumn(b, columnGeometry(), at(50, 0, 30), top - 1.6);
    const all = corners(b, 'pier');
    const headEdge = all.filter((c) => c.reach > 0.99);
    expect(headEdge.length).toBeGreaterThan(0);
    const foot = all.filter((c) => c.y < 0.01);
    const neck = all.filter((c) => Math.abs(c.y - (top - 1.6)) < 0.01);
    for (const c of foot) expect(c.dust).toBeCloseTo(1, 5);
    for (const c of neck) {
      expect(c.dust).toBeLessThan(0);
      if (c.reach) expect(c.reach).toBeGreaterThan(0.7);
    }
  });

  it('differ from pier to pier', () => {
    const along = (x: number): number => {
      const b = new GeoBatch();
      addPierColumn(b, columnGeometry(), at(x, 0, 30), 8);
      return corners(b, 'pier')[0].along;
    };
    expect(Math.abs(along(50) - along(75))).toBeGreaterThan(5);
  });

  it('leave clean concrete between the streaks', () => {
    const row = streakRow();
    const wide = Array.from({ length: row.length / 4 }, (_, i) => row[i * 4]);
    const clean = wide.filter((v) => v < 30).length / wide.length;
    expect(clean).toBeGreaterThan(0.25);
    expect(clean).toBeLessThan(0.8);
  });
});
