// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { CbtcController } from '../cbtc';
import {
  APPROACH_M, CRUISE_MS, DEPART_M, GAME_SPEEDS, MAX_FRAME_SEC, StepClock, cruising, easePace, nextSpeed, worldTime, type GameSpeed,
} from '../gameSpeed';
import { FIXED_DT, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../physics';
import { scoreStationStop } from '../scoring';
import { TrackSpline } from '../spline';
import type { Notch, StationData, StationScore, TrackData } from '../../types';

/** Steps taken over some frames of the same length. */
function stepsOver(frames: number, frameSec: number, pace: number): number {
  const clock = new StepClock();
  let n = 0;
  for (let i = 0; i < frames; i++) {
    clock.add(worldTime(frameSec, pace));
    while (clock.step()) n++;
  }
  return n;
}

describe('steps in a frame', () => {
  it.each([30, 60, 120, 144])('at %i frames a second the world runs 1, 2 and 3 times as fast', (fps) => {
    for (const speed of GAME_SPEEDS) {
      // Ten seconds; the last step may still be a hair away
      expect(Math.abs(stepsOver(fps * 10, 1 / fps, speed) - 600 * speed)).toBeLessThanOrEqual(1);
    }
  });

  it('keeps 3x down to 6 frames a second, and never falls below 1x on a slower computer', () => {
    expect(worldTime(1 / 6, 3)).toBeCloseTo(0.5, 9);
    for (const frameSec of [0.2, 0.3, 0.5]) {
      expect(worldTime(frameSec, 3)).toBeLessThanOrEqual(MAX_FRAME_SEC);
      expect(worldTime(frameSec, 3)).toBeGreaterThanOrEqual(worldTime(frameSec, 1));
    }
    // A long stall is given up, at any speed
    expect(worldTime(40, 3)).toBe(MAX_FRAME_SEC);
  });

  it('goes round 1x, 2x, 3x', () => {
    expect(GAME_SPEEDS.map(nextSpeed)).toEqual([2, 3, 1]);
  });

  it('changes pace without a jump', () => {
    let pace = 3;
    let sec = 0;
    while (pace !== 1) {
      const was = pace;
      pace = easePace(pace, 1, 1 / 60);
      expect(was - pace).toBeLessThanOrEqual(0.051);
      sec += 1 / 60;
    }
    expect(sec).toBeGreaterThan(0.5);
    expect(sec).toBeLessThan(0.8);
    expect(easePace(1, 2, 10)).toBe(2);
  });
});

describe('where the game may run faster', () => {
  const between = { sinceStopM: 500, toStopM: 900, speedMs: 20, forward: true, held: false };

  it('is only between stops, on a train that is under way', () => {
    expect(cruising(between)).toBe(true);
    expect(cruising({ ...between, toStopM: APPROACH_M })).toBe(false);
    expect(cruising({ ...between, toStopM: -5 })).toBe(false);
    expect(cruising({ ...between, sinceStopM: DEPART_M - 1 })).toBe(false);
    expect(cruising({ ...between, speedMs: CRUISE_MS - 0.1 })).toBe(false);
    expect(cruising({ ...between, forward: false })).toBe(false);
    expect(cruising({ ...between, held: true })).toBe(false);
  });
});

const read = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', file), 'utf8')) as T;
const spline = new TrackSpline(read<TrackData>('track_blue_line.json'));
const stations = read<StationData[]>('stations.json');

/** The lever for a place on the line: metres to the stop, and the speed there. */
type Driver = (toStopM: number, speedMs: number) => Notch;

interface Drive {
  scores: StationScore[];
  stopS: number[];
  /** What the trip took the player. */
  realSec: number;
  /** The pace of the world in every frame of the last 300 m before a stop. */
  nearStops: number[];
}

/** Drives the first stops of the Blue Line frame by frame, as the game does. Without a driver the autopilot does it. */
function drive(chosen: GameSpeed, stops: number, fps = 60, driver?: Driver): Drive {
  const cbtc = new CbtcController();
  const ato = new AtoController();
  const sim = createInitialPhysicsState(stations[0].s);
  const clock = new StepClock();
  const out: Drive = { scores: [], stopS: [], realSec: 0, nearStops: [] };
  let target = 1;
  let pace = 1;
  let trips = 0;
  let ebs = 0;
  let openFor = 0;
  while (out.scores.length < stops && out.realSec < 900) {
    out.realSec += 1 / fps;
    const fast = cruising({
      sinceStopM: sim.s - stations[target - 1].s, toStopM: stations[target].s - sim.s, speedMs: sim.speedMs,
      forward: true, held: sim.doorsOpen || sim.doorTarget === 1,
    });
    pace = easePace(pace, fast ? chosen : 1, 1 / fps);
    if (stations[target].s - sim.s < 300) out.nearStops.push(pace);
    clock.add(worldTime(1 / fps, pace));
    while (clock.step()) {
      const st = stations[target];
      const under = spline.profileUnderTrain(sim.s, 66.55);
      const cb = cbtc.update(sim.s, sim.speedMs, st.s, spline, false);
      const auto = driver ? null : ato.update(FIXED_DT, sim, cb, st.index, st.s, 10, false);
      const open = auto ? auto.requestDoorsOpen : sim.speedMs < 0.01 && Math.abs(sim.s - st.s) < 45;
      if (open && sim.doorTarget === 0 && out.scores.length < target && setDoorCommand(sim, true)) {
        openFor = 0;
        out.stopS.push(sim.s);
        out.scores.push(scoreStationStop({
          station: st, stopPosM: sim.s, arrivalSec: sim.elapsedSec, peakAbsJerkMs3: sim.peakAbsJerkMs3,
          atpInterventionsThisSeg: cbtc.interventionCount - trips, ebCountThisSeg: sim.ebCount - ebs,
        }));
      }
      openFor += FIXED_DT;
      if ((auto ? auto.requestDoorsClose : openFor > 10) && sim.doorTarget === 1) {
        setDoorCommand(sim, false);
        target++;
        sim.peakAbsJerkMs3 = 0;
        trips = cbtc.interventionCount;
        ebs = sim.ebCount;
      }
      stepPhysics(sim, {
        notch: auto ? auto.notch : driver!(st.s - sim.s, sim.speedMs), demandMs2: auto?.demandMs2,
        grade: under.grade, radiusM: under.radius, atpIntervention: cb.interventionActive, monsoon: false, maxS: spline.totalLengthM,
      }, FIXED_DT);
    }
  }
  return out;
}

describe('the same driving at 1x and faster', () => {
  const normal = drive(1, 3);

  it.each([[2, 60], [3, 60], [3, 30], [3, 20]] as const)('the autopilot at %ix and %i frames a second stops and scores the same', (speed, fps) => {
    const fast = drive(speed, 3, fps);
    expect(normal.scores).toHaveLength(3);
    expect(fast.scores).toEqual(normal.scores);
    fast.stopS.forEach((s, i) => expect(s).toBeCloseTo(normal.stopS[i], 9));
    // And it is worth it
    expect(fast.realSec).toBeLessThan(normal.realSec * 0.9);
  }, 30_000);

  it('so does a player who works the lever at the same places', () => {
    // Power, coast, and then a brake that is eased and set again to follow a curve down to the board
    const byPlace: Driver = (to, v) => {
      if (to > 500) return v < 18 ? 3 : 0;
      const want = Math.sqrt(2 * 0.6 * Math.max(0, to));
      return v > want ? -2 : v < want - 2 && to > 60 ? 1 : 0;
    };
    const slow = drive(1, 1, 60, byPlace);
    const fast = drive(3, 1, 60, byPlace);
    expect(slow.scores).toHaveLength(1);
    expect(fast.scores).toEqual(slow.scores);
    expect(fast.stopS[0]).toBeCloseTo(slow.stopS[0], 9);
    expect(fast.realSec).toBeLessThan(slow.realSec);
  }, 30_000);

  it('runs into every platform at normal speed', () => {
    const { nearStops } = drive(3, 3);
    expect(nearStops.length).toBeGreaterThan(100);
    expect(Math.max(...nearStops)).toBe(1);
  }, 30_000);
});
