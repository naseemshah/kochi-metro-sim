// SPDX-License-Identifier: GPL-3.0-or-later
//
// Named buildings beside the line: Ginger hotel and Njalakam Juma Masjid at Kalamassery, Kinder
// Hospital at Pathadipalam, the ibis hotel and Centre Square Mall on MG Road, and the Malayala
// Manorama office at Manorama Junction.
//
// Ground plans are OpenStreetMap outlines (ODbL). Looks follow photographs, with heights and hidden
// sides estimated. Signs are redrawn here to resemble the real ones; no logo file is copied.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { GeoBatch, at, seededRandom } from './geoKit';
import {
  SiteMaterials, edgesOf, facing, grain, grow, panel, roof, slab, walls, word, zonesFor,
  type Ctx, type Edge, type Pt, type Zone,
} from './siteKit';
import type { MallSystem } from './malls';

const GINGER: Pt[] = [
  [-3460.6, 7125.2], [-3474.3, 7191.6], [-3479.1, 7193.5], [-3481.6, 7156.1], [-3478.1, 7142.5], [-3479.0, 7135.4],
  [-3471.7, 7129.6], [-3470.3, 7123.3],
];
const MASJID: Pt[] = [[-3529.3, 7227.5], [-3507.4, 7236.4], [-3513.6, 7247.7], [-3536.3, 7240.9]];
const KINDER: Pt[] = [
  [-3662.2, 7982.0], [-3660.6, 8020.8], [-3635.7, 8019.8], [-3634.8, 8040.0], [-3686.4, 8042.1], [-3688.8, 7983.1],
];
const IBIS: Pt[] = [[-7312.5, 14343.2], [-7308.6, 14376.1], [-7275.3, 14372.1], [-7279.2, 14339.2]];
const CENTRE_SQUARE: Pt[] = [
  [-7270.3, 14692.5], [-7260.3, 14679.6], [-7248.5, 14677.2], [-7248.9, 14669.7], [-7223.5, 14665.6], [-7220.8, 14684.0],
  [-7205.6, 14681.5], [-7200.3, 14706.6], [-7219.9, 14707.5], [-7237.9, 14713.3], [-7249.9, 14717.8], [-7258.4, 14723.0],
  [-7266.8, 14732.4], [-7270.9, 14739.8], [-7273.9, 14747.2], [-7274.9, 14756.4], [-7276.3, 14766.1], [-7301.9, 14770.5],
  [-7309.1, 14723.8], [-7294.5, 14722.4], [-7296.6, 14713.4], [-7282.8, 14710.5], [-7275.6, 14700.6],
];
const MANORAMA: Pt[] = [[-6012.4, 16098.6], [-6001.5, 16130.2], [-5981.2, 16123.2], [-5992.0, 16091.6]];

export function brandZones(): Zone[] {
  return zonesFor([GINGER, MASJID, KINDER, IBIS, CENTRE_SQUARE, MANORAMA]);
}

// --- Signs ------------------------------------------------------------------------------------------------

const IBIS_RED = '#e0101f';

const ibisRoof = (ctx: Ctx): void => {
  word(ctx, 'ibis', 14, 206, '900 236px "Arial Rounded MT Bold", Nunito, Arial, sans-serif', IBIS_RED, -4);
  word(ctx, 'HOTEL', 486, 206, '800 128px "Arial Rounded MT Bold", Arial, sans-serif', IBIS_RED, 8);
};

const ibisPillow = (ctx: Ctx): void => {
  ctx.fillStyle = IBIS_RED;
  ctx.beginPath();
  // A cushion: corners out, sides drawn in a little
  ctx.moveTo(12, 20);
  ctx.quadraticCurveTo(128, 34, 244, 12);
  ctx.quadraticCurveTo(228, 128, 246, 242);
  ctx.quadraticCurveTo(128, 226, 14, 246);
  ctx.quadraticCurveTo(30, 128, 12, 20);
  ctx.fill();
  word(ctx, 'ibis', 46, 164, '900 100px "Arial Rounded MT Bold", Nunito, Arial, sans-serif', '#ffffff', -1);
};

const gingerSign = (ctx: Ctx): void => {
  word(ctx, 'G', 10, 140, '700 156px Georgia, "Times New Roman", serif', '#cf3a1e');
  word(ctx, 'INGER', 142, 140, '700 124px Georgia, "Times New Roman", serif', '#cf3a1e', 10);
};

const kinderSign = (ctx: Ctx): void => {
  // Red crescent cradling a small blue figure
  ctx.fillStyle = '#d8232e';
  ctx.beginPath();
  ctx.moveTo(120, 18);
  ctx.bezierCurveTo(14, 30, -6, 150, 84, 236);
  ctx.bezierCurveTo(52, 160, 60, 74, 120, 18);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(144, 56, 24, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#1f5fa8';
  ctx.beginPath();
  ctx.moveTo(96, 236);
  ctx.bezierCurveTo(200, 214, 214, 130, 150, 92);
  ctx.bezierCurveTo(168, 150, 134, 190, 96, 236);
  ctx.fill();
  word(ctx, 'KINDER', 240, 128, '900 128px Arial, sans-serif', '#d8232e', 4);
  word(ctx, 'HOSPITALS', 244, 216, '700 78px Arial, sans-serif', '#1f5fa8', 7);
};

/** Ring of folded petals over the mall's name. */
const centreSquareSign = (text: string, mark: boolean) => (ctx: Ctx): void => {
  if (mark) {
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.translate(384, 196);
      ctx.rotate((i / 5) * Math.PI * 2 - 0.3);
      ctx.fillStyle = i % 2 ? '#c9287f' : '#e0559b';
      ctx.beginPath();
      ctx.moveTo(-58, -70);
      ctx.lineTo(8, -164);
      ctx.lineTo(74, -104);
      ctx.lineTo(18, -48);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8f1a5b';
      ctx.beginPath();
      ctx.moveTo(8, -164);
      ctx.lineTo(74, -104);
      ctx.lineTo(24, -108);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  word(ctx, 'Centre Square' + (mark ? '' : ' Mall'), 12, mark ? 480 : 104, `700 ${mark ? 96 : 84}px Georgia, "Times New Roman", serif`, text, mark ? 2 : 3);
};

const manoramaMl = (ctx: Ctx): void => {
  ctx.fillStyle = '#26303f';
  ctx.textAlign = 'center';
  ctx.font = '800 112px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
  ctx.strokeStyle = '#26303f';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  for (const [t, x, w] of [['മലയാള', 262, 460], ['മനോരമ', 800, 430]] as const) {
    ctx.fillText(t, x, 116, w);
    ctx.strokeText(t, x, 116, w);
  }
  // Shield with two bearers, simplified, between the words
  ctx.beginPath();
  ctx.moveTo(520, 22);
  ctx.lineTo(560, 22);
  ctx.quadraticCurveTo(562, 92, 540, 112);
  ctx.quadraticCurveTo(518, 92, 520, 22);
  ctx.fill();
  for (const x of [502, 578]) ctx.fillRect(x - 6, 40, 12, 72);
};

export const board = (text: string, bg: string, fg: string, font: string) => (ctx: Ctx): void => {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, ctx.canvas.width - 16, ctx.canvas.height - 16);
  ctx.font = font;
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, ctx.canvas.width / 2, ctx.canvas.height / 2 + 4, ctx.canvas.width - 40);
};

// --- Walls ------------------------------------------------------------------------------------------------

/** Rows of windows on a plain wall. One tile is one storey high and `cols` windows wide. */
export function windowWall(
  wall: string, cols: number, lit: boolean, seed: number,
  o: { w?: number; h?: number; frame?: string; hood?: string; pane?: string; stagger?: boolean; rows?: number } = {}
): (ctx: Ctx) => void {
  const rows = o.rows ?? 4;
  return (ctx) => {
    const rand = seededRandom(seed);
    ctx.fillStyle = lit ? '#000' : wall;
    ctx.fillRect(0, 0, 256, 256);
    if (!lit) grain(ctx, 256, 256, 160, 0.03, seed);
    const cw = 256 / cols;
    const rh = 256 / rows;
    const w = cw * (o.w ?? 0.5);
    const h = rh * (o.h ?? 0.5);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = i * cw + (cw - w) / 2 + (o.stagger && j % 2 ? cw * 0.22 : 0);
        const y = j * rh + (rh - h) / 2;
        const on = rand() > 0.5;
        if (!lit) {
          ctx.fillStyle = o.frame ?? '#f4f2ec';
          ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
          if (o.hood) {
            ctx.fillStyle = o.hood;
            ctx.fillRect(x - 5, y - 9, w + 10, 6);
            ctx.fillStyle = 'rgba(0,0,0,0.25)';
            ctx.fillRect(x - 3, y - 3, w + 6, 3);
          }
        }
        ctx.fillStyle = lit ? (on ? '#ffdca0' : '#050505') : (o.pane ?? '#33424e');
        ctx.fillRect(x, y, w, h);
      }
    }
  };
}

/** Upright glass and metal strips in blues, greys and black, as on the MG Road front of the mall. */
function mosaic(lit: boolean): (ctx: Ctx) => void {
  return (ctx) => {
    const rand = seededRandom(77);
    const cols = ['#24405f', '#2f5478', '#1a2a3c', '#4a6f92', '#141b24', '#8d979e', '#335d86'];
    ctx.fillStyle = '#0c1116';
    ctx.fillRect(0, 0, 512, 512);
    for (let j = 0; j < 8; j++) {
      for (let i = 0; i < 24; i++) {
        const y = j * 64 + (i % 2) * 22 - 11;
        const c = cols[Math.floor(rand() * cols.length)];
        ctx.fillStyle = lit ? (rand() > 0.72 ? '#ffe0a8' : '#06090d') : c;
        ctx.fillRect(i * 21.33 + 1, y + 1, 19.5, 62);
      }
    }
  };
}

/** Pointed arches with blue panes between slim piers; one tile is one bay. */
function arches(lit: boolean): (ctx: Ctx) => void {
  return (ctx) => {
    ctx.fillStyle = lit ? '#000' : '#eeebe2';
    ctx.fillRect(0, 0, 128, 256);
    if (!lit) {
      ctx.fillStyle = '#d9d3c4';
      ctx.fillRect(0, 0, 9, 256);
      ctx.fillRect(119, 0, 9, 256);
      ctx.fillStyle = '#c6b98f';
      ctx.fillRect(0, 18, 128, 5);
    }
    const arch = (x: number, y: number, w: number, h: number, c: string) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(x - w / 2, y);
      ctx.lineTo(x - w / 2, y - h * 0.55);
      ctx.quadraticCurveTo(x - w / 2, y - h * 0.88, x, y - h);
      ctx.quadraticCurveTo(x + w / 2, y - h * 0.88, x + w / 2, y - h * 0.55);
      ctx.lineTo(x + w / 2, y);
      ctx.fill();
    };
    if (!lit) arch(64, 232, 88, 196, '#c9bfa6');
    arch(64, 232, 74, 180, lit ? '#ffe3b0' : '#3f6f93');
    ctx.fillStyle = lit ? '#000' : '#eeebe2';
    ctx.fillRect(61, 60, 6, 172);
    ctx.fillRect(27, 150, 74, 5);
  };
}

export function buildBrandSites(spline: TrackSpline): MallSystem {
  const site = new SiteMaterials();
  const { tex, std, lit, letters, glass } = site;
  const wall = (color: string, cols: number, seed: number, o: Parameters<typeof windowWall>[4] = {}) =>
    lit(
      std({ map: tex(256, 256, windowWall(color, cols, false, seed, o), true), emissiveMap: tex(256, 256, windowWall(color, cols, true, seed, o), true), roughness: 0.78 }),
      0, 0.2, 0.75
    );
  const sign = (w: number, h: number, draw: (c: Ctx) => void, night = 1.3) => {
    const map = tex(w, h, draw);
    return lit(std({ map, emissiveMap: map, roughness: 0.5 }), 0.05, 0.3, night);
  };
  const mats = Object.assign(site.mats, {
    // Shared
    roofing: std({ color: 0x8d8c86, roughness: 0.95 }),
    white: std({ color: 0xe9ebe6, roughness: 0.6 }),
    steel: std({ color: 0xaeb5b8, roughness: 0.45, metalness: 0.6 }),
    dark: std({ color: 0x1f2328, roughness: 0.5, metalness: 0.25 }),
    shop: glass('#3b3a34', '#6a5a3a', 5, 1, 7),
    // ibis
    charcoal: wall('#3a3a3f', 4, 11, { w: 0.3, h: 0.42, frame: '#6b6b70', stagger: true }),
    amber: lit(std({ color: 0xb98a2f, roughness: 0.4 }), 0.05, 0.3, 0.8, 0xffb84a),
    red: lit(std({ color: 0xc4121f, roughness: 0.5 }), 0, 0.1, 0.35, 0xc4121f),
    ibisRoof: letters(1024, 256, ibisRoof, 1.8),
    ibisPillow: letters(256, 256, ibisPillow, 1.3),
    // Ginger
    cream: wall('#d9bd92', 4, 21, { w: 0.62, h: 0.46, frame: '#efe2c8', pane: '#4b4a44' }),
    creamPlain: lit(std({ color: 0xdcc39b, roughness: 0.8 }), 0, 0, 0.3, 0xb07a35),
    ginger: letters(832, 176, gingerSign, 1.7),
    // Kinder
    beige: wall('#ddd2bd', 3, 31, { w: 0.42, h: 0.5, frame: '#b9836d', pane: '#3c4650' }),
    beigePlain: std({ color: 0xe0d6c2, roughness: 0.8 }),
    black: glass('#1a2027', '#39424a', 8, 8, 32),
    kinder: letters(872, 256, kinderSign, 1.3),
    // Centre Square
    mosaic: lit(std({ map: tex(512, 512, mosaic(false), true), emissiveMap: tex(512, 512, mosaic(true), true), roughness: 0.25, metalness: 0.4 }), 0, 0.2, 0.7),
    stone: wall('#d8cfc0', 4, 41, { w: 0.34, h: 0.62, frame: '#c4b9a6', pane: '#5a7686' }),
    stonePlain: std({ color: 0xd3c9b8, roughness: 0.8 }),
    mallGlass: glass('#5f8d93', '#c9d3d2', 6, 5, 42),
    csLogo: letters(768, 512, centreSquareSign('#b3202c', true)),
    csWhite: letters(900, 140, centreSquareSign('#f5f7fa', false), 1.4),
    kochi: letters(768, 128, (ctx) => {
      word(ctx, 'I', 10, 118, '900 128px Arial, sans-serif', '#d3141f');
      word(ctx, '♥', 74, 118, '900 128px Arial, sans-serif', '#d3141f');
      word(ctx, 'KOCHI', 222, 118, '900 132px Arial, sans-serif', '#d3141f', 6);
    }, 0.8),
    // Manorama
    office: wall('#e6e5de', 4, 51, { w: 0.6, h: 0.4, rows: 3, frame: '#c8cac6', hood: '#f6f5ef' }),
    manoramaMl: letters(1024, 160, manoramaMl, 0.9),
    manoramaEn: letters(1024, 96, (ctx) => word(ctx, 'MALAYALA MANORAMA', 8, 80, '800 82px Arial, sans-serif', '#1c2432', 3), 0.8),
    week: sign(512, 160, board('THE WEEK', '#a51422', '#f4efe6', '900 104px Georgia, serif')),
    screen: sign(384, 256, board('NEWS', '#0e5f9c', '#eaf6ff', '800 110px Inter, Arial, sans-serif'), 1.5),
    // Masjid
    arches: lit(std({ map: tex(128, 256, arches(false), true), emissiveMap: tex(128, 256, arches(true), true), roughness: 0.7 }), 0, 0.2, 0.6),
    pearl: lit(std({ color: 0xf0ede4, roughness: 0.65 }), 0, 0, 0.16, 0xcfd6c4),
    dome: std({ color: 0x3f6d94, roughness: 0.35, metalness: 0.35 }),
    brass: std({ color: 0xc79f45, roughness: 0.35, metalness: 0.8 }),
    masjid: letters(1024, 224, (ctx) => {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1b6b45';
      ctx.font = '800 96px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
      ctx.fillText('ഞാലകം ജുമാ മസ്ജിദ്', 512, 104, 990);
      ctx.font = '700 62px Georgia, "Times New Roman", serif';
      ctx.fillText('NJALAKAM JUMA MASJID', 512, 200, 960);
    }, 1),
  });

  const SIGNS = ['ibisRoof', 'ibisPillow', 'ginger', 'kinder', 'csLogo', 'csWhite', 'kochi', 'manoramaMl', 'manoramaEn', 'masjid'];
  const groups: THREE.Group[] = [];
  const finish = (b: GeoBatch, name: string): void => {
    const g = b.build(mats, SIGNS);
    g.name = name;
    groups.push(g);
  };
  /** The point on the track nearest to `s`, seen `back` metres before it (negative: after it). */
  const eye = (s: number, back = 0): [number, number] => {
    const p = spline.sampleAt(s - back);
    return [p.x, p.z];
  };
  /** Letters on posts along the edge of a roof. */
  const rooftop = (b: GeoBatch, key: string, e: Edge, x: number, y: number, w: number, h: number) => {
    panel(b, key, e, x, y + 0.7, w, h, -0.3);
    for (let k = 0; k <= 5; k++) b.box('steel', 0.1, h * 0.7 + 0.7, 0.1, e.m.clone().multiply(at(x - w / 2 + (w * k) / 5, y + (h * 0.7 + 0.7) / 2, -0.5)));
  };
  const unique = <T,>(...a: T[]): T[] => [...new Set(a)];

  // ---------------------------------------------------------------- Ginger, Kalamassery
  {
    const b = new GeoBatch();
    const H = 29;
    const base = grow(GINGER, 1.2);
    // Glazed ground floor behind an arcade, then eight floors of rooms
    walls(b, 'shop', GINGER, 0.3, 6.4, [9, 6.1]);
    slab(b, 'creamPlain', base, 6.4, 7.8);
    walls(b, 'cream', GINGER, 7.8, H, [12, 12.4]);
    slab(b, 'creamPlain', grow(GINGER, 0.6), H, H + 1);
    roof(b, 'roofing', GINGER, H + 1.05);
    for (const e of edgesOf(base)) {
      const n = Math.max(1, Math.round(e.len / 5));
      for (let k = 0; k <= n; k++) b.box('creamPlain', 0.8, 6.4, 0.8, e.m.clone().multiply(at(-e.len / 2 + (e.len * k) / n, 3.2, -0.4)));
    }
    // Round tower at the south corner, with rings between the floors
    const [tx, tz] = [-3473.6, 7186.5];
    const tower = new THREE.CylinderGeometry(6.6, 6.6, H + 3 - 7.8, 28, 1, true);
    const uv = tower.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 2);
    b.add('cream', tower, at(tx, (H + 3 + 7.8) / 2, tz));
    const disc = new THREE.CylinderGeometry(1, 1, 1, 28);
    const ring = (r: number, y: number, h: number) => b.add('creamPlain', disc, at(tx, y, tz).scale(new THREE.Vector3(r, h, r)));
    for (let k = 0; k < 7; k++) ring(6.95, 7.8 + k * 3.45, 0.45);
    ring(7.3, H + 3.2, 1);
    ring(9.4, 6.9, 1.4);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      b.box('creamPlain', 0.7, 6.4, 0.7, at(tx + Math.cos(a) * 8.7, 3.2, tz + Math.sin(a) * 8.7));
    }
    // Slim domed turret half way along
    const dome = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    b.box('creamPlain', 6, H + 5, 6, at(-3473.5, (H + 5) / 2, 7152, 0, 0.2));
    b.add('creamPlain', disc, at(-3473.5, H + 6.5, 7152).scale(new THREE.Vector3(2.4, 3, 2.4)));
    b.add('creamPlain', dome, at(-3473.5, H + 8, 7152).scale(new THREE.Vector3(2.6, 3, 2.6)));
    tower.dispose();
    disc.dispose();
    dome.dispose();
    const E = edgesOf(GINGER);
    const front = facing(E, ...eye(8328), 30);
    panel(b, 'ginger', front, 6, 7.6, 11, 2.33, 1.5);
    b.box('white', 14, 0.25, 6, front.m.clone().multiply(at(6, 5.6, 3.6)));
    for (const x of [0, 12]) b.box('steel', 0.18, 5.5, 0.18, front.m.clone().multiply(at(x, 2.75, 6.2)));
    // The name stands on the tower and reads from both directions of travel
    for (const back of [75, -75]) {
      const [ex, ez] = eye(8385, back);
      const arc = 10.5 / 6.9;
      const g = new THREE.CylinderGeometry(6.9, 6.9, 2.22, 14, 1, true, Math.atan2(ex - tx, ez - tz) - arc / 2, arc);
      b.add('ginger', g, at(tx, H + 4.95, tz));
      g.dispose();
    }
    finish(b, 'ginger-kalamassery');
  }

  // ---------------------------------------------------------------- Njalakam Juma Masjid
  {
    const b = new GeoBatch();
    const H = 9.5;
    const cx = -3521.7;
    const cz = 7238.1;
    const yaw = -Math.atan2(7236.4 - 7227.5, -3507.4 + 3529.3);
    const M = at(cx, 0, cz, 0, yaw);
    const put = (x: number, y: number, z: number) => M.clone().multiply(at(x, y, z));
    slab(b, 'pearl', grow(MASJID, 2.4), 0, 0.7);
    for (const e of edgesOf(MASJID)) {
      const n = Math.max(3, Math.round(e.len / 3.6));
      panel(b, 'arches', e, 0, 0.7, e.len, H - 0.7, 0, [e.len / n, H - 0.7]);
    }
    slab(b, 'pearl', grow(MASJID, 0.7), H, H + 0.8);
    roof(b, 'pearl', MASJID, H + 0.85);
    const drum = new THREE.CylinderGeometry(1, 1, 1, 24);
    // Onion profile, turned
    const onion = new THREE.LatheGeometry(
      [[0.86, 0], [1.02, 0.18], [1.08, 0.42], [1.0, 0.72], [0.76, 1.02], [0.42, 1.27], [0.14, 1.46], [0, 1.6]].map(([r, y]) => new THREE.Vector2(r, y)),
      24
    );
    const ball = new THREE.SphereGeometry(1, 10, 8);
    const dome = (x: number, y: number, z: number, r: number, drumH: number) => {
      b.add('pearl', drum, put(x, y + drumH / 2, z).scale(new THREE.Vector3(r * 0.92, drumH, r * 0.92)));
      b.add('pearl', drum, put(x, y + drumH, z).scale(new THREE.Vector3(r * 1.02, 0.25, r * 1.02)));
      b.add('dome', onion, put(x, y + drumH, z).scale(new THREE.Vector3(r, r, r)));
      b.box('brass', 0.12, r * 0.6, 0.12, put(x, y + drumH + r * 1.85, z));
      b.add('brass', ball, put(x, y + drumH + r * 1.7, z).scale(new THREE.Vector3(r * 0.09, r * 0.09, r * 0.09)));
    };
    dome(0, H + 0.8, 0, 4.3, 2.6);
    for (const [x, z] of [[-9, -3.4], [9, -3.4], [-9, 3.4], [9, 3.4]]) dome(x, H + 0.8, z, 1.35, 0.9);
    // Two minarets on the side that faces the road
    const minaret = (x: number, z: number) => {
      b.box('pearl', 3, 11, 3, put(x, 5.5, z));
      b.add('pearl', drum, put(x, 16, z).scale(new THREE.Vector3(1.15, 10, 1.15)));
      b.add('pearl', drum, put(x, 21.2, z).scale(new THREE.Vector3(1.85, 0.5, 1.85)));
      b.add('pearl', drum, put(x, 23.4, z).scale(new THREE.Vector3(0.95, 4, 0.95)));
      b.add('pearl', drum, put(x, 25.5, z).scale(new THREE.Vector3(1.4, 0.35, 1.4)));
      b.add('dome', onion, put(x, 25.6, z).scale(new THREE.Vector3(1.15, 1.7, 1.15)));
      b.box('brass', 0.1, 1.4, 0.1, put(x, 28.7, z));
    };
    const E = edgesOf(MASJID);
    const front = facing(E, ...eye(8400), 10);
    const inv = M.clone().invert();
    for (const k of [-1, 1]) {
      const p = new THREE.Vector3(k * (front.len / 2 + 1.2), 0, 0.6).applyMatrix4(front.m).applyMatrix4(inv);
      minaret(p.x, p.z);
    }
    // Raised centre bay with the name over the door
    const bay = Math.min(9, front.len * 0.6);
    b.box('pearl', bay, H + 2.2, 1.4, front.m.clone().multiply(at(0, (H + 2.2) / 2, 0.5)));
    panel(b, 'arches', front, 0, 0.7, bay * 0.55, 7, 1.25, [bay * 0.55, 7]);
    panel(b, 'masjid', front, 0, H - 0.6, bay - 0.8, (bay - 0.8) * 0.219, 1.24);
    const side = facing(E, ...eye(8422, 60), 20);
    if (side !== front) panel(b, 'masjid', side, 0, H + 0.85, 13, 2.84, 0.4);
    [drum, onion, ball].forEach((g) => g.dispose());
    finish(b, 'njalakam-juma-masjid');
  }

  // ---------------------------------------------------------------- Kinder Hospital
  {
    const b = new GeoBatch();
    const H = 33;
    const tower: Pt[] = [[-3662.2, 7982.0], [-3659.7, 8041.1], [-3686.4, 8042.1], [-3688.8, 7983.1]];
    walls(b, 'beige', KINDER, 0, 8, [9, 14]);
    slab(b, 'beigePlain', grow(KINDER, 0.4), 8, 9);
    roof(b, 'roofing', KINDER, 9.05);
    walls(b, 'beige', tower, 9, H, [9, 14]);
    slab(b, 'beigePlain', grow(tower, 0.5), H, H + 1.2);
    roof(b, 'roofing', tower, H + 1.25);
    const E = edgesOf(tower);
    // Upright fins between the window bays
    for (const e of E) {
      const n = Math.round(e.len / 6);
      for (let k = 0; k <= n; k++) b.box('beigePlain', 0.9, H - 9, 0.9, e.m.clone().multiply(at(-e.len / 2 + (e.len * k) / n, (H + 9) / 2, 0.25)));
    }
    // Black glass front with the name on it, and a lower entrance block in front
    for (const e of unique(facing(E, ...eye(9198), 20), facing(E, ...eye(9198, 160), 20), facing(E, ...eye(9198, -160), 20))) {
      const w = Math.min(18, e.len - 5);
      b.box('beigePlain', w + 3, H + 2.6, 1, e.m.clone().multiply(at(0, (H + 2.6) / 2, 0.6)));
      panel(b, 'black', e, 0, 9, w, H - 12, 1.14, [18, 21]);
      panel(b, 'kinder', e, 0, H - 2.4, 13, 3.82, 1.2);
      b.box('beigePlain', 15, 8.6, 4, e.m.clone().multiply(at(0, 4.3, 2.6)));
      panel(b, 'shop', e, 0, 0.3, 13, 3.4, 4.65, [12, 3.4]);
      panel(b, 'kinder', e, 0, 4.4, 11, 3.23, 4.65);
    }
    finish(b, 'kinder-hospital');
  }

  // ---------------------------------------------------------------- ibis, MG Road
  {
    const b = new GeoBatch();
    const H = 34;
    walls(b, 'charcoal', IBIS, 4.6, H, [13, 13]);
    walls(b, 'shop', IBIS, 0, 4.6, [12, 4.6]);
    slab(b, 'white', grow(IBIS, 0.5), 4.4, 5.2);
    slab(b, 'white', grow(IBIS, 0.7), H, H + 0.9);
    roof(b, 'roofing', IBIS, H + 0.95);
    b.box('dark', 12, 4, 10, at(-7296, H + 2.9, 14358, 0, 0.12));
    const E = edgesOf(IBIS);
    const near = facing(E, ...eye(17286));
    for (const e of unique(near, facing(E, ...eye(17286, 130)), facing(E, ...eye(17286, -130)))) {
      rooftop(b, 'ibisRoof', e, -4, H + 0.9, 19, 4.75);
      // White corner pier with the cushion on it, and one lit strip of glass
      b.box('white', 3.4, H - 5, 0.9, e.m.clone().multiply(at(e.len / 2 - 2.6, (H + 5.2) / 2, 0.3)));
      panel(b, 'ibisPillow', e, e.len / 2 - 2.6, H - 6, 4.6, 4.6, 0.95);
      b.box('amber', 1.3, H - 9, 0.5, e.m.clone().multiply(at(2.5, (H + 5.2) / 2, 0.15)));
      b.box('red', 9, 0.9, 3, e.m.clone().multiply(at(0, 4.9, 1.6)));
      panel(b, 'ibisPillow', e, -8.5, 1, 2.6, 2.6, 0.5);
    }
    finish(b, 'ibis-mg-road');
  }

  // ---------------------------------------------------------------- Centre Square Mall
  {
    const b = new GeoBatch();
    const H = 31;
    const E = edgesOf(CENTRE_SQUARE);
    const front = facing(E, ...eye(17636), 18);
    const near = eye(17636);
    for (const e of E) {
      const m = e.m.elements;
      // The wing by the road wears the glass mosaic; the rest is pale stone
      const road = Math.hypot(m[12] - near[0], m[14] - near[1]) < 64;
      panel(b, road ? 'mosaic' : 'stone', e, 0, 6, e.len, H - 6, 0, road ? [15, 15] : [11, 16]);
      panel(b, 'mallGlass', e, 0, 0.2, e.len, 5.8, 0, [14, 11.6]);
    }
    slab(b, 'stonePlain', grow(CENTRE_SQUARE, 0.35), H, H + 1.1);
    roof(b, 'roofing', CENTRE_SQUARE, H + 1.15);
    b.box('white', 22, 4.5, 16, at(-7288, H + 3.4, 14742, 0, 0.16));
    // Entrance: tall glass, canopy, steps and the name
    b.box('stonePlain', 16, 13, 0.8, front.m.clone().multiply(at(0, 6.5, 0.2)));
    panel(b, 'black', front, 0, 0.4, 14, 11.6, 0.68, [14, 11.6]);
    b.box('steel', 17, 0.4, 5, front.m.clone().multiply(at(0, 12.6, 2.6)));
    panel(b, 'csWhite', front, 0, 8.6, 12, 1.87, 0.9);
    for (let k = 0; k < 4; k++) b.box('stonePlain', 20, 0.22, 4.6 - k, front.m.clone().multiply(at(0, 0.11 + k * 0.22, (4.6 - k) / 2)));
    panel(b, 'kochi', front, 0, 0.4, 9, 1.5, 4.9);
    b.box('stonePlain', 11, 8.6, 0.5, front.m.clone().multiply(at(0, H - 6, 0.15)));
    panel(b, 'csLogo', front, 0, H - 9.6, 10.6, 7.07, 0.45);
    for (const e of unique(facing(E, ...eye(17636, 90), 14), facing(E, ...eye(17636, -90), 14))) {
      if (e === front) continue;
      b.box('stonePlain', 14, 10.5, 0.5, e.m.clone().multiply(at(0, H - 6.6, 0.15)));
      panel(b, 'csLogo', e, 0, H - 11.4, 13, 8.67, 0.45);
    }
    finish(b, 'centre-square-mall');
  }

  // ---------------------------------------------------------------- Malayala Manorama
  {
    const b = new GeoBatch();
    const H = 13;
    walls(b, 'office', MANORAMA, 0, H, [14, H]);
    slab(b, 'white', grow(MANORAMA, 0.5), H, H + 1.3);
    roof(b, 'roofing', MANORAMA, H + 1.35);
    b.box('white', 7, 3, 6, at(-5998, H + 2.8, 16112, 0, 0.33));
    const E = edgesOf(MANORAMA);
    for (const e of unique(facing(E, ...eye(19818), 15), facing(E, ...eye(19818, 70), 15), facing(E, ...eye(19818, -70), 15))) {
      const w = Math.min(17, e.len - 3);
      rooftop(b, 'manoramaMl', e, -e.len / 2 + w / 2 + 0.5, H + 1.3, w, w * 0.156);
      panel(b, 'manoramaEn', e, 0, 8.35, Math.min(13, e.len - 6), Math.min(13, e.len - 6) * 0.094, 0.12);
      if (e.len > 26) {
        // Beside the letters, away from the corner where the next wall's letters start
        const wx = -e.len / 2 + w + 5;
        b.box('dark', 7.2, 3.8, 0.5, e.m.clone().multiply(at(wx, H + 3.4, -0.5)));
        panel(b, 'week', e, wx, H + 2.2, 7, 2.2, -0.2);
        b.add('week', new THREE.PlaneGeometry(7, 2.2), e.m.clone().multiply(at(wx, H + 3.3, -0.8, 0, Math.PI)));
        b.box('dark', 5.6, 3.9, 0.5, e.m.clone().multiply(at(6, 5.6, 0.3)));
        panel(b, 'screen', e, 6, 3.85, 5.2, 3.5, 0.6);
      }
    }
    finish(b, 'malayala-manorama');
  }

  site.setWeather('day');
  return {
    groups,
    setWeather: (mode, wet) => site.setWeather(mode, wet),
    dispose: () => {
      groups.forEach((g) => g.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose()));
      site.dispose();
    },
  };
}
