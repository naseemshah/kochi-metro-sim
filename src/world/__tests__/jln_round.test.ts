import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import { FOOTBALL, footballParts, JLN_ROUND_ZONES, shopInBay, stadiumRoad } from '../jlnRound';
import { JLN_STADIUM_ZONE, SEGMENTS, STADIUM_CENTRE, rim } from '../jlnStadium';

const spline = new TrackSpline(JSON.parse(readFileSync('public/data/track_blue_line.json', 'utf8')));
const toLine = (x: number, z: number): number => {
  let d = Infinity;
  for (let s = 13700; s < 15000; s += 2) {
    const p = spline.sampleAt(s);
    d = Math.min(d, Math.hypot(p.x - x, p.z - z));
  }
  return d;
};

describe('JLN Stadium surroundings', () => {
  it('keeps the arch and the football clear of the metro line and station', () => {
    // Cleared ground may come near the viaduct, never under it; what is built stays well away
    for (const z of JLN_ROUND_ZONES) expect(toLine(z.x, z.z) - z.r).toBeGreaterThan(12);
    for (const p of [stadiumRoad(0, -16), stadiumRoad(0, 15), FOOTBALL]) expect(toLine(...p)).toBeGreaterThan(30);
    const [ax, az] = stadiumRoad(0, 0);
    expect(toLine(ax, az)).toBeGreaterThan(50);
    expect(toLine(ax, az)).toBeLessThan(70);
  });

  it('stands the football between the carriageways, before the arch', () => {
    // Centre lines of the two mapped carriageways of Stadium Road beside it
    const off = (ax: number, az: number, bx: number, bz: number) =>
      ((FOOTBALL[0] - ax) * (bz - az) - (FOOTBALL[1] - az) * (bx - ax)) / Math.hypot(bx - ax, bz - az);
    const [east, west] = [off(-5431, 12208, -5377, 12362), off(-5441, 12211, -5386, 12366)];
    expect(east).toBeLessThan(-4);
    expect(west).toBeGreaterThan(4);
    expect(toLine(...FOOTBALL)).toBeLessThan(toLine(...stadiumRoad(0, 0)));
  });

  it('leads from the arch to the stadium', () => {
    const d = (p: readonly [number, number]) => Math.hypot(p[0] - STADIUM_CENTRE[0], p[1] - STADIUM_CENTRE[1]);
    expect(d(stadiumRoad(100, 0))).toBeLessThan(d(stadiumRoad(0, 0)) - 80);
  });

  it('keeps other scenery off the whole ring road', () => {
    for (let i = 0; i < SEGMENTS; i++) expect(Math.hypot(...rim(i, 10))).toBeLessThan(JLN_STADIUM_ZONE.r);
  });

  it('gives most bays facing the station an eatery', () => {
    const facing = Array.from({ length: 16 }, (_, k) => shopInBay(42 + k));
    expect(facing.filter((k) => k < 14).length).toBeGreaterThan(9);
  });

  it('makes a football of twelve pentagons joined by ninety seams', () => {
    const { pentagons, seams } = footballParts(1.7);
    expect(pentagons).toHaveLength(12);
    expect(pentagons.every((p) => p.length === 5)).toBe(true);
    expect(seams).toHaveLength(90);
    for (const p of pentagons.flat()) expect(p.length()).toBeCloseTo(1.7, 5);
  });
});
