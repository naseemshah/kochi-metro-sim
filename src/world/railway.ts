// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { TrackSpline } from '../sim/spline';
import { GeoBatch, at, canvasTexture, disposeGroup, frameAt, mixHex, seededRandom, type PathLike, type Profile } from './geoKit';
import { byWeather, isNight, mix, rainOf } from '../sim/weather';
import {
  TrackProximityIndex,
  clippedBallastProfile,
  evaluateMergedRail,
  hermiteBlendLine,
  lineTangent,
  shapedRailProfile,
  snapPointToLine,
  splitActiveRuns,
  type TangentJoin,
} from './trackMerge';
import type { Line } from './yardGeometry';
import { CANTILEVER_SPAN, longSpanDepth } from './corridor';
import { GIRDER_BOTTOM } from './trackShapes';
import { buildHighway } from './nh544';
import { bridgeCeiling } from './roadBridges';
import { ROAD_CENTRE_M, hasRoad, roadHalfAt } from './roadPlan';
import { overbridgeCeiling } from './southRoad';

/**
 * The Indian Railways main line that keeps the metro company: beside it from Pulinchodu to
 * Kalamassery, under it at Kalamassery, Ernakulam South and Thrippunithura. Track positions,
 * stations and platforms are OpenStreetMap data (ODbL) prepared by scripts/build-railway-data.py.
 */
export interface RailwayData {
  lines: { b: number; y: number; p: number[] }[];
  platforms: { area: number; ref: string; p: number[] }[];
  stations: { name: string; x: number; z: number; s: number; d: number }[];
  buildings: { name: string; p: number[] }[];
}

export interface RailwaySystem {
  group: THREE.Group;
  /** True within `margin` metres of a railway track or platform. */
  isNear: (x: number, z: number, margin: number) => boolean;
  update: (worldS: number) => void;
  setWeather: (mode: WeatherMode, wet?: number) => void;
  dispose: () => void;
}

const BLOCK_M = 500;
const VISIBLE_M = 1150;
const RAIL_TOP = 0.62;
const PLATFORM_H = RAIL_TOP + 0.76;
/** Track centre to platform edge. */
const PLATFORM_GAP = 1.75;
const COACH_PITCH = 23.9;

const NAMES: Record<string, { title: string; ml: string; hi: string; rake: 'lhb' | 'icf' | null }> = {
  Aluva: { title: 'ALUVA', ml: 'ആലുവ', hi: 'आलुवा', rake: 'icf' },
  Kalamassery: { title: 'KALAMASSERY', ml: 'കളമശ്ശേരി', hi: 'कलमश्शेरी', rake: null },
  'Ernakulam Town': { title: 'ERNAKULAM TOWN', ml: 'എറണാകുളം ടൗൺ', hi: 'एर्नाकुलम टाउन', rake: 'icf' },
  'Ernakulam Junction': { title: 'ERNAKULAM JN', ml: 'എറണാകുളം ജംഗ്ഷൻ', hi: 'एर्नाकुलम जंक्शन', rake: 'lhb' },
  Tripunittura: { title: 'TRIPUNITTURA', ml: 'തൃപ്പൂണിത്തുറ', hi: 'तृप्पूणित्तुरा', rake: 'icf' },
};

/** A railway line resampled evenly and rounded off, so rails do not kink at the mapped points. */
class RailPath implements PathLike {
  readonly length: number;
  private readonly pts: { x: number; y: number; z: number; rx: number; rz: number }[] = [];
  private readonly step: number;
  private customSampleAt: ((s: number) => { x: number; y: number; z: number; rx: number; rz: number }) | null = null;

  constructor(flat: number[], ground: (x: number, z: number) => number) {
    const v: THREE.Vector3[] = [];
    for (let i = 0; i < flat.length; i += 2) {
      const p = new THREE.Vector3(flat[i], 0, flat[i + 1]);
      if (!v.length || v[v.length - 1].distanceTo(p) > 0.5) v.push(p);
    }
    if (v.length < 2) v.push(v[0].clone().add(new THREE.Vector3(0.6, 0, 0)));
    const curve = v.length > 2 ? new THREE.CatmullRomCurve3(v, false, 'centripetal') : new THREE.LineCurve3(v[0], v[1]);
    curve.arcLengthDivisions = Math.max(60, v.length * 12);
    this.length = curve.getLength();
    const n = Math.max(1, Math.round(this.length / 9));
    this.step = this.length / n;
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n);
      const t = curve.getTangentAt(i / n);
      const l = Math.hypot(t.x, t.z) || 1;
      this.pts.push({ x: p.x, y: ground(p.x, p.z), z: p.z, rx: -t.z / l, rz: t.x / l });
    }
    for (let k = 0; k < 6; k++) {
      for (let i = 1; i < n; i++) this.pts[i].y = (this.pts[i - 1].y + 2 * this.pts[i].y + this.pts[i + 1].y) / 4;
    }
  }

  private baseSampleAt(s: number) {
    const f = Math.min(this.pts.length - 1, Math.max(0, s / this.step));
    const i = Math.min(this.pts.length - 2, Math.floor(f));
    const a = this.pts[i];
    const b = this.pts[i + 1];
    const t = f - i;
    const rx = a.rx + (b.rx - a.rx) * t;
    const rz = a.rz + (b.rz - a.rz) * t;
    const l = Math.hypot(rx, rz) || 1;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, rx: rx / l, rz: rz / l };
  }

  sampleAt(s: number) {
    return this.customSampleAt ? this.customSampleAt(s) : this.baseSampleAt(s);
  }

  applyTurnoutBlend(start?: TangentJoin, end?: TangentJoin): void {
    if (!start && !end) return;
    const baseLine: Line = {
      name: 'rail',
      lengthM: this.length,
      at: (d) => {
        const p = this.baseSampleAt(d);
        return { ...p, yaw: Math.atan2(p.rz, -p.rx) };
      },
    };
    const blended = hermiteBlendLine(baseLine, { start, end, leadM: 24 });
    this.customSampleAt = (s) => {
      const q = blended.at(s);
      return { x: q.x, y: q.y, z: q.z, rx: q.rx, rz: q.rz };
    };
  }

  steps(from = 0, to = this.length): number[] {
    const n = Math.max(1, Math.ceil((to - from) / this.step));
    return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  }

  /** Nearest point on the line: distance along it and signed offset to its right. */
  project(x: number, z: number): { s: number; off: number; d: number } {
    let best = { s: 0, off: 0, d: Infinity };
    this.pts.forEach((p, i) => {
      const dx = x - p.x;
      const dz = z - p.z;
      const along = dx * p.rz - dz * p.rx;
      if (Math.abs(along) > this.step) return;
      const off = dx * p.rx + dz * p.rz;
      const d = Math.hypot(dx, dz);
      if (d < best.d) best = { s: i * this.step + along, off, d };
    });
    return best;
  }
}

/** Marks cells of a coarse grid that hold a piece of track, for quick distance tests. */
class SegmentGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly seg: number[] = [];
  private static readonly SIZE = 40;

  private key(cx: number, cz: number): number {
    return (cx + 4096) * 8192 + cz + 4096;
  }

  add(x0: number, z0: number, x1: number, z1: number, half: number): void {
    const id = this.seg.length;
    this.seg.push(x0, z0, x1, z1, half);
    const S = SegmentGrid.SIZE;
    const pad = 20;
    for (let cx = Math.floor((Math.min(x0, x1) - pad) / S); cx <= Math.floor((Math.max(x0, x1) + pad) / S); cx++) {
      for (let cz = Math.floor((Math.min(z0, z1) - pad) / S); cz <= Math.floor((Math.max(z0, z1) + pad) / S); cz++) {
        const k = this.key(cx, cz);
        const list = this.cells.get(k);
        if (list) list.push(id);
        else this.cells.set(k, [id]);
      }
    }
  }

  near(x: number, z: number, margin: number): boolean {
    const list = this.cells.get(this.key(Math.floor(x / SegmentGrid.SIZE), Math.floor(z / SegmentGrid.SIZE)));
    if (!list) return false;
    for (const i of list) {
      const [x0, z0, x1, z1, half] = this.seg.slice(i, i + 5);
      const dx = x1 - x0;
      const dz = z1 - z0;
      const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - x0 - dx * t, z - z0 - dz * t) < half + margin) return true;
    }
    return false;
  }
}

function trackTexture(): THREE.CanvasTexture {
  // 4.4 m across the ballast, 2.4 m along: four concrete sleepers
  return canvasTexture(256, 256, (ctx) => {
    const r = seededRandom(8);
    ctx.fillStyle = '#7d7468';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const g = 70 + r() * 105;
      ctx.fillStyle = `rgb(${g + 10},${g},${g - 12})`;
      ctx.fillRect(r() * 256, r() * 256, 1 + r() * 2.6, 1 + r() * 2.6);
    }
    ctx.fillStyle = 'rgba(86,58,36,0.34)';
    ctx.fillRect(74, 0, 108, 256);
    for (let i = 0; i < 4; i++) {
      const y = 18 + i * 64;
      ctx.fillStyle = 'rgba(30,24,20,0.5)';
      ctx.fillRect(46, y + 14, 164, 5);
      ctx.fillStyle = '#aaa297';
      ctx.fillRect(46, y, 164, 15);
      ctx.fillStyle = 'rgba(90,60,38,0.5)';
      ctx.fillRect(70, y, 24, 15);
      ctx.fillRect(162, y, 24, 15);
    }
  }, true);
}

/** One coach side, 23.5 m by 2.6 m. */
function coachTexture(kind: 'lhb' | 'icf'): THREE.CanvasTexture {
  return canvasTexture(1024, 128, (ctx) => {
    const [body, band, trim] = kind === 'lhb' ? ['#a3262b', '#c9ccce', '#5b1417'] : ['#2f63a8', '#a9c4e4', '#1c3a66'];
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, 1024, 128);
    ctx.fillStyle = band;
    ctx.fillRect(0, 34, 1024, kind === 'lhb' ? 44 : 40);
    ctx.fillStyle = trim;
    ctx.fillRect(0, 118, 1024, 10);
    ctx.fillRect(0, 0, 1024, 5);
    for (let i = 0; i < 20; i++) {
      const x = 92 + i * 42.4;
      ctx.fillStyle = '#d5dade';
      ctx.fillRect(x - 2, 38, 31, 34);
      ctx.fillStyle = '#141b22';
      ctx.fillRect(x, 40, 27, 30);
      if (kind === 'icf') {
        ctx.fillStyle = 'rgba(190,200,208,0.75)';
        for (let b = 1; b < 5; b++) ctx.fillRect(x, 40 + b * 6, 27, 1.4);
      } else {
        ctx.fillStyle = 'rgba(150,185,205,0.35)';
        ctx.fillRect(x + 3, 42, 9, 26);
      }
    }
    for (const x of [22, 966]) {
      ctx.fillStyle = trim;
      ctx.fillRect(x, 18, 38, 100);
      ctx.fillStyle = body;
      ctx.fillRect(x + 3, 21, 32, 97);
      ctx.fillStyle = '#141b22';
      ctx.fillRect(x + 10, 34, 18, 28);
    }
    ctx.fillStyle = 'rgba(70,50,35,0.18)';
    ctx.fillRect(0, 92, 1024, 36);
  });
}

function nameTexture(n: { title: string; ml: string; hi: string }): THREE.CanvasTexture {
  return canvasTexture(512, 256, (ctx) => {
    ctx.fillStyle = '#f4c81c';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#17130a';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 492, 236);
    ctx.fillStyle = '#17130a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fit = (text: string, y: number, size: number, font: string) => {
      ctx.font = `800 ${size}px ${font}`;
      const w = ctx.measureText(text).width;
      if (w > 460) ctx.font = `800 ${(size * 460) / w}px ${font}`;
      ctx.fillText(text, 256, y);
    };
    fit(n.ml, 62, 56, '"Noto Sans Malayalam", "Malayalam Sangam MN", sans-serif');
    fit(n.hi, 130, 54, '"Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif');
    fit(n.title, 200, 58, 'Arial, sans-serif');
  });
}

export async function loadRailwayData(): Promise<RailwayData | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}data/railway.json`);
    return r.ok ? ((await r.json()) as RailwayData) : null;
  } catch {
    return null;
  }
}

export function* buildRailwaySteps(
  data: RailwayData,
  metro: TrackSpline,
  ground: (x: number, z: number) => number
): Generator<void, RailwaySystem> {
  const group = new THREE.Group();
  group.name = 'railway';
  const tex = {
    track: trackTexture(),
    lhb: coachTexture('lhb'),
    icf: coachTexture('icf'),
    paving: canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#a39d92';
      ctx.fillRect(0, 0, 128, 128);
      const r = seededRandom(3);
      for (let i = 0; i < 700; i++) {
        ctx.fillStyle = `rgba(${r() < 0.5 ? '60,55,48' : '215,208,196'},0.16)`;
        ctx.fillRect(r() * 128, r() * 128, 3, 3);
      }
      ctx.strokeStyle = 'rgba(70,64,56,0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, 64, 64);
      ctx.strokeRect(64, 0, 64, 64);
      ctx.strokeRect(0, 64, 64, 64);
      ctx.strokeRect(64, 64, 64, 64);
    }, true),
  };
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const mats: Record<string, THREE.MeshStandardMaterial> = {
    track: std({ map: tex.track, roughness: 0.95 }),
    rail: std({ color: 0x6d5a4c, roughness: 0.45, metalness: 0.7 }),
    paint: std({ vertexColors: true, roughness: 0.62, metalness: 0.15 }),
    paving: std({ map: tex.paving, roughness: 0.9 }),
    sheet: std({ color: 0xb7bfc2, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide }),
    lhb: std({ map: tex.lhb, roughness: 0.42, metalness: 0.15 }),
    icf: std({ map: tex.icf, roughness: 0.5, metalness: 0.1 }),
    lamp: std({ color: 0xf3f0e2, emissive: 0xfff1cf, emissiveIntensity: 0 }),
  };
  const signs: THREE.Texture[] = [];

  const lines: Array<{ path: RailPath; yard: boolean }> = [];
  for (const l of data.lines) {
    lines.push({ path: new RailPath(l.p, ground), yard: l.y === 1 });
    yield;
  }
  lines.sort((a, b) => Number(a.yard) - Number(b.yard) || b.path.length - a.path.length);

  // Snap branch endpoints tangentially onto parent lines before building ballast and rails
  const snapIndex = new TrackProximityIndex(16);
  const asLine = (p: RailPath): Line => ({
    name: 'ir',
    lengthM: p.length,
    at: (d) => {
      const q = p.sampleAt(d);
      return { ...q, yaw: Math.atan2(q.rz, -q.rx) };
    },
  });
  lines.forEach((item, idx) => {
    const p0 = item.path.sampleAt(0);
    const t0 = lineTangent(p0);
    const p1 = item.path.sampleAt(item.path.length);
    const t1 = lineTangent(p1);
    const findEndJoin = (pt: typeof p0, dir: { tx: number; tz: number }): TangentJoin | undefined => {
      const hit = snapIndex.nearestTrack(pt.x, pt.z, pt.rx, pt.rz, dir.tx, dir.tz);
      if (!hit || hit.dist > 3.0) return undefined;
      const s = snapPointToLine(asLine(lines[hit.id].path), pt.x, pt.z, 4);
      if (s.dist > 2.6) return undefined;
      const sign = s.tx * dir.tx + s.tz * dir.tz >= 0 ? 1 : -1;
      return { x: s.x, y: s.y, z: s.z, tx: s.tx * sign, tz: s.tz * sign };
    };
    item.path.applyTurnoutBlend(findEndJoin(p0, t0), findEndJoin(p1, t1));
    snapIndex.addSampled(idx, (d) => item.path.sampleAt(d), 0, item.path.length, 4);
  });
  const grid = new SegmentGrid();
  const nearestS = (x: number, z: number): { s: number; d: number } => {
    let best = { s: 0, d: Infinity };
    for (let s = 0; s <= metro.totalLengthM; s += 60) {
      const p = metro.sampleAt(s);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < best.d) best = { s, d };
    }
    return best;
  };

  const highway = buildHighway(metro);
  /**
   * Highest the overhead wires may hang at a point: under the metro and the road bridges they are drawn in close
   * below the girders, and they slope back to their usual height on both sides.
   */
  const wireCeiling = (x: number, z: number, hint: number): number => {
    let best = { s: hint, d: Infinity };
    for (let s = Math.max(0, hint - 90); s <= Math.min(metro.totalLengthM, hint + 90); s += 3) {
      const p = metro.sampleAt(s);
      const mid = -metro.getTrackCentreAt(s) / 2;
      const d = Math.hypot(p.x + p.rx * mid - x, p.z + p.rz * mid - z);
      if (d < best.d) best = { s, d };
    }
    const long = best.s > CANTILEVER_SPAN.from && best.s < CANTILEVER_SPAN.to;
    const under = metro.sampleAt(best.s).y + (long ? -0.7 - longSpanDepth(best.s) : GIRDER_BOTTOM);
    return Math.min(under - 0.12 + Math.max(0, best.d - 7) * 0.1, bridgeCeiling(best.s, best.d), overbridgeCeiling(x, z), highway.ceiling(x, z));
  };

  const blocks = new Map<number, { batch: GeoBatch; group: THREE.Group | null }>();
  const blockAt = (s: number): GeoBatch => {
    const k = Math.floor(s / BLOCK_M);
    let b = blocks.get(k);
    if (!b) blocks.set(k, (b = { batch: new GeoBatch(), group: null }));
    return b.batch;
  };

  // --- Track, 200 m at a time so each piece lands in the block it is seen from ----------------------
  const BALLAST: Profile = [[-3.0, -0.1], [-1.75, RAIL_TOP - 0.17], [1.75, RAIL_TOP - 0.17], [3.0, -0.1]];
  const RAIL_BAR_ZERO: Profile = [
    [-0.036, RAIL_TOP - 0.17],
    [-0.036, RAIL_TOP],
    [0.036, RAIL_TOP],
    [0.036, RAIL_TOP - 0.17],
  ];
  /** Room for a mast: not between two tracks, nor on a platform. */
  const mastSide = (path: RailPath, s: number): 1 | -1 | 0 => {
    const p = path.sampleAt(s);
    for (const side of [1, -1] as const) {
      const x = p.x + p.rx * side * 2.75;
      const z = p.z + p.rz * side * 2.75;
      if (lines.every((o) => o.path === path || o.path.project(x, z).d > 2.6)) return side;
    }
    return 0;
  };
  for (const { path } of lines) {
    const st = path.steps();
    for (let i = 0; i < st.length - 1; i++) {
      const a = path.sampleAt(st[i]);
      const b = path.sampleAt(st[i + 1]);
      grid.add(a.x, a.z, b.x, b.z, 2.2);
    }
  }
  const laidIndex = new TrackProximityIndex(16);
  for (const [li, { path, yard }] of lines.entries()) {
    for (let from = 0; from < path.length - 0.5; from += 200) {
      yield;
      const to = Math.min(path.length, from + 200);
      const mid = path.sampleAt((from + to) / 2);
      const near = nearestS(mid.x, mid.z);
      const b = blockAt(near.s);
      const steps: number[] = [from];
      let cur = from;
      while (cur < to - 0.01) {
        const p = path.sampleAt(cur);
        const t = lineTangent(p);
        const nearEnd = cur < 32 || path.length - cur < 32;
        const nearOther = laidIndex.nearestTrack(p.x, p.z, p.rx, p.rz, t.tx, t.tz, li)?.dist ?? 99;
        cur = Math.min(to, cur + (nearEnd || nearOther < 6 ? 2 : 9));
        steps.push(cur);
      }
      const ballastAt = (s: number) => {
        const p = path.sampleAt(s);
        const t = lineTangent(p);
        const q = laidIndex.nearestTrack(p.x, p.z, p.rx, p.rz, t.tx, t.tz, li);
        return clippedBallastProfile(q?.lat ?? null, q?.sinAngle ?? 0, 1.75, 3.0, RAIL_TOP - 0.17, -0.1);
      };
      for (const run of splitActiveRuns(steps, (s) => ballastAt(s) !== null)) {
        b.ribbon('track', path, run, (s) => ballastAt(s) ?? BALLAST, { uv: [1 / 6.3, 1 / 2.4] });
      }
      for (const x of [-0.84, 0.84]) {
        const shapeAt = (s: number) => {
          const p = path.sampleAt(s);
          const t = lineTangent(p);
          const q = laidIndex.nearestRail(p.x + p.rx * x, p.z + p.rz * x, p.rx, p.rz, t.tx, t.tz, 0.84, li);
          return evaluateMergedRail(q?.lat ?? null, q?.dist ?? Infinity, q?.sinAngle ?? 0);
        };
        for (const run of splitActiveRuns(steps, (s) => shapeAt(s).keep)) {
          b.ribbon('rail', path, run, (s) => shapedRailProfile(RAIL_BAR_ZERO, x, shapeAt(s)), { uv: [1, 0.1] });
        }
      }
      if (yard || near.d > 420) continue;
      // 25 kV overhead line: masts, cantilevers and the two wires
      const spans = Math.max(1, Math.round((to - from) / 50));
      let prev: { c: THREE.Vector3; m: THREE.Vector3 } | null = null;
      for (let k = 0; k <= spans; k++) {
        const s = from + ((to - from) * k) / spans;
        const stagger = k % 2 ? 0.2 : -0.2;
        const f = frameAt(path, s);
        const c = new THREE.Vector3(stagger, RAIL_TOP + 5.55, 0).applyMatrix4(f);
        const m = new THREE.Vector3(stagger, RAIL_TOP + 6.85, 0).applyMatrix4(f);
        if (prev && near.d < 160) {
          const at1 = (t: number) => {
            const v = prev!.c.clone().lerp(c, t);
            const w = prev!.m.clone().lerp(m, t);
            w.y -= 3.4 * t * (1 - t);
            const top = wireCeiling(v.x, v.z, near.s);
            w.y = Math.min(w.y, top);
            v.y = Math.min(v.y, top - 0.2);
            return [v, w];
          };
          for (let i = 0; i < 10; i++) {
            const [a, z] = [at1(i / 10), at1((i + 1) / 10)];
            for (const j of [0, 1]) b.beam('paint', a[j], z[j], 0.03, 0.03, 0x2b2622);
          }
        } else if (prev) {
          b.beam('paint', prev.c, c, 0.03, 0.03, 0x2b2622);
          const low = prev.m.clone().lerp(m, 0.5);
          low.y -= 0.85;
          b.beam('paint', prev.m, low, 0.03, 0.03, 0x2b2622);
          b.beam('paint', low, m, 0.03, 0.03, 0x2b2622);
        }
        prev = { c, m };
        if (k === spans && to < path.length - 1) continue;
        const side = mastSide(path, s);
        // No mast fits under the metro's deck, nor under the road's
        if (!side || (near.d < 160 && wireCeiling(f.elements[12], f.elements[14], near.s) < RAIL_TOP + 6.9)) continue;
        const X = side * 2.75;
        b.box('paint', 0.24, 8.1, 0.2, f.clone().multiply(at(X, 3.95, 0)), 0x9aa3a6);
        const P = (x: number, y: number) => new THREE.Vector3(x, y, 0).applyMatrix4(f);
        b.beam('paint', P(X, RAIL_TOP + 6.95), P(stagger, RAIL_TOP + 6.85), 0.06, 0.06, 0x7f888b);
        b.beam('paint', P(X, RAIL_TOP + 5.4), P(stagger, RAIL_TOP + 6.8), 0.06, 0.06, 0x7f888b);
        b.box('paint', 0.3, 0.16, 0.16, f.clone().multiply(at(X - side * 0.35, RAIL_TOP + 6.93, 0)), 0x7a3b22);
      }
    }
    laidIndex.addSampled(li, (d) => path.sampleAt(d), 0, path.length, 3);
  }

  // --- Stations -------------------------------------------------------------------------------------
  const coach = (b: GeoBatch, path: RailPath, s: number, kind: 'lhb' | 'icf') => {
    const f = frameAt(path, s);
    const L = 23.3;
    const h0 = RAIL_TOP + 1.1;
    const side = new THREE.PlaneGeometry(L, 2.6);
    b.add(kind, side, f.clone().multiply(at(1.62, h0 + 1.3, 0, 0, Math.PI / 2)));
    b.add(kind, side, f.clone().multiply(at(-1.62, h0 + 1.3, 0, 0, -Math.PI / 2)));
    side.dispose();
    const shade = kind === 'lhb' ? 0x7f8689 : 0x8b9296;
    // Roof in five facets
    const roof: [number, number][] = [[-1.62, 2.6], [-1.3, 2.95], [-0.6, 3.14], [0.6, 3.14], [1.3, 2.95], [1.62, 2.6]];
    for (let i = 0; i < roof.length - 1; i++) {
      const [x0, y0] = roof[i];
      const [x1, y1] = roof[i + 1];
      const w = Math.hypot(x1 - x0, y1 - y0);
      const top = new THREE.PlaneGeometry(w, L);
      const m = f.clone().multiply(at((x0 + x1) / 2, h0 + (y0 + y1) / 2, 0, 0, 0, Math.atan2(y1 - y0, x1 - x0))).multiply(at(0, 0, 0, -Math.PI / 2));
      b.add('paint', top, m, shade);
      top.dispose();
    }
    for (const e of [1, -1]) {
      b.box('paint', 3.2, 2.9, 0.06, f.clone().multiply(at(0, h0 + 1.45, (e * L) / 2)), kind === 'lhb' ? 0x7c1d21 : 0x274f86);
      b.box('paint', 1.2, 2.3, 0.62, f.clone().multiply(at(0, h0 + 1.2, e * (L / 2 + 0.25))), 0x1c1d20);
      const bogie = f.clone().multiply(at(0, 0, e * 7.45));
      b.box('paint', 2.3, 0.5, 3.4, bogie.clone().multiply(at(0, RAIL_TOP + 0.68, 0)), 0x26282b);
      for (const z of [-1.28, 1.28]) b.box('paint', 1.72, 0.86, 0.86, bogie.clone().multiply(at(0, RAIL_TOP + 0.43, z)), 0x17181a);
    }
    b.box('paint', 2.6, 0.55, 7.2, f.clone().multiply(at(0, RAIL_TOP + 0.75, 0)), 0x303338);
  };

  /** A twin-cab electric in the white and red worn by the WAP-7s of the Southern lines. */
  const loco = (b: GeoBatch, path: RailPath, s: number) => {
    const f = frameAt(path, s);
    const y = RAIL_TOP + 1.05;
    const box = (w: number, h: number, d: number, x: number, u: number, z: number, c: number) =>
      b.box('paint', w, h, d, f.clone().multiply(at(x, y + u, z)), c);
    box(3.1, 2.55, 17.2, 0, 1.28, 0, 0xe8e6e0);
    box(3.13, 0.62, 17.24, 0, 0.72, 0, 0xb3262b);
    box(2.7, 0.3, 14, 0, 2.7, 0, 0x7b8286);
    for (const e of [1, -1]) {
      box(2.96, 1.5, 0.9, 0, 0.75, e * 9.0, 0xb3262b);
      b.box('paint', 2.9, 1.25, 0.08, f.clone().multiply(at(0, y + 1.98, e * 8.84, e * -0.42)), 0x11171c);
      box(0.34, 0.34, 0.1, 0, 1.18, e * 9.47, 0xf2efe0);
      box(2.7, 0.7, 0.3, 0, -0.35, e * 9.35, 0x2a2c30);
      for (const z of [-1.9, 0, 1.9]) box(1.72, 1.05, 1.05, 0, -0.55, e * 5.1 + z, 0x18191b);
      box(2.5, 0.5, 5.4, 0, -0.2, e * 5.1, 0x2a2c30);
      box(1.5, 0.08, 0.35, 0, 3.9, e * 4.6, 0x3a3d40);
      b.beam('paint', new THREE.Vector3(0, y + 2.85, e * 5.8).applyMatrix4(f), new THREE.Vector3(0, y + 3.9, e * 4.6).applyMatrix4(f), 0.08, 0.08, 0x8f3030);
    }
    box(2.6, 0.7, 3.2, 0, -0.35, 0, 0x33363a);
  };

  interface Slab {
    path: RailPath;
    s0: number;
    s1: number;
    /** Offsets of its two edges to the right of `path`. */
    a: number;
    b: number;
  }

  for (const [key, info] of Object.entries(NAMES)) {
    yield;
    // The metro has stations of the same name; the railway's is the one that stands apart from the line
    const at0 = data.stations.filter((s) => s.name === key).sort((a, b) => b.d - a.d)[0];
    if (!at0) continue;
    const b = blockAt(at0.s);
    const through = lines
      .map((l) => ({ ...l, pr: l.path.project(at0.x, at0.z) }))
      .filter((l) => l.pr.d < 75 && l.path.length > 160)
      .sort((p, q) => Number(p.yard) - Number(q.yard) || q.path.length - p.path.length);
    if (!through.length) continue;
    const main = through[0].path;
    const c = through[0].pr;
    const half = key === 'Kalamassery' || key === 'Tripunittura' ? 150 : 260;
    const s0 = Math.max(4, c.s - half);
    const s1 = Math.min(main.length - 4, c.s + half);
    if (s1 - s0 < 90) continue;

    // Where the tracks lie across the station, and platforms in the gaps wide enough to hold one
    const offsets = through
      .map((l) => {
        const p = main.sampleAt(c.s);
        const o = l.path.project(p.x, p.z);
        const q = l.path.sampleAt(o.s);
        return (q.x - p.x) * p.rx + (q.z - p.z) * p.rz;
      })
      .concat(0)
      .sort((p, q) => p - q)
      .filter((v, i, arr) => i === 0 || v - arr[i - 1] > 1.5);
    const slabs: Slab[] = [];
    for (let i = 0; i < offsets.length - 1; i++) {
      const gap = offsets[i + 1] - offsets[i];
      if (gap > 7.6) {
        const w = Math.min(gap - 2 * PLATFORM_GAP, 11);
        slabs.push({ path: main, s0, s1, a: offsets[i] + PLATFORM_GAP, b: offsets[i] + PLATFORM_GAP + w });
      }
    }
    const last = offsets[offsets.length - 1];
    slabs.push({ path: main, s0, s1, a: last + PLATFORM_GAP, b: last + PLATFORM_GAP + 6 });
    slabs.push({ path: main, s0, s1, a: offsets[0] - PLATFORM_GAP - 6, b: offsets[0] - PLATFORM_GAP });
    // The road under the metro, where it passes the station
    const street: Array<{ x: number; z: number; half: number }> = [];
    for (let s = 0; s < metro.totalLengthM; s += 5) {
      const p = metro.sampleAt(s);
      if (!hasRoad(s) || Math.hypot(p.x - at0.x, p.z - at0.z) > half + 60) continue;
      street.push({ x: p.x + p.rx * ROAD_CENTRE_M, z: p.z + p.rz * ROAD_CENTRE_M, half: roadHalfAt(s) });
    }
    // Side platforms may not run into that road, nor into tracks that peel away further along
    const usable = slabs.filter((sl) => {
      for (let s = sl.s0; s <= sl.s1; s += 20) {
        const p = main.sampleAt(s);
        const m = (sl.a + sl.b) / 2;
        const x = p.x + p.rx * m;
        const z = p.z + p.rz * m;
        const w = (sl.b - sl.a) / 2;
        if (through.some((l) => l.path !== main && l.path.project(x, z).d < w + 1.2) || street.some((q) => Math.hypot(q.x - x, q.z - z) < w + q.half + 0.5)) {
          if (Math.abs(s - c.s) < 60) return false;
          if (s < c.s) sl.s0 = s + 20;
          else {
            sl.s1 = s - 20;
            break;
          }
        }
      }
      return sl.s1 - sl.s0 > 80;
    });
    const board = nameTexture(info);
    signs.push(board);
    const signKey = `sign-${key}`;
    mats[signKey] = std({ map: board, roughness: 0.6, emissive: 0xffffff, emissiveMap: board, emissiveIntensity: 0.05 });
    const plate = new THREE.PlaneGeometry(3.4, 1.7);

    for (const sl of usable) {
      const steps = main.steps(sl.s0, sl.s1);
      const w = sl.b - sl.a;
      b.ribbon('paving', main, steps, [[sl.a, -0.1], [sl.a, PLATFORM_H], [sl.b, PLATFORM_H], [sl.b, -0.1]], { uv: [0.6, 0.6] });
      for (const x of [sl.a + 0.35, sl.b - 0.5]) {
        b.ribbon('paint', main, steps, [[x, PLATFORM_H + 0.015], [x + 0.15, PLATFORM_H + 0.015]], { color: 0xe9c93a });
      }
      for (const p of steps) {
        const q = main.sampleAt(p);
        const r = main.sampleAt(Math.min(sl.s1, p + 9));
        const m = (sl.a + sl.b) / 2;
        grid.add(q.x + q.rx * m, q.z + q.rz * m, r.x + r.rx * m, r.z + r.rz * m, w / 2);
      }
      // Canopy over the middle of the platform: gently pitched sheeting on steel posts
      const mid = (sl.a + sl.b) / 2;
      const r0 = Math.max(sl.s0 + 6, c.s - half * 0.62);
      const r1 = Math.min(sl.s1 - 6, c.s + half * 0.62);
      const eave = PLATFORM_H + 4.1;
      const roofSteps = main.steps(r0, r1);
      b.ribbon('sheet', main, roofSteps, [[sl.a + 0.2, eave], [mid, eave + 0.75], [sl.b - 0.2, eave]], { uv: [1, 1] });
      b.ribbon('paint', main, roofSteps, [[sl.a + 0.2, eave - 0.35], [sl.a + 0.2, eave + 0.05]], { color: 0x2f6fae });
      b.ribbon('paint', main, roofSteps, [[sl.b - 0.2, eave + 0.05], [sl.b - 0.2, eave - 0.35]], { color: 0x2f6fae });
      for (let s = r0 + 3; s < r1; s += 9) {
        const f = frameAt(main, s, mid);
        b.box('paint', 0.22, 4.7, 0.22, f.clone().multiply(at(0, PLATFORM_H + 2.35, 0)), 0x7d8f9c);
        b.box('paint', w - 0.6, 0.16, 0.14, f.clone().multiply(at(0, eave - 0.05, 0)), 0x7d8f9c);
        b.box('lamp', 1.2, 0.07, 0.16, f.clone().multiply(at(w * 0.24, eave - 0.2, 4.5)));
      }
      for (let s = r0 + 12; s < r1; s += 27) {
        const f = frameAt(main, s, mid);
        b.box('paint', 0.5, 0.1, 1.8, f.clone().multiply(at(w * 0.18, PLATFORM_H + 0.45, 0)), 0x6d7478);
        b.box('paint', 0.4, 0.42, 1.5, f.clone().multiply(at(w * 0.18, PLATFORM_H + 0.21, 0)), 0x3d4246);
      }
      // Yellow name boards at both ends, as on every Indian Railways platform
      for (const s of [sl.s0 + 9, sl.s1 - 9]) {
        const f = frameAt(main, s, mid);
        for (const x of [-1.5, 1.5]) b.box('paint', 0.12, 3.4, 0.12, f.clone().multiply(at(x, PLATFORM_H + 1.7, 0)), 0x2b2b2b);
        b.box('paint', 3.5, 1.8, 0.08, f.clone().multiply(at(0, PLATFORM_H + 2.55, 0)), 0xd9ae12);
        b.add(signKey, plate, f.clone().multiply(at(0, PLATFORM_H + 2.55, 0.05)));
        b.add(signKey, plate, f.clone().multiply(at(0, PLATFORM_H + 2.55, -0.05, 0, Math.PI)));
      }
    }
    plate.dispose();

    // Footbridge across all platforms
    if (usable.length > 1) {
      const lo = Math.min(...usable.map((u) => u.a)) + 1.6;
      const hi = Math.max(...usable.map((u) => u.b)) - 1.6;
      const s = c.s + half * 0.7 < s1 - 14 ? c.s + half * 0.7 : c.s;
      const f = frameAt(main, s, (lo + hi) / 2);
      const y = RAIL_TOP + 7.4;
      b.box('paint', hi - lo + 3, 0.25, 3.2, f.clone().multiply(at(0, y, 0)), 0x8b9499);
      b.box('sheet', hi - lo + 3.4, 0.08, 3.8, f.clone().multiply(at(0, y + 3.1, 0)));
      for (const z of [-1.55, 1.55]) {
        b.box('paint', hi - lo + 3, 0.14, 0.1, f.clone().multiply(at(0, y + 1.3, z)), 0x2f6fae);
        b.box('paint', hi - lo + 3, 0.9, 0.04, f.clone().multiply(at(0, y + 0.75, z)), 0xa9b6bf);
        for (let x = lo; x <= hi + 0.1; x += 3) b.box('paint', 0.1, 3, 0.1, f.clone().multiply(at(x - (lo + hi) / 2, y + 1.6, z)), 0x2f6fae);
      }
      for (const u of usable) {
        const g = frameAt(main, s, (u.a + u.b) / 2);
        for (const z of [-1.4, 1.4]) b.box('paint', 0.35, y, 0.35, g.clone().multiply(at(0, y / 2, z)), 0x7d8f9c);
        // Stair down to the platform
        const drop = y - PLATFORM_H;
        const run = 11;
        b.box('paint', 1.9, 0.3, Math.hypot(run, drop), g.clone().multiply(at(0, PLATFORM_H + drop / 2, 1.6 + run / 2, Math.atan2(drop, run))), 0x9aa1a4);
        for (const x of [-0.95, 0.95])
          b.box('paint', 0.06, 0.9, Math.hypot(run, drop), g.clone().multiply(at(x, PLATFORM_H + drop / 2 + 0.75, 1.6 + run / 2, Math.atan2(drop, run))), 0x2f6fae);
      }
    }

    // One train standing at a platform, on the track beside the longest one
    if (info.rake) {
      const host = usable.slice().sort((p, q) => q.s1 - q.s0 - (p.s1 - p.s0))[0];
      const line = through.find((l) => {
        const p = main.sampleAt(c.s);
        const o = l.path.sampleAt(l.path.project(p.x, p.z).s);
        const off = (o.x - p.x) * p.rx + (o.z - p.z) * p.rz;
        return host && (Math.abs(off - (host.a - PLATFORM_GAP)) < 1 || Math.abs(off - (host.b + PLATFORM_GAP)) < 1);
      });
      if (line) {
        const mid = line.path.project(at0.x, at0.z).s;
        const room = Math.min(line.path.length - mid, mid);
        const n = Math.min(10, Math.floor((room * 2 - 30) / COACH_PITCH));
        if (n >= 3) {
          const start = mid - (n * COACH_PITCH) / 2;
          for (let i = 0; i < n; i++) coach(b, line.path, start + (i + 0.5) * COACH_PITCH, info.rake);
          const front = start + n * COACH_PITCH + 10.4;
          if (front < line.path.length - 11) loco(b, line.path, front);
        }
      }
    }
  }

  let weather: WeatherMode = 'day';
  let wetNow = 0;
  function setWeather(mode: WeatherMode, wet = rainOf(mode)): void {
    weather = mode;
    wetNow = wet;
    const night = isNight(mode);
    mats.lamp.emissiveIntensity = byWeather(mode, wet, 0, 0.6, 2.2);
    for (const k of Object.keys(mats)) if (k.startsWith('sign-')) mats[k].emissiveIntensity = night ? 0.4 : 0.05;
    mats.paving.roughness = mix(0.9, 0.35, wet);
    mixHex(mats.track.color, 0xffffff, 0xa8a5a0, wet);
  }

  /** Builds at most one block a frame; blocks out of sight are only hidden. */
  function update(worldS: number): void {
    let built = false;
    for (const [k, b] of blocks) {
      const mid = (k + 0.5) * BLOCK_M;
      const show = Math.abs(mid - worldS) < VISIBLE_M + BLOCK_M / 2;
      if (show && !b.group && !built) {
        b.group = b.batch.build(mats, ['track', 'rail', 'paint', 'lamp', 'paving']);
        group.add(b.group);
        b.batch = new GeoBatch();
        built = true;
        setWeather(weather, wetNow);
      }
      if (b.group) b.group.visible = show;
    }
  }

  function dispose(): void {
    for (const b of blocks.values()) if (b.group) disposeGroup(b.group);
    Object.values(mats).forEach((m) => m.dispose());
    Object.values(tex).forEach((t) => t.dispose());
    signs.forEach((t) => t.dispose());
  }

  return { group, isNear: (x, z, m) => grid.near(x, z, m), update, setWeather, dispose };
}
