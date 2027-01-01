// SPDX-License-Identifier: GPL-3.0-or-later
//
// Dirt on the metal, paint and signs along the line. It is painted once into the pictures that the
// materials show anyway, so there is nothing to work out while the game runs. The concrete has its own,
// see rainStains.ts.
import * as THREE from 'three';
import { canvasTexture, seededRandom } from './geoKit';

/** Road dust, brake dust and soot. */
const DUST = '122,110,92';
const BRAKE = '96,80,66';
const SOOT = '62,61,58';

export interface GrimeOptions {
  seed: number;
  /** 1 is a light coat, seen from close by; signs get less, so that they can be read. */
  amount?: number;
  /** The part of the picture to dirty, in pixels; all of it if not given. */
  area?: readonly [x: number, y: number, w: number, h: number];
  /** The picture repeats, so the dirt has to meet at its edges. */
  tiled?: boolean;
  /** Which way water runs in the picture: down it, across it from both edges, or not at all. */
  runs?: 'down' | 'across' | 'none';
}

/** Soft round patch, drawn again past the edges of a picture that repeats. */
export function blotch(
  ctx: CanvasRenderingContext2D, w: number, h: number, x: number, y: number, rx: number, ry: number, rgb: string, a: number, tiled = true
): void {
  for (const dx of tiled ? [-w, 0, w] : [0]) {
    for (const dy of tiled ? [-h, 0, h] : [0]) {
      const [cx, cy] = [x + dx, y + dy];
      if (cx + rx < 0 || cx - rx > w || cy + ry < 0 || cy - ry > h) continue;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx, ry);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(${rgb},${a})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
  }
}

/** Paints a little dust, soot and rain marks over what is already in the picture. */
export function paintGrime(ctx: CanvasRenderingContext2D, { seed, amount = 1, area, tiled = false, runs = 'down' }: GrimeOptions): void {
  const [x0, y0, w, h] = area ?? [0, 0, ctx.canvas.width, ctx.canvas.height];
  const rand = seededRandom(seed);
  const size = Math.min(w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  ctx.translate(x0, y0);

  ctx.fillStyle = `rgba(${DUST},${0.05 * amount})`;
  ctx.fillRect(0, 0, w, h);
  const patches = Math.round(5 + (7 * Math.max(w, h)) / size);
  for (let i = 0; i < patches; i++) {
    const r = size * (0.06 + rand() * 0.2);
    blotch(ctx, w, h, rand() * w, rand() * h, r * (0.7 + rand()), r, [DUST, BRAKE, SOOT][i % 3], (0.03 + rand() * 0.06) * amount, tiled);
  }
  // Spatter
  for (let i = 0; i < 250; i++) {
    ctx.fillStyle = `rgba(${i % 2 ? SOOT : BRAKE},${(0.04 + rand() * 0.08) * amount})`;
    const d = size * (0.002 + rand() * 0.005);
    ctx.fillRect(rand() * w, rand() * h, d, d);
  }

  if (runs !== 'none') {
    const down = runs === 'down';
    const [along, across] = down ? [h, w] : [w, h];
    const streaks = Math.round(9 + (6 * across) / size);
    for (let i = 0; i < streaks; i++) {
      const at = rand() * across;
      const wide = size * (0.004 + rand() * rand() * 0.018);
      const long = along * (0.12 + rand() * 0.5);
      // Where a picture repeats there is no top edge for them all to start from
      const from = tiled && down ? rand() * along : 0;
      const back = !down && i % 2 === 1;
      for (const shift of tiled && down ? [0, -along] : [0]) {
        const [a, z] = back ? [along, along - long] : [from + shift, from + shift + long];
        const g = down ? ctx.createLinearGradient(0, a, 0, z) : ctx.createLinearGradient(a, 0, z, 0);
        const alpha = (0.04 + rand() * 0.08) * amount;
        g.addColorStop(0, `rgba(${SOOT},${alpha})`);
        g.addColorStop(1, `rgba(${SOOT},0)`);
        ctx.fillStyle = g;
        if (down) ctx.fillRect(at, a, wide, long);
        else ctx.fillRect(Math.min(a, z), at, long, wide);
      }
    }
  }
  // Dust settles along the foot of a plate that does not repeat
  if (!tiled && runs === 'down') {
    const g = ctx.createLinearGradient(0, h, 0, h * 0.72);
    g.addColorStop(0, `rgba(${DUST},${0.1 * amount})`);
    g.addColorStop(1, `rgba(${DUST},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
  }
  ctx.restore();
}

/** Plain paint of one colour, with its dirt. */
export const dirtyPaint = (color: string, seed: number, size = 256, amount = 1): THREE.CanvasTexture =>
  canvasTexture(size, size, (ctx) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    paintGrime(ctx, { seed, amount, tiled: true });
  }, true);

/**
 * Painted structural steel, on white. Rain runs off it, so unlike concrete it takes no stains: the coat is
 * only a little uneven, with a thin film of dust.
 */
export const paintedSteel = (): THREE.CanvasTexture =>
  canvasTexture(256, 256, (ctx) => {
    const rand = seededRandom(61);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 14; i++) {
      blotch(ctx, 256, 256, rand() * 256, rand() * 256, 30 + rand() * 60, 20 + rand() * 40, i % 2 ? DUST : '92,104,112', 0.03 + rand() * 0.04);
    }
    // A little rust where the coat has chipped
    for (let i = 0; i < 9; i++) {
      blotch(ctx, 256, 256, rand() * 256, rand() * 256, 2 + rand() * 5, 2 + rand() * 9, '138,98,58', 0.1 + rand() * 0.14);
    }
  }, true);

/** The plates that join a steel bridge's members, with their rows of bolts. One tile is 0.6 m. */
export const boltedSteel = (): THREE.CanvasTexture =>
  canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#f2f3f1';
    ctx.fillRect(0, 0, 256, 256);
    for (let x = 32; x < 256; x += 64) {
      for (let y = 32; y < 256; y += 64) {
        for (const [dx, dy, r, c] of [[2, 3, 13, 'rgba(50,56,60,0.55)'], [0, 0, 11, '#c9cdcb'], [-2, -3, 6, '#ffffff']] as const) {
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }, true);

let shared: THREE.CanvasTexture | null = null;
/**
 * Dirt alone, on white, for materials that had no picture: their own colour shows through it. All of them
 * share one picture in the graphics memory, each laid out with its own number of tiles for each unit of
 * the texture coordinates.
 */
export function grimeMap(across = 1, along = across): THREE.Texture {
  shared ??= dirtyPaint('#ffffff', 2017, 512, 1.7);
  const t = shared.clone();
  t.repeat.set(across, along);
  return t;
}

/** Length of roof that one tile of its picture covers. */
export const ROOF_TILE_M = 24;

let roof: THREE.CanvasTexture | null = null;
/**
 * The outside of a station's roof, from eave to eave and with its crown in the middle: sheets with a seam
 * every metre, faint streaks that grow towards the eaves, and a trace of moss where the water leaves it.
 */
export function roofGrimeMap(): THREE.CanvasTexture {
  roof ??= canvasTexture(512, 1024, (ctx) => {
    const [w, h] = [512, 1024];
    const rand = seededRandom(2018);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    paintGrime(ctx, { seed: 2019, amount: 0.7, tiled: true, runs: 'none' });
    for (let i = 0; i < 110; i++) {
      const side = i % 2 ? 1 : -1;
      // From anywhere on the slope down to the eave
      const from = w / 2 + side * (20 + rand() * 170);
      const to = w / 2 + (side * w) / 2;
      const g = ctx.createLinearGradient(from, 0, to, 0);
      const alpha = 0.02 + rand() * 0.05;
      g.addColorStop(0, `rgba(${SOOT},0)`);
      g.addColorStop(0.35, `rgba(${SOOT},${alpha})`);
      g.addColorStop(1, `rgba(${SOOT},${alpha * 1.2})`);
      ctx.fillStyle = g;
      ctx.fillRect(Math.min(from, to), rand() * h, Math.abs(to - from), 1 + rand() * rand() * 4);
    }
    for (const side of [0, w]) {
      const g = ctx.createLinearGradient(side, 0, side ? w - 80 : 80, 0);
      g.addColorStop(0, 'rgba(66,70,48,0.14)');
      g.addColorStop(1, 'rgba(66,70,48,0)');
      ctx.fillStyle = g;
      ctx.fillRect(side ? w - 80 : 0, 0, 80, h);
    }
    ctx.fillStyle = 'rgba(58,58,54,0.14)';
    for (let k = 0; k < ROOF_TILE_M; k++) ctx.fillRect(0, (k * h) / ROOF_TILE_M, w, 2);
  }, true);
  return roof;
}
