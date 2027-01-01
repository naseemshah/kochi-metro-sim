// SPDX-License-Identifier: GPL-3.0-or-later
//
// The north end of the line at Aluva: the track runs on past the platform to a dead end on its own
// pier, and a glazed footbridge leaves the station concourse, crosses the highway and turns towards
// the town, after a photograph of the real one.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import { GeoBatch, at, frameAt, type PathLike, type Profile } from './geoKit';
import { grimeMap, paintGrime } from './grime';
import type { MallSystem } from './malls';
import { SiteMaterials, word, type Ctx, type Zone } from './siteKit';

/** Track beyond the start of the mapped line, to the buffer stops. */
export const DEAD_END_M = 22;

/** The line, carried straight on for the dead end. */
export function extendedLine(spline: TrackSpline): PathLike {
  const p = spline.sampleAt(0);
  // Forward along the track is +X of the frame turned a quarter to the left
  return {
    sampleAt: (s) => (s >= 0 ? spline.sampleAt(s) : { x: p.x + p.rz * s, y: p.y, z: p.z - p.rx * s, rx: p.rx, rz: p.rz }),
  };
}

/** Where the bridge leaves the concourse, turns and comes down: [along the line, right of it]. */
const LEGS = [[40, 7.2], [40, 50], [64, 67]] as const;
const HALF = 1.95;
const FLOOR_BELOW_RAIL_M = 5.5;
export function aluvaZones(spline: TrackSpline): Zone[] {
  const line = extendedLine(spline);
  const spot = (a: number, r: number, radius: number): Zone => {
    const p = line.sampleAt(Math.min(a, 0));
    const q = a > 0 ? spline.sampleAt(a) : p;
    return { x: q.x + q.rx * r, z: q.z + q.rz * r, r: radius };
  };
  const out: Zone[] = [];
  for (let s = -DEAD_END_M - 2; s < 4; s += 5) out.push(spot(s, -1.85, 8));
  for (let i = 0; i < LEGS.length - 1; i++) {
    const [a, b] = [LEGS[i], LEGS[i + 1]];
    for (let k = 0; k <= 8; k++) out.push(spot(a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8, 5));
  }
  out.push(spot(LEGS[2][0], LEGS[2][1], 11));
  return out;
}

const stationName = (ctx: Ctx): void => {
  ctx.fillStyle = '#f4f6f5';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#0d9a94';
  ctx.fillRect(0, 0, 26, 128);
  word(ctx, 'ALUVA METRO', 56, 88, '800 66px Inter, Arial, sans-serif', '#123c46', 2);
  ctx.fillStyle = '#123c46';
  ctx.font = '700 54px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
  ctx.fillText('ആലുവ മെട്രോ', 640, 88, 340);
  paintGrime(ctx, { seed: 51, amount: 0.7 });
};

const chevrons = (ctx: Ctx): void => {
  ctx.fillStyle = '#f3f3ef';
  ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = '#c8202b';
  for (let x = -64; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 32, 0);
    ctx.lineTo(x + 64, 0);
    ctx.lineTo(x + 32, 64);
    ctx.fill();
  }
  paintGrime(ctx, { seed: 52, amount: 0.9 });
};

export function buildAluva(spline: TrackSpline): MallSystem {
  const site = new SiteMaterials();
  const { std, lit, tex, mats } = site;
  const line = extendedLine(spline);
  const louvre = tex(64, 128, (ctx) => {
    ctx.fillStyle = '#c9cfd0';
    ctx.fillRect(0, 0, 64, 128);
    for (let y = 0; y < 128; y += 16) {
      ctx.fillStyle = '#8f989b';
      ctx.fillRect(0, y, 64, 5);
      ctx.fillStyle = '#e4e8e8';
      ctx.fillRect(0, y + 5, 64, 3);
    }
  }, true);
  const ribs = tex(64, 64, (ctx) => {
    ctx.fillStyle = '#2f9fc0';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#1f7c9b';
    ctx.fillRect(0, 0, 64, 12);
    ctx.fillStyle = '#58bdd8';
    ctx.fillRect(0, 14, 64, 8);
  }, true);
  const nameTex = tex(1024, 128, stationName);
  const chevronTex = tex(512, 64, chevrons);
  Object.assign(mats, {
    louvre: std({ map: louvre, roughness: 0.55, metalness: 0.3 }),
    roof: std({ map: ribs, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }),
    white: std({ map: grimeMap(0.5), color: 0xeef1f0, roughness: 0.55 }),
    concrete: std({ map: grimeMap(0.5), color: 0xb9b8b1, roughness: 0.9 }),
    floor: std({ color: 0x8d9496, roughness: 0.7 }),
    ceiling: lit(std({ color: 0xdfe5e4, roughness: 0.8, side: THREE.DoubleSide }), 0.05, 0.3, 0.75, 0xfff0d0),
    glass: std({ color: 0xa9cdc8, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide }),
    name: lit(std({ map: nameTex, emissiveMap: nameTex, roughness: 0.5 }), 0.05, 0.2, 0.7),
    chevron: lit(std({ map: chevronTex, emissiveMap: chevronTex, roughness: 0.5 }), 0.05, 0.2, 0.45),
    red: lit(std({ color: 0xff3a30, roughness: 0.4 }), 1.2, 2.2, 3.6, 0xff1a10),
  });
  const groups: THREE.Group[] = [];

  // ---------------------------------------------------------------- dead end
  {
    const b = new GeoBatch();
    const off = -spline.getTrackCentreAt(0) / 2;
    const end = frameAt(line, -DEAD_END_M + 0.2, off, 0, Math.PI);
    const p = (x: number, y: number, z: number, ry = 0) => end.clone().multiply(at(x, y, z, 0, ry));
    // Wall across the end of the deck, with a striped board and a red lamp for each track
    b.box('concrete', 9.0, 1.75, 0.3, p(0, 0.45, 0));
    b.box('white', 9.0, 0.08, 0.4, p(0, 1.36, 0));
    const board = new THREE.PlaneGeometry(7.6, 0.62);
    for (const [z, ry] of [[0.17, 0], [-0.17, Math.PI]] as const) b.add('chevron', board, p(0, 0.86, z, ry));
    board.dispose();
    for (const x of [-off, off]) {
      b.box('white', 0.1, 1.2, 0.1, p(x, 1.9, 0));
      b.box('concrete', 0.42, 0.42, 0.16, p(x, 2.55, -0.02));
      const lamp = new THREE.SphereGeometry(0.13, 12, 8);
      for (const z of [0.09, -0.13]) b.add('red', lamp, p(x, 2.55, z));
      lamp.dispose();
    }
    const deadEnd = b.build(mats, ['chevron', 'red']);
    deadEnd.name = 'aluva-dead-end';
    groups.push(deadEnd);
  }

  // ---------------------------------------------------------------- footbridge
  {
    const b = new GeoBatch();
    const y = spline.sampleAt(LEGS[0][0]).y - FLOOR_BELOW_RAIL_M;
    const pts = LEGS.map(([a, r]) => {
      const p = spline.sampleAt(a);
      return new THREE.Vector3(p.x + p.rx * r, y, p.z + p.rz * r);
    });
    const box = (r: number, u0: number, u1: number): Profile => [[-r, u1], [r, u1], [r, u0], [-r, u0]];
    const [GLASS0, GLASS1, EAVE] = [0.32, 2.62, 3.3];
    const roof = (w: number): Profile => Array.from({ length: 9 }, (_, k) => {
      const t = (k / 8) * 2 - 1;
      return [t * w, EAVE + 0.72 * (1 - t * t)];
    });
    const columnGeo = new THREE.CylinderGeometry(0.62, 0.62, 1, 20);
    const column = (path: PathLike, d: number) => {
      const m = frameAt(path, d, 0, 0);
      const h = y - 0.95;
      b.add('white', columnGeo, m.clone().multiply(at(0, -0.95 - h / 2, 0)).scale(new THREE.Vector3(1, h, 1)));
      b.box('white', 3.6, 0.5, 1.5, m.clone().multiply(at(0, -0.95, 0)));
      b.box('concrete', 2.2, 0.7, 2.2, m.clone().multiply(at(0, -y + 0.35, 0)));
    };
    for (let i = 0; i < 2; i++) {
      const [a, c] = [pts[i], pts[i + 1]];
      const len = Math.hypot(c.x - a.x, c.z - a.z);
      const [tx, tz] = [(c.x - a.x) / len, (c.z - a.z) / len];
      const path: PathLike = { sampleAt: (d) => ({ x: a.x + tx * d, y, z: a.z + tz * d, rx: -tz, rz: tx }) };
      const d0 = i ? 1.2 : 0;
      const d1 = i ? len : len - 1.2;
      const run = [d0, d1];
      b.ribbon('floor', path, run, box(HALF - 0.05, -0.12, 0), { closed: true, caps: true });
      b.ribbon('ceiling', path, run, [[HALF - 0.1, EAVE - 0.25], [-HALF + 0.1, EAVE - 0.25]]);
      b.ribbon('roof', path, run, roof(HALF + 0.5), { uv: [0.25, 1 / 0.5] });
      for (const side of [1, -1] as const) {
        const face = (r: number, u0: number, u1: number): Profile => (side === 1 ? [[r, u1], [r, u0]] : [[-r, u0], [-r, u1]]);
        // Louvred bands below and above the glass, each with a white rail along its edges
        const band = (u0: number, u1: number): Profile => {
          const p: Profile = [[HALF - 0.08, u1], [HALF + 0.1, u1], [HALF + 0.1, u0], [HALF - 0.08, u0]];
          return side === 1 ? p : (p.map(([r, u]) => [-r, u]) as Profile).reverse();
        };
        b.ribbon('louvre', path, run, band(-0.85, GLASS0), { closed: true, caps: true, uv: [1 / 0.6, 1] });
        b.ribbon('louvre', path, run, band(GLASS1, EAVE), { closed: true, caps: true, uv: [1 / 0.6, 1] });
        for (const u of [-0.88, GLASS0, GLASS1, EAVE]) {
          b.beam('white', new THREE.Vector3(side * (HALF + 0.06), u, 0).applyMatrix4(frameAt(path, d0)), new THREE.Vector3(side * (HALF + 0.06), u, 0).applyMatrix4(frameAt(path, d1)), 0.14);
        }
        b.ribbon('glass', path, run, face(HALF + 0.02, GLASS0, GLASS1));
        // White posts and one diagonal a bay, leaning towards the middle of the span
        const bays = Math.round((d1 - d0) / 4.2);
        const w = (d1 - d0) / bays;
        for (let k = 0; k <= bays; k++) {
          const m = frameAt(path, d0 + k * w);
          b.box('white', 0.16, GLASS1 - GLASS0, 0.16, m.clone().multiply(at(side * (HALF - 0.06), (GLASS0 + GLASS1) / 2, 0)));
          if (k === bays) continue;
          const lean = k < bays / 2;
          b.beam(
            'white',
            new THREE.Vector3(side * (HALF - 0.08), lean ? GLASS1 : GLASS0, 0).applyMatrix4(m),
            new THREE.Vector3(side * (HALF - 0.08), lean ? GLASS0 : GLASS1, 0).applyMatrix4(frameAt(path, d0 + (k + 1) * w)),
            0.13
          );
        }
        // Name over the carriageway, on both faces
        if (i === 0) {
          const g = new THREE.PlaneGeometry(11.2, 1.4);
          b.add('name', g, frameAt(path, 27, side * (HALF + 0.17), 1.55, (side * Math.PI) / 2));
          g.dispose();
        }
      }
      if (i === 0) {
        // Collar at the concourse wall, then a column between the carriageways and one at the bend
        b.ribbon('white', path, [-0.6, 0.7], box(HALF + 0.55, -1.2, EAVE + 0.85), { closed: true, caps: true });
        column(path, 21.4);
        column(path, len - 0.6);
      } else {
        column(path, len * 0.55);
        // Stair and lift hall at the town end, with its door towards the street
        const m = frameAt(path, len + 3.2, 0, -y);
        const h = y + EAVE + 0.5;
        b.box('white', 8.4, h, 6.8, m.clone().multiply(at(0, h / 2, 0)));
        b.box('roof', 9.4, 0.4, 7.8, m.clone().multiply(at(0, h + 0.2, 0)));
        for (const s of [1, -1]) {
          b.box('floor', 0.06, h - 5.2, 4.6, m.clone().multiply(at(s * 4.21, h / 2 + 1.6, 0)));
          for (let u = 5; u < h - 1; u += 1.6) b.box('white', 0.12, 0.12, 4.8, m.clone().multiply(at(s * 4.23, u, 0)));
          b.box('floor', 0.08, 3.1, 3.4, m.clone().multiply(at(s * 4.21, 1.55, 0)));
          b.box('roof', 2.2, 0.16, 4.4, m.clone().multiply(at(s * 5.2, 3.5, 0)));
        }
      }
    }
    // The bend: an eight-sided bay that takes up the turn between the two legs
    const bend = at(pts[1].x, y, pts[1].z, 0, Math.PI / 8);
    const drum = (key: string, r: number, u0: number, u1: number) => {
      const g = new THREE.CylinderGeometry(r, r, u1 - u0, 8, 1, key === 'glass');
      b.add(key, g, bend.clone().multiply(at(0, (u0 + u1) / 2, 0)));
      g.dispose();
    };
    drum('louvre', HALF + 0.42, -0.85, 0.02);
    drum('white', HALF + 0.46, EAVE - 0.3, EAVE + 0.02);
    const cap = new THREE.CylinderGeometry(0.3, HALF + 0.95, 0.75, 8);
    b.add('roof', cap, bend.clone().multiply(at(0, EAVE + 0.38, 0)));
    cap.dispose();
    columnGeo.dispose();
    const g = b.build(mats, ['glass', 'name']);
    g.name = 'aluva-footbridge';
    groups.push(g);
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
