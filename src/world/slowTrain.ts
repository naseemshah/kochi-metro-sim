// SPDX-License-Identifier: GPL-3.0-or-later
//
// The train that creeps along ahead in the smoke: a Kochi Metro train like the player's own, of which only the
// two tail lamps are to be seen at first.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import type { TrainsetInfo } from '../types';
import type { MetroTrainKit } from './metroTrain';

const TRAIN_M = 66;
/** Farther than this nobody can tell its running gear. */
const NEAR_M = 160;

/** How much of a lamp comes through the smoke: a red light is seen from a little farther than what does not shine. */
export const lampThrough = (distM: number, sightM: number): number => Math.exp(-0.45 * (Math.max(0, distM) / sightM) ** 2);

export interface SlowTrain {
  group: THREE.Group;
  /** `tailS` is its rear end along the track of the player; null puts it away. */
  update: (at: { spline: TrackSpline; tailS: number; sightM: number } | null, eye: THREE.Vector3) => void;
  dispose: () => void;
}

export function buildSlowTrain(kit: MetroTrainKit, info: TrainsetInfo): SlowTrain {
  const train = kit.createTrain(info, 'CVSJ');
  const lamps = train.ownTailLamps();
  train.setDoors(0);
  train.group.visible = false;
  const tail = new THREE.Vector3();
  return {
    group: train.group,
    update(at, eye) {
      if (!at || at.tailS + TRAIN_M > at.spline.totalLengthM) {
        train.group.visible = false;
        return;
      }
      train.place(at.spline, at.tailS + TRAIN_M, 1);
      const p = at.spline.sampleAt(at.tailS);
      const d = tail.set(p.x, p.y + 1.3, p.z).distanceTo(eye);
      const k = lampThrough(d, at.sightM);
      train.group.visible = k > 0.01 || d < at.sightM * 2;
      lamps(k);
      train.setNear(d < NEAR_M);
    },
    dispose: () => train.dispose(),
  };
}
