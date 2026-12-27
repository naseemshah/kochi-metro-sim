// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { distanceToPolygon } from '../buildingIndex';
import { infillCorners } from '../infillPlan';
import { bridgeRoadLine, setPieceFootprints } from '../streetscape';

const spline = new TrackSpline(JSON.parse(readFileSync('public/data/track_blue_line.json', 'utf8')) as TrackData);
const blocks = setPieceFootprints(spline).map((b) => ({ name: `${Math.round(b.x)}, ${Math.round(b.z)}`, flat: infillCorners(b) }));

describe('set piece buildings', () => {
  it('stand clear of the viaduct and the road below it', () => {
    const tooClose = new Set<string>();
    for (let s = 0; s <= spline.totalLengthM; s += 2) {
      const p = spline.sampleAt(s);
      const mid = -spline.getTrackCentreAt(s) / 2;
      for (const b of blocks) if (distanceToPolygon(b.flat, p.x + p.rx * mid, p.z + p.rz * mid) < 12.6) tooClose.add(b.name);
    }
    expect([...tooClose]).toEqual([]);
  });

  it('stand clear of the road flyover under the steel bridge', () => {
    const inRoad = blocks.filter((b) => bridgeRoadLine().some((p) => distanceToPolygon(b.flat, p.x, p.z) < 6));
    expect(inRoad.map((b) => b.name)).toEqual([]);
  });
});
