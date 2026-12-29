// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildAirportLine } from '../../sim/airportLine';
import { PINK_END_C, buildPinkLine } from '../../sim/pinkLine';
import { TrackSpline } from '../../sim/spline';
import { buildYardExit } from '../../sim/yardExit';
import { buildYardRoute } from '../../sim/yardRoute';
import type { StationData, TrackData } from '../../types';
import { DEAD_END_M } from '../aluva';
import { buildAirportWorld } from '../airportWorld';
import { PLATFORM_TOP_M, PLATFORM_WIDTH_M, platformEdgeAt, platformZone } from '../corridor';
import { buildMuttomDepot } from '../depot';
import type { MetroTrainKit } from '../metroTrain';
import { buildPinkViaduct } from '../pinkViaduct';
import { buildStations } from '../stations';
import { buildViaduct, type ViaductSystem } from '../viaduct';

const read = <T>(name: string): T => JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) as T;
const blue = new TrackSpline(read<TrackData>('track_blue_line.json'));
const stations = read<StationData[]>('stations.json');
const pink = buildPinkLine(blue, stations);
const pinkStations = pink.axis.stations.slice(1);
const air = buildAirportLine(blue, stations);
const yard = buildYardRoute(blue, stations);

/** Textures are painted on a canvas; none is needed to look at the shapes. */
function stubCanvas(): void {
  const ctx: unknown = new Proxy({}, {
    get: (_, key) => {
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'getImageData' || key === 'createImageData') {
        return (...a: number[]) => {
          const [w, h] = a.slice(-2);
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        };
      }
      return () => ({ addColorStop: () => undefined });
    },
    set: () => true,
  });
  const canvas = () => ({ width: 1, height: 1, style: {}, getContext: () => ctx, toDataURL: () => '' });
  vi.stubGlobal('document', { createElement: canvas, createElementNS: canvas });
}

/** Corners of a triangle of every cable or steel face within `r` metres of a point, seen from above. */
function* facesNear(groups: THREE.Object3D[], mat: THREE.Material, eye: THREE.Vector3, r: number): Generator<THREE.Vector3[]> {
  for (const g of groups) {
    const meshes: THREE.Mesh[] = [];
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o instanceof THREE.InstancedMesh) && (o as THREE.Mesh).material === mat) meshes.push(o as THREE.Mesh);
    });
    for (const { geometry } of meshes) {
      const p = geometry.attributes.position;
      const idx = geometry.getIndex()!;
      for (let i = 0; i < idx.count; i += 3) {
        const a = idx.getX(i);
        if (Math.hypot(p.getX(a) - eye.x, p.getZ(a) - eye.z) > r) continue;
        yield [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, idx.getX(i + k)));
      }
    }
  }
}

/** Where cables stop: the middles of closed loops of edges that have a face on one side only. */
function openEnds(groups: THREE.Object3D[], cable: THREE.Material, eye: THREE.Vector3, r: number): THREE.Vector3[] {
  const key = (v: THREE.Vector3): string => v.toArray().map((n) => Math.round(n * 200)).join(',');
  const edges = new Map<string, { n: number; a: THREE.Vector3; b: THREE.Vector3 }>();
  for (const t of facesNear(groups, cable, eye, r + 12)) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k], t[(k + 1) % 3]];
      const e = [key(a), key(b)].sort().join('|');
      const was = edges.get(e);
      if (was) was.n++;
      else edges.set(e, { n: 1, a, b });
    }
  }
  const loops: Array<Map<string, THREE.Vector3>> = [];
  for (const { n, a, b } of edges.values()) {
    if (n !== 1 || Math.hypot(a.x - eye.x, a.z - eye.z) > r) continue;
    const touching = loops.filter((l) => l.has(key(a)) || l.has(key(b)));
    const loop = new Map([...touching.flatMap((l) => [...l]), [key(a), a], [key(b), b]]);
    for (const l of touching) loops.splice(loops.indexOf(l), 1);
    loops.push(loop);
  }
  return loops.map((l) => [...l.values()].reduce((sum, v) => sum.add(v), new THREE.Vector3()).divideScalar(l.size));
}

/** Two cables this close, end to end, look like one. */
const JOINED_M = 0.05;

/** Ends of cables that are neither inside a steel box nor up against the end of another cable. */
function looseEnds(groups: THREE.Object3D[], mats: ViaductSystem['materials'], eye: THREE.Vector3, r: number): string[] {
  // Every group by itself: where two of them meet, each has its own end there
  const ends = groups.flatMap((g) => openEnds([g], mats.cable, eye, r));
  const steel = ends.map((): THREE.Vector3[][] => []);
  if (ends.length > 0) {
    for (const t of facesNear(groups, mats.galv, eye, r + 2)) {
      ends.forEach((e, k) => {
        if (t.every((v) => v.distanceTo(e) < 1)) steel[k].push(t);
      });
    }
  }
  const hit = new THREE.Vector3();
  /** Is there steel close by whichever way one looks? */
  const boxed = (e: THREE.Vector3, k: number): boolean =>
    [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].every((d) => {
      const ray = new THREE.Ray(e, new THREE.Vector3(...d));
      return steel[k].some(([a, b, c]) => ray.intersectTriangle(a, b, c, false, hit) && hit.distanceTo(e) < 0.7);
    });
  return ends
    .filter((e, k) => !boxed(e, k) && !ends.some((o, j) => j !== k && o.distanceTo(e) < JOINED_M))
    .map((e) => e.toArray().map((n) => n.toFixed(1)).join(' '));
}

describe('cables along the edge walls', () => {
  let viaduct: ViaductSystem;
  let pinkViaduct: ReturnType<typeof buildPinkViaduct>;
  let depot: ReturnType<typeof buildMuttomDepot>;

  beforeAll(() => {
    stubCanvas();
    viaduct = buildViaduct(blue, stations);
    pinkViaduct = buildPinkViaduct(pink, blue, pinkStations, viaduct.materials);
    const trains = { createParked: () => ({ group: new THREE.Group(), setWeather: () => undefined, dispose: () => undefined }) };
    depot = buildMuttomDepot(blue, yard, {
      railway: false, track: viaduct.materials, exit: buildYardExit(blue, stations, yard), trains: trains as unknown as MetroTrainKit,
    });
    viaduct.openWalls([depot.wallOpening, ...pinkViaduct.wallOpenings]);
    viaduct.onChunkBuilt(function* (piece, from, to) {
      yield* depot.openViaductSteps(piece, from, to);
      yield* pinkViaduct.openViaductSteps(piece, from, to);
    });
  }, 60000);

  const place = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);
  const onBlue = (s: number, r: number): string[] => {
    viaduct.update(s, 99);
    // The Pink Line's chainage grows against the Blue Line's while they run side by side
    pinkViaduct.update(pink.axis.cAt(0) + pink.axis.blueS(0) - s, 99);
    return looseEnds([viaduct.group, pinkViaduct.group, depot.group], viaduct.materials, place(blue.sampleAt(s)), r).map((e) => `${s}: ${e}`);
  };

  it('end in a box or carry on along the whole Blue Line', () => {
    const bad: string[] = [];
    // The very ends of the line have a wall across them
    for (let s = 60; s < blue.totalLengthM - 60; s += 200) bad.push(...onBlue(s, Math.min(130, s - 10, blue.totalLengthM - s - 10)));
    expect(bad).toEqual([]);
  }, 120000);

  it('carry on from the main wall to the other one at both junctions', () => {
    for (const o of [depot.wallOpening, ...pinkViaduct.wallOpenings]) {
      expect(o.to - o.from).toBeGreaterThan(40);
      expect(onBlue(Math.round(o.to), 60)).toEqual([]);
      expect(onBlue(Math.round(o.from), 60)).toEqual([]);
    }
  }, 60000);

  it('end in a box or carry on along the Pink Line', () => {
    const bad: string[] = [];
    for (let c = 300; c < PINK_END_C + 100; c += 200) {
      pinkViaduct.update(c, 99);
      const p = pink.axis.spline.sampleAt(pink.axis.sAt(Math.min(c, PINK_END_C - 1)));
      bad.push(...looseEnds([pinkViaduct.group], viaduct.materials, place(p), 130).map((e) => `${c}: ${e}`));
    }
    expect(bad).toEqual([]);
  }, 120000);

  it('end in a box or carry on along the Airport Line', () => {
    const world = buildAirportWorld(air, viaduct.materials, [], null);
    const bad: string[] = [];
    const from = air.joinC + DEAD_END_M + 5;
    for (let c = from + 100; c < air.endC + 100; c += 180) {
      world.update(c, 99);
      const at = Math.min(c, air.endC - 5);
      const p = { ...air.pointAt(at), y: air.railAt(at) };
      bad.push(...looseEnds([world.group], viaduct.materials, place(p), at < c ? 0 : Math.min(100, air.endC - at - 5)).map((e) => `${c}: ${e}`));
    }
    expect(bad).toEqual([]);
  }, 120000);
});

describe('the ends of a platform', () => {
  it('are closed from the deck up to its floor', () => {
    stubCanvas();
    const st = stations[1];
    const built = buildStations(blue, [st]);
    const zone = platformZone(st, blue);
    built.group.updateMatrixWorld(true);
    for (const [s, dir] of [[zone.from, 1], [zone.to, -1]]) {
      for (const d of [0.2, 0.7, 1.5, 3, PLATFORM_WIDTH_M]) {
        for (const up of [-0.3, 0.3, PLATFORM_TOP_M - 0.1]) {
          const p = blue.sampleOffset(s - dir * 2, platformEdgeAt(blue, s) + d);
          const ray = new THREE.Raycaster(new THREE.Vector3(p.x, p.y + up, p.z), new THREE.Vector3(p.pose.tx * dir, 0, p.pose.tz * dir), 0, 3);
          expect(ray.intersectObject(built.group, true).length, `${s} ${d} ${up}`).toBeGreaterThan(0);
        }
      }
    }
  }, 60000);
});
