// SPDX-License-Identifier: GPL-3.0-or-later
//
// Scenery for First Train Out: the six storm hazards along Aluva–Muttom plus road-level puddles,
// scattered leaves, and fallen branches left by the night storm.
import * as THREE from 'three';
import type { HazardItem } from '../challenges/rules/firsttrain';
import type { TrackSpline } from '../sim/spline';
import { GeoBatch, at, disposeGroup, frameAt } from './geoKit';

export interface FirstTrainScene {
  group: THREE.Group;
  update: (items: readonly HazardItem[] | null, elapsedSec: number) => void;
  dispose: () => void;
}

function buildHazardMesh(item: HazardItem, spline: TrackSpline): THREE.Object3D {
  const g = new THREE.Group();
  const p = spline.sampleAt(item.s);
  const pos = (lat: number, y: number, yaw = 0) =>
    frameAt(spline, item.s, lat, y, yaw);

  if (item.kind === 'palm') {
    // Fallen coconut frond spanning across the southbound rails
    const m = pos(0, 0.08, 0.45);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x4f4128, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f5a27, roughness: 0.85, side: THREE.DoubleSide });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 3.1, 6).rotateZ(Math.PI / 2), stemMat);
    stem.matrixAutoUpdate = false;
    stem.matrix.copy(m.clone().multiply(at(0, 0.14, 0)));
    g.add(stem);
    const leafletGeo = new THREE.PlaneGeometry(0.14, 0.95);
    for (let i = -6; i <= 6; i++) {
      for (const s of [-1, 1]) {
        const lm = new THREE.Mesh(leafletGeo, leafMat);
        lm.matrixAutoUpdate = false;
        lm.matrix.copy(m.clone().multiply(at(i * 0.21, 0.16, s * 0.42, s * 0.95, i * 0.08, s * 0.22)));
        g.add(lm);
      }
    }
    leafletGeo.dispose();
  } else if (item.kind === 'sheet') {
    // Corrugated galvanized metal roofing sheet blown onto the track
    const mat = new THREE.MeshStandardMaterial({ color: 0x9aa6b0, roughness: 0.35, metalness: 0.72, side: THREE.DoubleSide });
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.04, 1.55), mat);
    sheet.matrixAutoUpdate = false;
    sheet.matrix.copy(pos(0.1, 0.14, 0.35).multiply(at(0, 0, 0, 0.09, 0, -0.06)));
    const ribGeo = new THREE.BoxGeometry(2.15, 0.03, 0.07);
    g.add(sheet);
    for (let z = -0.65; z <= 0.65; z += 0.18) {
      const rib = new THREE.Mesh(ribGeo, mat);
      rib.matrixAutoUpdate = false;
      rib.matrix.copy(sheet.matrix.clone().multiply(at(0, 0.025, z)));
      g.add(rib);
    }
    ribGeo.dispose();
  } else if (item.kind === 'tarp') {
    // Blue tarpaulin sheet crumpled across the plinth and rails
    const mat = new THREE.MeshStandardMaterial({ color: 0x1e60a8, roughness: 0.55, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(2.4, 2.2, 8, 8);
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      posAttr.setZ(i, Math.sin(x * 3.1 + y * 2.4) * 0.14 + Math.cos(x * 5.2) * 0.06 + 0.16);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(pos(-0.1, 0.05, -0.25).multiply(at(0, 0, 0, -Math.PI / 2)));
    g.add(mesh);
  } else if (item.kind === 'banner') {
    // Fallen flex banner frame across the track
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x565f66, roughness: 0.6, metalness: 0.5 });
    const clothMat = new THREE.MeshStandardMaterial({ color: 0xe8b44c, roughness: 0.75 });
    const m = pos(0.05, 0.12, -0.55);
    const banner = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 1.05), clothMat);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.7, 6).rotateZ(Math.PI / 2), frameMat);
    banner.matrixAutoUpdate = bar.matrixAutoUpdate = false;
    banner.matrix.copy(m.clone().multiply(at(0, 0.04, 0, 0.05)));
    bar.matrix.copy(m.clone().multiply(at(0, 0.08, 0.55)));
    g.add(banner, bar);
  } else if (item.kind === 'sign') {
    // Loose metro sign hanging askew on the outer right parapet (+4.35 from deck centre)
    const deckOff = -spline.getTrackCentreAt(item.s) / 2;
    const mat = new THREE.MeshStandardMaterial({ color: 0x16808a, emissive: 0x0b3a40, emissiveIntensity: 0.4, roughness: 0.45 });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.62, 1.55), mat);
    sign.matrixAutoUpdate = false;
    sign.matrix.copy(frameAt(spline, item.s, deckOff + 4.35, 1.05).multiply(at(0, 0, 0, 0.34, 0.15, -0.22)));
    g.add(sign);
  } else {
    // Bright kite tangled on a viaduct/street lamp post beside the line
    const deckOff = -spline.getTrackCentreAt(item.s) / 2;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.55, metalness: 0.55 });
    const kiteMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0x7a1228, emissiveIntensity: 0.55, side: THREE.DoubleSide });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0x6b5200, emissiveIntensity: 0.4, side: THREE.DoubleSide });
    const base = frameAt(spline, item.s, deckOff + 4.45, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 3.6, 6), poleMat);
    const kite = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), kiteMat);
    const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 1.15), tailMat);
    mast.matrixAutoUpdate = kite.matrixAutoUpdate = tail.matrixAutoUpdate = false;
    mast.matrix.copy(base.clone().multiply(at(0, 1.8, 0)));
    kite.matrix.copy(base.clone().multiply(at(-0.25, 3.15, 0, 0.15, Math.PI / 2, Math.PI / 4)));
    tail.matrix.copy(base.clone().multiply(at(-0.25, 2.35, -0.18, 0.25, Math.PI / 2, 0.2)));
    g.add(mast, kite, tail);
  }

  g.userData.p = p;
  return g;
}

/** Road-level storm debris (puddles, leaves, fallen branches) along Aluva–Muttom. */
function buildStormDebris(spline: TrackSpline): THREE.Group {
  const b = new GeoBatch();
  const puddle = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  const leaf = new THREE.PlaneGeometry(0.28, 0.16).rotateX(-Math.PI / 2);
  for (let s = 180; s < 4720; s += 38) {
    const p = spline.sampleAt(s);
    const side = ((s * 7) % 3) - 1;
    const lat = side * 5.2 - 1.85;
    const m = at(p.x + p.rx * lat, 0.16, p.z + p.rz * lat, 0, (s * 0.7) % Math.PI);
    b.add('puddle', puddle, m.clone().scale(new THREE.Vector3(2.1 + (s % 3) * 0.6, 1, 1.4 + (s % 2) * 0.5)));
    if (s % 76 === 0) {
      b.box('branch', 0.08, 0.08, 1.8, frameAt(spline, s + 8, lat + 1.2, -p.y + 0.2, (s * 1.1) % Math.PI));
    }
    for (let k = 0; k < 4; k++) {
      b.add('leaf', leaf, m.clone().multiply(at((k - 1.5) * 0.9, 0.015, ((k * 3) % 2 - 0.5) * 1.3, 0, k * 1.2)));
    }
  }
  puddle.dispose();
  leaf.dispose();
  return b.build({
    puddle: new THREE.MeshPhysicalMaterial({ color: 0x1e2c35, roughness: 0.08, metalness: 0.25, clearcoat: 0.9, transparent: true, opacity: 0.78 }),
    branch: new THREE.MeshStandardMaterial({ color: 0x4b3b24, roughness: 0.92 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x2f4d24, roughness: 0.88, side: THREE.DoubleSide }),
  }, ['puddle']);
}

export function buildFirstTrainScene(spline: TrackSpline): FirstTrainScene {
  const group = new THREE.Group();
  group.name = 'first-train-out';
  group.visible = false;

  const debris = buildStormDebris(spline);
  group.add(debris);

  const hazardGroups = new Map<string, THREE.Object3D>();
  let activeKey = '';

  function ensureHazards(items: readonly HazardItem[]): void {
    const key = items.map((i) => `${i.id}:${i.s}`).join(',');
    if (key === activeKey) return;
    activeKey = key;
    for (const obj of hazardGroups.values()) {
      disposeGroup(obj);
      group.remove(obj);
    }
    hazardGroups.clear();
    for (const item of items) {
      const obj = buildHazardMesh(item, spline);
      hazardGroups.set(`${item.id}:${item.s}`, obj);
      group.add(obj);
    }
  }

  function update(items: readonly HazardItem[] | null, _elapsedSec: number): void {
    group.visible = !!items;
    if (!items) return;
    ensureHazards(items);
    for (const item of items) {
      const obj = hazardGroups.get(`${item.id}:${item.s}`);
      if (!obj) continue;
      // On-track items vanish once cleared or bumped; beside-track items stay visible.
      obj.visible = item.onTrack ? item.status === 'active' : true;
    }
  }

  function dispose(): void {
    disposeGroup(debris);
    for (const obj of hazardGroups.values()) disposeGroup(obj);
    hazardGroups.clear();
    group.removeFromParent();
  }

  return { group, update, dispose };
}
