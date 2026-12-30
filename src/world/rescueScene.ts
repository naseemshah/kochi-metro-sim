// SPDX-License-Identifier: GPL-3.0-or-later
//
// What the rescue adds to the world: the failed train with its hazard lights, two staff beside it,
// and the signals for a train that runs against the usual direction.
import * as THREE from 'three';
import { isNight } from '../sim/weather';
import { COUPLED_GAP_M, failedNoseS, type RescueTrack } from '../sim/rescueTrack';
import type { TrainsetInfo, WeatherMode } from '../types';
import { COACH_LAYOUT, HALF_BOGIE_M } from './corridor';
import { GeoBatch, at, disposeGroup, frameAt } from './geoKit';
import { noseZ, type MetroTrainKit } from './metroTrain';

/** Staff stand between the two tracks, just ahead of the failed train. */
const STAFF = [{ ahead: 2.6, side: 2.0, turn: -0.5 }, { ahead: -3.4, side: 2.05, turn: -0.1 }];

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
  // ---- visible rigid rescue tow bar + hazard collar + brake hoses connecting the two trains ----
  const towGroup = new THREE.Group();
  const towBeamMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.4,
    metalness: 0.25,
    emissive: 0x7a4200,
    emissiveIntensity: 0.45,
  });
  const towMetalMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.48,
    metalness: 0.55,
  });
  const towBaseSpan = 1.86;
  const towBatch = new GeoBatch();
  // Main high-visibility safety-amber rigid drawbar shaft spanning the full coupling gap
  towBatch.box('beam', 0.36, 0.24, towBaseSpan, at(0, 0.04, 0), 0xffb81c);
  // Wide top warning plate + elevated anti-climber safety bridge so it clears the viaduct parapet wall
  towBatch.box('beam', 0.56, 0.12, towBaseSpan * 0.86, at(0, 0.24, 0), 0xff9f1a);
  towBatch.box('beam', 0.44, 0.1, towBaseSpan * 0.72, at(0, 0.38, 0), 0xffc833);
  // End coupler pockets/yokes locking into both train noses + vertical chrome locking pins
  for (const sz of [-1, 1]) {
    const z = sz * (towBaseSpan * 0.36);
    towBatch.box('metal', 0.52, 0.42, 0.34, at(0, 0.1, z), 0x22272a);
    towBatch.box('beam', 0.62, 0.12, 0.18, at(0, 0.34, z), 0xff9f1a);
    towBatch.box('metal', 0.09, 0.52, 0.09, at(0, 0.18, z), 0xd8dfe3);
  }
  // Centre locking sleeve with dark housing and safety-yellow striker collars
  towBatch.box('metal', 0.48, 0.38, 0.36, at(0, 0.12, 0), 0x181c1f);
  for (const z of [-0.21, 0.21]) towBatch.box('beam', 0.52, 0.38, 0.09, at(0, 0.14, z), 0xffc833);
  towBatch.box('metal', 0.1, 0.54, 0.1, at(0, 0.18, 0), 0xe2e8f0);
  // Twin sagging pneumatic brake & control jumper hoses flanking the drawbar, looping up to anti-climber level
  const segs = 5;
  for (const side of [-1, 1]) {
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs - 0.5;
      const t1 = (i + 1) / segs - 0.5;
      const y0 = 0.26 - 0.18 * (1 - (2 * t0) ** 2);
      const y1 = 0.26 - 0.18 * (1 - (2 * t1) ** 2);
      towBatch.beam(
        'beam',
        new THREE.Vector3(side * 0.42, y0, t0 * towBaseSpan * 0.88),
        new THREE.Vector3(side * 0.42, y1, t1 * towBaseSpan * 0.88),
        0.06,
        0.06,
        side === 1 ? 0xe11d48 : 0xff6b1a
      );
    }
  }
  const towGeos = towBatch.geometries(true);
  if (towGeos.get('beam')) towGroup.add(new THREE.Mesh(towGeos.get('beam')!, towBeamMat));
  if (towGeos.get('metal')) towGroup.add(new THREE.Mesh(towGeos.get('metal')!, towMetalMat));
  towGroup.visible = false;
  group.add(towGroup);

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
  // Facing the way out, on the outer side: to the driver's left on the spur, and to the right on the main
  // line, where the other track is on the left
  const signals = track.signals.out.map(({ id, s }) => {
    const signalM = frameAt(path, track.mirror(s), id === 'RS3' ? -2.45 : 2.45, 0, Math.PI);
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
  const towEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const towAnchorPlayer = new THREE.Vector3();
  const towAnchorFailed = new THREE.Vector3();
  const towOffset = new THREE.Vector3();

  function update(f: RescueFrame | null): void {
    group.visible = !!f;
    if (!f) return;
    towing = !!f.trip.tow;
    const failedS = failedNoseS(track, f.trip, f.s);
    failed.place(path, failedS, 1);
    towGroup.visible = towing;
    if (towing) {
      const pPlayer = path.bogiePose(f.s - COACH_LAYOUT[2].centre, HALF_BOGIE_M);
      towEuler.set(-pPlayer.pitch, pPlayer.yaw, 0);
      towAnchorPlayer.copy(towOffset.set(0, 0.78, -10.85).applyEuler(towEuler)).add(pPlayer);
      const pFailed = path.bogiePose(failedS - COACH_LAYOUT[0].centre, HALF_BOGIE_M);
      towEuler.set(-pFailed.pitch, pFailed.yaw, 0);
      towAnchorFailed.copy(towOffset.set(0, 0.78, 10.85).applyEuler(towEuler)).add(pFailed);
      towGroup.position.addVectors(towAnchorPlayer, towAnchorFailed).multiplyScalar(0.5);
      towGroup.lookAt(towAnchorPlayer);
      towGroup.scale.set(1, 1, Math.max(0.5, towAnchorPlayer.distanceTo(towAnchorFailed) / towBaseSpan));
    }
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
    from.set(p.x - p.rx * 2.3, p.y + 1.9, p.z - p.rz * 2.3);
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
      disposeGroup(towGroup);
      for (const x of [lampGeo, lens]) x.dispose();
      for (const x of [lampMat, haloMat, paint, towBeamMat, towMetalMat, ...signals.flatMap((s) => s.lights)]) x.dispose();
      haloTex.dispose();
    },
  };
}
