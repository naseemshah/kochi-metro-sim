// SPDX-License-Identifier: GPL-3.0-or-later
//
// No Power: staff who walk out to a train that has stopped short, each with a lamp, and how the
// lights in the coaches go.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { at, canvasTexture, disposeGroup, frameAt } from './geoKit';
import type { RiderSpot } from './metroTrain';

export interface PowerCutScene {
  group: THREE.Group;
  /** `come` runs from 0, far off, to 1, beside the cab; null when nobody is needed. */
  update: (come: number | null, frontS: number, elapsedSec: number) => void;
  dispose: () => void;
}

/** Brightness of the coach lights `sec` after the supply went: a few slow dips, then the battery lamps. */
export function emergencyLight(sec: number): number {
  const steps: Array<[number, number]> = [[0.35, 1], [0.6, 0.25], [1.1, 0.8], [1.45, 0.12], [2, 0.5]];
  return steps.find(([until]) => sec < until)?.[1] ?? 0.13;
}

type People = { make: (spots: RiderSpot[], seed: number) => THREE.BufferGeometry; material: THREE.Material } | null;

/** The covered cable trough between the tracks is the way along the viaduct: metres right of the surveyed track, and up. */
const WAY = { right: -1.85, up: -0.08 };
const FAR_M = 62;
const NEAR_M = 9;

export function buildPowerCutScene(spline: TrackSpline, people: People): PowerCutScene {
  const group = new THREE.Group();
  group.name = 'power-cut';
  group.visible = false;
  const soft = canvasTexture(64, 64, (g) => {
    const s = g.createRadialGradient(32, 32, 1, 32, 32, 31);
    s.addColorStop(0, 'rgba(255,255,255,1)');
    s.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, 64, 64);
  });
  const lampGeo = new THREE.SphereGeometry(0.07, 14, 10);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
  const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: soft } as const;
  // Light painted on, not a real lamp: another one would have every shader in the scene made again
  const glowMat = new THREE.SpriteMaterial({ ...add, color: 0xffd58a, opacity: 0.75 });
  const poolMat = new THREE.MeshBasicMaterial({ ...add, color: 0xffc976, opacity: 0.4 });
  const poolGeo = new THREE.PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2);
  const walkers = [0, 3.4, 6.1].map((behind, i) => {
    const root = new THREE.Group();
    root.matrixAutoUpdate = false;
    // They face the train, which is the way they walk
    if (people) root.add(new THREE.Mesh(people.make([{ matrix: at(0, 0, 0, 0, Math.PI, 0), seated: false }], 77 + i), people.material));
    const lamp = new THREE.Group();
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(1.5);
    lamp.add(new THREE.Mesh(lampGeo, lampMat), glow);
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.y = 0.03;
    root.add(lamp, pool);
    group.add(root);
    return { root, lamp, behind, i };
  });

  return {
    group,
    update: (come, frontS, t) => {
      group.visible = come !== null;
      if (come === null) return;
      const ahead = FAR_M + (NEAR_M - FAR_M) * come;
      for (const w of walkers) {
        const step = come < 1 ? Math.sin(t * 7 + w.i * 2) : 0;
        w.root.matrix.copy(frameAt(spline, frontS + ahead + w.behind, WAY.right + (w.i % 2 ? 0.16 : -0.12), WAY.up + Math.abs(step) * 0.03));
        w.root.matrixWorldNeedsUpdate = true;
        w.lamp.position.set(w.i % 2 ? 0.36 : -0.36, 0.78, -0.2 + step * 0.13);
      }
    },
    dispose: () => {
      disposeGroup(group);
      [lampMat, glowMat, poolMat].forEach((m) => m.dispose());
      soft.dispose();
    },
  };
}
