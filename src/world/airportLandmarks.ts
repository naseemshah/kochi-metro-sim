// SPDX-License-Identifier: GPL-3.0-or-later
//
// Highlighted buildings, hotels, institutions, auto showrooms and airport terminals along the
// proposed Aluva -> Airport line. Signage is drawn procedurally on a single shared atlas.
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { AirportPlan, AirportSiteBox, AirfieldData } from './airportPlan';
import { GeoBatch, at, disposeGroup } from './geoKit';
import { PLANE, SiteMaterials, type Ctx } from './siteKit';

export interface AirportLandmarks {
  group: THREE.Group;
  update: (c: number) => void;
  setWeather: (mode: WeatherMode) => void;
  dispose: () => void;
}

const VIEW_M = 2400;
const GROUP_M = 700;
const SANS = 'Inter, Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';

interface SignSpec {
  w: number;
  h: number;
  title: string;
  sub?: string;
  bg: string;
  fg: string;
  accent?: string;
  serif?: boolean;
}

const SIGNS: Record<string, SignSpec> = {
  vivanta: { w: 460, h: 112, title: 'VIVANTA', sub: 'BY TAJ · ALUVA', bg: '#132830', fg: '#f6d887', accent: '#128a86', serif: true },
  suzuki: { w: 440, h: 100, title: 'ALUVA SUZUKI', sub: 'SALES & SERVICE', bg: '#ffffff', fg: '#0b4a9f', accent: '#e1251b' },
  ather: { w: 420, h: 100, title: 'ATHER', sub: 'EXPERIENCE CENTRE', bg: '#141917', fg: '#68f29e', accent: '#3fd97a' },
  seminary: { w: 620, h: 112, title: 'ST. JOSEPH PONTIFICAL SEMINARY', sub: 'MANGALAPUZHA · ALUVA', bg: '#2f3840', fg: '#f3efe4', accent: '#9ba6b0', serif: true },
  ats_honda: { w: 420, h: 100, title: 'ATS HONDA', sub: 'TWO WHEELER SHOWROOM', bg: '#ffffff', fg: '#cc101a', accent: '#cc101a' },
  brd_carworld: { w: 460, h: 100, title: 'BRD CAR WORLD', sub: 'MULTI-BRAND SHOWROOM', bg: '#14335c', fg: '#ffcf48', accent: '#1c86b8' },
  mgf_hyundai: { w: 460, h: 100, title: 'MGF HYUNDAI', sub: 'NH 544 · DESOM', bg: '#002c5f', fg: '#ffffff', accent: '#8fc2f5' },
  incheon_kia: { w: 440, h: 100, title: 'INCHEON KIA', sub: 'KOCHI AIRPORT ROAD', bg: '#05141f', fg: '#ffffff', accent: '#d81b2f' },
  fortune_itc: { w: 500, h: 112, title: 'FORTUNE HOTEL', sub: 'ITC HOTELS GROUP', bg: '#4b1b4e', fg: '#f6d272', accent: '#c9973b', serif: true },
  bharatbenz: { w: 440, h: 100, title: 'BHARATBENZ', sub: 'COMMERCIAL VEHICLES', bg: '#23272e', fg: '#f1f4f7', accent: '#d8282f' },
  al_reem: { w: 480, h: 112, title: 'HOTEL AL-REEM', sub: 'ATHANI · ARABIAN GRILL', bg: '#faf6ee', fg: '#c81c28', accent: '#c81c28' },
  airport_grande: { w: 480, h: 104, title: 'AIRPORT GRANDE', sub: 'COCHIN HOTEL', bg: '#1c2d42', fg: '#f4d996', accent: '#2c7a7b', serif: true },
  airlink_castle: { w: 460, h: 104, title: 'AIRLINK CASTLE', sub: 'HOTEL · ATHANI', bg: '#2b2030', fg: '#f2dfb3', accent: '#b88c4a' },
  carnival: { w: 520, h: 110, title: 'CARNIVAL CINEMAS', sub: 'RED CARPET MULTIPLEX', bg: '#8a1120', fg: '#fff4d4', accent: '#f0b828' },
  cial_convention: { w: 560, h: 110, title: 'CIAL CONVENTION CENTRE', sub: 'EXHIBITION & GOLF CLUB', bg: '#163d4a', fg: '#f5f1e4', accent: '#d99f2b' },
  courtyard_marriott: { w: 520, h: 112, title: 'COURTYARD', sub: 'BY MARRIOTT · KOCHI AIRPORT', bg: '#30231e', fg: '#ffffff', accent: '#d9483b' },
  taj_airport: { w: 540, h: 116, title: 'TAJ COCHIN AIRPORT', sub: 'IHCL · NEDUMBASSERY', bg: '#161618', fg: '#f0cb68', accent: '#a47e2f', serif: true },
  flora_airport: { w: 480, h: 106, title: 'FLORA AIRPORT HOTEL', sub: 'NEDUMBASSERY', bg: '#1e4234', fg: '#f7e9c4', accent: '#36966b' },
  cial_terminal: { w: 660, h: 116, title: 'COCHIN INTERNATIONAL AIRPORT', sub: 'TERMINALS T1 · T2 · T3 · SOLAR POWERED', bg: '#0c3b46', fg: '#ffffff', accent: '#f5a623' },
};

function drawSign(ctx: Ctx, s: SignSpec, w: number, h: number): void {
  ctx.fillStyle = s.bg;
  ctx.fillRect(0, 0, w, h);
  if (s.accent) {
    ctx.fillStyle = s.accent;
    ctx.fillRect(0, 0, w, 9);
    ctx.fillRect(0, h - 9, w, 9);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = s.fg;
  ctx.font = `800 ${s.sub ? Math.round(h * 0.36) : Math.round(h * 0.46)}px ${s.serif ? SERIF : SANS}`;
  ctx.fillText(s.title, w / 2, s.sub ? h * 0.38 : h * 0.5, w - 24);
  if (s.sub) {
    ctx.font = `700 ${Math.round(h * 0.2)}px ${SANS}`;
    ctx.globalAlpha = 0.92;
    ctx.fillText(s.sub, w / 2, h * 0.72, w - 24);
    ctx.globalAlpha = 1;
  }
}

export function buildAirportLandmarks(plan: AirportPlan, airfield?: AirfieldData): AirportLandmarks {
  const site = new SiteMaterials();
  const pad = 2;
  const cols = 2;
  const rowH = 132;
  const atlasW = 1400;
  const keys = Object.keys(SIGNS);
  const atlasH = Math.ceil(keys.length / cols) * rowH + pad;
  const uvMap = new Map<string, [number, number, number, number, number, number]>();
  const signGeos: THREE.BufferGeometry[] = [];
  const customGeos: THREE.BufferGeometry[] = [];

  const signTex = site.tex(atlasW, atlasH, (c) => {
    keys.forEach((k, i) => {
      const spec = SIGNS[k];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = col * 700 + pad;
      const y = row * rowH + pad;
      c.save();
      c.translate(x, y);
      drawSign(c, spec, spec.w, spec.h);
      c.restore();
      uvMap.set(k, [x / atlasW, 1 - (y + spec.h) / atlasH, (x + spec.w) / atlasW, 1 - y / atlasH, spec.w, spec.h]);
    });
  }, true);

  Object.assign(site.mats, {
    plaster: site.std({ vertexColors: true, roughness: 0.78, metalness: 0.06 }),
    glass: site.glass('#5d8ba3', '#cfd4d8', 8, 5, 19),
    roof: site.std({ vertexColors: true, roughness: 0.88, metalness: 0.08 }),
    signs: site.lit(site.std({ map: signTex, roughness: 0.35 }), 0.18, 1.35, 3),
    solar: site.std({ vertexColors: true, roughness: 0.18, metalness: 0.65 }),
  });

  const makeBox = (batch: GeoBatch, siteBox: AirportSiteBox) => {
    const o = at(siteBox.x, 0, siteBox.z, 0, siteBox.yaw);
    const local = (x: number, y: number, z: number, ry = 0) => o.clone().multiply(at(x, y, z, 0, ry));
    const paint = (mat: string, w: number, h: number, d: number, x: number, y: number, z: number, hex: number) =>
      batch.box(mat, w, h, d, local(x, y + h / 2, z), hex);
    const board = (key: string, x: number, y: number, z: number, targetW: number, ry = 0) => {
      const uv = uvMap.get(key)!;
      const bh = targetW * (uv[5] / uv[4]);
      const m = local(x, y, z, ry);
      const q = PLANE.clone();
      const uvAttr = q.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < 4; i++) uvAttr.setXY(i, uvAttr.getX(i) ? uv[2] : uv[0], uvAttr.getY(i) ? uv[3] : uv[1]);
      signGeos.push(q);
      batch.box('plaster', targetW + 0.4, bh + 0.35, 0.28, m.clone().multiply(at(0, 0, -0.16)), 0x1f2429);
      batch.add('signs', q, m.clone().scale(new THREE.Vector3(targetW, bh, 1)));
    };
    return { W: siteBox.w, D: siteBox.d, H: siteBox.site.h, F: siteBox.d / 2, paint, board, local };
  };

  const buildHotel = (
    T: ReturnType<typeof makeBox>,
    key: string,
    wallHex: number,
    trimHex: number,
    glassHex: number,
    roofHex: number
  ) => {
    const { W, D, H, F, paint, board } = T;
    paint('plaster', W, 4.4, D, 0, 0, 0, trimHex);
    paint('glass', W * 0.78, 3.6, 1.2, 0, 0.4, F - 0.3, glassHex);
    paint('plaster', 10, 0.45, 5.2, 0, 4.1, F + 2.2, trimHex);
    paint('plaster', W * 0.94, H - 4.4, D * 0.9, 0, 4.4, 0, wallHex);
    paint('glass', W * 0.72, H - 6.2, D * 0.92, 0, 5.2, 0, glassHex);
    paint('roof', W * 0.97, 0.7, D * 0.94, 0, H, 0, roofHex);
    const sw = Math.min(20, W * 0.65);
    board(key, 0, H - 1.4, F + 0.2, sw);
    board(key, 0, 5.2, F + 0.35, sw * 0.8);
  };

  const buildShowroom = (T: ReturnType<typeof makeBox>, key: string, bodyHex: number, fasciaHex: number) => {
    const { W, D, H, F, paint, board } = T;
    paint('plaster', W, H, D, 0, 0, 0, bodyHex);
    paint('glass', W * 0.86, H * 0.66, 0.8, 0, 0.4, F - 0.2, 0x5c8aa6);
    paint('glass', 0.8, H * 0.62, D * 0.72, -W / 2 + 0.15, 0.4, 0, 0x5c8aa6);
    paint('glass', 0.8, H * 0.62, D * 0.72, W / 2 - 0.15, 0.4, 0, 0x5c8aa6);
    paint('plaster', W + 0.6, 2.2, D + 0.6, 0, H - 2.0, 0, fasciaHex);
    board(key, 0, H - 0.9, F + 0.55, Math.min(18, W * 0.72));
    board(key, -W / 2 - 0.45, H - 0.9, 0, Math.min(14, D * 0.7), -Math.PI / 2);
    board(key, W / 2 + 0.45, H - 0.9, 0, Math.min(14, D * 0.7), Math.PI / 2);
  };

  const buildLandmark = (batch: GeoBatch, s: AirportSiteBox): void => {
    const T = makeBox(batch, s);
    const { key } = s.site;
    const { W, D, H, F, paint, board } = T;

    if (key === 'vivanta') {
      // Vivanta Kochi, Aluva: clean contemporary corporate hotel capped with open-air rooftop pool deck
      buildHotel(T, key, 0xf2f4f5, 0x163840, 0x628ea3, 0x20282e);
      paint('plaster', W * 0.65, 1.4, D * 0.55, 0, H + 0.5, 0, 0xe8edf0);
      paint('glass', W * 0.5, 0.35, D * 0.36, 0, H + 1.75, 0, 0x258ba3);
      return;
    }

    if (key === 'seminary') {
      // St. Joseph's Pontifical Seminary, Mangalapuzha: bluish-grey local granite stone & Gothic lancet chapel
      paint('plaster', W, H * 0.68, D * 0.58, 0, 0, -D * 0.08, 0x6b747d);
      paint('plaster', W * 0.22, H, D * 0.68, 0, 0, 0, 0x5c656e);
      paint('plaster', 9.5, H + 10, 9.5, 0, 0, F * 0.32, 0x646e78);
      paint('roof', W + 2.5, 2.8, D * 0.62, 0, H * 0.68, -D * 0.08, 0x3b4248);
      paint('roof', 11, 5.5, 11, 0, H + 10, F * 0.32, 0x343a40);
      for (const x of [-W * 0.36, -W * 0.24, -W * 0.14, W * 0.14, W * 0.24, W * 0.36]) {
        paint('glass', 2.4, H * 0.44, 0.5, x, 2.4, D * 0.22, 0x3e4b56);
      }
      board('seminary', 0, H * 0.72, F * 0.68 + 0.6, 26);
      return;
    }

    if (key === 'al_reem') {
      // Hotel Al-Reem Athani: crisp neutral tiled dining block with bold high-contrast crimson Al-Reem signage
      paint('plaster', W, H, D, 0, 0, 0, 0xf2eee6);
      paint('plaster', W + 0.8, 2.6, 1.2, 0, H - 2.3, F + 0.2, 0xc81c28);
      paint('glass', W * 0.8, 4.6, 0.7, 0, 0.4, F - 0.15, 0x7b96a6);
      paint('roof', W * 0.92, 0.9, D * 0.92, 0, H, 0, 0x2c3034);
      board('al_reem', 0, H - 0.8, F + 0.95, Math.min(20, W * 0.76));
      board('al_reem', 0, H + 1.8, 0, Math.min(18, W * 0.65), Math.PI);
      return;
    }

    if (key === 'taj_airport') {
      // Taj Cochin International Airport: sprawling horizontal low-rise luxury pavilion with broad glazed facade
      paint('plaster', W, 3.8, D * 0.86, 0, 0, 0, 0xf3eee6);
      paint('plaster', W * 0.94, H - 3.8, D * 0.78, 0, 3.8, 0, 0xebe4d8);
      paint('glass', W * 0.88, H - 5.2, D * 0.8, 0, 4.2, 0, 0x5d8ba3);
      paint('plaster', 16, 0.55, 6.5, 0, 3.8, F * 0.86 + 2.8, 0x262422);
      paint('roof', W * 0.98, 0.7, D * 0.84, 0, H, 0, 0x2c2926);
      board('taj_airport', 0, H - 1.2, F * 0.78 + 0.4, 24);
      board('taj_airport', 0, 4.8, F * 0.86 + 3.2, 16);
      return;
    }

    if (key === 'carnival') {
      paint('plaster', W, H, D, 0, 0, 0, 0x2a242b);
      paint('plaster', W * 0.92, 3.2, 1.4, 0, H - 3.0, F + 0.2, 0x8e1524);
      paint('glass', W * 0.6, 5.0, 1.0, 0, 0.5, F - 0.2, 0x88b4cc);
      board('carnival', 0, H - 1.3, F + 1.05, Math.min(24, W * 0.72));
      return;
    }

    if (key === 'cial_convention') {
      paint('plaster', W, H * 0.72, D, 0, 0, 0, 0xeae5d8);
      paint('roof', W + 3, 4.2, D + 3, 0, H * 0.72, 0, 0x8e402a);
      paint('glass', W * 0.7, H * 0.45, 0.8, 0, 0.8, F - 0.2, 0x5c8aa6);
      board('cial_convention', 0, H * 0.62, F + 0.6, 26);
      return;
    }

    const showrooms: Record<string, [number, number]> = {
      suzuki: [0xf1f4f7, 0x0b4a9f],
      ather: [0x1c2220, 0x165e3a],
      ats_honda: [0xf4f5f7, 0xcc101a],
      brd_carworld: [0xe6edf4, 0x14335c],
      mgf_hyundai: [0xdce3e9, 0x002c5f],
      incheon_kia: [0x091118, 0x151c24],
      bharatbenz: [0x2a2f36, 0x16191d],
    };
    if (showrooms[key]) {
      const [body, fascia] = showrooms[key];
      buildShowroom(T, key, body, fascia);
      if (key === 'mgf_hyundai') paint('plaster', 3.4, H + 1.6, 1.6, -W * 0.34, 0, F + 0.2, 0x002c5f);
      if (key === 'incheon_kia') paint('plaster', W + 0.6, 0.28, 1.15, 0, H - 2.2, F + 0.1, 0xd81b2f);
      return;
    }

    const hotels: Record<string, [number, number, number, number]> = {
      fortune_itc: [0xf2eee6, 0x4b1b4e, 0x5d8299, 0x3b2f24],
      airport_grande: [0xe5ecf2, 0x1c2d42, 0x6b95b5, 0x2b3b4c],
      airlink_castle: [0xede4d8, 0x2b2030, 0x6b8aa3, 0x3f2d3c],
      courtyard_marriott: [0xdccca8, 0x30231e, 0x5485ab, 0x2b221e],
      flora_airport: [0xe9f0eb, 0x1e4234, 0x5a9184, 0x284b3e],
    };
    const pal = hotels[key] ?? [0xebeef0, 0x2c343a, 0x648ca6, 0x3c444a];
    buildHotel(T, key, pal[0], pal[1], pal[2], pal[3]);
  };

  const root = new THREE.Group();
  root.name = 'airport-landmarks';
  const parts = new Map<number, { batch: GeoBatch; from: number; to: number }>();
  for (const s of plan.sites) {
    const i = Math.floor(s.c / GROUP_M);
    const p = parts.get(i) ?? { batch: new GeoBatch(), from: Infinity, to: -Infinity };
    parts.set(i, p);
    [p.from, p.to] = [Math.min(p.from, s.c), Math.max(p.to, s.c)];
    buildLandmark(p.batch, s);
  }

  if (airfield) {
    // Place extruded real-polygon CIAL terminals, aerobridges, solar carports & ATC tower
    const i = Math.floor(10700 / GROUP_M);
    const p = parts.get(i) ?? { batch: new GeoBatch(), from: 10500, to: 11000 };
    parts.set(i, p);
    [p.from, p.to] = [Math.min(p.from, 10400), Math.max(p.to, 11200)];
    const b = p.batch;
    const extrude = (flat: number[], y0: number, height: number, bevel = 0): THREE.BufferGeometry => {
      const sh = new THREE.Shape();
      for (let k = 0; k < flat.length; k += 2) {
        if (k === 0) sh.moveTo(flat[k], -flat[k + 1]);
        else sh.lineTo(flat[k], -flat[k + 1]);
      }
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, {
        depth: height,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 1,
      });
      g.rotateX(-Math.PI / 2);
      g.translate(0, y0, 0);
      customGeos.push(g);
      return g;
    };

    for (const term of airfield.terminals) {
      const isCargo = term.kind === 'cargo' || term.kind === 'hangar';
      const h = term.h;
      b.add(isCargo ? 'plaster' : 'glass', extrude(term.g, 0, h * 0.72), undefined, isCargo ? 0xd8dce0 : 0xffffff);
      b.add('plaster', extrude(term.g, h * 0.7, h * 0.14, 0.8), undefined, 0xf2f4f5);
      // Kerala terracotta sloped roof cap for passenger terminals, crisp slate steel roof for cargo/hangars
      b.add('roof', extrude(term.g, h * 0.84, isCargo ? 1.4 : 2.6, isCargo ? 0.5 : 2.2), undefined, isCargo ? 0x454d54 : 0xa3432b);
      if (term.kind === 't3') {
        const uv = uvMap.get('cial_terminal')!;
        const q = PLANE.clone();
        const uvAttr = q.attributes.uv as THREE.BufferAttribute;
        for (let k = 0; k < 4; k++) uvAttr.setXY(k, uvAttr.getX(k) ? uv[2] : uv[0], uvAttr.getY(k) ? uv[3] : uv[1]);
        signGeos.push(q);
        // Illuminated T3 signage facing south toward Airport Road & Taj
        const m = at(5060, h * 0.77, -5374, 0, Math.PI);
        b.box('plaster', 42.5, 7.8, 0.4, m.clone().multiply(at(0, 0, -0.25)), 0x16242b);
        b.add('signs', q, m.clone().scale(new THREE.Vector3(42, 7.4, 1)));
      }
    }

    // Elevated glass/steel aerobridges connecting Terminal 3 onto the aircraft apron
    for (const jb of airfield.jetBridges) {
      for (let k = 0; k + 3 < jb.length; k += 2) {
        const [x0, z0, x1, z1] = [jb[k], jb[k + 1], jb[k + 2], jb[k + 3]];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 2) continue;
        const yaw = Math.atan2(x1 - x0, z1 - z0);
        const mid = at((x0 + x1) / 2, 0, (z0 + z1) / 2, 0, yaw);
        b.box('glass', 3.4, 2.8, len, mid.clone().multiply(at(0, 6.4, 0)), 0x6f9cb5);
        b.box('plaster', 3.7, 0.4, len, mid.clone().multiply(at(0, 7.9, 0)), 0xdde3e6);
        b.box('plaster', 1.1, 5.0, 1.1, at(x1, 2.5, z1), 0x8b949c);
      }
    }

    // Iconic CIAL Photovoltaic Solar Carport arrays over mapped airport parking bays
    for (const sol of airfield.solars) {
      b.add('solar', extrude(sol, 4.2, 0.35), undefined, 0x1a4b8c);
      const cx = sol.filter((_, idx) => idx % 2 === 0).reduce((a, c) => a + c, 0) / (sol.length / 2);
      const cz = sol.filter((_, idx) => idx % 2 === 1).reduce((a, c) => a + c, 0) / (sol.length / 2);
      b.box('plaster', 1.4, 4.2, 1.4, at(cx - 18, 2.1, cz), 0x9aa2a8);
      b.box('plaster', 1.4, 4.2, 1.4, at(cx + 18, 2.1, cz), 0x9aa2a8);
    }

    // CIAL Air Traffic Control Tower overlooking Terminals & Apron
    const atc = at(4680, 0, -4885);
    b.box('plaster', 6.5, 29, 6.5, atc.clone().multiply(at(0, 14.5, 0)), 0xeceee8);
    b.box('glass', 11.5, 4.6, 11.5, atc.clone().multiply(at(0, 31.3, 0)), 0x4b89a6);
    b.box('roof', 13, 1.2, 13, atc.clone().multiply(at(0, 34.2, 0)), 0x26323a);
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
    setWeather: (mode) => site.setWeather(mode),
    dispose: () => {
      groups.forEach((g) => disposeGroup(g.group));
      signGeos.forEach((g) => g.dispose());
      customGeos.forEach((g) => g.dispose());
      site.dispose();
    },
  };
}
