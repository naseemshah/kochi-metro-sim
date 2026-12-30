// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { buildPinkGround } from '../pinkGround';
import { blueDistance, planPinkLine, planPinkLineSteps, type PinkCorridorData } from '../pinkPlan';
import { planInfill, planInfillSteps } from '../infillPlan';
import { cutViaductForTracks, cutViaductForTracksSteps, type Line } from '../yardGeometry';

const load = <T,>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;

describe('incremental performance helpers', () => {
  it('yields during Pink Line planning and matches the synchronous plan', () => {
    const blue = new TrackSpline(load<TrackData>('track_blue_line.json'));
    const { heightAt } = buildPinkGround(blueDistance(blue));
    const data = load<PinkCorridorData>('pink_corridor.json');

    const sampleLandCover = () => 50;
    const syncPlan = planPinkLine({ data, blue, heightAt, sampleLandCover });
    const gen = planPinkLineSteps({ data, blue, heightAt, sampleLandCover });
    let yields = 0;
    let step = gen.next();
    while (!step.done) {
      yields++;
      step = gen.next();
    }
    expect(yields).toBeGreaterThan(5);
    expect(step.value.buildings.length).toBe(syncPlan.buildings.length);
    expect(step.value.sites.length).toBe(syncPlan.sites.length);

    const infillSync = planInfill(syncPlan.infill);
    const infillGen = planInfillSteps(step.value.infill);
    let infillYields = 0;
    let iStep = infillGen.next();
    while (!iStep.done) {
      infillYields++;
      iStep = infillGen.next();
    }
    expect(infillYields).toBeGreaterThan(0);
    expect(iStep.value.length).toBe(infillSync.length);
  });

  it('cuts only edge triangles in range and matches incremental execution', () => {
    // Straight main track along +Z at y=12, crossing track cutting through the right edge wall (x=4.24)
    const samples = Array.from({ length: 21 }, (_, i) => ({
      s: i * 5,
      x: 0,
      y: 12,
      z: i * 5,
      tx: 0,
      ty: 0,
      tz: 1,
      radius: 10000,
      grade: 0,
      limitKmh: 80,
    }));
    const main = new TrackSpline({
      meta: {
        name: 'test',
        osmRelation: 0,
        attribution: '',
        stepM: 5,
        totalLengthM: 100,
        sampleCount: samples.length,
        stationCount: 0,
        aluvaOrigin: { lat: 0, lon: 0 },
      },
      samples,
    });
    const branch: Line = {
      name: 'branch',
      lengthM: 20,
      at: (d) => ({ x: 1.85 - d * 0.4, y: 12, z: 40 + d * 0.9, rx: -0.9, rz: -0.4, yaw: 0 }),
    };

    const makeScene = (): { root: THREE.Group; innerGeo: THREE.BufferGeometry; wallGeo: THREE.BufferGeometry } => {
      const root = new THREE.Group();
      // For tx=0, tz=1, rx=-1 -> deck centre is x=+1.85. Inner bed at x=+1.85 (lateral=0 < EDGE_M=3.95) stays untouched.
      const innerGeo = new THREE.PlaneGeometry(2, 40, 4, 10).rotateX(-Math.PI / 2);
      innerGeo.translate(1.85, 12.1, 50);
      // Left edge wall at x=-4.24 (lateral=6.09 > EDGE_M) at y=12..14 must be cut where branch crosses it.
      const wallGeo = new THREE.BoxGeometry(0.3, 2, 40, 1, 2, 20);
      wallGeo.translate(-4.24, 13, 50);
      root.add(new THREE.Mesh(innerGeo), new THREE.Mesh(wallGeo));
      return { root, innerGeo, wallGeo };
    };

    const syncScene = makeScene();
    const syncRemoved = cutViaductForTracks(syncScene.root, main, [branch], [20, 80]);
    expect(syncRemoved).toBeGreaterThan(0);

    const incScene = makeScene();
    const incInnerIdxCount = incScene.innerGeo.getIndex()!.count;
    const gen = cutViaductForTracksSteps(incScene.root, main, [branch], [20, 80]);
    let r = gen.next();
    while (!r.done) r = gen.next();

    expect(r.value).toBe(syncRemoved);
    expect(incScene.innerGeo.getIndex()!.count).toBe(incInnerIdxCount);
    expect(incScene.wallGeo.getIndex()!.count).toBe(syncScene.wallGeo.getIndex()!.count);

    // Signs share their shapes, so a cut beside one would show on all of them
    const signScene = makeScene();
    const signs = new THREE.Group();
    signs.userData.keepWhole = true;
    const signGeo = signScene.wallGeo.clone();
    const signIdxCount = signGeo.getIndex()!.count;
    signs.add(new THREE.Mesh(signGeo));
    signScene.root.add(signs);
    expect(cutViaductForTracks(signScene.root, main, [branch], [20, 80])).toBe(syncRemoved);
    expect(signGeo.getIndex()!.count).toBe(signIdxCount);
  });
});
