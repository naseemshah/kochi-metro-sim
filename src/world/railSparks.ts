// SPDX-License-Identifier: GPL-3.0-or-later
//
// Sparks where wheels grind on the rail: at the outer wheels in a bend taken too fast, and under
// every wheel that slides.
import * as THREE from 'three';

const MAX = 700;
const LIFE = 0.75;

export interface SparkSource {
  coaches: readonly THREE.Object3D[];
  speedMs: number;
  /** -1 for the wheels on the right, 1 for those on the left, 0 for both. */
  side: -1 | 0 | 1;
  /** 0 to 1. */
  amount: number;
  /** The train on the other track. */
  other?: boolean;
}

export interface RailSparks {
  object: THREE.Object3D;
  update: (dt: number, sources: SparkSource[]) => void;
  clear: () => void;
}

export function buildRailSparks(): RailSparks {
  const pos = new Float32Array(MAX * 6);
  const col = new Float32Array(MAX * 6);
  const vel = new Float32Array(MAX * 3);
  const at = new Float32Array(MAX * 3);
  const left = new Float32Array(MAX);
  const floor = new Float32Array(MAX);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  const dots = new Float32Array(MAX * 3);
  const dotCol = new Float32Array(MAX * 3);
  const dotGeo = new THREE.BufferGeometry();
  dotGeo.setAttribute('position', new THREE.BufferAttribute(dots, 3).setUsage(THREE.DynamicDrawUsage));
  dotGeo.setAttribute('color', new THREE.BufferAttribute(dotCol, 3).setUsage(THREE.DynamicDrawUsage));
  const round = document.createElement('canvas');
  round.width = round.height = 32;
  const ctx = round.getContext('2d')!;
  const blur = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  blur.addColorStop(0, '#fff');
  blur.addColorStop(0.16, 'rgba(255,255,255,.6)');
  blur.addColorStop(0.4, 'rgba(255,255,255,.1)');
  blur.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = blur;
  ctx.fillRect(0, 0, 32, 32);
  const points = new THREE.Points(dotGeo, new THREE.PointsMaterial({
    size: 0.8, fog: false, map: new THREE.CanvasTexture(round), vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
  }));
  points.frustumCulled = false;
  // One flicker beside each train, seen on the walls and the rails also from the cab
  const flickers = [0, 1].map(() => new THREE.PointLight(0xff9a3c, 0, 16, 1.7));
  const group = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.visible = points.visible = false;
  group.add(lines, points, ...flickers);
  let next = 0;
  let live = 0;
  const p = new THREE.Vector3();
  const back = new THREE.Vector3();

  function throwOne(src: SparkSource): void {
    const coach = src.coaches[Math.floor(Math.random() * src.coaches.length)];
    const side = src.side || (Math.random() < 0.5 ? -1 : 1);
    const axle = (Math.random() < 0.5 ? 7.4 : -7.4) + (Math.random() < 0.5 ? 1.05 : -1.05);
    p.set(side * 0.74, 0.03, axle);
    coach.localToWorld(p);
    // Left behind along the rail, up and to the outside, while the train carries on
    back.set(side * (1.2 + Math.random() * 4.2), 0.8 + Math.random() * 3.2, src.speedMs * (0.3 + Math.random() * 0.5));
    const pace = back.length();
    back.transformDirection(coach.matrixWorld).multiplyScalar(pace);
    const i = next;
    next = (next + 1) % MAX;
    at.set([p.x, p.y, p.z], i * 3);
    vel.set([back.x, back.y, back.z], i * 3);
    left[i] = LIFE * (0.5 + Math.random() * 0.5);
    floor[i] = p.y - 0.02;
  }

  return {
    object: group,
    clear: () => {
      left.fill(0);
      live = 0;
      lines.visible = points.visible = false;
      for (const l of flickers) l.intensity = 0;
    },
    update: (dt, sources) => {
      flickers.forEach((l) => (l.intensity *= Math.max(0, 1 - dt * 14)));
      for (const src of sources) {
        if (src.amount <= 0 || src.speedMs < 2) continue;
        const light = flickers[src.other ? 1 : 0];
        src.coaches[0].localToWorld(light.position.set((src.side || 1) * 1.9, 0.5, -7.5));
        light.intensity = Math.max(light.intensity, src.amount * (14 + Math.random() * 26));
        const want = src.amount * 520 * dt;
        const n = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0);
        for (let k = 0; k < n; k++) throwOne(src);
        if (n) live = 1;
      }
      if (!live || dt <= 0) return;
      live = 0;
      for (let i = 0; i < MAX; i++) {
        const [a, o] = [i * 3, i * 6];
        if (left[i] <= 0) {
          col.fill(0, o, o + 6);
          dotCol.fill(0, a, a + 3);
          continue;
        }
        live++;
        left[i] -= dt;
        vel[a + 1] -= 9.8 * dt;
        for (let k = 0; k < 3; k++) at[a + k] += vel[a + k] * dt;
        if (at[a + 1] < floor[i]) {
          at[a + 1] = floor[i];
          vel[a + 1] *= -0.35;
        }
        const glow = Math.max(0, left[i] / LIFE);
        for (let k = 0; k < 3; k++) {
          pos[o + k] = at[a + k];
          pos[o + 3 + k] = at[a + k] - vel[a + k] * 0.045;
          dots[a + k] = at[a + k];
        }
        // White hot, then orange, then out
        dotCol.set([5 * glow, 2.6 * glow * glow + 0.2 * glow, 0.9 * glow ** 4], a);
        col.set([5 * glow, 2.6 * glow * glow + 0.2 * glow, glow ** 4, 1.4 * glow, 0.35 * glow, 0], o);
      }
      lines.visible = points.visible = live > 0;
      dotGeo.attributes.position.needsUpdate = true;
      dotGeo.attributes.color.needsUpdate = true;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
  };
}
