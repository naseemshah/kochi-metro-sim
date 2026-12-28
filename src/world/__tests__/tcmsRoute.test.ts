// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { layoutTcmsRoute, type TcmsRouteStation } from '../tcmsRoute';

const stations = (count: number): TcmsRouteStation[] =>
  Array.from({ length: count }, (_, index) => ({
    code: `S${index}`,
    name: `Station ${index}`,
    s: index * 100,
    schedSec: index * 60,
  }));

describe('TCMS route layout', () => {
  it('marks scheduled stops and pass-through stations without dropping the itinerary', () => {
    const route = stations(5);
    const layout = layoutTcmsRoute(route, [route[0], route[4]], 150, 8);

    expect(layout.rows.map(({ station, action }) => [station.code, action])).toEqual([
      ['S0', 'STOP'],
      ['S1', 'PASS'],
      ['S2', 'PASS'],
      ['S3', 'PASS'],
      ['S4', 'STOP'],
    ]);
    expect(layout.trainPosition).toBe(1.5);
  });

  it('snaps a stopped train to its station node and auto-scrolls long routes around it', () => {
    const route = stations(25);
    const layout = layoutTcmsRoute(route, route, 1702, 0, 8);

    expect(layout.stoppedAtIndex).toBe(17);
    expect(layout.trainPosition).toBe(17);
    expect(layout.visibleCount).toBe(8);
    expect(layout.firstVisibleIndex).toBe(13);
    expect(layout.rows.slice(layout.firstVisibleIndex, layout.firstVisibleIndex + layout.visibleCount).map((row) => row.station.code))
      .toEqual(['S13', 'S14', 'S15', 'S16', 'S17', 'S18', 'S19', 'S20']);
  });

  it('keeps the window clamped near the ends and handles empty routes', () => {
    const route = stations(12);
    expect(layoutTcmsRoute(route, route, -100, 4, 8).firstVisibleIndex).toBe(0);
    expect(layoutTcmsRoute(route, route, 2000, 4, 8).firstVisibleIndex).toBe(4);
    expect(layoutTcmsRoute([], [], 0, 0)).toMatchObject({
      rows: [],
      firstVisibleIndex: 0,
      visibleCount: 0,
      stoppedAtIndex: null,
    });
  });
});
