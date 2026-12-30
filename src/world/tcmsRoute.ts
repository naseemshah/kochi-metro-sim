// SPDX-License-Identifier: GPL-3.0-or-later
export interface TcmsRouteStation {
  code: string;
  name: string;
  s: number;
  schedSec: number;
}

export interface TcmsRouteRow {
  station: TcmsRouteStation;
  index: number;
  action: 'STOP' | 'PASS';
}

export interface TcmsRouteLayout {
  rows: TcmsRouteRow[];
  firstVisibleIndex: number;
  visibleCount: number;
  trainPosition: number;
  stoppedAtIndex: number | null;
}

const STATION_SNAP_M = 20;
const STOPPED_SPEED_MS = 0.25;

/** Builds the full itinerary view, independently of which stations the trip actually stops at. */
export function layoutTcmsRoute(
  routeStations: readonly TcmsRouteStation[],
  stopStations: readonly TcmsRouteStation[],
  trainS: number,
  speedMs: number,
  maxVisibleRows = 8
): TcmsRouteLayout {
  const rows = routeStations.map((station, index) => ({
    station,
    index,
    action: stopStations.some((stop) => stop.code === station.code) ? ('STOP' as const) : ('PASS' as const),
  }));
  const visibleCount = Math.min(rows.length, Math.max(1, Math.floor(maxVisibleRows)));

  if (!rows.length) {
    return { rows, firstVisibleIndex: 0, visibleCount: 0, trainPosition: 0, stoppedAtIndex: null };
  }

  let segmentIndex = 0;
  let progress = 0;
  if (trainS >= rows[rows.length - 1].station.s) {
    segmentIndex = rows.length - 1;
  } else {
    for (let i = 0; i < rows.length - 1; i++) {
      const start = rows[i].station.s;
      const end = rows[i + 1].station.s;
      if (trainS <= end) {
        segmentIndex = i;
        progress = end > start ? Math.max(0, Math.min(1, (trainS - start) / (end - start))) : 0;
        break;
      }
    }
  }

  let stoppedAtIndex: number | null = null;
  if (Math.abs(speedMs) < STOPPED_SPEED_MS) {
    const nearest = rows.reduce(
      (best, row) => {
        const distance = Math.abs(trainS - row.station.s);
        return distance < best.distance ? { index: row.index, distance } : best;
      },
      { index: 0, distance: Infinity }
    );
    if (nearest.distance <= STATION_SNAP_M) stoppedAtIndex = nearest.index;
  }

  const trainPosition = stoppedAtIndex ?? segmentIndex + progress;
  const firstVisibleIndex = Math.max(
    0,
    Math.min(rows.length - visibleCount, Math.floor(trainPosition - (visibleCount - 1) / 2))
  );

  return { rows, firstVisibleIndex, visibleCount, trainPosition, stoppedAtIndex };
}
