// SPDX-License-Identifier: GPL-3.0-or-later
//
// Face masks for the people on the platforms. Each is cut from the face that wears it, a little way off the skin.
import * as THREE from 'three';
import { canvasTexture } from './geoKit';

/** About two in three people wear one. */
export const MASKED_SHARE = 0.67;
/** Mostly white N95 masks, and some of the light blue ones. */
export const MASK_COLOURS = [0xf2f5f7, 0x9ccbe0, 0xf2f5f7] as const;

/** Whether somebody wears a mask, by any number that stays theirs. */
export function wearsMask(n: number): boolean {
  return (Math.imul(n + 1, 2654435761) >>> 0) / 2 ** 32 < MASKED_SHARE;
}

// The picture of a mask, in metres: across the face, and up from the foot of the neck
const W = { from: -0.1, to: 0.1 };
const H = { from: 0.02, to: 0.17 };

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The part of a figure's face that a mask covers. `full` is the figure in full detail, facing +Z; `neck` the foot
 * of its neck; `downDeg` how far it holds its head down. Skin weights come along if the figure has them.
 */
export function maskGeometry(full: THREE.BufferGeometry, neck: readonly [number, number, number], downDeg = 0): THREE.BufferGeometry {
  const { position, normal, skinIndex, skinWeight } = full.attributes;
  const index = full.index!;
  const [nx, ny, nz] = neck;
  const turn = THREE.MathUtils.degToRad(downDeg);
  /** Where a point of the face would be with the head held level: across, up and forward from the neck. */
  const level = (v: number, out: THREE.Vector3): THREE.Vector3 => {
    const y = position.getY(v) - ny;
    const z = position.getZ(v) - nz;
    const a = -turn * smooth(-0.01, 0.1, y);
    return out.set(position.getX(v) - nx, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a));
  };
  const p = new THREE.Vector3();
  let nose = -Infinity;
  for (let i = 0; i < index.count; i++) {
    level(index.getX(i), p);
    if (p.y > 0.07 && p.y < 0.2 && Math.abs(p.x) < 0.05) nose = Math.max(nose, p.z);
  }
  /** Across the face along its curve, in the metres of the picture: the cloth is bent round it, not laid on flat. */
  const round = (q: THREE.Vector3): number => Math.atan2(q.x, q.z - nose + 0.095) * 0.064;
  const covers = (v: number): boolean => {
    level(v, p);
    const x = Math.abs(round(p));
    // Beside the cloth there is only the loop to the ear
    const [low, high] = x < 0.07 ? [0.02, 0.152] : [0.055, 0.14];
    return p.y > low && p.y < high && x < W.to && Math.abs(p.x) < 0.1;
  };
  const [pos, nor, uv, skinI, skinW]: number[][] = [[], [], [], [], []];
  const n = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!tri.some(covers)) continue;
    for (const v of tri) {
      level(v, p);
      // It stands off the skin, most of all over the nose
      const x = round(p);
      const off = 0.011 - 0.007 * smooth(0.045, 0.075, Math.abs(x)) + 0.008 * Math.max(0, 1 - Math.abs(p.x) / 0.035) * (p.y > 0.085 ? 1 : 0);
      n.fromBufferAttribute(normal, v);
      pos.push(position.getX(v) + n.x * off, position.getY(v) + n.y * off, position.getZ(v) + n.z * off + 0.003 * (1 - smooth(0.045, 0.075, Math.abs(x))));
      uv.push((x - W.from) / (W.to - W.from), (p.y - H.from) / (H.to - H.from));
      // Stiff cloth, smoother than the face below it
      n.set(p.x * 9, (p.y - 0.085) * 3, 1).normalize();
      nor.push(n.x, n.y, n.z);
      if (skinIndex) {
        for (let c = 0; c < 4; c++) {
          skinI.push(skinIndex.getComponent(v, c));
          skinW.push(skinWeight.getComponent(v, c));
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (skinIndex) {
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinI, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
  }
  g.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i));
  return g;
}

/** The cloth, its folds and the loops to the ears; clear all round it. */
export function maskPicture(): THREE.Texture {
  return canvasTexture(512, 384, (g) => {
    const X = (m: number) => ((m - W.from) / (W.to - W.from)) * 512;
    const Y = (m: number) => 384 - ((m - H.from) / (H.to - H.from)) * 384;
    g.fillStyle = 'rgba(255,255,255,0.004)';
    g.fillRect(0, 0, 512, 384);
    g.strokeStyle = g.fillStyle = '#fff';
    g.lineWidth = 7;
    for (const q of [-1, 1]) {
      g.beginPath();
      g.moveTo(X(q * 0.06), Y(0.118));
      g.lineTo(X(q * 0.1), Y(0.135));
      g.moveTo(X(q * 0.055), Y(0.062));
      g.lineTo(X(q * 0.1), Y(0.098));
      g.stroke();
    }
    g.beginPath();
    g.moveTo(X(-0.066), Y(0.118));
    g.quadraticCurveTo(X(-0.03), Y(0.128), X(0), Y(0.147));
    g.quadraticCurveTo(X(0.03), Y(0.128), X(0.066), Y(0.118));
    g.lineTo(X(0.06), Y(0.062));
    g.quadraticCurveTo(X(0.03), Y(0.03), X(0), Y(0.028));
    g.quadraticCurveTo(X(-0.03), Y(0.03), X(-0.06), Y(0.062));
    g.closePath();
    g.fill();
    g.clip();
    g.strokeStyle = 'rgba(70,90,100,0.35)';
    g.lineWidth = 4;
    for (const h of [0.066, 0.082, 0.098]) {
      g.beginPath();
      g.moveTo(X(-0.07), Y(h + 0.004));
      g.quadraticCurveTo(X(0), Y(h - 0.006), X(0.07), Y(h + 0.004));
      g.stroke();
    }
  });
}
