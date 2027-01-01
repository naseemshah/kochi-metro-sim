// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';

/** Deterministic PRNG so PBR maps are identical across reloads. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Heights are read back to work out the slopes, which takes far longer from the graphics chip's memory. */
const HEIGHTS: CanvasRenderingContext2DSettings = { willReadFrequently: true };

/**
 * Generates a tileable tangent-space normal map from a scalar height canvas (Sobel kernel).
 * Zero external files needed — pure GPU-ready PBR surface relief!
 */
export function heightCanvasToNormalMap(
  heightCanvas: HTMLCanvasElement,
  strength = 2.2
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d', HEIGHTS)!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const img = oCtx.createImageData(w, h);
  const dst = img.data;

  for (let y = 0; y < h; y++) {
    // The rows above and below, and the columns to either side, run on over the edges
    const row = y * w;
    const up = ((y + h - 1) % h) * w;
    const down = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const left = (x + w - 1) % w;
      const right = (x + 1) % w;
      const tl = src[(up + left) * 4];
      const tr = src[(up + right) * 4];
      const bl = src[(down + left) * 4];
      const br = src[(down + right) * 4];

      const dx = ((tr + 2 * src[(row + right) * 4] + br - (tl + 2 * src[(row + left) * 4] + bl)) * strength) / 255;
      const dy = ((bl + 2 * src[(down + x) * 4] + br - (tl + 2 * src[(up + x) * 4] + tr)) * strength) / 255;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + 1);

      const idx = (row + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  oCtx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export interface PbrMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
  dispose: () => void;
}

function finalizeLinearTex(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function finalizeSrgbTex(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = finalizeLinearTex(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Paired PBR precast concrete texture set (albedo + normal + roughness)
 * with formwork seams, aggregate micro-pitting, and faint weathering streaks.
 */
export function makeConcretePbrSet(size = 256): PbrMapSet {
  const cAlb = document.createElement('canvas');
  const cH = document.createElement('canvas');
  const cR = document.createElement('canvas');
  cAlb.width = cH.width = cR.width = size;
  cAlb.height = cH.height = cR.height = size;
  const a = cAlb.getContext('2d')!;
  const h = cH.getContext('2d', HEIGHTS)!;
  const r = cR.getContext('2d')!;

  a.fillStyle = '#c8cdcb';
  a.fillRect(0, 0, size, size);
  h.fillStyle = '#808080';
  h.fillRect(0, 0, size, size);
  r.fillStyle = '#d4d4d4';
  r.fillRect(0, 0, size, size);

  const rand = mulberry32(4109);
  for (let i = 0; i < 1900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const sz = 1.5 + rand() * 5;
    const v = 165 + Math.floor(rand() * 52);
    a.fillStyle = `rgba(${v},${v + 2},${v + 1},0.35)`;
    a.fillRect(x, y, sz, sz * (1 + rand()));
    const hv = 95 + Math.floor(rand() * 75);
    h.fillStyle = `rgb(${hv},${hv},${hv})`;
    h.fillRect(x, y, sz, sz);
    const rv = 185 + Math.floor(rand() * 62);
    r.fillStyle = `rgb(${rv},${rv},${rv})`;
    r.fillRect(x, y, sz * 1.4, sz * 1.4);
  }
  // Rain weathering drips & formwork seams
  for (let x = 0; x < size; x += 64) {
    a.fillStyle = 'rgba(65, 76, 72, 0.22)';
    a.fillRect(x, 0, 2, size);
    h.fillStyle = '#404040';
    h.fillRect(x, 0, 2, size);
    r.fillStyle = '#a0a0a0';
    r.fillRect(x, 0, 3, size);
  }
  for (let y = 0; y < size; y += 64) {
    a.fillStyle = 'rgba(55, 65, 70, 0.26)';
    a.fillRect(0, y, size, 2);
    h.fillStyle = '#383838';
    h.fillRect(0, y, size, 2);
  }
  for (let i = 0; i < 36; i++) {
    const sx = rand() * size;
    const sy = rand() * size * 0.4;
    const len = 35 + rand() * 90;
    const grad = a.createLinearGradient(sx, sy, sx, sy + len);
    grad.addColorStop(0, 'rgba(62, 74, 65, 0.16)');
    grad.addColorStop(1, 'rgba(62, 74, 65, 0)');
    a.fillStyle = grad;
    a.fillRect(sx, sy, 2 + rand() * 4, len);
  }

  const map = finalizeSrgbTex(cAlb);
  const normalMap = heightCanvasToNormalMap(cH, 2.1);
  const roughnessMap = finalizeLinearTex(cR);
  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Paired PBR asphalt road texture set with crushed basalt aggregate normal map,
 * smooth polished tire tracks, edge curbs, double yellow center divider & white lane dashes.
 */
export function makeAsphaltPbrSet(size = 256): PbrMapSet {
  const cAlb = document.createElement('canvas');
  const cH = document.createElement('canvas');
  const cR = document.createElement('canvas');
  cAlb.width = cH.width = cR.width = size;
  cAlb.height = cH.height = cR.height = size;
  const a = cAlb.getContext('2d')!;
  const h = cH.getContext('2d', HEIGHTS)!;
  const r = cR.getContext('2d')!;

  a.fillStyle = '#2d333a';
  a.fillRect(0, 0, size, size);
  h.fillStyle = '#787878';
  h.fillRect(0, 0, size, size);
  r.fillStyle = '#d8d8d8';
  r.fillRect(0, 0, size, size);

  const rand = mulberry32(8088);
  // Basalt stone aggregate grain
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 34 + Math.floor(rand() * 34);
    a.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    a.fillRect(x, y, 1.5, 2.2);
    const hv = 80 + Math.floor(rand() * 96);
    h.fillStyle = `rgb(${hv},${hv},${hv})`;
    h.fillRect(x, y, 1.5, 1.5);
  }
  // Smooth polished tire tracks + subtle moisture puddle patches (looks stunning in Monsoon!)
  for (const tx of [size * 0.16, size * 0.34, size * 0.66, size * 0.84]) {
    r.fillStyle = 'rgba(130, 130, 130, 0.48)';
    r.fillRect(tx - 11, 0, 22, size);
    a.fillStyle = 'rgba(18, 22, 26, 0.18)';
    a.fillRect(tx - 11, 0, 22, size);
  }
  // Concrete curbs
  a.fillStyle = '#9aa1a6';
  a.fillRect(0, 0, 10, size);
  a.fillRect(size - 10, 0, 10, size);
  h.fillStyle = '#e0e0e0';
  h.fillRect(0, 0, 10, size);
  h.fillRect(size - 10, 0, 10, size);

  // Double amber median + crisp white lane dashes
  a.fillStyle = '#eab308';
  a.fillRect(size * 0.476, 0, 4, size);
  a.fillRect(size * 0.508, 0, 4, size);
  r.fillStyle = '#9a9a9a';
  r.fillRect(size * 0.476, 0, 12, size);

  a.fillStyle = '#e2e8f0';
  for (let y = 0; y < size; y += 64) {
    a.fillRect(size * 0.24, y, 4, 34);
    a.fillRect(size * 0.74, y, 4, 34);
  }

  const map = finalizeSrgbTex(cAlb);
  map.wrapS = THREE.ClampToEdgeWrapping;
  const normalMap = heightCanvasToNormalMap(cH, 2.4);
  normalMap.wrapS = THREE.ClampToEdgeWrapping;
  const roughnessMap = finalizeLinearTex(cR);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Paired PBR Kerala building facade set:
 * - 'glass': Commercial ACP + reflective curtain-wall glass (glossy windows, matte mullions!)
 * - 'stucco': Residential painted plaster with concrete chajja sunshades & recessed windows
 * - 'terracotta': Warm Kerala heritage ochre/terracotta plaster facade
 * - 'apartment': Mid-rise balcony slab concrete facade
 * Includes paired SPARSE night emissive map so windows light up naturally (never fake solid glow!).
 */
export function makeBuildingFacadePbrSet(
  style: 'glass' | 'stucco' | 'terracotta' | 'apartment',
  seedOffset = 0
): PbrMapSet {
  const size = 256;
  const cAlb = document.createElement('canvas');
  const cH = document.createElement('canvas');
  const cR = document.createElement('canvas');
  const cE = document.createElement('canvas');
  cAlb.width = cH.width = cR.width = cE.width = size;
  cAlb.height = cH.height = cR.height = cE.height = size;
  const a = cAlb.getContext('2d')!;
  const h = cH.getContext('2d', HEIGHTS)!;
  const r = cR.getContext('2d')!;
  const e = cE.getContext('2d')!;

  const rand = mulberry32(9001 + seedOffset * 131);

  const baseBg =
    style === 'glass'
      ? '#6e8794'
      : style === 'terracotta'
        ? '#d9c4ad'
        : style === 'apartment'
          ? '#d8dde0'
          : '#e8e2d5';

  a.fillStyle = baseBg;
  a.fillRect(0, 0, size, size);
  h.fillStyle = '#909090';
  h.fillRect(0, 0, size, size);
  r.fillStyle = style === 'glass' ? '#929292' : '#e0e0e0';
  r.fillRect(0, 0, size, size);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, size, size);

  // Subtle plaster grain
  for (let i = 0; i < 850; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const al = 0.04 + rand() * 0.06;
    a.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${al})` : `rgba(40,45,50,${al})`;
    a.fillRect(x, y, 3, 3);
  }

  const rowH = style === 'glass' ? 32 : 36;
  const colW = style === 'glass' ? 32 : style === 'apartment' ? 42 : 36;

  for (let y = 0; y < size; y += rowH) {
    // Horizontal floor slab / balcony ledge casting real shadow!
    a.fillStyle = style === 'glass' ? '#364652' : 'rgba(90, 96, 102, 0.34)';
    a.fillRect(0, y, size, style === 'apartment' ? 5 : 3);
    h.fillStyle = '#d4d4d4';
    h.fillRect(0, y, size, 4);

    for (let x = 0; x < size; x += colW) {
      const padX = style === 'glass' ? 2 : 7;
      const padY = style === 'glass' ? 4 : 9;
      const ww = colW - padX * 2;
      const wh = rowH - padY - 6;

      // Chajja (concrete rain sunshade hood above Kerala windows!)
      if (style !== 'glass') {
        a.fillStyle = 'rgba(245, 245, 245, 0.65)';
        a.fillRect(x + padX - 2, y + padY - 3, ww + 4, 3);
        a.fillStyle = 'rgba(20, 26, 32, 0.28)';
        a.fillRect(x + padX, y + padY, ww, 3);
        h.fillStyle = '#f0f0f0';
        h.fillRect(x + padX - 2, y + padY - 3, ww + 4, 4);
      }

      // Recessed window glass
      const litRoll = rand();
      const glassTone =
        style === 'glass'
          ? litRoll > 0.5
            ? '#24475a'
            : '#1c3a4c'
          : litRoll > 0.78
            ? '#334e5c'
            : '#1a2c36';
      a.fillStyle = glassTone;
      a.fillRect(x + padX, y + padY, ww, wh);
      // Lower normal & MUCH lower roughness on glass panes so sky IBL gleams realistically!
      h.fillStyle = '#282828';
      h.fillRect(x + padX, y + padY, ww, wh);
      r.fillStyle = '#222222';
      r.fillRect(x + padX, y + padY, ww, wh);

      // Subtle window mullion bar
      if (ww >= 18) {
        a.fillStyle = 'rgba(210, 220, 226, 0.45)';
        a.fillRect(x + padX + Math.floor(ww / 2), y + padY, 1.5, wh);
      }

      // Balcony railing bar for Kerala apartments
      if (style === 'apartment') {
        a.fillStyle = '#475569';
        a.fillRect(x + padX - 1, y + padY + wh - 6, ww + 2, 2);
        h.fillStyle = '#e0e0e0';
        h.fillRect(x + padX - 1, y + padY + wh - 6, ww + 2, 2);
      }

      // Sparse realistic interior room lighting at night (~28% lit, mix of warm tungsten & cool LED!)
      if (litRoll > 0.72) {
        e.fillStyle = litRoll > 0.88 ? '#d6ecff' : '#ffd28a';
        e.fillRect(x + padX + 1, y + padY + 1, ww - 2, wh - 2);
      }
    }
  }

  const map = finalizeSrgbTex(cAlb);
  const normalMap = heightCanvasToNormalMap(cH, 2.3);
  const roughnessMap = finalizeLinearTex(cR);
  const emissiveMap = finalizeSrgbTex(cE);
  return {
    map,
    normalMap,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      emissiveMap.dispose();
    },
  };
}

/** Flat weathered Kerala concrete terrace roof (zero windows, realistic damp patches & gravel grain). */
export function makeTerraceRoofPbrSet(size = 128): PbrMapSet {
  const cAlb = document.createElement('canvas');
  const cH = document.createElement('canvas');
  const cR = document.createElement('canvas');
  cAlb.width = cH.width = cR.width = size;
  cAlb.height = cH.height = cR.height = size;
  const a = cAlb.getContext('2d')!;
  const h = cH.getContext('2d', HEIGHTS)!;
  const r = cR.getContext('2d')!;
  a.fillStyle = '#b9bdb8';
  a.fillRect(0, 0, size, size);
  h.fillStyle = '#808080';
  h.fillRect(0, 0, size, size);
  r.fillStyle = '#dfdfdf';
  r.fillRect(0, 0, size, size);

  const rand = mulberry32(3131);
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 135 + Math.floor(rand() * 58);
    a.fillStyle = `rgba(${v},${v + 2},${v - 2},0.34)`;
    a.fillRect(x, y, 2 + rand() * 8, 2 + rand() * 8);
    const hv = 100 + Math.floor(rand() * 55);
    h.fillStyle = `rgb(${hv},${hv},${hv})`;
    h.fillRect(x, y, 3, 3);
  }
  a.strokeStyle = 'rgba(72,78,74,0.22)';
  a.lineWidth = 1.5;
  for (let k = 0; k < size; k += 32) {
    a.beginPath();
    a.moveTo(k, 0);
    a.lineTo(k, size);
    a.moveTo(0, k);
    a.lineTo(size, k);
    a.stroke();
  }
  const map = finalizeSrgbTex(cAlb);
  const normalMap = heightCanvasToNormalMap(cH, 1.8);
  const roughnessMap = finalizeLinearTex(cR);
  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Iconic Kerala Mangalore terracotta clay-tile pitched roof PBR set! */
export function makeTileRoofPbrSet(size = 128): PbrMapSet {
  const cAlb = document.createElement('canvas');
  const cH = document.createElement('canvas');
  const cR = document.createElement('canvas');
  cAlb.width = cH.width = cR.width = size;
  cAlb.height = cH.height = cR.height = size;
  const a = cAlb.getContext('2d')!;
  const h = cH.getContext('2d', HEIGHTS)!;
  const r = cR.getContext('2d')!;

  const rand = mulberry32(7070);
  const tw = 16;
  const th = 22;
  for (let y = 0; y < size; y += th) {
    for (let x = 0; x < size; x += tw) {
      const shade = Math.floor(rand() * 26);
      a.fillStyle = `rgb(${156 + shade},${68 + Math.floor(shade * 0.55)},${42 + Math.floor(shade * 0.35)})`;
      a.fillRect(x, y, tw, th);
      // Curved overlap shadow
      a.fillStyle = 'rgba(42, 18, 12, 0.35)';
      a.fillRect(x, y + th - 4, tw, 4);
      const hg = h.createLinearGradient(x, y, x + tw, y);
      hg.addColorStop(0, '#383838');
      hg.addColorStop(0.5, '#e8e8e8');
      hg.addColorStop(1, '#383838');
      h.fillStyle = hg;
      h.fillRect(x, y, tw, th - 2);
      h.fillStyle = '#202020';
      h.fillRect(x, y + th - 2, tw, 2);
      r.fillStyle = `rgb(${190 + shade},${190 + shade},${190 + shade})`;
      r.fillRect(x, y, tw, th);
    }
  }
  const map = finalizeSrgbTex(cAlb);
  const normalMap = heightCanvasToNormalMap(cH, 2.8);
  const roughnessMap = finalizeLinearTex(cR);
  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Tileable animated water ripple normal map for Periyar River, canals & Vembanad backwaters. */
export function makeWaterNormalMap(size = 256): THREE.CanvasTexture {
  const cH = document.createElement('canvas');
  cH.width = cH.height = size;
  const ctx = cH.getContext('2d', HEIGHTS)!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const hVal =
        0.5 +
        0.22 * Math.sin(u * 3 + Math.sin(v * 2) * 0.7) +
        0.16 * Math.sin(v * 5 - u * 2) +
        0.12 * Math.sin((u + v) * 8) +
        0.08 * Math.cos((u * 11 - v * 9));
      const b = Math.max(0, Math.min(255, Math.round(hVal * 255)));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return heightCanvasToNormalMap(cH, 1.9);
}

/**
 * Generates a realistic PMREM sky/ground environment map so glass windows, rails,
 * clearcoat car bodies, stainless steel, and wet monsoon asphalt reflect authentic light!
 * One generator draws them all: a new one would compile its shaders again and hold up that frame.
 * Each picture is freed when the next is drawn.
 */
export interface EnvMapper {
  draw: (topHex: string, horizonHex: string, groundHex: string, sunHex: string, sunDir: THREE.Vector3) => THREE.Texture;
  dispose: () => void;
}

export function createEnvMapper(renderer: THREE.WebGLRenderer): EnvMapper {
  const pmrem = new THREE.PMREMGenerator(renderer);

  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(20, 24, 14);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: new THREE.Color() },
      uHor: { value: new THREE.Color() },
      uGnd: { value: new THREE.Color() },
      uSun: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3() },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uTop, uHor, uGnd, uSun, uSunDir;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col = y >= 0.0
          ? mix(uHor, uTop, pow(clamp(y, 0.0, 1.0), 0.65))
          : mix(uHor * 0.72, uGnd, pow(clamp(-y, 0.0, 1.0), 0.55));
        float s = max(dot(normalize(vDir), uSunDir), 0.0);
        col += uSun * pow(s, 36.0) * 1.6;
        gl_FragColor = vec4(col, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
  });
  const sphere = new THREE.Mesh(geo, mat);
  envScene.add(sphere);

  let shown: THREE.WebGLRenderTarget | null = null;
  return {
    draw(topHex, horizonHex, groundHex, sunHex, sunDir) {
      const u = mat.uniforms;
      u.uTop.value.set(topHex);
      u.uHor.value.set(horizonHex);
      u.uGnd.value.set(groundHex);
      u.uSun.value.set(sunHex);
      u.uSunDir.value.copy(sunDir).normalize();
      const next = pmrem.fromScene(envScene, 0.04);
      shown?.dispose();
      shown = next;
      return next.texture;
    },
    dispose() {
      shown?.dispose();
      geo.dispose();
      mat.dispose();
      pmrem.dispose();
    },
  };
}
