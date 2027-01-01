// SPDX-License-Identifier: GPL-3.0-or-later
//
// Speed boards stand clear of a passing train, also on bends, where coaches swing out.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildAirportLine } from '../../sim/airportLine';
import { buildPinkLine } from '../../sim/pinkLine';
import { TrackSpline } from '../../sim/spline';
import { CAR_HALF_WIDTH_M, COACH_LENGTH_M, HALF_BOGIE_M } from '../corridor';
import { BOARD_RADIUS_M, ON_WALL, buildLineSigns, type LineSignOptions } from '../lineSigns';
import { ON_GIRDER, PINK_HANDRAIL_UPS } from '../pinkViaduct';
import { HANDRAIL_UPS } from '../trackShapes';
import type { StationData, TrackData } from '../../types';

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const blue = new TrackSpline(read<TrackData>('track_blue_line.json'));
const stations = read<StationData[]>('stations.json');
const pink = buildPinkLine(blue, stations);
const air = buildAirportLine(blue, stations);

beforeAll(() => {
  // Only the places of the boards matter here, not what is painted on them
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop: () => undefined }), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
});
afterAll(() => vi.unstubAllGlobals());

/** Least distance from any speed board to the side of a coach passing on either track. */
function closest(spline: TrackSpline, list: StationData[], options: LineSignOptions): { count: number; gap: number } {
  const signs = buildLineSigns(spline, list, new THREE.MeshBasicMaterial(), options);
  const boards = signs.group.children.filter((g) => g.children.length === 2);
  let gap = Infinity;
  for (const g of boards) {
    g.updateMatrix();
    const at = new THREE.Vector3().setFromMatrixPosition(g.matrix);
    const across = new THREE.Vector3().setFromMatrixColumn(g.matrix, 0);
    let s0 = 0;
    let best = Infinity;
    for (const p of spline.samples) {
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d < best) [best, s0] = [d, p.s];
    }
    for (const off of [0, -spline.getTrackCentreAt(s0)]) {
      for (let c = s0 - 16; c <= s0 + 16; c += 1) {
        const pose = spline.bogiePose(c, HALF_BOGIE_M, () => off);
        const [tx, tz] = [Math.sin(pose.yaw), Math.cos(pose.yaw)];
        for (const k of [-1, 0, 1]) {
          const x = at.x + across.x * BOARD_RADIUS_M * k - pose.x;
          const z = at.z + across.z * BOARD_RADIUS_M * k - pose.z;
          const along = Math.abs(x * tx + z * tz) - COACH_LENGTH_M / 2;
          const side = Math.abs(x * tz - z * tx) - CAR_HALF_WIDTH_M;
          gap = Math.min(gap, along > 0 ? Math.hypot(along, Math.max(0, side)) : side);
        }
      }
    }
  }
  signs.dispose();
  return { count: boards.length, gap };
}

describe('Speed boards', () => {
  it('leave 40 cm to a passing train on the Blue Line', () => {
    const r = closest(blue, stations, {});
    expect(r.count).toBeGreaterThan(40);
    expect(r.gap).toBeGreaterThan(0.4);
  });

  it('leave as much on the Pink Line, and 25 cm in the tunnel to the airport', () => {
    expect(closest(pink.axis.spline, pink.axis.stations, { boardMount: () => ON_GIRDER }).gap).toBeGreaterThan(0.4);
    expect(closest(air.axis.spline, air.axis.stations, {}).gap).toBeGreaterThan(0.4);
    const inTunnel = { boardMount: () => ({ lateralM: 4.15, upM: 1.95, footM: -0.42 }), boardsFrom: air.axis.sAt(air.cuttingC) };
    expect(closest(air.axis.spline, air.axis.stations, inTunnel).gap).toBeGreaterThan(0.25);
  });

  it('stand ahead of the opening where the Pink Line leaves, clear of its trains too', () => {
    // Where the edge wall on the left makes way for the low pink track (pinkViaduct's wallOpenings)
    const opening = { side: -1, from: 14077.7, to: 14135.1 } as const;
    const signs = buildLineSigns(blue, stations, new THREE.MeshBasicMaterial());
    signs.clearOpenings([opening]);
    const near = signs.group.children.filter((g) => g.children.length === 2).flatMap((g) => {
      const p = g.position;
      const s = blue.samples.reduce((best, q) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z) ? q : best)).s;
      const right = (p.x - blue.sampleAt(s).x) * blue.sampleAt(s).rx + (p.z - blue.sampleAt(s).z) * blue.sampleAt(s).rz;
      return right < 0 && s > 14000 && s < 14140 ? [{ s, p }] : [];
    });
    expect(near).toHaveLength(1);
    expect(near[0].s).toBeLessThan(opening.from);
    const line = pink.axis.spline;
    for (let c = 0; c < 300; c += 1) {
      const pose = line.bogiePose(c, HALF_BOGIE_M);
      const [x, z] = [near[0].p.x - pose.x, near[0].p.z - pose.z];
      const along = Math.abs(x * Math.sin(pose.yaw) + z * Math.cos(pose.yaw)) - COACH_LENGTH_M / 2;
      const side = Math.abs(x * Math.cos(pose.yaw) - z * Math.sin(pose.yaw)) - CAR_HALF_WIDTH_M - BOARD_RADIUS_M;
      if (along < 0) expect(side).toBeGreaterThan(0.4);
    }
    signs.dispose();
  });

  it('are above the handrail that they stand behind', () => {
    expect(ON_WALL.upM - BOARD_RADIUS_M).toBeGreaterThan(Math.max(...HANDRAIL_UPS) + 0.045);
    expect(ON_GIRDER.upM - BOARD_RADIUS_M).toBeGreaterThan(Math.max(...PINK_HANDRAIL_UPS) + 0.045);
  });
});
