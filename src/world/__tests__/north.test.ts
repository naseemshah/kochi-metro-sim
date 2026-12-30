import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { BRIDGE_ENDS, DECK_Y, buildNorthRoad, deckHeight, type NorthData, type Side } from '../northRoad';
import { ChunkFrame } from '../vegPlacement';

const read = <T>(f: string): T => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')) as T;
const spline = new TrackSpline(read<TrackData>('track_blue_line.json'));
const data = read<NorthData>('aluva_north.json');
const road = buildNorthRoad(spline, data);

function inside(ring: number[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

describe('the highway past Aluva', () => {
  it('raises the Aluva viaduct above the NH 544 bridge and eases back smoothly', () => {
    const railY = spline.sampleAt(0).y;
    const bridgeCrownY = DECK_Y + 9.4 + 0.625;
    expect(railY - 2.3 - bridgeCrownY).toBeGreaterThan(2.9);
    expect(spline.sampleAt(150).y).toBeCloseTo(17, 0);
    expect(spline.sampleAt(750).y).toBeCloseTo(9, 0);
    for (const p of spline.samples) {
      if (p.s > 750) break;
      expect(Math.abs(p.grade)).toBeLessThan(0.03);
    }
  });

  it('carries the line on without a jump and reaches past the bridges', () => {
    expect(road.line.startM).toBeLessThan(-600);
    let p = road.line.sampleAt(20);
    for (let s = 15; s >= road.line.startM; s -= 5) {
      const q = road.line.sampleAt(s);
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(6);
      expect(Math.hypot(q.rx, q.rz)).toBeCloseTo(1, 5);
      expect(p.rx * q.rx + p.rz * q.rz).toBeGreaterThan(0.9);
      p = q;
    }
    expect(road.line.sampleAt(100)).toEqual(spline.sampleAt(100));
  });

  it('crosses the river on the bridges and nowhere else', () => {
    for (const side of ['south', 'north'] as Side[]) {
      const way = road.carriageway(side);
      const [from, to] = BRIDGE_ENDS[side];
      let wet = 0;
      for (let a = -625; a <= 250; a += 5) {
        const p = way.sampleAt(a);
        if (!data.river.some((r) => inside(r, p.x, p.z))) continue;
        wet++;
        expect(a, `${side} carriageway in the river at ${a}`).toBeGreaterThanOrEqual(from);
        expect(a, `${side} carriageway in the river at ${a}`).toBeLessThanOrEqual(to);
        expect(deckHeight(side, a)).toBeCloseTo(1.7, 3);
      }
      expect(wet).toBeGreaterThan(15);
    }
  });

  it('gives the land up there to scenery chunks of its own', () => {
    const p = road.line.sampleAt(-300);
    expect(new ChunkFrame(road.line, -500, 0).lateral(p.x + p.rx * 40, p.z + p.rz * 40)).toBeGreaterThan(30);
    expect(new ChunkFrame(road.line, 0, 500).lateral(p.x + p.rx * 40, p.z + p.rz * 40)).toBe(-1);
  });
});
