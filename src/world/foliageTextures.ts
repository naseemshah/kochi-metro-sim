// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * All foliage textures, drawn in code: one 1024x1024 atlas for leaves, fronds, bark and grass
 * blades, a tileable ground-cover detail map and a tileable noise map.
 */
import * as THREE from 'three';
import { seededRandom } from './vegRandom';

export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SIZE = 1024;

/** Pixel rectangles in the atlas (y runs down, and so does v, because the texture is not flipped). */
export const ATLAS = {
  rainTree: { x: 0, y: 0, w: 256, h: 256 },
  mango: { x: 256, y: 0, w: 256, h: 256 },
  jackfruit: { x: 512, y: 0, w: 256, h: 256 },
  gulmohar: { x: 768, y: 0, w: 256, h: 256 },
  gulmoharFlower: { x: 0, y: 256, w: 256, h: 256 },
  shrub: { x: 256, y: 256, w: 256, h: 256 },
  creeper: { x: 512, y: 256, w: 256, h: 256 },
  bark: { x: 768, y: 256, w: 128, h: 256 },
  solid: { x: 896, y: 256, w: 128, h: 256 },
  coconutFrond: { x: 0, y: 512, w: 512, h: 128 },
  arecaFrond: { x: 512, y: 512, w: 512, h: 128 },
  deadFrond: { x: 0, y: 640, w: 512, h: 128 },
  bananaLeaf: { x: 512, y: 640, w: 512, h: 128 },
  grass: { x: 0, y: 768, w: 1024, h: 256 },
} satisfies Record<string, AtlasRect>;

export type AtlasName = keyof typeof ATLAS;

/** Maps (u, v) in [0, 1] of an atlas cell to texture coordinates, inset to avoid bleeding. */
export function atlasUv(name: AtlasName, u: number, v: number): [number, number] {
  const r = ATLAS[name];
  const pad = 3;
  return [(r.x + pad + u * (r.w - 2 * pad)) / SIZE, (r.y + pad + v * (r.h - 2 * pad)) / SIZE];
}

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

const hsl = (h: number, s: number, l: number): string => `hsl(${h.toFixed(1)} ${s.toFixed(1)}% ${l.toFixed(1)}%)`;

/** One pointed leaf from (x, y) towards `angle`, with a lit half and a midrib. */
function leaf(ctx: Ctx, x: number, y: number, angle: number, len: number, wid: number, h: number, s: number, l: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = hsl(h, s, l);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.25, -wid, len * 0.7, -wid * 0.9, len, 0);
  ctx.bezierCurveTo(len * 0.7, wid * 0.9, len * 0.25, wid, 0, 0);
  ctx.fill();
  ctx.fillStyle = hsl(h - 4, s, l * 1.22);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.25, -wid, len * 0.7, -wid * 0.9, len, 0);
  ctx.fill();
  ctx.restore();
}

interface SprayStyle {
  leaves: number;
  len: number;
  aspect: number;
  hue: number;
  hueSpread: number;
  sat: number;
  light: number;
  /** Extra pull towards pointing down, as mango leaves hang. */
  droop: number;
}

/** A leafy cluster with a ragged outline: dark leaves at the back, light ones at the front. */
function drawSpray(ctx: Ctx, r: AtlasRect, rnd: Rng, st: SprayStyle): void {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const reach = r.w / 2 - st.len * 0.7 - 4;
  const lobes = 5 + Math.floor(rnd() * 3);
  const phase = rnd() * 6.28;
  const edge = (a: number): number => reach * (0.76 + 0.24 * Math.sin(a * lobes + phase) * Math.cos(a * 2 + phase * 0.6));
  ctx.strokeStyle = hsl(32, 26, 21);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * 6.28 + rnd() * 0.5;
    const e = edge(a);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(cx + Math.cos(a + 0.4) * e * 0.5, cy + Math.sin(a + 0.4) * e * 0.5, cx + Math.cos(a) * e, cy + Math.sin(a) * e);
    ctx.stroke();
  }
  for (let i = 0; i < st.leaves; i++) {
    const front = i / st.leaves;
    const a = rnd() * 6.28;
    const d = edge(a) * Math.sqrt(rnd()) * (1.03 - 0.2 * front);
    const dir = a + (rnd() - 0.5) * 1.9;
    const down = Math.PI / 2;
    const angle = dir + Math.atan2(Math.sin(down - dir), Math.cos(down - dir)) * st.droop * rnd();
    const len = st.len * (0.7 + rnd() * 0.6);
    leaf(
      ctx,
      cx + Math.cos(a) * d,
      cy + Math.sin(a) * d,
      angle,
      len,
      len * st.aspect,
      st.hue + (rnd() - 0.5) * st.hueSpread,
      st.sat * (0.85 + rnd() * 0.3),
      st.light * (0.55 + 0.6 * front + (rnd() - 0.5) * 0.28)
    );
  }
}

/** Feathery compound leaves (rain tree, gulmohar): sprigs carrying two rows of small leaflets. */
function drawFeathery(ctx: Ctx, r: AtlasRect, rnd: Rng, sprigs: number, len: number, hue: number, sat: number, light: number): void {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const reach = r.w / 2 - len * 0.62;
  for (let i = 0; i < sprigs; i++) {
    const front = i / sprigs;
    const a = rnd() * 6.28;
    const d = reach * Math.sqrt(rnd()) * (0.86 + 0.14 * Math.sin(a * 5 + 1));
    const angle = a + (rnd() - 0.5) * 1.8;
    const x0 = cx + Math.cos(a) * d;
    const y0 = cy + Math.sin(a) * d;
    const l = light * (0.55 + 0.6 * front + (rnd() - 0.5) * 0.25);
    const h = hue + (rnd() - 0.5) * 16;
    const n = 7;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const px = x0 + Math.cos(angle) * len * t * 0.8;
      const py = y0 + Math.sin(angle) * len * t * 0.8;
      const ll = len * 0.42 * Math.sin(0.5 + t * 2.3);
      leaf(ctx, px, py, angle + 1.05, ll, ll * 0.27, h, sat, l);
      leaf(ctx, px, py, angle - 1.05, ll, ll * 0.27, h, sat, l * 1.08);
    }
  }
}

/** Palm frond lying along +u, base at the left: a midrib with long separate leaflets. */
function drawFrond(ctx: Ctx, r: AtlasRect, rnd: Rng, pairs: number, hue: number, sat: number, light: number, gaps: number): void {
  const cy = r.y + r.h / 2;
  const half = r.h / 2 - 5;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const x = r.x + 10 + t * (r.w - 58);
    const reach = half * Math.min(1, 0.35 + t * 5) * (1 - 0.55 * t * t);
    for (const side of [-1, 1]) {
      if (rnd() < gaps) continue;
      const slant = 0.95 - t * 0.55 + (rnd() - 0.5) * 0.14;
      const len = (reach / Math.sin(slant)) * (0.88 + rnd() * 0.16);
      leaf(ctx, x, cy, side * slant, len, 4.6, hue + (rnd() - 0.5) * 10, sat, light * (0.72 + rnd() * 0.5));
    }
  }
  ctx.strokeStyle = hsl(hue - 22, sat * 0.8, light * 1.35);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(r.x + 4, cy);
  ctx.lineTo(r.x + r.w - 26, cy);
  ctx.stroke();
}

/** Four 256 px columns of blades rising from the bottom edge: lush, seeding, dry, broad weeds. */
function drawGrass(ctx: Ctx, r: AtlasRect, rnd: Rng): void {
  const base = r.y + r.h;
  const blade = (x: number, h: number, w: number, lean: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - w, base);
    ctx.quadraticCurveTo(x - w * 0.6 + lean * 0.25, base - h * 0.6, x + lean, base - h);
    ctx.quadraticCurveTo(x + w * 0.6 + lean * 0.3, base - h * 0.55, x + w, base);
    ctx.fill();
  };
  for (let col = 0; col < 4; col++) {
    const x0 = r.x + col * 256;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 3, r.y + 3, 250, r.h - 3);
    ctx.clip();
    const n = [92, 74, 84, 46][col];
    for (let i = 0; i < n; i++) {
      const front = i / n;
      const u = rnd();
      const x = x0 + 26 + u * 204;
      const hump = 0.62 + 0.38 * Math.sin(Math.PI * u);
      // Light and nearly neutral: the shader multiplies in the colour of the ground below.
      const l = 46 + 34 * front + (rnd() - 0.5) * 14;
      const lean = (u - 0.5) * 90 + (rnd() - 0.5) * 66;
      if (col === 0) blade(x, (90 + rnd() * 150) * hump, 4 + rnd() * 2.5, lean, hsl(74 + rnd() * 24, 20, l));
      if (col === 1) {
        const h = (120 + rnd() * 126) * hump;
        blade(x, h, 3 + rnd() * 1.6, lean * 0.7, hsl(66 + rnd() * 20, 20, l));
        if (i % 4 === 0) leaf(ctx, x + lean * 0.62, base - h * 0.86, -1.57 + lean * 0.004, 40, 6, 44, 30, 72);
      }
      if (col === 2) blade(x, (60 + rnd() * 140) * hump, 3 + rnd() * 2, lean * 1.25, hsl(44 + rnd() * 14, 34, l * 1.08));
      if (col === 3) {
        const h = (50 + rnd() * 150) * hump;
        blade(x, h, 2.4, lean * 0.6, hsl(84, 20, l * 0.8));
        for (let k = 0; k < 5; k++) {
          const t = 0.3 + (k / 5) * 0.7;
          leaf(ctx, x + lean * 0.6 * t * t, base - h * t, -1.57 + (k % 2 ? 1 : -1) * (0.7 + rnd() * 0.5), 26 + rnd() * 18, 8, 88 + rnd() * 16, 20, l);
        }
      }
    }
    ctx.restore();
  }
}

function drawAtlas(ctx: Ctx): void {
  const rnd = seededRandom(20261);
  ctx.lineCap = 'round';
  drawFeathery(ctx, ATLAS.rainTree, rnd, 330, 32, 92, 34, 27);
  drawSpray(ctx, ATLAS.mango, rnd, { leaves: 900, len: 27, aspect: 0.17, hue: 100, hueSpread: 26, sat: 34, light: 24, droop: 0.7 });
  drawSpray(ctx, ATLAS.jackfruit, rnd, { leaves: 900, len: 20, aspect: 0.32, hue: 106, hueSpread: 20, sat: 35, light: 21, droop: 0.2 });
  drawFeathery(ctx, ATLAS.gulmohar, rnd, 260, 38, 86, 38, 31);
  drawFeathery(ctx, ATLAS.gulmoharFlower, rnd, 200, 36, 88, 36, 29);
  const f = ATLAS.gulmoharFlower;
  for (let i = 0; i < 150; i++) {
    const a = rnd() * 6.28;
    const d = Math.sqrt(rnd()) * 100;
    const x = f.x + 128 + Math.cos(a) * d;
    const y = f.y + 128 + Math.sin(a) * d;
    for (let k = 0; k < 4; k++) leaf(ctx, x, y, rnd() * 6.28, 12, 4.5, 10 + rnd() * 14, 80, 42 + rnd() * 14);
  }
  drawSpray(ctx, ATLAS.shrub, rnd, { leaves: 620, len: 22, aspect: 0.32, hue: 92, hueSpread: 30, sat: 36, light: 27, droop: 0 });
  drawSpray(ctx, ATLAS.creeper, rnd, { leaves: 460, len: 27, aspect: 0.48, hue: 86, hueSpread: 26, sat: 38, light: 30, droop: 0.3 });

  const b = ATLAS.bark;
  ctx.fillStyle = hsl(30, 14, 36);
  ctx.fillRect(b.x, b.y, b.w, b.h);
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = hsl(24 + rnd() * 24, 8 + rnd() * 14, 20 + rnd() * 34);
    ctx.globalAlpha = 0.45;
    ctx.fillRect(b.x + rnd() * b.w, b.y + rnd() * b.h, 1 + rnd() * 3, 10 + rnd() * 44);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#b4b4b4';
  ctx.fillRect(ATLAS.solid.x, ATLAS.solid.y, ATLAS.solid.w, ATLAS.solid.h);

  drawFrond(ctx, ATLAS.coconutFrond, rnd, 74, 84, 34, 27, 0.02);
  drawFrond(ctx, ATLAS.arecaFrond, rnd, 52, 88, 36, 30, 0.02);
  drawFrond(ctx, ATLAS.deadFrond, rnd, 46, 34, 34, 38, 0.2);
  const bl = ATLAS.bananaLeaf;
  leaf(ctx, bl.x + 6, bl.y + 64, 0, 500, 74, 84, 48, 38);
  ctx.strokeStyle = hsl(74, 42, 58);
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(bl.x + 6, bl.y + 64);
  ctx.lineTo(bl.x + 490, bl.y + 64);
  ctx.stroke();
  // Wind-torn slits along the leaf edge.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    const x = bl.x + 60 + rnd() * 400;
    ctx.lineWidth = 2 + rnd() * 5;
    ctx.beginPath();
    ctx.moveTo(x, bl.y + 64 + side * (22 + rnd() * 14));
    ctx.lineTo(x + 18, bl.y + 64 + side * 64);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  drawGrass(ctx, ATLAS.grass, rnd);
}

interface Level {
  data: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

/** Alpha value above which `coverage` of the block's pixels lie. */
function alphaThreshold(level: Level, bx: number, by: number, block: number, coverage: number): number {
  const hist = new Uint32Array(256);
  for (let y = by; y < by + block; y++) {
    for (let x = bx; x < bx + block; x++) hist[level.data[(y * level.width + x) * 4 + 3]]++;
  }
  let left = coverage * block * block;
  for (let a = 255; a > 0; a--) {
    left -= hist[a];
    if (left <= 0) return a;
  }
  return 1;
}

/**
 * Mip chain for alpha-tested foliage. Plain averaging makes leaves dissolve in the distance and
 * drags the transparent background into their colour, so colour is averaged by alpha and every
 * 128 px block keeps the share of solid pixels it had at full size.
 */
export function buildFoliageMips(base: Uint8Array<ArrayBuffer>, size: number, levels: number, block = 128): Level[] {
  const out: Level[] = [{ data: base, width: size, height: size }];
  const blocks = size / block;
  const coverage: number[] = [];
  for (let by = 0; by < blocks; by++) {
    for (let bx = 0; bx < blocks; bx++) {
      let solid = 0;
      for (let y = by * block; y < (by + 1) * block; y++) {
        for (let x = bx * block; x < (bx + 1) * block; x++) if (base[(y * size + x) * 4 + 3] >= 128) solid++;
      }
      coverage.push(solid / (block * block));
    }
  }
  for (let l = 1; l < levels; l++) {
    const src = out[l - 1];
    const w = src.width >> 1;
    const data = new Uint8Array(w * w * 4);
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let k = 0; k < 4; k++) {
          const i = ((y * 2 + (k >> 1)) * src.width + x * 2 + (k & 1)) * 4;
          const sa = src.data[i + 3] + 0.01;
          r += src.data[i] * sa;
          g += src.data[i + 1] * sa;
          b += src.data[i + 2] * sa;
          a += sa;
        }
        const o = (y * w + x) * 4;
        data[o] = r / a;
        data[o + 1] = g / a;
        data[o + 2] = b / a;
        data[o + 3] = a / 4;
      }
    }
    out.push({ data, width: w, height: w });
  }
  // Alpha is rescaled only after the whole chain exists, so that errors do not build up.
  for (let l = 1; l < levels; l++) {
    const lev = out[l];
    const bs = block >> l;
    if (bs < 2) continue;
    for (let by = 0; by < blocks; by++) {
      for (let bx = 0; bx < blocks; bx++) {
        const cov = coverage[by * blocks + bx];
        if (cov <= 0 || cov >= 1) continue;
        const k = 128 / alphaThreshold(lev, bx * bs, by * bs, bs, cov);
        for (let y = by * bs; y < (by + 1) * bs; y++) {
          for (let x = bx * bs; x < (bx + 1) * bs; x++) {
            const i = (y * lev.width + x) * 4 + 3;
            lev.data[i] = Math.min(255, lev.data[i] * k);
          }
        }
      }
    }
  }
  return out;
}

/** Spreads leaf colour into the transparent pixels around it, so that edges do not turn dark. */
function bleedColour(px: Uint8Array<ArrayBuffer>, size: number, passes: number): void {
  const filled = new Uint8Array(size * size);
  let ring: number[] = [];
  for (let i = 0; i < filled.length; i++) if (px[i * 4 + 3] > 40) filled[i] = 1;
  for (let i = 0; i < filled.length; i++) if (filled[i]) ring.push(i);
  for (let p = 0; p < passes; p++) {
    const next: number[] = [];
    for (const i of ring) {
      const x = i % size;
      for (const j of [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size]) {
        if (j < 0 || j >= filled.length || filled[j]) continue;
        filled[j] = 1;
        px[j * 4] = px[i * 4];
        px[j * 4 + 1] = px[i * 4 + 1];
        px[j * 4 + 2] = px[i * 4 + 2];
        next.push(j);
      }
    }
    ring = next;
  }
}

function canvas2d(size: number): Ctx {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c.getContext('2d', { willReadFrequently: true })!;
}

export function makeFoliageAtlas(): THREE.DataTexture {
  const ctx = canvas2d(SIZE);
  drawAtlas(ctx);
  const px = new Uint8Array(ctx.getImageData(0, 0, SIZE, SIZE).data);
  bleedColour(px, SIZE, 5);
  const levels = buildFoliageMips(px, SIZE, 6);
  const tex = new THREE.DataTexture(px, SIZE, SIZE, THREE.RGBAFormat);
  tex.mipmaps = levels;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Tileable ground cover seen from above. R: grass strokes, G: soil and gravel grain. */
export function makeGroundDetailTexture(size = 512): THREE.CanvasTexture {
  const rnd = seededRandom(907);
  const ctx = canvas2d(size);
  const wrapped = (x: number, y: number, reach: number, draw: () => void): void => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -reach || x + ox > size + reach || y + oy < -reach || y + oy > size + reach) continue;
        ctx.setTransform(1, 0, 0, 1, x + ox, y + oy);
        draw();
      }
    }
  };
  ctx.fillStyle = 'rgb(96 128 0)';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 9000; i++) {
    const front = i / 9000;
    const tone = Math.round(70 + 110 * front + (rnd() - 0.5) * 70);
    const grain = Math.round(128 + (rnd() - 0.5) * 120);
    const a = rnd() * 6.28;
    const len = 5 + rnd() * 13;
    const bend = (rnd() - 0.5) * 7;
    ctx.strokeStyle = `rgb(${tone} ${grain} 0)`;
    ctx.lineWidth = 1 + rnd() * 1.3;
    wrapped(rnd() * size, rnd() * size, 22, () => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(Math.cos(a) * len * 0.5 + bend, Math.sin(a) * len * 0.5, Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    });
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Four independent channels of tileable fractal noise, stretched to use the full 0..1 range. */
export function makeNoiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let c = 0; c < 4; c++) {
    const rnd = seededRandom(4000 + c * 31);
    const sum = new Float32Array(size * size);
    for (let oct = 0, cells = 4, amp = 1; oct < 5; oct++, cells *= 2, amp *= 0.55) {
      const lattice = Float32Array.from({ length: cells * cells }, () => rnd());
      for (let y = 0; y < size; y++) {
        const gy = (y / size) * cells;
        const y0 = Math.floor(gy);
        const v = gy - y0;
        const sv = v * v * (3 - 2 * v);
        for (let x = 0; x < size; x++) {
          const gx = (x / size) * cells;
          const x0 = Math.floor(gx);
          const u = gx - x0;
          const su = u * u * (3 - 2 * u);
          const x1 = (x0 + 1) % cells;
          const r0 = y0 * cells;
          const r1 = ((y0 + 1) % cells) * cells;
          const top = lattice[r0 + x0] + (lattice[r0 + x1] - lattice[r0 + x0]) * su;
          const bot = lattice[r1 + x0] + (lattice[r1 + x1] - lattice[r1 + x0]) * su;
          sum[y * size + x] += amp * (top + (bot - top) * sv);
        }
      }
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of sum) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + c] = ((sum[i] - lo) / (hi - lo)) * 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
