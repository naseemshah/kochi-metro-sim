// SPDX-License-Identifier: GPL-3.0-or-later
//
// The balcony in the story of Diwali Sky, where someone lights a row of lamps as the train passes.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { GeoBatch, at, disposeGroup, frameAt } from './geoKit';
import { clayBowl, lightsGeometry, lightsMaterial } from './festiveLights';
import type { RiderSpot } from './metroTrain';

export const BALCONY = { s: 21800, right: -15.5, up: 1.4 };
const LAMPS = 9;
const FIRST_SEC = 1.2;
const EACH_SEC = 1.15;

export interface LampBalcony {
  group: THREE.Group;
  /** Puts out every lamp but the first two. */
  reset: () => void;
  update: (dt: number, now: number, camera: THREE.PerspectiveCamera, viewHeightPx: number) => void;
  dispose: () => void;
}

export function buildLampBalcony(spline: TrackSpline, people: { make: (spots: RiderSpot[], seed: number) => THREE.BufferGeometry; material: THREE.Material } | null): LampBalcony {
  const group = new THREE.Group();
  group.name = 'lamp-balcony';
  group.applyMatrix4(frameAt(spline, BALCONY.s, BALCONY.right, BALCONY.up));
  const b = new GeoBatch();
  const WALL = 0xe9d9b8;
  const TRIM = 0xb5562f;
  b.box('paint', 3.4, 0.16, 7.4, at(-0.3, -0.08, 0), 0x8d4a32);
  // The parapet towards the line, open between its posts
  b.box('paint', 0.24, 0.09, 7.4, at(1.3, 0.96, 0), TRIM);
  b.box('paint', 0.16, 0.16, 7.4, at(1.3, 0.08, 0), WALL);
  for (let z = -3.5; z <= 3.51; z += 0.35) b.box('paint', 0.07, 0.8, 0.07, at(1.3, 0.54, z), WALL);
  for (const z of [-3.6, 3.6]) {
    b.box('paint', 0.3, 3, 0.3, at(1.25, 1.5, z), WALL);
    b.box('paint', 0.38, 0.14, 0.38, at(1.25, 1.05, z), TRIM);
  }
  // Eave with a string of marigolds under it
  b.box('paint', 1.6, 0.1, 7.8, at(1.1, 3.02, 0, 0, 0, -0.16), 0x9c4a30);
  for (let i = 0; i <= 74; i++) {
    const t = i / 74;
    const z = -3.45 + t * 6.9;
    const sag = Math.abs(Math.sin(t * Math.PI * 4)) * 0.24;
    b.box('paint', 0.085, 0.085, 0.085, at(1.22, 2.82 - sag, z, i, i * 1.3, 0), i % 9 === 4 ? 0xfff0c8 : i % 2 ? 0xf08a16 : 0xf5b11f);
  }
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, emissive: 0xffa04a, emissiveIntensity: 0.16 });
  // The lamps warm what stands round them, in its own colours
  paint.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor;');
  };
  for (const [, g] of b.geometries(true)) group.add(new THREE.Mesh(g, paint));

  const spots = Array.from({ length: LAMPS }, (_, i) => new THREE.Vector3(1.3, 1.005, -2.3 + i * 0.5));
  const clay = new THREE.MeshStandardMaterial({ color: 0x9a4a28, roughness: 0.9, emissive: 0x5a2408, emissiveIntensity: 0.5 });
  const bowl = clayBowl();
  for (const p of spots) {
    const m = new THREE.Mesh(bowl, clay);
    m.position.copy(p);
    group.add(m);
  }
  const material = lightsMaterial();
  const pos = spots.flatMap((p) => [p.x, p.y + 0.075, p.z]);
  // One light more: the taper that goes from lamp to lamp
  const geo = lightsGeometry([...pos, 1.2, 1.12, -2], [...spots.flatMap((_, i) => [0, 0.125, i * 0.37]), 0, 0.05, 0.5], Array.from({ length: LAMPS + 1 }, () => [1, 0.56, 0.17]).flat());
  const flames = new THREE.Points(geo, material);
  flames.frustumCulled = false;
  flames.renderOrder = 20;
  group.add(flames);
  if (people) {
    const g = people.make([{ matrix: at(0.78, 0, 0.35, 0, Math.PI / 2 + 0.35), seated: false }, { matrix: at(0.55, 0, 2.7, 0, Math.PI / 2 - 0.5), seated: false }], 11);
    group.add(new THREE.Mesh(g, people.material));
  }

  let t = 0;
  const sizes = geo.attributes.aLook as THREE.BufferAttribute;
  const where = geo.attributes.position as THREE.BufferAttribute;
  return {
    group,
    reset: () => { t = 0; },
    update: (dt, now, camera, viewHeightPx) => {
      t += dt;
      for (let i = 0; i < LAMPS; i++) {
        const lit = i < 2 ? 1 : Math.max(0, Math.min(1, (t - FIRST_SEC - (i - 2) * EACH_SEC) / 0.45));
        sizes.setY(i, 0.0001 + 0.125 * lit);
      }
      const k = Math.max(0, Math.min(LAMPS - 3, (t - FIRST_SEC) / EACH_SEC));
      const i = Math.min(LAMPS - 1, 2 + Math.floor(k));
      const over = Math.min(1, (k % 1) * 2.2);
      const z = spots[Math.max(0, i - 1)].z + (spots[i].z - spots[Math.max(0, i - 1)].z) * over;
      const busy = t < FIRST_SEC + EACH_SEC * (LAMPS - 2);
      where.setXYZ(LAMPS, 1.24, 1.13, z + 0.03);
      sizes.setY(LAMPS, busy ? 0.05 : 0.0001);
      sizes.needsUpdate = where.needsUpdate = true;
      material.uniforms.uNow.value = now;
      material.uniforms.uFocal.value = viewHeightPx / 2 / Math.tan((camera.fov * Math.PI) / 360);
      material.uniforms.uThin.value = 0.2;
    },
    dispose: () => {
      disposeGroup(group);
      geo.dispose();
      for (const m of [paint, clay, material]) m.dispose();
    },
  };
}
