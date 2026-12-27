// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Fast "is there something built here?" lookup for scattering objects on the ground.
 *
 * Polygons (buildings, water), polylines with a width (roads, railways, the arterial below the
 * viaduct) and circles (landmarks, piers) go into one uniform grid. `isBlocked(x, z, margin)`
 * then answers whether any of them lies within `margin` metres of a point.
 * No Three.js or DOM dependency, so it also runs in tests and build scripts.
 */
import { platformEnds } from '../sim/berth';
import type { TrackSpline } from '../sim/spline';

export interface FootprintIndex {
  /** Closed polygon as [x0, z0, x1, z1, ...]; `pad` grows it outwards by that many metres. */
  addPolygon(flat: ArrayLike<number>, pad?: number): void;
  /** Open polyline as [x0, z0, x1, z1, ...], blocked to `halfWidth` metres on both sides. */
  addPolyline(flat: ArrayLike<number>, halfWidth: number): void;
  addCircle(x: number, z: number, r: number): void;
  /** Strip that follows the track between two chainages, centred `centreOffset` m to its right. */
  addTrackStrip(spline: TrackSpline, from: number, to: number, centreOffset: number, halfWidth: number): void;
  isBlocked(x: number, z: number, margin: number): boolean;
}

interface Cell {
  /** Offsets into `segs`: ax, az, bx, bz, halfWidth. */
  segs: number[];
  polys: number[];
}

const SEG_STRIDE = 5;
const KEY_BIAS = 32768;

export function createFootprintIndex(cellSizeM = 16): FootprintIndex {
  const cells = new Map<number, Cell>();
  const segs: number[] = [];
  const polys: Float64Array[] = [];
  const inv = 1 / cellSizeM;

  const keyOf = (ix: number, iz: number): number => (ix + KEY_BIAS) * 65536 + (iz + KEY_BIAS);
  const cellAt = (ix: number, iz: number): Cell => {
    const k = keyOf(ix, iz);
    let c = cells.get(k);
    if (!c) {
      c = { segs: [], polys: [] };
      cells.set(k, c);
    }
    return c;
  };

  function addSegment(ax: number, az: number, bx: number, bz: number, hw: number): void {
    // Split long diagonals so that their bounding boxes do not fill the grid.
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (cellSizeM * 2)));
    for (let p = 0; p < parts; p++) {
      const x0 = ax + ((bx - ax) * p) / parts;
      const z0 = az + ((bz - az) * p) / parts;
      const x1 = ax + ((bx - ax) * (p + 1)) / parts;
      const z1 = az + ((bz - az) * (p + 1)) / parts;
      const id = segs.length;
      segs.push(x0, z0, x1, z1, hw);
      const i1 = Math.floor((Math.max(x0, x1) + hw) * inv);
      const k1 = Math.floor((Math.max(z0, z1) + hw) * inv);
      for (let ix = Math.floor((Math.min(x0, x1) - hw) * inv); ix <= i1; ix++) {
        for (let iz = Math.floor((Math.min(z0, z1) - hw) * inv); iz <= k1; iz++) cellAt(ix, iz).segs.push(id);
      }
    }
  }

  function addPolyline(flat: ArrayLike<number>, halfWidth: number): void {
    for (let i = 0; i + 3 < flat.length; i += 2) {
      addSegment(flat[i], flat[i + 1], flat[i + 2], flat[i + 3], halfWidth);
    }
  }

  function addPolygon(flat: ArrayLike<number>, pad = 0): void {
    const n = flat.length >> 1;
    if (n < 3) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x = flat[i * 2];
      const z = flat[i * 2 + 1];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      addSegment(x, z, flat[j * 2], flat[j * 2 + 1], pad);
    }
    const id = polys.length;
    polys.push(Float64Array.from(flat));
    for (let ix = Math.floor(minX * inv); ix <= Math.floor(maxX * inv); ix++) {
      for (let iz = Math.floor(minZ * inv); iz <= Math.floor(maxZ * inv); iz++) cellAt(ix, iz).polys.push(id);
    }
  }

  function addTrackStrip(
    spline: TrackSpline,
    from: number,
    to: number,
    centreOffset: number,
    halfWidth: number
  ): void {
    const steps = Math.max(1, Math.ceil((to - from) / 10));
    const line: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const p = spline.sampleAt(from + ((to - from) * i) / steps);
      line.push(p.x + p.rx * centreOffset, p.z + p.rz * centreOffset);
    }
    addPolyline(line, halfWidth);
  }

  function insidePolygon(p: Float64Array, x: number, z: number): boolean {
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const zi = p[i + 1];
      const zj = p[j + 1];
      if (zi > z !== zj > z && x < ((p[j] - p[i]) * (z - zi)) / (zj - zi) + p[i]) inside = !inside;
    }
    return inside;
  }

  function isBlocked(x: number, z: number, margin: number): boolean {
    const home = cells.get(keyOf(Math.floor(x * inv), Math.floor(z * inv)));
    if (home) {
      for (let i = 0; i < home.polys.length; i++) if (insidePolygon(polys[home.polys[i]], x, z)) return true;
    }
    const ix1 = Math.floor((x + margin) * inv);
    const iz1 = Math.floor((z + margin) * inv);
    for (let ix = Math.floor((x - margin) * inv); ix <= ix1; ix++) {
      for (let iz = Math.floor((z - margin) * inv); iz <= iz1; iz++) {
        const list = cells.get(keyOf(ix, iz))?.segs;
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          const ax = segs[o];
          const az = segs[o + 1];
          const dx = segs[o + 2] - ax;
          const dz = segs[o + 3] - az;
          const reach = segs[o + SEG_STRIDE - 1] + margin;
          const len2 = dx * dx + dz * dz;
          let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = x - ax - dx * t;
          const ez = z - az - dz * t;
          if (ex * ex + ez * ez <= reach * reach) return true;
        }
      }
    }
    return false;
  }

  return {
    addPolygon,
    addPolyline,
    addCircle: (x, z, r) => addSegment(x, z, x, z, r),
    addTrackStrip,
    isBlocked,
  };
}

export interface CorridorFootprintSources {
  /** Parsed `osm_corridor.json`. */
  osm?: {
    buildings: ReadonlyArray<readonly [number, number, number, number[]]>;
    roads: ReadonlyArray<readonly [number, number, number, number[]]>;
    waters: ReadonlyArray<readonly [number, number[]]>;
  } | null;
  /** The `buildings` array of `ms_buildings.json`. */
  msBuildings?: ReadonlyArray<readonly [number, number, number, number, number[]]> | null;
  spline?: TrackSpline;
  /** The road drawn under the viaduct: centre offset to the right of the track, and half width. */
  arterial?: { centreOffset: number; halfWidth: number };
  /** Station chainages; each blocks a strip along the track. */
  stations?: ReadonlyArray<{ s: number }>;
  stationHalfLengthM?: number;
  stationHalfWidthM?: number;
  /** Landmarks, depot sheds and the like. */
  circles?: ReadonlyArray<{ x: number; z: number; r: number }>;
  /** Railway centre lines or other extra strips: [halfWidth, [x0, z0, ...]]. */
  strips?: ReadonlyArray<readonly [number, number[]]>;
}

/** Index of everything solid along the corridor, from the map data the game already ships. */
export function buildCorridorFootprints(src: CorridorFootprintSources): FootprintIndex {
  const index = createFootprintIndex();
  // Tiled roofs overhang their walls by about half a metre.
  for (const b of src.osm?.buildings ?? []) index.addPolygon(b[3], 0.5);
  for (const b of src.msBuildings ?? []) index.addPolygon(b[4], 0.5);
  for (const w of src.osm?.waters ?? []) index.addPolygon(w[1], 0.5);
  for (const r of src.osm?.roads ?? []) index.addPolyline(r[3], r[1] * 0.5);
  for (const c of src.circles ?? []) index.addCircle(c.x, c.z, c.r);
  for (const [halfWidth, line] of src.strips ?? []) index.addPolyline(line, halfWidth);
  if (src.spline) {
    const road = src.arterial ?? { centreOffset: -1.85, halfWidth: 12.6 };
    index.addTrackStrip(src.spline, Math.max(-130, src.spline.startM), src.spline.totalLengthM, road.centreOffset, road.halfWidth);
    const hl = src.stationHalfLengthM ?? 40;
    for (const st of src.stations ?? []) {
      const { from, to } = platformEnds(st);
      const mid = (from + to) / 2;
      index.addTrackStrip(src.spline, mid - hl, mid + hl, road.centreOffset, src.stationHalfWidthM ?? 18);
    }
  }
  return index;
}
