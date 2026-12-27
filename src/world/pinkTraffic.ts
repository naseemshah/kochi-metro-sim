// SPDX-License-Identifier: GPL-3.0-or-later
//
// Road traffic below the Pink Line and on the Palarivattom flyover. All vehicles of one model are one
// instanced mesh, so forty of them cost no more draw calls than seven.
import * as THREE from 'three';
import { PINK_LANES as LANES } from './pinkRoad';
import type { PathLike } from './geoKit';
import { createProceduralVehicle, type VehicleKind } from './vehicles';

const MODELS: Array<[VehicleKind, number, number]> = [
  // Kind, colour, length
  ['hatchback', 0, 4.1], ['sedan', 2, 4.6], ['auto', 1, 2.8], ['suv', 4, 4.5], ['bus', 0, 11], ['hatchback', 3, 4.1], ['auto', 2, 2.8],
];
const RANGE_M = 420;

interface Car {
  model: number;
  lane: number;
  dir: 1 | -1;
  /** Chainage along its road. */
  c: number;
  speed: number;
  now: number;
  over: boolean;
}

export interface PinkTraffic {
  group: THREE.Group;
  update: (c: number, dt: number) => void;
  dispose: () => void;
}

export function buildPinkTraffic(
  road: PathLike, from: number, to: number, flyover: PathLike & { length: number }, flyoverC: number
): PinkTraffic {
  const group = new THREE.Group();
  group.name = 'pink-traffic';
  const cars: Car[] = [];
  for (let i = 0; i < 44; i++) {
    const over = i >= 34;
    const model = i % MODELS.length;
    const slow = MODELS[model][0] === 'auto' || MODELS[model][0] === 'bus';
    cars.push({
      model, over, dir: i % 2 ? 1 : -1, lane: slow || i % 4 > 1 ? LANES[1] : LANES[0],
      c: over ? ((i - 34) / 10) * flyover.length : -1e6 + i * 25, speed: slow ? 7.5 + (i % 3) : 10 + (i % 5) * 1.4, now: 9,
    });
  }
  const parts: Array<{ mesh: THREE.InstancedMesh; model: number; local: THREE.Matrix4 }> = [];
  MODELS.forEach(([kind, colour], model) => {
    const rig = createProceduralVehicle(kind, colour);
    rig.group.updateMatrixWorld(true);
    const n = cars.filter((c) => c.model === model).length;
    for (const o of rig.group.children) {
      const m = o as THREE.Mesh;
      const inst = new THREE.InstancedMesh(m.geometry, m.material, n);
      inst.frustumCulled = false;
      inst.castShadow = m.castShadow;
      inst.renderOrder = m.renderOrder;
      parts.push({ mesh: inst, model, local: m.matrixWorld.clone() });
      group.add(inst);
    }
  });

  const pose = new THREE.Matrix4();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const poses = cars.map(() => new THREE.Matrix4());

  function update(c: number, dt: number): void {
    const lo = Math.max(from, c - RANGE_M);
    const hi = Math.min(to, c + RANGE_M);
    group.visible = hi > lo + 40;
    if (!group.visible) return;
    cars.forEach((car, i) => {
      const [a, b] = car.over ? [0, flyover.length] : [lo, hi];
      if (car.c < a || car.c > b) {
        // Comes back in at the far end; a jump of the train spreads the cars out again
        const span = b - a;
        car.c = car.c < a - 200 || car.c > b + 200 ? a + ((i * 0.618) % 1) * span : car.c < a ? b : a;
      }
      let gap = Infinity;
      let ahead = 0;
      for (const o of cars) {
        if (o === car || o.over !== car.over || o.dir !== car.dir || o.lane !== car.lane) continue;
        const d = (o.c - car.c) * car.dir - (MODELS[o.model][2] + MODELS[car.model][2]) / 2;
        if (d > -2 && d < gap) [gap, ahead] = [d, o.now];
      }
      const want = gap < 24 ? Math.min(car.speed, Math.max(0, ahead + (gap - 6) * 0.35)) : car.speed;
      car.now += Math.max(-4 * dt, Math.min(1.8 * dt, want - car.now));
      car.c += car.dir * car.now * dt;
      const path = car.over ? flyover : road;
      const s = Math.max(a, Math.min(b, car.c));
      const p = path.sampleAt(s);
      const up = car.over ? 0.03 : 0;
      const climb = (path.sampleAt(s + 2).y - path.sampleAt(s - 2).y) / 4;
      // Keeps left; +Z of the model is forwards
      z.set(p.rz * car.dir, climb * car.dir, -p.rx * car.dir).normalize();
      x.set(-p.rx * car.dir, 0, -p.rz * car.dir);
      y.crossVectors(z, x);
      const o = -car.dir * car.lane;
      pose.makeBasis(x, y, z).setPosition(p.x + p.rx * o, p.y + up, p.z + p.rz * o);
      poses[i].copy(pose);
    });
    for (const part of parts) {
      let n = 0;
      cars.forEach((car, i) => {
        if (car.model !== part.model) return;
        if (car.over && Math.abs(c - flyoverC) > 900) return;
        part.mesh.setMatrixAt(n++, m.multiplyMatrices(poses[i], part.local));
      });
      part.mesh.count = n;
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    group,
    update,
    dispose: () => parts.forEach((p) => {
      p.mesh.dispose();
      p.mesh.geometry.dispose();
    }),
  };
}
