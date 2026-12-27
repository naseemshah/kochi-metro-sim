// SPDX-License-Identifier: GPL-3.0-or-later
//
// Drive-through automatic washer on the ramp into Muttom Yard: a lattice gantry with a roof brush,
// three pairs of upright side brushes and the splash panels behind them. Layout and colours follow
// press footage of the real plant; sizes are estimates.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { TRAIN_CONSTANTS } from '../sim/physics';
import { WASH_LENGTH_M } from '../sim/yardRoute';

export interface TrainWash {
  group: THREE.Group;
  /** `trainS` is the front of the train on the yard route, or null when no train is about. */
  update: (trainS: number | null, elapsedSec: number) => void;
  dispose: () => void;
}

/** Distance (m) of each brush pair past the gantry. */
const WASH_PAIRS_M = [0, WASH_LENGTH_M / 2, WASH_LENGTH_M];

const BRUSH_H = 3.5;
const BRUSH_R = 0.24;
/** Brush centre from the track centre: folded back, and pressed against the coach side. */
const SIDE_REST = 2.15;
const SIDE_WORK = 1.73;
const ROOF_REST = 5.35;
const ROOF_WORK = 4.66;
const DROPS_PER_PAIR = 420;

/** Red and yellow bristles in slanting bands, so a turning brush is easy to see. */
function bristleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8321f';
  ctx.fillRect(0, 0, 128, 512);
  ctx.fillStyle = '#f2b61c';
  for (let y = -64; y < 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y + 64);
    ctx.lineTo(128, y + 98);
    ctx.lineTo(0, y + 34);
    ctx.fill();
  }
  for (let i = 0; i < 1500; i++) {
    const x = (i * 53.7) % 128;
    const y = (i * 97.3) % 512;
    ctx.fillStyle = i % 2 ? 'rgba(60,10,0,0.22)' : 'rgba(255,240,170,0.2)';
    ctx.fillRect(x, y, 1.5, 9);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Straight bar between two points, `w` wide and `h` deep, appended to flat vertex lists. */
function bar(pos: number[], idx: number[], a: THREE.Vector3, b: THREE.Vector3, w: number, h = w): void {
  const d = b.clone().sub(a).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(d);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize().multiplyScalar(w / 2);
  const up = d.clone().cross(side).normalize().multiplyScalar(h / 2);
  const base = pos.length / 3;
  for (const p of [a, b]) {
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(p.x + side.x * i + up.x * j, p.y + side.y * i + up.y * j, p.z + side.z * i + up.z * j);
    }
  }
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4;
    idx.push(base + k, base + n, base + 4 + n, base + k, base + 4 + n, base + 4 + k);
  }
}

export function buildTrainWash(spline: TrackSpline, washS: number, steelMat: THREE.Material, panelMat: THREE.Material): TrainWash {
  const group = new THREE.Group();
  group.name = 'train-wash';
  const own: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(o: T): T => {
    own.push(o);
    return o;
  };

  const tex = keep(bristleTexture());
  const brushMat = keep(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  const hubMat = keep(new THREE.MeshStandardMaterial({ color: 0xd9dee0, roughness: 0.5, metalness: 0.4 }));
  // Tufts swell and pinch along the roller
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 40; i++) {
    const end = Math.min(1, Math.min(i, 40 - i) / 3 + 0.35);
    profile.push(new THREE.Vector2(BRUSH_R * end * (0.88 + 0.12 * Math.cos((i * Math.PI) / 2)), (i / 40 - 0.5) * BRUSH_H));
  }
  const brushGeo = keep(new THREE.LatheGeometry(profile, 14));
  const motorGeo = keep(new THREE.BoxGeometry(0.34, 0.42, 0.34));

  const frame = { pos: [] as number[], idx: [] as number[] };
  const panels = { pos: [] as number[], idx: [] as number[] };
  const brushes: Array<{ mesh: THREE.Mesh; holder: THREE.Object3D; side: number; s: number; work: number; angle: number }> = [];

  const local = (parent: THREE.Object3D, m: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(m, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // Each pair stands in its own frame: x right of the track, y up from the rail, z against travel
  const stands = WASH_PAIRS_M.map((d) => {
    const s = washS + d;
    const p = spline.sampleAt(s);
    const g = new THREE.Group();
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.yaw + Math.PI;
    g.updateMatrix();
    group.add(g);
    return { g, s };
  });

  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  stands.forEach(({ g, s }, i) => {
    const add = (list: typeof frame, a: THREE.Vector3, b: THREE.Vector3, w: number, h = w): void =>
      bar(list.pos, list.idx, a.applyMatrix4(g.matrix), b.applyMatrix4(g.matrix), w, h);
    for (const side of [-1, 1]) {
      const x = side * 2.62;
      // Post, foot and swing-arm brackets
      add(frame, V(x, -0.3, 0), V(x, 4.35, 0), 0.16);
      add(frame, V(x, 4.15, 0), V(side * SIDE_REST, 4.15, 0), 0.1);
      add(frame, V(x, 0.02, 0), V(side * SIDE_REST, 0.02, 0), 0.1);
      add(frame, V(x, -0.26, -0.6), V(x, -0.26, 0.6), 0.14);
      // Splash panel behind the brush
      add(panels, V(side * 2.98, 2, -1.5), V(side * 2.98, 2, 1.5), 0.05, 4.3);
      for (const z of [-1.5, 0, 1.5]) add(frame, V(side * 3.05, -0.3, z), V(side * 3.05, 4.3, z), 0.08);
      for (const y of [0.6, 2, 3.4]) add(frame, V(side * 3.05, y, -1.5), V(side * 3.05, y, 1.5), 0.06);
      // Spray pipe on the way in
      add(frame, V(side * 2.45, -0.2, 1.1), V(side * 2.45, 4.1, 1.1), 0.06);

      const holder = new THREE.Object3D();
      holder.position.set(side * SIDE_REST, 0.3 + BRUSH_H / 2, 0);
      g.add(holder);
      const mesh = local(holder, brushGeo, brushMat, 0, 0, 0);
      local(holder, motorGeo, hubMat, 0, BRUSH_H / 2 + 0.25, 0);
      brushes.push({ mesh, holder, side, s, work: 0, angle: 0 });
    }
    if (i > 0) return;

    // Lattice gantry carrying the roof brush
    for (const z of [-0.9, 0.9]) {
      for (const side of [-1, 1]) {
        for (const x of [3.35, 3.75]) add(frame, V(side * x, -0.3, z), V(side * x, 6.5, z), 0.1);
        for (let k = 0; k < 7; k++) {
          const y = -0.2 + k * 0.95;
          add(frame, V(side * (k % 2 ? 3.35 : 3.75), y, z), V(side * (k % 2 ? 3.75 : 3.35), y + 0.95, z), 0.05);
        }
      }
      for (const y of [6.0, 6.5]) add(frame, V(-3.75, y, z), V(3.75, y, z), 0.1);
      for (let k = 0; k < 10; k++) {
        const x = -3.75 + k * 0.75;
        add(frame, V(x, k % 2 ? 6 : 6.5, z), V(x + 0.75, k % 2 ? 6.5 : 6, z), 0.05);
      }
    }
    for (const x of [-3.75, -1.25, 1.25, 3.75]) add(frame, V(x, 6.5, -0.9), V(x, 6.5, 0.9), 0.08);
    const holder = new THREE.Object3D();
    holder.position.set(0, ROOF_REST, 0);
    g.add(holder);
    const mesh = new THREE.Mesh(brushGeo, brushMat);
    mesh.scale.y = 3.1 / BRUSH_H;
    const tilt = new THREE.Object3D();
    tilt.rotation.z = Math.PI / 2;
    tilt.add(mesh);
    holder.add(tilt);
    for (const x of [-1.72, 1.72]) local(holder, motorGeo, hubMat, x, 0.05, 0);
    brushes.push({ mesh, holder, side: 0, s, work: 0, angle: 0 });
  });

  for (const [list, mat] of [[frame, steelMat], [panels, panelMat]] as const) {
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(list.pos, 3));
    // The shared materials may carry a texture, so give it something to sample
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((list.pos.length / 3) * 2), 2));
    g.setIndex(list.idx);
    const flat = keep(g.toNonIndexed());
    flat.computeVertexNormals();
    group.add(new THREE.Mesh(flat, mat));
  }

  // Water: one small cloud of drops per pair, placed from time alone
  const dropMat = keep(new THREE.PointsMaterial({ color: 0xe8f6ff, size: 0.12, transparent: true, opacity: 0.75, depthWrite: false }));
  const sprays = stands.map(({ g, s }) => {
    const geo = keep(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS_PER_PAIR * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const pts = new THREE.Points(geo, dropMat);
    pts.frustumCulled = false;
    pts.visible = false;
    g.add(pts);
    return { pts, s };
  });
  const rnd = (n: number): number => {
    const v = Math.sin(n * 127.1) * 43758.5453;
    return v - Math.floor(v);
  };

  let lastT = 0;
  function update(trainS: number | null, elapsedSec: number): void {
    const dt = Math.max(0, Math.min(0.1, elapsedSec - lastT));
    lastT = elapsedSec;
    /** Metres of train past this point: negative before it arrives, over the train length once it has gone. */
    const past = (s: number): number => (trainS === null ? -999 : trainS - s);
    for (const b of brushes) {
      const p = past(b.s);
      const turning = p > -25 && p < TRAIN_CONSTANTS.lengthM + 6;
      const touching = p > 1.2 && p < TRAIN_CONSTANTS.lengthM - 1.2;
      b.work += ((touching ? 1 : 0) - b.work) * Math.min(1, dt * 3.5);
      if (turning) b.angle += dt * 9 * (b.side || 1);
      b.mesh.rotation.y = b.angle;
      // Bristles stand out as the roller spins up
      const flare = turning ? 1.5 : 1;
      const sc = b.mesh.scale.x + (flare - b.mesh.scale.x) * Math.min(1, dt * 2);
      b.mesh.scale.x = b.mesh.scale.z = sc;
      if (b.side) b.holder.position.x = b.side * (SIDE_REST + (SIDE_WORK - SIDE_REST) * b.work);
      else b.holder.position.y = ROOF_REST + (ROOF_WORK - ROOF_REST) * b.work;
    }
    for (const { pts, s } of sprays) {
      const p = past(s);
      pts.visible = p > -8 && p < TRAIN_CONSTANTS.lengthM + 2;
      if (!pts.visible) continue;
      const a = pts.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < DROPS_PER_PAIR; i++) {
        const life = (elapsedSec * (1.3 + rnd(i) * 0.7) + rnd(i + 500)) % 1;
        const side = i % 2 ? 1 : -1;
        const y0 = 0.4 + rnd(i + 900) * 4;
        // Out of the spray pipe, on to the coach side, then down it
        const reach = Math.min(1, life * 2.4);
        a.setXYZ(
          i,
          side * (2.42 - reach * 0.98 + Math.max(0, life - 0.42) * rnd(i + 70) * 0.7),
          y0 + life * 0.5 - life * life * 2.6,
          1.1 + (rnd(i + 300) - 0.5) * 2.6 * life - life * 0.6
        );
      }
      a.needsUpdate = true;
    }
  }

  return { group, update, dispose: () => own.forEach((o) => o.dispose()) };
}
