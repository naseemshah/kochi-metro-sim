// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import { buildYardExit, buildYardSouth } from '../../sim/yardExit';
import { buildYardRoute, muttomCrossover, spurStartS } from '../../sim/yardRoute';
import type { StationData, TrackData } from '../../types';
import type { TrackMaterials } from '../trackShapes';
import type { Line, LinePose } from '../yardGeometry';
import { buildYardSpur } from '../yardSpur';

const read = <T>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;
const main = new TrackSpline(read<TrackData>('track_blue_line.json'));
const stations = read<StationData[]>('stations.json');
const route = buildYardRoute(main, stations);
const exit = buildYardExit(main, stations, route);

/** Distance to the right of the main viaduct's centre line, seen towards Thrippunithura, near the turnout. */
const deckLateral = (x: number, z: number): number => {
  let best = Infinity;
  let lat = 0;
  for (let s = route.turnoutFwdS - 300; s < route.turnoutFwdS + 175; s += 5) {
    const p = main.sampleAt(s);
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d2 < best) {
      best = d2;
      lat = (x - p.x) * p.rx + (z - p.z) * p.rz + main.getTrackCentreAt(s) / 2;
    }
  }
  return best > 2500 ? 50 : lat;
};

describe('the start of the yard spur', () => {
  const from = spurStartS(main, route);

  it('lies past the crossover, over the main track that the spur leaves from', () => {
    const p = route.spline.sampleAt(from);
    expect(from).toBeLessThan(route.turnoutS);
    // Labels come in steps of 5 m
    expect(route.worldS(from)).toBeLessThanOrEqual(muttomCrossover(route).from + 5);
    expect(Math.abs(deckLateral(p.x, p.z) + main.getTrackCentreAt(route.worldS(from)) / 2)).toBeLessThan(0.05);
  });

  it('has no wall, railing or cable across any track', () => {
    const drive: Line = { name: 'drive', lengthM: route.spline.totalLengthM - from, at: (d) => route.spline.sampleAt(from + d) };
    const second = buildYardSouth(route);
    const south: Line = {
      name: 'south',
      lengthM: second.plan.lengthM,
      at: (d) => {
        const q = second.plan.at(d);
        return { x: q.x, y: second.yAt(d), z: q.z, rx: q.rx, rz: q.rz, yaw: Math.atan2(q.tx, q.tz) };
      },
    };
    const north = (s: number): LinePose => {
      const p = main.sampleOffset(s, -main.getTrackCentreAt(s));
      return { x: p.x, y: p.y, z: p.z, rx: -p.pose.rx, rz: -p.pose.rz, yaw: 0 };
    };
    const northFrom = route.worldS(from) + 10;
    const mat = new THREE.MeshStandardMaterial();
    const mats = Object.fromEntries(
      ['concrete', 'deck', 'plinth', 'railHead', 'railWeb', 'third', 'galv', 'cable', 'mural', 'lamp', 'clip'].map((k) => [k, mat.clone()])
    ) as unknown as TrackMaterials;
    const spur = buildYardSpur(
      {
        drive, south,
        mainNorth: { name: 'mainNorth', lengthM: 120, at: (d) => north(northFrom - d) },
        branchStartD: route.turnoutS + 18 - from,
        driveFoot: 400, southFoot: 400, slab: [1000, 1001],
        deckLateral: (x, z) => Math.abs(deckLateral(x, z)),
        trackDist: () => 6,
        pierClear: () => true,
      },
      mats
    );

    const tracks: Array<{ x: number; y: number; z: number }> = [];
    for (let s = route.turnoutFwdS - 150; s < route.turnoutFwdS + 200; s += 0.5) tracks.push(main.sampleAt(s), north(s));
    for (let s = route.turnoutS - 150; s < route.turnoutS + 200; s += 0.5) tracks.push(route.spline.sampleAt(s));
    for (let s = exit.turnoutS - 200; s < exit.turnoutS + 150; s += 0.5) tracks.push(exit.spline.sampleAt(s));

    let seen = 0;
    let nearest = Infinity;
    spur.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || ![mats.concrete, mats.galv, mats.cable].includes(mesh.material as THREE.MeshStandardMaterial)) return;
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        for (const t of tracks) {
          if (pos.getY(i) < t.y + 0.2 || pos.getY(i) > t.y + 4) continue;
          const dist = Math.hypot(pos.getX(i) - t.x, pos.getZ(i) - t.z);
          if (dist < 4) seen++;
          nearest = Math.min(nearest, dist);
        }
      }
    });
    spur.dispose();
    expect(seen).toBeGreaterThan(100);
    // A coach is 1.45 m to each side of the track's centre
    expect(nearest).toBeGreaterThan(1.7);
  });
});
