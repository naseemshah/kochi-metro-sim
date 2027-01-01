// SPDX-License-Identifier: GPL-3.0-or-later
//
// Two-track viaduct and ramp from the main line down into Muttom yard, built from the same sections
// and materials as the main viaduct. Both tracks share one deck, so nothing stands between them.
import * as THREE from 'three';
import { GeoBatch, at, disposeGroup, frameAt, type PathLike, type Profile } from './geoKit';
import {
  BRACKET_SPACING_M,
  CABLE_UPS,
  CLIP_SPACING_M,
  DECK_BOTTOM,
  DECK_TOP,
  GIRDER_BOTTOM,
  HALF_GAUGE,
  HAMMERHEAD_H,
  HAMMERHEAD_W,
  HANDRAIL_UPS,
  PIER_SPACING_M,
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
import { addPierColumn, addPierPart } from './pierLook';
import { WALL_RUN_M } from './rainStains';
import { BED_TILE_M, buildTrackKit } from './trackKit';
import { addWallCables } from './wallCables';
import type { Line } from './yardGeometry';
import { TrackProximityIndex, emitMergedMetroTrack, nearAnyRail } from './trackMerge';

export interface SpurPlan {
  /** The driven track, on the main line's side of the deck, and the second track to its right. */
  drive: Line;
  south: Line;
  /** Northbound Blue Line track around the turnout, for clean rail/plinth merging. */
  mainNorth: Line;
  /** Distance along `drive` where `south` branches off. */
  branchStartD: number;
  /** Distance along each track to where it reaches the yard's own ground level. */
  driveFoot: number;
  southFoot: number;
  /** Stretch of the driven track on the washer's own slab. */
  slab: [number, number];
  /** Distance from the main deck's centre line. */
  deckLateral: (x: number, z: number) => number;
  /** Distance to the nearest other track: `line` 0 is the driven one, 1 the second. */
  trackDist: (x: number, z: number, line: number) => number;
  /** Is there room for a pier here, clear of the railway below? */
  pierClear: (x: number, z: number) => boolean;
}

export interface YardSpur {
  group: THREE.Group;
  /** The main viaduct's wall is left out between these two places: where the spur's own takes over, and where it starts again. */
  mainWallOpen: [{ x: number; z: number }, { x: number; z: number }];
  update: (eye: THREE.Vector3) => void;
  /** Whether the small things on the deck are drawn: walkways, cables, conduits. */
  setKit: (on: boolean) => void;
  dispose: () => void;
}

const STEP_M = 4;
/** Track centre to the inner face of the edge wall. */
const WALL_M = 2.24;
const MAIN_DECK_EDGE_M = 4.35;
const MAIN_WALL_INNER_M = 4.24;
const MAIN_WALL_OUTER_M = 4.62;
/**
 * The driven track is this far from the middle of the main deck where the spur's wall takes over from the
 * main one, and where that one starts again between the two tracks. In between it would stand within the
 * train's clearance (see cutViaductForTracks).
 */
export const WALL_TAKEOVER_M = 2.03;
export const WALL_RESTART_M = 6.72;
/** Below this rail height the ramp stands on solid walls instead of piers. */
const SOLID_BELOW_M = 4.5;
const ROAD_EDGE_M = 13.5;
/** The picture of the deck is this wide, with each track this far from its nearer edge. */
const BED_W_M = 8.48;
const BED_TRACK_M = 2.39;
/** Half the width of the strip in the middle of the picture that no rail has stained. */
const BED_FOLD_M = 0.5;
/** Only from this distance between the tracks on does each lie on its own half of that picture. */
const BED_APART_M = 3.2;
const DETAIL_M = 150;

/** Which of these points is nearest. */
function nearestD(pts: ReadonlyArray<{ x: number; z: number }>, x: number, z: number): number {
  let best = Infinity;
  let at = 0;
  pts.forEach((q, i) => {
    const d2 = (q.x - x) ** 2 + (q.z - z) ** 2;
    if (d2 < best) [best, at] = [d2, i];
  });
  return at;
}

export function buildYardSpur(plan: SpurPlan, mats: TrackMaterials): YardSpur {
  const { drive, south, driveFoot, southFoot, slab } = plan;
  const D: PathLike = { sampleAt: (d) => drive.at(d) };
  const S: PathLike = { sampleAt: (d) => south.at(d) };

  // How far the second track lies to the right of the first; 0 until it branches off
  const southPts = Array.from({ length: Math.ceil(south.lengthM * 2) }, (_, i) => south.at(i / 2));
  const gapTable = Array.from({ length: Math.ceil(driveFoot) + 2 }, (_, d) => {
    const p = drive.at(d);
    let best = Infinity;
    let k = 0;
    southPts.forEach((q, i) => {
      const d2 = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d2 < best) {
        best = d2;
        k = i;
      }
    });
    if (k === 0) return 0;
    return Math.max(0, (southPts[k].x - p.x) * p.rx + (southPts[k].z - p.z) * p.rz);
  });
  const gap = (d: number): number => {
    const i = Math.max(0, Math.min(gapTable.length - 2, Math.floor(d)));
    return gapTable[i] + (gapTable[i + 1] - gapTable[i]) * Math.min(1, Math.max(0, d - i));
  };
  const mainLat = (d: number): number => {
    const p = drive.at(d);
    return plan.deckLateral(p.x, p.z);
  };
  const wallStartD = (() => {
    for (let d = 0; d < driveFoot; d += 0.5) if (mainLat(d) + WALL_M - 0.44 > MAIN_DECK_EDGE_M) return d;
    return 0;
  })();
  // The right-hand wall takes over where the main viaduct's own wall stops, on the same line, then
  // eases out to full width. Any earlier it would stand on the main deck, among the tracks.
  const firstBeyond = (lat: number): number => {
    for (let d = 0; d < driveFoot; d += 0.25) if (mainLat(d) > lat) return d;
    return 0;
  };
  const wallFromD = firstBeyond(WALL_TAKEOVER_M);
  const wallR = (d: number): number => {
    const t = Math.max(0, Math.min(1, (d - wallStartD) / 20));
    return Math.max(gap(d) + WALL_M - 0.44 * (1 - t * t * (3 - 2 * t)), MAIN_WALL_INNER_M - mainLat(d));
  };
  /** The deck starts at the main deck's edge until it is clear of it. */
  const deckL = (d: number): number => -Math.min(WALL_M + 0.11, mainLat(d) - MAIN_DECK_EDGE_M);
  const deckR = (d: number): number => wallR(d) + 0.11;
  const railY = (d: number): number => drive.at(d).y;
  const onSlab = (d: number): boolean => d > slab[0] && d < slab[1];

  /** Splits a stretch into runs of sample points where `keep` holds. */
  const runs = (from: number, to: number, keep: (d: number) => boolean, cuts: number[] = [], step = STEP_M): number[][] => {
    const n = Math.max(1, Math.ceil((to - from) / step));
    const all = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
    all.push(...cuts.filter((c) => c > from && c < to).flatMap((c) => [c - 0.01, c + 0.01]));
    all.sort((a, b) => a - b);
    const out: number[][] = [];
    let run: number[] = [];
    for (const d of all) {
      if (keep(d)) run.push(d);
      else {
        if (run.length > 1) out.push(run);
        run = [];
      }
    }
    if (run.length > 1) out.push(run);
    return out;
  };

  const b = new GeoBatch();
  const moved = (f: (r: number) => Profile, off: (d: number) => number) => (d: number): Profile => f(off(d));
  const closed = { closed: true };
  const capped = { closed: true, caps: true };

  // ---------------------------------------------------------------- deck
  const solidFrom = (() => {
    for (let d = 0; d < driveFoot; d++) if (railY(d) < SOLID_BELOW_M) return d;
    return driveFoot;
  })();
  for (const run of runs(0, driveFoot, (d) => !onSlab(d) && deckR(d) - deckL(d) > 0.1, slab)) {
    b.ribbon('deck', D, run, (d) => [[deckL(d), DECK_TOP - 0.015], [deckR(d), DECK_TOP - 0.015], [deckR(d), DECK_BOTTOM], [deckL(d), DECK_BOTTOM]], capped);
  }
  // Its stained top, as on the main line: the picture follows the tracks, which move apart
  const bedL = (d: number): number => Math.max(deckL(d), -WALL_M);
  const bedUv: [number, number] = [1 / BED_W_M, 1 / BED_TILE_M];
  const apart = (d: number): boolean => gap(d) >= BED_APART_M;
  const onDeck = (d: number): boolean => !onSlab(d) && deckR(d) - deckL(d) > 0.1;
  const apartD = Array.from({ length: Math.floor(driveFoot) }, (_, d) => d).find(apart) ?? driveFoot;
  for (const run of runs(0, apartD, onDeck, slab)) {
    b.ribbon('bed', D, run, (d) => [[bedL(d), DECK_TOP], [wallR(d), DECK_TOP]], { uv: bedUv, u0: (d) => (BED_TRACK_M + bedL(d)) / BED_W_M });
  }
  // Past this far from a track the picture would show the other one, its dirt and its puddles, where none is
  const midway = (d: number): number => Math.min(BED_W_M / 2 - BED_TRACK_M, gap(d) / 2);
  for (const run of runs(apartD, driveFoot, onDeck, slab)) {
    b.ribbon('bed', D, run, (d) => [[bedL(d), DECK_TOP], [midway(d), DECK_TOP]], { uv: bedUv, u0: (d) => (BED_TRACK_M + bedL(d)) / BED_W_M });
    b.ribbon('bed', D, run, (d) => [[gap(d) - midway(d), DECK_TOP], [wallR(d), DECK_TOP]], { uv: bedUv, u0: (d) => 1 - (BED_TRACK_M + midway(d)) / BED_W_M });
    // The wide gap gets the plain strip from the middle of the picture, folded to and fro so that no seam shows
    const widest = Math.max(...run.map((d) => gap(d) - 2 * midway(d)));
    for (let k = 0; k * BED_FOLD_M < widest; k++) {
      const at = (i: number) => (d: number): number => Math.min(midway(d) + i * BED_FOLD_M, gap(d) - midway(d));
      const [from, to] = [at(k), at(k + 1)];
      b.ribbon('bed', D, run, (d) => [[from(d), DECK_TOP], [to(d), DECK_TOP]], {
        uv: [(k % 2 ? -1 : 1) / BED_W_M, 1 / BED_TILE_M], u0: 0.5 + (k % 2 ? BED_FOLD_M / BED_W_M : 0),
      });
    }
  }

  // ---------------------------------------------------------------- edge walls, handrails, cables
  const leftClear = (d: number): boolean => mainLat(d) - WALL_M > MAIN_WALL_OUTER_M;
  for (const side of [1, -1] as const) {
    const inner = (d: number): number => (side === 1 ? wallR(d) : WALL_M);
    const keep = (d: number): boolean => !onSlab(d) && (side === 1 || leftClear(d));
    const wall = (lat: (i: number) => number, f: (r: number) => Profile) => moved(f, (d) => side * lat(inner(d)));
    for (const run of runs(side === 1 ? wallFromD : 0, driveFoot, keep, slab)) {
      b.ribbon('concrete', D, run, (d) => parapetAt(inner(d), side), { ...capped, rainRunM: WALL_RUN_M });
      for (const u of HANDRAIL_UPS) b.ribbon('galv', D, run, wall((i) => i + 0.13, (r) => tube(r, u, 0.045)), capped);
      addWallCables(b, { path: D, steps: run, side, wall: inner, ups: CABLE_UPS, ends: [side === -1 || run[0] > wallFromD, true] });
      const [d0, d1] = [run[0], run[run.length - 1]];
      for (let d = Math.ceil(d0 / 2) * 2; d < d1; d += 2) b.box('galv', 0.05, 0.86, 0.05, frameAt(D, d, side * (inner(d) + 0.13), 1.45));
      for (let d = Math.ceil(d0 / 25) * 25; d < d1; d += 25) b.box('lamp', 0.1, 0.07, 0.3, frameAt(D, d, side * (inner(d) - 0.06), 0.88));
    }
    // Solid sides under the lower part of the ramp
    for (const run of runs(solidFrom, driveFoot, (d) => !onSlab(d), slab)) {
      b.ribbon('concrete', D, run, (d) => {
        const r = side * (inner(d) + 0.36);
        const down: Profile = [[r, -0.8], [r, -railY(d)]];
        return side === 1 ? down : [down[1], down[0]];
      }, { rainRunM: WALL_RUN_M });
    }
  }
  // Abutment where the piers end and the solid ramp begins
  {
    const l = -WALL_M - 0.36;
    const r = wallR(solidFrom) + 0.36;
    const h = railY(solidFrom) + DECK_BOTTOM;
    b.box('concrete', r - l, h, 0.8, frameAt(D, solidFrom, (l + r) / 2, h / 2 - railY(solidFrom)));
  }

  // ---------------------------------------------------------------- girders and piers
  const girderSpan = (d: number): [number, number] => [deckL(d) + 0.5, deckR(d) - 0.5];
  for (const run of runs(0, solidFrom, (d) => leftClear(d) && deckR(d) - deckL(d) > 4.2)) {
    for (let k = 0; k < 4; k++) {
      b.ribbon('concrete', D, run, moved(iGirder, (d) => {
        const [l, r] = girderSpan(d);
        return l + ((r - l) * k) / 3;
      }), closed);
    }
  }
  const head = hammerheadGeometry();
  const column = columnGeometry();
  const pierD: number[] = [];
  for (let d = Math.max(38, Math.ceil(wallStartD + 20)); d < solidFrom - 8; ) {
    const mid = gap(d) / 2;
    const width = gap(d) + 4.4;
    const p = drive.at(d);
    const lat = plan.deckLateral(p.x + p.rx * mid, p.z + p.rz * mid);
    // Beside the main viaduct the column stands past the road and its crosshead reaches back
    const push = Math.max(0, ROAD_EDGE_M - lat);
    const off = mid + push;
    if (!plan.pierClear(p.x + p.rx * off, p.z + p.rz * off)) {
      d += 1;
      continue;
    }
    pierD.push(d);
    const part = (draw: () => void): void => addPierPart(b, p.y + GIRDER_BOTTOM, 0, draw);
    if (push > 0.5) {
      const l = mid - width / 2;
      const r = Math.max(mid + width / 2, off + 1.3);
      part(() => b.box('pier', r - l, 1.5, 2.1, frameAt(D, d, (l + r) / 2, GIRDER_BOTTOM - 0.75)));
    } else {
      const fit = new THREE.Matrix4().makeScale(width / HAMMERHEAD_W, 1, 1);
      part(() => b.add('pier', head, frameAt(D, d, off, GIRDER_BOTTOM).multiply(fit)));
    }
    const ground = frameAt(D, d, off, -p.y);
    const h = p.y + GIRDER_BOTTOM - (push > 0.5 ? 1.4 : HAMMERHEAD_H);
    addPierColumn(b, column, ground, h);
    part(() => b.box('pier', 3.4, 0.5, 3.4, ground.clone().multiply(at(0, 0.25, 0))));
    d += PIER_SPACING_M;
  }
  for (const g of [head, column]) g.dispose();

  // ---------------------------------------------------------------- track
  for (const run of runs(0, driveFoot, (d) => gap(d) > 3.9 && !onSlab(d), slab)) {
    b.ribbon('plinth', D, run, moved(troughAt, (d) => gap(d) / 2), capped);
  }
  const mainRef = new TrackProximityIndex(10);
  mainRef.addSampled(0, (d) => plan.mainNorth.at(d), 0, plan.mainNorth.lengthM, 1);
  const spurRef = new TrackProximityIndex(10);
  spurRef.addSampled(0, (d) => plan.mainNorth.at(d), 0, plan.mainNorth.lengthM, 1);
  spurRef.addSampled(1, (d) => drive.at(d), 0, Math.min(driveFoot, 160), 1);

  /** Where the driven track (0) and the second one (1) have a third rail. */
  const thirdOn = [(_: number): boolean => false, (_: number): boolean => false];
  const clipAt: THREE.Matrix4[] = [];
  const bracketAt: THREE.Matrix4[] = [];
  ([[D, driveFoot, mainRef, 110], [S, southFoot, spurRef, 90]] as const).forEach(([path, foot, ref, mergeM], line) => {
    const splitD = Math.min(foot, mergeM);
    const mergeSteps = Array.from({ length: Math.max(1, Math.ceil(splitD)) + 1 }, (_, i) => (splitD * i) / Math.max(1, Math.ceil(splitD)));
    emitMergedMetroTrack(b, path, mergeSteps, ref);
    if (foot > splitD + 0.1) {
      const steps = runs(splitD, foot, () => true)[0];
      for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
        b.ribbon('plinth', path, steps, plinthAt(r), closed);
        b.ribbon('railWeb', path, steps, railWeb(r), closed);
        b.ribbon('railHead', path, steps, railTop(r));
      }
    }
    for (let d = 0.3; d < foot; d += CLIP_SPACING_M) {
      const p = path.sampleAt(d);
      for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
        if (d < splitD && nearAnyRail(ref, p.x + p.rx * r, p.z + p.rz * r, HALF_GAUGE, 0.44)) continue;
        clipAt.push(frameAt(path, d, r, -0.098));
      }
    }
    const open = (d: number): boolean => {
      if (line === 0 && (d < plan.branchStartD + 8 || gap(d) <= 3.1)) return false;
      if (line === 1 && d < 48) return false;
      const p = path.sampleAt(d);
      return plan.trackDist(p.x + p.rx * THIRD_RAIL_M, p.z + p.rz * THIRD_RAIL_M, line) > 1.9;
    };
    thirdOn[line] = open;
    for (const run of runs(0, foot, open)) {
      b.ribbon('third', path, run, thirdCover(THIRD_RAIL_M), closed);
      b.ribbon('railHead', path, run, contactRail(THIRD_RAIL_M), closed);
      for (let d = run[0]; d < run[run.length - 1]; d += BRACKET_SPACING_M) bracketAt.push(frameAt(path, d, THIRD_RAIL_M + 0.12, -0.02));
    }
  });

  const group = new THREE.Group();
  group.name = 'yard-spur';
  const body = b.build({ ...mats }, ['railHead', 'cable', 'lamp', 'deck', 'bed']);
  group.add(body);

  // Fastenings and brackets only matter close up, so they follow the viewpoint
  const near = ([[clipGeometry(), mats.clip, clipAt], [bracketGeometry(), mats.third, bracketAt]] as const).map(([g, m, all]) => {
    const mesh = new THREE.InstancedMesh(g, m, all.length);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    return { mesh, all };
  });

  // What lies about on the deck. It is laid against the driven track's own direction, so that this one has
  // the other to its left, as everywhere else
  const E: PathLike = {
    sampleAt: (s) => {
      const p = drive.at(driveFoot - s);
      return { x: p.x, y: p.y, z: p.z, rx: -p.rx, rz: -p.rz };
    },
  };
  const southD = (d: number): number => {
    const p = drive.at(d);
    return nearestD(southPts, p.x, p.z) / 2;
  };
  const firstD = (from: number, ok: (d: number) => boolean): number => {
    for (let d = from; d < driveFoot; d += 0.5) if (ok(d)) return d;
    return driveFoot;
  };
  /** Clear of the main line's own rails; and the two tracks clear of each other. */
  const kitFromD = firstD(0, (d) => mainLat(d) > 3.6);
  const splitD = firstD(Math.max(0, plan.branchStartD - 4), (d) => gap(d) > 1.7);
  const entangled = (d: number): boolean => d > plan.branchStartD - 4 && d < splitD;
  // Each wall has a walkway once it stands at its full distance from the track
  const walkR = Math.max(wallStartD + 20, splitD);
  const kit = buildTrackKit({
    line: E,
    from: 0,
    to: driveFoot - kitFromD,
    centre: (s) => -gap(driveFoot - s) / 2,
    opposite: (s) => -gap(driveFoot - s),
    wall: (side, s) => (side === 1 ? WALL_M : wallR(driveFoot - s) - gap(driveFoot - s)) + gap(driveFoot - s) / 2,
    wallAt: (side, s) => {
      const d = driveFoot - s;
      return d < driveFoot - 0.5 && !onSlab(d) && (side === 1 ? leftClear(d) : d > walkR);
    },
    leaving: (side, s) => entangled(driveFoot - s) || (side === -1 && driveFoot - s < splitD),
    bare: (s) => onSlab(driveFoot - s),
    platforms: [],
    points: [],
    signals: [],
    joints: pierD.map((d) => driveFoot - d),
    third: (side, s) => {
      const d = driveFoot - s;
      if (side === 1) return thirdOn[0](d) ? -THIRD_RAIL_M : null;
      return thirdOn[1](southD(d)) ? -gap(d) - THIRD_RAIL_M : null;
    },
    materials: { slab: mats.slab, paint: mats.paint, railWeb: mats.railWeb, railHead: mats.railHead },
  });
  group.add(kit.group);

  const last = new THREE.Vector3(Infinity, 0, 0);
  const pos = new THREE.Vector3();
  const drivePts = Array.from({ length: Math.ceil(driveFoot / 10) + 1 }, (_, i) => drive.at(Math.min(driveFoot, i * 10)));
  /** Distance along `E` of the place nearest to the eye, or far off it. */
  const placeOf = (eye: THREE.Vector3): number => {
    const i = nearestD(drivePts, eye.x, eye.z);
    const away = Math.hypot(drivePts[i].x - eye.x, drivePts[i].z - eye.z);
    return driveFoot - Math.min(driveFoot, i * 10) + (away > 60 ? (i === 0 ? away : -away) : 0);
  };
  function update(eye: THREE.Vector3): void {
    kit.update(placeOf(eye));
    if (last.distanceTo(eye) < 20) return;
    last.copy(eye);
    for (const { mesh, all } of near) {
      let n = 0;
      for (const m of all) if (pos.setFromMatrixPosition(m).distanceTo(eye) < DETAIL_M) mesh.setMatrixAt(n++, m);
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function dispose(): void {
    disposeGroup(body);
    kit.dispose();
    for (const { mesh } of near) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }

  // The two walls meet at a slight angle, so the place is that of the wall and not of the track beside it
  const joint = D.sampleAt(wallFromD);
  const mainWallOpen: YardSpur['mainWallOpen'] = [
    { x: joint.x + joint.rx * wallR(wallFromD), z: joint.z + joint.rz * wallR(wallFromD) },
    D.sampleAt(firstBeyond(WALL_RESTART_M)),
  ];

  return { group, mainWallOpen, update, setKit: kit.setOn, dispose };
}
