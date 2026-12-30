import { describe, expect, it } from 'vitest';
import { boundsOf, fitView, keepWithin, placeLabels, type LabelRequest } from '../satelliteMapView';

// About the reach of the three lines, m
const LINES = boundsOf([{ x: -7378, z: 15000 }, { x: 4660, z: -5400 }, { x: 0, z: -5789 }, { x: 270, z: 17789 }]);
const [W, H] = [640, 700];
const fit = fitView(LINES, W, H, 36);

describe('satellite map framing', () => {
  it('puts the lines in the middle, with room on every side', () => {
    const left = W / 2 + (LINES.xMin - fit.centerX) * fit.pxPerM;
    const right = W / 2 + (LINES.xMax - fit.centerX) * fit.pxPerM;
    const top = H / 2 + (LINES.zMin - fit.centerZ) * fit.pxPerM;
    const bottom = H / 2 + (LINES.zMax - fit.centerZ) * fit.pxPerM;
    expect(left).toBeCloseTo(W - right);
    expect(top).toBeCloseTo(H - bottom);
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(35.9);
  });

  it('comes back to the middle when zoomed right out', () => {
    const out = keepWithin({ centerX: 40000, centerZ: -9000, pxPerM: 0.001 }, fit, W, H, 0.1);
    expect(out.pxPerM).toBeCloseTo(fit.pxPerM);
    expect(out.centerX).toBeCloseTo(fit.centerX);
    expect(out.centerZ).toBeCloseTo(fit.centerZ);
  });

  it('reaches no further than the fitted view when zoomed in', () => {
    const v = keepWithin({ centerX: 40000, centerZ: 6000, pxPerM: 0.08 }, fit, W, H, 0.1);
    expect(v.pxPerM).toBe(0.08);
    expect(v.centerX + W / 2 / v.pxPerM).toBeCloseTo(fit.centerX + W / 2 / fit.pxPerM);
    expect(keepWithin({ ...v, pxPerM: 5 }, fit, W, H, 0.1).pxPerM).toBe(0.1);
  });
});

describe('satellite map zooming', () => {
  it('never leaves the framed area, whatever the zooming and dragging', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let v = fit;
    for (let i = 0; i < 5000; i += 1) {
      v = keepWithin({
        centerX: v.centerX + (random() - 0.5) * 60000,
        centerZ: v.centerZ + (random() - 0.5) * 60000,
        pxPerM: v.pxPerM * Math.exp((random() - 0.5) * 6),
      }, fit, W, H, 0.1);
      expect(v.pxPerM).toBeGreaterThanOrEqual(fit.pxPerM);
      expect(v.pxPerM).toBeLessThanOrEqual(0.1);
      expect(Math.abs(v.centerX - fit.centerX) + W / 2 / v.pxPerM).toBeLessThanOrEqual(W / 2 / fit.pxPerM + 1e-6);
      expect(Math.abs(v.centerZ - fit.centerZ) + H / 2 / v.pxPerM).toBeLessThanOrEqual(H / 2 / fit.pxPerM + 1e-6);
    }
  });
});

describe('satellite map names', () => {
  const name = (text: string, x: number, y: number, major = false): LabelRequest => ({ text, x, y, width: 80, height: 12, major });

  it('keeps names off each other and off the lines', () => {
    const line = Array.from({ length: 80 }, (_, i) => [300, i * 8] as const);
    const placed = placeLabels([name('A', 300, 100), name('B', 300, 106), name('C', 300, 112)], line, W, H);
    expect(placed.length).toBeGreaterThan(1);
    for (const [i, p] of placed.entries()) {
      expect(p.left > 300 || p.left + p.width < 300).toBe(true);
      for (const q of placed.slice(i + 1)) {
        expect(p.left + p.width <= q.left || q.left + q.width <= p.left || p.top + p.height <= q.top || q.top + q.height <= p.top).toBe(true);
      }
    }
  });

  it('turns a name inwards at the edge of the map', () => {
    const [p] = placeLabels([name('Airport', W - 10, 100)], [], W, H);
    expect(p.left + p.width).toBeLessThanOrEqual(W);
  });

  it('names the ends of lines first, even over a line', () => {
    const everywhere = Array.from({ length: 900 }, (_, i) => [260 + (i % 30) * 5, 60 + Math.floor(i / 30) * 4] as const);
    const placed = placeLabels([name('Small', 330, 110), name('End', 330, 112, true)], everywhere, W, H);
    expect(placed.map((p) => p.text)).toEqual(['End']);
  });
});
