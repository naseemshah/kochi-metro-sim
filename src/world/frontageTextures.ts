// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Everything painted for the front row: one layered texture for walls, windows, roofs and ground, and
 * one sheet of lettering for the boards. All of it is drawn in code. Colours that differ from building
 * to building come from the vertices, so most layers here are nearly white.
 */
import * as THREE from 'three';
import { LAYER as BASE, LAYER_PX, PAINT, fill, makeLayerTexture, speckle, type Painter } from './infillModels';
import type { FrontageData } from './frontagePlan';

const NAMES = [
  'plaster', 'tile', 'terrace', 'sheet', 'window', 'door', 'shutter', 'shopfront', 'glazing', 'dark', 'paving',
  'slider', 'curtain', 'ribbon', 'clothes', 'office', 'cladding', 'concrete', 'laterite', 'pavers', 'soil', 'leaves',
  'archwin', 'louvre', 'flat', 'rail', 'lattice', 'gate', 'jali', 'ad0', 'ad1', 'ad2', 'ad3', 'ad4', 'ad5',
] as const;
export type LayerName = (typeof NAMES)[number];
export const FRONT_LAYER = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<LayerName, number>;
/** From here on, up to `ad0`, dark alpha means a hole instead of an unlit spot. */
export const FIRST_CUT = FRONT_LAYER.rail;
export const LAST_CUT = FRONT_LAYER.jali;
export const AD_COUNT = 6;

/** Metres covered by one repeat of the layers that tile; the others fit their panel. */
export const FRONT_REPEAT: Partial<Record<LayerName, number>> = {
  plaster: 4, tile: 2.6, terrace: 5, sheet: 2.4, paving: 6, cladding: 2.4, concrete: 4, laterite: 1.6, pavers: 2, soil: 7, leaves: 1.6,
  flat: 1, rail: 1.2, lattice: 2, jali: 1.2,
};

const S = LAYER_PX;

function glassFill(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, top: string, foot: string): void {
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, foot);
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
}

const own: Partial<Record<LayerName, Painter>> = {
  /** Painted plaster: damp patches and a few short runs of black mould below ledges. */
  plaster: (c, _m, rnd) => {
    fill(c, '#f3f1ec');
    for (let i = 0; i < 26; i++) {
      const [x, y, r] = [rnd() * S, rnd() * S, 18 + rnd() * 46];
      // Drawn again across the edges, so that repeats join
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        g.addColorStop(0, i % 3 ? 'rgba(120,116,102,0.07)' : 'rgba(255,255,255,0.12)');
        g.addColorStop(1, 'rgba(120,116,102,0)');
        c.fillStyle = g;
        c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
    for (let i = 0; i < 9; i++) fill(c, 'rgba(70,72,66,0.05)', rnd() * S, rnd() * S * 0.6, 1 + rnd() * 3, 20 + rnd() * 60);
  },
  /** Two sliding panes in aluminium under a row of small ones. */
  slider: (c, m, rnd) => {
    fill(c, '#e6e4de');
    fill(c, '#9a9fa2', 8, 8, 240, 240);
    for (const [x, y, w, h] of [[14, 14, 111, 46], [131, 14, 111, 46], [14, 68, 111, 174], [131, 68, 111, 174]]) {
      glassFill(c, x, y, w, h, '#2c3d47', '#4b626c');
      fill(m, '#ffffff', x, y, w, h);
      fill(c, `rgba(205,196,176,${0.1 + 0.35 * rnd()})`, x, y + h * 0.1, w * (0.2 + 0.5 * rnd()), h * 0.9);
    }
    for (let x = 22; x < 244; x += 18) {
      fill(c, 'rgba(228,226,218,0.75)', x, 68, 2, 174);
      fill(m, '#777777', x, 68, 2, 174);
    }
  },
  /** Reflecting glass in a thin frame; takes the building's glass colour. */
  curtain: (c, m, rnd) => {
    fill(c, '#5d666b');
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const [x, y, w] = [i * 85.3 + 2, j * 85.3 + 2, 81.3];
        const v = 196 + rnd() * 50;
        glassFill(c, x, y, w, w, `rgb(${v},${v},${v})`, `rgb(${v * 0.66},${v * 0.68},${v * 0.7})`);
        fill(m, rnd() > 0.35 ? '#ffffff' : '#262626', x, y, w, w);
      }
    }
  },
  /** One storey of an office: a strip of windows between plain bands. */
  ribbon: (c, m, rnd) => {
    fill(c, '#efede7');
    for (let i = 0; i < 4; i++) {
      glassFill(c, i * 64 + 2, 58, 60, 132, '#263842', '#47606b');
      fill(m, rnd() > 0.3 ? '#ffffff' : '#1c1c1c', i * 64 + 2, 58, 60, 132);
      if (rnd() > 0.4) fill(c, 'rgba(222,216,200,0.45)', i * 64 + 2, 58, 60, 24 + rnd() * 60);
    }
    fill(c, 'rgba(30,30,30,0.28)', 0, 50, S, 8);
  },
  /** A lit shop with goods hanging and folded. */
  clothes: (c, m, rnd) => {
    fill(c, '#cfc7b8');
    fill(m, '#8a8a8a');
    const goods = ['#b3261e', '#f2b705', '#2b6cb0', '#e9e4d4', '#c2255c', '#2f7d5b', '#6b4aa0', '#f0f0ee', '#20242c'];
    for (const y of [34, 128]) {
      fill(c, '#7d8387', 10, y, 236, 4);
      for (let x = 12; x < 240; x += 13 + rnd() * 5) fill(c, goods[Math.floor(rnd() * goods.length)], x, y + 4, 11, 48 + rnd() * 24);
    }
    fill(c, '#fbfaf0', 20, 10, 216, 8);
    fill(m, '#ffffff', 20, 10, 216, 8);
    fill(c, '#8b6b48', 0, 216, S, 40);
    fill(m, '#303030', 0, 216, S, 40);
  },
  /** Glass doors of a bank, clinic or office at street level. */
  office: (c, m, rnd) => {
    glassFill(c, 0, 0, S, S, '#4c5f69', '#2b3a42');
    fill(m, '#b0b0b0');
    fill(c, 'rgba(244,240,226,0.55)', 20, 16, 216, 12);
    fill(m, '#ffffff', 20, 16, 216, 12);
    for (let i = 0; i < 4; i++) fill(c, `rgba(214,204,184,${0.18 + 0.2 * rnd()})`, 14 + i * 60, 120 + rnd() * 30, 34, 100);
    fill(c, 'rgba(255,255,255,0.32)', 0, 128, S, 16);
    for (const x of [0, 82, 168, S - 7]) {
      fill(c, '#c9cdcf', x, 0, 7, S);
      fill(m, '#000000', x, 0, 7, S);
    }
    fill(c, '#c9cdcf', 0, 56, S, 6);
  },
  /** Metal panels with open joints. */
  cladding: (c, _m, rnd) => {
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const v = 226 + rnd() * 18;
        fill(c, `rgb(${v},${v},${v})`, i * 128, j * 128, 128, 128);
        fill(c, 'rgba(18,20,22,0.55)', i * 128, j * 128, 128, 3);
        fill(c, 'rgba(18,20,22,0.55)', i * 128, j * 128, 3, 128);
      }
    }
    speckle(c, rnd, 80, 6, 0.04);
  },
  concrete: (c, _m, rnd) => {
    fill(c, '#a7a49b');
    speckle(c, rnd, 1200, 7, 0.09);
    for (let y = 0; y < S; y += 64) fill(c, 'rgba(50,48,42,0.25)', 0, y, S, 2);
    for (let i = 0; i < 18; i++) fill(c, `rgba(52,50,44,${0.03 + 0.05 * rnd()})`, rnd() * S, 0, 3 + rnd() * 14, S);
  },
  /** Cut laterite blocks with dark joints and moss. */
  laterite: (c, _m, rnd) => {
    fill(c, '#5a4a3c');
    for (let j = 0; j < 6; j++) {
      for (let i = -1; i < 4; i++) {
        const v = 0.82 + rnd() * 0.3;
        fill(c, `rgb(${176 * v},${112 * v},${78 * v})`, i * 64 + (j % 2) * 32 + 2, j * 42.7 + 2, 60, 38.7);
      }
    }
    speckle(c, rnd, 900, 6, 0.16);
  },
  /** Interlocking pavers. */
  pavers: (c, _m, rnd) => {
    fill(c, '#7b756c');
    for (let j = 0; j < 16; j++) {
      for (let i = -1; i < 8; i++) {
        const v = 0.86 + rnd() * 0.22;
        const red = (i + j) % 5 === 0;
        fill(c, red ? `rgb(${160 * v},${106 * v},${88 * v})` : `rgb(${168 * v},${160 * v},${148 * v})`, i * 32 + (j % 2) * 16 + 1, j * 16 + 1, 30, 14);
      }
    }
    speckle(c, rnd, 500, 7, 0.08);
  },
  soil: (c, _m, rnd) => {
    fill(c, '#96775a');
    speckle(c, rnd, 2600, 6, 0.13);
    for (let i = 0; i < 26; i++) {
      const [x, y, r] = [40 + rnd() * 176, 40 + rnd() * 176, 10 + rnd() * 28];
      const tone = ['150,100,66', '92,84,58', '176,150,118'][Math.floor(rnd() * 3)];
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${tone},0.4)`);
      g.addColorStop(1, `rgba(${tone},0)`);
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  },
  leaves: (c, _m, rnd) => {
    fill(c, '#2c4420');
    for (let i = 0; i < 1500; i++) {
      const v = 0.6 + rnd() * 0.9;
      fill(c, `rgb(${74 * v},${112 * v},${48 * v})`, rnd() * S, rnd() * S, 4 + rnd() * 9, 3 + rnd() * 6);
    }
  },
  archwin: (c, m) => {
    fill(c, '#f4f1ea');
    const shape = (k: CanvasRenderingContext2D, pad: number, colour: string): void => {
      k.fillStyle = colour;
      k.beginPath();
      k.moveTo(46 + pad, S - 10 - pad);
      k.lineTo(46 + pad, 112);
      k.quadraticCurveTo(50 + pad, 34 + pad, 128, 12 + pad);
      k.quadraticCurveTo(206 - pad, 34 + pad, 210 - pad, 112);
      k.lineTo(210 - pad, S - 10 - pad);
      k.fill();
    };
    shape(c, 0, '#b9b2a2');
    shape(c, 12, '#2e3e4c');
    shape(m, 12, '#ffffff');
    for (const [x, y, w, h] of [[124, 24, 8, 212], [58, 112, 140, 7], [58, 176, 140, 7]]) fill(c, '#d6d0c2', x, y, w, h);
  },
  louvre: (c, _m) => {
    fill(c, '#e8e5dc');
    fill(c, '#4f565a', 14, 14, 228, 228);
    for (let y = 18; y < 240; y += 17) {
      fill(c, '#b4babd', 18, y, 220, 9);
      fill(c, '#7d8589', 18, y + 9, 220, 3);
    }
  },
  flat: (c) => fill(c, '#ffffff'),
  /** Upright bars between two rails. */
  rail: (c, m) => {
    fill(c, '#ffffff');
    for (let x = 6; x < S; x += 32) fill(m, '#ffffff', x, 0, 7, S);
    for (const y of [0, S - 26]) fill(m, '#ffffff', 0, y, S, 14);
  },
  lattice: (c, m) => {
    fill(c, '#ffffff');
    m.strokeStyle = '#ffffff';
    m.lineWidth = 13;
    m.beginPath();
    for (const [x0, y0, x1, y1] of [[0, 0, S, S], [S, 0, 0, S], [0, 0, S, 0], [0, S, S, S], [0, 0, 0, S], [S, 0, S, S]]) {
      m.moveTo(x0, y0);
      m.lineTo(x1, y1);
    }
    m.stroke();
  },
  gate: (c, m) => {
    fill(c, '#ffffff');
    fill(m, '#ffffff', 0, S - 78, S, 78);
    fill(c, '#d5d5d5', 0, S - 74, S, 5);
    for (let x = 2; x < S; x += 21) fill(m, '#ffffff', x, 14, 8, S);
    for (const y of [34, 110]) fill(m, '#ffffff', 0, y, S, 10);
    for (const x of [0, 120, S - 14]) fill(m, '#ffffff', x, 14, 14, S);
  },
  /** Pierced concrete blocks. */
  jali: (c, m) => {
    fill(c, '#e9e5da');
    fill(m, '#ffffff');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (const [x, y] of [[8, 8], [36, 8], [8, 36], [36, 36]]) fill(m, '#000000', i * 64 + x, j * 64 + y, 20, 20);
  },
};

/** Invented adverts: ground, ink, large words, small words. */
const ADS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['#7a1431', '#ffd98a', 'WEDDING GOLD', 'new season collection'],
  ['#0f5f8c', '#ffffff', 'SKY HOMES', '2 & 3 BHK flats by the metro'],
  ['#f2b705', '#1d1d1d', 'MONSOON SALE', 'home appliances'],
  ['#1f7a4d', '#ffffff', 'ADMISSIONS OPEN', 'engineering · commerce · nursing'],
  ['#d9480f', '#fff6e0', 'BIRIYANI', 'family restaurant · next left'],
  ['#e8edf2', '#23307a', 'SMILE CLINIC', 'open every day'],
];
ADS.forEach(([back, ink, big, small], i) => {
  own[`ad${i}` as LayerName] = (c, m, rnd) => {
    fill(c, back);
    fill(m, '#9a9a9a');
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.beginPath();
    c.arc(200, 60 + rnd() * 60, 86, 0, 7);
    c.fill();
    c.fillStyle = ink;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    big.split(' ').forEach((word, k) => {
      c.font = '900 52px Inter, Arial, sans-serif';
      c.fillText(word, 16, 82 + k * 54, S - 32);
    });
    c.font = '600 19px Inter, Arial, sans-serif';
    c.fillText(small, 17, 214, S - 34);
  };
});

export function makeFrontTexture(): THREE.DataArrayTexture {
  return makeLayerTexture(NAMES.map((n) => own[n] ?? PAINT[BASE[n as keyof typeof BASE]]), 7100);
}

// --- Lettering --------------------------------------------------------------------------------------

/** Words of a trade in the notes, and what the invented boards of that trade say. No real shop is named. */
const TRADES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/bak|cake|sweet/, ['BAKERY & COOL BAR', 'FRESH BAKES · CAKES', 'ബേക്കറി']],
  [/two.?wheel|scooter|bike|motorcy/, ['TWO WHEELERS', 'SCOOTERS · SERVICE']],
  [/tyre|wheel/, ['TYRES · WHEEL ALIGNMENT', 'TYRE CARE']],
  [/jewel|gold loan/, ['GOLD & DIAMONDS', 'JEWELLERS']],
  [/bank|financ|\batm\b|loan|insur/, ['BANK · ATM', 'FINANCE', 'INSURANCE']],
  [/furnit|sofa|mattress|interior|decor|home store|kitchen/, ['FURNITURE', 'HOME FURNISHING']],
  [/medical|pharm|drug/, ['MEDICALS', 'PHARMACY 24 HRS', 'മെഡിക്കൽസ്']],
  [/clinic|dent|\blab|\bscan|\beye|hospital|ayur/, ['CLINIC', 'DENTAL CARE', 'LABORATORY · SCANS']],
  [/restaur|hotel|biri|food|cafe|coffee|\btea|juice|snack|meal|\beat/, ['RESTAURANT', 'HOTEL · MEALS READY', 'ഹോട്ടൽ', 'CAFE', 'TEA · SNACKS']],
  [/\bcars?\b|\bauto|vehicle|truck/, ['CARS', 'PRE-OWNED CARS', 'CAR ACCESSORIES', 'AUTO CARE']],
  [/spare|battery|garage|workshop|service/, ['AUTO SPARES', 'BATTERIES', 'WORKSHOP']],
  [/\btile|sanit|granite|marble|bath/, ['TILES & SANITARY', 'GRANITE · MARBLE']],
  [/hardware|paint|build|cement|steel|metal|plywood|glass/, ['HARDWARE & PAINTS', 'PLYWOOD · GLASS', 'BUILDING MATERIALS']],
  [/textile|cloth|uniform|fashion|saree|garment|boutique|tailor/, ['TEXTILES', 'FASHIONS', 'വസ്ത്രങ്ങൾ', 'BOUTIQUE']],
  [/mobile|phone|computer|laptop/, ['MOBILES', 'COMPUTERS · SALES & SERVICE']],
  [/electr|appliance|light|fan/, ['ELECTRICALS', 'LIGHTS & FANS', 'HOME APPLIANCES']],
  [/super|market|grocer|provision|store|veg|fruit|milk|fish|meat/, ['SUPER MARKET', 'VEGETABLES & FRUITS', 'STORES', 'പച്ചക്കറി']],
  [/book|stationer|print|photo|copy/, ['BOOKS & STATIONERY', 'PRINT · PHOTOSTAT']],
  [/optic|spect/, ['OPTICALS']],
  [/shoe|footwear|\bbag/, ['FOOTWEAR', 'BAGS & SHOES']],
  [/salon|beauty|\bspa\b|gym|fitness/, ['BEAUTY PARLOUR', 'FITNESS CENTRE']],
  [/travel|tour|courier|cargo/, ['TOURS & TRAVELS', 'COURIER · CARGO']],
  [/school|coach|academ|educat|tuition|train/, ['ACADEMY', 'COACHING CENTRE']],
  [/petrol|fuel/, ['PETROL · DIESEL']],
  [/\bbar\b|wine|liquor|toddy/, ['BAR · RESTAURANT']],
  [/office|corporate|software/, ['BUSINESS CENTRE', 'OFFICES']],
  [/temple|church|mosque|pray/, ['']],
];
/** For shops whose trade was not noted. */
const COMMON = ['STORES', 'MEDICALS', 'BAKERY & COOL BAR', 'MOBILES', 'TEXTILES', 'ELECTRICALS', 'HARDWARE & PAINTS', 'OPTICALS', 'FOOTWEAR', 'BOOKS & STATIONERY', 'TOURS & TRAVELS', 'CAFE', 'ബേക്കറി', 'FASHIONS'];

/** The board of a shop: from the noted trades in turn, else any common one. `roll` is in [0, 1). */
export function boardText(trade: string | undefined, index: number, roll: number): string {
  const found = (trade ?? '').toLowerCase().split(/[,;/]+| and /).map((w) => w.trim()).filter(Boolean)
    .map((w) => TRADES.find(([re]) => re.test(w))?.[1]).filter((v): v is readonly string[] => !!v);
  const known = index < Math.max(found.length, roll < 0.5 ? found.length * 2 : 0);
  const list = found.length && known ? found[index % found.length] : COMMON;
  return list[Math.floor(roll * 7919) % list.length];
}

export interface Lettering {
  texture: THREE.CanvasTexture;
  /** Where some words are on the sheet, and how wide they are for their height. */
  find(text: string): { u0: number; v0: number; u1: number; v1: number; aspect: number } | null;
}

const ROW_PX = 80;
const SHEET_PX = 2048;

/** White words on black: the board's colour comes from the building, the ink is chosen to stand out. */
export function makeLettering(data: FrontageData): Lettering {
  const words = [...new Set([
    ...TRADES.flatMap(([, list]) => list), ...COMMON,
    ...data.buildings.map((b) => (b.n ?? '').toUpperCase()),
  ])].filter(Boolean);
  const font = `800 56px Inter, Arial, "Noto Sans Malayalam", "Malayalam MN", sans-serif`;
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  c.font = font;
  const at = new Map<string, { x: number; row: number; w: number }>();
  let [x, row] = [0, 0];
  for (const text of words) {
    const w = Math.min(SHEET_PX - 4, Math.ceil(c.measureText(text).width) + 20);
    if (x + w > SHEET_PX) {
      x = 0;
      row++;
    }
    at.set(text, { x, row, w });
    x += w;
  }
  canvas.width = SHEET_PX;
  canvas.height = Math.max(64, (row + 1) * ROW_PX);
  c.fillStyle = '#000';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.font = font;
  c.fillStyle = '#fff';
  c.textBaseline = 'middle';
  for (const [text, p] of at) c.fillText(text, p.x + 10, p.row * ROW_PX + ROW_PX / 2 + 2, p.w - 20);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return {
    texture,
    find: (text) => {
      const p = at.get(text);
      if (!p) return null;
      const H = canvas.height;
      return { u0: p.x / SHEET_PX, u1: (p.x + p.w) / SHEET_PX, v0: 1 - ((p.row + 1) * ROW_PX) / H, v1: 1 - (p.row * ROW_PX) / H, aspect: p.w / ROW_PX };
    },
  };
}
