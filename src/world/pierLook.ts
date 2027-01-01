// SPDX-License-Identifier: GPL-3.0-or-later
//
// How the metro's piers look: plain warm-grey cast concrete with a ring where each lift of the
// shutter ended, and on the main line a round yellow plate with the pier's number.
import * as THREE from 'three';
import { GeoBatch, at, canvasTexture, seededRandom } from './geoKit';
import { PIER_RUN_M, dustAt, pierStain, reachAt } from './rainStains';

/** The concrete's mean colour. The daylight in the game is bluish, so this is warmer than it looks there. */
export const PIER_COLOR = 0xb4a28c;

const COLUMN_R = 0.95;
/** Height of one pour. */
const LIFT_M = 3;
/** One tile of the texture: once round a column, and two lifts high. */
const TILE_M = 6;

/** From the deck's underside to where the column comes out of its crosshead. */
const HEAD_M = 1.6;

const PLATE_R = 0.32;
const PLATE_UP_M = 2;

export function makePierTexture(): THREE.CanvasTexture {
  const S = 512;
  const tex = canvasTexture(S, S, (ctx) => {
    const rand = seededRandom(564);
    const lift = (S * LIFT_M) / TILE_M;
    // No two pours come out quite the same
    ['#bba892', '#b09e89'].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, i * lift, S, lift);
    });
    /** Soft blotch, drawn again past the edges so that the tile has no seam. */
    const blotch = (x: number, y: number, rx: number, ry: number, rgb: string, a: number) => {
      for (const dx of [-S, 0, S]) {
        for (const dy of [-S, 0, S]) {
          ctx.save();
          ctx.translate(x + dx, y + dy);
          ctx.scale(rx, ry);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
          g.addColorStop(0, `rgba(${rgb},${a})`);
          g.addColorStop(1, `rgba(${rgb},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
        }
      }
    };
    for (let i = 0; i < 46; i++) {
      blotch(rand() * S, rand() * S, 24 + rand() * 70, 18 + rand() * 60, rand() < 0.5 ? '92,86,72' : '206,198,176', 0.14 + rand() * 0.18);
    }
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(104,100,90,0.13)' : 'rgba(222,217,203,0.13)';
      ctx.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
    }
    for (const y of [0, lift]) {
      // Water runs down from the joint
      for (let i = 0; i < 16; i++) {
        const len = 20 + rand() * 90;
        const g = ctx.createLinearGradient(0, y, 0, y + len);
        g.addColorStop(0, 'rgba(74,69,58,0.26)');
        g.addColorStop(1, 'rgba(92,88,78,0)');
        ctx.fillStyle = g;
        ctx.fillRect(rand() * S, y, 2 + rand() * 7, len);
      }
      ctx.fillStyle = 'rgba(84,80,70,0.55)';
      ctx.fillRect(0, y, S, 3);
      ctx.fillStyle = 'rgba(226,221,207,0.35)';
      ctx.fillRect(0, y + 3, S, 2);
    }
  }, true);
  // Texture coordinates of the piers are in metres
  tex.repeat.set(1 / TILE_M, 1 / TILE_M);
  return tex;
}

/** Round column `h` metres tall on `foot`, its joints counted from `below` metres above its lower end. */
export function addPierColumn(b: GeoBatch, column: THREE.BufferGeometry, foot: THREE.Matrix4, h: number, below = 0): void {
  const { position, uv } = column.attributes;
  const turns = column.userData.turns ??= Array.from({ length: uv.count }, (_, i) => uv.getX(i));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, turns[i] * TILE_M, position.getY(i) * h - below);
  const from = b.count('pier');
  b.add('pier', column, foot.clone().multiply(new THREE.Matrix4().makeScale(1, h, 1)));
  // Each column has its own streaks; they run there and back, so that they meet behind it
  const own = (foot.elements[12] * 7.3 + foot.elements[14] * 3.1) % 970;
  b.stain('pier', from, (_, __, i) => {
    const up = position.getY(i) * h;
    return [own + Math.abs(turns[i] - 0.5) * TILE_M, reachAt(HEAD_M + h - up, PIER_RUN_M), dustAt(up - below)];
  });
}

/** Any other part of a pier that `draw` adds: water comes from `topY`, dust from `groundY`. */
export function addPierPart(b: GeoBatch, topY: number, groundY: number, draw: () => void): void {
  const from = b.count('pier');
  draw();
  b.stain('pier', from, (p, n) => pierStain(p, n, topY, groundY));
}

// The plate's texture: the yellow disc with its P on the left, the ten digits on the right
const CELL = { w: 51.2, h: 128 };

export function makePlateTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 256, (ctx) => {
    ctx.fillStyle = '#f39a1c';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#1b1a17';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 40px Arial, sans-serif';
    ctx.fillText('P', 64, 36);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#1b1a17';
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = 'bold 84px Arial, sans-serif';
    for (let d = 0; d < 10; d++) ctx.fillText(String(d), (d + 0.5) * CELL.w, 128 + CELL.h / 2);
  });
}

export interface PlateKit {
  /** Plates on both sides of a column that face along the road. */
  add: (b: GeoBatch, foot: THREE.Matrix4, number: number) => void;
  dispose: () => void;
}

export function plateKit(): PlateKit {
  const disc = new THREE.CircleGeometry(PLATE_R, 24);
  const discUv = disc.attributes.uv;
  for (let i = 0; i < discUv.count; i++) discUv.setXY(i, (discUv.getX(i) * 128) / 512, 0.5 + discUv.getY(i) / 2);
  const digits = Array.from({ length: 10 }, (_, d) => {
    const g = new THREE.PlaneGeometry(1, 1);
    const { uv } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((d + uv.getX(i)) * CELL.w) / 512, uv.getY(i) / 2);
    return g;
  });
  return {
    add: (b, foot, number) => {
      const text = String(number);
      const w = Math.min(0.13, 0.42 / text.length);
      for (const yaw of [0, Math.PI]) {
        const face = foot.clone().multiply(at(0, PLATE_UP_M, 0, 0, yaw));
        b.add('plate', disc, face.clone().multiply(at(0, 0, COLUMN_R + 0.02)));
        [...text].forEach((d, i) => {
          const m = face.clone().multiply(at((i - (text.length - 1) / 2) * w, -0.07, COLUMN_R + 0.03));
          b.add('plate', digits[Number(d)], m.multiply(new THREE.Matrix4().makeScale(w, w * 2.2, 1)));
        });
      }
    },
    dispose: () => [disc, ...digits].forEach((g) => g.dispose()),
  };
}
