// SPDX-License-Identifier: GPL-3.0-or-later
//
// Named places beside the Blue Line. Between Aluva and CUSAT: the FIT showroom, Asset Summit Suites,
// Lazza, Jio Centre, SCMS Cochin, Kalamassery railway station, the Apollo Tyres plant and Khafji
// Towers. In the city: Panampilly Nagar junction and avenue, and at Kadavanthra the GCDA office with
// its Samridhi canteen and the Rajiv Gandhi Indoor Stadium.
//
// Ground plans are OpenStreetMap outlines (ODbL), except the Apollo sheds, which are measured from an
// aerial view. Looks follow photographs, with heights, hidden sides and small print estimated. Signs
// are redrawn here to resemble the real ones; no logo file or picture is copied.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { board, windowWall } from './brandSites';
import { GeoBatch, at, frameAt } from './geoKit';
import type { MallSystem } from './malls';
import {
  SiteMaterials, edgesOf, facing, grow, panel, polyPath, roof, slab, walls, zonesFor,
  type Ctx, type Edge, type Pt, type Zone,
} from './siteKit';
import type { FixedPlant } from './vegPlacement';

// --- Ground plans -----------------------------------------------------------------------------------------

const FIT: Pt[] = [[-550.1, 2158.8], [-580.6, 2209.1], [-564.3, 2217.9], [-533.8, 2169.5]];
const SUMMIT: Pt[] = [[-2194.4, 4581.7], [-2178.6, 4610.1], [-2150.8, 4594.1], [-2167.0, 4566.3]];
const LAZZA: Pt[] = [
  [-2162.0, 4680.9], [-2182.6, 4709.2], [-2181.1, 4711.5], [-2190.9, 4724.3], [-2164.3, 4743.9], [-2145.0, 4709.0],
  [-2152.9, 4700.0], [-2146.9, 4690.9],
];
const JIO: Pt[] = [[-2272.1, 4690.3], [-2251.5, 4707.7], [-2234.9, 4690.9], [-2249.4, 4672.2]];
/** SCMS side blocks: one with solar panels on its roof, one with a red roof. */
const SCMS_SOLAR: Pt[] = [[-2341.2, 4706.8], [-2343.2, 4740.0], [-2313.0, 4744.4], [-2309.8, 4707.9]];
const SCMS_TECH: Pt[] = [[-2387.1, 4717.8], [-2401.1, 4743.8], [-2382.6, 4754.9], [-2364.2, 4724.0]];
/**
 * SCMS main building in its own frame, measured from an aerial view: `u` metres to the right of the
 * entrance as seen from the lawn, `f` metres in front of it.
 */
const SCMS_O: Pt = [-2430, 4784];
const scms = (u: number, f: number): Pt => [SCMS_O[0] - 0.608 * u + 0.794 * f, SCMS_O[1] - 0.794 * u - 0.608 * f];
interface Block { name: string; u: [number, number]; f: [number, number]; h: number }
const SCMS_BLOCKS: Block[] = [
  { name: 'entrance', u: [-7, 7], f: [-14, 0], h: 15.6 },
  { name: 'left wing', u: [-20, -7], f: [-24, -5], h: 11.4 },
  { name: 'left end', u: [-33, -20], f: [-21, -1], h: 10.2 },
  { name: 'right wing', u: [7, 25], f: [-24, -5], h: 11.4 },
  { name: 'right end', u: [25, 50], f: [-25, -9], h: 10.2 },
  { name: 'glass tower', u: [-8, 8], f: [-39, -24], h: 26.4 },
  { name: 'left tower', u: [-22, -8], f: [-38, -25], h: 22.8 },
  { name: 'right tower', u: [8, 30], f: [-40, -25], h: 22.8 },
];
const blockPoly = ({ u, f }: Block): Pt[] => [scms(u[0], f[0]), scms(u[1], f[0]), scms(u[1], f[1]), scms(u[0], f[1])];
/** Oval lawn before the entrance: middle and half axes in the same frame. */
const LAWN = { u: 2, f: 25, a: 26, b: 17 };
const oval = (a: number, b: number, n = 48): Pt[] =>
  Array.from({ length: n }, (_, i) => scms(LAWN.u + Math.cos((i / n) * 2 * Math.PI) * a, LAWN.f + Math.sin((i / n) * 2 * Math.PI) * b));
/** The mapped outline touches a track of the railway model, so it stands 6 m further from the metro. */
const KALAMASSERY: Pt[] = [[-2443.3, 5347.2], [-2410.2, 5299.3], [-2402.5, 5306.7], [-2436.0, 5354.3]];
const APOLLO_OFFICE: Pt[] = [[-2863.3, 5485.9], [-2851.6, 5496.8], [-2809.1, 5451.5], [-2820.8, 5440.6]];
const KHAFJI: Pt[] = [[-3433.9, 6959.9], [-3435.6, 6979.8], [-3415.4, 6979.8], [-3416.2, 6964.5]];
const HOUSING_BOARD: Pt[] = [[-6005.4, 16169.9], [-5977.1, 16164.9], [-5973.0, 16187.5], [-6001.4, 16192.5]];
const FRAME: Pt[] = [[-5954.9, 16091.5], [-5957.2, 16082.8], [-5954.7, 16078.7], [-5942.6, 16076.0], [-5939.9, 16088.1]];
const GCDA: Pt[] = [[-5614.0, 15905.7], [-5562.0, 15899.8], [-5560.1, 15917.4], [-5612.0, 15923.2]];
const GCDA_WING: Pt[] = [
  [-5627.8, 15891.4], [-5627.3, 15896.4], [-5629.3, 15896.5], [-5628.6, 15904.2], [-5615.4, 15902.9], [-5615.8, 15890.4],
];
const INDOOR_STADIUM: Pt[] = [
  [-5592.8, 15712.2], [-5600.0, 15713.8], [-5605.5, 15688.4], [-5642.4, 15696.4], [-5637.2, 15720.7], [-5645.1, 15722.4],
  [-5633.5, 15775.8], [-5625.5, 15774.1], [-5620.7, 15794.8], [-5583.6, 15786.7], [-5587.9, 15766.8], [-5581.3, 15765.3],
];
/** White block with dark strips and a fin, beside the Vyttila flyover; its name is not known. */
const FIN_BLOCK: Pt[] = [
  [-3450.4, 15778.5], [-3442.4, 15785.9], [-3435.7, 15797.9], [-3437.2, 15809.6], [-3460.1, 15810.9], [-3460.2, 15798.4],
];

/**
 * Apollo's sheds in their own frame: `v` metres along the metro towards Aluva from the south corner,
 * `w` metres away from it. One gable roof each, ridges running away from the metro.
 */
const APOLLO_O: Pt = [-2905, 5669];
const [AVX, AVZ] = [0.5608, -0.8279];
const apollo = (v: number, w: number): Pt => [APOLLO_O[0] + AVX * v - AVZ * w, APOLLO_O[1] + AVZ * v + AVX * w];
interface Shed { v: number; width: number; w0: number; w1: number; h: number; roof: number }
const PALE_ROOF = [0xd9dcdf, 0xcfd0dc, 0xe4e5e4, 0xc9ccd6];
const SHEDS: Shed[] = [
  { v: -44, width: 17, w0: 12, w1: 44, h: 7, roof: 0x3f78b5 },
  { v: -26, width: 17, w0: 12, w1: 44, h: 7, roof: 0x3f78b5 },
  ...Array.from({ length: 10 }, (_, i) => ({
    v: i * 22, width: 22, w0: i < 2 ? 2 : i < 7 ? -24 : 2, w1: i < 2 ? 84 : 92, h: 9.5, roof: i === 6 ? 0x5a6066 : PALE_ROOF[i % 4],
  })),
];
/** Boundary wall of the plant along the highway. */
export const PLANT_WALL = { from: 6442, to: 6792, r: -21.5 };
const shedPoly = (s: Shed): Pt[] => [apollo(s.v, s.w0), apollo(s.v + s.width, s.w0), apollo(s.v + s.width, s.w1), apollo(s.v, s.w1)];

/** Every building here, for the tests and for keeping other scenery off. */
export const BLUE_FOOTPRINTS: ReadonlyArray<readonly [string, readonly Pt[]]> = [
  ['FIT showroom', FIT], ['Asset Summit Suites', SUMMIT], ['Lazza', LAZZA], ['Jio Centre', JIO], 
  ['SCMS solar block', SCMS_SOLAR], ['SCMS School of Technology', SCMS_TECH],
  ...SCMS_BLOCKS.map((k) => [`SCMS Cochin, ${k.name}`, blockPoly(k)] as const),
  ['Kalamassery railway station', KALAMASSERY], ['Apollo Tyres office', APOLLO_OFFICE],
  ...SHEDS.map((s, i) => [`Apollo Tyres shed ${i}`, shedPoly(s)] as const),
  ['Khafji Towers', KHAFJI], ['Housing Board', HOUSING_BOARD], ['Unfinished frame', FRAME], ['GCDA', GCDA],
  ['GCDA wing', GCDA_WING], ['Rajiv Gandhi Indoor Stadium', INDOOR_STADIUM], ['Block at Vyttila', FIN_BLOCK],
];

/** A patch of ground beside the line, from chainage and metres to the right. */
const patch = (spline: TrackSpline, s0: number, s1: number, r0: number, r1: number): Pt[] => {
  const p = (s: number, r: number): Pt => {
    const q = spline.sampleAt(s);
    return [q.x + q.rx * r, q.z + q.rz * r];
  };
  return [p(s0, r0), p(s1, r0), p(s1, r1), p(s0, r1)];
};

/** Middle of the avenue's planted strip, from SA Road southwards. */
const AVENUE: Pt[] = [[-5972.4, 16084.5], [-5960.1, 16140.2], [-5955.6, 16160.7], [-5950.3, 16189.1], [-5933.4, 16298]];
const MEDIAN_HALF = 1.0;

export function blueZones(spline: TrackSpline): Zone[] {
  const out = zonesFor(BLUE_FOOTPRINTS.map(([, p]) => p));
  // Open ground in front of the buildings: the plant's yard, the college lawn, GCDA's garden
  // the plant's in short pieces, since the line curves past it
  const plant = Array.from({ length: 18 }, (_, i) => patch(spline, 6440 + i * 20, 6460 + i * 20, -19, -52));
  for (const poly of [...plant, patch(spline, 5568, 5618, 28, 52), patch(spline, 20236, 20294, -26, -32)]) {
    out.push(...zonesFor([poly]));
  }
  out.push(...zonesFor([oval(LAWN.a + 7, LAWN.b + 7, 24)]));
  const avenue = polyPath(AVENUE);
  for (let s = 0; s <= avenue.length; s += 8) {
    const p = avenue.sampleAt(s);
    out.push({ x: p.x, z: p.z, r: 10 });
  }
  return out;
}

/** Trees that belong to these places: rain trees over the avenue, palms at GCDA, trees at the plant. */
export function blueTrees(spline: TrackSpline): FixedPlant[] {
  const out: FixedPlant[] = [];
  const avenue = polyPath(AVENUE);
  for (let s = 22, i = 0; s < avenue.length; s += 23, i++) {
    const p = avenue.sampleAt(s);
    out.push({ kind: 'rainTree', x: p.x, z: p.z, scale: [0.92, 0.8, 1][i % 3], stretch: 1.1 });
  }
  const beside = (kind: FixedPlant['kind'], s: number, r: number, scale: number, stretch?: number) => {
    const p = spline.sampleAt(s);
    out.push({ kind, x: p.x + p.rx * r, z: p.z + p.rz * r, scale, stretch });
  };
  for (const [s, r] of [[20229, -27], [20233, -37], [20238, -26], [20246, -27], [20254, -26.5]]) beside('areca', s, r, 1.9, 1.15);
  for (let i = 0; i < 14; i++) {
    const s = 6452 + i * 24;
    if (Math.abs(s - 6500) < 26 || Math.abs(s - 6562) < 14) continue;
    beside(i % 3 ? 'mango' : 'rainTree', s, -29 - (i % 2) * 6, i % 3 ? 0.95 : 0.8);
  }
  for (const [s, r] of [[5562, 34], [5626, 42]]) beside('mango', s, r, 0.9);
  // Palms before the wings of SCMS, and small ones on its lawn
  for (const [u, f, scale] of [[-25, 4.5, 0.8], [-14, 1.5, 0.75], [14, 1.5, 0.85], [24, 0, 0.8], [35, -3, 0.85]]) {
    const [x, z] = scms(u, f);
    out.push({ kind: 'coconut', x, z, scale });
  }
  for (const [u, f] of [[-12, 20], [2, 34], [15, 22]]) {
    const [x, z] = scms(u, f);
    out.push({ kind: 'areca', x, z, scale: 0.7 });
  }
  return out;
}

// --- Signs ------------------------------------------------------------------------------------------------

/** One line of text that fills the picture. */
const line = (text: string, font: string, color: string, y = 0.78) => (ctx: Ctx): void => {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, ctx.canvas.width / 2, ctx.canvas.height * y, ctx.canvas.width - 12);
};

/** Board with a large first line and smaller ones below. */
const sheet = (bg: string, rows: ReadonlyArray<readonly [text: string, y: number, font: string, color: string]>, edge?: string) => (ctx: Ctx): void => {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  if (edge) {
    ctx.fillStyle = edge;
    ctx.fillRect(0, h * 0.9, w, h * 0.1);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [text, y, font, color] of rows) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(text, w / 2, h * y, w - 40);
  }
};

const SANS = 'Arial, sans-serif';
const MALAYALAM = '"Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';

const apolloSign = (ctx: Ctx): void => {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#5b2a86';
  ctx.font = `italic 900 150px ${SANS}`;
  ctx.fillText('apollo', 14, 150, 500);
  ctx.font = `800 84px ${SANS}`;
  ctx.fillText('TYRES', 540, 148, 330);
  ctx.fillStyle = '#e2231a';
  ctx.fillRect(14, 178, 860, 9);
};

const lazzaSign = (ctx: Ctx): void => {
  ctx.fillStyle = '#e4245c';
  ctx.beginPath();
  ctx.ellipse(256, 96, 246, 86, 0, 0, 7);
  ctx.fill();
  line('Lazza', 'italic 900 124px Georgia, "Times New Roman", serif', '#ffffff', 0.7)(ctx);
};

const jioSign = (ctx: Ctx): void => {
  ctx.fillStyle = '#1b3f9c';
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, 7);
  ctx.fill();
  line('Jio', `900 118px "Arial Rounded MT Bold", ${SANS}`, '#ffffff', 0.66)(ctx);
};

export interface BlueSites extends MallSystem {
  update: (elapsedSec: number) => void;
}

/** Red, amber and green times of the junction's two phases, in seconds. */
const GREEN_S = 14;
const AMBER_S = 3;

export function buildBlueSites(spline: TrackSpline): BlueSites {
  const site = new SiteMaterials();
  const { tex, std, lit, letters, glass } = site;
  const wall = (color: string, cols: number, seed: number, o: Parameters<typeof windowWall>[4] = {}) =>
    lit(
      std({ map: tex(256, 256, windowWall(color, cols, false, seed, o), true), emissiveMap: tex(256, 256, windowWall(color, cols, true, seed, o), true), roughness: 0.8 }),
      0, 0.2, 0.7
    );
  const sign = (w: number, h: number, draw: (c: Ctx) => void, night = 0.9) => {
    const map = tex(w, h, draw);
    return lit(std({ map, emissiveMap: map, roughness: 0.55 }), 0.04, 0.25, night);
  };
  const bulb = (on: number) => std({ color: new THREE.Color(on).multiplyScalar(0.2), emissive: on, emissiveIntensity: 0 });
  const mats = Object.assign(site.mats, {
    paint: std({ vertexColors: true, roughness: 0.78 }),
    drive: std({ color: 0x6d6c68, roughness: 0.95 }),
    grass: std({ color: 0x5f8a35, roughness: 1 }),
    sheetRoof: std({ vertexColors: true, roughness: 0.5, metalness: 0.25 }),
    roofing: std({ color: 0x8f8e88, roughness: 0.95 }),
    shop: glass('#3b3f42', '#76695a', 5, 1, 7),
    shopLit: lit(std({ color: 0xf6efdc, roughness: 0.6 }), 0.05, 0.4, 1, 0xffe8b8),
    lamp: lit(std({ color: 0xf6f3e6, roughness: 0.4 }), 0, 0.5, 3, 0xfff0cc),
    // Aluva to CUSAT
    fit: sign(512, 160, sheet('#f3f4f2', [['FIT', 0.36, `900 92px ${SANS}`, '#0f4f8c'], ['FURNITURE SHOWROOM', 0.76, `700 38px ${SANS}`, '#30363b']])),
    summitGlass: glass('#2f6f9e', '#c8d3da', 6, 4, 61),
    summitWall: wall('#eceae4', 4, 62, { w: 0.42, h: 0.5, rows: 4, frame: '#d8d4ca', pane: '#41525e' }),
    summit: letters(1024, 160, line('ASSET SUMMIT SUITES', `800 92px ${SANS}`, '#8a5a24'), 1.5),
    lazza: letters(512, 192, lazzaSign, 1.3),
    lazzaWall: wall('#eef0ee', 5, 63, { w: 0.6, h: 0.44, rows: 1, frame: '#cfd4d4' }),
    ribs: std({ map: tex(64, 8, (c) => {
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? '#2f3337' : '#3d4247';
        c.fillRect(i * 8, 0, 8, 8);
      }
    }, true), roughness: 0.55, metalness: 0.3 }),
    brick: wall('#7a4a36', 4, 64, { w: 0.56, h: 0.6, rows: 5, frame: '#f2f1ec', pane: '#3d4e58' }),
    jio: letters(256, 256, jioSign, 1.4),
    jioName: letters(640, 112, line('JIO CENTRE', `800 92px ${SANS}`, '#f4f6f8', 0.84), 1.2),
    greenShop: sign(1024, 128, sheet('#128043', [['MOBILES  ·  FIBRE  ·  RECHARGE', 0.52, `800 70px ${SANS}`, '#ffffff']])),
    college: wall('#f3f2ee', 4, 65, { w: 0.44, h: 0.46, rows: 2, frame: '#ffffff', pane: '#38434b' }),
    collegeLow: wall('#cf5a33', 3, 66, { w: 0.34, h: 0.5, rows: 1, frame: '#f6efe8', pane: '#38434b' }),
    collegeGlass: glass('#22343f', '#30424c', 6, 5, 69),
    solar: std({ map: tex(128, 128, (c) => {
      c.fillStyle = '#23303f';
      c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#8c99a5';
      c.lineWidth = 3;
      for (let i = 0; i <= 128; i += 32) c.strokeRect(-4, i, 136, 32);
      for (let i = 0; i <= 128; i += 64) c.strokeRect(i, -4, 64, 136);
    }, true), roughness: 0.35, metalness: 0.3 }),
    scms: letters(1024, 168, line('SCMS COCHIN', `800 140px Georgia, "Times New Roman", serif`, '#c22a22', 0.84), 1.2),
    scmsTop: sign(512, 192, sheet('#f7f6f2', [['SCMS', 0.54, `900 150px Georgia, "Times New Roman", serif`, '#c22a22']]), 0.9),
    scmsGate: sign(1024, 256, sheet('#f7f6f2', [['SCMS COCHIN', 0.4, `900 118px Georgia, "Times New Roman", serif`, '#c22a22'], ['PRATHAP NAGAR, MUTTOM', 0.74, `700 48px ${SANS}`, '#30363b']], '#cf5a33')),
    station: wall('#e8d9ab', 4, 66, { w: 0.42, h: 0.56, rows: 1, frame: '#8a3b2c', pane: '#3b4247' }),
    stationName: sign(1024, 288, sheet('#f4c915', [['കളമശ്ശേരി', 0.24, `800 74px ${MALAYALAM}`, '#111111'], ['कलमश्शेरी', 0.52, '800 70px "Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif', '#111111'], ['KALAMASSERY', 0.8, `900 80px ${SANS}`, '#111111']]), 0.6),
    apollo: letters(888, 200, apolloSign, 1.2),
    apolloGate: sign(1024, 224, (c) => {
      c.fillStyle = '#f6f5f8';
      c.fillRect(0, 0, 1024, 224);
      c.save();
      c.translate(68, -14);
      apolloSign(c);
      c.restore();
      c.fillStyle = '#30343a';
      c.font = `700 30px ${SANS}`;
      c.fillText('KALAMASSERY PLANT', 82, 212);
    }),
    office: wall('#f0f0f2', 4, 67, { w: 0.7, h: 0.46, rows: 2, frame: '#d8d8de' }),
    sheetWall: std({ map: tex(64, 8, (c) => {
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? '#c5cace' : '#d7dbde';
        c.fillRect(i * 8, 0, 8, 8);
      }
    }, true), roughness: 0.6, metalness: 0.2 }),
    tealGlass: glass('#5d97a3', '#eef1ef', 7, 1, 68),
    khafji: letters(900, 128, line('KHAFJI TOWERS', `800 104px ${SANS}`, '#1c2b38', 0.84), 1.1),
    khafjiShops: sign(2048, 128, (c) => {
      const shops = [['BAKERY & CAFE', '#c8262f'], ['OPTICALS', '#1a6f9e'], ['MEDICALS', '#15803d'], ['TEXTILES', '#b43a7f'], ['MOBILES', '#d97706']] as const;
      shops.forEach(([t, bg], i) => {
        c.fillStyle = bg;
        c.fillRect(i * 410, 0, 406, 128);
        c.fillStyle = '#ffffff';
        c.font = `800 52px ${SANS}`;
        c.textAlign = 'center';
        c.fillText(t, i * 410 + 203, 82, 380);
      });
    }),
    hoarding: std({ color: 0x33383c, roughness: 0.8 }),
    // Panampilly Nagar
    grey: wall('#a9adac', 5, 71, { w: 0.5, h: 0.42, frame: '#c4c8c6', hood: '#d4d6d2' }),
    housing: letters(1536, 112, line('KERALA STATE HOUSING BOARD', `800 92px ${SANS}`, '#17365e', 0.82), 0.8),
    nagar: sign(1024, 256, sheet('#0d4f94', [['പനമ്പിള്ളി നഗർ', 0.3, `800 84px ${MALAYALAM}`, '#ffffff'], ['PANAMPILLY NAGAR', 0.7, `800 88px ${SANS}`, '#ffffff']]), 0.7),
    small: sign(128, 96, board('P. NAGAR', '#1257a3', '#f3f7fb', `800 26px ${SANS}`), 0.3),
    zebra: std({ color: 0xe8e6df, roughness: 0.85 }),
    // Kadavanthra
    gcdaWall: wall('#f0f1ec', 3, 81, { w: 0.94, h: 0.44, rows: 5, frame: '#ffffff', pane: '#46555c' }),
    gcda: letters(2048, 88, line('GREATER COCHIN DEVELOPMENT AUTHORITY', `800 74px ${SANS}`, '#0e8f8d', 0.8), 1.4),
    samridhi: sign(1024, 224, (c) => {
      sheet('#1c7a3e', [['SAMRIDHI', 0.4, `900 118px ${SANS}`, '#ffffff'], ['KADAVANTHRA  ·  GCDA CANTEEN', 0.78, `700 40px ${SANS}`, '#fdf3c8']], '#f08a1d')(c);
      c.font = `800 50px ${MALAYALAM}`;
      c.textAlign = 'left';
      c.fillStyle = '#fdf3c8';
      c.fillText('സമൃദ്ധി', 40, 92, 170);
    }, 1.2),
    menu: sign(256, 384, sheet('#fbf6e4', [['സമൃദ്ധി', 0.14, `800 48px ${MALAYALAM}`, '#1c7a3e'], ['MEALS', 0.36, `800 44px ${SANS}`, '#c2410c'], ['DOSA', 0.52, `700 36px ${SANS}`, '#40352a'], ['PUTTU', 0.66, `700 36px ${SANS}`, '#40352a'], ['CHAYA', 0.8, `700 36px ${SANS}`, '#40352a']], '#f08a1d'), 0.8),
    arena: wall('#d9d4c6', 5, 82, { w: 0.5, h: 0.3, rows: 2, frame: '#c3bdac' }),
    arenaName: letters(1536, 120, line('RAJIV GANDHI INDOOR STADIUM', `800 96px ${SANS}`, '#0f5f8a', 0.82), 0.9),
    // Vyttila
    strips: wall('#f1f2f0', 5, 91, { w: 0.34, h: 0.98, rows: 1, frame: '#e1e4e4', pane: '#232a31' }),
  });
  // Two sets of traffic lights: the main road's, then the avenue's
  const lights = [0, 1].map((k) => ({ red: bulb(0xff2a1c), amber: bulb(0xffb01c), green: bulb(0x22e07a), k }));
  for (const l of lights) Object.assign(mats, { [`red${l.k}`]: l.red, [`amber${l.k}`]: l.amber, [`green${l.k}`]: l.green });

  const FLAT = ['summit', 'lazza', 'jio', 'jioName', 'scms', 'apollo', 'khafji', 'housing', 'gcda', 'arenaName', 'zebra', 'lamp', 'drive', 'grass'];
  const groups: THREE.Group[] = [];
  const finish = (b: GeoBatch, name: string): void => {
    const g = b.build(mats as Record<string, THREE.Material>, FLAT);
    g.name = name;
    groups.push(g);
  };
  const eye = (s: number): [number, number] => {
    const p = spline.sampleAt(s);
    return [p.x, p.z];
  };
  const on = (e: Edge, x: number, y: number, z: number): THREE.Matrix4 => e.m.clone().multiply(at(x, y, z));
  const paint = (b: GeoBatch, w: number, h: number, d: number, m: THREE.Matrix4, c: number) => b.box('paint', w, h, d, m, c);
  const quad = new THREE.PlaneGeometry(1, 1);
  /** Board on two posts, printed on both sides. */
  const roadBoard = (b: GeoBatch, key: string, m: THREE.Matrix4, w: number, h: number, up: number) => {
    for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) paint(b, 0.16, up + h, 0.16, m.clone().multiply(at(x, (up + h) / 2, 0)), 0x6c757a);
    for (const yaw of [0, Math.PI]) b.add(key, quad, m.clone().multiply(at(0, up + h / 2, 0, 0, yaw)).multiply(at(0, 0, 0.1)).scale(new THREE.Vector3(w, h, 1)));
  };
  /** Letters on a wall as large as fit, the picture's proportions kept. */
  const name = (b: GeoBatch, key: string, e: Edge, x: number, y: number, w: number, ratio: number, out = 0.12) => panel(b, key, e, x, y, w, w / ratio, out);

  // ---------------------------------------------------------------- FIT showroom, Pulinchodu
  {
    const b = new GeoBatch();
    walls(b, 'shop', FIT, 0.2, 3.4, [10, 3.2]);
    for (const e of edgesOf(FIT)) {
      paint(b, e.len + 1.6, 2.2, 0.3, on(e, 0, 4.4, 0.7), 0x2c63a8);
      const n = Math.max(2, Math.round(e.len / 6));
      for (let k = 0; k <= n; k++) paint(b, 0.5, 3.6, 0.5, on(e, -e.len / 2 + (e.len * k) / n, 1.8, 0.35), 0xb5653a);
    }
    roof(b, 'roofing', grow(FIT, 0.7), 5.3);
    const front = facing(edgesOf(FIT), ...eye(2450), 20);
    panel(b, 'fit', front, 0, 5.2, 9, 2.8, 0.9);
    paint(b, 9.2, 2.9, 0.2, on(front, 0, 6.6, 0.76), 0x7a8387);
    finish(b, 'fit-showroom');
  }

  // ---------------------------------------------------------------- Asset Summit Suites
  {
    const b = new GeoBatch();
    const H = 50;
    walls(b, 'shop', SUMMIT, 0.2, 4.2, [11, 4]);
    walls(b, 'summitGlass', SUMMIT, 4.2, 12.4, [16, 8.2]);
    slab(b, 'paint', grow(SUMMIT, 0.4), 12.4, 13.2);
    const tower = grow(SUMMIT, -4.2);
    walls(b, 'summitWall', tower, 13.2, H, [13, 12.3]);
    slab(b, 'paint', grow(tower, 0.5), H, H + 1);
    roof(b, 'roofing', tower, H + 1.03);
    // Beige and brown strips up the tower
    for (const e of edgesOf(tower)) {
      for (const [x, w, c] of [[-0.36, 2.2, 0xcdb48c], [-0.12, 1.0, 0x7c5236], [0.16, 2.2, 0xcdb48c], [0.38, 1.0, 0x7c5236]] as const) {
        paint(b, w, H - 13.4, 0.5, on(e, x * e.len, (H + 13.2) / 2, 0.16), c);
      }
    }
    paint(b, 9, 4, 8, at(-2172.6, H + 3, 4588.1, 0, 0.5), 0xe2ded4);
    const E = edgesOf(SUMMIT);
    const T = edgesOf(tower);
    const near = facing(E, ...eye(5390));
    name(b, 'summit', near, 0, 9.2, 18, 6.4, 0.2);
    for (const s of [5300, 5480]) {
      const e = facing(T, ...eye(s));
      paint(b, 16.6, 3, 0.2, on(e, 0, H - 3.1, 0.44), 0xf3f1ea);
      name(b, 'summit', e, 0, H - 4.4, 16, 6.4, 0.58);
    }
    finish(b, 'asset-summit-suites');
  }

  // ---------------------------------------------------------------- Lazza ice cream
  {
    const b = new GeoBatch();
    walls(b, 'lazzaWall', LAZZA, 0, 4.2, [15, 4.2]);
    walls(b, 'ribs', grow(LAZZA, 0.3), 4.2, 9.4, [3, 3]);
    roof(b, 'ribs', grow(LAZZA, 0.3), 9.4);
    roof(b, 'paint', grow(LAZZA, 0.3), 4.2, false);
    const front = facing(edgesOf(LAZZA), ...eye(5474), 20);
    name(b, 'lazza', front, -4, 5.4, 7.4, 2.67, 0.42);
    finish(b, 'lazza');
  }

  // ---------------------------------------------------------------- Jio Centre
  {
    const b = new GeoBatch();
    const H = 18;
    walls(b, 'shop', JIO, 0.2, 3.8, [10, 3.6]);
    walls(b, 'brick', JIO, 3.8, H, [12, 14.2]);
    slab(b, 'paint', grow(JIO, 0.4), H, H + 0.9);
    roof(b, 'roofing', JIO, H + 0.93);
    const E = edgesOf(JIO);
    for (const s of [5440, 5515, 5590]) {
      const e = facing(E, ...eye(s));
      panel(b, 'greenShop', e, 0, 3.7, 12, 1.5, 0.35);
      paint(b, 4.4, 4.4, 0.12, on(e, -e.len / 2 + 3.4, H - 3.4, 0.1), 0x7a4a36);
      panel(b, 'jio', e, -e.len / 2 + 3.4, H - 5.3, 3.8, 3.8, 0.24);
      name(b, 'jioName', e, 2, H - 4.4, 9, 5.71, 0.16);
    }
    finish(b, 'jio-centre');
  }

  // ---------------------------------------------------------------- SCMS Cochin
  {
    const b = new GeoBatch();
    const [RED, ORANGE, WHITE] = [0xc4513a, 0xcf5a33, 0xf3f2ee];
    const LOW = 4.2;
    /** Hipped roof with eaves over a four-cornered block. */
    const hip = (poly: readonly Pt[], y: number, rise: number): void => {
      let c = grow(poly, 0.9);
      const l = (i: number) => Math.hypot(c[(i + 1) % 4][0] - c[i][0], c[(i + 1) % 4][1] - c[i][1]);
      if (l(0) < l(1)) c = [c[1], c[2], c[3], c[0]];
      const inset = Math.min(0.5, l(1) / 2 / l(0));
      const mid = (p: Pt, q: Pt, k: number): Pt => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
      const [m0, m1] = [mid(c[0], c[3], 0.5), mid(c[1], c[2], 0.5)];
      const [r0, r1] = [mid(m0, m1, inset), mid(m1, m0, inset)];
      const low = ([x, z]: Pt) => new THREE.Vector3(x, y, z);
      const high = ([x, z]: Pt) => new THREE.Vector3(x, y + rise, z);
      const tris = [
        [low(c[0]), low(c[1]), high(r1)], [low(c[0]), high(r1), high(r0)], [low(c[1]), low(c[2]), high(r1)],
        [low(c[2]), low(c[3]), high(r0)], [low(c[2]), high(r0), high(r1)], [low(c[3]), low(c[0]), high(r0)],
      ];
      const pts = tris.flatMap(([p, q, r]) => {
        const up = q.clone().sub(p).cross(r.clone().sub(p)).y;
        return Math.abs(up) < 1e-6 ? [] : up > 0 ? [p, q, r] : [p, r, q];
      });
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      g.computeVertexNormals();
      b.add('paint', g, new THREE.Matrix4(), RED);
      g.dispose();
      slab(b, 'paint', c, y - 0.3, y);
    };
    const rises: Record<string, number> = { entrance: 3.6, 'left wing': 3.2, 'left end': 3.4, 'right wing': 3.4, 'glass tower': 3.2, 'left tower': 2.8, 'right tower': 2.8 };
    for (const k of SCMS_BLOCKS) {
      const poly = blockPoly(k);
      const tower = k.name.includes('tower');
      if (k.name === 'entrance') {
        walls(b, 'college', poly, 11.4, k.h - 0.3, [9, 7.2]);
      } else if (tower) {
        walls(b, 'college', poly, 0, 12, [12, 7.2]);
        for (const e of edgesOf(poly)) panel(b, 'collegeLow', e, 0, 12, e.len, 3.6, 0, [10, 3.6]);
        walls(b, 'college', poly, 15.6, k.h - 0.3, [12, 7.2]);
      } else {
        walls(b, 'collegeLow', poly, 0, LOW, [11, LOW]);
        walls(b, 'college', poly, LOW, k.h - 0.3, [11, 7.2]);
      }
      if (rises[k.name]) hip(poly, k.h, rises[k.name]);
      else {
        slab(b, 'paint', grow(poly, 0.3), k.h - 0.3, k.h + 0.6);
        roof(b, 'roofing', poly, k.h + 0.63);
      }
    }
    // Everything on the fronts is placed in the building's frame: x to the right, z towards the lawn
    const yaw = Math.atan2(0.794, -0.608);
    const put = (u: number, y: number, f: number) => {
      const [x, z] = scms(u, f);
      return at(x, y, z, 0, yaw);
    };
    const face = (key: string, u: number, y: number, f: number, w: number, h: number) => b.add(key, quad, put(u, y, f).scale(new THREE.Vector3(w, h, 1)));
    // Entrance: white columns, a glass wall set back, and the name on the beam over them
    for (const [u0, u1] of [[-7, -4.6], [4.6, 7]]) paint(b, u1 - u0, 11.4, 13, put((u0 + u1) / 2, 5.7, -7.2), WHITE);
    for (const u of [-2.6, 2.6]) paint(b, 0.9, 9, 0.9, put(u, 4.5, -0.7), WHITE);
    paint(b, 14, 2.5, 13.6, put(0, 10.2, -7), WHITE);
    face('collegeGlass', 0, 4.5, -4, 9.2, 9);
    face('scms', 0, 10.1, 0.06, 10.4, 1.7);
    paint(b, 14, 0.3, 4, put(0, 0.15, 1.6), 0xb9b5aa);
    // Dark glass in an orange frame up the middle tower
    for (const u of [-7, 7]) paint(b, 2.4, 8, 0.7, put(u, 15.6, -23.8), ORANGE);
    paint(b, 16.4, 1.5, 0.7, put(0, 19, -23.8), ORANGE);
    face('collegeGlass', 0, 15.2, -23.7, 11.6, 6.8);
    face('collegeGlass', 0, 22.6, -23.8, 9, 5.8);
    // Balconies beside it
    for (const u of [-9.8, 9.8]) for (const y of [12.6, 16.2, 19.8]) {
      paint(b, 2.8, 2.5, 0.2, put(u, y + 1.4, -24.95), 0x4a5054);
      paint(b, 3, 0.9, 0.12, put(u, y + 0.5, -24.2), 0xd9dad6);
      paint(b, 3, 0.16, 1, put(u, y, -24.6), WHITE);
    }
    // Name on a frame over the left tower
    for (const u of [-15.2, -10.8]) paint(b, 0.16, 3.4, 0.16, put(u, 25.9, -27), 0x5b6469);
    paint(b, 5.6, 2.2, 0.14, put(-13, 27, -26.9), 0xc22a22);
    face('scmsTop', -13, 27, -26.8, 5.3, 1.95);

    // Drive round the oval lawn, white kerb stones, and parked cars
    const flat = (key: string, poly: readonly Pt[], y: number) => roof(b, key, poly, y);
    flat('drive', oval(LAWN.a + 7, LAWN.b + 6.4), 0.09);
    flat('grass', oval(LAWN.a, LAWN.b), 0.14);
    oval(LAWN.a, LAWN.b, 72).forEach(([x, z], i) => i % 2 && paint(b, 0.7, 0.3, 0.7, at(x, 0.2, z), 0xeeece4));
    const CARS = [0xf1f1ee, 0xe9eae8, 0x3b4046, 0xb9bdc0, 0x9c2b26, 0xf1f1ee, 0x2d4a74, 0xcfd2d3];
    const n = 34;
    for (let i = 0; i < n; i++) {
      if (i % 6 === 5) continue;
      const a = (i / n) * 2 * Math.PI;
      const [u, f] = [LAWN.u + Math.cos(a) * (LAWN.a + 4.6), LAWN.f + Math.sin(a) * (LAWN.b + 4.4)];
      const [x, z] = scms(u, f);
      const m = at(x, 0, z, 0, yaw + Math.atan2(Math.cos(a) * (LAWN.b + 4.4), Math.sin(a) * (LAWN.a + 4.6)) + 0.5);
      const c = CARS[(i * 5) % CARS.length];
      paint(b, 1.7, 0.65, 4, m.clone().multiply(at(0, 0.68, 0)), c);
      paint(b, 1.5, 0.55, 2.1, m.clone().multiply(at(0, 1.26, -0.1)), 0x232a30);
      paint(b, 1.4, 0.06, 1.8, m.clone().multiply(at(0, 1.56, -0.1)), c);
      paint(b, 1.74, 0.3, 3, m.clone().multiply(at(0, 0.3, 0)), 0x17191b);
    }

    // Side blocks
    for (const poly of [SCMS_SOLAR, SCMS_TECH]) {
      walls(b, 'collegeLow', poly, 0, LOW, [11, LOW]);
      walls(b, 'college', poly, LOW, 11.1, [11, 7.2]);
    }
    slab(b, 'paint', grow(SCMS_SOLAR, 0.4), 11.1, 11.9);
    roof(b, 'solar', SCMS_SOLAR, 11.95);
    hip(SCMS_TECH, 11.4, 3.6);
    roadBoard(b, 'scmsGate', frameAt(spline, 5628, 21, -spline.sampleAt(5628).y, 0.5), 7.2, 1.8, 2.6);
    finish(b, 'scms-cochin');
  }

  // ---------------------------------------------------------------- Kalamassery railway station
  {
    const b = new GeoBatch();
    const H = 5;
    walls(b, 'station', KALAMASSERY, 0, H, [15, H]);
    slab(b, 'paint', grow(KALAMASSERY, 1.2), H, H + 0.3);
    // Hipped blue-grey roof over the length of it
    const [p, q] = [KALAMASSERY[0], KALAMASSERY[1]];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const cx = KALAMASSERY.reduce((a, c) => a + c[0], 0) / 4;
    const cz = KALAMASSERY.reduce((a, c) => a + c[1], 0) / 4;
    const M = at(cx, H + 0.3, cz, 0, Math.atan2(q[0] - p[0], q[1] - p[1]));
    for (const side of [1, -1]) b.box('sheetRoof', 6.7, 0.16, len + 2, M.clone().multiply(at(side * 3.05, 1.2, 0, 0, 0, -side * 0.38)), 0x7d93a3);
    paint(b, 0.12, 2.3, len, M.clone().multiply(at(0, 1.15, 0)), 0xe8d9ab);
    const E = edgesOf(KALAMASSERY);
    // One name board towards the metro, one towards the platforms behind
    for (const e of E.filter((f) => f.len > 20)) {
      paint(b, 9.2, 2.8, 0.2, on(e, 0, H + 1.9, 1.35), 0x2f2f2c);
      panel(b, 'stationName', e, 0, H + 0.6, 9, 2.53, 1.48);
    }
    finish(b, 'kalamassery-railway-station');
  }

  // ---------------------------------------------------------------- Apollo Tyres, Kalamassery
  {
    const b = new GeoBatch();
    for (const s of SHEDS) {
      const poly = shedPoly(s);
      walls(b, 'sheetWall', poly, 0, s.h, [3, 3]);
      const [cv, cw] = [s.v + s.width / 2, (s.w0 + s.w1) / 2];
      const [x, z] = apollo(cv, cw);
      const L = s.w1 - s.w0;
      // Local X along the metro, local Z away from it
      const M = at(x, s.h, z, 0, Math.atan2(-AVZ, AVX));
      const rise = s.width * 0.17;
      const half = s.width / 2;
      const slope = Math.atan2(rise, half);
      for (const side of [1, -1]) {
        b.box('sheetRoof', Math.hypot(rise, half) + 0.2, 0.14, L + 1, M.clone().multiply(at((side * half) / 2, rise / 2 + 0.06, 0, 0, 0, -side * slope)), s.roof);
      }
      // Gable ends, and a long vent on the ridge
      const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-half, 0, 0), new THREE.Vector3(half, 0, 0), new THREE.Vector3(0, rise, 0)]);
      tri.computeVertexNormals();
      b.add('paint', tri, M.clone().multiply(at(0, 0, L / 2)), 0xcdd1d4);
      b.add('paint', tri, M.clone().multiply(at(0, 0, -L / 2, 0, Math.PI)), 0xcdd1d4);
      tri.dispose();
      if (L > 60) b.box('sheetRoof', 1.8, 1, L - 14, M.clone().multiply(at(0, rise + 0.4, 0)), 0xb9bfc4);
    }
    // Chimneys and a water tower behind the roofs
    const tube = new THREE.CylinderGeometry(1, 1.25, 1, 14);
    for (const [v, w, h] of [[118, 70, 34], [126, 76, 28]]) {
      const [x, z] = apollo(v, w);
      b.add('paint', tube, at(x, h / 2, z).scale(new THREE.Vector3(1.1, h, 1.1)), 0xc9cbc8);
      b.add('paint', tube, at(x, h - 2, z).scale(new THREE.Vector3(1.05, 2.4, 1.05)), 0xc23b2e);
    }
    tube.dispose();
    // Name on the gable ends that face the line
    const [ax, az] = apollo(99, -24.7);
    const wallFace = at(ax, 0, az, 0, Math.atan2(-AVX, -AVZ) - Math.PI / 2);
    b.add('apollo', quad, wallFace.clone().multiply(at(0, 6.4, 0)).scale(new THREE.Vector3(18, 4.05, 1)));
    // Office by the road
    walls(b, 'office', APOLLO_OFFICE, 0, 8.4, [14, 8.4]);
    slab(b, 'paint', grow(APOLLO_OFFICE, 0.5), 8.4, 9.3);
    roof(b, 'roofing', APOLLO_OFFICE, 9.33);
    const E = edgesOf(APOLLO_OFFICE);
    for (const e of E) paint(b, e.len + 0.2, 0.9, 0.2, on(e, 0, 4.3, 0.04), 0x5b2a86);
    const front = facing(E, ...eye(6505), 30);
    paint(b, 15, 3.6, 0.2, on(front, 0, 11.2, -0.3), 0xf3f2f6);
    for (const x of [-6, 0, 6]) paint(b, 0.2, 2.6, 0.2, on(front, x, 10.2, -0.55), 0x7f878b);
    panel(b, 'apollo', front, 0, 9.6, 14, 3.15, -0.12);
    // Boundary wall along the highway, with a gate
    const gate = 6562;
    for (let s = PLANT_WALL.from; s < PLANT_WALL.to; s += 7) {
      if (Math.abs(s - gate) < 9) continue;
      const m = frameAt(spline, s, PLANT_WALL.r, -spline.sampleAt(s).y);
      paint(b, 0.25, 2.1, 7.1, m.clone().multiply(at(0, 1.05, 0)), 0xe7e6e2);
      paint(b, 0.4, 0.16, 7.1, m.clone().multiply(at(0, 2.18, 0)), 0x5b2a86);
      paint(b, 0.45, 2.4, 0.45, m.clone().multiply(at(0, 1.2, 3.5)), 0xd5d4d0);
    }
    const g = frameAt(spline, gate, -22, -spline.sampleAt(gate).y, Math.PI / 2);
    for (const x of [-6.5, 6.5]) paint(b, 1.2, 5.6, 1.2, g.clone().multiply(at(x, 2.8, 0)), 0xeceaf0);
    paint(b, 14.4, 2.9, 0.7, g.clone().multiply(at(0, 6.8, 0)), 0xeceaf0);
    for (const yaw of [0, Math.PI]) b.add('apolloGate', quad, g.clone().multiply(at(0, 6.8, 0, 0, yaw)).multiply(at(0, 0, 0.4)).scale(new THREE.Vector3(12, 2.63, 1)));
    finish(b, 'apollo-tyres-kalamassery');
  }

  // ---------------------------------------------------------------- Khafji Towers, CUSAT junction
  {
    const b = new GeoBatch();
    walls(b, 'shop', KHAFJI, 0.2, 3.4, [9, 3.2]);
    slab(b, 'paint', grow(KHAFJI, 0.5), 11.2, 12.2);
    roof(b, 'roofing', KHAFJI, 12.23);
    walls(b, 'tealGlass', KHAFJI, 4.8, 11.2, [18, 3.2]);
    const E = edgesOf(KHAFJI);
    for (const e of E) paint(b, e.len + 0.5, 0.7, 0.4, on(e, 0, 7.9, 0.05), 0xf1f2ee);
    for (const s of [8080, 8142, 8210]) {
      const e = facing(E, ...eye(s));
      panel(b, 'khafjiShops', e, 0, 3.4, Math.min(18, e.len), 1.4, 0.3);
      name(b, 'khafji', e, 0, 11.2, 7, 7.03, 0.62);
    }
    // Two empty billboard frames on the roof
    for (const [x, z, w, h] of [[-3425, 6970, 11, 5.5], [-3421, 6976, 6, 4]]) {
      const m = at(x, 12.2, z, 0, Math.PI / 2 + 0.2);
      for (const px of [-w / 2 + 0.4, 0, w / 2 - 0.4]) paint(b, 0.2, h + 1.6, 0.2, m.clone().multiply(at(px, (h + 1.6) / 2, 0)), 0x5b6469);
      b.box('hoarding', w, h, 0.2, m.clone().multiply(at(0, 1.6 + h / 2, 0.2)));
    }
    finish(b, 'khafji-towers');
  }

  // ---------------------------------------------------------------- Panampilly Nagar junction and avenue
  {
    const b = new GeoBatch();
    // Housing Board block behind the Manorama
    const H = 21;
    walls(b, 'grey', HOUSING_BOARD, 0, H, [18, 14]);
    slab(b, 'paint', grow(HOUSING_BOARD, 0.5), H, H + 1);
    roof(b, 'roofing', HOUSING_BOARD, H + 1.03);
    name(b, 'housing', facing(edgesOf(HOUSING_BOARD), ...eye(19840)), 0, H - 1.9, 20, 13.7, 0.14);
    name(b, 'housing', facing(edgesOf(HOUSING_BOARD), -5955, 16175), 0, H - 1.9, 18, 13.7, 0.14);
    // Unfinished concrete frame on the corner, floors open, behind blue-grey sheets
    const floors = 5;
    for (let k = 1; k <= floors; k++) slab(b, 'paint', grow(FRAME, 0.6), k * 3.6 - 0.3, k * 3.6);
    for (const poly of [grow(FRAME, -0.6), grow(FRAME, -4.4)]) {
      for (const e of edgesOf(poly)) {
        const n = Math.max(1, Math.round(e.len / 5));
        for (let k = 0; k < n; k++) paint(b, 0.5, floors * 3.6 + 1.2, 0.5, on(e, -e.len / 2 + (e.len * k) / n, (floors * 3.6 + 1.2) / 2, 0), 0xa29f97);
      }
    }
    for (const e of edgesOf(grow(FRAME, 1.4))) {
      paint(b, e.len, 3.2, 0.12, on(e, 0, 1.6, 0), 0x3f5263);
      for (let x = -e.len / 2; x <= e.len / 2; x += 2.4) paint(b, 0.12, 3.4, 0.08, on(e, x, 1.7, 0.1), 0x55697b);
    }

    // Planted strip down the avenue: kerb, low green railing with white tops, small blue signs
    const avenue = polyPath(AVENUE);
    const steps: number[] = [];
    for (let s = 0; s < avenue.length; s += 6) steps.push(s);
    const M = MEDIAN_HALF;
    b.ribbon('paint', avenue, steps, [[-M, 0.02], [-M, 0.32], [M, 0.32], [M, 0.02]], { color: 0xd6d3c9 });
    b.ribbon('paint', avenue, steps, [[-M + 0.18, 0.345], [M - 0.18, 0.345]], { color: 0x4f7a35 });
    for (const side of [-1, 1]) {
      const r = side * (M - 0.12);
      b.ribbon('paint', avenue, steps, [[r - 0.03, 1.02], [r + 0.03, 1.02], [r + 0.03, 0.94], [r - 0.03, 0.94]], { closed: true, color: 0xf0f2ee });
      b.ribbon('paint', avenue, steps, [[r - 0.02, 0.7], [r + 0.02, 0.7], [r + 0.02, 0.64], [r - 0.02, 0.64]], { closed: true, color: 0x1f7a4a });
      for (let s = 1; s < avenue.length - 2; s += 2) paint(b, 0.07, 0.72, 0.07, frameAt(avenue, s, r, 0.66), 0x1f7a4a);
    }
    for (let s = 14; s < avenue.length - 4; s += 23) {
      const m = frameAt(avenue, s, 0, 0);
      paint(b, 0.08, 2.4, 0.08, m.clone().multiply(at(0, 1.4, 0)), 0xd9dddd);
      for (const yaw of [0, Math.PI]) b.add('small', quad, m.clone().multiply(at(0, 2.35, 0, 0, yaw)).multiply(at(0, 0, 0.06)).scale(new THREE.Vector3(0.95, 0.7, 1)));
    }
    // High-mast light in the mouth of the avenue
    const mast = avenue.sampleAt(3);
    paint(b, 0.5, 22, 0.5, at(mast.x, 11, mast.z), 0xa9b1b5);
    paint(b, 1.4, 0.5, 1.4, at(mast.x, 21.9, mast.z), 0x7f888d);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      b.box('lamp', 0.7, 0.3, 0.5, at(mast.x + Math.cos(a) * 1.25, 21.7, mast.z + Math.sin(a) * 1.25, 0, -a));
    }
    // Name board where the avenue leaves SA Road, and red and white barriers before it
    roadBoard(b, 'nagar', frameAt(avenue, 9.5, 0, 0), 5.6, 1.4, 3);
    for (let k = 0; k < 6; k++) {
      const p = avenue.sampleAt(-2.2);
      const m = at(p.x + (k - 2.5) * 1.05, 0.12, p.z - 0.6 + Math.abs(k - 2.5) * 0.3, 0, 0.18);
      paint(b, 1, 0.8, 0.45, m.clone().multiply(at(0, 0.4, 0)), k % 2 ? 0xf2f1ec : 0xd3392b);
    }

    // Signals: a mast with an arm over the lanes and a second head at eye height
    const head = (m: THREE.Matrix4, k: number) => {
      paint(b, 0.42, 1.25, 0.3, m, 0x17191b);
      (['red', 'amber', 'green'] as const).forEach((c, i) => b.box(`${c}${k}`, 0.26, 0.26, 0.06, m.clone().multiply(at(0, 0.38 - i * 0.38, 0.17))));
    };
    const signal = (m: THREE.Matrix4, reach: number, k: number) => {
      paint(b, 0.2, 6.2, 0.2, m.clone().multiply(at(0, 3.1, 0)), 0xe0c12e);
      paint(b, Math.abs(reach), 0.13, 0.13, m.clone().multiply(at(reach / 2, 6.05, 0)), 0xe0c12e);
      head(m.clone().multiply(at(reach, 5.75, 0.12)), k);
      head(m.clone().multiply(at(0, 3.1, 0.22)), k);
    };
    const road = (s: number, r: number, yaw: number) => frameAt(spline, s, r, -spline.sampleAt(s).y, yaw);
    // Left-hand traffic: the southbound side of SA Road is left of the deck
    signal(road(19838, -15.6, 0), 3.8, 0);
    signal(road(19886, 11.9, Math.PI), 3.8, 0);
    const mouth = avenue.sampleAt(5);
    signal(at(mouth.x + mouth.rx * 9.6, 0.05, mouth.z + mouth.rz * 9.6, 0, Math.atan2(mouth.rz, -mouth.rx)), 3.4, 1);
    // Zebra crossings on both sides of the junction, kept off the planted strip under the viaduct
    for (const s of [19834, 19890]) {
      for (let r = -13.2; r < 9.6; r += 1.15) {
        if (Math.abs(r + 1.85) < 2.4) continue;
        b.box('zebra', 0.55, 0.02, 3.2, road(s, r, 0).multiply(at(0, 0.17, 0)));
      }
    }
    finish(b, 'panampilly-nagar');
  }

  // ---------------------------------------------------------------- GCDA, with the Samridhi canteen
  {
    const b = new GeoBatch();
    const H = 17.5;
    walls(b, 'gcdaWall', GCDA, 0, H, [18, H]);
    for (let k = 1; k <= 5; k++) for (const e of edgesOf(GCDA)) paint(b, e.len + 0.9, 0.2, 0.7, on(e, 0, k * 3.5 - 2.55, 0.1), 0xffffff);
    // Parapet with the name, then the open top floor under a dark roof
    for (const e of edgesOf(GCDA)) paint(b, e.len + 0.4, 1.7, 0.3, on(e, 0, H + 0.6, 0.05), 0xf0f1ec);
    roof(b, 'roofing', GCDA, H + 0.05);
    for (const e of edgesOf(grow(GCDA, -0.9))) {
      const n = Math.max(2, Math.round(e.len / 5.5));
      for (let k = 0; k < n; k++) paint(b, 0.4, 3.6, 0.4, on(e, -e.len / 2 + (e.len * k) / n, H + 1.8, 0), 0xdfe1dc);
    }
    slab(b, 'sheetRoof', grow(GCDA, 1.2), H + 3.6, H + 3.75);
    slab(b, 'ribs', grow(GCDA, 1.25), H + 3.75, H + 4.1);
    walls(b, 'gcdaWall', GCDA_WING, 0, 10.5, [18, H]);
    slab(b, 'paint', grow(GCDA_WING, 0.4), 10.5, 11.3);
    const E = edgesOf(GCDA);
    const front = facing(E, ...eye(20268), 30);
    name(b, 'gcda', front, 0, H - 0.05, 40, 23.3, 0.24);
    // Porch in the middle
    paint(b, 9, 0.4, 3.6, on(front, -4, 3.7, 1.9), 0xf0f1ec);
    for (const x of [-8, 0]) paint(b, 0.4, 3.6, 0.4, on(front, x, 1.8, 3.3), 0xf0f1ec);
    // Canteen front at the right-hand end: lit opening, striped awning, name, menu board
    const cx = front.len / 2 - 7.5;
    paint(b, 12.4, 4.6, 0.5, on(front, cx, 2.3, 0.35), 0xf7f3e6);
    b.box('shopLit', 10.6, 2.3, 0.08, on(front, cx, 1.6, 0.64));
    paint(b, 10.6, 0.9, 0.5, on(front, cx, 0.55, 0.8), 0x8a5a34);
    for (let k = 0; k < 12; k++) paint(b, 1, 0.06, 1.7, on(front, cx - 5.5 + k, 3.0, 1.35).multiply(at(0, 0, 0, 0.35)), k % 2 ? 0xffffff : 0x1c7a3e);
    panel(b, 'samridhi', front, cx, 3.35, 8.4, 1.84, 0.68);
    panel(b, 'menu', front, cx - 5.6, 0.7, 1.1, 1.65, 0.95);
    // Low wall by the road: stone posts, black railing, lamp posts, and a white frame sculpture
    for (let s = 20238; s < 20292; s += 4) {
      const m = frameAt(spline, s, -21.5, -spline.sampleAt(s).y);
      paint(b, 0.35, 0.8, 4, m.clone().multiply(at(0, 0.4, 0)), 0xb9b2a3);
      paint(b, 0.55, 1.7, 0.55, m.clone().multiply(at(0, 0.85, 2)), 0x9c8f7c);
      for (const y of [1.05, 1.45]) paint(b, 0.05, 0.05, 4, m.clone().multiply(at(0, y, 0)), 0x15171a);
    }
    for (const s of [20250, 20272, 20288]) {
      const m = frameAt(spline, s, -24.5, -spline.sampleAt(s).y);
      paint(b, 0.12, 4.2, 0.12, m.clone().multiply(at(0, 2.1, 0)), 0x15171a);
      b.box('lamp', 0.4, 0.4, 0.4, m.clone().multiply(at(0, 4.35, 0)));
    }
    const sc = frameAt(spline, 20284, -28, -spline.sampleAt(20284).y, Math.PI / 2 + 0.3);
    for (const x of [-1.3, 1.3]) paint(b, 0.4, 3, 0.4, sc.clone().multiply(at(x, 1.9, 0)), 0xf6f6f3);
    for (const y of [0.6, 3.2]) paint(b, 3, 0.4, 0.4, sc.clone().multiply(at(0, y, 0)), 0xf6f6f3);
    roadBoard(b, 'samridhi', frameAt(spline, 20276, -23.4, -spline.sampleAt(20276).y, 0.9), 4.2, 0.92, 2.2);
    finish(b, 'gcda-samridhi');
  }

  // ---------------------------------------------------------------- Rajiv Gandhi Indoor Stadium
  {
    const b = new GeoBatch();
    const H = 11;
    walls(b, 'arena', INDOOR_STADIUM, 0, H, [18, H]);
    slab(b, 'paint', grow(INDOOR_STADIUM, 0.6), H, H + 1);
    roof(b, 'roofing', INDOOR_STADIUM, H + 1.03);
    // Long vaulted roof over the arena
    const vault = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false, -Math.PI / 2, Math.PI);
    vault.rotateX(-Math.PI / 2);
    const M = at(-5613, H + 0.9, 15741.6, 0, 0.2139);
    b.add('sheetRoof', vault, M.clone().scale(new THREE.Vector3(18, 9, 92)), 0xd5dadd);
    vault.dispose();
    const front = facing(edgesOf(INDOOR_STADIUM), ...eye(20300), 30);
    name(b, 'arenaName', front, 0, H - 2.6, 26, 12.8, 0.14);
    finish(b, 'rajiv-gandhi-indoor-stadium');
  }

  // ---------------------------------------------------------------- Block with a fin, Vyttila
  {
    const b = new GeoBatch();
    const H = 19;
    walls(b, 'strips', FIN_BLOCK, 0, H, [10, H]);
    slab(b, 'paint', grow(FIN_BLOCK, 0.4), H, H + 0.9);
    roof(b, 'roofing', FIN_BLOCK, H + 0.93);
    const e = facing(edgesOf(FIN_BLOCK), -3410, 15790, 10);
    paint(b, 0.9, H + 7, 2.6, on(e, e.len / 2 - 0.6, (H + 7) / 2, -0.6).multiply(at(0, 0, 0, 0, 0, -0.07)), 0xf4f5f3);
    finish(b, 'vyttila-fin-block');
  }

  quad.dispose();
  site.setWeather('day');

  function update(elapsedSec: number): void {
    const cycle = 2 * (GREEN_S + AMBER_S);
    const t = elapsedSec % cycle;
    lights.forEach((l) => {
      const own = (t - l.k * (GREEN_S + AMBER_S) + cycle) % cycle;
      const phase = own < GREEN_S ? 'green' : own < GREEN_S + AMBER_S ? 'amber' : 'red';
      for (const c of ['red', 'amber', 'green'] as const) l[c].emissiveIntensity = c === phase ? 2.4 : 0;
    });
  }
  update(0);

  return {
    groups,
    setWeather: (mode, wet) => site.setWeather(mode, wet),
    update,
    dispose: () => {
      groups.forEach((g) => g.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose()));
      site.dispose();
    },
  };
}
