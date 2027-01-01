// SPDX-License-Identifier: GPL-3.0-or-later
//
// Vyttila flyover: six lanes of the NH 66 bypass pass under the metro, nearly square to it, and over
// Vyttila junction, before Vyttila station. The course is that of the two mapped carriageways
// (OpenStreetMap, ODbL); length and spans follow published figures (about 700 m with its ramps, 40 m
// over the junction). Colours follow photographs. The metro stands lower in the game than it really
// does, so the deck is low and thin where the two cross, and only cars drive over it.
import * as THREE from 'three';
import { GeoBatch, at, frameAt, type Profile } from './geoKit';
import type { MallSystem } from './malls';
import { SiteMaterials, polyPath, word, type Pt, type Zone } from './siteKit';
import { createProceduralVehicle, type VehicleKind } from './vehicles';
import { asphalt } from './asphalt';

/** Middle between the two carriageways, north to south. */
const COURSE: Pt[] = [
  [-3434.4, 15405], [-3433.6, 15450], [-3429.3, 15500], [-3424.4, 15550], [-3420.3, 15600], [-3417.3, 15650],
  [-3414.5, 15700], [-3411.7, 15750], [-3408.8, 15800], [-3406.5, 15850], [-3404.1, 15900], [-3401.8, 15950],
  [-3400.5, 16000], [-3400.2, 16050], [-3400, 16085],
];
export const DECK_HALF = 13.2;
/** Road surface where the flyover is level, and the depth of its deck there. */
export const DECK_TOP_Y = 4.95;
export const DECK_DEPTH = 0.75;
/** Top of the edge walls above the road surface. */
export const EDGE_H = 1.35;
const LEVEL_M = 420;
const LANES = [2.7, 6.1, 9.6];

const base = polyPath(COURSE);
export const FLYOVER_M = base.length;
/** Distance along the flyover of the point under the metro. */
export const CROSSING_M = (() => {
  let best = 0;
  for (let s = 0; s < FLYOVER_M; s++) if (Math.abs(base.sampleAt(s).z - 15734.5) < Math.abs(base.sampleAt(best).z - 15734.5)) best = s;
  return best;
})();

export function deckY(s: number): number {
  const edge = Math.min(s, FLYOVER_M - s);
  const ramp = (FLYOVER_M - LEVEL_M) / 2;
  const t = Math.min(1, Math.max(0, edge / ramp));
  return 0.16 + (DECK_TOP_Y - 0.16) * t * t * (3 - 2 * t);
}

export const flyoverPath = polyPath(COURSE, deckY);

/** Pier places: 20 m either side of the crossing, clear of the road below, then every 32 m. */
export const FLYOVER_PIERS: number[] = (() => {
  const out: number[] = [];
  for (const dir of [-1, 1]) {
    for (let d = 20; ; d += 32) {
      const s = CROSSING_M + dir * d;
      if (s < 0 || s > FLYOVER_M || deckY(s) < 3.6) break;
      out.push(s);
    }
  }
  return out.sort((a, b) => a - b);
})();

export function flyoverZones(): Zone[] {
  const out: Zone[] = [];
  for (let s = 0; s <= FLYOVER_M; s += 9) {
    const p = flyoverPath.sampleAt(s);
    out.push({ x: p.x, z: p.z, r: DECK_HALF + 3 });
  }
  return out;
}

const BLUE = 0x4fb4dc;
const MAROON = 0x8a4a3f;

export interface Flyover extends MallSystem {
  update: (elapsedSec: number, eye: THREE.Vector3) => void;
}

export function buildVyttilaFlyover(): Flyover {
  const site = new SiteMaterials();
  const { std, tex, lit } = site;
  const stripes = (a: string, b: string, slant: number) =>
    tex(64, 64, (ctx) => {
      ctx.fillStyle = a;
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillStyle = b;
      for (const y of [-64, 0, 64]) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(64, y + slant);
        ctx.lineTo(64, y + slant + 32);
        ctx.lineTo(0, y + 32);
        ctx.fill();
      }
    }, true);
  const nhBoard = tex(1024, 256, (ctx) => {
    ctx.fillStyle = '#0b6a33';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#f4f7f4';
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, 1000, 232);
    ctx.fillStyle = '#f4f7f4';
    ctx.fillRect(40, 60, 190, 136);
    word(ctx, 'NH', 66, 118, '800 50px Arial, sans-serif', '#10151a');
    word(ctx, '66', 96, 184, '800 66px Arial, sans-serif', '#10151a');
    word(ctx, 'VYTTILA FLYOVER', 270, 122, '800 72px Arial, sans-serif', '#f4f7f4', 2);
    word(ctx, 'വൈറ്റില മേൽപ്പാലം', 270, 206, '700 58px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif', '#f4f7f4');
  });
  const mats = Object.assign(site.mats, {
    paint: std({ vertexColors: true, roughness: 0.75 }),
    asphalt: asphalt(std({ color: 0x3a3d40, roughness: 0.92 })),
    kerb: std({ map: stripes('#f0efe9', '#1b1c1e', 0), roughness: 0.8 }),
    chevron: std({ map: stripes('#f2c21d', '#16171a', 40), roughness: 0.75 }),
    board: lit(std({ map: nhBoard, emissiveMap: nhBoard, roughness: 0.5 }), 0.05, 0.25, 0.7),
    lamp: lit(std({ color: 0xf6f3e6, roughness: 0.4 }), 0, 0.5, 3, 0xfff0cc),
  });

  const b = new GeoBatch();
  const steps: number[] = [];
  for (let s = 0; s < FLYOVER_M - 4; s += 8) steps.push(s);
  steps.push(FLYOVER_M);
  const H = DECK_HALF;
  const C = { closed: true, caps: true };
  // Pale deck, deeper away from the crossing, where the metro leaves more room
  const deck = (s: number): Profile => {
    const deep = Math.min(deckY(s) - 0.02, DECK_DEPTH + 0.45 * Math.min(1, Math.max(0, Math.abs(s - CROSSING_M) - 18) / 6));
    return [[-H, -0.04], [H, -0.04], [H, -Math.min(0.5, deep)], [H - 2.4, -deep], [-H + 2.4, -deep], [-H, -Math.min(0.5, deep)]];
  };
  const deckSteps = [...steps, CROSSING_M - 24, CROSSING_M - 18, CROSSING_M + 18, CROSSING_M + 24].sort((p, q) => p - q);
  b.ribbon('paint', flyoverPath, deckSteps, deck, { ...C, color: 0xcfd0ca });
  for (const side of [-1, 1]) {
    const [r0, r1] = side < 0 ? [-H + 0.45, -0.55] : [0.55, H - 0.45];
    b.ribbon('asphalt', flyoverPath, steps, [[r0, 0], [r1, 0]]);
    for (const x of [1.0, 11.45]) b.ribbon('paint', flyoverPath, steps, [[side * x - 0.07, 0.03], [side * x + 0.07, 0.03]], { color: 0xe9e7df });
    for (const x of [4.4, 7.85]) {
      for (let s = 5; s < FLYOVER_M - 5; s += 9) b.ribbon('paint', flyoverPath, [s, s + 3], [[side * x - 0.07, 0.03], [side * x + 0.07, 0.03]], { color: 0xe9e7df });
    }
    // Black and white edge wall with sky-blue panels on it
    const e = side * (H - 0.22);
    b.ribbon('kerb', flyoverPath, steps, [[e - 0.22, -0.03], [e - 0.22, 0.6], [e + 0.22, 0.6], [e + 0.22, -0.03]], { uv: [1, 0.5] });
    b.ribbon('paint', flyoverPath, steps, [[e - 0.04, EDGE_H], [e + 0.04, EDGE_H], [e + 0.04, 0.62], [e - 0.04, 0.62]], { closed: true, color: BLUE });
    for (let s = 1; s < FLYOVER_M; s += 4) b.box('paint', 0.14, 0.78, 0.1, frameAt(flyoverPath, s, e, 0.98), 0xe7ecec);
  }
  // Median: chevrons below, sky-blue panels above
  b.ribbon('chevron', flyoverPath, steps, [[-0.3, -0.03], [-0.16, 0.75], [0.16, 0.75], [0.3, -0.03]], { uv: [1.2, 0.5] });
  b.ribbon('paint', flyoverPath, steps, [[-0.04, EDGE_H], [0.04, EDGE_H], [0.04, 0.75], [-0.04, 0.75]], { closed: true, color: BLUE });
  // Maroon piers with wide heads
  for (const s of FLYOVER_PIERS) {
    const y = deckY(s);
    const under = y - DECK_DEPTH - (Math.abs(s - CROSSING_M) < 24 ? 0.15 : 0.45);
    const f = frameAt(flyoverPath, s, 0, -y);
    b.box('paint', H * 2 - 4.4, 0.75, 1.9, f.clone().multiply(at(0, under - 0.34, 0)), MAROON);
    b.box('paint', 11, 0.6, 1.7, f.clone().multiply(at(0, under - 1, 0)), MAROON);
    b.box('paint', 6.4, under - 1.2, 1.6, f.clone().multiply(at(0, (under - 1.2) / 2, 0)), MAROON);
  }
  // Earth-filled ramps between concrete walls
  for (const [from, to] of [[4, FLYOVER_PIERS[0] - 10], [FLYOVER_PIERS[FLYOVER_PIERS.length - 1] + 10, FLYOVER_M - 4]]) {
    const run = steps.filter((s) => s > from && s < to);
    b.ribbon('paint', flyoverPath, [from, ...run, to], (s) => [[-H + 0.3, -0.3], [H - 0.3, -0.3], [H - 0.3, -deckY(s)], [-H + 0.3, -deckY(s)]], { ...C, color: 0xb9b8b0 });
  }
  // Lamps on the median, none under the metro
  for (let s = 18; s < FLYOVER_M; s += 36) {
    if (Math.abs(s - CROSSING_M) < 15) continue;
    b.box('paint', 0.2, 9.6, 0.2, frameAt(flyoverPath, s, 0, 5.4), 0x9aa3a8);
    b.box('paint', 5, 0.1, 0.12, frameAt(flyoverPath, s, 0, 10.2), 0x9aa3a8);
    for (const x of [-2.6, 2.6]) b.box('lamp', 0.9, 0.12, 0.32, frameAt(flyoverPath, s, x, 10.12));
  }
  // Road sign over each carriageway, facing the traffic that comes up the ramp
  const sheet = new THREE.PlaneGeometry(9.6, 2.4);
  for (const [s, side] of [[70, -1], [FLYOVER_M - 70, 1]] as const) {
    // Southbound traffic keeps to the east, which is the left-hand side of this course
    const f = frameAt(flyoverPath, s, side * 6.8, 0, side < 0 ? 0 : Math.PI);
    for (const x of [-6.1, 5.9]) b.box('paint', 0.24, 8.4, 0.24, f.clone().multiply(at(x, 4.2, 0)), 0x8c9599);
    b.box('paint', 12.2, 0.3, 0.3, f.clone().multiply(at(0, 7.9, 0)), 0x8c9599);
    b.box('paint', 9.8, 2.6, 0.12, f.clone().multiply(at(0, 7, 0.22)), 0x7a8387);
    b.add('board', sheet, f.clone().multiply(at(0, 7, 0.31)));
  }
  sheet.dispose();
  const deckGroup = b.build(mats, ['asphalt', 'lamp', 'board']);
  deckGroup.name = 'vyttila-flyover';

  // --- Cars ---------------------------------------------------------------------------------------------
  const cars = new THREE.Group();
  cars.name = 'vyttila-flyover-cars';
  const kinds: VehicleKind[] = ['hatchback', 'sedan', 'suv', 'hatchback', 'auto'];
  const fleet = Array.from({ length: 16 }, (_, i) => {
    const rig = createProceduralVehicle(kinds[i % kinds.length], i * 3 + 1);
    cars.add(rig.group);
    const lane = i % 3;
    return { g: rig.group, south: i % 2 === 0, lane: LANES[lane], start: ((i * 0.377) % 1) * FLYOVER_M, v: [13.5, 12, 10][lane] };
  });
  // One lane never overtakes itself: cars in it share a speed and start well apart
  for (const south of [true, false]) {
    for (const lane of LANES) {
      const row = fleet.filter((c) => c.south === south && c.lane === lane);
      row.forEach((c, k) => (c.start = ((k + lane / 12) / row.length) * FLYOVER_M));
    }
  }
  const up = new THREE.Vector3(0, 1, 0);
  const [fwd, side, m] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix4()];
  function update(elapsedSec: number, eye: THREE.Vector3): void {
    const mid = flyoverPath.sampleAt(CROSSING_M);
    cars.visible = Math.hypot(eye.x - mid.x, eye.z - mid.z) < 700;
    if (!cars.visible) return;
    for (const c of fleet) {
      const run = (c.start + elapsedSec * c.v) % (FLYOVER_M - 8);
      const s = 4 + (c.south ? run : FLYOVER_M - 8 - run);
      const p = flyoverPath.sampleAt(s);
      const o = c.south ? -c.lane : c.lane;
      const d = c.south ? 1 : -1;
      const climb = ((deckY(Math.min(FLYOVER_M, s + 1)) - deckY(Math.max(0, s - 1))) / 2) * d;
      fwd.set(p.rz * d, climb, -p.rx * d).normalize();
      side.crossVectors(up, fwd).normalize();
      m.makeBasis(side, new THREE.Vector3().crossVectors(fwd, side), fwd);
      c.g.quaternion.setFromRotationMatrix(m);
      c.g.position.set(p.x + p.rx * o, p.y + 0.02, p.z + p.rz * o);
    }
  }

  const start = flyoverPath.sampleAt(CROSSING_M);
  update(0, new THREE.Vector3(start.x, 0, start.z));
  site.setWeather('day');
  return {
    groups: [deckGroup, cars],
    setWeather: (mode, wet) => site.setWeather(mode, wet),
    update,
    dispose: () => {
      for (const g of [deckGroup, cars]) g.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
      site.dispose();
    },
  };
}
