// SPDX-License-Identifier: GPL-3.0-or-later
//
// The landmarks along the Pink Line, from City Silks at Palarivattom to the LuLu Cyber Towers.
//
// Looks follow Street View, seen by eye; heights and hidden sides are estimates. Every sign is drawn
// here in code to resemble the real one: no photograph or logo file is used. All signs share one
// texture and all walls five tinted materials, so a stretch of landmarks costs six draw calls.
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import { GeoBatch, at, disposeGroup, seededRandom } from './geoKit';
import { boxCorners, type PinkPlan, type SiteBox } from './pinkPlan';
import { PLANE, SiteMaterials, grain, type Ctx } from './siteKit';

export interface PinkLandmarks {
  group: THREE.Group;
  update: (c: number) => void;
  setWeather: (mode: WeatherMode, wet?: number) => void;
  dispose: () => void;
}

const VIEW_M = 2300;
const GROUP_M = 700;

// --- Signs --------------------------------------------------------------------------------------------

interface SignArt {
  w: number;
  h: number;
  draw: (ctx: Ctx, w: number, h: number) => void;
}
const SANS = 'Inter, Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const ROUND = '"Arial Rounded MT Bold", Nunito, Arial, sans-serif';

/** One line of lettering, on a board or cut out. */
function text(t: string, fg: string, o: { bg?: string; font?: string; weight?: number; w?: number; italic?: boolean } = {}): SignArt {
  const w = o.w ?? Math.min(1000, Math.round(40 + t.length * 52));
  return {
    w, h: 88,
    draw: (ctx) => {
      if (o.bg) {
        ctx.fillStyle = o.bg;
        ctx.fillRect(0, 0, w, 88);
      }
      ctx.font = `${o.italic ? 'italic ' : ''}${o.weight ?? 800} ${o.bg ? 58 : 76}px ${o.font ?? SANS}`;
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t, w / 2, 48, w - (o.bg ? 28 : 8));
    },
  };
}

/** Two ribbons crossing into a heart, over the tower's name on three lines. */
function goldTowerName(name: string, gold: string): SignArt {
  return {
    w: 420, h: 330, draw: (c) => {
      c.lineCap = 'round';
      c.strokeStyle = name;
      for (const e of [-1, 1]) {
        c.lineWidth = 17;
        c.beginPath();
        c.moveTo(210 - e * 30, 44);
        c.bezierCurveTo(210 + e * 10, 60, 210 + e * 78, 104, 210 + e * 22, 140);
        c.stroke();
        c.lineWidth = 13;
        c.beginPath();
        c.moveTo(210 - e * 30, 44);
        c.bezierCurveTo(210 - e * 66, 4, 210 - e * 104, 66, 210 - e * 22, 140);
        c.stroke();
      }
      c.textAlign = 'center';
      c.fillStyle = name;
      c.font = `italic 700 80px ${ROUND}`;
      c.fillText('Joyalukkas', 210, 226, 408);
      c.fillStyle = gold;
      c.font = `italic 800 50px ${SANS}`;
      c.fillText('GOLD TOWER', 210, 278, 350);
      c.font = `italic 700 34px ${SANS}`;
      c.fillText('KOCHI', 210, 320);
      for (const x of [30, 280]) c.fillRect(x, 306, 110, 4);
    },
  };
}

const ART: Record<string, SignArt> = {
  white: { w: 24, h: 24, draw: (c, w, h) => { c.fillStyle = '#fff4d8'; c.fillRect(0, 0, w, h); } },
  red: { w: 24, h: 24, draw: (c, w, h) => { c.fillStyle = '#d3202a'; c.fillRect(0, 0, w, h); } },
  // Palarivattom
  citysilks: text('city silks', '#ffd23c', { bg: '#b3174f', font: ROUND, w: 460 }),
  citysilks2: text('CITY SILKS', '#fff2d8', { w: 520 }),
  ikkal: {
    w: 230, h: 150, draw: (c) => {
      c.fillStyle = '#9fd8ee';
      c.beginPath();
      c.moveTo(115, 4);
      c.quadraticCurveTo(142, 36, 115, 52);
      c.quadraticCurveTo(88, 36, 115, 4);
      c.fill();
      c.font = `500 100px ${ROUND}`;
      c.fillStyle = '#f4f7f4';
      c.textAlign = 'center';
      c.fillText('ikkal', 115, 138, 220);
    },
  },
  ikkalFood: text('Restaurant  ·  Tea & Snacks', '#eef2ea', { w: 760, weight: 600 }),
  krbakes: {
    w: 200, h: 170, draw: (c) => {
      c.fillStyle = '#c8344a';
      c.beginPath();
      for (const [i, [x, y]] of [[40, 8], [160, 8], [194, 85], [160, 162], [40, 162], [6, 85]].entries()) c[i ? 'lineTo' : 'moveTo'](x, y);
      c.fill();
      c.fillStyle = '#fbe9e4';
      c.textAlign = 'center';
      c.font = `800 38px ${SERIF}`;
      c.fillText('KR BAKES', 100, 98, 164);
    },
  },
  luxo: text('LUXO', '#d9dde0', { bg: '#3c4146', w: 300 }),
  luxoRed: text('LUXO', '#d8262c', { w: 270 }),
  stories: text('STORIES', '#d8c08c', { font: SERIF, w: 420 }),
  luxoBoard: {
    w: 150, h: 330, draw: (c) => {
      c.fillStyle = '#17191c';
      c.fillRect(0, 0, 150, 330);
      c.fillStyle = '#f0a81c';
      c.textAlign = 'center';
      c.font = `900 130px ${SANS}`;
      c.fillText('X', 75, 118);
      c.font = `800 44px ${SANS}`;
      c.fillText('LUXO', 75, 172);
      c.fillRect(12, 194, 126, 52);
      c.fillStyle = '#17191c';
      c.font = `800 30px ${SANS}`;
      c.fillText('HOTEL', 75, 231);
      c.fillStyle = '#e9eaec';
      c.fillText('ROOMS', 75, 296);
    },
  },
  chopstix: text('chopstix', '#fff6ee', { bg: '#cf2230', font: ROUND, italic: true, w: 520 }),
  chopstixSub: text('MULTI CUISINE RESTAURANT', '#ffe9d8', { bg: '#cf2230', w: 700 }),
  goldtower: goldTowerName('#f4f1ea', '#e3c078'),
  goldtowerPorch: goldTowerName('#b98f45', '#a87f3a'),
  // Padamugal and Kakkanad
  bilal: {
    // Fat glowing yellow letters on black
    w: 640, h: 130, draw: (c, w, h) => {
      c.fillStyle = '#0d0c0c';
      c.fillRect(0, 0, w, h);
      c.font = `900 96px "Cooper Black", Rockwell, "Roboto Slab", ${SERIF}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.shadowColor = '#ffb400';
      c.shadowBlur = 14;
      c.strokeStyle = '#ffe14a';
      c.lineWidth = 7;
      c.strokeText('Bilal Café', w / 2, 70, w - 50);
      c.shadowBlur = 0;
      c.fillStyle = '#fff27a';
      c.fillText('Bilal Café', w / 2, 70, w - 50);
    },
  },
  zain: text('ROOMS', '#ffffff', { bg: '#c9252c', w: 280 }),
  milkyway: text('MILKY WAY', '#f4f8fd', { w: 480 }),
  petrol: text('Bharat Petroleum', '#1d4f9f', { bg: '#ffd400', w: 640 }),
  civil: text('CIVIL STATION', '#fff3e0', { font: SERIF, w: 640 }),
  civilMl: text('സിവിൽ സ്റ്റേഷൻ', '#7b2f22', { font: '"Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif', w: 640 }),
  park: text('PARK RESIDENCY', '#3a3029', { font: SERIF, w: 700 }),
  parkR: text('R', '#2b2622', { font: SERIF, italic: true, w: 90 }),
  saroj: text('saroj', '#e2ab3c', { font: ROUND, w: 300 }),
  sarojSub: text('DIAGNOSTIC LABORATORY', '#e9e2d2', { w: 760, weight: 600 }),
  scan1: text('MRI SCAN  ·  CT SCAN', '#f1efe9', { w: 620, weight: 700 }),
  scan2: text('ULTRASOUND  ·  X-RAY  ·  ECG', '#f1efe9', { w: 820, weight: 700 }),
  voyager: {
    // A seated traveller over the name, on white; the sky shows through the rest of the frame
    w: 300, h: 260, draw: (c) => {
      c.fillStyle = '#fbfaf5';
      c.fillRect(8, 150, 284, 104);
      c.fillStyle = '#d3202a';
      c.textAlign = 'center';
      c.font = `900 34px ${SANS}`;
      c.fillText('THE', 70, 184);
      c.font = `900 60px ${SANS}`;
      c.fillText('VOYAGER', 150, 242, 268);
      c.lineCap = 'round';
      c.lineJoin = 'round';
      const limb = (col: string, w: number, ...p: number[]): void => {
        c.strokeStyle = col;
        c.lineWidth = w;
        c.beginPath();
        c.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
        c.stroke();
      };
      limb('#d3202a', 34, 86, 72, 82, 124);
      limb('#fbfaf5', 20, 84, 134, 132, 124, 146, 160);
      limb('#d3202a', 14, 90, 78, 124, 96, 150, 80);
      c.fillStyle = '#fbfaf5';
      c.beginPath();
      c.arc(92, 38, 22, 0, 7);
      c.fill();
      c.fillStyle = '#d3202a';
      c.fillRect(66, 14, 54, 14);
    },
  },
  burgers: text('Burgers', '#d3202a', { font: ROUND, w: 330 }),
  wings: text('Wings', '#d3202a', { font: ROUND, w: 260 }),
  fries: text('Fries', '#d3202a', { font: ROUND, w: 230 }),
  camerin: text('CAMERIN', '#1f63b5', { bg: '#f7f8f8', w: 400 }),
  nails: text('NAILS', '#ffffff', { bg: '#b0356c', w: 250 }),
  parking: text('PARKING ›', '#ffffff', { bg: '#d3202a', w: 400 }),
  voyagerRoad: text('THE VOYAGER', '#d3202a', { bg: '#fbfaf5', w: 520 }),
  waterfall: {
    w: 150, h: 340, draw: (c) => {
      const g = c.createLinearGradient(0, 0, 0, 340);
      g.addColorStop(0, '#9cc7dd');
      g.addColorStop(0.25, '#3f6b3c');
      g.addColorStop(1, '#1d4a3a');
      c.fillStyle = g;
      c.fillRect(0, 0, 150, 340);
      const r = seededRandom(12);
      for (let i = 0; i < 120; i++) {
        c.fillStyle = r() > 0.5 ? 'rgba(95,140,70,0.5)' : 'rgba(20,50,35,0.5)';
        c.beginPath();
        c.arc(r() * 150, 80 + r() * 260, 4 + r() * 12, 0, 7);
        c.fill();
      }
      for (let i = 0; i < 34; i++) {
        c.fillStyle = `rgba(240,250,255,${0.25 + r() * 0.5})`;
        c.fillRect(52 + r() * 40, 70 + r() * 20, 1 + r() * 4, 190 + r() * 40);
      }
      c.fillStyle = 'rgba(200,232,238,0.75)';
      c.fillRect(20, 300, 110, 30);
    },
  },
  dlf: text('DLF', '#f6f8fc', { font: SERIF, w: 260 }),
  csez: text('CSEZ', '#eaf3f8', { w: 300 }),
  sutherland: text('SUTHERLAND', '#eef4f8', { w: 600 }),
  muthoot: text('MUTHOOT TECHNOPOLIS', '#eef4f8', { w: 900, weight: 700 }),
  jail: text('DISTRICT JAIL  ERNAKULAM', '#ffffff', { bg: '#27508a', w: 900 }),
  mural: {
    // Painted wall: plain waves and leaves of our own
    w: 1000, h: 100, draw: (c) => {
      c.fillStyle = '#2f6c8f';
      c.fillRect(0, 0, 1000, 100);
      const r = seededRandom(31);
      for (let i = 0; i < 90; i++) {
        c.fillStyle = ['#e3b52f', '#3f8f57', '#d9683a', '#7fb7a4', '#23527a'][Math.floor(r() * 5)];
        c.beginPath();
        c.ellipse(r() * 1000, 20 + r() * 80, 14 + r() * 44, 5 + r() * 14, r() * 3, 0, 7);
        c.fill();
      }
    },
  },
  // Chittethukara
  trinity: text('TRINITY WORLD', '#fff3dc', { font: SERIF, w: 640 }),
  noel: text('NOEL FOCUS', '#f3f6f8', { w: 520 }),
  noelShop: text('THE FOOD COURT', '#f6d9a0', { bg: '#23272c', w: 620 }),
  mather: text('MATHER ESPERANZA', '#fff0dc', { font: SERIF, w: 780 }),
  coral: text('CORAL REEF', '#a3402f', { font: SERIF, w: 520 }),
  aabasoft: text('aabasoft', '#f4f7fa', { font: ROUND, w: 420 }),
  galaxy: text('GALAXY GREENS', '#f2fff0', { font: SERIF, w: 640 }),
  // Expressway
  sib: text('SOUTH INDIAN BANK', '#c8202e', { w: 800 }),
  rajagiri: text('RAJAGIRI', '#fff3e4', { font: SERIF, w: 440 }),
  rajagiriSchool: text('RAJAGIRI PUBLIC SCHOOL', '#fff3e4', { font: SERIF, w: 960 }),
  kinfra: text('KINFRA', '#ffffff', { bg: '#1f5a94', w: 400 }),
  kinfraSub: text('INTERNATIONAL EXHIBITION CENTRE', '#ffffff', { bg: '#1f5a94', w: 1000 }),
  blueberry: text('SUNPAUL BLUEBERRY', '#f5f8fb', { w: 840 }),
  callyb: text('CALLYB FITNESS', '#f6d02e', { bg: '#1b1c20', w: 660 }),
  clarion: text('CLARION HOTEL', '#22355c', { w: 640 }),
  khayal: text('KHAYAL', '#b3892f', { font: SERIF, w: 340 }),
  // Infopark
  geo: text('GEO INFOPARK', '#1b3d63', { w: 600 }),
  courtyard: text('COURTYARD', '#f3efe4', { font: SERIF, w: 500 }),
  marriott: text('BY MARRIOTT', '#f3efe4', { w: 520, weight: 600 }),
  wtc: text('WORLD TRADE CENTER', '#f0f4f7', { w: 880 }),
  athulya: text('ATHULYA', '#2a4d6b', { w: 380 }),
  thapasya: text('THAPASYA', '#2a4d6b', { w: 440 }),
  tcs: text('TCS', '#1d4f9f', { w: 210 }),
  tcsLong: text('TATA CONSULTANCY SERVICES', '#1d4f9f', { w: 1000 }),
  ibs: text('IBS SOFTWARE', '#c4302b', { w: 580 }),
  naviq: text('NAVIQ', '#f2f6f8', { bg: '#1f7a86', w: 290 }),
  carnival: text('CARNIVAL INFOPARK', '#8b2f7b', { w: 800 }),
  wipro: text('WIPRO', '#2a2f6b', { w: 300 }),
  lulu1: text('LULU CYBER TOWER 1', '#f3f7f4', { w: 860 }),
  lulu2: text('LULU CYBER TOWER 2', '#f3f7f4', { w: 860 }),
  ibm: text('IBM', '#eaf2fb', { bg: '#1f57c3', w: 220 }),
  epiuse: text('EPI-USE', '#ffffff', { bg: '#c23a2a', w: 360 }),
};

const ATLAS_W = 2048;
interface Cell { u0: number; v0: number; u1: number; v1: number; aspect: number }

function packSigns(): { cells: Record<string, Cell>; height: number; draw: (ctx: Ctx) => void } {
  const put: Array<[string, SignArt, number, number]> = [];
  let [x, y, row] = [4, 4, 0];
  for (const [key, a] of Object.entries(ART).sort((p, q) => q[1].h - p[1].h)) {
    if (x + a.w + 4 > ATLAS_W) [x, y, row] = [4, y + row + 8, 0];
    put.push([key, a, x, y]);
    x += a.w + 8;
    row = Math.max(row, a.h);
  }
  const H = Math.ceil((y + row + 4) / 256) * 256;
  const cells = Object.fromEntries(put.map(([key, a, px, py]): [string, Cell] => [
    key, { u0: px / ATLAS_W, u1: (px + a.w) / ATLAS_W, v1: 1 - py / H, v0: 1 - (py + a.h) / H, aspect: a.w / a.h },
  ]));
  return {
    cells,
    height: H,
    draw: (ctx) => {
      for (const [, a, px, py] of put) {
        ctx.save();
        ctx.translate(px, py);
        ctx.beginPath();
        ctx.rect(0, 0, a.w, a.h);
        ctx.clip();
        a.draw(ctx, a.w, a.h);
        ctx.restore();
      }
    },
  };
}

// --- Walls: greyscale, tinted by vertex colour. One tile is four storeys (12.8 m) high --------------------

const punched = (lit: boolean): ((c: Ctx) => void) => (c) => {
  const r = seededRandom(5);
  c.fillStyle = lit ? '#000' : '#fff';
  c.fillRect(0, 0, 256, 256);
  if (!lit) grain(c, 256, 256, 200, 0.03, 3);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const [x, y] = [i * 64 + 14, j * 64 + 14];
    if (!lit) {
      c.fillStyle = '#cfcfcb';
      c.fillRect(x - 3, y - 6, 42, 4);
      c.fillRect(x - 3, y + 36, 42, 3);
    }
    c.fillStyle = lit ? (r() > 0.5 ? '#ffdca0' : '#050505') : '#3d4c58';
    c.fillRect(x, y, 36, 35);
    c.fillStyle = lit ? '#000' : '#e8e8e4';
    c.fillRect(x + 17, y, 2, 35);
  }
};
const banded = (lit: boolean): ((c: Ctx) => void) => (c) => {
  const r = seededRandom(8);
  c.fillStyle = lit ? '#000' : '#fff';
  c.fillRect(0, 0, 256, 256);
  if (!lit) grain(c, 256, 256, 200, 0.03, 4);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) {
    c.fillStyle = lit ? (r() > 0.4 ? '#ffe2ab' : '#070707') : ['#46616a', '#4f6d76', '#3f5861'][i % 3];
    c.fillRect(i * 32 + 1, j * 64 + 18, 30, 34);
  }
};
const balconies = (lit: boolean): ((c: Ctx) => void) => (c) => {
  const r = seededRandom(14);
  c.fillStyle = lit ? '#000' : '#fff';
  c.fillRect(0, 0, 256, 256);
  if (!lit) grain(c, 256, 256, 200, 0.03, 6);
  for (let j = 0; j < 4; j++) {
    const y = j * 64;
    // A deep balcony with a pale rail, then a bedroom window
    c.fillStyle = lit ? (r() > 0.45 ? '#e8b878' : '#040404') : '#4a4d50';
    c.fillRect(18, y + 8, 118, 50);
    if (!lit) {
      c.fillStyle = '#2f3437';
      c.fillRect(52, y + 12, 44, 46);
      c.fillStyle = '#dcdcd6';
      c.fillRect(14, y + 38, 126, 20);
      c.fillStyle = '#aeb0ac';
      for (let k = 0; k < 14; k++) c.fillRect(18 + k * 9, y + 41, 2, 14);
    }
    c.fillStyle = lit ? (r() > 0.5 ? '#ffdca0' : '#050505') : '#3d4c58';
    c.fillRect(178, y + 14, 46, 34);
  }
};

type WallKey = 'win' | 'band' | 'bal' | 'glass';
const TILE: Record<WallKey, [number, number, number]> = { win: [13, 12.8, 4], band: [13, 12.8, 8], bal: [13.5, 12.8, 1], glass: [12, 12.8, 6] };

export function buildPinkLandmarks(plan: PinkPlan, heightAt: (x: number, z: number) => number): PinkLandmarks {
  const site = new SiteMaterials();
  const { cells, height, draw } = packSigns();
  const wall = (art: (lit: boolean) => (c: Ctx) => void): THREE.Material =>
    site.lit(site.std({ map: site.tex(256, 256, art(false), true), emissiveMap: site.tex(256, 256, art(true), true), roughness: 0.8, vertexColors: true }), 0, 0.2, 0.7);
  const glass = site.glass('#dfe6ea', '#8f979c', 6, 4, 9);
  glass.vertexColors = true;
  glass.metalness = 0.35;
  const signMap = site.tex(ATLAS_W, height, draw);
  Object.assign(site.mats, {
    flat: site.std({ vertexColors: true, roughness: 0.75 }),
    win: wall(punched),
    band: wall(banded),
    bal: wall(balconies),
    glass,
    signs: site.lit(site.std({ map: signMap, emissiveMap: signMap, transparent: true, alphaTest: 0.3, roughness: 0.55, side: THREE.DoubleSide }), 0.1, 0.35, 1.15),
  });

  /** Drawing tools for one site: x to the right as seen from the road, y up from the floor, z towards the road. */
  function tools(b: GeoBatch, s: SiteBox) {
    const corners = boxCorners(s);
    const ys = [0, 2, 4, 6].map((i) => heightAt(corners[i], corners[i + 1]));
    const low = Math.min(...ys);
    const floor = ys.reduce((a, y) => a + y, 0) / 4 + 0.15;
    const M = new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.x, floor, s.z);
    const sink = low - floor - 0.5;
    const put = (m: THREE.Matrix4): THREE.Matrix4 => M.clone().multiply(m);
    const [W, D] = [s.w, s.d];
    const T = {
      W, D, H: s.site.h, F: D / 2, sink,
      /** Solid piece: middle in x and z, bottom at `y`. */
      box: (w: number, h: number, d: number, x: number, y: number, z: number, color: number, rz = 0) =>
        void b.box('flat', w, h, d, put(at(x, y + h / 2, z, 0, 0, rz)), color),
      /** Round post or drum. */
      drum: (r: number, h: number, x: number, y: number, z: number, color: number, key = 'flat') => {
        const g = new THREE.CylinderGeometry(r, r, h, 14);
        b.add(key, g, put(at(x, y + h / 2, z)), color);
        g.dispose();
      },
      /** Building block with windows all round, a parapet and a plain roof. */
      block: (key: WallKey, w: number, d: number, x: number, z: number, y0: number, y1: number, color: number, rim = color) => {
        const [tw, th, cols] = TILE[key];
        for (const [len, dx, dz, ry] of [[w, 0, d / 2, 0], [w, 0, -d / 2, Math.PI], [d, w / 2, 0, Math.PI / 2], [d, -w / 2, 0, -Math.PI / 2]]) {
          const g = PLANE.clone();
          const uv = g.attributes.uv as THREE.BufferAttribute;
          const nx = Math.max(1, Math.round((len / tw) * cols)) / cols;
          const ny = Math.max(1, Math.round(((y1 - y0) / th) * 4)) / 4;
          for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * nx, uv.getY(i) * ny);
          b.add(key, g, put(at(x + dx, (y0 + y1) / 2, z + dz, 0, ry)).scale(new THREE.Vector3(len, y1 - y0, 1)), color);
          g.dispose();
        }
        if (y0 < 0.5) T.box(w + 0.1, 0.5 - sink, d + 0.1, x, sink, z, 0x8b877e);
        T.box(w + 0.3, 0.3, d + 0.3, x, y1 - 0.15, z, 0x9a978e);
        for (const e of [-1, 1]) {
          T.box(w + 0.4, 1, 0.25, x, y1, z + e * (d / 2 + 0.08), rim);
          T.box(0.25, 1, d + 0.4, x + e * (w / 2 + 0.08), y1, z, rim);
        }
      },
      /** A sign, `h` high, its middle at x and y. `turn` 90 reads upwards, -90 downwards. */
      sign: (key: string, h: number, x: number, y: number, z: number, o: { turn?: number; face?: 'left' | 'right'; both?: boolean; w?: number } = {}) => {
        const c = cells[key];
        const g = PLANE.clone();
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) ? c.u1 : c.u0, uv.getY(i) ? c.v1 : c.v0);
        const ry = o.face === 'left' ? -Math.PI / 2 : o.face === 'right' ? Math.PI / 2 : 0;
        const w = o.w ?? h * c.aspect;
        const m = put(at(x, y, z, 0, ry).multiply(at(0, 0, 0, 0, 0, ((o.turn ?? 0) * Math.PI) / 180)));
        b.add('signs', g, m.clone().scale(new THREE.Vector3(w, h, 1)));
        // Reads the right way round from behind too
        if (o.both) b.add('signs', g, m.clone().multiply(at(0, 0, -0.3, 0, Math.PI)).scale(new THREE.Vector3(w, h, 1)));
        g.dispose();
      },
      /** Letters on posts along the front of a roof. */
      roofSign: (key: string, h: number, x: number, y: number, z: number, max = W * 0.9) => {
        const k = Math.min(h, max / cells[key].aspect);
        const w = k * cells[key].aspect;
        for (let i = 0; i <= 4; i++) T.box(0.12, k + 0.9, 0.12, x - w / 2 + (w * i) / 4, y, z - 0.35, 0x8b9194);
        T.sign(key, k, x, y + 0.9 + k / 2, z);
      },
      /** Sign on a wall, no wider than `max`; `plate` puts a plain panel behind it, over the windows. */
      wallSign: (key: string, h: number, x: number, y: number, z: number, max = W * 0.8, plate?: number) => {
        const k = Math.min(h, max / cells[key].aspect);
        if (plate !== undefined) T.box(k * cells[key].aspect + 0.8, k + 0.7, 0.3, x, y - k / 2 - 0.35, z + 0.2, plate);
        T.sign(key, k, x, y, z + (plate === undefined ? 0.28 : 0.5));
      },
      /** Both side walls near the front, for trains that pass along them. */
      sideSigns: (key: string, h: number, y: number, w = W, d = D, z = 0, plate?: number, max = d * 0.8) => {
        const k = Math.min(h, max / cells[key].aspect);
        for (const e of [-1, 1]) {
          if (plate !== undefined) T.box(0.3, k + 0.7, k * cells[key].aspect + 0.8, e * (w / 2 + 0.2), y - k / 2 - 0.35, z, plate);
          T.sign(key, k, e * (w / 2 + (plate === undefined ? 0.3 : 0.5)), y, z, { face: e < 0 ? 'left' : 'right' });
        }
      },
      /** Upright strips on the front. */
      fins: (n: number, w: number, y0: number, y1: number, z: number, color: number, t = 0.4, dp = 0.6) => {
        for (let i = 0; i < n; i++) T.box(t, y1 - y0, dp, -w / 2 + (w * (i + 0.5)) / n, y0, z, color);
      },
      /** Lift room and water tanks. */
      roofKit: (y: number, x = 0, z = 0, color = 0xd9d6cc) => {
        T.box(5, 3, 4, x, y, z, color);
        T.drum(1, 1.7, x + 4.5, y, z, 0x1c1e20);
        T.drum(1, 1.7, x + 6.8, y, z + 0.6, 0x1c1e20);
      },
    };
    return T;
  }
  type Tools = ReturnType<typeof tools>;

  /** Office slab with a name on the roof edge and both ends. */
  const office = (T: Tools, key: WallKey, tint: number, rim: number, names: string[], h = 3.2) => {
    const { W, D, H, F } = T;
    T.block('glass', W * 0.94, D * 0.94, 0, 0, 0, 4.4, 0x8fa9b5);
    T.box(W, 0.6, D, 0, 4.2, 0, rim);
    T.block(key, W, D, 0, 0, 4.8, H, tint, rim);
    const plate = key === 'glass' ? undefined : rim;
    T.wallSign(names[0], h, 0, H - 2.2, F, W * 0.7, plate);
    if (names[1]) T.wallSign(names[1], h * 0.7, 0, 6.6, F, W * 0.5, plate);
    T.sideSigns(names[0], h * 0.85, H - 2.2, W, D, 0, plate);
    T.box(W * 0.3, 0.4, 5, 0, 3.6, F + 2 - 1, rim);
    T.roofKit(H, W * 0.2);
  };
  /** Blocks of flats on a parking floor. */
  const flats = (T: Tools, tint: number, trim: number, name: string | null, w = T.W * 0.92, d = Math.min(T.D * 0.9, 24)) => {
    const { H } = T;
    T.block('win', T.W, T.D, 0, 0, 0, 4.2, 0xb9b4a8);
    T.block('bal', w, d, 0, 0, 4.2, H, tint, trim);
    const n = Math.max(2, Math.round(w / 11));
    for (const e of [-1, 1]) for (let i = 0; i <= n; i++) T.box(0.9, H - 3, 0.7, -w / 2 + (w * i) / n, 4.2, e * (d / 2 + 0.2), trim);
    T.box(w * 0.24, 4.5, d * 0.6, 0, H, 0, trim);
    T.roofKit(H + 4.5, 0, 0, tint);
    if (name) {
      T.roofSign(name, 3.4, 0, H + 1, d / 2 - 0.4, w * 0.9);
      T.sideSigns(name, 2.6, H - 3, w, d, 0, trim);
    }
  };

  const LOOKS: Record<string, (T: Tools) => void> = {
    citysilks: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D, 0, 0, 0, H, 0xcfc6bb, 0x6d1f2c);
      // Glass front in a maroon frame, with red and white strips at the left
      T.block('glass', W * 0.66, 0.8, W * 0.06, F + 0.2, 3.6, H - 1.6, 0x9fc0cc, 0x6d1f2c);
      for (const [w, h, x, y] of [[W, 1.4, 0, H - 1], [W, 0.8, 0, 3.2], [1.3, H, W / 2 - 0.6, 0], [1.3, H, -W / 2 + 0.6, 0]]) T.box(w, h, 1.4, x, y, F + 0.3, 0x74202f);
      for (let i = 0; i < 4; i++) T.box(0.8, H - 3, 1, -W / 2 + 1.7 + i * 0.85, 3, F + 0.4, i % 2 ? 0xf1eee8 : 0xb92634);
      T.wallSign('citysilks2', 1.7, W * 0.06, H - 0.3, F + 0.8);
      T.box(W * 0.5, 0.3, 2.6, 0, 3, F + 1, 0xd8d4cc);
      // Tall purple board standing out from the front, read from both directions
      T.box(0.5, 11, 2.3, W / 2 + 0.4, 3.4, F + 1.2, 0x8d1445);
      for (const [e, f] of [[-0.32, 'left'], [0.32, 'right']] as const) T.sign('citysilks', 2, W / 2 + 0.4 + e, 8.9, F + 1.2, { face: f, turn: 90, w: 10.4 });
    },
    ikkal: (T) => {
      const { W, D, H, F } = T;
      T.block('glass', W * 0.96, D * 0.8, 0, 0, 0, 3.4, 0x6f8078);
      T.box(W, H - 3.4, D, 0, 3.4, 0, 0x173b30);
      // Ribbed metal cladding
      for (let i = 0; i <= 40; i++) T.box(0.1, H - 3.4, 0.16, -W / 2 + (W * i) / 40, 3.4, F + 0.06, 0x1f4a3c);
      T.box(W + 0.8, 0.5, D + 0.8, 0, H, 0, 0x4b5552, 0.02);
      for (const [x, s] of [[-W * 0.24, 1], [W * 0.06, -1]]) {
        T.block('glass', W * 0.22, 0.4, x, F + 0.1, 4, 7, 0xb8d0cc, 0x173b30);
        T.box(W * 0.25, 0.4, 0.7, x, 7.4, F + 0.3, 0xa9793f, s * 0.22);
      }
      T.sign('ikkal', 3, -W * 0.1, 9.6, F + 0.32);
      T.sign('krbakes', 2.4, W * 0.33, 8.6, F + 0.32);
      T.wallSign('ikkalFood', 0.8, 0, 3.75, F + 0.1, W * 0.7);
      for (const f of ['left', 'right'] as const) T.sign('ikkal', 2.6, (f === 'left' ? -1 : 1) * (W / 2 + 0.3), 8.6, 0, { face: f });
    },
    luxo: (T) => {
      const { W, D, H, F } = T;
      // Dark shop block in front, the white hotel tower behind it
      const bw = W * 0.62;
      const bx = W / 2 - bw / 2;
      T.box(bw, H - T.sink, D * 0.42, bx, T.sink, F - D * 0.21, 0x272d36);
      T.box(bw + 0.6, 0.6, D * 0.42 + 0.6, bx, H, F - D * 0.21, 0x3a3f45);
      T.box(5, 4.8, 0.7, bx, 0, F, 0xb5402f);
      T.block('glass', 3.8, 0.4, bx, F + 0.35, 0.5, 4, 0x7d6b52, 0xb5402f);
      T.wallSign('stories', 1.2, bx, 6.8, F, bw * 0.6);
      T.box(4.6, 3.4, 4.6, bx - 1.5, H + 0.6, F - 4, 0xb9bcbb);
      T.sign('luxo', 1.5, bx - 1.5, H + 2.5, F - 1.65);
      for (const [e, f] of [[-2.35, 'left'], [2.35, 'right']] as const) T.sign('luxo', 1.35, bx - 1.5 + e, H + 2.5, F - 4, { face: f });
      T.block('win', W * 0.9, D * 0.5, 0, -D * 0.22, 0, 30, 0xf0eee6, 0xe3e0d6);
      T.box(W * 0.98, 0.5, D * 0.56, 0, 32.6, -D * 0.22, 0x33373c);
      for (const x of [-1, 1]) for (const z of [-1, 1]) T.box(0.4, 2.4, 0.4, x * W * 0.42, 30.2, -D * 0.22 + z * D * 0.22, 0x33373c);
      T.sign('luxoRed', 1.9, 0, 31.6, D * 0.03 + 0.4);
      // The hotel's board by the road
      const px = -W / 2 + 3;
      T.box(0.35, 11, 0.35, px, 0, F + 1.4, 0x24272b);
      T.box(0.4, 7.4, 3.5, px, 3.9, F + 1.4, 0x17191c);
      for (const [e, f] of [[-0.26, 'left'], [0.26, 'right']] as const) T.sign('luxoBoard', 7.2, px + e, 7.6, F + 1.4, { face: f });
    },
    chopstix: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D, 0, 0, 0, H - 1, 0xe9e6de);
      T.block('glass', W * 0.86, 0.6, 0, F, 3.4, 6.8, 0x5b666c, 0x2a2d30);
      T.box(W, 2.5, 0.8, 0, 7, F + 0.1, 0xcf2230);
      T.sign('chopstix', 2, -W * 0.18, 8.3, F + 0.75);
      T.sign('chopstixSub', 0.7, W * 0.32, 8.3, F + 0.75);
      T.sideSigns('chopstix', 2, 8.3);
      T.box(W * 0.5, 0.2, D * 0.6, 0, H + 2, 0, 0x5a5f62);
      for (const x of [-1, 1]) T.box(0.2, 3, 0.2, x * W * 0.22, H - 1, F - 3, 0x8b9194);
    },
    goldtower: (T) => {
      const { W, D, H, F } = T;
      const f = F - 6; // Front of the tower, behind the gateway and porch
      const w = W * 0.72;
      T.block('win', W, D - 6, 0, -3, 0, 6.4, 0xe4e2da);
      T.block('bal', w, 24, 0, f - 12, 6.4, H, 0xe9e9e5, 0xdcdcd8);
      // Broad blank walls at both sides, slim piers between the balconies
      for (const e of [-1, 1]) {
        T.box(w * 0.2, H - 5.4, 25, e * w * 0.42, 6.4, f - 12, e < 0 ? 0xdedcd5 : 0xe8e7e2);
        T.box(1.1, H - 4, 1.2, e * w * 0.13, 6.4, f + 0.2, 0xefeeea);
        T.box(w * 0.05, H - 14, 25.4, e * w * 0.5, 6.4, f - 12, 0xa9aba9);
      }
      T.box(w * 0.56, 4.5, 14, 0, H, f - 9, 0xdcdcd8);
      // Porch with the name in gold at its right-hand end
      T.box(W * 0.46, 1.7, 5, 0, 4.6, f + 2, 0xe9e7e0);
      for (const x of [-0.19, 0.19]) T.box(0.9, 4.6, 0.9, x * W, 0, f + 3.8, 0xc9c5bb);
      T.sign('goldtowerPorch', 1.55, W * 0.15, 5.45, f + 4.56);
      // Gateway of dark granite by the road, its broad left leg carrying the name
      const g = F + 0.6;
      T.box(6.2, 9.4 - T.sink, 1.3, -W * 0.3, T.sink, g, 0x34363a);
      T.box(2.2, 9.4 - T.sink, 1.3, W * 0.3, T.sink, g, 0x34363a);
      T.box(W * 0.6 + 4, 1.9, 1.5, -1, 8, g, 0x3b3d41);
      T.sign('goldtower', 4.2, -W * 0.3, 5.4, g + 0.72);
    },
    bilal: (T) => {
      const { W, D, H, F } = T;
      T.block('win', W, D, 0, 0, 0, H, 0xf0f1f0);
      T.box(W + 0.3, 3.2, 0.6, 0, 0, F + 0.05, 0x23262a);
      T.block('glass', W * 0.5, 0.4, -W * 0.2, F + 0.3, 0.4, 2.9, 0x8f9da0, 0x23262a);
      T.box(W + 0.3, 2.5, 0.9, 0, 3.25, F + 0.1, 0x0d0c0c);
      T.wallSign('bilal', 2.2, 0, 4.5, F + 0.35);
      T.sideSigns('bilal', 1.9, 4.6);
      T.box(0.25, 2.2, 2.4, -W / 2 + 1, 6, F + 1.3, 0xc9252c);
      for (const [e, f] of [[-0.18, 'left'], [0.18, 'right']] as const) T.sign('zain', 0.75, -W / 2 + 1 + e, 7.1, F + 1.3, { face: f });
      T.roofKit(H, 3);
    },
    milkyway: (T) => flats(T, 0xe6d6bd, 0xa9714e, 'milkyway'),
    petrol: (T) => {
      const { W, D, H, F } = T;
      T.box(W, 0.12 - T.sink, D, 0, T.sink, 0, 0x8d8c86);
      T.box(W, 0.9, D, 0, H - 0.9, 0, 0xf0f0ec);
      for (const e of [-1, 1]) {
        T.box(W + 0.1, 0.35, 0.1, 0, H - 0.6, e * (F + 0.02), 0x1d4f9f);
        T.box(0.1, 0.35, D, e * (W / 2 + 0.02), H - 0.6, 0, 0x1d4f9f);
      }
      T.wallSign('petrol', 0.85, 0, H - 0.45, F - 0.1);
      for (const x of [-0.3, 0.3]) {
        // Columns that flare into the slab
        T.box(0.6, H - 1.8, 0.6, x * W, 0, 0, 0xe9e9e4);
        T.box(1.6, 0.5, 1.6, x * W, H - 1.9, 0, 0xe9e9e4);
        T.box(3, 0.5, 3, x * W, H - 1.4, 0, 0xe9e9e4);
        for (const z of [-3, 3]) {
          T.box(4.6, 0.25, 1.4, x * W, 0.1, z, 0xc9c6ba);
          for (const k of [-1.2, 1.2]) {
            T.box(0.9, 1.7, 0.6, x * W + k, 0.3, z, 0xf2f2ee);
            T.box(0.92, 0.4, 0.62, x * W + k, 1.5, z, 0xffd400);
            T.box(0.92, 0.3, 0.62, x * W + k, 0.5, z, 0x1d4f9f);
          }
        }
      }
      T.box(0.3, 7.5, 0.3, -W / 2 + 0.6, 0, F + 1.6, 0x9aa0a3);
      T.box(0.4, 2.6, 2.6, -W / 2 + 0.6, 6, F + 1.6, 0xffd400);
      for (const [e, f] of [[-0.26, 'left'], [0.26, 'right']] as const) T.sign('petrol', 0.35, -W / 2 + 0.6 + e, 7.3, F + 1.6, { face: f });
    },
    civil: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D, 0, 0, 0, H, 0xe8dcc0, 0xc7b48c);
      T.box(W * 0.3, H + 3, 4, 0, 0, F, 0xf0e8d4);
      T.block('glass', W * 0.2, 0.5, 0, F + 2.1, 1, H - 1, 0x8fa9b5, 0xf0e8d4);
      T.roofSign('civil', 4.5, 0, H + 1, F - 3);
      T.wallSign('civilMl', 2.2, 0, H + 1.4, F + 1.9, W * 0.28);
    },
    parkresidency: (T) => {
      const { W, D, H, F } = T;
      T.block('win', W, D, 0, 0, 0, H, 0xd9c9ac, 0xc5b393);
      // Plain stone front with one tall strip of glass
      T.box(W, H - 6, 0.8, 0, 6, F, 0xd6c5a8);
      T.block('glass', W * 0.34, 0.6, -W * 0.14, F + 0.3, 7, H - 6, 0xaab6ba, 0xd6c5a8);
      T.block('glass', W * 0.9, 0.6, 0, F + 0.1, 0.4, 5.4, 0x7d929c, 0x7a6c55);
      T.box(W + 2, 0.7, D * 0.4, 0, H + 0.6, F - D * 0.18, 0xe2d5bc);
      T.sign('parkR', 3, W * 0.3, H - 5, F + 0.7);
      T.wallSign('park', 1.6, 0, 6.3, F + 0.3);
      T.sideSigns('park', 2.6, H - 3, W, D, D * 0.2, 0xe2d5bc);
    },
    saroj: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D * 0.9, 0, -D * 0.04, 0, H, 0x8d8a86, 0x54392c);
      // Dark slate fin with the name running up it
      T.box(W * 0.26, H + 2, 1.6, -W * 0.37, 0, F - 0.6, 0x3a3f43);
      T.sign('saroj', 3.2, -W * 0.4, H * 0.62, F + 0.35, { turn: 90 });
      T.sign('sarojSub', 0.8, -W * 0.28, H * 0.58, F + 0.35, { turn: 90 });
      for (let i = 0; i < 4; i++) {
        T.box(W * 0.76, 1.3, 2.4, W * 0.12, 3.6 + i * 3.7, F - 0.8, 0x6b4634);
        if (i < 3) T.block('glass', W * 0.72, 0.5, W * 0.12, F - 0.8, 5 + i * 3.7, 7.2 + i * 3.7, 0x8c9aa1, 0x6b4634);
      }
      T.sign('scan1', 0.9, W * 0.12, 11.65, F + 0.5);
      T.sign('scan2', 0.9, W * 0.12, 7.95, F + 0.5);
      for (const f of ['left', 'right'] as const) T.sign('saroj', 2.6, (f === 'left' ? -1 : 1) * (W / 2 + 0.3), H - 2.6, 0, { face: f });
    },
    voyager: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D, 0, 0, 0, H, 0xc9a98a, 0xb8967a);
      for (let i = 1; i < 6; i++) {
        T.box(W * 0.8, 0.25, 0.9, W * 0.08, i * 3.4 + 0.3, F + 0.3, 0xa98a70);
        for (let k = 0; k < 5; k++) T.box(0.9, 0.65, 0.5, -W * 0.2 + k * 3.2 + (i % 2), i * 3.4 + 0.55, F + 0.45, 0xe4e4e0);
      }
      // Rounded white corner at the left with its waterfall picture
      T.drum(3, H + 1, -W / 2 + 2.4, 0, F - 2.4, 0xf2f1ec);
      T.sign('waterfall', 11, -W / 2 + 2.4, H * 0.56, F + 0.75);
      // Open metal roof on posts, sloping down to the left
      T.box(W * 0.7, 0.35, D * 0.9, -W * 0.13, H + 3.4, 0, 0x33373a, 0.07);
      for (const x of [-0.42, -0.14, 0.14]) for (const z of [-1, 1]) T.box(0.22, 3.6 + x * 1.2, 0.22, x * W, H, z * D * 0.38, 0x4a4f52);
      // Red square frame with bulbs, on a lattice at the right-hand end
      const S = 6.4;
      const [fx, fy, fz] = [W / 2 - S / 2 - 0.2, H + 2.6, F - 1];
      for (const e of [-1, 1]) {
        T.box(0.75, S, 0.6, fx + e * (S / 2 - 0.37), fy, fz, 0xd3202a);
        T.box(S - 0.4, 0.75, 0.6, fx, e < 0 ? fy : fy + S - 0.75, fz, 0xd3202a);
        T.box(0.2, 2.7, 0.2, fx + e * 2.4, H, fz, 0x6d7376);
        T.box(0.14, 3.4, 0.14, fx + e * 1.1, H - 0.3, fz, 0x6d7376, e * 0.8);
      }
      for (let i = 0; i < 9; i++) {
        const o = -S / 2 + 0.4 + (i * (S - 0.8)) / 8;
        for (const [x, y] of [[o, S - 0.38], [o, 0.38], [S / 2 - 0.38, o + S / 2], [-S / 2 + 0.38, o + S / 2]]) {
          T.sign('white', 0.34, fx + x, fy + y, fz + 0.34);
          T.sign('white', 0.34, fx + x, fy + y, fz - 0.34);
        }
      }
      T.sign('voyager', 4.5, fx, fy + 3, fz + 0.1, { both: true });
      // Red letters that read down the right-hand edge
      T.sign('burgers', 1.5, W / 2 - 1.1, H - 4, F + 0.75, { turn: -90 });
      T.sign('wings', 1.5, W / 2 - 1.1, H - 9.8, F + 0.75, { turn: -90 });
      T.sign('fries', 1.5, W / 2 - 1.1, H - 14.6, F + 0.75, { turn: -90 });
      T.sign('camerin', 1.5, W * 0.2, H - 1.4, F + 0.85);
      T.sign('nails', 1.1, W * 0.24, 4, F + 0.85);
      // Boards at the road
      T.box(0.25, 5, 0.25, -W / 2 + 1.5, 0, F + 2, 0x5a5f62);
      T.sign('voyagerRoad', 1, -W / 2 + 1.5, 4.6, F + 2.2, { both: true });
      T.sign('parking', 0.7, -W / 2 + 1.5, 3.6, F + 2.2, { both: true });
      T.box(2.2, 8, 0.5, W * 0.3, 0, F + 2, 0x23272b);
      T.sign('nails', 0.7, W * 0.3, 6.8, F + 2.3);
      T.sign('camerin', 0.45, W * 0.3, 5.7, F + 2.3);
    },
    dlf: (T) => flats(T, 0xe9dfcc, 0xc98d5c, 'dlf'),
    dlf2: (T) => flats(T, 0xe9dfcc, 0xc98d5c, 'dlf'),
    csez: (T) => {
      const { W, D, H, F } = T;
      T.block('glass', W, D, 0, 0, 0, H, 0x4f86ad, 0xe4e7e6);
      for (let y = 7; y < H - 2; y += 6.6) T.box(W + 0.7, 0.8, D + 0.7, 0, y, 0, 0xe4e7e6);
      T.wallSign('csez', 4, 0, H - 3.2, F + 0.4);
      T.sideSigns('csez', 4, H - 3.2);
      T.roofKit(H, W * 0.2);
    },
    sutherland: (T) => {
      const { W, D, H, F } = T;
      // Blue glass in three facets under an overhanging white roof, with one yellow blade
      T.block('glass', W, D * 0.9, 0, -D * 0.05, 0, H, 0x3f78a6, 0xe8eae8);
      for (const x of [-0.32, 0, 0.32]) T.block('glass', W * 0.29, D * 0.1, x * W, F - D * 0.05, 3, H - 1.5, x ? 0x4a86b4 : 0x39709c, 0xe8eae8);
      T.box(W + 1.6, 0.8, D + 0.8, 0, H + 1, 0, 0xeceeec);
      T.box(1.1, 13, 1.2, W * 0.16, H - 15, F + 0.1, 0xd9a52a);
      T.box(W * 0.4, 0.7, 6, 0, 4.6, F - 2, 0xd9a52a);
      T.wallSign('sutherland', 3.2, -W * 0.12, H - 3.4, F + 0.1, W * 0.55);
      T.wallSign('muthoot', 1.7, 0, 6.6, F + 0.1, W * 0.7);
      T.sideSigns('sutherland', 3.4, H - 3.4);
    },
    jail: (T) => {
      const { W, D, F } = T;
      T.box(W, 5 - T.sink, 0.6, 0, T.sink, F - 0.4, 0xb5a98f);
      T.box(W, 5 - T.sink, 0.6, 0, T.sink, -F + 0.4, 0xb5a98f);
      for (const e of [-1, 1]) T.box(0.6, 5 - T.sink, D - 1, e * (W / 2 - 0.3), T.sink, 0, 0xb5a98f);
      T.box(W, 0.3, 1, 0, 5, F - 0.4, 0xd8d0bd);
      for (const x of [-0.26, 0.26]) T.sign('mural', 3.4, x * W, 2.4, F + 0.15, { w: W * 0.4 });
      // Gate, watch towers and the long low blocks inside
      T.box(9, 7, 3, 0, T.sink, F - 1.6, 0xe5dcc6);
      T.box(4.2, 4.2, 0.3, 0, 0, F - 0.05, 0x2f3b45);
      T.sign('jail', 1, 0, 5.5, F + 0.1, { w: 8.4 });
      for (const e of [-1, 1]) {
        T.box(2.2, 8, 2.2, e * (W / 2 - 2), 0, F - 2.4, 0xd8cdb4);
        T.box(3.2, 2.2, 3.2, e * (W / 2 - 2), 8, F - 2.4, 0x6f7f86);
        T.box(3.8, 0.4, 3.8, e * (W / 2 - 2), 10.2, F - 2.4, 0x8a3b2c);
        T.block('win', W * 0.36, 9, e * W * 0.24, -3, 0, 7, 0xe9dfc6);
      }
    },
    trinity1: (T) => flats(T, 0xefe8da, 0xd2b48c, 'trinity'),
    trinity2: (T) => flats(T, 0xefe8da, 0xd2b48c, 'trinity'),
    trinity3: (T) => flats(T, 0xefe8da, 0xb98f6a, 'trinity'),
    trinity4: (T) => flats(T, 0xefe8da, 0xb98f6a, null),
    noel: (T) => {
      const { W, D, H, F } = T;
      T.block('glass', W, D, 0, 0, 0, 9, 0xb9c4c8, 0xf1f2ef);
      T.box(W + 0.4, 1.6, D + 0.4, 0, 8.6, 0, 0xf1f2ef);
      // Curved glass tower between two dark fins
      const r = D * 0.46;
      T.drum(r, H - 10, -W * 0.12, 10, 0, 0x4a8cb8, 'glass');
      T.block('glass', W * 0.42, D * 0.78, W * 0.1, 0, 10, H - 3, 0x4a8cb8, 0x23282d);
      for (const x of [-W * 0.12 - r, W * 0.32]) T.box(1.2, H - 6, D * 0.8, x, 9, 0, 0x262b31);
      T.wallSign('noel', 2, 0, 7, F, W * 0.6);
      T.roofSign('noel', 3.2, 0, H - 1.6, F - D * 0.12, W * 0.5);
      T.sign('noelShop', 1.1, W * 0.3, 4.2, F + 0.3);
      T.sideSigns('noel', 2, 6.8);
    },
    mather: (T) => flats(T, 0xf0e6d2, 0xb5533c, 'mather'),
    coralreef: (T) => {
      const { W, D, H, F } = T;
      // Cream front with pilasters, cornice and balustrade
      T.block('win', W, D, 0, 0, 0, H, 0xdccfb8, 0xe6dcc8);
      for (let i = 0; i <= 5; i++) T.box(0.9, H - 5, 0.8, -W / 2 + 0.5 + ((W - 1) * i) / 5, 4.4, F + 0.2, 0xe6dcc8);
      for (const y of [4, H - 1.4]) T.box(W + 1, 0.8, D + 1, 0, y, 0, 0xe9e0ce);
      T.box(W * 0.3, 2.4, 1.2, 0, H + 0.4, F - 0.2, 0xe6dcc8);
      for (let i = 0; i < 5; i++) for (let k = 0; k < 3; k++) T.block('glass', W * 0.12, 0.3, -W * 0.4 + (W * 0.8 * i) / 4, F + 0.1, 6 + k * 3.7, 8.6 + k * 3.7, 0x5fa9c9, 0xe6dcc8);
      T.wallSign('coral', 1.6, 0, H + 1.9, F + 0.3, W * 0.5);
      T.sideSigns('coral', 1.9, H - 3.2, W, D, 0, 0xf1e9d8);
      // Pylon by the road
      T.box(0.5, 9, 2, -W / 2 + 1.5, 0, F + 1.6, 0xf1e9d8);
      for (const [e, f] of [[-0.3, 'left'], [0.3, 'right']] as const) T.sign('coral', 1.4, -W / 2 + 1.5 + e, 4.8, F + 1.6, { face: f, turn: 90 });
    },
    aabasoft: (T) => {
      const { W, D, H, F } = T;
      T.block('glass', W * 0.62, D, -W * 0.19, 0, 0, H, 0x7fa3b4, 0xe6e7e4);
      for (let y = 4; y < H; y += 3.6) T.box(W * 0.62 + 0.6, 1, D + 0.6, -W * 0.19, y, 0, 0xe6e7e4);
      T.block('band', W * 0.36, D * 0.9, W * 0.31, 0, 0, H - 3, 0x8a3130, 0x6e2524);
      T.box(0.3, 11, 0.3, W * 0.3, H - 3, 0, 0xc23a34);
      T.wallSign('aabasoft', 2.6, -W * 0.19, H - 1.6, F + 0.3, W * 0.5);
      T.sideSigns('aabasoft', 2.6, H - 1.6);
    },
    galaxy: (T) => flats(T, 0xe8efe2, 0x5f9a62, 'galaxy'),
    sib: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D, 0, 0, 0, H, 0xdfe1df, 0xeceeec);
      T.block('glass', W * 0.7, 1, 0, F + 0.2, 1, H - 3, 0x4c88b2, 0xeceeec);
      T.wallSign('sib', 2.4, 0, H - 1.2, F + 0.6, W * 0.9, 0xf4f5f3);
      T.sideSigns('sib', 3, H - 2.4, W, D, 0, 0xf4f5f3);
    },
    rajagiricollege: (T) => {
      T.block('win', T.W, T.D * 0.4, 0, T.F - T.D * 0.2, 0, T.H, 0xe9d3bf, 0xb5533c);
      T.block('win', T.W * 0.3, T.D * 0.6, -T.W * 0.35, -T.D * 0.2, 0, T.H - 3, 0xe9d3bf, 0xb5533c);
      T.block('win', T.W * 0.3, T.D * 0.6, T.W * 0.35, -T.D * 0.2, 0, T.H - 3, 0xe9d3bf, 0xb5533c);
      T.roofSign('rajagiri', 5, 0, T.H + 1, T.F - 0.6);
    },
    rajagirischool: (T) => {
      const { W, D, H, F } = T;
      T.block('win', W, D * 0.36, 0, F - D * 0.18, 0, H, 0xf0e2c8, 0xb5533c);
      for (const e of [-1, 1]) T.block('win', W * 0.18, D * 0.62, e * W * 0.4, -D * 0.18, 0, H - 3.2, 0xf0e2c8, 0xb5533c);
      T.box(W * 0.14, H + 4, 3, 0, 0, F - 1, 0xb5533c);
      T.roofSign('rajagiriSchool', 3.6, 0, H + 4, F - 1, W * 0.6);
    },
    kinfra: (T) => {
      const { W, H, F } = T;
      for (const e of [-1, 1]) T.box(1.6, H - T.sink, 1.6, e * (W / 2 - 0.8), T.sink, 0, 0xe4e6e6);
      T.box(W, 2.6, 1.4, 0, H - 2.4, 0, 0x1f5a94);
      T.sign('kinfra', 1.3, 0, H - 0.5, 0.95, { both: false });
      T.sign('kinfraSub', 0.75, 0, H - 1.7, 0.95, { w: W * 0.9 });
      T.box(W * 0.3, 0.1, 0.1, -W * 0.3, 1, F, 0xc23a34);
    },
    blueberry: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D, 0, 0, 0, 10, 0x9ba0a4, 0xc9cccd);
      T.block('glass', W * 0.7, 0.6, 0, F, 0.5, 4, 0x6f7f86, 0xc9cccd);
      const [w, d] = [W * 0.92, D * 0.86];
      T.block('bal', w, d, 0, 0, 10, H, 0xf0f4f8, 0x2c62b4);
      // Bright blue bands up the white tower
      for (const x of [-0.38, -0.02, 0.36]) for (const e of [-1, 1]) T.box(w * 0.14, H - 9, 0.8, x * w, 10, e * (d / 2 + 0.1), x ? 0x2c62b4 : 0x4f8fd8);
      for (const z of [-0.3, 0.1, 0.4]) for (const e of [-1, 1]) T.box(0.8, H - 9, d * 0.13, e * (w / 2 + 0.1), 10, z * d, 0x2c62b4);
      T.box(w * 0.4, 4, d * 0.5, 0, H, 0, 0x2c62b4);
      T.wallSign('blueberry', 1.7, 0, 8.6, F, W * 0.9, 0x2c62b4);
      T.sideSigns('blueberry', 1.9, 8.4, W, D, 0, 0x2c62b4);
    },
    callyb: (T) => {
      const { W, D, H, F } = T;
      T.block('band', W, D, 0, 0, 0, H, 0x6e7377, 0x1b1c20);
      T.box(W, 2.6, 0.7, 0, H - 2.4, F + 0.1, 0x1b1c20);
      T.wallSign('callyb', 1.9, 0, H - 1.1, F + 0.3);
      T.sideSigns('callyb', 2, H - 1.8);
    },
    clarion: (T) => {
      const { W, D, H, F } = T;
      T.block('glass', W, D, 0, 0, 0, 7, 0x8b9aa3, 0xdfe2e2);
      T.block('win', W * 0.94, D * 0.92, 0, 0, 7, H, 0xf3f3ef, 0xe2e3e0);
      T.block('glass', W * 0.24, 0.8, -W * 0.3, F - D * 0.04, 8, H - 1, 0x5c8fb3, 0xe2e3e0);
      T.wallSign('clarion', 1.9, W * 0.12, H - 2, F, W * 0.7, 0xf7f7f4);
      T.wallSign('khayal', 1.5, W * 0.12, H - 4.6, F, W * 0.5, 0xf7f7f4);
      T.sideSigns('clarion', 2.4, H - 2.2, W, D, 0, 0xf7f7f4);
    },
    geo: (T) => office(T, 'band', 0xe6e9ea, 0xc9ced0, ['geo']),
    courtyard: (T) => {
      const { W, D, H, F } = T;
      T.block('glass', W * 0.92, D * 0.8, 0, 0, 0, 8, 0x8ea7b4, 0xcdbf9f);
      // Cream slab with upright strips of blue glass
      const [w, d, z] = [W * 0.74, 21, F - 22];
      T.block('win', w, d, 0, z, 8, H, 0xdccca8, 0xd0bf99);
      for (const x of [-0.5, -0.17, 0.2, 0.5]) T.block('glass', x === 0.2 ? 5 : 3.4, d + 1, x * w, z, 8, H + 1, 0x3f73a0, 0xe8ecee);
      T.box(w * 0.5, 4, d * 0.7, 0, H, z, 0xe8ecee);
      T.box(w * 0.33, 6, 0.4, w * 0.02, H - 5.6, z + d / 2 + 0.2, 0x3b2f2a);
      T.sign('courtyard', 3, w * 0.02, H - 1.9, z + d / 2 + 0.75);
      T.sign('marriott', 1.3, w * 0.02, H - 4.4, z + d / 2 + 0.75);
      T.sideSigns('courtyard', 3, H - 3, w + 5, d, z, 0x3b2f2a);
      T.wallSign('courtyard', 1.8, 0, 6.3, D * 0.4, W * 0.4, 0x3b2f2a);
    },
    wtca: (T) => office(T, 'glass', 0x5f8ca6, 0xdfe3e4, ['wtc'], 4),
    wtcb: (T) => office(T, 'glass', 0x5f8ca6, 0xdfe3e4, ['wtc'], 4),
    athulya: (T) => office(T, 'band', 0xe9e4d6, 0xb9a98a, ['athulya'], 4),
    thapasya: (T) => office(T, 'band', 0xe9e4d6, 0xb9a98a, ['thapasya'], 4),
    tcsa: (T) => office(T, 'band', 0xe3d2b8, 0xc9b694, ['tcs', 'tcsLong'], 5),
    tcsb: (T) => office(T, 'band', 0xe3d2b8, 0xc9b694, ['tcs'], 5),
    ibs: (T) => office(T, 'win', 0xd8b48e, 0xb98f66, ['ibs'], 3.6),
    naviq: (T) => office(T, 'glass', 0x5fa3ab, 0xe6eaea, ['naviq'], 2.6),
    box1: (T) => office(T, 'band', 0xf0f1ef, 0x9aa7ae, ['carnival']),
    box2: (T) => office(T, 'win', 0xdfe6ea, 0x8fa1ab, ['wipro']),
    lulu2: (T) => {
      office(T, 'glass', 0x5d8f9c, 0xe3e8e6, ['lulu2', 'ibm'], 5);
      T.fins(9, T.W, 5, T.H, T.F + 0.3, 0xe3e8e6, 0.7, 0.9);
    },
    lulu1: (T) => {
      office(T, 'glass', 0x5d8f9c, 0xe3e8e6, ['lulu1', 'epiuse'], 4);
      T.fins(7, T.W, 5, T.H, T.F + 0.3, 0xe3e8e6, 0.6, 0.9);
    },
  };

  const root = new THREE.Group();
  root.name = 'pink-landmarks';
  const parts = new Map<number, { batch: GeoBatch; from: number; to: number }>();
  for (const s of plan.sites) {
    const look = LOOKS[s.site.key];
    if (!look) throw new Error(`No look for the landmark "${s.site.key}"`);
    const i = Math.floor(s.c / GROUP_M);
    const p = parts.get(i) ?? { batch: new GeoBatch(), from: Infinity, to: -Infinity };
    parts.set(i, p);
    [p.from, p.to] = [Math.min(p.from, s.c), Math.max(p.to, s.c)];
    look(tools(p.batch, s));
  }
  const groups = [...parts.values()].map((p) => {
    const group = p.batch.build(site.mats, ['signs']);
    root.add(group);
    return { group, from: p.from, to: p.to };
  });

  return {
    group: root,
    update: (c) => {
      for (const g of groups) g.group.visible = c > g.from - VIEW_M && c < g.to + VIEW_M;
    },
    setWeather: (mode, wet) => site.setWeather(mode, wet),
    dispose: () => {
      groups.forEach((g) => disposeGroup(g.group));
      site.dispose();
    },
  };
}
