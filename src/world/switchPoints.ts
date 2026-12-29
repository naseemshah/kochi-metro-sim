// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 siddharth2798 and Kochi Metro Blue Line Simulator contributors
// The moving part of a turnout: two switch blades held together by stretcher bars, which slide from
// one route to the other. Each blade is stored in both end positions and blended between them.

import * as THREE from 'three';
import { GeoBatch, frameAt, type PathLike, type Profile } from './geoKit';
import { HALF_GAUGE, railTop, railWeb, type TrackMaterials } from './trackShapes';

/** Length of the blades. From there on the rails of the two routes have room beside each other. */
export const BLADE_M = 24;
/** Travel at the tips. Real points move about half as far, which could not be seen from the cab. */
const THROW_M = 0.28;

export interface SwitchPoints {
  group: THREE.Group;
  /** 0 is the through route, 1 the one that leaves it. */
  set: (position: number) => void;
  dispose: () => void;
}

/** Both paths start at the tips and look the way a train meets the points; `hand` is the side the second one leaves to, 1 for the right. */
export function buildSwitchPoints(through: PathLike, leaving: PathLike, mats: TrackMaterials, hand: 1 | -1 = 1): SwitchPoints {
  const steps = Array.from({ length: BLADE_M / 2 + 1 }, (_, i) => i * 2);
  const travel = (d: number): number => THROW_M * (1 - d / BLADE_M);
  // A hair above the fixed rails, which the blades touch at the tips
  const lift = (p: Profile): Profile => p.map(([r, u]) => [r, u + 0.003]);

  const shape = (position: number): Map<string, THREE.BufferGeometry> => {
    const b = new GeoBatch();
    const blade = (path: PathLike, r: number, shift: (d: number) => number): void => {
      b.ribbon('railWeb', path, steps, lift(railWeb(r)), { closed: true, caps: true, offset: shift });
      b.ribbon('railHead', path, steps, lift(railTop(r)), { offset: shift });
    };
    // Leaving to the right, that route's left blade closes on the left rail, or the through route's right
    // blade on the right one; to the left it is the other way about
    const far = (d: number): number => hand * travel(d) * (1 - position);
    const near = (d: number): number => -hand * travel(d) * position;
    blade(leaving, -hand * HALF_GAUGE, far);
    blade(through, hand * HALF_GAUGE, near);
    for (const d of [0.7, 4.2, 8.4]) b.box('galv', 2 * HALF_GAUGE - THROW_M, 0.05, 0.09, frameAt(through, d, far(d) - (hand * travel(d)) / 2, -0.05));
    return new Map(b.geometries(true));
  };

  const group = new THREE.Group();
  group.name = 'switch-points';
  const moving: THREE.Mesh[] = [];
  const end = shape(1);
  for (const [key, geo] of shape(0)) {
    geo.deleteAttribute('color');
    geo.morphAttributes.position = [end.get(key)!.attributes.position];
    const mesh = new THREE.Mesh(geo, mats[key as keyof TrackMaterials]);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    moving.push(mesh);
    group.add(mesh);
  }

  // Slide plates under the blades, and the machine beside the tips that drives them
  const fixed = new GeoBatch();
  for (let d = 0.4; d < BLADE_M * 0.75; d += 1.2) {
    for (const r of [-HALF_GAUGE, HALF_GAUGE]) fixed.box('galv', 0.75, 0.02, 0.22, frameAt(through, d, r - Math.sign(r) * 0.1, -0.112));
  }
  fixed.box('galv', 0.5, 0.3, 1.5, frameAt(through, 0.9, hand * (HALF_GAUGE + 0.75), -0.22));
  fixed.box('galv', 0.7, 0.06, 0.08, frameAt(through, 0.7, hand * (HALF_GAUGE + 0.3), -0.06));
  const bed = fixed.build(mats as unknown as Record<string, THREE.Material>, ['galv']);
  bed.traverse((o) => ((o as THREE.Mesh).receiveShadow = true));
  group.add(bed);

  return {
    group,
    set: (position) => {
      for (const m of moving) m.morphTargetInfluences![0] = position;
    },
    dispose: () => group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()),
  };
}
