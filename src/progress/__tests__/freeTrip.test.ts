import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAirportLine } from '../../sim/airportLine';
import { buildPinkLine } from '../../sim/pinkLine';
import { TrackSpline, buildNorthboundTrackData, buildReversedStations, buildSouthboundTrackData } from '../../sim/spline';
import { createTrips } from '../../sim/trips';
import { buildYardExit } from '../../sim/yardExit';
import { buildYardRoute } from '../../sim/yardRoute';
import type { StationData, TrackData } from '../../types';
import { FREE_TRIPS, freeTrip, useUpFreeTrip } from '../freeTrip';
import { createStationLevels } from '../levels';
import { ProgressStore } from '../store';

const json = <T>(name: string): T => JSON.parse(readFileSync(`public/data/${name}.json`, 'utf8')) as T;
const memory = () => {
  const data: Record<string, string> = {};
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
};

describe('the free trip from a guide page', () => {
  it('is given once in a browser, whatever the line', () => {
    const storage = memory();
    expect(freeTrip('pink', storage)).toEqual({ from: 'JLSD', to: 'PDML' });
    // Looking does not use it up
    expect(freeTrip('pink', storage)).not.toBeNull();
    useUpFreeTrip(storage);
    for (const name of Object.keys(FREE_TRIPS)) expect(freeTrip(name, storage)).toBeNull();
  });

  it('knows only its own names', () => {
    for (const name of [null, '', 'yard', 'full', 'constructor', '__proto__']) expect(freeTrip(name, memory())).toBeNull();
  });

  it('works where nothing can be saved', () => {
    const refuse = (): never => { throw new Error('blocked'); };
    const blocked = { getItem: refuse, setItem: refuse };
    expect(freeTrip('airport', blocked)).not.toBeNull();
    expect(() => useUpFreeTrip(blocked)).not.toThrow();
    expect(freeTrip('airport', null)).not.toBeNull();
  });

  it('leaves the progress alone: a new player stays new, and the lines stay locked', () => {
    const storage = memory();
    useUpFreeTrip(storage);
    const progress = new ProgressStore(createStationLevels(['ALVA', 'EDAP', 'JLSD'], ['PDML'], ['AIRP']), { storage });
    expect([progress.isNew, progress.points, progress.level]).toEqual([true, 0, 1]);
    expect(progress.opensTrip(FREE_TRIPS.pink)).toBe(false);
  });

  it('runs on tracks that exist, for a few minutes, as the guide pages say', () => {
    const track = json<TrackData>('track_blue_line');
    const stations = json<StationData[]>('stations');
    const line = new TrackSpline(track);
    const yard = buildYardRoute(line, stations);
    const trips = createTrips(new TrackSpline(buildSouthboundTrackData(track)), new TrackSpline(buildNorthboundTrackData(track)), stations,
      buildReversedStations(stations, line.totalLengthM), yard, buildPinkLine(line, stations), buildYardExit(line, stations, yard), buildAirportLine(line, stations));
    for (const [name, { from, to }] of Object.entries(FREE_TRIPS)) {
      const stops = trips.between(from, to)!.stations;
      expect([stops[0].code, stops[stops.length - 1].code]).toEqual([from, to]);
      const minutes = Math.round(stops[stops.length - 1].schedSec / 60);
      const page = readFileSync(`guide/${name}-line.html`, 'utf8');
      expect(page).toContain(`href="/?try=${name}"`);
      expect(page, `${name}: ${stops.length} stops`).toContain(`about ${minutes} minutes`);
    }
  });
});
