// SPDX-License-Identifier: GPL-3.0-or-later
//
// National Highway 544 from Aluva station over the Periyar: the river in its bed, the two
// Marthanda Varma bridges, and the road with its kerbs, lamps, rails and signs. Positions come from
// OpenStreetMap; the look of the bridges from photographs on Wikimedia Commons and from the air.
// The bridge of 1940 carries northbound traffic, the wider one of 2002 southbound.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import type { WeatherMode } from '../types';
import { GeoBatch, at, frameAt, type PathLike, type Profile } from './geoKit';
import type { MallSystem } from './malls';
import type { OsmCorridorData } from './scenery';
import { APPROACH_M, BRIDGE_ENDS, BRIDGE_HALF, CARRIAGEWAY_HALF, DECK_Y, HIGHWAY_END, ROAD_Y, WAY_MID_M, deckHeight, type NorthRoad, type Side } from './northRoad';
import { heightCanvasToNormalMap } from './pbrTextures';
import { SiteMaterials, grain, word, type Ctx } from './siteKit';
import { MEDIAN_HALF_M, ROAD_CENTRE_M, roadHalfAt } from './roadPlan';
import { hashCell, smoothstep, valueNoise } from './vegRandom';
import { isNight, isRain } from '../sim/weather';
import { asphalt as drying } from './asphalt';

const WATER_Y = -4.6;
export const HIGHWAY_START = -625;

interface Bridge {
  side: Side;
  from: number;
  to: number;
  /** Rib centre from the road centre, rib width and depth, and height of the crown over the deck. */
  rib: number;
  wide: number;
  deep: number;
  rise: number;
  /** Hangers per span, and how thick they are. */
  hangers: number;
  hanger: number;
  hangerKey: string;
  /** Beams between the two ribs. */
  struts: number;
  key: string;
}

const BRIDGES: readonly Bridge[] = [
  { side: 'north', from: BRIDGE_ENDS.north[0], to: BRIDGE_ENDS.north[1], rib: 4.55, wide: 0.6, deep: 0.95, rise: 8.4, hangers: 10, hanger: 0.3, hangerKey: 'old', struts: 9, key: 'old' },
  { side: 'south', from: BRIDGE_ENDS.south[0], to: BRIDGE_ENDS.south[1], rib: 5.35, wide: 0.75, deep: 1.05, rise: 9.4, hangers: 10, hanger: 0.075, hangerKey: 'blue', struts: 4, key: 'fresh' },
];
const SPANS = 3;

/** Small waves running every way at once; tiles, but without rows. */
function rippleNormals(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.createImageData(size, size);
  const waves = Array.from({ length: 46 }, (_, i) => {
    const k = 2 + Math.pow(hashCell(i, 1, 91), 1.6) * 24;
    const turn = hashCell(i, 2, 91) * Math.PI * 2;
    return { u: Math.round(Math.cos(turn) * k), v: Math.round(Math.sin(turn) * k), p: hashCell(i, 3, 91) * 6.28, h: 1 / Math.pow(k, 0.85) };
  });
  const total = Math.sqrt(waves.reduce((t, w) => t + w.h * w.h, 0));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let h = 0;
      for (const w of waves) h += w.h * Math.sin(((x * w.u + y * w.v) / size) * Math.PI * 2 + w.p);
      const v = Math.max(0, Math.min(255, 128 + (h / total) * 62));
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return heightCanvasToNormalMap(c, 1.6);
}

export interface PeriyarSystem extends MallSystem {
  /** Cuts the river bed out of a ground material. */
  cut(material: THREE.Material): void;
  /** True on the river and its banks. */
  isRiver(x: number, z: number): boolean;
  update(elapsedSec: number): void;
}

export function buildPeriyar(road: NorthRoad, metro: TrackSpline, map: OsmCorridorData | null): PeriyarSystem {
  const site = new SiteMaterials();
  const { std, lit, tex, mats } = site;
  const groups: THREE.Group[] = [];
  const path = (side: Side): PathLike => {
    const flat = road.carriageway(side);
    return { sampleAt: (a) => ({ ...flat.sampleAt(a), y: deckHeight(side, a) }) };
  };
  const south = path('south');
  const north = path('north');
  const mid: PathLike = {
    sampleAt: (a) => ({ ...road.carriageway('mid').sampleAt(a), y: (deckHeight('south', a) + deckHeight('north', a)) / 2 }),
  };
  const steps = (from: number, to: number, step: number): number[] => {
    const n = Math.max(1, Math.ceil((to - from) / step));
    return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  };
  const tube = (r: number, u: number, t: number): Profile => [[r - t / 2, u + t / 2], [r + t / 2, u + t / 2], [r + t / 2, u - t / 2], [r - t / 2, u - t / 2]];
  const block = (r0: number, r1: number, u0: number, u1: number): Profile => [[r0, u1], [r1, u1], [r1, u0], [r0, u0]];

  // ------------------------------------------------------------------------------- materials
  const W = CARRIAGEWAY_HALF;
  const asphalt = tex(512, 512, (ctx) => {
    // One tile is the width of a carriageway by 9 m: edge lines, and a lane line of 3 m in every 9 m
    ctx.fillStyle = '#3b3d3f';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 26000; i++) {
      const v = hashCell(i, 1, 5) > 0.5 ? 255 : 0;
      ctx.fillStyle = `rgba(${v},${v},${v},${0.03 + 0.05 * hashCell(i, 2, 5)})`;
      ctx.fillRect(hashCell(i, 3, 5) * 512, hashCell(i, 4, 5) * 512, 1.5, 1.5);
    }
    const px = 512 / (2 * W);
    ctx.fillStyle = 'rgba(20,22,25,0.13)';
    for (const x of [1.35, 3.05, 6.15, 7.85]) ctx.fillRect((x - 0.32) * px, 0, 0.64 * px, 512);
    ctx.fillStyle = '#d9d9d2';
    ctx.fillRect(0.32 * px, 0, 0.14 * px, 512);
    ctx.fillRect((2 * W - 0.46) * px, 0, 0.14 * px, 512);
    ctx.fillRect((W - 0.07) * px, 60, 0.14 * px, 171);
  }, true);
  asphalt.anisotropy = 8;
  const stripes = (a: string, b: string) => tex(64, 32, (ctx) => {
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = b;
    ctx.fillRect(32, 0, 32, 32);
  }, true);
  // Swept shapes run their texture's v along the road, so the stripes lie across v
  const along = (a: string, b: string) => tex(32, 64, (ctx) => {
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = b;
    ctx.fillRect(0, 32, 32, 32);
  }, true);
  const weathered = (base: string, streak: number, seed: number) => {
    const map = tex(256, 256, (ctx) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      const h = (n: number): number => hashCell(i, n, seed);
      const w = 4 + h(1) * 26;
      ctx.fillStyle = `rgba(${34 + h(2) * 40},${36 + h(2) * 36},${30 + h(2) * 30},${streak * h(3)})`;
      ctx.fillRect(h(4) * 256, h(5) * 200 - 40, w, 30 + h(6) * 190);
    }
    grain(ctx, 256, 256, 3000, 0.045, seed);
  }, true);
    map.repeat.set(0.28, 0.28);
    return map;
  };
  const hedge = tex(128, 128, (ctx) => {
    ctx.fillStyle = '#27491f';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1500; i++) {
      const h = (n: number): number => hashCell(i, n, 77);
      ctx.fillStyle = h(1) > 0.975 ? '#c8452f' : `hsl(${92 + h(2) * 26},${38 + h(3) * 24}%,${13 + h(4) * 21}%)`;
      ctx.fillRect(h(5) * 128, h(6) * 128, 2 + h(7) * 4, 2 + h(8) * 4);
    }
  }, true);
  const bars = tex(64, 64, (ctx) => {
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = '#ffffff';
    for (const x of [4, 20, 36, 52]) ctx.fillRect(x, 0, 6, 64);
  }, true);
  const earth = tex(256, 256, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const h = (n: number): number => hashCell(i, n, 31);
      const v = 90 + h(1) * 165;
      ctx.fillStyle = `rgba(${v},${v + 6},${v - 14},0.5)`;
      ctx.fillRect(h(2) * 256, h(3) * 256, 2 + h(4) * 8, 2 + h(5) * 6);
    }
  }, true);
  const ripples = rippleNormals();
  const flow = { uFlow: { value: 0 } };

  const board = (key: string, w: number, h: number, draw: (ctx: Ctx) => void, night = 0.45): void => {
    const map = tex(w, h, draw);
    mats[key] = lit(std({ map, emissiveMap: map, roughness: 0.55 }), 0.03, 0.15, night);
  };
  const highwayBoard = (lines: Array<[string, string, string]>) => (ctx: Ctx): void => {
    ctx.fillStyle = '#0c6b3c';
    ctx.fillRect(0, 0, 1024, 384);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, 1000, 360);
    lines.forEach(([ml, en, km], i) => {
      const y = 84 + i * 122;
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 44px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
      ctx.fillText(ml, 48, y, 330);
      ctx.font = '800 58px Inter, Arial, sans-serif';
      ctx.fillText(en, 400, y + 4, 420);
      ctx.fillText(km, 900 - (km.length > 2 ? 24 : 0), y + 4, 110);
    });
  };
  board('signNorth', 1024, 384, highwayBoard([['വിമാനത്താവളം', 'Airport  ↑', '10'], ['അങ്കമാലി', 'Angamaly  ↑', '13'], ['തൃശ്ശൂർ', 'Thrissur  ↑', '55']]));
  board('signSouth', 1024, 384, highwayBoard([['ആലുവ', 'Aluva  ↑', '1'], ['ഇടപ്പള്ളി', 'Edappally  ↑', '11'], ['എറണാകുളം', 'Ernakulam  ↑', '20']]));
  board('nameBoard', 1024, 256, (ctx) => {
    ctx.fillStyle = '#f1f3ee';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#174a7c';
    ctx.fillRect(0, 0, 1024, 20);
    ctx.fillRect(0, 236, 1024, 20);
    ctx.font = '700 74px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
    ctx.fillText('മാർത്താണ്ഡവർമ്മ പാലം', 60, 116, 900);
    word(ctx, 'MARTHANDA VARMA BRIDGE', 60, 200, '800 58px Inter, Arial, sans-serif', '#174a7c', 2);
  });
  board('riverBoard', 512, 256, (ctx) => {
    ctx.fillStyle = '#14558f';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 76px "Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif';
    ctx.fillText('പെരിയാർ', 60, 112, 400);
    ctx.font = '800 60px Inter, Arial, sans-serif';
    ctx.fillText('PERIYAR', 60, 202, 400);
  });
  board('kmStone', 128, 192, (ctx) => {
    ctx.fillStyle = '#f4f3ec';
    ctx.fillRect(0, 0, 128, 192);
    ctx.fillStyle = '#f2b81d';
    ctx.fillRect(0, 0, 128, 62);
    ctx.fillStyle = '#16181a';
    ctx.font = '800 34px Inter, Arial, sans-serif';
    ctx.fillText('NH544', 9, 44, 110);
    ctx.fillText('Aluva', 18, 116, 96);
    ctx.fillText('1', 56, 164);
  }, 0.12);

  Object.assign(mats, {
    asphalt: drying(std({ map: asphalt, roughness: 0.88 })),
    slip: drying(std({ color: 0x3a3f44, roughness: 0.9 })),
    paving: std({ color: 0x9a968c, roughness: 0.92 }),
    kerb: std({ map: along('#e9e7df', '#22252a'), roughness: 0.8 }),
    warn: std({ map: along('#f0b81a', '#1c1e21'), roughness: 0.8 }),
    warnPost: std({ map: stripes('#f0b81a', '#1c1e21'), roughness: 0.8 }),
    old: std({ map: weathered('#c9c8bf', 0.3, 3), roughness: 0.95 }),
    fresh: std({ map: weathered('#dfe3e3', 0.08, 9), roughness: 0.85 }),
    pier: std({ map: weathered('#a5a397', 0.3, 15), roughness: 0.96 }),
    blue: std({ color: 0x1d62ac, roughness: 0.5, metalness: 0.2 }),
    bars: std({ map: bars, color: 0x1d62ac, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.2 }),
    galv: std({ color: 0xa9b0b4, roughness: 0.42, metalness: 0.65 }),
    pole: std({ color: 0x7d868c, roughness: 0.5, metalness: 0.55 }),
    lamp: lit(std({ color: 0xfff6e0, roughness: 0.4 }), 0.1, 1.6, 4, 0xffe2b0),
    hedge: std({ map: hedge, roughness: 0.95 }),
    verge: std({ map: earth, color: 0x5d7a35, roughness: 1 }),
    tiles: std({ map: earth, color: 0x9c3a26, roughness: 0.85, side: THREE.DoubleSide }),
    soil: std({ color: 0x5b4a37, roughness: 1 }),
    bank: std({ map: earth, vertexColors: true, roughness: 1 }),
    turf: std({ map: hedge, color: 0xb8e08a, roughness: 1 }),
    paint: std({ color: 0xf2f2ec, roughness: 0.7 }),
    // A river carries silt: greener and duller than the canals' water
    water: std({ color: 0x1b4a45, normalMap: ripples, normalScale: new THREE.Vector2(0.34, 0.34), roughness: 0.13, metalness: 0.25 }),
  });

  mats.water.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, flow);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFlow;')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        vec2 rp = vNormalMapUv;
        vec3 mapN = texture2D(normalMap, rp + vec2(0.35, 1.0) * uFlow).xyz
          + texture2D(normalMap, vec2(rp.x * 0.8 - rp.y * 0.6, rp.x * 0.6 + rp.y * 0.8) * 0.31 - vec2(0.2, 0.7) * uFlow).xyz - 1.0;
        // Ripples smaller than a pixel would only shimmer
        float calm = 1.0 / (1.0 + vViewPosition.z * 0.012);
        mapN.xy *= normalScale * (0.12 + 0.88 * calm);
        normal = normalize(tbn * mapN);`
      );
  };

  // Lamplight on the road: one soft patch under each lamp, shown at night
  const glow = tex(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#b0905c');
    g.addColorStop(0.45, '#57452a');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const pool = new THREE.MeshBasicMaterial({
    map: glow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
  });
  mats.pool = pool;
  const patch = new THREE.PlaneGeometry(9, 24).rotateX(-Math.PI / 2);
  const light = (b: GeoBatch, m: THREE.Matrix4): void => void b.add('pool', patch, m);

  // ------------------------------------------------------------------------------- river
  const rings = road.data.river;
  const o = metro.sampleAt(0);
  const toA = (x: number, z: number): [number, number] => [(x - o.x) * o.rz - (z - o.z) * o.rx, (x - o.x) * o.rx + (z - o.z) * o.rz];
  {
    const b = new GeoBatch();
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    // [metres in from the top of the bank, height, colour]
    const LEVELS: Array<[number, number, number]> = [
      [-1.6, 0.05, 0x4d6130], [0.6, -0.2, 0x47602b], [3.2, -1.5, 0x3f5a28], [6, -3.2, 0x55592f], [7.8, WATER_Y + 0.35, 0x5e4e36], [11, WATER_Y - 1, 0x3a3427],
    ];
    const tint = new THREE.Color();
    for (const ring of rings) {
      const n = ring.length / 2;
      let area = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        area += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
      }
      const turn = area > 0 ? 1 : -1;
      const shape = new THREE.Shape();
      const base = pos.length / 3;
      const cutEdge: boolean[] = [];
      for (let i = 0; i < n; i++) {
        const p = ((i + n - 2) % n) * 2;
        const q = ((i + 2) % n) * 2;
        const l = Math.hypot(ring[q] - ring[p], ring[q + 1] - ring[p + 1]) || 1;
        const inX = (-(ring[q + 1] - ring[p + 1]) / l) * turn;
        const inZ = ((ring[q] - ring[p]) / l) * turn;
        const [x, z] = [ring[i * 2], ring[i * 2 + 1]];
        if (i === 0) shape.moveTo(x, -z);
        else shape.lineTo(x, -z);
        const [a, r] = toA(x, z);
        cutEdge.push(a < -692 || a > 412 || r < -812 || r > 632);
        const rough = valueNoise(x / 9, z / 9, 4) - 0.5;
        LEVELS.forEach(([inward, y, c], k) => {
          const d = inward + (k > 1 && k < 5 ? rough * 2.2 : 0);
          pos.push(x + inX * d, y, z + inZ * d);
          nor.push(inX * 0.45, 0.89, inZ * 0.45);
          uv.push((x + z) / 7, k / 2.2);
          tint.set(c).multiplyScalar(0.82 + 0.5 * valueNoise(x / 14, z / 14 + k, 8)).toArray(col, col.length);
        });
      }
      const row = LEVELS.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (cutEdge[i] && cutEdge[j]) continue;
        for (let k = 0; k < row - 1; k++) {
          const [a, c, d, e] = [base + i * row + k, base + i * row + k + 1, base + j * row + k, base + j * row + k + 1];
          if (turn > 0) idx.push(a, c, d, d, c, e);
          else idx.push(a, d, c, d, e, c);
        }
      }
      const flat = new THREE.ShapeGeometry(shape);
      const p = flat.attributes.position;
      const fuv = flat.attributes.uv;
      for (let i = 0; i < p.count; i++) fuv.setXY(i, p.getX(i) / 13, p.getY(i) / 13);
      b.add('water', flat, at(0, WATER_Y, 0, -Math.PI / 2));
      flat.dispose();
    }
    const bank = new THREE.BufferGeometry();
    bank.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bank.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    bank.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bank.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    bank.setIndex(idx);
    // Faces must look up, whichever way the ring runs
    const e = new THREE.Vector3();
    const f = new THREE.Vector3();
    const v = (i: number, t: THREE.Vector3): THREE.Vector3 => t.set(pos[idx[i] * 3], pos[idx[i] * 3 + 1], pos[idx[i] * 3 + 2]);
    const v0 = v(0, new THREE.Vector3());
    if (v(1, e).sub(v0).cross(v(2, f).sub(v0)).y < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    bank.setIndex(idx);
    b.add('bank', bank);
    bank.dispose();
    for (const p of road.data.pitches) {
      const shape = new THREE.Shape();
      for (let i = 0; i < p.length; i += 2) if (i) shape.lineTo(p[i], -p[i + 1]);
      else shape.moveTo(p[0], -p[1]);
      const g = new THREE.ShapeGeometry(shape);
      const guv = g.attributes.uv;
      for (let i = 0; i < guv.count; i++) guv.setXY(i, g.attributes.position.getX(i) / 3, g.attributes.position.getY(i) / 3);
      b.add('turf', g, at(0, 0.09, 0, -Math.PI / 2));
      g.dispose();
      // Football turf: a high net round it
      for (let i = 0; i < p.length; i += 2) {
        const [x0, z0, x1, z1] = [p[i], p[i + 1], p[(i + 2) % p.length], p[(i + 3) % p.length]];
        const m = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 6));
        for (let k = 0; k < m; k++) b.box('pole', 0.1, 6, 0.1, at(x0 + ((x1 - x0) * k) / m, 3, z0 + ((z1 - z0) * k) / m));
        for (const y of [2, 4, 6]) b.beam('pole', new THREE.Vector3(x0, y, z0), new THREE.Vector3(x1, y, z1), 0.05);
      }
    }
    const g = b.build(mats, ['water', 'bank', 'turf']);
    g.name = 'periyar';
    groups.push(g);
  }

  /** The hotel's mapped outline. */
  const plan = map?.buildings.find((v) => road.look(v[3]))?.[3];

  // ------------------------------------------------------------------------------- highway
  {
    const b = new GeoBatch();
    const gap = (a: number): number => 2 * road.halfGap(a) - 2 * W;
    const onBridge = (side: Side, a: number, pad = 0): boolean => {
      const q = BRIDGES.find((v) => v.side === side)!;
      return a > q.from - pad && a < q.to + pad;
    };
    for (const [side, way, out] of [['south', south, -1], ['north', north, 1]] as const) {
      const q = BRIDGES.find((v) => v.side === side)!;
      b.ribbon('asphalt', way, steps(HIGHWAY_START, HIGHWAY_END, 5), [[-W, 0], [W, 0]], { uv: [1 / (2 * W), 1 / 9] });
      // The slip roads join across the southbound side's footpath
      const land = side === 'south' ? [[HIGHWAY_START, q.from], [q.to, -74], [-24, HIGHWAY_END - 12]] : [[HIGHWAY_START, q.from], [q.to, HIGHWAY_END - 12]];
      for (const [from, to] of land) {
        const st = steps(from, to, 6);
        const mirror = (p: Profile): Profile => (out === 1 ? p : (p.map(([r, u]) => [-r, u]) as Profile).reverse());
        // Kerb and footpath on the outside, falling away to the ground where the road is raised
        b.ribbon('kerb', way, st, mirror([[W, -0.02], [W, 0.16], [W + 0.22, 0.16]]), { uv: [1, 1 / 1.2] });
        b.ribbon('paving', way, st, mirror([[W + 0.22, 0.16], [W + 1.9, 0.16]]));
        const foot = (r: number) => (a: number): Profile => {
          const h = deckHeight(side, a);
          return mirror([[r, 0.16], [r + 0.3 + 1.5 * (h - ROAD_Y), -h - 0.05]]);
        };
        b.ribbon('verge', way, st, foot(W + 1.9));
        // Inner edge: a median between close carriageways, otherwise a slope to the grass between them
        b.ribbon('verge', way, st, (a) => {
          const h = deckHeight(side, a);
          const reach = Math.min(gap(a) / 2, 0.3 + 1.6 * (h - ROAD_Y));
          const p: Profile = [[-W - reach, gap(a) < 5 ? 0 : -h - 0.05], [-W, 0]];
          return mirror(p);
        });
      }
      // Steel guard rail on the raised approaches
      for (const [from, to] of [[q.from - APPROACH_M, q.from], [q.to, side === 'south' ? -75 : q.to + APPROACH_M]]) {
        const rail = out * (W + 1.75);
        b.ribbon('galv', way, steps(from, to, 5), block(rail - 0.04, rail + 0.04, 0.55, 0.9), { closed: true, caps: true });
        for (const a of steps(from, to, 3)) b.box('galv', 0.1, 0.85, 0.12, frameAt(way, a, rail - out * 0.08, 0.5));
      }
    }

    // Median: kerbs, earth and a clipped hedge, broken at the junction by the station
    for (const [from, to] of [[-625, -560], [-30, 22], [52, HIGHWAY_END - 14]]) {
      const st = steps(from, to, 5);
      const half = (a: number): number => Math.max(0.2, Math.min(2.4, gap(a) / 2));
      b.ribbon('kerb', mid, st, (a) => [[-half(a), -0.02], [-half(a), 0.22], [-half(a) + 0.2, 0.22]], { uv: [1, 1 / 1.2] });
      b.ribbon('kerb', mid, st, (a) => [[half(a) - 0.2, 0.22], [half(a), 0.22], [half(a), -0.02]], { uv: [1, 1 / 1.2] });
      b.ribbon('soil', mid, st, (a) => [[-half(a) + 0.2, 0.2], [half(a) - 0.2, 0.2]]);
      const bush = (a: number): number => Math.min(0.75, half(a) - 0.3);
      b.ribbon('hedge', mid, steps(from + 2, to - 2, 2.5), (a) => {
        const w = Math.max(0.12, bush(a));
        const h = 0.95 + 0.25 * valueNoise(a / 4, 0.5, 6);
        return [[-w, 0.18], [-w * 1.12, h * 0.6], [-w * 0.7, h], [w * 0.7, h], [w * 1.12, h * 0.6], [w, 0.18]];
      }, { closed: true, caps: true, uv: [0.7, 0.7] });
    }

    // Lamps: double arms on the median, single ones beside each carriageway where they part
    const lampHead = (m: THREE.Matrix4): void => {
      b.box('pole', 0.34, 0.12, 0.9, m);
      b.box('lamp', 0.26, 0.05, 0.7, m.clone().multiply(at(0, -0.08, 0)));
    };
    const pole = (base: THREE.Matrix4, arms: number[], h = 9.2): void => {
      b.box('pole', 0.17, h, 0.17, base.clone().multiply(at(0, h / 2, 0)));
      b.box('pole', 0.4, 0.5, 0.4, base.clone().multiply(at(0, 0.25, 0)));
      for (const d of arms) {
        const p = (x: number, y: number): THREE.Vector3 => new THREE.Vector3(x, y, 0).applyMatrix4(base);
        b.beam('pole', p(0, h - 0.4), p(d * 2.1, h + 0.25), 0.1);
        lampHead(base.clone().multiply(at(d * 2.5, h + 0.3, 0, 0, Math.PI / 2)));
        light(b, base.clone().multiply(at(d * 4.6, arms.length > 1 ? -0.17 : -0.07, 0)));
      }
    };
    for (let a = HIGHWAY_START + 12; a < HIGHWAY_END - 20; a += 30) {
      const close = (a < -560 || a > -60) && gap(a) < 6;
      if (close && !(a > 20 && a < 54) && !(a > -76 && a < -32)) pole(frameAt(mid, a, 0, 0.2), [-1, 1]);
      else if (!close || (a > -76 && a < -32)) {
        for (const [side, way, out] of [['south', south, -1], ['north', north, 1]] as const) {
          if (!onBridge(side, a, 6) && !(side === 'south' && a > -74 && a < -24)) pole(frameAt(way, a, out * (W + 1.5), 0.1), [-out]);
        }
      }
    }

    // Overhead signs: one for traffic leaving Aluva, one for traffic coming in over the bridge
    const gantry = (way: PathLike, a: number, key: string, faceNorthbound: boolean): void => {
      const f = frameAt(way, a);
      const p = (x: number, y: number, z = 0): THREE.Matrix4 => f.clone().multiply(at(x, y, z));
      for (const x of [-W - 1.2, W + 1.2]) {
        b.box('pole', 0.28, 7.6, 0.28, p(x, 3.6));
        b.box('warnPost', 0.5, 1, 0.5, p(x, 0.5));
      }
      for (const y of [6.1, 7.3]) b.box('pole', 2 * W + 2.4, 0.16, 0.16, p(0, y));
      const g = new THREE.PlaneGeometry(6.4, 2.4);
      const z = faceNorthbound ? -0.16 : 0.16;
      b.add(key, g, f.clone().multiply(at(0, 6.7, z, 0, faceNorthbound ? Math.PI : 0)));
      b.box('pole', 6.4, 2.4, 0.06, p(0, 6.7, z * 0.6));
      g.dispose();
    };
    gantry(north, -28, 'signNorth', true);
    gantry(south, -322, 'signSouth', false);

    // Name boards at both ends, the river's name, a kilometre stone
    const post = (m: THREE.Matrix4, key: string, w: number, h: number, y: number, flip: boolean): void => {
      const g = new THREE.PlaneGeometry(w, h);
      for (const x of [-w * 0.4, w * 0.4]) b.box('pole', 0.12, y + h / 2, 0.12, m.clone().multiply(at(x, (y + h / 2) / 2, 0)));
      b.box('pole', w, h, 0.06, m.clone().multiply(at(0, y, 0)));
      b.add(key, g, m.clone().multiply(at(0, y, flip ? -0.09 : 0.09, 0, flip ? Math.PI : 0)));
      g.dispose();
    };
    post(frameAt(north, -84, W + 4.2, -0.9), 'nameBoard', 5.6, 1.4, 3, true);
    post(frameAt(south, -272, -W - 4.2, -0.9), 'nameBoard', 5.6, 1.4, 3, false);
    post(frameAt(south, -262, W + 2.4, -0.6), 'riverBoard', 2.4, 1.2, 2.6, false);
    post(frameAt(north, -96, -W - 2.4, -0.6), 'riverBoard', 2.4, 1.2, 2.6, true);
    for (const [way, a, out] of [[north, -52, 1], [south, -380, -1]] as const) {
      const m = frameAt(way, a, out * (W + 2.5), 0.4);
      b.box('paint', 0.5, 0.95, 0.18, m);
      const g = new THREE.PlaneGeometry(0.5, 0.95);
      for (const [z, ry] of [[0.1, 0], [-0.1, Math.PI]] as const) b.add('kmStone', g, m.clone().multiply(at(0, 0, z, 0, ry)));
      g.dispose();
    }
    // Zebra crossings and stop lines at the junction
    for (const way of [south, north]) {
      for (let r = -W + 0.7; r < W - 0.3; r += 1) {
        for (const a of [18, 56]) b.box('paint', 0.5, 0.016, 3, frameAt(way, a, r, 0.016));
      }
    }

    // Slip roads between the road under the station and the carriageways
    for (const dir of [1, -1] as const) {
      // From the one lane each way under the station to the full width of a carriageway
      const lane = road.lane(dir, ROAD_CENTRE_M - dir * WAY_MID_M);
      b.ribbon('slip', lane, steps(-84, 0.5, 4), (a) => {
        const t = smoothstep(0, 1, -a / 40);
        const inner = MEDIAN_HALF_M - WAY_MID_M + (WAY_MID_M - MEDIAN_HALF_M - W) * t;
        const outer = roadHalfAt(0) - WAY_MID_M + (W + WAY_MID_M - roadHalfAt(0)) * t;
        return dir === 1 ? [[-outer, -0.02], [-inner, -0.02]] : [[inner, -0.02], [outer, -0.02]];
      });
    }

    // Hotel Periyar's tiled roof
    if (plan) {
      const p = (i: number): THREE.Vector2 => new THREE.Vector2(plan[(i % 4) * 2], plan[(i % 4) * 2 + 1]);
      let [e, w, d] = [p(1).sub(p(0)), p(0).distanceTo(p(1)), p(1).distanceTo(p(2))];
      if (d > w) [e, w, d] = [p(2).sub(p(1)), d, w];
      const c = p(0).add(p(2)).multiplyScalar(0.5);
      const [x, z, turn] = [c.x, c.y, -Math.atan2(e.y, e.x)];
      const m = at(x, 10.3, z, 0, turn);
      const [X, Z, H] = [w / 2 + 0.9, d / 2 + 0.9, 3.4];
      const ridge = Math.max(0.5, X - Z);
      const v = [[-X, 0, Z], [X, 0, Z], [X, 0, -Z], [-X, 0, -Z], [-ridge, H, 0], [ridge, H, 0]];
      const pos: number[] = [];
      for (const f of [[0, 1, 5], [0, 5, 4], [2, 3, 4], [2, 4, 5], [1, 2, 5], [3, 0, 4]]) for (const i of f) pos.push(...v[i]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.flatMap((_, i) => (i % 3 ? [] : [(pos[i] + pos[i + 2]) / 4, pos[i + 1] / 2])), 2));
      g.computeVertexNormals();
      b.add('tiles', g, m);
      g.dispose();
    }

    const g = b.build(mats, ['asphalt', 'slip', 'paving', 'paint', 'soil', 'verge', 'lamp', 'pool']);
    g.name = 'nh-544';
    groups.push(g);
  }

  // ------------------------------------------------------------------------------- bridges
  {
    const b = new GeoBatch();
    for (const q of BRIDGES) {
      const way = q.side === 'south' ? south : north;
      const { rib, wide, deep, rise, key } = q;
      const span = (q.to - q.from) / SPANS;
      const all = steps(q.from, q.to, 6);
      const edge = BRIDGE_HALF[q.side];
      // Deck, tie beams, cross beams and the footways outside the ribs
      b.ribbon(key, way, all, block(-rib, rib, -0.4, -0.03), { closed: true, caps: true });
      for (const side of [-1, 1]) {
        const [r0, r1] = side === 1 ? [rib - wide / 2, rib + wide / 2] : [-rib - wide / 2, -rib + wide / 2];
        b.ribbon(key, way, all, block(r0, r1, -1.5, 0.28), { closed: true, caps: true });
        const [f0, f1] = side === 1 ? [rib + wide / 2, edge] : [-edge, -rib - wide / 2];
        b.ribbon(key, way, all, block(f0, f1, -0.32, 0.16), { closed: true, caps: true });
        // Striped kerb against the ribs
        const k = side * (Math.min(W, rib - wide / 2) - 0.02);
        b.ribbon('warn', way, all, block(Math.min(k, k - side * 0.2), Math.max(k, k - side * 0.2), -0.02, 0.3), { closed: true, caps: true, uv: [1, 1] });
        // Railings: bars between two rails, outside the footway and along the tie beam
        for (const r of [side * (edge - 0.06), side * rib]) {
          const foot = Math.abs(r) > rib + 0.1 ? 0.16 : 0.28;
          b.ribbon('bars', way, steps(q.from, q.to, 6), side === 1 ? [[r, foot + 0.95], [r, foot + 0.1]] : [[r, foot + 0.1], [r, foot + 0.95]], { uv: [1, 2] });
          for (const u of [foot + 0.1, foot + 0.98]) b.ribbon('blue', way, all, tube(r, u, 0.08), { closed: true, caps: true });
          for (const a of steps(q.from, q.to, 3)) b.box('blue', 0.09, 1, 0.09, frameAt(way, a, r, foot + 0.5));
        }
      }
      for (const a of steps(q.from + 2, q.to - 2, 4.7)) b.box(key, 2 * edge, 0.75, 0.34, frameAt(way, a, 0, -0.78));

      for (let i = 0; i < SPANS; i++) {
        const s0 = q.from + i * span;
        const s1 = s0 + span;
        const crown = (a: number): number => {
          const t = (a - s0) / span;
          return 4 * rise * t * (1 - t);
        };
        for (const side of [-1, 1]) {
          const st = steps(s0, s1, 1.6);
          b.ribbon(key, way, st, (a) => {
            const slope = ((4 * rise) / span) * (1 - (2 * (a - s0)) / span);
            const h = (deep / 2) * Math.hypot(1, slope);
            const c = crown(a) + 0.1;
            return block(side * rib - wide / 2, side * rib + wide / 2, c - h, c + h);
          }, { closed: true, caps: true });
          for (let k = 1; k < q.hangers; k++) {
            const a = s0 + (span * k) / q.hangers;
            const top = crown(a) - deep / 2 + 0.15;
            if (top < 1.2) continue;
            b.box(q.hangerKey, q.hanger, top - 0.2, q.hanger, frameAt(way, a, side * rib, top / 2 + 0.1));
          }
        }
        // Beams from rib to rib, only where a bus still fits below
        for (let k = 0; k < q.struts; k++) {
          const t = 0.23 + (0.54 * k) / (q.struts - 1);
          const a = s0 + span * t;
          b.box(key, 2 * rib, 0.5, 0.45, frameAt(way, a, 0, crown(a) + 0.2));
        }
        // River piers: a wall with rounded ends on a wider base
        if (i > 0) {
          const f = frameAt(way, s0, 0, 0);
          const foot = WATER_Y - 1.2 - DECK_Y;
          const h = -1.5 - foot;
          b.box('pier', 2 * edge, 0.7, 2.6, f.clone().multiply(at(0, -1.8, 0)));
          b.box('pier', 2 * rib, h, 1.9, f.clone().multiply(at(0, foot + h / 2, 0)));
          b.box('pier', 2 * rib + 1.4, 1.9, 3.4, f.clone().multiply(at(0, foot + 0.95, 0)));
          const end = new THREE.CylinderGeometry(0.95, 0.95, h, 16);
          const base = new THREE.CylinderGeometry(1.7, 1.7, 1.9, 18);
          for (const side of [-1, 1]) {
            b.add('pier', end, f.clone().multiply(at(side * rib, foot + h / 2, 0)));
            b.add('pier', base, f.clone().multiply(at(side * (rib + 0.7), foot + 0.95, 0)));
          }
          end.dispose();
          base.dispose();
        }
      }
      // Abutments: a wall under each end and wings along the bank
      for (const [a, out] of [[q.from, -1], [q.to, 1]] as const) {
        const f = frameAt(way, a, 0, 0);
        const h = DECK_Y - WATER_Y + 0.6;
        b.box('pier', 2 * edge + 0.6, h, 3, f.clone().multiply(at(0, -0.45 - h / 2, -out * 1.4)));
        for (const side of [-1, 1]) {
          b.box('pier', 0.6, h + 0.3, 13, f.clone().multiply(at(side * (edge + 0.1), 0.1 - h / 2, -out * 6.2)));
          b.box('pier', 0.8, 1.7, 0.8, f.clone().multiply(at(side * (edge - 0.1), 0.85, 0)));
          b.box('warnPost', 0.5, 1.1, 0.5, f.clone().multiply(at(side * (rib + 0.05), 0.6, -out * 0.9)));
        }
      }
      // Lamps on the ribs' line, as on the real bridge
      for (let i = 0; i < SPANS; i++) {
        const a = q.from + (i + 0.5) * span;
        const out = q.side === 'south' ? -1 : 1;
        const m = frameAt(way, a, out * (edge - 0.3), 0.1);
        b.box('pole', 0.15, 8.6, 0.15, m.clone().multiply(at(0, 4.3, 0)));
        b.beam('pole', new THREE.Vector3(0, 8.4, 0).applyMatrix4(m), new THREE.Vector3(-out * 1.2, 8.9, 0).applyMatrix4(m), 0.1);
        const head = m.clone().multiply(at(-out * 1.5, 8.9, 0, 0, Math.PI / 2));
        b.box('pole', 0.34, 0.12, 0.9, head);
        b.box('lamp', 0.26, 0.05, 0.7, head.multiply(at(0, -0.08, 0)));
        light(b, m.clone().multiply(at(-out * rib, -0.07, 0)));
      }
    }
    const g = b.build(mats, ['bars', 'lamp', 'warn', 'pool']);
    g.name = 'marthanda-varma-bridge';
    groups.push(g);
  }

  // ------------------------------------------------------------------------------- cut in the ground
  const box = new THREE.Box2();
  for (const r of rings) for (let i = 0; i < r.length; i += 2) box.expandByPoint(new THREE.Vector2(r[i], r[i + 1]));
  const size = box.getSize(new THREE.Vector2());
  const MASK = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = MASK;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, MASK, MASK);
  ctx.fillStyle = '#fff';
  for (const r of rings) {
    ctx.beginPath();
    for (let i = 0; i < r.length; i += 2) ctx.lineTo(((r[i] - box.min.x) / size.x) * MASK, ((r[i + 1] - box.min.y) / size.y) * MASK);
    ctx.fill();
  }
  const pixels = ctx.getImageData(0, 0, MASK, MASK).data;
  const mask = new THREE.CanvasTexture(canvas);
  mask.flipY = false;
  mask.generateMipmaps = false;
  mask.minFilter = THREE.LinearFilter;
  const uniforms = { uCut: { value: mask }, uCutBox: { value: new THREE.Vector4(box.min.x, box.min.y, size.x, size.y) } };

  const cut = (material: THREE.Material): void => {
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCutAt;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCutAt = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCutAt; uniform sampler2D uCut; uniform vec4 uCutBox;')
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          vec2 cutUv = (vCutAt - uCutBox.xy) / uCutBox.zw;
          if (all(greaterThan(cutUv, vec2(0.0))) && all(lessThan(cutUv, vec2(1.0))) && texture2D(uCut, cutUv).r > 0.5) discard;`
        );
    };
    material.customProgramCacheKey = () => `${key()}-river`;
    material.needsUpdate = true;
  };

  const water = mats.water as THREE.MeshStandardMaterial;
  const road3 = mats.asphalt as THREE.MeshStandardMaterial;
  const setWeather = (mode: WeatherMode): void => {
    site.setWeather(mode);
    pool.visible = isNight(mode);
    water.color.setHex(isNight(mode) ? 0x081c20 : isRain(mode) ? 0x4d4a34 : 0x1b4a45);
    water.roughness = isRain(mode) ? 0.3 : 0.13;
    road3.roughness = isRain(mode) ? 0.3 : isNight(mode) ? 0.7 : 0.88;
  };
  setWeather('day');

  return {
    groups,
    cut,
    isRiver: (x, z) => {
      const u = Math.floor(((x - box.min.x) / size.x) * MASK);
      const v = Math.floor(((z - box.min.y) / size.y) * MASK);
      return u >= 0 && v >= 0 && u < MASK && v < MASK && pixels[(v * MASK + u) * 4] > 127;
    },
    update: (elapsedSec) => { flow.uFlow.value = (elapsedSec * 0.012) % 100; },
    setWeather,
    dispose: () => {
      groups.forEach((g) => g.traverse((v) => (v as THREE.Mesh).isMesh && (v as THREE.Mesh).geometry.dispose()));
      patch.dispose();
      mask.dispose();
      ripples.dispose();
      site.dispose();
    },
  };
}
