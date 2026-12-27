// SPDX-License-Identifier: GPL-3.0-or-later

const CELL_M = 40;

/** Distance from a point to a polygon given as [x0, z0, x1, z1, …]; 0 inside it. */
export function distanceToPolygon(flat: ArrayLike<number>, x: number, z: number): number {
  const n = flat.length >> 1;
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flat[i * 2];
    const zi = flat[i * 2 + 1];
    const xj = flat[j * 2];
    const zj = flat[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    best = Math.min(best, distanceToSegment(xi, zi, xj, zj, x, z));
  }
  return inside ? 0 : best;
}

export function distanceToSegment(x0: number, z0: number, x1: number, z1: number, x: number, z: number): number {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - x0 - dx * t, z - z0 - dz * t);
}

/** Answers "is this spot clear?" for footprints and roads, looking only at what lies close by. */
export class GroundIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly items: { flat: ArrayLike<number>; half: number }[] = [];

  private key(cx: number, cz: number): number {
    return (cx + 8192) * 16384 + cz + 8192;
  }

  private insert(flat: ArrayLike<number>, half: number, x0: number, z0: number, x1: number, z1: number): void {
    const id = this.items.length;
    this.items.push({ flat, half });
    for (let cx = Math.floor(x0 / CELL_M); cx <= Math.floor(x1 / CELL_M); cx++) {
      for (let cz = Math.floor(z0 / CELL_M); cz <= Math.floor(z1 / CELL_M); cz++) {
        const k = this.key(cx, cz);
        const list = this.cells.get(k);
        if (list) list.push(id);
        else this.cells.set(k, [id]);
      }
    }
  }

  addPolygon(flat: ArrayLike<number>): void {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      x0 = Math.min(x0, flat[i]);
      x1 = Math.max(x1, flat[i]);
      z0 = Math.min(z0, flat[i + 1]);
      z1 = Math.max(z1, flat[i + 1]);
    }
    this.insert(flat, -1, x0, z0, x1, z1);
  }

  addRoad(flat: ArrayLike<number>, width: number): void {
    const h = width / 2;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const seg = [flat[i], flat[i + 1], flat[i + 2], flat[i + 3]];
      this.insert(
        seg,
        h,
        Math.min(seg[0], seg[2]) - h,
        Math.min(seg[1], seg[3]) - h,
        Math.max(seg[0], seg[2]) + h,
        Math.max(seg[1], seg[3]) + h
      );
    }
  }

  /** True when anything indexed lies within `margin` metres (up to one cell, 40 m). */
  isBlocked(x: number, z: number, margin: number): boolean {
    for (let cx = Math.floor((x - margin) / CELL_M); cx <= Math.floor((x + margin) / CELL_M); cx++) {
      for (let cz = Math.floor((z - margin) / CELL_M); cz <= Math.floor((z + margin) / CELL_M); cz++) {
        for (const id of this.cells.get(this.key(cx, cz)) ?? []) {
          const { flat, half } = this.items[id];
          const d =
            half < 0 ? distanceToPolygon(flat, x, z) : distanceToSegment(flat[0], flat[1], flat[2], flat[3], x, z) - half;
          if (d < margin) return true;
        }
      }
    }
    return false;
  }
}
