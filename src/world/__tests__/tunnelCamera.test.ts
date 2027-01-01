// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAirportLine } from '../../sim/airportLine';
import { TRAIN_CONSTANTS } from '../../sim/physics';
import { TrackSpline } from '../../sim/spline';
import type { StationData, TrackData } from '../../types';
import { airportTunnel, chaseInTunnel, tracksideInTunnel, tracksideLook, tunnelAnchor } from '../tunnelCamera';

const read = <T>(f: string): T =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const line = buildAirportLine(new TrackSpline(read<TrackData>('track_blue_line.json')), read<StationData[]>('stations.json'));
const L = TRAIN_CONSTANTS.lengthM;
/** Inside of the walls and half a coach, both from the middle of what they belong to. */
const [WALL, COACH] = [4.6, 1.45];

const ways = {
  out: { route: line.out, toAirport: true },
  back: { route: line.back, toAirport: false },
  turn: { route: line.turn, toAirport: true },
};

/** How far a point is from the middle of the deck, and how high over the rails there. */
function inTunnel(p: { x: number; y: number; z: number }, nearC: number): { across: number; up: number } {
  let best = { d: Infinity, across: 0, up: 0 };
  for (let c = nearC - 15; c <= nearC + 15; c += 0.5) {
    const m = line.pointAt(Math.min(c, line.endC));
    const d = Math.hypot(p.x - m.x, p.z - m.z);
    if (d < best.d) best = { d, across: (p.x - m.x) * m.rx + (p.z - m.z) * m.rz, up: p.y - line.railAt(c) };
  }
  return best;
}

describe('cameras in the airport tunnel', () => {
  for (const [name, { route, toAirport }] of Object.entries(ways)) {
    const t = airportTunnel(line, route.spline, route.cAt, toAirport);
    const leads: number[] = [];
    for (let s = 20 + L; s < route.spline.totalLengthM - 5; s += 9) if (t.below(s)) leads.push(s);

    it(`keeps the chase view between the walls and beside the train: ${name}`, () => {
      expect(leads.length).toBeGreaterThan(20);
      for (const lead of leads) {
        const s = lead - L / 2 - 42;
        if (s < 0 || t.depthAt(s) < 1) continue;
        const { from } = chaseInTunnel(t, s, lead);
        const { across, up } = inTunnel(from, route.cAt(s));
        expect(Math.abs(across)).toBeLessThan(WALL - 0.5);
        expect(up).toBeGreaterThan(2.5);
        // The vault is lower towards the walls
        expect(up).toBeLessThan(2.4 + 3.7 * Math.sqrt(1 - (across / WALL) ** 2) - 0.5);
        // Well clear of the boards that hang over the platform's edge, 1.6 m from the middle of the track
        const own = t.offsetAt(s) * (toAirport ? 1 : -1);
        expect(Math.abs(across - own)).toBeLessThan(0.1);
      }
    });

    it(`keeps the trackside view between the walls and clear of the train: ${name}`, () => {
      for (const lead of leads) {
        for (const running of [true, false]) {
          const anchor = tunnelAnchor(t, lead, running);
          expect(anchor).toBeLessThan(t.endS);
          if (!t.below(anchor)) continue;
          const p = tracksideInTunnel(t, anchor);
          const { across, up } = inTunnel(p, route.cAt(anchor));
          expect(Math.abs(across)).toBeLessThan(WALL - 0.5);
          expect(up).toBeGreaterThan(2.5);
          const own = route.spline.sampleAt(anchor);
          expect(Math.hypot(p.x - own.x, p.z - own.z)).toBeGreaterThan(COACH + 1);
          // From the nose as it comes to the tail as it goes
          expect(tracksideLook(t, anchor, anchor - 40).distanceTo(t.pointAt(anchor - 40, t.offsetAt(anchor - 40), 2))).toBeLessThan(0.1);
        }
      }
    });
  }

  it('brings the chase view over the track on the ramp before it comes down', () => {
    for (const { route, toAirport } of [ways.out, ways.back]) {
      const t = airportTunnel(line, route.spline, route.cAt, toAirport);
      for (let c = 0; c < line.endC; c += 5) {
        const s = route.sAt(c);
        if (t.depthAt(s) > 0 || c >= line.rampC) expect(t.overAt(s)).toBe(1);
        // Up on the viaduct it stands beside the track, as on the other lines
        if (line.railAt(c) > 9.1) expect(t.overAt(s)).toBe(0);
      }
    }
  });

  it('leaves the views in the open alone', () => {
    const t = airportTunnel(line, line.out.spline, line.out.cAt, true);
    for (let c = 0; c < line.rampC; c += 50) expect(t.depthAt(line.out.sAt(c))).toBe(0);
    expect(t.depthAt(line.out.sAt(line.mouthC))).toBe(1);
  });
});
