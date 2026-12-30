// SPDX-License-Identifier: GPL-3.0-or-later
//
// A tea stall under the viaduct at Town Hall, for the story of The Chaya Test.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { GeoBatch, at, canvasTexture, disposeGroup, frameAt } from './geoKit';
import type { RiderSpot } from './metroTrain';
import type { MakeRiders } from './passengers';

export interface TeaStall {
  group: THREE.Group;
  update: (worldS: number, elapsedSec: number) => void;
  dispose: () => void;
}

/** On the forward Blue Line, metres to the right of the surveyed track. */
export const STALL = { s: 15905, right: -1.85, y: 0.3 };

type People = { make: MakeRiders; material: THREE.Material } | null;

export function buildTeaStall(spline: TrackSpline, people: People): TeaStall {
  const group = new THREE.Group();
  group.name = 'tea-stall';
  const p = spline.sampleAt(STALL.s);
  // Its own frame: +X right of the line, +Z back towards Aluva, on the ground
  group.applyMatrix4(frameAt(spline, STALL.s, STALL.right, STALL.y - p.y));

  const board = canvasTexture(1024, 192, (g) => {
    g.fillStyle = '#0f5b3a';
    g.fillRect(0, 0, 1024, 192);
    g.strokeStyle = '#f4d35e';
    g.lineWidth = 10;
    g.strokeRect(10, 10, 1004, 172);
    g.fillStyle = '#fff6d6';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 84px "Noto Sans Malayalam", "Malayalam Sangam MN", Manjari, sans-serif';
    g.fillText('ചായക്കട', 290, 104, 460);
    g.font = '800 68px Inter, sans-serif';
    g.fillText('TEA · SNACKS', 760, 100, 440);
  });
  const mats = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.35, roughness: 0.08, depthWrite: false }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffe2a6 }),
    sign: new THREE.MeshStandardMaterial({ map: board, roughness: 0.6, emissive: 0xffffff, emissiveMap: board, emissiveIntensity: 0.25 }),
  };
  const b = new GeoBatch();
  const cyl = (key: string, r0: number, r1: number, h: number, m: THREE.Matrix4, color: number): void => {
    const g = new THREE.CylinderGeometry(r0, r1, h, 20);
    b.add(key, g, m, color);
    g.dispose();
  };

  // Paving under it, so that it does not stand on bare road
  b.box('paint', 2.96, 0.1, 5.4, at(0, 0.01, 0.7), 0x9b968d);
  // Counter: a painted front with a steel top, open to +Z where people stand
  b.box('paint', 2.6, 0.92, 0.7, at(0, 0.5, 0), 0x2b7f8c);
  for (let i = -5; i <= 5; i++) b.box('paint', 0.02, 0.8, 0.01, at(i * 0.235, 0.5, 0.355), 0x1d5f69);
  b.box('paint', 2.62, 0.09, 0.72, at(0, 0.09, 0), 0xc8a23a);
  b.box('steel', 2.75, 0.035, 0.85, at(0, 0.98, 0.02), 0xc9d0d2);
  // Posts and a tin roof
  for (const x of [-1.32, 1.32]) for (const z of [-1.15, 0.4]) b.box('steel', 0.05, 2.5, 0.05, at(x, 1.29, z), 0x6f7b80);
  for (let i = 0; i < 17; i++) b.box('steel', 0.13, 0.02, 2.5, at(-1.52 + i * 0.19, 2.56 + (i % 2) * 0.018, -0.2, 0.09), i % 2 ? 0xa9b4b8 : 0x96a2a7);
  b.box('paint', 3.1, 0.06, 0.06, at(0, 2.44, 0.98), 0x5b4630);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.54), mats.sign);
  sign.position.set(0, 2.74, 1.06);
  group.add(sign);
  // Shelf behind, with jars
  b.box('paint', 2.6, 0.04, 0.3, at(0, 1.55, -1.02), 0x7a5a38);
  b.box('paint', 2.6, 1.6, 0.03, at(0, 0.85, -1.17), 0xd9c69a);
  const jars = [0xd9a441, 0xb5562e, 0xe7d9b0, 0x8a5a2f, 0xd88f3c, 0xc8b98d];
  jars.forEach((color, i) => {
    const x = -1.05 + i * 0.42;
    cyl('paint', 0.085, 0.085, 0.17, at(x, 1.66, -1.02), color);
    cyl('glass', 0.095, 0.095, 0.24, at(x, 1.69, -1.02), 0xe6f2f2);
    cyl('paint', 0.092, 0.092, 0.035, at(x, 1.82, -1.02), 0xc2342c);
  });

  // Samovar with its chimney and tap
  cyl('steel', 0.17, 0.19, 0.46, at(-0.85, 1.23, -0.05), 0xd8a24e);
  cyl('steel', 0.08, 0.17, 0.1, at(-0.85, 1.51, -0.05), 0xd8a24e);
  cyl('steel', 0.05, 0.05, 0.2, at(-0.85, 1.64, -0.05), 0x8c6a34);
  cyl('steel', 0.015, 0.015, 0.12, at(-0.85, 1.12, 0.18, Math.PI / 2), 0x9aa2a5);
  // Milk pan, strainer cup, tray
  cyl('steel', 0.19, 0.15, 0.13, at(-0.38, 1.065, -0.05), 0xb9c1c4);
  cyl('paint', 0.175, 0.175, 0.01, at(-0.38, 1.12, -0.05), 0xf2ead8);
  cyl('steel', 0.24, 0.23, 0.02, at(0.35, 1.01, 0.12), 0xd3d8da);
  // Glasses of tea on the tray, and one full one set apart, for the driver
  const glassOfTea = (x: number, z: number, k = 1): void => {
    cyl('paint', 0.036 * k, 0.029 * k, 0.085 * k, at(x, 1.02 + 0.046 * k, z), 0xb06a34);
    cyl('paint', 0.0362 * k, 0.0362 * k, 0.008 * k, at(x, 1.02 + 0.09 * k, z), 0xe0b083);
    cyl('glass', 0.041 * k, 0.033 * k, 0.11 * k, at(x, 1.02 + 0.055 * k, z), 0xeaf6f4);
  };
  for (const [x, z] of [[0.27, 0.05], [0.4, 0.02], [0.45, 0.15], [0.33, 0.2]]) glassOfTea(x, z);
  cyl('steel', 0.075, 0.06, 0.012, at(0.86, 1.005, 0.2), 0xd3d8da);
  glassOfTea(0.86, 0.2, 1.15);
  // Snacks behind glass
  b.box('glass', 0.62, 0.34, 0.34, at(0.98, 1.17, -0.15), 0xe6f2f2);
  for (let i = 0; i < 10; i++) {
    const ball = new THREE.SphereGeometry(0.05, 10, 8);
    b.add('paint', ball, at(0.76 + (i % 5) * 0.11, 1.05 + (i > 4 ? 0.075 : 0), -0.2 + (i > 4 ? 0.04 : 0)), i % 3 ? 0xb8702c : 0x9c5522);
    ball.dispose();
  }
  // Bench, and a bulb on its wire
  b.box('paint', 0.32, 0.05, 1.5, at(-1.22, 0.48, 2.1), 0x8a5f35);
  for (const z of [1.5, 2.7]) b.box('paint', 0.28, 0.42, 0.06, at(-1.22, 0.25, z), 0x6d4a29);
  cyl('paint', 0.005, 0.005, 0.32, at(0, 2.36, 0.35), 0x222222);
  const bulb = new THREE.SphereGeometry(0.045, 14, 10);
  b.add('lamp', bulb, at(0, 2.18, 0.35));
  bulb.dispose();
  group.add(b.build(mats, ['glass', 'lamp']));

  // The man who makes it, two who are drinking it, and one on the bench
  if (people) {
    const who: RiderSpot[] = [
      { matrix: at(-0.05, 0.06, -0.62), seated: false },
      { matrix: at(-0.42, 0.06, 0.95, 0, Math.PI * 0.93, 0), seated: false },
      { matrix: at(-1.12, 0.06, 0.85, 0, Math.PI * 0.6, 0), seated: false },
      { matrix: at(-1.22, 0.09, 2.0, 0, Math.PI / 2, 0), seated: true },
    ];
    group.add(new THREE.Mesh(people.make(who, 1508, true), people.material));
  }

  // Steam off the samovar and the pan
  const soft = canvasTexture(64, 64, (g) => {
    const s = g.createRadialGradient(32, 32, 1, 32, 32, 31);
    s.addColorStop(0, 'rgba(255,255,255,0.7)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, 64, 64);
  });
  const puffs = Array.from({ length: 12 }, (_, i) => {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, transparent: true, opacity: 0, depthWrite: false }));
    group.add(m);
    return { m, x: i % 2 ? -0.38 : -0.85, y: i % 2 ? 1.15 : 1.74, at: i / 12 };
  });
  const glow = new THREE.PointLight(0xffd9a0, 2.2, 6, 1.8);
  glow.position.set(0, 2.05, 0.5);
  group.add(glow);

  return {
    group,
    update: (worldS, t) => {
      group.visible = Math.abs(worldS - STALL.s) < 400;
      if (!group.visible) return;
      for (const q of puffs) {
        const k = (q.at + t * 0.22) % 1;
        q.m.position.set(q.x + Math.sin(t * 0.8 + q.at * 9) * 0.04 * k, q.y + k * 0.55, -0.05);
        q.m.scale.setScalar(0.1 + 0.28 * k);
        q.m.material.opacity = 0.32 * Math.sin(Math.PI * k);
      }
    },
    dispose: () => {
      disposeGroup(group);
      Object.values(mats).forEach((m) => m.dispose());
      puffs.forEach((q) => q.m.material.dispose());
      board.dispose();
      soft.dispose();
    },
  };
}
