// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 siddharth2798 and Kochi Metro Blue Line Simulator contributors
// Life round the JLN Stadium: three storeys of shops with eateries at street level, the forecourt and
// ring road, and Stadium Road with its name arch, the golden football and Kerala Blasters colours.
// Drawn from photos and a short film of the place; no picture or logo file is used. Eateries stand on
// the side where maps show them; the exact unit and the look of each sign are approximate.

import * as THREE from 'three';
import type { WeatherMode } from '../types';
import { GeoBatch, at, canvasTexture, seededRandom } from './geoKit';
import type { RiderSpot } from './metroTrain';
import { SEGMENTS, STADIUM_CENTRE, WALL_M, rim } from './jlnStadium';
import { SiteMaterials, type Ctx, type Zone } from './siteKit';
import { buildParkedVehicles, type VehicleKind } from './vehicles';
import { asphalt } from './asphalt';

/** Name arch over Stadium Road; the two carriageways pass either side of its middle post. */
const ARCH = { x: -5427, z: 12237 };
/** Along Stadium Road, from the metro station to the stadium. */
const ROAD = { x: 0.334, z: 0.9426 };
const BALL_R = 1.7;
/** People at the tables are few and still: walkers would need animating in every frame. */
const MAX_DINERS = 24;
/** Stadium Road reaches the ring road this far past the arch. */
const ROAD_M = 132;
/** Middle and half width of the strip between the carriageways, metres to the right of the arch's origin. */
const MEDIAN = { mid: -0.57, half: 1.25, from: -20 };
/** The football stands on the nose of that strip, just before the arch. */
const BALL_ALONG = -15;

/** A spot on Stadium Road: metres past the arch, and metres to the right as you walk to the stadium. */
const onRoad = (along: number, right: number): readonly [number, number] => [
  ARCH.x + ROAD.x * along - ROAD.z * right,
  ARCH.z + ROAD.z * along + ROAD.x * right,
];

/** Stadium Road with both its verges: nothing grows or stands here. */
export const JLN_ROUND_ZONES: Zone[] = [
  ...Array.from({ length: 22 }, (_, i) => ({ x: onRoad(i * 8 - 30, MEDIAN.mid)[0], z: onRoad(i * 8 - 30, MEDIAN.mid)[1], r: 16 })),
  // Its two arms towards the metro station
  { x: -5451, z: 12208, r: 9 },
  { x: -5427, z: 12199, r: 9 },
  { x: -5422, z: 12189, r: 8 },
  // Its far end, where it splits to meet the ring road
  ...[[-5382, 12378], [-5382, 12389], [-5383, 12400], [-5385, 12412], [-5387, 12423]].map(([x, z]) => ({ x, z, r: 13 })),
  ...[[-5372, 12376], [-5367, 12387], [-5359, 12397], [-5348, 12405], [-5337, 12413]].map(([x, z]) => ({ x, z, r: 13 })),
  { x: -5365, z: 12412, r: 14 },
];

/** Where the football stands. */
export const FOOTBALL = onRoad(BALL_ALONG, MEDIAN.mid);

interface Shop {
  name: string;
  sub: string;
  board: string;
  ink: string;
  awning: [number, number];
}
/** Bays where Stadium Road runs into the ring road, so the outer kerb stops. */
const JOIN = [47, 54.5];
/** Bays where autos queue along the kerb. */
const AUTO_STANDS = [39, 45, 46, 52, 53, 60];
const EATERIES: Shop[] = [
  { name: 'ARABIAN PALACE', sub: 'അറേബ്യൻ പാലസ്', board: '#11663c', ink: '#ffffff', awning: [0x11663c, 0xf4f4ee] },
  { name: "i'DELI CAFE", sub: 'SOUTH INDIAN', board: '#f3ead6', ink: '#8c2f1b', awning: [0x8c2f1b, 0xf3ead6] },
  { name: 'PLATED', sub: 'RESTAURANT', board: '#1d1d20', ink: '#e9c66b', awning: [0x1d1d20, 0x1d1d20] },
  { name: 'KEBABO', sub: 'KEBABS & GRILLS', board: '#d9471e', ink: '#fff3d9', awning: [0xd9471e, 0xfff3d9] },
  { name: 'HOT BOX KITCHEN', sub: 'BIRYANI', board: '#b3161d', ink: '#ffe45c', awning: [0xb3161d, 0xffe45c] },
  { name: 'CHICKS', sub: 'FRIED CHICKEN', board: '#f6c21a', ink: '#a3170f', awning: [0xf6c21a, 0xa3170f] },
  { name: 'MARTINS HARBOUR', sub: 'SEAFOOD', board: '#123f66', ink: '#e8f6ff', awning: [0x123f66, 0xe8f6ff] },
  { name: 'FRANK EATS', sub: 'BURGERS & MORE', board: '#23262b', ink: '#ff8a3c', awning: [0xff8a3c, 0x23262b] },
  { name: 'GRILLZA', sub: 'MADHOOTH', board: '#3a1512', ink: '#ffb52e', awning: [0x3a1512, 0xffb52e] },
  { name: 'BAKE TREE', sub: 'BAKES & SNACKS', board: '#3f7d3a', ink: '#fffbe6', awning: [0x3f7d3a, 0xfffbe6] },
  { name: 'RAMZY', sub: 'RESTAURANT', board: '#d5a021', ink: '#5a1a12', awning: [0x2b2b2b, 0xd5a021] },
  { name: 'CAFE 29', sub: 'ICE CREAM & COFFEE', board: '#f2b6c6', ink: '#5b2140', awning: [0xf2b6c6, 0xffffff] },
  { name: 'ചായക്കട', sub: 'TEA & SNACKS', board: '#24539b', ink: '#ffffff', awning: [0x24539b, 0xffffff] },
  { name: 'FRESH JUICE', sub: 'ജ്യൂസ് · SHAKES', board: '#f08a24', ink: '#ffffff', awning: [0xf08a24, 0x6aa63b] },
];
const TEA = 12;
const JUICE = 13;
const SHUTTER = 14;
const GATE = 15;

/** Which shop stands in which bay of the ring. */
const NAMED: Record<number, number> = {
  3: 0, 4: 0, 12: 8, 40: 6, 42: 7, 44: 2, 46: 4, 48: 10, 52: 3, 54: 5, 56: 9, 61: 1, 64: 11,
};
export function shopInBay(i: number): number {
  if (i % 9 === 5) return GATE;
  return NAMED[i] ?? [TEA, SHUTTER, JUICE, SHUTTER, SHUTTER, TEA, SHUTTER][i % 7];
}

const COLS = 4;
const UPPER = ['TRAVELS', 'SPORTS HUB', 'ACADEMY', 'DENTAL CLINIC', 'INTERIORS', 'STUDIO', 'FITNESS', 'OPTICALS'];
const ATLAS = { w: 2048, h: 1536 };

/** Shopfronts and upper floors, 4 bays to a row; the lit version is what glows after dark. */
function drawBays(c: Ctx, lit: boolean): void {
  const rand = seededRandom(4477);
  c.fillStyle = lit ? '#000' : '#e4d3b0';
  c.fillRect(0, 0, ATLAS.w, ATLAS.h);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const fit = (text: string, x: number, y: number, w: number, size: number, ink: string): void => {
    c.font = `800 ${size}px "Inter", "Noto Sans Malayalam", system-ui, sans-serif`;
    c.fillStyle = ink;
    c.fillText(text, x, y, w);
  };
  for (let k = 0; k < 16; k++) {
    const x = (k % COLS) * 512;
    const y = Math.floor(k / COLS) * 256;
    c.save();
    c.beginPath();
    c.rect(x, y, 512, 256);
    c.clip();
    if (k === GATE) {
      c.fillStyle = lit ? '#1a1206' : '#e4d3b0';
      c.fillRect(x, y, 512, 256);
      c.fillStyle = lit ? '#3a2a12' : '#27302f';
      c.fillRect(x + 96, y + 40, 320, 216);
      c.fillStyle = lit ? '#000' : '#2f6fb0';
      for (let g = 0; g < 16; g++) c.fillRect(x + 100 + g * 20, y + 150, 7, 106);
      c.fillRect(x + 96, y + 150, 320, 8);
      if (!lit) fit('GATE', x + 256, y + 22, 200, 30, '#7a2f1f');
    } else if (k === SHUTTER) {
      c.fillStyle = lit ? '#000' : '#8f979b';
      c.fillRect(x, y, 512, 256);
      if (!lit) {
        c.fillStyle = '#767e83';
        for (let r = 70; r < 256; r += 10) c.fillRect(x + 20, y + r, 472, 3);
        c.fillStyle = '#d8dbd7';
        c.fillRect(x, y, 512, 62);
      }
    } else {
      const s = EATERIES[k];
      c.fillStyle = s.board;
      c.fillRect(x, y, 512, 84);
      fit(s.name, x + 256, y + 36, 470, 50, s.ink);
      fit(s.sub, x + 256, y + 70, 420, 19, s.ink);
      // Glass front with a warm room behind it, a counter and a door
      c.fillStyle = lit ? '#ffcf87' : '#3b2c20';
      c.fillRect(x, y + 84, 512, 172);
      for (let n = 0; n < 26; n++) {
        c.fillStyle = `rgba(${lit ? '120,60,10' : '255,205,130'},${0.12 + rand() * 0.25})`;
        c.fillRect(x + rand() * 480, y + 96 + rand() * 110, 8 + rand() * 34, 6 + rand() * 26);
      }
      c.fillStyle = lit ? '#fff0cf' : '#f7d9a0';
      for (let n = 0; n < 7; n++) c.fillRect(x + 40 + n * 68, y + 98, 16, 9);
      c.fillStyle = lit ? '#5a3512' : '#7a5633';
      c.fillRect(x, y + 206, 330, 50);
      c.fillStyle = lit ? '#20140a' : '#20262a';
      for (const p of [0, 108, 216, 330, 420, 506]) c.fillRect(x + p, y + 84, 7, 172);
      c.fillRect(x, y + 84, 512, 7);
    }
    c.restore();
  }
  for (let k = 0; k < 8; k++) {
    const x = (k % COLS) * 512;
    const y = 1024 + Math.floor(k / COLS) * 256;
    if (k % 3 === 2) {
      // Plain wall with windows
      for (let n = 0; n < 4; n++) {
        const on = rand() > 0.6;
        c.fillStyle = lit ? (on ? '#ffe2ab' : '#000') : '#2f3a40';
        c.fillRect(x + 50 + n * 112, y + 74, 66, 118);
        if (!lit) {
          c.fillStyle = '#c9b78f';
          c.fillRect(x + 80 + n * 112, y + 74, 5, 118);
        }
      }
      continue;
    }
    // Open gallery with offices behind it and a board on the parapet
    c.fillStyle = lit ? '#000' : '#2b3334';
    c.fillRect(x, y, 512, 170);
    for (let n = 0; n < 4; n++) {
      const on = rand() > 0.5;
      c.fillStyle = lit ? (on ? '#d9efff' : '#050505') : '#57676c';
      c.fillRect(x + 24 + n * 122, y + 56, 88, 104);
    }
    c.fillStyle = lit ? '#000' : k % 2 ? '#a9d8d2' : '#eceae2';
    c.fillRect(x, y + 170, 512, 86);
    const hue = ['#c22f77', '#1e5aa8', '#6b2fa0', '#188a6d', '#c0392b', '#e08a1e', '#2d3e50', '#0f7f9c'][k];
    c.fillStyle = hue;
    c.fillRect(x + 70, y + 160, 372, 78);
    fit(UPPER[k], x + 256, y + 200, 340, 44, '#ffffff');
  }
}

/** Yellow field, blue bands: the club's colours, without its crest. */
function drawBanner(c: Ctx, w: number, h: number): void {
  c.fillStyle = '#ffd500';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#1b3f94';
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w * 0.2, 0);
  c.lineTo(w * 0.11, h);
  c.lineTo(0, h);
  c.moveTo(w, 0);
  c.lineTo(w * 0.89, 0);
  c.lineTo(w * 0.8, h);
  c.lineTo(w, h);
  c.fill();
  c.fillRect(0, h * 0.93, w, h * 0.07);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const put = (t: string, y: number, size: number, ink: string): void => {
    c.font = `900 ${size}px "Inter", "Noto Sans Malayalam", system-ui, sans-serif`;
    c.fillStyle = ink;
    c.fillText(t, w / 2, y, w * 0.62);
  };
  put('KERALA', h * 0.23, h * 0.28, '#1b3f94');
  put('BLASTERS FC', h * 0.52, h * 0.28, '#1b3f94');
  put('കേരള ബ്ലാസ്റ്റേഴ്സ്', h * 0.78, h * 0.15, '#1b3f94');
}

/** Frame, leather panels and wire of the football. Panels are the twelve pentagons. */
export function footballParts(r: number): { pentagons: THREE.Vector3[][]; seams: Array<[THREE.Vector3, THREE.Vector3]> } {
  const g = (1 + Math.sqrt(5)) / 2;
  const v: THREE.Vector3[] = [];
  for (const a of [-1, 1]) for (const b of [-g, g]) v.push(new THREE.Vector3(0, a, b), new THREE.Vector3(a, b, 0), new THREE.Vector3(b, 0, a));
  const near = (i: number): number[] => v.map((_, j) => j).filter((j) => j !== i && Math.abs(v[i].distanceTo(v[j]) - 2) < 1e-6);
  const corner = (i: number, j: number): THREE.Vector3 => v[i].clone().lerp(v[j], 1 / 3).setLength(r);
  const pentagons: THREE.Vector3[][] = [];
  const seams: Array<[THREE.Vector3, THREE.Vector3]> = [];
  v.forEach((p, i) => {
    const n = p.clone().normalize();
    const e1 = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const e2 = new THREE.Vector3().crossVectors(n, e1);
    const ring = near(i)
      .map((j) => corner(i, j))
      .sort((a, b) => Math.atan2(a.dot(e2), a.dot(e1)) - Math.atan2(b.dot(e2), b.dot(e1)));
    pentagons.push(ring);
    ring.forEach((c, k) => seams.push([c, ring[(k + 1) % 5]]));
    for (const j of near(i)) if (j > i) seams.push([corner(i, j), corner(j, i)]);
  });
  return { pentagons, seams };
}

export interface JlnRound {
  /** Two groups, so that the roadside pieces show from their own distance. */
  groups: THREE.Group[];
  /** Seats a few still people, once the people have loaded. */
  addDiners: (make: (spots: RiderSpot[], seed: number) => THREE.BufferGeometry, material: THREE.Material) => void;
  setWeather: (mode: WeatherMode, wet?: number) => void;
  update: (eye: THREE.Vector3) => void;
  dispose: () => void;
}

export { onRoad as stadiumRoad };

export function buildJlnRound(y: number, groundAt: (x: number, z: number) => number): JlnRound {
  const [cx, cz] = STADIUM_CENTRE;
  const site = new SiteMaterials();
  const { std, lit, tex } = site;
  const rand = seededRandom(20140526);
  const local = (u: number, out: number): number => groundAt(cx + rim(u, out)[0], cz + rim(u, out)[1]) - y;

  // One paved level all round, above both the covered ground and surrounding OSM roads
  let floor = 0;
  for (let i = 0; i < SEGMENTS; i += 2) for (const o of [-WALL_M, 0]) floor = Math.max(floor, local(i, o));
  floor = Math.max(floor + 0.18, 0.36 - y);

  const bays = tex(ATLAS.w, ATLAS.h, (c) => drawBays(c, false));
  const baysLit = canvasTexture(ATLAS.w / 2, ATLAS.h / 2, (c) => {
    c.scale(0.5, 0.5);
    drawBays(c, true);
  });
  const m = site.mats;
  m.bays = lit(std({ map: bays, emissiveMap: baysLit, roughness: 0.6 }), 0, 0.45, 1.15);
  m.plain = std({ vertexColors: true, roughness: 0.75 });
  m.paving = std({ side: THREE.DoubleSide, map: tex(256, 256, (c) => {
    c.fillStyle = '#a89e92';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const s = 150 + Math.floor(rand() * 34);
      c.fillStyle = `rgb(${s},${s - 8},${s - 18})`;
      c.fillRect(i * 32 + 1, j * 32 + 1, 30, 30);
    }
  }, true), roughness: 0.92 });
  m.asphalt = asphalt(std({ color: 0x3b4248, roughness: 0.92 }));
  m.kerb = std({ side: THREE.DoubleSide, map: tex(64, 16, (c) => {
    c.fillStyle = '#e9e9e4';
    c.fillRect(0, 0, 64, 16);
    c.fillStyle = '#26282a';
    c.fillRect(0, 0, 32, 16);
  }, true), roughness: 0.85 });
  m.lamp = lit(std({ color: 0xfff4d8 }), 0.1, 1.2, 2.6, 0xffdf9e);
  m.banner = lit(std({ map: tex(1536, 512, (c) => drawBanner(c, 1536, 512)), roughness: 0.8, side: THREE.DoubleSide }), 0, 0.1, 0.4);
  m.pennant = lit(std({ map: tex(128, 256, (c) => {
    c.fillStyle = '#ffd500';
    c.fillRect(0, 0, 128, 256);
    c.fillStyle = '#1b3f94';
    c.fillRect(0, 0, 128, 34);
    c.fillRect(0, 222, 128, 34);
    c.save();
    c.translate(64, 128);
    c.rotate(-Math.PI / 2);
    c.font = '900 46px "Inter", system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('KERALA', 0, -22, 170);
    c.fillText('BLASTERS', 0, 24, 176);
    c.restore();
  }), roughness: 0.8, side: THREE.DoubleSide }), 0, 0.1, 0.35);
  for (const k of ['banner', 'pennant']) {
    const mat = m[k] as THREE.MeshStandardMaterial;
    mat.emissiveMap = mat.map;
  }

  // ---------------------------------------------------------------- the ring
  const ring = new GeoBatch();
  /** Frame of bay `i` seen from the street: X to the right, Y up, Z out. */
  const bay = (i: number, out: number): { m: THREE.Matrix4; w: number } => {
    const a = rim(i, out);
    const b = rim(i + 1, out);
    const w = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const x = new THREE.Vector3((a[0] - b[0]) / w, 0, (a[1] - b[1]) / w);
    const f = new THREE.Matrix4().makeBasis(x, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-x.z, 0, x.x));
    return { m: f.setPosition((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2), w };
  };
  const tile = (f: THREE.Matrix4, k: number, w: number, h: number, y0: number, z: number): void => {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const u0 = (k % COLS) / COLS;
    const v1 = 1 - Math.floor(k / COLS) * (256 / ATLAS.h);
    for (let n = 0; n < 4; n++) uv.setXY(n, u0 + (uv.getX(n) * 0.996 + 0.002) / COLS, v1 - (1 - uv.getY(n)) * (256 / ATLAS.h));
    ring.add('bays', g, f.clone().multiply(at(0, y0 + h / 2, z)));
    g.dispose();
  };
  const seats: THREE.Matrix4[] = [];
  let diners: THREE.Mesh | null = null;
  const ORANGE = 0xb9583f;
  const LEVELS = [floor, floor + 3.9, (floor + 3.9 + 12.4) / 2, 12.4];
  const [low, high] = [LEVELS[1], LEVELS[2]];
  /** Underside of the name boards, where the awnings start. */
  const boardY = low - (84 / 256) * (low - floor);
  for (let i = 0; i < SEGMENTS; i++) {
    const { m: f, w } = bay(i, -WALL_M);
    const k = shopInBay(i);
    tile(f, k, w, LEVELS[1] - floor, floor, 0);
    tile(f, 16 + ((i * 5 + 2) % 8), w, high - low, low, 0);
    tile(f, 16 + ((i * 3 + 5) % 8), w, 12.4 - high, high, 0);
    // Pilaster between the bays, and slab edges
    const e = i % 9 === 5 || i % 9 === 6 ? ORANGE : 0xd9e6e2;
    ring.box('plain', e === ORANGE ? 1.1 : 0.55, 12.4 - floor, 0.7, f.clone().multiply(at(w / 2, (12.4 + floor) / 2, 0.25)), e);
    for (const h of [LEVELS[1], LEVELS[2]]) ring.box('plain', w, 0.4, 0.9, f.clone().multiply(at(0, h + 0.2, 0.45)), 0x9fd6cf);

    if (k >= SHUTTER) continue;
    const s = EATERIES[k];
    // Striped awning
    for (let n = 0; n < 8; n++) {
      ring.box('plain', w / 8.4, 0.05, 2.3, f.clone().multiply(at((n - 3.5) * (w / 8.4), boardY - 0.33, 1.2, 0.27)), s.awning[n % 2]);
    }
    ring.box('lamp', w * 0.8, 0.07, 0.12, f.clone().multiply(at(0, boardY - 0.2, 0.35)));
    // Tables and chairs on the paving, plants along the front
    const tables = i in NAMED ? 3 : 1;
    for (let n = 0; n < tables; n++) {
      const tx = (n - (tables - 1) / 2) * 2.9 + (rand() - 0.5) * 0.4;
      const tz = 4 + (n % 2) * 1.5 + rand() * 0.4;
      const t = f.clone().multiply(at(tx, floor, tz));
      ring.box('plain', 0.85, 0.05, 0.85, t.clone().multiply(at(0, 0.74, 0)), 0xd9d3c6);
      ring.box('plain', 0.09, 0.72, 0.09, t.clone().multiply(at(0, 0.36, 0)), 0x3a3d40);
      for (let q = 0; q < 3; q++) {
        const c = t.clone().multiply(at(0, 0, 0, 0, (q * Math.PI * 2) / 3 + i, 0)).multiply(at(0, 0, -0.78));
        const paint = [0x2e7d6b, 0xe7e4dc, 0xb0392b][(i + n) % 3];
        ring.box('plain', 0.42, 0.05, 0.42, c.clone().multiply(at(0, 0.44, 0)), paint);
        ring.box('plain', 0.42, 0.45, 0.04, c.clone().multiply(at(0, 0.68, -0.2)), paint);
        ring.box('plain', 0.36, 0.42, 0.36, c.clone().multiply(at(0, 0.21, 0)), 0x55595c);
        if (i >= 38 && i <= 62 && seats.length < MAX_DINERS && rand() < 0.45) seats.push(c.clone().multiply(at(0, 0.03, 0.02)));
      }
    }
    for (let n = 0; n < 3; n++) {
      const p = f.clone().multiply(at((n - 1) * (w / 3), floor, 7.6));
      ring.box('plain', 0.5, 0.5, 0.5, p.clone().multiply(at(0, 0.25, 0)), 0xe9e6de);
      for (let q = 0; q < 4; q++) {
        ring.box('plain', 0.12, 0.95, 0.5, p.clone().multiply(at(0, 0.45, 0, 0, (q * Math.PI) / 2 + n, 0)).multiply(at(0, 0.45, 0.2, 0.45)), q % 2 ? 0x5e8f34 : 0x3f7430);
      }
    }
  }

  /** Flat or sloping strip round the ring between two distances. */
  const strip = (key: string, o0: number, o1: number, h: (u: number, o: number) => number, uvU: number, uvV: number, gap = false): void => {
    const n = SEGMENTS * 2;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * SEGMENTS;
      for (const [e, o] of [o0, o1].entries()) {
        const p = rim(u, o);
        pos.push(p[0], h(u, e), p[1]);
        uv.push(u * uvU, e * uvV);
      }
      const open = gap && u >= JOIN[0] && u < JOIN[1];
      if (i < n && !open) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    ring.add(key, g);
    g.dispose();
  };
  const roadY = (u: number): number =>
    Math.min(floor - 0.16, Math.max(0.18 - y, local(u, 1) + 0.12, local(u, 5) + 0.12, local(u, 9.5) + 0.12));
  const roads = Array.from({ length: SEGMENTS + 1 }, (_, i) => roadY(i));
  const road = (u: number): number => roads[Math.floor(u)] + ((roads[Math.floor(u) + 1] ?? roads[0]) - roads[Math.floor(u)]) * (u % 1);
  strip('paving', -WALL_M - 0.2, 0, () => floor, 4, 4.6);
  strip('kerb', 0, 0.05, (u, e) => (e ? road(u) - 0.3 : floor), 9, 1);
  strip('asphalt', 0, 9.5, (u) => road(u), 1, 1);
  strip('kerb', 9.5, 9.9, (u) => road(u) + 0.14, 9, 1, true);
  strip('plain', 9.9, 11, (u, e) => (e ? local(u, 11) - 0.6 : road(u) + 0.14), 1, 1, true);

  // Parked cars and autos on both sides of the ring road
  const parked: Array<{ kind: VehicleKind; colour: number; m: THREE.Matrix4 }> = [];
  const park = (kind: VehicleKind, u: number, out: number, back: boolean): void => {
    const [px, pz] = rim(u, out);
    const [qx, qz] = rim(u + 0.2, out);
    parked.push({ kind, colour: Math.floor(rand() * 8), m: at(px, road(u % SEGMENTS), pz, 0, Math.atan2(qx - px, qz - pz) + (back ? Math.PI : 0), 0) });
  };
  for (let i = 32; i < 68; i++) {
    if (shopInBay(i) === GATE) continue;
    if (AUTO_STANDS.includes(i)) {
      for (const f of [0.17, 0.5, 0.83]) park('auto', i + f, 1.5, false);
      continue;
    }
    for (const inner of [true, false]) {
      if (!inner && i > JOIN[0] - 2 && i < JOIN[1] + 1) continue;
      if (rand() < (inner ? 0.62 : 0.45)) continue;
      const kind: VehicleKind = inner && rand() < 0.3 ? 'auto' : (['hatchback', 'suv', 'sedan'] as const)[Math.floor(rand() * 3)];
      park(kind, i + 0.3 + rand() * 0.4, inner ? 1.6 : 8.2, !inner);
    }
  }
  // A line of autos waiting on Stadium Road, just past the arch
  for (let n = 0; n < 5; n++) {
    const [px, pz] = onRoad(10 + n * 3.4, 7.3);
    parked.push({ kind: 'auto', colour: Math.floor(rand() * 8), m: at(px - cx, groundAt(px, pz) - y + 0.06, pz - cz, 0, Math.atan2(-ROAD.x, -ROAD.z), 0) });
  }
  const cars = buildParkedVehicles(parked);

  // Banner hung from the edge of the roof on the side that faces the station
  {
    const c = rim(49, -2.4);
    const f = at(c[0], 19.6, c[1], 0, Math.atan2(c[0], c[1]), 0);
    ring.add('banner', new THREE.PlaneGeometry(27, 9), f);
    for (const sx of [-13, 0, 13]) ring.box('plain', 0.08, 4.2, 0.08, f.clone().multiply(at(sx, 6.4, 0)), 0x9aa3a8);
  }

  const ringGroup = ring.build(m, ['lamp', 'paving', 'asphalt', 'kerb', 'bays']);
  ringGroup.name = 'jln-round';
  ringGroup.position.set(cx, y, cz);
  ringGroup.matrixAutoUpdate = true;
  ringGroup.children.forEach((o) => {
    (o as THREE.Mesh).castShadow = false;
  });
  ringGroup.add(cars.group);

  // ---------------------------------------------------------------- Stadium Road
  const by = groundAt(ARCH.x, ARCH.z);
  const X = new THREE.Vector3(-ROAD.z, 0, ROAD.x);
  const face = new THREE.Matrix4().makeBasis(X, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-ROAD.x, 0, -ROAD.z));
  const rb = new GeoBatch();
  m.slats = std({ map: tex(512, 128, (c) => {
    c.fillStyle = '#5b2a20';
    c.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = i % 2 ? '#6d3427' : '#4b2119';
      c.fillRect(i * 12.8, 0, 10.6, 112);
    }
    c.fillStyle = '#c0272d';
    c.fillRect(0, 108, 512, 20);
  }, true), roughness: 0.6, side: THREE.DoubleSide });
  const letterArt = (ink: string) => (c: Ctx): void => {
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.font = '800 112px "Inter", system-ui, sans-serif';
    c.fillText('GCDA', 1070, 92);
    c.fillRect(812, 10, 82, 82);
    c.clearRect(826, 24, 24, 24);
    c.clearRect(856, 54, 24, 24);
    c.font = '800 88px "Inter", system-ui, sans-serif';
    c.fillText('JAWAHARLAL NEHRU INTERNATIONAL STADIUM, KOCHI', 1024, 182, 2020);
  };
  m.letters = lit(
    std({ map: tex(2048, 192, letterArt('#41566b')), emissiveMap: tex(2048, 192, letterArt('#ffffff')), transparent: true, alphaTest: 0.35, roughness: 0.5, side: THREE.DoubleSide }),
    0, 0.45, 1.2
  );
  {
    // A deep canopy, wider at the top, on three posts that stand in splayed dark bases
    const [y0, y1, d] = [6.3, 8.9, 2.6];
    const [b0, b1] = [12, 14.6];
    const corners = (z: number): THREE.Vector3[] => [[-b0, y0], [b0, y0], [b1, y1], [-b1, y1]].map(([px, py]) => new THREE.Vector3(px, py, z));
    const quad = (p: THREE.Vector3[], tu: number): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry().setFromPoints([p[0], p[1], p[2], p[0], p[2], p[3]]);
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, tu, 0, tu, 1, 0, 0, tu, 1, 0, 1], 2));
      g.computeVertexNormals();
      return g;
    };
    const f = corners(d);
    const r = corners(-d);
    const [ax, az] = onRoad(0, MEDIAN.mid);
    const A = face.clone().setPosition(ax, by, az);
    rb.add('slats', quad(f, 6), A).add('slats', quad([r[1], r[0], r[3], r[2]], 6), A);
    rb.add('slats', quad([f[1], r[1], r[2], f[2]], 1), A).add('slats', quad([r[0], f[0], f[3], r[3]], 1), A);
    rb.box('plain', b0 * 2, 0.08, d * 2, A.clone().multiply(at(0, y0, 0)), 0xb02a28);
    rb.box('plain', b1 * 2, 0.12, d * 2, A.clone().multiply(at(0, y1, 0)), 0xe4e6e4);
    rb.add('letters', new THREE.PlaneGeometry(27.4, 2.57), A.clone().multiply(at(0, y1 + 1.32, d - 0.4)));
    for (const px of [-11.4, 0, 11.4]) {
      const base = new THREE.CylinderGeometry(0.75, 1.25, 3.7, 4, 1);
      base.rotateY(Math.PI / 4);
      rb.add('plain', base.toNonIndexed(), A.clone().multiply(at(px, 1.85, 0)).scale(new THREE.Vector3(1, 1, 1.7)), 0x39424c);
      for (const z of [-1.1, 1.1]) rb.box('plain', 0.34, y0 - 3.4, 0.34, A.clone().multiply(at(px, (y0 + 3.4) / 2, z)), 0x2b3138);
      rb.box('lamp', 1.6, 0.06, 0.3, A.clone().multiply(at(px + (px > 0 ? -4 : 4), y0 - 0.06, 0)));
    }
  }

  // The golden football on its two round steps
  m.gold = std({ color: 0xbd8d3c, roughness: 0.36, metalness: 0.5, side: THREE.DoubleSide });
  m.wire = std({ map: tex(64, 64, (c) => {
    c.strokeStyle = '#c69a4a';
    c.lineWidth = 7;
    c.strokeRect(0, 0, 64, 64);
  }, true), transparent: true, depthWrite: false, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
  {
    const [bx, bz] = FOOTBALL;
    const gy = groundAt(bx, bz);
    rb.add('plain', new THREE.CylinderGeometry(2.05, 2.1, 0.6, 40), at(bx, gy + 0.28, bz), 0x77746f);
    rb.add('plain', new THREE.CylinderGeometry(1.42, 1.46, 1.05, 40), at(bx, gy + 1.08, bz), 0x6b6864);
    const O = at(bx, gy + 1.58 + BALL_R, bz, 0.35, 0.5, 0.1);
    const { pentagons, seams } = footballParts(BALL_R);
    for (const p of pentagons) {
      // Fan of small triangles pushed out onto the sphere, so the panel is domed
      const mid = p.reduce((s, q) => s.add(q), new THREE.Vector3()).setLength(BALL_R);
      const N = 4;
      const pts: THREE.Vector3[] = [];
      p.forEach((a, k) => {
        const b = p[(k + 1) % 5];
        const q = (u: number, v: number) =>
          mid.clone().multiplyScalar(1 - (u + v) / N).addScaledVector(a, u / N).addScaledVector(b, v / N).setLength(BALL_R);
        for (let u = 0; u < N; u++) for (let v = 0; u + v < N; v++) {
          pts.push(q(u, v), q(u + 1, v), q(u, v + 1));
          if (u + v + 1 < N) pts.push(q(u + 1, v), q(u + 1, v + 1), q(u, v + 1));
        }
      });
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      g.setAttribute('normal', new THREE.Float32BufferAttribute(pts.flatMap((q) => q.clone().normalize().toArray()), 3));
      rb.add('gold', g, O);
    }
    for (const [a, b] of seams) {
      for (let k = 0; k < 3; k++) {
        const p = a.clone().lerp(b, k / 3).setLength(BALL_R).applyMatrix4(O);
        const q = a.clone().lerp(b, (k + 1) / 3).setLength(BALL_R).applyMatrix4(O);
        rb.beam('gold', p, q, 0.075, 0.06);
      }
    }
    const wire = new THREE.SphereGeometry(BALL_R * 0.985, 28, 18);
    const uv = wire.attributes.uv as THREE.BufferAttribute;
    for (let n = 0; n < uv.count; n++) uv.setXY(n, uv.getX(n) * 72, uv.getY(n) * 36);
    rb.add('wire', wire, O);
  }

  // Paved middle strip and footways, with painted kerbs, in place of bare ground
  const path = (from: number, to: number, r0: number, r1: number): void => {
    const n = Math.ceil((to - from) / 6);
    const rows = Array.from({ length: n + 1 }, (_, i) => {
      const s = from + ((to - from) * i) / n;
      const [a, b] = [onRoad(s, r0), onRoad(s, r1)];
      return { s, a, b, y: Math.max(groundAt(...a), groundAt(...b), 0.14) + 0.18 };
    });
    for (let i = 0; i < n; i++) {
      const [p, q] = [rows[i], rows[i + 1]];
      const quad = (key: string, v: Array<[readonly [number, number], number]>, uv: number[]): void => {
        const g = new THREE.BufferGeometry();
        const t = [0, 1, 2, 0, 2, 3];
        g.setAttribute('position', new THREE.Float32BufferAttribute(t.flatMap((k) => [v[k][0][0], v[k][1], v[k][0][1]]), 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(t.flatMap((k) => [uv[k * 2], uv[k * 2 + 1]]), 2));
        g.computeVertexNormals();
        rb.add(key, g);
      };
      const w = (r1 - r0) / 2.4;
      quad('paving', [[p.a, p.y], [q.a, q.y], [q.b, q.y], [p.b, p.y]], [0, p.s / 2.4, 0, q.s / 2.4, w, q.s / 2.4, w, p.s / 2.4]);
      const k = [p.s, 0, q.s, 0, q.s, 1, p.s, 1];
      quad('kerb', [[p.a, p.y - 0.4], [q.a, q.y - 0.4], [q.a, q.y], [p.a, p.y]], k);
      quad('kerb', [[p.b, p.y - 0.4], [q.b, q.y - 0.4], [q.b, q.y], [p.b, p.y]], k);
    }
    for (const e of [rows[0], rows[n]]) {
      rb.box('plain', r1 - r0, 0.4, 0.12, face.clone().setPosition((e.a[0] + e.b[0]) / 2, e.y - 0.205, (e.a[1] + e.b[1]) / 2), 0xe9e9e4);
    }
  };
  path(MEDIAN.from, ROAD_M, MEDIAN.mid - MEDIAN.half, MEDIAN.mid + MEDIAN.half);
  path(-12, ROAD_M - 8, 8.4, 12);
  path(-12, ROAD_M - 8, -13.2, -9.6);

  // Twin-arm lamp posts down the middle of the road, with club pennants
  for (let s = 20; s < ROAD_M - 14; s += 24) {
    const [px, pz] = onRoad(s, MEDIAN.mid);
    const P = face.clone().setPosition(px, groundAt(px, pz), pz);
    rb.box('plain', 0.16, 8, 0.16, P.clone().multiply(at(0, 4, 0)), 0x5f6a70);
    rb.box('plain', 3.6, 0.1, 0.1, P.clone().multiply(at(0, 7.9, 0)), 0x5f6a70);
    for (const sx of [-1, 1]) {
      rb.box('lamp', 0.7, 0.1, 0.24, P.clone().multiply(at(sx * 1.6, 7.8, 0)));
      rb.add('pennant', new THREE.PlaneGeometry(0.95, 2.3), P.clone().multiply(at(sx * 0.62, 5.6, 0)));
    }
  }
  const roadGroup = rb.build(m, ['paving', 'kerb', 'lamp', 'wire', 'letters', 'pennant']);
  roadGroup.name = 'jln-stadium-road';

  return {
    groups: [ringGroup, roadGroup],
    addDiners: (make, material) => {
      diners = new THREE.Mesh(make(seats.map((matrix) => ({ matrix, seated: true })), 77), material);
      ringGroup.add(diners);
    },
    setWeather: (mode, wet) => site.setWeather(mode, wet),
    update: (eye) => {
      const d = Math.hypot(eye.x - cx, eye.z - cz);
      cars.group.visible = d < 520;
      if (diners) diners.visible = d < 380;
    },
    dispose: () => {
      for (const g of [ringGroup, roadGroup]) g.children.forEach((o) => (o as THREE.Mesh).geometry?.dispose());
      cars.dispose();
      baysLit.dispose();
      site.dispose();
    },
  };
}
