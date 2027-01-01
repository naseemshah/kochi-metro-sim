// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLATFORM_MESSAGES, platformClips } from '../../audio/platformPa';
import { announcementClips, buildAnnouncement, parseLangMode } from '../../audio/announcements';
import { buildPinkLine } from '../pinkLine';
import { serviceAt } from '../service';
import { TrackSpline, buildNorthboundTrackData, buildReversedStations, buildSouthboundTrackData } from '../spline';
import { createPickRules, type PickSide, type PickState } from '../tripPick';
import { createTrips, endTripAt } from '../trips';
import { isNight, isRain, parseWeather, weatherOf } from '../weather';
import { buildYardExit } from '../yardExit';
import { buildYardRoute } from '../yardRoute';
import type { StationData, TrackData } from '../../types';

const read = <T>(f: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const data = read<TrackData>('track_blue_line.json');
const south = read<StationData[]>('stations.json');
const blue = new TrackSpline(data);
const north = buildReversedStations(south, blue.totalLengthM);
const pink = buildPinkLine(blue, south);
const yard = buildYardRoute(blue, south);
const trips = createTrips(new TrackSpline(buildSouthboundTrackData(data)), new TrackSpline(buildNorthboundTrackData(data)), south, north, yard, pink, buildYardExit(blue, south, yard));
const B = south.map((st) => st.code);
const P = pink.out.stations.slice(1).map((st) => st.code);
const rules = createPickRules(B, P);

describe('A trip that ends early', () => {
  it('stops at a station on the way and makes it the last', () => {
    const full = trips.between('ALVA', 'TRPT')!;
    const short = endTripAt(full, 'EDAP');
    expect(short.stations.map((st) => st.code)).toEqual(B.slice(0, B.indexOf('EDAP') + 1));
    expect(short.stations.at(-1)!.isTerminal).toBe(true);
    expect(full.stations.find((st) => st.code === 'EDAP')!.isTerminal).not.toBe(true);
    expect(endTripAt(full, 'TRPT')).toBe(full);
    expect(endTripAt(full, 'ALVA')).toBe(full);
    expect(endTripAt(full, 'NONE')).toBe(full);
  });
});

describe('Trips between any two stations', () => {
  it('runs every pair of Blue Line stations, timed from the first departure', () => {
    for (let i = 0; i < B.length; i++) {
      for (let j = 0; j < B.length; j++) {
        const t = trips.between(B[i], B[j]);
        if (i === j) {
          expect(t).toBeNull();
          continue;
        }
        const st = t!.stations;
        expect([st[0].code, st[st.length - 1].code]).toEqual([B[i], B[j]]);
        expect(st.length).toBe(Math.abs(i - j) + 1);
        expect(t!.north).toBe(j < i);
        expect(st.map((x) => x.index)).toEqual(st.map((_, k) => k));
        expect(st[0].schedSec).toBe(0);
        for (let k = 1; k < st.length; k++) {
          expect(st[k].s).toBeGreaterThan(st[k - 1].s);
          expect(st[k].schedSec).toBeGreaterThan(st[k - 1].schedSec);
        }
        expect(st[1].schedSec).toBeGreaterThan(30);
      }
    }
  });

  it('keeps the complete itinerary for non-stop runs while operational stops stay reduced', () => {
    const trip = trips.between('ALVA', 'TRPT', true)!;

    expect(trip.stations.map((station) => station.code)).toEqual(['ALVA', 'TRPT']);
    expect(trip.routeStations?.map((station) => station.code)).toEqual(B.slice(B.indexOf('ALVA'), B.indexOf('TRPT') + 1));
  });

  it('runs to and from the yard only by way of Muttom, empty', () => {
    const into = trips.between('MUTT', 'YARD')!;
    expect(into.stations.map((x) => x.code)).toEqual(['MUTT', 'YARD']);
    expect(serviceAt(into.stations, 1)).toEqual({ riders: false, boarding: false });
    const out = trips.between('YARD', 'MUTT')!;
    expect(out.stations.map((x) => x.code)).toEqual(['YARD', 'MUTT']);
    expect(serviceAt(out.stations, 1)).toEqual({ riders: false, boarding: true });
    expect(out.north).toBe(false);
    expect(trips.between('KLMT', 'YARD')).toBeNull();
    expect(trips.between('YARD', 'ALVA')).toBeNull();
  });

  it('runs along the pink line both ways, but not from one line to the other', () => {
    const out = trips.between('JLSD', P[2])!;
    expect(out.pinkC).not.toBeNull();
    expect(out.stations.length).toBe(4);
    expect(trips.between('INFO', P[0])!.scope).toBe('pinkReturn');
    expect(trips.between('ALVA', 'INFO')).toBeNull();
  });

  it('goes back to the chosen destination after the line is changed twice at JLN Stadium', () => {
    const t = trips.between('KALR', 'EDAP')!;
    const j = trips.jlnIndex(t);
    const s = t.stations[j].s;
    const toPink = trips.changeLine(t, 'pink', s);
    expect(toPink.trip.stations[toPink.trip.stations.length - 1].code).toBe('INFO');
    const back = trips.changeLine(toPink.trip, 'blue', toPink.s);
    expect(back.trip.stations.map((x) => x.code)).toEqual(t.stations.map((x) => x.code));
    expect(back.s).toBeCloseTo(s, 6);
    expect(trips.jlnIndex(trips.between('KALR', 'JLSD')!)).toBe(-1);
  });

  it('reduces intermediate stops in non-stop mode and switches lines cleanly at JLN', () => {
    const full = trips.between('KALR', 'EDAP')!;
    const nonStop = trips.between('KALR', 'EDAP', true)!;
    expect(nonStop.stations.map((x) => x.code)).toEqual(['KALR', 'EDAP']);
    expect(nonStop.routeStations?.map((x) => x.code)).toEqual(full.stations.map((x) => x.code));
    expect(nonStop.stations[0].schedSec).toBe(0);
    expect(nonStop.stations[1].schedSec).toBeLessThan(full.stations[full.stations.length - 1].schedSec);

    const s = full.stations[trips.jlnIndex(full)].s - 30;
    const toPink = trips.switchLineNonStop(nonStop, 'pink', s);
    expect(toPink.trip.stations.map((x) => x.code)).toEqual(['KALR', 'INFO']);
    expect(toPink.trip.routeStations?.map((x) => x.code)).toContain(P[0]);
    expect(toPink.trip.routeStations?.[0].code).toBe('KALR');
    expect(toPink.trip.routeStations?.at(-1)?.code).toBe('INFO');
    const p0 = nonStop.spline.sampleAt(s);
    const p1 = toPink.trip.spline.sampleAt(toPink.s);
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeLessThan(0.4);
    const back = trips.switchLineNonStop(toPink.trip, 'blue', toPink.s);
    expect(back.trip.stations.map((x) => x.code)).toEqual(['KALR', 'EDAP']);
    expect(back.trip.routeStations?.map((x) => x.code)).toEqual(full.stations.map((x) => x.code));
    expect(back.s).toBeCloseTo(s, 6);
  });

  it('marks the chosen destination as terminal on every sliced and line-switched trip', () => {
    const klmt = trips.between('ALVA', 'KLMT')!;
    expect(klmt.stations[klmt.stations.length - 1].isTerminal).toBe(true);
    expect(klmt.stations[1].isTerminal).toBe(false);

    const edap = trips.between('KALR', 'EDAP')!;
    const j = trips.jlnIndex(edap);
    const toPink = trips.changeLine(edap, 'pink', edap.stations[j].s);
    expect(toPink.trip.stations[toPink.trip.stations.length - 1].isTerminal).toBe(true);
    const back = trips.changeLine(toPink.trip, 'blue', toPink.s);
    expect(back.trip.stations[back.trip.stations.length - 1].isTerminal).toBe(true);
  });
});

describe('Choosing From and To', () => {
  const all = [...B, 'YARD', ...P];

  it('always leaves two places a train runs between', () => {
    let seed = 3;
    const rand = (n: number): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) >> 8) % n;
    let now: PickState = { from: 'ALVA', to: 'KLMT' };
    for (let k = 0; k < 40000; k++) {
      const side: PickSide = rand(2) ? 'from' : 'to';
      if (rand(6) === 0) now = { ...now, from: now.to, to: now.from };
      if (rules.locked(now, side)) continue;
      const code = all[rand(all.length)];
      now = rules.choose(now, side, code);
      expect(now[side]).toBe(code);
      expect(rules.connects(now.from, now.to)).toBe(true);
    }
  });

  it('puts Muttom at the other end of a yard trip, and brings the old station back afterwards', () => {
    const yardTrip = rules.choose({ from: 'ALVA', to: 'KLMT' }, 'from', 'YARD');
    expect(yardTrip).toMatchObject({ from: 'YARD', to: 'MUTT' });
    expect(rules.locked(yardTrip, 'to')).toBe(true);
    expect(rules.locked(yardTrip, 'from')).toBe(false);
    expect(rules.choose(yardTrip, 'from', 'EDAP')).toMatchObject({ from: 'EDAP', to: 'KLMT' });
  });

  it('puts JLN Stadium at the other end when a pink station is picked from the Blue Line', () => {
    const t = rules.choose({ from: 'ALVA', to: 'KLMT' }, 'to', 'INFO');
    expect(t).toMatchObject({ from: 'JLSD', to: 'INFO' });
    expect(rules.choose(t, 'to', 'KLMT')).toMatchObject({ from: 'ALVA', to: 'KLMT' });
  });

  it('swaps the ends when the same station is picked twice', () => {
    expect(rules.choose({ from: 'ALVA', to: 'KLMT' }, 'to', 'ALVA')).toMatchObject({ from: 'KLMT', to: 'ALVA' });
  });
});

describe('Weather', () => {
  it('lets rain fall by day and by night, and still reads the old name', () => {
    for (const night of [false, true]) {
      for (const rain of [false, true]) {
        const w = weatherOf(night, rain);
        expect([isNight(w), isRain(w)]).toEqual([night, rain]);
        expect(parseWeather(w)).toBe(w);
      }
    }
    expect(parseWeather('monsoon')).toBe('day-rain');
    expect(parseWeather('snow')).toBeNull();
  });
});

describe('Platform announcements', () => {
  it('has a clip for every message and language', () => {
    for (const m of PLATFORM_MESSAGES) {
      const clips = platformClips(m, 'ml_en_hi');
      expect(clips.length).toBe(4);
      for (const c of clips) expect(fs.existsSync(path.join('public/audio', `${c}.mp3`))).toBe(true);
    }
    expect(platformClips('yellow_line', 'ml_en')).toEqual(['platform/chime', 'platform/yellow_line_ml', 'platform/yellow_line_en']);
    expect(platformClips('yellow_line', 'ml')).toEqual(['platform/chime', 'platform/yellow_line_ml']);
    expect(platformClips('yellow_line', 'off')).toEqual([]);
  });
});

describe('In-train destination announcements', () => {
  it('speaks Malayalam and English unless one of the other choices was kept', () => {
    for (const old of [undefined, null, 'trilingual', 'english']) expect(parseLangMode(old)).toBe('ml_en');
    for (const mode of ['ml', 'ml_en', 'ml_en_hi', 'off']) expect(parseLangMode(mode)).toBe(mode);
  });

  it('has every clip the game can ask for, in every choice of languages', () => {
    const modes = ['ml', 'ml_en', 'ml_en_hi'] as const;
    const stops = [...south, ...trips.between('JLSD', 'INFO')!.stations];
    expect(new Set(stops.map((st) => st.code)).size).toBe(35);
    for (const st of stops) {
      for (const kind of ['next', 'arriving'] as const) {
        const said = buildAnnouncement(kind, { ...st, isTerminal: true }, 'left');
        for (const clip of modes.flatMap((m) => announcementClips(said, m))) {
          expect(fs.existsSync(path.resolve(`public/audio/${clip}.mp3`)), clip).toBe(true);
        }
      }
    }
    // The doors are announced in one language
    for (const kind of ['doors_open', 'doors_closing'] as const) {
      const clips = modes.flatMap((m) => announcementClips(buildAnnouncement(kind, stops[0]), m));
      expect(clips).toEqual([`${kind}_ml`, `${kind}_en`, `${kind}_en`]);
      for (const clip of clips) expect(fs.existsSync(path.resolve(`public/audio/${clip}.mp3`)), clip).toBe(true);
    }
  });

  it('appends the terminal notice clip when arriving at the last stop of the trip, whichever it is', () => {
    const klmtTrip = trips.between('ALVA', 'KLMT')!;
    const klmtTerm = klmtTrip.stations.at(-1)!;
    const aKlmtTerm = buildAnnouncement('arriving', klmtTerm, 'left');
    expect(aKlmtTerm.customAudioKey).toBe('stations/KLMT_arrive');
    expect(aKlmtTerm.extraAudioKeys).toEqual(['terminal']);
    expect(aKlmtTerm.captionEn).toContain('This is the terminal station.');

    const fullTrip = trips.between('ALVA', 'TRPT')!;
    const klmtMid = fullTrip.stations.find((st) => st.code === 'KLMT')!;
    expect(buildAnnouncement('arriving', klmtMid, 'left').extraAudioKeys).toBeUndefined();

    const trpt = fullTrip.stations.at(-1)!;
    expect(buildAnnouncement('arriving', trpt, 'left').extraAudioKeys).toEqual(['terminal']);
  });
});
