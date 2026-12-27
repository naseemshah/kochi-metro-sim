// SPDX-License-Identifier: GPL-3.0-or-later
//
// What the rescue adds to the world: the failed train with its hazard lights, two staff beside it,
// and the signals for a train that runs against the usual direction.
import * as THREE from 'three';
import { isNight } from '../sim/weather';
import { COUPLED_GAP_M, failedNoseS, type RescueTrack } from '../sim/rescueTrack';
import type { TrainsetInfo, WeatherMode } from '../types';
import { GeoBatch, at, disposeGroup, frameAt } from './geoKit';
import { noseZ, type MetroTrainKit } from './metroTrain';

/** Staff stand between the two tracks, just ahead of the failed train. */
const STAFF = [{ ahead: 2.6, side: -2.0, turn: 0.5 }, { ahead: -3.4, side: -2.05, turn: 0.1 }];

export interface RescueFrame {
  trip: RescueTrack['out'];
  /** Nose of the rescue train on that trip. */
  s: number;
  /** Whether the signal with this id shows green. */
  clear: (id: string) => boolean;
  elapsedSec: number;
}

export interface RescueScene {
  group: THREE.Group;
  /** `null` puts everything away. */
  update: (f: RescueFrame | null) => void;
  /** Looking at the two couplers from the side, between the trains. */
  couplerView: (from: THREE.Vector3, look: THREE.Vector3) => void;
  setWeather: (mode: WeatherMode) => void;
  dispose: () => void;
}

function staffFigure(b: GeoBatch, m: THREE.Matrix4): void {
  const part = (g: THREE.BufferGeometry, x: number, y: number, z: number, color: number, rx = 0, rz = 0): void => {
    b.add('paint', g, m.clone().multiply(at(x, y, z, rx, 0, rz)), color);
    g.dispose();
  };
  for (const k of [-1, 1]) {
    part(new THREE.CapsuleGeometry(0.085, 0.66, 3, 8), k * 0.1, 0.44, 0, 0x27313f);
    part(new THREE.CapsuleGeometry(0.06, 0.46, 3, 8), k * 0.27, 1.14, 0.03, 0xf26a1b, -0.12, k * 0.14);
    part(new THREE.SphereGeometry(0.06, 8, 6), k * 0.31, 0.84, 0.07, 0x7d5136);
    part(new THREE.BoxGeometry(0.13, 0.09, 0.27), k * 0.1, 0.05, 0.05, 0x15181b);
  }
  part(new THREE.CapsuleGeometry(0.2, 0.36, 4, 12), 0, 1.16, 0, 0xf26a1b);
  // Reflective bands
  for (const y of [1.02, 1.24]) part(new THREE.CylinderGeometry(0.206, 0.206, 0.05, 14, 1, true), 0, y, 0, 0xf4f5e8);
  part(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 8), 0, 1.5, 0, 0x7d5136);
  part(new THREE.SphereGeometry(0.115, 12, 9), 0, 1.62, 0, 0x7d5136);
  part(new THREE.SphereGeometry(0.135, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), 0, 1.65, 0, 0xf7d21c);
  part(new THREE.CylinderGeometry(0.165, 0.165, 0.015, 16), 0, 1.65, 0.02, 0xf7d21c);
}

export function buildRescueScene(kit: MetroTrainKit, info: TrainsetInfo, track: RescueTrack): RescueScene {
  const group = new THREE.Group();
  group.name = 'rescue';
  group.visible = false;
  const path = track.tow.spline;

  const failed = kit.createTrain(info, 'DEPOT');
  failed.setOccupied(false);
  group.add(failed.group);

  // ---- hazard lights: amber, both ends, all together
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const lampGeo = new THREE.SphereGeometry(0.12, 14, 10);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,176,40,1)');
  glow.addColorStop(0.25, 'rgba(255,140,0,0.6)');
  glow.addColorStop(1, 'rgba(255,130,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  const haloTex = new THREE.CanvasTexture(c);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  const haloMat = new THREE.SpriteMaterial({ map: haloTex, depthWrite: false, transparent: true });
  for (const [coach, dir] of [[failed.coaches[0], 1], [failed.coaches[2], -1]] as const) {
    // On the dark glass at the foot of the windscreen, where amber shows in daylight
    for (const x of [-0.72, 0.72]) {
      const y = 1.86;
      const z = dir * noseZ(x, y);
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(x, y, z);
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(x, y, z + dir * 0.25);
      halo.scale.setScalar(1.5);
      coach.add(lamp, halo);
    }
  }

  // ---- staff and signal, one mesh for each material
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const staff = new GeoBatch();
  for (const p of STAFF) staffFigure(staff, frameAt(path, track.failedS + p.ahead, p.side, 0.02, p.turn));
  const crew = new THREE.Group();
  for (const g of staff.geometries(true).values()) {
    const m = new THREE.Mesh(g, paint);
    m.castShadow = true;
    crew.add(m);
  }
  group.add(crew);

  const post = new GeoBatch();
  const lens = new THREE.CircleGeometry(0.13, 20);
  // On the driver's left, facing the way out
  const signals = track.signals.out.map(({ id, s }) => {
    const signalM = frameAt(path, track.mirror(s), 2.45, 0, Math.PI);
    const on = (x: number, y: number, z: number): THREE.Matrix4 => signalM.clone().multiply(at(x, y, z));
    post.box('paint', 0.1, 3.2, 0.1, on(0, 1.1, 0), 0x8d9599);
    post.box('paint', 0.42, 1, 0.18, on(0, 2.95, 0), 0x14181b);
    post.box('paint', 0.46, 0.26, 0.03, on(0, 2.22, 0.08), 0xf4f6f7);
    const lights = [3.19, 2.71].map((y) => {
      const mat = new THREE.MeshBasicMaterial();
      const m = new THREE.Mesh(lens, mat);
      m.matrixAutoUpdate = false;
      m.matrix.copy(on(0, y, 0.1));
      group.add(m);
      return mat;
    });
    return { id, lights };
  });
  for (const g of post.geometries(true).values()) group.add(new THREE.Mesh(g, paint));

  let halo = 0.9;
  let towing = false;
  function update(f: RescueFrame | null): void {
    group.visible = !!f;
    if (!f) return;
    towing = !!f.trip.tow;
    failed.place(path, failedNoseS(track, f.trip, f.s), 1);
    const lit = f.elapsedSec % 1.1 < 0.6;
    lampMat.color.setHex(lit ? 0xffa826 : 0x3a2204);
    haloMat.opacity = lit ? halo : 0;
    crew.visible = !towing;
    for (const { id, lights } of signals) {
      const clear = f.clear(id);
      lights[0].color.setHex(clear ? 0x2bff88 : 0x0b2015);
      lights[1].color.setHex(clear ? 0x2a0b08 : 0xff2a1c);
    }
  }

  function couplerView(from: THREE.Vector3, look: THREE.Vector3): void {
    const mid = track.failedS + COUPLED_GAP_M / 2;
    const p = path.sampleAt(mid + 2.2);
    const q = path.sampleAt(mid + 0.5);
    from.set(p.x + p.rx * 2.3, p.y + 1.9, p.z + p.rz * 2.3);
    look.set(q.x, q.y + 0.72, q.z);
  }

  return {
    group, update, couplerView,
    setWeather: (mode) => {
      halo = isNight(mode) ? 1 : 0.9;
    },
    dispose: () => {
      failed.dispose();
      disposeGroup(crew);
      for (const x of [lampGeo, lens]) x.dispose();
      for (const x of [lampMat, haloMat, paint, ...signals.flatMap((s) => s.lights)]) x.dispose();
      haloTex.dispose();
    },
  };
}
