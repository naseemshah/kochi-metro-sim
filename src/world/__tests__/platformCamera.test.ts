import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { CAR_HALF_WIDTH_M, platformEdgeAt } from '../corridor';
import { platformEnds } from '../../sim/berth';
import { cameraAtPlatform, PLATFORM_CAMERA, platformCameraShot } from '../platformCamera';

const read = <T>(f: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const line = new TrackSpline(read<TrackData>('track_blue_line.json'));
const stations = read<StationData[]>('stations.json');

/** The board trains stop at hangs lowest: its underside, and how far it reaches from the platform's edge. */
const STOP_BOARD = { under: 2.95 - 0.63 / 2, reach: 0.34 + 0.54 / 2 };
/** Underside of everything that hangs further from the edge. */
const OTHER_BOARDS_UNDER_M = 2.76;
const NEAR_PLANE_M = 0.2;

describe('the camera behind the right screen of the cab', () => {
  it('goes under every board and beside the train, all the way into each station', () => {
    for (const st of stations) {
      for (let s = Math.max(20, st.s - 55); s <= st.s + 4; s += 0.5) {
        const { from } = platformCameraShot(line, s);
        const p = line.sampleAt(Math.max(12, s - 2));
        const up = from.y - p.y;
        const left = -((from.x - p.x) * p.rx + (from.z - p.z) * p.rz);
        const overEdge = left - platformEdgeAt(line, p.s);
        expect(up).toBeLessThan(OTHER_BOARDS_UNDER_M - NEAR_PLANE_M);
        expect(Math.hypot(Math.max(0, overEdge - STOP_BOARD.reach), STOP_BOARD.under - up)).toBeGreaterThan(NEAR_PLANE_M);
        expect(left).toBeGreaterThan(CAR_HALF_WIDTH_M + NEAR_PLANE_M);
        // Not among the people, who wait behind the yellow line
        expect(overEdge).toBeLessThan(0.8);
      }
    }
  });

  it('looks back along the train', () => {
    const s = stations[3].s;
    const { from, look } = platformCameraShot(line, s);
    const p = line.sampleAt(s);
    expect((look.x - from.x) * p.tx + (look.z - from.z) * p.tz).toBeLessThan(-35);
  });

  it('goes off as it leaves the platform of a station the train runs through', () => {
    for (const st of stations) {
      for (let s = st.s - 80; s <= st.s + 120; s += 0.5) {
        const onPlatform = s - PLATFORM_CAMERA.behind <= platformEnds(st).to;
        expect(cameraAtPlatform(st.s - s)).toBe(s >= st.s - 55 && onPlatform);
      }
    }
  });
});
