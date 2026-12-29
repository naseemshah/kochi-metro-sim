// SPDX-License-Identifier: GPL-3.0-or-later
//
// Where the camera behind the cab's right screen sits: on the side of the lead coach, looking back along
// the train. It travels with the train, so it must fit under everything that hangs over a platform.
import * as THREE from 'three';
import { NOSE_TO_PLATFORM_END_M } from '../sim/berth';
import type { TrackSpline } from '../sim/spline';
import { PLATFORM_TOP_M, platformEdgeAt } from './corridor';

/** Behind the nose, over the platform from its edge, and up from the rails. */
export const PLATFORM_CAMERA = { behind: 2, overEdge: 0.72, up: 2.4 };
/** It looks at a place this far behind the nose, turned from the train so that the platform fills half of the picture. */
const LOOK = { behind: 42, overEdge: 5, up: PLATFORM_TOP_M + 0.4 };

/** The picture comes on this far before the stop. */
const ON_BEFORE_STOP_M = 55;

/** Is the camera at a platform? `distToStopM` is below zero once the nose has passed the stop. */
export const cameraAtPlatform = (distToStopM: number): boolean =>
  distToStopM <= ON_BEFORE_STOP_M && distToStopM >= -(NOSE_TO_PLATFORM_END_M + PLATFORM_CAMERA.behind);

/** For a train with its nose at `s`, on a track with the platform on its left. */
export function platformCameraShot(spline: TrackSpline, s: number): { from: THREE.Vector3; look: THREE.Vector3 } {
  const beside = (at: number, overEdge: number, up: number): THREE.Vector3 => {
    const p = spline.sampleAt(at);
    const left = platformEdgeAt(spline, at) + overEdge;
    return new THREE.Vector3(p.x - p.rx * left, p.y + up, p.z - p.rz * left);
  };
  return {
    from: beside(Math.max(12, s - PLATFORM_CAMERA.behind), PLATFORM_CAMERA.overEdge, PLATFORM_CAMERA.up),
    look: beside(Math.max(0, s - LOOK.behind), LOOK.overEdge, LOOK.up),
  };
}
