// SPDX-License-Identifier: GPL-3.0-or-later
//
// The proposed line from Aluva to the airport, with plain surroundings: the viaduct along the highway,
// the ramp past Kariyad, the open cutting, the tunnel and the way into its two stations. It is built
// the first time a train runs there and shown only then, so the Blue Line keeps its real end at Aluva.
import * as THREE from 'three';
import { AIRPORT_STOPS, type AirportLine } from '../sim/airportLine';
import { PLATFORM_LENGTH_M, starterSignalS } from '../sim/berth';
import { smooth01 } from '../sim/yardRoute';
import type { WeatherMode } from '../types';
import { isRain, rainOf } from '../sim/weather';
import { DEAD_END_M } from './aluva';
import { GeoBatch, at, canvasTexture, disposeGroup, frameAt, type PathLike, type Profile } from './geoKit';
import { BOARD_RADIUS_M, ON_WALL, buildLineSigns, type BoardMount, type LineSigns } from './lineSigns';
import { PLAIN_ROAD_FROM_C, planAirportPiers, type AirportPier } from './airportPiers';
import { HIGHWAY_ON, leavesHighwayC } from './airportRoad';
import { CARRIAGEWAY_HALF, type NorthRoad } from './northRoad';
import { addPierColumn, addPierPart } from './pierLook';
import { grimeMap } from './grime';
import { WALL_RUN_M } from './rainStains';
import { PIT } from './stationAccess';
import { STATION_CEILING, buildStations, type StationsSystem } from './stations';
import {
  BRACKET_SPACING_M,
  CABLE_UPS,
  CLIP_SPACING_M,
  GIRDER_BOTTOM,
  HALF_GAUGE,
  HANDRAIL_UPS,
  THIRD_RAIL_M,
  bracketGeometry,
  clipGeometry,
  columnGeometry,
  contactRail,
  hammerheadGeometry,
  iGirder,
  parapetAt,
  plinthAt,
  railTop,
  railWeb,
  thirdCover,
  troughAt,
  tube,
  type TrackMaterials,
} from './trackShapes';
import { TrackProximityIndex, nearAnyRail } from './trackMerge';
import { BED_TILE_M, buildTrackKit } from './trackKit';
import { addCrossoverRails } from './viaduct';
import { addWallCables } from './wallCables';

/** Inside of the walls, from the middle of the deck; the same in the cutting and in the tunnel. */
const WALL_M = 4.6;
const WALL_THICK_M = 0.5;
/** Where the tunnel's walls turn into its vault, and the top of that, above the rails. */
const SPRING_M = 2.4;
const CROWN_M = 6.1;
/** The cutting's walls stand this much above the street. */
const COPING_M = 1.0;
/** Speed boards between walls stand on the floor, close against the side. */
const IN_TUNNEL: BoardMount = { lateralM: WALL_M - BOARD_RADIUS_M - 0.03, upM: 1.95, footM: -0.42 };
const LAMP_SPACING_M = 10;
const STATION_HALF_M = 8.4;

const CHUNK_M = 250;
const NEAR_M = 560;
const FAR_M = 3200;
const DETAIL_M = 140;
const SLAB: Profile = [[-4.35, -0.42], [4.35, -0.42], [4.35, -0.7], [-4.35, -0.7]];
/** The same a hair lower, under the picture of its stained top: as on the Blue Line. */
const SLAB_UNDER_BED: Profile = SLAB.map(([r, u]) => [r, u > -0.5 ? u - 0.015 : u]);

/** Upper half of the tunnel, from the foot of the right wall over the top to the foot of the left one. */
export function vaultProfile(grow = 0): Profile {
  const half = WALL_M + grow;
  const out: Profile = [[half, -0.42]];
  const N = 14;
  for (let k = 0; k <= N; k++) {
    const a = (Math.PI * k) / N;
    out.push([half * Math.cos(a), SPRING_M + (CROWN_M - SPRING_M + grow) * Math.sin(a)]);
  }
  out.push([-half, -0.42]);
  return out;
}

/** The opening in the ground over the cutting: a straight stretch, `half` metres either side of a line. */
export interface Trench {
  x: number;
  z: number;
  /** Unit vector along it. */
  tx: number;
  tz: number;
  length: number;
  half: number;
}

export function trenchOf(line: AirportLine): Trench {
  const a = line.pointAt(line.cuttingC);
  const b = line.pointAt(line.mouthC);
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  return { x: a.x, z: a.z, tx: (b.x - a.x) / length, tz: (b.z - a.z) / length, length, half: WALL_M + WALL_THICK_M / 2 };
}

/** Where the entrances of an underground station stand: one each side of the street, as [chainage, right]. */
const hallsOf = (line: AirportLine, code: string): THREE.Matrix4[] => {
  const street: PathLike = { sampleAt: (c) => ({ ...line.pointAt(c), y: 0 }) };
  return [1, -1].map((side) => frameAt(street, line.stationC(code) + side * 26, side * 13));
};

/** Every opening in the ground of the airport line: the cutting, and the stairs down to the stations. */
export function groundOpenings(line: AirportLine): Trench[] {
  const pits = AIRPORT_STOPS.filter((st) => st.underground).flatMap((st) =>
    hallsOf(line, st.code).map((m): Trench => {
      const p = new THREE.Vector3(0, 0, PIT.z).applyMatrix4(m);
      const t = new THREE.Vector3().setFromMatrixColumn(m, 2);
      return { x: p.x, z: p.z, tx: t.x, tz: t.z, length: PIT.length, half: PIT.half };
    })
  );
  return [trenchOf(line), ...pits];
}

/** Leaves the ground out over the given openings. */
export function cutTrenches(material: THREE.Material, openings: readonly Trench[]): void {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey.bind(material);
  const n = (v: number): string => v.toFixed(5);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    // Measured from the first opening, as whole world coordinates would lose the millimetres
    const o = openings[0];
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTrenchAt;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vTrenchAt = (modelMatrix * vec4(transformed, 1.0)).xz - vec2(${n(o.x)}, ${n(o.z)});`
      );
    const cuts = openings.map(
      (t) => `{
          vec2 d = vTrenchAt - vec2(${n(t.x - o.x)}, ${n(t.z - o.z)});
          float along = dot(d, vec2(${n(t.tx)}, ${n(t.tz)}));
          if (along > 0.0 && along < ${n(t.length)} && abs(dot(d, vec2(${n(-t.tz)}, ${n(t.tx)}))) < ${n(t.half)}) discard;
        }`
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTrenchAt;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${cuts.join('\n')}`);
  };
  material.customProgramCacheKey = () => `${key()}-trench`;
  material.needsUpdate = true;
}

export interface AirportWorld {
  group: THREE.Group;
  stations: StationsSystem;
  signs: LineSigns;
  /** `c` is the chainage of the viewpoint. */
  update: (c: number, budget?: number) => void;
  setWeather: (mode: WeatherMode) => void;
  /** Down in the tunnel the stations are lit as they are at night, whatever the hour. */
  setUnderground: (on: boolean) => void;
  /** Whether the small things on the deck are drawn: walkways, cables, conduits, gates, cabinets. */
  setKit: (on: boolean) => void;
  dispose: () => void;
}

export function buildAirportWorld(line: AirportLine, track: TrackMaterials, lamps: THREE.PointLight[], road: NorthRoad | null): AirportWorld {
  const group = new THREE.Group();
  group.name = 'airport-line';
  const half = line.trackCentreM / 2;
  /** Middle of the deck, followed by chainage. */
  const M: PathLike = { sampleAt: (c) => ({ ...line.pointAt(c), y: line.railAt(c) }) };
  /** The same at street level. */
  const G: PathLike = { sampleAt: (c) => ({ ...line.pointAt(c), y: 0 }) };
  /** The two tracks, both seen towards the airport, and the one that crosses between them in the turnback. */
  const tracks = ([1, -1] as const).map((side): PathLike => ({ sampleAt: (c) => ({ ...line.pointAt(c, side * half), y: line.railAt(c) }) }));
  const crossing: PathLike = { sampleAt: (c) => line.turn.spline.sampleAt(line.turn.sAt(c)) };
  const X = line.crossover;
  /** What lies between the tracks leaves a gap there. */
  const besideCrossover = (from: number, to: number): Array<[number, number]> =>
    ([[from, Math.min(to, X.from - 2)], [Math.max(from, X.to + 2), to]] as Array<[number, number]>).filter(([a, z]) => z - a > 0.5);
  const crossingRails = new TrackProximityIndex(10);
  crossingRails.addSampled(0, (c) => crossing.sampleAt(c), X.from, X.to, 1);
  const stops = line.axis.stations.slice(1);
  const zones = stops.map((st) => {
    const c = line.stationC(st.code);
    return { from: c - PLATFORM_LENGTH_M / 2, to: c + PLATFORM_LENGTH_M / 2, under: line.isUnderground(st.code) };
  });
  const zoneAt = (c: number) => zones.find((z) => c > z.from && c < z.to);
  /** The Blue Line's own deck runs on to its dead end; this one takes over there. */
  const startC = line.joinC + DEAD_END_M;

  // --- Materials --------------------------------------------------------------------------------------
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const perimeter = vaultProfile().reduce((sum, [r, u], i, p) => (i ? sum + Math.hypot(r - p[i - 1][0], u - p[i - 1][1]) : 0), 0);
  const paintLining = (glow: boolean) => (ctx: CanvasRenderingContext2D): void => {
    const [w, h] = [512, 256];
    ctx.fillStyle = glow ? '#000' : '#a9aaa4';
    ctx.fillRect(0, 0, w, h);
    if (glow) {
      // A pool of light round the lamp on either wall, and what the floor throws back up
      for (const u of [0.18, 0.82]) {
        const g = ctx.createRadialGradient(u * w, h / 2, 4, u * w, h / 2, h * 0.62);
        g.addColorStop(0, 'rgba(255,238,205,1)');
        g.addColorStop(0.25, 'rgba(255,226,180,0.5)');
        g.addColorStop(1, 'rgba(255,214,160,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      return;
    }
    let seed = 9;
    const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2600; i++) {
      const v = 120 + rand() * 90;
      ctx.fillStyle = `rgba(${v},${v},${v - 6},0.14)`;
      ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 9, 1 + rand() * 4);
    }
    // Damp streaks down the walls, and the joints between the cast lengths
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(70,72,66,${0.05 + rand() * 0.1})`;
      const left = rand() < 0.5;
      ctx.fillRect(left ? 0 : w * (0.8 + rand() * 0.05), rand() * h, w * (0.12 + rand() * 0.06), 2 + rand() * 5);
    }
    ctx.fillStyle = 'rgba(48,50,48,0.75)';
    for (const y of [0, h / 2]) ctx.fillRect(0, y, w, 3);
  };
  const lining = canvasTexture(512, 256, paintLining(false), true);
  const glow = canvasTexture(512, 256, paintLining(true), true);
  const exitTex = canvasTexture(128, 64, (ctx) => {
    ctx.fillStyle = '#0b5e38';
    ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = '#9dffcb';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 120, 56);
    ctx.fillStyle = '#e8fff2';
    ctx.font = '800 22px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('EXIT →', 64, 34);
  });
  const asphalt = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#4a4d50';
    ctx.fillRect(0, 0, 256, 256);
    let seed = 4;
    const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 3000; i++) {
      const v = 50 + rand() * 60;
      ctx.fillStyle = `rgba(${v},${v},${v + 4},0.35)`;
      ctx.fillRect(rand() * 256, rand() * 256, 2, 3);
    }
    ctx.fillStyle = '#e8e8e2';
    for (const x of [7, 245]) ctx.fillRect(x, 0, 4, 256);
    ctx.fillRect(126, 0, 4, 90);
  }, true);
  const own = {
    lining: std({ map: lining, emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 0.62, roughness: 0.92 }),
    tunnelLamp: std({ color: 0xfff6e2, emissive: 0xffe9c4, emissiveIntensity: 2.6 }),
    exitSign: std({ map: exitTex, emissive: 0x8affb8, emissiveMap: exitTex, emissiveIntensity: 1.5, roughness: 0.35 }),
    floodAmber: std({ color: 0xff9f1c, emissive: 0xff9f1c, emissiveIntensity: 2.2, roughness: 0.3 }),
    asphalt: std({ map: asphalt, roughness: 0.9 }),
    verge: std({ color: 0x5f7a4a, roughness: 1 }),
    kerb: std({ color: 0xb8b6ad, roughness: 0.9 }),
    buffer: std({ map: grimeMap(), color: 0xc8202b, roughness: 0.5, metalness: 0.2 }),
  };
  const mats = { ...(track as unknown as Record<string, THREE.Material>), ...own };

  // --- Sweeps -------------------------------------------------------------------------------------------
  const steps = (from: number, to: number, max: number): number[] => {
    const out = [from];
    let c = from;
    while (c < to - 0.01) {
      const r = line.axis.spline.sampleAt(line.axis.sAt(c)).radius;
      c = Math.min(to, c + Math.min(max, r < 260 ? 4 : r < 900 ? 6 : max));
      out.push(c);
    }
    return out;
  };
  const edges = [line.rampC, line.cuttingC, line.mouthC, ...zones.flatMap((z) => [z.from, z.to])];
  /** Splits a stretch wherever the structure changes. */
  const sections = (from: number, to: number): Array<{ from: number; to: number; mid: number }> => {
    const cuts = [from, ...edges.filter((e) => e > from + 0.01 && e < to - 0.01).sort((a, b) => a - b), to];
    return cuts.slice(0, -1).map((a, i) => ({ from: a, to: cuts[i + 1], mid: (a + cuts[i + 1]) / 2 }));
  };
  const mirrored = (p: Profile, side: 1 | -1): Profile => (side === 1 ? p : p.map(([r, u]) => [-r, u] as [number, number]).reverse());
  const cuttingTop = (c: number): number => Math.max(1.02, COPING_M - line.railAt(c));
  /** Concrete under the ramp, down to just below the street. */
  const fill = (c: number): Profile => {
    const u = -line.railAt(c) - 0.6;
    return [[-4.4, -0.7], [4.4, -0.7], [4.4, Math.min(-0.71, u)], [-4.4, Math.min(-0.71, u)]];
  };
  const cuttingWall = (side: 1 | -1) => (c: number): Profile => {
    const top = cuttingTop(c);
    return mirrored([[WALL_M, top], [WALL_M + WALL_THICK_M, top], [WALL_M + WALL_THICK_M, -0.85], [WALL_M, -0.85]], side);
  };
  /** Lowers what hangs on the walls where the cutting is still too shallow to carry it at tunnel height. */
  const hung = (c: number, u: number, below: number): number => (c < line.mouthC ? Math.min(u, cuttingTop(c) - below) : u);
  /** The cables rise from the ramp's wall to their height in the cutting over this length. */
  const CABLE_JOIN_M = 6;
  const cableT = (c: number): number => {
    const t = Math.max(0, Math.min(1, (c - line.cuttingC) / CABLE_JOIN_M));
    return t * t * (3 - 2 * t);
  };
  const hungCables = (c: number): number[] =>
    [0, 1, 2].map((k) => CABLE_UPS[2 - k] * (1 - cableT(c)) + (hung(c, 1.45, 0.2) - k * 0.25) * cableT(c));
  const onViaduct = (c: number): boolean => ['viaduct', 'ramp'].includes(line.structureAt(c));
  /** Do the cables on this side end at `c`? Those on the left go on into the cutting and the tunnel. */
  const cablesEnd = (side: 1 | -1, c: number, beyond: number): boolean =>
    c > startC + 0.1 && c < line.endC - 0.1 && (!!zoneAt(c + beyond) || (side === 1 && !onViaduct(c + beyond)));
  const cuttingRail = (side: 1 | -1, lift: number) => (c: number): Profile =>
    tube(side * (WALL_M + WALL_THICK_M / 2), cuttingTop(c) + lift, 0.04);
  const farDeck: Profile = [
    [-4.6, -0.85], [-4.5, 1.02], [-4.24, 1.02], [-4.24, -0.42], [4.24, -0.42], [4.24, 1.02], [4.5, 1.02], [4.6, -0.85], [3.6, -2.3], [-3.6, -2.3],
  ];

  // --- Columns --------------------------------------------------------------------------------------------
  const head = hammerheadGeometry();
  const column = columnGeometry();
  const columnFar = columnGeometry(7);
  const piers = planAirportPiers(line, road, startC).filter((p) => !zoneAt(p.c));
  const addPier = (b: GeoBatch, { c, legs, beam }: AirportPier, far: boolean): void => {
    const y = line.railAt(c);
    const m = frameAt(M, c, 0, 0);
    const foot = (r: number): THREE.Matrix4 => m.clone().multiply(at(r, -y, 0));
    // Feet go deep enough for the river bed
    const DEEP = 6;
    const part = (draw: () => void): void => addPierPart(b, y + GIRDER_BOTTOM, 0, draw);
    if (beam) part(() => b.box('pier', beam.to - beam.from, beam.top - beam.bottom, 2.1, m.clone().multiply(at((beam.from + beam.to) / 2, (beam.top + beam.bottom) / 2, 0))));
    else part(() => b.add('pier', head, m.clone().multiply(at(0, GIRDER_BOTTOM, 0))));
    for (const r of legs) {
      const h = y + (beam ? beam.bottom + 0.1 : GIRDER_BOTTOM - 1.4);
      addPierColumn(b, far ? columnFar : column, foot(r).multiply(at(0, -DEEP, 0)), h + DEEP, DEEP);
      if (!far && c > PLAIN_ROAD_FROM_C) part(() => b.box('pier', 2.6, 0.5, 3.4, foot(r).multiply(at(0, 0.25, 0))));
    }
  };

  // --- The deck, the cutting and the tunnel, piece by piece -------------------------------------------------
  /** Wall across the line with an opening the shape of the tunnel, facing both ways. */
  const wallWithArch = (r: number, u0: number, u1: number, thick: number): THREE.BufferGeometry => {
    const shape = new THREE.Shape();
    shape.moveTo(-r, u0);
    shape.lineTo(r, u0);
    shape.lineTo(r, u1);
    shape.lineTo(-r, u1);
    const hole = new THREE.Path();
    vaultProfile().forEach(([x, y], i) => (i ? hole.lineTo(x, y) : hole.moveTo(x, y)));
    shape.holes.push(hole);
    return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2);
  };
  const portal = wallWithArch(8.4, -0.85, 6.5 + COPING_M + 0.6, 0.8);
  const bulkhead = wallWithArch(STATION_HALF_M + 0.3, -0.85, STATION_CEILING.middle + 0.3, 0.3);
  const jetFanGeo = new THREE.CylinderGeometry(0.36, 0.36, 2.3, 14).rotateX(Math.PI / 2);

  function addStructure(b: GeoBatch, from: number, to: number, far: boolean): void {
    const max = far ? 25 : 10;
    for (const sec of sections(from, to)) {
      const cs = steps(sec.from, sec.to, max);
      const kind = line.structureAt(sec.mid);
      const zone = zoneAt(sec.mid);
      if (far && kind === 'viaduct' && !zone) {
        b.ribbon('concrete', M, cs, farDeck, { closed: true, rainRunM: WALL_RUN_M });
        continue;
      }
      // Rain and algae only reach it in the open
      const open = !far && kind !== 'tunnel' && !zone?.under;
      b.ribbon('deck', M, cs, open ? SLAB_UNDER_BED : SLAB, { closed: true, caps: true });
      if (open) b.ribbon('bed', M, cs, [[-4.24, -0.42], [4.24, -0.42]], { uv: [1 / 8.48, 1 / BED_TILE_M] });
      if (zone) continue;
      if (kind === 'viaduct' || kind === 'ramp') {
        for (const side of [1, -1] as const) {
          b.ribbon('concrete', M, cs, parapetAt(4.24, side), { closed: true, caps: true, rainRunM: WALL_RUN_M });
          if (far) continue;
          for (const u of HANDRAIL_UPS) b.ribbon('galv', M, cs, tube(side * 4.37, u, 0.045), { closed: true, caps: true });
          addWallCables(b, { path: M, steps: cs, side, wall: 4.24, ups: CABLE_UPS, ends: [cablesEnd(side, sec.from, -0.05), cablesEnd(side, sec.to, 0.05)] });
        }
        if (kind === 'ramp') b.ribbon('concrete', M, cs, fill, { closed: true, caps: true });
        else if (!far) for (const r of [-3.3, -1.1, 1.1, 3.3]) b.ribbon('concrete', M, cs, iGirder(r), { closed: true });
        if (far) continue;
        for (let c = Math.ceil(sec.from / 2) * 2; c < sec.to; c += 2) {
          for (const side of [1, -1]) b.box('galv', 0.05, 0.86, 0.05, frameAt(M, c, side * 4.37, 1.45));
        }
        for (let c = Math.ceil(sec.from / 25) * 25; c < sec.to; c += 25) {
          for (const side of [1, -1]) b.box('lamp', 0.1, 0.07, 0.3, frameAt(M, c, side * 4.18, 0.88));
        }
      } else {
        // Cable trays and a walkway along the right wall, lamps on both
        if (kind === 'cutting') {
          for (const side of [1, -1] as const) {
            b.ribbon('concrete', M, cs, cuttingWall(side), { closed: true, caps: true, rainRunM: WALL_RUN_M });
            // Freeboard parapet coping safety rails along the U-trough edge
            for (const lift of [0.46, 0.9]) b.ribbon('galv', M, cs, cuttingRail(side, lift), { closed: true });
          }
          if (!far) {
            for (let c = Math.ceil(sec.from / 3) * 3; c < sec.to; c += 3) {
              const uTop = cuttingTop(c);
              for (const side of [1, -1]) b.box('galv', 0.05, 0.94, 0.05, frameAt(M, c, side * (WALL_M + WALL_THICK_M / 2), uTop + 0.47));
            }
          }
        } else {
          b.ribbon('lining', M, cs, vaultProfile(), { uv: [1 / perimeter, 1 / LAMP_SPACING_M], v0: LAMP_SPACING_M / 2 });
        }
        b.ribbon('deck', M, cs, [[4.35, -0.41], [WALL_M, -0.41]]);
        b.ribbon('deck', M, cs, [[-WALL_M, -0.41], [-4.35, -0.41]]);
        if (far) continue;
        b.ribbon('concrete', M, cs, [[3.85, 0.3], [WALL_M, 0.3], [WALL_M, -0.42], [3.85, -0.42]], { closed: true });
        const fine = Array.from({ length: CABLE_JOIN_M }, (_, k) => line.cuttingC + k + 1).filter((c) => c > sec.from && c < sec.to);
        addWallCables(b, {
          path: M, side: -1, steps: [...new Set([...cs, ...fine])].sort((p, q) => p - q),
          wall: (c) => 4.27 + (WALL_M - 4.27) * cableT(c), ups: hungCables, standoff: 0.08, thick: 0.08,
          ends: [cablesEnd(-1, sec.from, -0.05), cablesEnd(-1, sec.to, 0.05)],
        });
        b.ribbon('galv', M, cs, (c) => tube(WALL_M - 0.1, hung(c, 1.3, 0.15), 0.05), { closed: true });
        for (let c = Math.ceil(sec.from / LAMP_SPACING_M) * LAMP_SPACING_M; c < sec.to; c += LAMP_SPACING_M) {
          for (const side of [1, -1]) b.box(kind === 'tunnel' ? 'tunnelLamp' : 'lamp', 0.1, 0.14, 1.1, frameAt(M, c, side * (WALL_M - 0.14), hung(c, SPRING_M + 0.45, 0.2)));
        }
        if (kind === 'tunnel') {
          // NFPA 130 green illuminated emergency exit signs along the evacuation walkway
          for (let c = Math.ceil(sec.from / 50) * 50; c < sec.to; c += 50) {
            b.box('exitSign', 0.05, 0.28, 0.68, frameAt(M, c, WALL_M - 0.08, 1.75));
          }
          // Longitudinal ceiling jet ventilation fans well clear of portals and stations
          for (let c = Math.ceil(sec.from / 100) * 100; c < sec.to; c += 100) {
            if (c < line.mouthC + 25 || zoneAt(c - 22) || zoneAt(c + 22)) continue;
            for (const r of [-1.45, 1.45]) {
              const fm = frameAt(M, c, r, CROWN_M - 0.62);
              b.add('galv', jetFanGeo, fm);
              b.box('clip', 0.78, 0.78, 0.18, fm.clone().multiply(at(0, 0, 1.12)));
              b.box('clip', 0.78, 0.78, 0.18, fm.clone().multiply(at(0, 0, -1.12)));
              b.box('galv', 0.08, 0.45, 0.08, fm.clone().multiply(at(0, 0.45, 0.65)));
              b.box('galv', 0.08, 0.45, 0.08, fm.clone().multiply(at(0, 0.45, -0.65)));
            }
          }
        }
      }
    }
    for (const p of piers) if (p.c >= from && p.c < to) addPier(b, p, far);
    const within = (c: number): boolean => c >= from && c < to;
    if (within(line.mouthC)) {
      const pm = frameAt(M, line.mouthC);
      b.add('concrete', portal, pm);
      if (!far) {
        // Automatic CIAL flood-portal bulkhead lintel, gate guides & high-water warning beacons
        // (on the side trains come from: behind the wall it is all under the street)
        b.box('galv', 10.4, 0.68, 1.05, pm.clone().multiply(at(0, CROWN_M + 0.46, 0.15)));
        b.box('buffer', 10.46, 0.18, 1.08, pm.clone().multiply(at(0, CROWN_M + 0.34, 0.15)));
        for (const side of [-1, 1]) {
          b.box('galv', 0.24, CROWN_M + 0.7, 0.92, pm.clone().multiply(at(side * (WALL_M + 0.14), (CROWN_M - 0.2) / 2, 0)));
          b.box('floodAmber', 0.22, 0.22, 0.22, pm.clone().multiply(at(side * 4.3, CROWN_M + 0.46, 0.76)));
        }
      }
    }
    if (!far && within(line.mouthC - 5.5)) {
      // Transverse low-point stormwater sump catch drain & steel grate ahead of the portal
      const dm = frameAt(M, line.mouthC - 5.5);
      for (const z of [-0.55, 0.55]) b.box('kerb', 8.8, 0.08, 0.18, dm.clone().multiply(at(0, -0.39, z)));
      for (let z = -0.38; z <= 0.38; z += 0.19) b.box('galv', 8.6, 0.04, 0.08, dm.clone().multiply(at(0, -0.4, z)));
    }
    for (const z of zones) if (z.under) for (const c of [z.from, z.to]) if (within(c)) b.add('kerb', bulkhead, frameAt(M, c));
  }

  function buildFar(from: number, to: number): THREE.Group {
    const b = new GeoBatch();
    addStructure(b, from, to, true);
    return b.build(mats);
  }

  function buildNear(from: number, to: number): THREE.Group {
    const b = new GeoBatch();
    addStructure(b, from, to, false);
    const cs = steps(from, to, 10);
    const sink = (p: Profile): Profile => p.map(([r, u]) => [r, u - 0.004]);
    const gaps = besideCrossover(from, to).map(([a, z]) => steps(a, z, 10));
    for (const run of gaps) b.ribbon('plinth', M, run, troughAt(0), { closed: true, caps: true });
    for (const side of [1, -1] as const) {
      const offset = (): number => side * half;
      for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
        b.ribbon('plinth', M, cs, sink(plinthAt(r)), { closed: true, offset });
        b.ribbon('railWeb', M, cs, sink(railWeb(r)), { closed: true, offset });
        b.ribbon('railHead', M, cs, sink(railTop(r)), { offset });
      }
      for (const run of gaps) {
        b.ribbon('third', M, run, thirdCover(-side * THIRD_RAIL_M), { closed: true, caps: true, offset });
        b.ribbon('railHead', M, run, contactRail(-side * THIRD_RAIL_M), { closed: true, caps: true, offset });
      }
    }
    if (X.from < to && X.to > from) addCrossoverRails(b, crossing, Math.max(from, X.from), Math.min(to, X.to), tracks);
    return b.build(mats, ['railHead', 'cable', 'lamp', 'tunnelLamp', 'lining', 'deck', 'bed']);
  }

  interface Chunk {
    from: number;
    to: number;
    far: THREE.Group;
    near: THREE.Group | null;
  }
  const chunks: Chunk[] = [];
  for (let c = startC; c < line.endC - 1; ) {
    const to = Math.min(line.endC, (Math.floor(c / CHUNK_M) + 1) * CHUNK_M);
    const far = buildFar(c, to);
    chunks.push({ from: c, to, far, near: null });
    group.add(far);
    c = to;
  }

  // --- The end of the tunnel: a wall, and buffer stops ---------------------------------------------------------
  {
    const b = new GeoBatch();
    b.box('kerb', 2 * WALL_M + 1, CROWN_M + 1.6, 0.4, frameAt(M, line.endC - 0.3, 0, CROWN_M / 2 - 0.2));
    for (const r of [-half, half]) {
      const m = frameAt(M, line.endC - 4, r, 0);
      b.box('buffer', 2.3, 0.45, 0.35, m.clone().multiply(at(0, 0.95, 0)));
      for (const x of [-0.75, 0.75]) {
        b.box('clip', 0.2, 1.1, 0.25, m.clone().multiply(at(x, 0.45, -0.1)));
        b.box('clip', 0.16, 1.7, 0.16, m.clone().multiply(at(x, 0.45, -0.75, 0.95)));
      }
      b.box('tunnelLamp', 0.22, 0.22, 0.08, m.clone().multiply(at(0, 1.35, 0.2)));
    }
    group.add(b.build(mats, ['tunnelLamp']));
  }

  // --- Plain ground-level surroundings: the highway, and the way down to the underground stations ---------------
  const ground: THREE.Group[] = [];
  {
    const ROAD_HALF = CARRIAGEWAY_HALF;
    const OUT = 1.2 + ROAD_HALF;
    const on = HIGHWAY_ON.map(([x, z]) => ({ x, z }));
    const lens = [0];
    for (let i = 1; i < on.length; i++) lens.push(lens[i - 1] + Math.hypot(on[i].x - on[i - 1].x, on[i].z - on[i - 1].z));
    const north: PathLike = {
      sampleAt: (d) => {
        let i = 0;
        while (i < on.length - 2 && lens[i + 1] < d) i++;
        const [a, b] = [on[i], on[i + 1]];
        const len = lens[i + 1] - lens[i];
        const t = (d - lens[i]) / len;
        // Square to the bend at the corners, so that the edges stay unbroken
        const dir = (k: number): [number, number] => {
          const [p, q] = [on[Math.max(0, k - 1)], on[Math.min(on.length - 1, k + 1)]];
          const l = Math.hypot(q.x - p.x, q.z - p.z);
          return [(q.x - p.x) / l, (q.z - p.z) / l];
        };
        const [u, v] = [dir(i), dir(i + 1)];
        const [tx, tz] = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
        return { x: a.x + (b.x - a.x) * t, y: 0, z: a.z + (b.z - a.z) * t, rx: -tz, rz: tx };
      },
    };
    const lay = (path: PathLike, run: number[]): void => {
      const b = new GeoBatch();
      for (const side of [1, -1]) {
        b.ribbon('asphalt', path, run, [[side * OUT - ROAD_HALF, 0.1], [side * OUT + ROAD_HALF, 0.1]], { uv: [1 / (2 * ROAD_HALF), 1 / 12] });
        b.ribbon('verge', path, run, side === 1 ? [[OUT + ROAD_HALF, 0.06], [OUT + ROAD_HALF + 5, 0.02]] : [[-OUT - ROAD_HALF - 5, 0.02], [-OUT - ROAD_HALF, 0.06]]);
      }
      b.ribbon('kerb', path, run, [[-1.2, 0.28], [1.2, 0.28], [1.2, 0], [-1.2, 0]], { closed: true });
      const g = b.build(mats, ['asphalt', 'verge', 'kerb']);
      ground.push(g);
      group.add(g);
    };
    const leavesC = leavesHighwayC(line);
    for (let c = PLAIN_ROAD_FROM_C; c < leavesC; c += 500) lay(G, steps(c, Math.min(leavesC, c + 500), 20));
    lay(north, lens);
  }

  // --- Fastenings follow the viewpoint ------------------------------------------------------------------------------
  const clipGeo = clipGeometry();
  const bracketGeo = bracketGeometry();
  const clips = new THREE.InstancedMesh(clipGeo, track.clip, Math.ceil((DETAIL_M * 2) / CLIP_SPACING_M) * 4 + 8);
  const brackets = new THREE.InstancedMesh(bracketGeo, track.third, Math.ceil((DETAIL_M * 2) / BRACKET_SPACING_M) * 2 + 4);
  for (const m of [clips, brackets]) {
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
  }
  let clipsAt = -1e9;
  function placeFastenings(c0: number): void {
    if (Math.abs(c0 - clipsAt) < 25) return;
    clipsAt = c0;
    const [lo, hi] = [Math.max(startC, c0 - DETAIL_M), Math.min(line.endC - 2, c0 + DETAIL_M)];
    let n = 0;
    let k = 0;
    for (let c = Math.ceil(lo / CLIP_SPACING_M) * CLIP_SPACING_M; c < hi; c += CLIP_SPACING_M) {
      const m = frameAt(M, c, 0, -0.098);
      for (const t of [-half, half]) {
        for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
          if (c > X.from && c < X.to) {
            const p = line.pointAt(c, t + r);
            if (nearAnyRail(crossingRails, p.x, p.z)) continue;
          }
          if (n < clips.instanceMatrix.count) clips.setMatrixAt(n++, m.clone().multiply(at(t + r, 0, 0)));
        }
      }
    }
    for (let c = Math.ceil(lo / BRACKET_SPACING_M) * BRACKET_SPACING_M; c < hi; c += BRACKET_SPACING_M) {
      if (c > X.from - 2 && c < X.to + 2) continue;
      for (const side of [1, -1]) if (k < brackets.instanceMatrix.count) brackets.setMatrixAt(k++, frameAt(M, c, side * (half - THIRD_RAIL_M - 0.12), -0.02));
    }
    clips.count = n;
    brackets.count = k;
    clips.instanceMatrix.needsUpdate = brackets.instanceMatrix.needsUpdate = true;
  }

  // --- Stations and signs --------------------------------------------------------------------------------------------
  const spline = line.axis.spline;
  const stations = buildStations(spline, stops, {
    ends: { up: stops[stops.length - 1], down: line.axis.stations[0] },
    lamps,
    underground: line.isUnderground,
    surfaceHalls: (code) => hallsOf(line, code),
    luggageStations: new Set(['ARLY', 'AIRP']),
  });
  group.add(stations.group);
  // With Aluva, whose platform had no signal towards the north
  const signs = buildLineSigns(spline, line.axis.stations, track.galv, {
    boardMount: (s) => (onViaduct(line.axis.cAt(s)) ? ON_WALL : IN_TUNNEL), boardsFrom: line.axis.sAt(startC), turnback: true,
  });
  group.add(signs.group);

  // What lies about on the deck. Walkways only where there are edge walls: the tunnel has one of its own
  const signalC = line.axis.stations.flatMap((st) => [starterSignalS(st, false), starterSignalS(st, true)].map(line.axis.cAt));
  const kit = buildTrackKit({
    line: tracks[0],
    from: startC,
    to: line.endC - 5,
    centre: () => -half,
    opposite: () => -line.trackCentreM,
    wallAt: (_, c) => c > startC && onViaduct(c) && !zoneAt(c),
    leaving: () => false,
    bare: () => false,
    platforms: zones,
    points: [{ from: X.from, to: X.to, path: crossing }],
    signals: signalC,
    joints: piers.map((p) => p.c),
    third: (side, c) => (c > X.from - 2.5 && c < X.to + 2.5 ? null : side === 1 ? -THIRD_RAIL_M : THIRD_RAIL_M - line.trackCentreM),
    materials: { slab: track.slab, paint: track.paint, railWeb: track.railWeb, railHead: track.railHead },
  });
  group.add(kit.group);

  function update(c0: number, budget = 1): void {
    placeFastenings(c0);
    kit.update(c0, budget > 1);
    let left = budget;
    const ordered = chunks.map((k) => ({ k, d: Math.max(0, k.from - c0, c0 - k.to) })).sort((p, q) => p.d - q.d);
    for (const { k, d } of ordered) {
      if (d < NEAR_M && !k.near && left > 0) {
        k.near = buildNear(k.from, k.to);
        group.add(k.near);
        left--;
      } else if (k.near && d > NEAR_M + 200) {
        group.remove(k.near);
        disposeGroup(k.near);
        k.near = null;
      }
      k.far.visible = !k.near && d < FAR_M;
    }
  }

  let weather: WeatherMode = 'day';
  let underground = false;
  function setUnderground(on: boolean): void {
    if (on === underground) return;
    underground = on;
    stations.setWeather(on ? 'night' : weather, rainOf(weather));
  }

  function setWeather(mode: WeatherMode): void {
    weather = mode;
    stations.setWeather(underground ? 'night' : mode, rainOf(mode));
    const wet = isRain(mode);
    own.asphalt.roughness = wet ? 0.35 : 0.9;
  }

  function dispose(): void {
    for (const k of chunks) {
      disposeGroup(k.far);
      if (k.near) disposeGroup(k.near);
    }
    ground.forEach(disposeGroup);
    [head, column, columnFar, portal, bulkhead, clipGeo, bracketGeo, jetFanGeo].forEach((g) => g.dispose());
    [lining, glow, exitTex, asphalt].forEach((t) => t.dispose());
    Object.values(own).forEach((m) => m.dispose());
    clips.dispose();
    brackets.dispose();
    stations.dispose();
    signs.dispose();
    kit.dispose();
  }

  return { group, stations, signs, update, setWeather, setUnderground, setKit: kit.setOn, dispose };
}

/** How dark it is round a viewpoint: 0 in the open, 1 well inside the tunnel. */
export function darknessAt(line: AirportLine, c: number): number {
  return smooth01((c - line.mouthC + 6) / 70);
}
