// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { PEOPLE_BASE, getFile, unpacked } from './peopleData';

/**
 * The driver, as far as drivers see themselves: trunk, legs, the left hand on the thigh and the right one on the
 * lever. There is no head, because the camera is where it would be. Made by `tools/people/driver.py`.
 *
 * It is one mesh drawn in one go. Only the right arm moves, in three pieces that follow the lever. They are posed
 * with plain uniforms and not with a `SkinnedMesh`, which sends its bones to the graphics chip as a picture every time
 * it is drawn. In the middle of a frame that costs more than all the rest of the driver: 3.5 ms on an Apple M4.
 */
export interface CabDriver {
  mesh: THREE.Mesh;
  /** The pose, for other shaders that draw the mesh. */
  pose: ArmPose;
  /** Goes into the cab. */
  group: THREE.Group;
  /** Puts the hand on the lever's handle, given in cab space; `tilt` is how far the lever leans, in radians. */
  hold: (handle: THREE.Vector3, tilt: number) => void;
  dispose: () => void;
}

export type ArmPose = THREE.IUniform<THREE.Matrix4[]>;

export const ARM_PARS = /* glsl */ `
attribute vec4 armShare;
uniform mat4 uArm[ 4 ];
mat4 armPose() {
  return uArm[ 0 ] * armShare.x + uArm[ 1 ] * armShare.y + uArm[ 2 ] * armShare.z + uArm[ 3 ] * armShare.w;
}
`;

/** Lets a material that the cab lights already draw the posed arm as well. */
function posed(material: THREE.MeshStandardMaterial, pose: ArmPose): void {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, renderer) => {
    before.call(material, sh, renderer);
    sh.uniforms.uArm = pose;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${ARM_PARS}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nmat4 arm = armPose();\nobjectNormal = mat3( arm ) * objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = ( arm * vec4( transformed, 1.0 ) ).xyz;');
  };
  material.customProgramCacheKey = () => `${key}-driver`;
}

interface Meta {
  count: number;
  tris: number;
  lo: [number, number, number];
  hi: [number, number, number];
  up: number;
  back: number;
  shoulder: [number, number, number];
  elbow: [number, number, number];
  wrist: [number, number, number];
  grip: [number, number, number];
}

/** How much of the lever's lean the hand takes on; the rest it turns round the bar. */
const LEAN = 0.45;
/** An arm is never quite straight, and the shoulder comes forward for what is out of reach. */
const STRAIGHT = 0.985;

function geometryOf(m: Meta, bin: ArrayBuffer): THREE.BufferGeometry {
  const n = m.count;
  let at = 0;
  const take = <T>(make: (from: number) => T, bytes: number): T => {
    const out = make(at);
    at += bytes;
    return out;
  };
  const pos = take((o) => new Uint16Array(bin, o, n * 3), n * 6);
  const index = take((o) => new Uint16Array(bin, o, m.tris * 3), m.tris * 6);
  const nor = take((o) => new Int8Array(bin, o, n * 3), n * 3);
  const col = take((o) => new Uint8Array(bin, o, n * 3), n * 3);
  const weight = take((o) => new Uint8Array(bin, o, n * 4), n * 4);
  const p = new Float32Array(n * 3);
  const c = new Float32Array(n * 3);
  const nn = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      p[i * 3 + k] = m.lo[k] + (pos[i * 3 + k] / 65535) * (m.hi[k] - m.lo[k]);
      // Kept as square roots, which spares the dark cloth visible steps
      c[i * 3 + k] = (col[i * 3 + k] / 255) ** 2;
      nn[i * 4 + k] = nor[i * 3 + k];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nn, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('armShare', new THREE.BufferAttribute(weight.slice(), 4, true));
  g.setIndex(new THREE.BufferAttribute(index.slice(), 1));
  // With room for the arm at full stretch
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0.3), 0.95);
  return g;
}

export async function loadCabDriver(material: THREE.MeshStandardMaterial): Promise<CabDriver> {
  const [meta, bin] = await Promise.all([
    getFile(`${PEOPLE_BASE}driver.json`).then((r) => r.json() as Promise<Meta>),
    getFile(`${PEOPLE_BASE}driver.bin.gzip`).then(unpacked),
  ]);
  const geometry = geometryOf(meta, bin);
  const v = (a: readonly [number, number, number]) => new THREE.Vector3(...a);
  const [shoulder0, elbow0, wrist0, grip0] = [meta.shoulder, meta.elbow, meta.wrist, meta.grip].map(v);

  const group = new THREE.Group();
  // The figure faces +Z and the driver -Z
  group.rotation.y = Math.PI;
  group.position.set(0, meta.up, meta.back);
  const joints = [new THREE.Vector3(), shoulder0, elbow0, wrist0];
  const [, upper, fore, hand] = joints.map((at) => ({ position: at.clone(), quaternion: new THREE.Quaternion() }));
  const pose: ArmPose = { value: joints.map(() => new THREE.Matrix4()) };
  posed(material, pose);
  const mesh = new THREE.Mesh(geometry, material);
  group.add(mesh);

  const L1 = shoulder0.distanceTo(elbow0);
  const L2 = elbow0.distanceTo(wrist0);
  const upper0 = elbow0.clone().sub(shoulder0).normalize();
  const fore0 = wrist0.clone().sub(elbow0).normalize();
  const reach0 = wrist0.clone().sub(shoulder0).normalize();
  /** The way the elbow points, square to the line from shoulder to wrist. */
  const out0 = elbow0.clone().sub(shoulder0);
  out0.addScaledVector(reach0, -out0.dot(reach0)).normalize();
  const fromGrip = wrist0.clone().sub(grip0);

  const grip = new THREE.Vector3();
  const to = new THREE.Vector3();
  const out = new THREE.Vector3();
  const limb = new THREE.Vector3();
  const X = new THREE.Vector3(1, 0, 0);
  const ONE = new THREE.Vector3(1, 1, 1);
  const back = new THREE.Matrix4();
  let held = NaN;

  return {
    mesh,
    pose,
    group,
    hold: (handle, tilt) => {
      if (tilt === held) return;
      held = tilt;
      grip.set(-handle.x, handle.y - meta.up, meta.back - handle.z);
      hand.quaternion.setFromAxisAngle(X, -tilt * LEAN);
      hand.position.copy(fromGrip).applyQuaternion(hand.quaternion).add(grip);
      to.subVectors(hand.position, shoulder0);
      const most = (L1 + L2) * STRAIGHT;
      // Forward until the hand is within reach: |to - z·s| = most
      let slide = 0;
      if (to.length() > most) slide = to.z - Math.sqrt(Math.max(0, most * most - to.x * to.x - to.y * to.y));
      upper.position.copy(shoulder0);
      upper.position.z += slide;
      to.z -= slide;
      const d = to.length();
      to.divideScalar(d);
      const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
      out.copy(out0).addScaledVector(to, -out0.dot(to)).normalize();
      fore.position.copy(upper.position).addScaledVector(to, along).addScaledVector(out, Math.sqrt(Math.max(0, L1 * L1 - along * along)));
      upper.quaternion.setFromUnitVectors(upper0, limb.subVectors(fore.position, upper.position).normalize());
      fore.quaternion.setFromUnitVectors(fore0, limb.subVectors(hand.position, fore.position).normalize());
      [upper, fore, hand].forEach((part, i) => {
        const from = joints[i + 1];
        pose.value[i + 1].compose(part.position, part.quaternion, ONE).multiply(back.makeTranslation(-from.x, -from.y, -from.z));
      });
    },
    dispose: () => geometry.dispose(),
  };
}
