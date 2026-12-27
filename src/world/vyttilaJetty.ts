// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Water Metro jetty behind Vyttila Mobility Hub: basin, canal, two boats and the people going
// aboard. One boat can leave. Built in the hub's own frame: x runs away from the line, z along it
// towards Thrippunithura.
import * as THREE from 'three';
import type { WeatherMode } from '../types';

export interface JettySystem {
  group: THREE.Group;
  /** The last people walk aboard, then the ferry sails. */
  depart: () => void;
  /** Both boats lie at the jetty again. */
  reset: () => void;
  update: (elapsedSec: number) => void;
  setWeather: (mode: WeatherMode) => void;
  dispose: () => void;
}

const WATER_Y = 0.42;
const BASIN = { x0: 32, x1: 70, z0: -94, z1: -60 };
const CANAL = { x1: 390, z0: -89, z1: -61 };
const WALKERS = 26;
/** Seconds of walking before the ferry casts off. */
const BOARD_SEC = 7;

/** Circles, in the hub's frame, that must stay free of houses and trees. */
export const JETTY_CLEAR: Array<{ x: number; z: number; r: number }> = Array.from({ length: 13 }, (_, i) => ({ x: 44 + i * 28, z: -76, r: 24 }));

const ROUTE = new THREE.CatmullRomCurve3(
  [[35.6, -70], [35.7, -77], [39, -83.5], [48, -83], [62, -78.5], [90, -75], [150, -75], [390, -75]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
  false, 'centripetal'
);

function rippleTexture(): THREE.DataTexture {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  // Whole numbers of waves across the tile, so that it repeats without a seam
  const waves = [[3, 1, 0.9], [-2, 5, 0.7], [7, 4, 0.45], [-9, 6, 0.32], [5, -11, 0.3], [13, 9, 0.18]];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let dx = 0;
      let dy = 0;
      waves.forEach(([a, b, h], i) => {
        const c = Math.cos(((a * x + b * y) / n) * Math.PI * 2 + i * 1.7) * h;
        dx += (c * a) / Math.hypot(a, b);
        dy += (c * b) / Math.hypot(a, b);
      });
      const l = Math.hypot(dx, dy, 2.6);
      const k = (y * n + x) * 4;
      data[k] = 128 + (dx / l) * 127;
      data[k + 1] = 128 + (dy / l) * 127;
      data[k + 2] = 128 + (2.6 / l) * 127;
      data[k + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function buildVyttilaJetty(sign: THREE.Material): JettySystem {
  const group = new THREE.Group();
  group.name = 'vyttila-jetty';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g);
  const std = (p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial(p);
    mats.push(m);
    return m;
  };
  const concrete = std({ color: 0xb9b8b0, roughness: 0.88 });
  const stone = std({ color: 0x77746a, roughness: 0.95 });
  const white = std({ color: 0xf1f4f3, roughness: 0.42 });
  const teal = std({ color: 0x12909b, roughness: 0.4 });
  const steel = std({ color: 0x8f9aa1, roughness: 0.4, metalness: 0.7 });
  const glass = std({ color: 0x10222b, roughness: 0.12, metalness: 0.5, emissive: 0xffe2ae, emissiveIntensity: 0 });
  const panel = std({ color: 0x14233f, roughness: 0.25, metalness: 0.4 });

  const box = (parent: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo(new THREE.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ---- water ------------------------------------------------------------------------------
  const ripples = rippleTexture();
  const water = std({ color: 0x23514c, roughness: 0.1, metalness: 0.3, normalMap: ripples, normalScale: new THREE.Vector2(0.32, 0.32) });
  const pool = (x0: number, x1: number, z0: number, z1: number): void => {
    const g = geo(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, WATER_Y, (z0 + z1) / 2));
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 13, p.getZ(i) / 13);
    const mesh = new THREE.Mesh(g, water);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  pool(BASIN.x0, BASIN.x1, BASIN.z0, BASIN.z1);
  pool(BASIN.x1, CANAL.x1, CANAL.z0, CANAL.z1);
  const wall = (x0: number, x1: number, z0: number, z1: number): void => {
    box(group, stone, x1 - x0, 1.1, z1 - z0, (x0 + x1) / 2, 0.42, (z0 + z1) / 2);
  };
  wall(BASIN.x0 - 0.7, BASIN.x1, BASIN.z0 - 0.7, BASIN.z0);
  wall(BASIN.x0 + 0.1, BASIN.x1, BASIN.z1, BASIN.z1 + 0.7);
  wall(BASIN.x1 - 0.7, BASIN.x1, BASIN.z0, CANAL.z0);
  wall(BASIN.x1, CANAL.x1, CANAL.z0 - 0.7, CANAL.z0);
  wall(BASIN.x1, CANAL.x1, CANAL.z1, CANAL.z1 + 0.7);
  wall(CANAL.x1, CANAL.x1 + 0.7, CANAL.z0, CANAL.z1);

  // ---- jetty ------------------------------------------------------------------------------
  box(group, concrete, 20, 1.3, 34, 22, 0.75, -73);
  box(group, teal, 21.5, 0.4, 35, 22, 6.2, -73);
  for (const x of [13.5, 30.5]) for (let z = -88; z <= -58; z += 7.5) box(group, steel, 0.32, 4.8, 0.32, x, 3.8, z);
  // A paved way from the hub to the jetty
  box(group, concrete, 9, 0.5, 14, 20, 0.35, -50);
  const board = new THREE.Mesh(geo(new THREE.PlaneGeometry(18, 3.2)), sign);
  board.position.set(11.1, 5.2, -73);
  board.rotation.y = -Math.PI / 2;
  group.add(board);
  const gangway = box(group, steel, 2.6, 0.12, 2.2, 32.4, 1.42, -70);

  // ---- boats ------------------------------------------------------------------------------
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.75, -8);
  hullShape.lineTo(0.75, -8);
  hullShape.lineTo(0.75, 5);
  hullShape.quadraticCurveTo(0.6, 7.4, 0, 8.6);
  hullShape.quadraticCurveTo(-0.6, 7.4, -0.75, 5);
  const hullGeo = geo(new THREE.ExtrudeGeometry(hullShape, { depth: 1.35, bevelEnabled: false, curveSegments: 6 }).rotateX(Math.PI / 2));
  // The bow points along +z
  hullGeo.translate(0, 1.15, 0);
  const makeBoat = (): THREE.Group => {
    const b = new THREE.Group();
    for (const x of [-1.75, 1.75]) {
      const h = new THREE.Mesh(hullGeo, white);
      h.position.x = x;
      h.castShadow = true;
      b.add(h);
    }
    box(b, white, 5, 0.28, 14.6, 0, 1.2, -0.4);
    box(b, teal, 5.06, 0.22, 14.7, 0, 1.0, -0.4);
    box(b, white, 4.5, 0.75, 11.2, 0, 1.7, -1.1);
    box(b, glass, 4.44, 1.15, 11, 0, 2.6, -1.1);
    for (let z = -6.5; z <= 4.4; z += 2.18) box(b, white, 4.56, 1.15, 0.16, 0, 2.6, z);
    box(b, white, 4.9, 0.2, 12.2, 0, 3.27, -1);
    box(b, teal, 3.2, 0.7, 2.2, 0, 3.7, 3.2);
    for (let z = -5.6; z <= 0.6; z += 2.1) box(b, panel, 3.9, 0.06, 1.9, 0, 3.42, z);
    for (const x of [-2.4, 2.4]) box(b, steel, 0.05, 0.05, 2.4, x, 2.2, 5.6);
    box(b, steel, 0.05, 1.5, 0.05, 0, 4.7, 3.2);
    b.rotation.order = 'YXZ';
    group.add(b);
    return b;
  };
  const ferry = makeBoat();
  const other = makeBoat();
  other.position.set(60, WATER_Y - 0.15, -63.6);
  other.rotation.y = Math.PI / 2;

  // ---- wake -------------------------------------------------------------------------------
  const foam = document.createElement('canvas');
  foam.width = 64;
  foam.height = 256;
  const ctx = foam.getContext('2d')!;
  let seed = 7;
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {
    const v = rand();
    // Two arms that open out behind the boat, with broken water between them
    const arm = i % 3 ? (i % 2 ? 1 : -1) * (0.22 + v * 0.72) : (rand() - 0.5) * 0.4;
    ctx.fillStyle = `rgba(255,255,255,${(0.5 * (1 - v) * rand()).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(32 + arm * 30, v * 256, 1 + rand() * 2.2, 0, 7);
    ctx.fill();
  }
  const foamTex = new THREE.CanvasTexture(foam);
  const wakeMat = new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, depthWrite: false, color: 0xe8f4f2 });
  mats.push(wakeMat);
  const wake = new THREE.Mesh(geo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, -0.5)), wakeMat);
  wake.position.set(0, 0.2, -6);
  wake.renderOrder = 2;
  ferry.add(wake);

  // ---- people -----------------------------------------------------------------------------
  const cloth = std({ color: 0xffffff, roughness: 0.9 });
  const trousers = std({ color: 0xffffff, roughness: 0.95 });
  const skin = std({ color: 0x8a5a3c, roughness: 0.8 });
  const torso = new THREE.InstancedMesh(geo(new THREE.CapsuleGeometry(0.2, 0.42, 3, 8).translate(0, 1.12, 0)), cloth, WALKERS);
  const head = new THREE.InstancedMesh(geo(new THREE.SphereGeometry(0.125, 10, 8).translate(0, 1.6, 0)), skin, WALKERS);
  const legs = new THREE.InstancedMesh(geo(new THREE.CapsuleGeometry(0.085, 0.66, 2, 6).translate(0, -0.42, 0)), trousers, WALKERS * 2);
  const shirts = [0xc4473a, 0x2f6fb0, 0xe5c04a, 0xf0efe9, 0x4d8f63, 0x8c4f93, 0xd98146, 0x45566a];
  const c = new THREE.Color();
  const people = Array.from({ length: WALKERS }, (_, i) => {
    torso.setColorAt(i, c.setHex(shirts[i % shirts.length]));
    for (const k of [0, 1]) legs.setColorAt(i * 2 + k, c.setHex([0x2b3442, 0x4c4438, 0x1d2430][i % 3]));
    return { lead: i * 0.62 + rand() * 0.5, side: (rand() - 0.5) * 2.6, pace: 1.35 + rand() * 0.35, size: 0.92 + rand() * 0.14 };
  });
  for (const m of [torso, head, legs]) {
    m.frustumCulled = false;
    m.castShadow = true;
    m.visible = false;
    group.add(m);
  }
  const PATH = [[20, -44], [20, -58], [24, -67], [31, -70], [36, -70]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const reach = PATH.slice(1).map((p, i) => p.distanceTo(PATH[i]));
  const total = reach.reduce((a, b) => a + b, 0);

  let leftAt: number | null = null;
  let start = false;
  let now = 0;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();

  function walk(t: number): void {
    people.forEach((p, i) => {
      // Spread along the way at first, all aboard by the time the ferry casts off
      let d = total - (BOARD_SEC - t) * p.pace * 1.15 + (0.5 - p.lead / 16) * 8;
      const aboard = d > total;
      d = Math.max(0, Math.min(total - 0.001, d));
      let k = 0;
      let rest = d;
      while (rest > reach[k] && k < reach.length - 1) rest -= reach[k++];
      const a = PATH[k];
      const b = PATH[k + 1];
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      at.lerpVectors(a, b, rest / reach[k]);
      const narrow = k >= 2 ? 0.35 : 1;
      at.x += Math.cos(yaw) * p.side * narrow;
      at.z -= Math.sin(yaw) * p.side * narrow;
      at.y = at.z > -56 ? 0.6 : 1.4;
      size.setScalar(aboard ? 0 : p.size);
      q.setFromAxisAngle(up, yaw);
      m4.compose(at, q, size);
      torso.setMatrixAt(i, m4);
      head.setMatrixAt(i, m4);
      for (const s of [0, 1]) {
        const swing = Math.sin(d * 4.4 + i + s * Math.PI) * 0.5;
        const leg = new THREE.Matrix4().makeRotationX(swing).setPosition((s ? 1 : -1) * 0.09, 0.86, 0);
        legs.setMatrixAt(i * 2 + s, leg.premultiply(m4));
      }
    });
    for (const m of [torso, head, legs]) m.instanceMatrix.needsUpdate = true;
  }

  function sail(t: number): void {
    // Slow round the basin, then up to about 5 m/s
    const d = t <= 0 ? 0 : t < 12 ? 0.11 * t * t : 15.8 + (t - 12) * 2.64 + Math.min(1, (t - 12) / 20) * (t - 12) * 1.2;
    const speed = Math.min(5, Math.max(0, t) * 0.24);
    const u = Math.min(1, d / ROUTE.getLength());
    ROUTE.getPointAt(u, ferry.position);
    const dir = ROUTE.getTangentAt(u);
    ferry.rotation.y = Math.atan2(dir.x, dir.z);
    ferry.position.y = WATER_Y - 0.15 + Math.sin(now * 1.4) * 0.05;
    ferry.rotation.x = -Math.min(0.02, speed * 0.004);
    ferry.rotation.z = Math.sin(now * 0.9) * 0.012;
    ferry.visible = u < 0.995;
    wake.visible = speed > 0.3;
    wake.scale.set(4 + speed * 1.6, 1, 3 + speed * 5);
    wakeMat.opacity = Math.min(0.9, speed / 4);
    gangway.visible = t <= -0.4;
  }

  return {
    group,
    depart: () => { start = true; },
    reset: () => {
      start = false;
      leftAt = null;
    },
    update: (elapsedSec) => {
      now = elapsedSec;
      if (start) {
        leftAt = elapsedSec;
        start = false;
      }
      ripples.offset.set((elapsedSec * 0.018) % 1, (elapsedSec * 0.011) % 1);
      const t = leftAt === null ? -BOARD_SEC : elapsedSec - leftAt - BOARD_SEC;
      const walking = leftAt !== null && t < 0.5;
      for (const m of [torso, head, legs]) m.visible = walking;
      if (walking) walk(t + BOARD_SEC);
      sail(t);
      other.position.y = WATER_Y - 0.15 + Math.sin(elapsedSec * 1.3 + 1.9) * 0.05;
    },
    setWeather: (mode) => {
      water.color.setHex(mode === 'night' ? 0x0a1c22 : mode === 'monsoon' ? 0x4a4c3a : 0x23514c);
      water.roughness = mode === 'monsoon' ? 0.28 : 0.1;
      glass.emissiveIntensity = mode === 'night' ? 1.1 : mode === 'monsoon' ? 0.25 : 0;
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      ripples.dispose();
      foamTex.dispose();
      for (const m of [torso, head, legs]) m.dispose();
    },
  };
}
