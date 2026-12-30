// SPDX-License-Identifier: GPL-3.0-or-later
//
// Framing and label placing for the satellite map, kept apart from the canvas so they can be tested.

export interface MapPoint {
  x: number;
  z: number;
}

export interface MapBounds {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export interface MapView {
  centerX: number;
  centerZ: number;
  pxPerM: number;
}

export function boundsOf(points: readonly MapPoint[]): MapBounds {
  const b: MapBounds = { xMin: Infinity, xMax: -Infinity, zMin: Infinity, zMax: -Infinity };
  for (const { x, z } of points) {
    b.xMin = Math.min(b.xMin, x);
    b.xMax = Math.max(b.xMax, x);
    b.zMin = Math.min(b.zMin, z);
    b.zMax = Math.max(b.zMax, z);
  }
  return b;
}

/** The view with everything in `bounds` on the canvas and its middle in the middle. */
export function fitView(bounds: MapBounds, width: number, height: number, paddingPx: number): MapView {
  return {
    centerX: (bounds.xMin + bounds.xMax) / 2,
    centerZ: (bounds.zMin + bounds.zMax) / 2,
    pxPerM: Math.min(
      Math.max(1, width - paddingPx * 2) / Math.max(1, bounds.xMax - bounds.xMin),
      Math.max(1, height - paddingPx * 2) / Math.max(1, bounds.zMax - bounds.zMin)
    ),
  };
}

/**
 * Keeps a view within what the fitted view shows. Zoomed right out that is the fitted view itself, so the
 * lines are always back in the middle, and the empty country beyond them is never in the way.
 */
export function keepWithin(view: MapView, fit: MapView, width: number, height: number, maxPxPerM: number): MapView {
  const pxPerM = Math.max(fit.pxPerM, Math.min(Math.max(fit.pxPerM, maxPxPerM), view.pxPerM));
  const slackX = (width / 2) * (1 / fit.pxPerM - 1 / pxPerM);
  const slackZ = (height / 2) * (1 / fit.pxPerM - 1 / pxPerM);
  return {
    centerX: Math.max(fit.centerX - slackX, Math.min(fit.centerX + slackX, view.centerX)),
    centerZ: Math.max(fit.centerZ - slackZ, Math.min(fit.centerZ + slackZ, view.centerZ)),
    pxPerM,
  };
}

export interface LabelRequest {
  text: string;
  /** Middle of the station's dot, px. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Ends of lines and interchanges: named even where the name has to lie over a line. */
  major: boolean;
}

export interface PlacedLabel extends LabelRequest {
  left: number;
  top: number;
}

/** Puts each name beside its dot, clear of other names and of the lines. Names without room are left out. */
export function placeLabels(
  requests: readonly LabelRequest[],
  /** Points along the lines and at the dots, px. */
  avoid: ReadonlyArray<readonly [number, number]>,
  width: number,
  height: number
): PlacedLabel[] {
  const gap = 9;
  const placed: PlacedLabel[] = [];
  const ordered = [...requests.filter((r) => r.major), ...requests.filter((r) => !r.major)];
  for (const r of ordered) {
    if (r.x < 0 || r.x > width || r.y < 0 || r.y > height) continue;
    const middle = r.y - r.height / 2;
    const near = gap * 0.7;
    const spots: Array<[number, number]> = [
      [r.x + gap, middle],
      [r.x - gap - r.width, middle],
      [r.x + near, r.y - near - r.height],
      [r.x + near, r.y + near],
      [r.x - near - r.width, r.y - near - r.height],
      [r.x - near - r.width, r.y + near],
      [r.x - r.width / 2, r.y - gap - r.height],
      [r.x - r.width / 2, r.y + gap],
    ];
    let best: { left: number; top: number; hits: number } | null = null;
    for (const [left, top] of spots) {
      const right = left + r.width;
      const bottom = top + r.height;
      if (left < 2 || top < 2 || right > width - 2 || bottom > height - 2) continue;
      if (placed.some((p) => left < p.left + p.width + 4 && right + 4 > p.left && top < p.top + p.height + 1 && bottom + 1 > p.top)) continue;
      let hits = 0;
      for (const [x, y] of avoid) if (x > left - 3 && x < right + 3 && y > top - 2 && y < bottom + 2) hits += 1;
      if (!best || hits < best.hits) best = { left, top, hits };
      if (hits === 0) break;
    }
    if (best && (best.hits === 0 || r.major)) placed.push({ ...r, left: best.left, top: best.top });
  }
  return placed;
}
