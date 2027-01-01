// SPDX-License-Identifier: GPL-3.0-or-later
//
// Drivers for the tests: they have only the notches and the doors, like a player.
import fs from 'node:fs';
import path from 'node:path';
import { CbtcController } from '../../sim/cbtc';
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../../sim/physics';
import { buildPinkLine } from '../../sim/pinkLine';
import { FAILED_AT, buildRescueTrack } from '../../sim/rescueTrack';
import { TrackSpline, buildNorthboundTrackData, buildReversedStations, buildSouthboundTrackData } from '../../sim/spline';
import { createTrips, type Trip } from '../../sim/trips';
import { buildYardExit } from '../../sim/yardExit';
import { buildYardRoute } from '../../sim/yardRoute';
import type { Notch, StationData, TrackData } from '../../types';
import { GhostBook } from '../ghost';
import { CORRIDOR, wetAt, type CorridorRules } from '../rules/corridor';
import type { ChallengeRules, ChallengeWorld, RulesContext, RunSetup } from '../types';

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/processed', f), 'utf8')) as T;
const track = read<TrackData>('track_blue_line.json');
const south = read<StationData[]>('stations.json');
const blue = new TrackSpline(track);
const southbound = new TrackSpline(buildSouthboundTrackData(track));
const yard = buildYardRoute(blue, south);
export const rescue = buildRescueTrack(buildYardRoute(blue, south, FAILED_AT), south);
export const trips = createTrips(
  southbound, new TrackSpline(buildNorthboundTrackData(track)), south, buildReversedStations(south, blue.totalLengthM),
  yard, buildPinkLine(blue, south), buildYardExit(blue, south, yard)
);

export const world: ChallengeWorld = {
  rescue, trip: (from, to, nonStop) => trips.between(from, to, nonStop)!,
  blue: southbound, stations: trips.between('MACE', 'VYTL')!.stations, ghosts: new GhostBook(),
};

export interface Driver {
  /** Seconds between moves of the lever, one notch at a time. */
  delay: number;
  /** Kept below the permitted speed, km/h. */
  margin: number;
  /** Braking rate aimed for, m/s². */
  brake: number;
  power: number;
  brakes: number;
  /** Never asks the rail for more than it holds, and brakes earlier for it. */
  feelsGrip?: boolean;
  /** For one who cannot see far: whether the stop ahead is known yet, and the speed to keep to, km/h. */
  eyes?: (ctx: RulesContext) => { knowsStop: boolean; kmh: number };
}
export const DRIVERS = {
  careful: { delay: 0.6, margin: 5, brake: 0.45, power: 2, brakes: 2 },
  good: { delay: 0.45, margin: 2.5, brake: 0.65, power: 3, brakes: 3 },
  novice: { delay: 0.9, margin: 8, brake: 0.4, power: 2, brakes: 3 },
} satisfies Record<string, Driver>;

/** What each notch gives, B3 to P3, m/s². */
const RATE = [-1.1, -0.737, -0.374, 0, 0.36, 0.68, 1];
/** Time a player takes to press E once the doors may shut. */
const REACTION_SEC = 1;

/** Drives a challenge from its first doors to its end. `wait` keeps the doors open longer at a stop, and `hands` does what else there is to do. */
export function driveChallenge(
  rules: ChallengeRules, setup: RunSetup, d: Driver, wait: (code: string) => number = () => 0, hands?: (ctx: RulesContext, sec: number) => void
) {
  const trip: Trip = trips.between(setup.from, setup.to)!;
  const cbtc = new CbtcController();
  const sim = createInitialPhysicsState(trip.stations[0].s);
  let idx = 0;
  let called = true;
  let notch = 0;
  let since = 0;
  let ready = 0;
  let green = 0;
  const stops: Array<{ code: string; err: number; t: number }> = [];
  let slideSec = 0;
  setDoorCommand(sim, true);
  sim.doorsOpen = true;
  sim.doorProgress = 1;
  let cabSec = 0;
  const ctx = (): RulesContext => ({ sim, stations: trip.stations, targetIdx: idx, called, bendM: trip.spline.bendAt(sim.s), cabSec });

  for (let tick = 0; tick < 60 * 60 * 30; tick++) {
    const st = trip.stations[idx];
    const trouble = rules.trouble?.(ctx()) ?? null;
    const grip = trouble?.grip ?? Infinity;
    const cb = cbtc.update(sim.s, sim.speedMs, rules.atpTargetS?.(ctx(), st.s) ?? st.s, trip.spline, false, trouble?.atpShare);
    const dist = st.s - sim.s;
    const shut = !sim.doorsOpen && sim.doorTarget === 0;
    if (sim.doorTarget === 1 && called && idx < trip.stations.length - 1) {
      ready = rules.holdDoors?.(ctx()) ? 0 : ready + FIXED_DT;
      if (ready > REACTION_SEC + wait(st.code)) {
        setDoorCommand(sim, false);
        [ready, called, green] = [0, false, 1.4];
        idx++;
      }
    } else if (shut && green > 0) {
      green -= FIXED_DT;
      if (green <= 0) rules.doorsShut?.(ctx());
    } else if (shut && sim.speedMs === 0 && Math.abs(dist) < 5) {
      stops.push({ code: st.code, err: sim.s - st.s, t: sim.elapsedSec });
      called = true;
      setDoorCommand(sim, true);
    }

    since += FIXED_DT;
    if (!shut || green > 0) notch = -2;
    else if (since >= d.delay) {
      since = 0;
      const v = sim.speedMs;
      const brake = d.feelsGrip ? Math.min(d.brake, grip * 0.58) : d.brake;
      const ahead = v * (d.delay + 0.4);
      const m = d.margin / 3.6;
      let aim = cb.permittedSpeedKmh / 3.6 - Math.min(d.margin, 1.5) / 3.6;
      for (let q = 0; q < 900; q += 10) {
        const limit = Math.min(80, trip.spline.limitAt(sim.s + ahead + q)) / 3.6 - m;
        aim = Math.min(aim, Math.sqrt(limit * limit + 2 * brake * q));
      }
      const eyes = d.eyes?.(ctx());
      if (eyes) aim = Math.min(aim, eyes.kmh / 3.6);
      const stop = eyes?.knowsStop === false ? Infinity : Math.sqrt(2 * brake * Math.max(0, dist - ahead * 0.7));
      const target = Math.max(Math.min(aim, stop), dist > 0.3 ? 0.25 : 0);
      const braking = stop < aim && v > target - 0.2 ? -brake : 0;
      const want = dist < 0.25 ? -1.1 : braking + 0.6 * (target - v);
      const holds = (n: number): boolean => !d.feelsGrip || Math.abs(RATE[n + 3]) < grip + 0.001;
      let best = NaN;
      for (let n = -d.brakes; n <= d.power; n++) if (holds(n) && !(Math.abs(RATE[n + 3] - want) >= Math.abs(RATE[best + 3] - want))) best = n;
      notch += Math.sign(best - notch);
    }
    const under = trip.spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
    stepPhysics(sim, {
      notch: notch as Notch, grade: under.grade, radiusM: under.radius,
      atpIntervention: cb.interventionActive && !setup.noAutoBrake, monsoon: false, grip: trouble?.grip, maxS: trip.spline.totalLengthM,
    }, FIXED_DT);
    if (sim.sliding) slideSec += FIXED_DT;
    cabSec += FIXED_DT;
    hands?.(ctx(), cabSec);
    const status = rules.step(ctx(), FIXED_DT);
    if (status !== 'running') return { status, stops, atp: cbtc.interventionCount, slideSec };
  }
  return { status: 'running' as const, stops, atp: cbtc.interventionCount, slideSec };
}

export interface CorridorDriver extends Driver {
  /** Warns the people on the platforms. */
  horn?: boolean;
  /** Goes this much over the permitted speed instead, km/h, and brakes only when the protection has done so. */
  reckless?: number;
}

/** Drives Green Corridor from a part to its end or to the next checkpoint. */
export function driveCorridor(rules: CorridorRules, d: CorridorDriver, part = 0, stopAtCheckpoint = false) {
  const at = rules.start(part);
  const stop = at.trip.stations[at.targetIdx];
  const cbtc = new CbtcController();
  const sim = createInitialPhysicsState(at.s);
  sim.speedMs = at.speedMs ?? 0;
  const protectedAt: number[] = [];
  let [notch, since, called, protecting] = [0, 0, false, false];
  const ctx = (): RulesContext => ({ sim, stations: at.trip.stations, targetIdx: at.targetIdx, called, protecting });
  for (let tick = 0; tick < 60 * 60 * 30; tick++) {
    const spline = rules.spline();
    const trouble = rules.trouble(ctx());
    const cb = cbtc.update(sim.s, sim.speedMs, stop.s, spline, false, trouble.atpShare);
    if (cb.newlyTriggeredIntervention) protectedAt.push(Math.round(sim.s));
    protecting = cb.interventionActive;
    const dist = stop.s - sim.s;
    if (d.horn && rules.hint(ctx())?.includes('horn')) rules.key('horn', ctx());
    if (!called && sim.speedMs === 0 && Math.abs(dist) < 5) {
      called = true;
      setDoorCommand(sim, true);
    }
    since += FIXED_DT;
    if (called) notch = -2;
    else if (since >= d.delay) {
      since = 0;
      const v = sim.speedMs;
      const ahead = v * (d.delay + 0.4);
      const wet = (s: number): boolean => !!d.feelsGrip && !!wetAt(s);
      const rate = (s: number): number => (wet(s) ? Math.min(d.brake, CORRIDOR.grip * 0.58) : d.brake);
      let aim = d.reckless ? 99 : cb.permittedSpeedKmh / 3.6 - Math.min(d.margin, 1.5) / 3.6;
      let room = 0;
      for (let q = 0; q < 900 && q + ahead < dist; q += 10) {
        const limit = (Math.min(80, spline.limitAt(sim.s + ahead + q)) - d.margin + (d.reckless ?? 0)) / 3.6;
        aim = Math.min(aim, Math.sqrt(limit * limit + room));
        room += 2 * rate(sim.s + ahead + q + 5) * 10;
      }
      const toStop = Math.sqrt(2 * d.brake * Math.max(0, dist - ahead * 0.7));
      const target = Math.max(Math.min(aim, toStop), dist > 0.3 ? 0.25 : 0);
      const braking = toStop < aim && v > target - 0.2 ? -d.brake : 0;
      const want = dist < 0.25 ? -1.1 : braking + 0.6 * (target - v);
      const wetHere = wet(sim.s) || wet(sim.s + v * 1.5);
      let best = NaN;
      for (let n = -d.brakes; n <= d.power; n++) {
        if (wetHere && Math.abs(RATE[n + 3]) > CORRIDOR.grip) continue;
        if (!(Math.abs(RATE[n + 3] - want) >= Math.abs(RATE[best + 3] - want))) best = n;
      }
      notch += Math.sign(best - notch);
    }
    const under = spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
    stepPhysics(sim, {
      notch: notch as Notch, grade: under.grade, radiusM: under.radius, atpIntervention: protecting,
      monsoon: false, grip: trouble.grip, maxS: spline.totalLengthM,
    }, FIXED_DT);
    const status = rules.step(ctx(), FIXED_DT);
    if (status === 'done' || (typeof status === 'object' && ('failed' in status || stopAtCheckpoint))) {
      return { status, off: sim.s - stop.s, protectedAt, result: rules.result() };
    }
  }
  return { status: 'running' as const, off: NaN, protectedAt, result: rules.result() };
}
