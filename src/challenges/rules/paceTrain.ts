// SPDX-License-Identifier: GPL-3.0-or-later
//
// Drives the Night Race by plan. It gives a first rival to a player with no drive of their own, and
// the tests their drivers.
import { FIXED_DT, TRAIN_CONSTANTS, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../../sim/physics';
import type { TrackSpline } from '../../sim/spline';
import { swayAt } from '../../sim/wear';
import type { Notch, StationData } from '../../types';
import type { Ghost } from '../ghost';
import type { RulesContext } from '../types';
import { RaceRules, bendsOf } from './race';

export interface RaceStyle {
  /** Side push accepted in bends before the stop and after it, m/s². */
  push: [before: number, after: number];
  /** Braking the driver plans with, m/s². */
  brake: number;
  /** Where the stop is made; null for none. */
  stop: string | null;
  /** Reaches for the emergency brake where others use B3. */
  slams?: boolean;
  /** Pays no heed to swaying. */
  reckless?: boolean;
  /** Works the lever as a person does: one notch at a time, this many seconds apart. */
  leverSec?: number;
}

/** What each notch asks for, B3 to P3, m/s². */
const RATE = [-1.1, -0.737, -0.374, 0, 0.36, 0.68, 1];

export const PACE_STYLE: RaceStyle = { push: [0.62, 0.62], brake: 0.62, stop: 'KDVN' };

export function driveRace(spline: TrackSpline, stations: StationData[], style: RaceStyle, rival: Ghost | null = null): RaceRules {
  const bends = bendsOf(spline);
  const rules = new RaceRules(bends, rival);
  const sim = createInitialPhysicsState(stations[0].s);
  const last = stations.length - 1;
  const end = stations[last].s;
  const from = Math.floor(sim.s);
  const caps = new Float64Array(Math.ceil(end) - from + 60);
  const stop = stations.find((st) => st.code === style.stop) ?? null;
  for (let i = 0; i < caps.length; i++) {
    const s = from + i;
    caps[i] = Math.min(TRAIN_CONSTANTS.designSpeedKmh / 3.6, bends.speedFor(s, style.push[stop && s < stop.s ? 0 : 1]));
  }
  let idx = 1;
  let called = false;
  let lever = 0;
  let since = 0;
  let plan = caps;
  const replan = (): void => {
    const brake = style.brake * Math.min(1, rules.drive().brakeFactor * 1.05);
    // A train that sways has to be slowed until it is calm
    const steady = Math.max(8, swayAt(rules.wear) - (rules.wear.sway > 0.15 ? 2 : 0.4));
    plan = style.reckless ? caps.slice() : caps.map((v) => Math.min(v, steady));
    const goal = stop && !rules.pitted ? Math.floor(stop.s) - from : -1;
    if (goal >= 0) plan.fill(0, goal);
    for (let i = plan.length - 2; i >= 0; i--) {
      // The stop has to be on the mark, so it is braked for with something in hand
      const rate = goal >= 0 && plan[i + 1] < 9 && goal - i < 80 ? Math.min(brake, 0.6) : brake;
      plan[i] = Math.min(plan[i], Math.sqrt(plan[i + 1] ** 2 + 2 * rate));
    }
  };
  const ctx = (): RulesContext => ({ sim, stations, targetIdx: idx, called });

  for (let tick = 0; tick < 60 * 60 * 12; tick++) {
    if (tick % 60 === 0) replan();
    const fx = rules.drive();
    const st = stations[idx];
    if (sim.doorTarget === 1) {
      if (rules.pitted) {
        setDoorCommand(sim, false);
        called = false;
        idx++;
      }
    } else if (stop && st === stop && !rules.pitted && sim.speedMs < 0.05 && Math.abs(st.s - sim.s) < 25) {
      called = true;
      setDoorCommand(sim, true);
    } else if (sim.s - st.s > TRAIN_CONSTANTS.lengthM + 10 && idx < last) idx++;

    const ahead = Math.max(0, Math.min(plan.length - 1, Math.floor(sim.s + sim.speedMs * 0.7) - from));
    let want = Math.max(-TRAIN_CONSTANTS.maxServiceBrakeMs2 * fx.brakeFactor, Math.min(1, (plan[ahead] - sim.speedMs) * 1.4));
    const creeping = stop && !rules.pitted && stop.s - sim.s > 0.3 && stop.s - sim.s < 40;
    if (creeping && sim.speedMs < 0.6) want = 0.25;
    if (sim.doorsOpen || fx.hold) want = Math.min(0, want);
    since += FIXED_DT;
    if (style.leverSec && since >= style.leverSec) {
      since = 0;
      let best = 0;
      for (let n = -3; n <= 3; n++) if (Math.abs(RATE[n + 3] - want) < Math.abs(RATE[best + 3] - want)) best = n;
      lever += Math.sign(best - lever);
    }
    if (sim.doorsOpen || fx.hold) lever = Math.min(0, lever);
    const slam = !!style.slams && plan[ahead] < sim.speedMs - 1.5;
    const under = spline.profileUnderTrain(sim.s, TRAIN_CONSTANTS.lengthM);
    stepPhysics(sim, {
      notch: fx.stop || slam ? -4 : style.leverSec ? (lever as Notch) : want > 0 ? 3 : want < 0 ? -2 : 0,
      demandMs2: style.leverSec ? undefined : want, grade: under.grade, radiusM: under.radius,
      atpIntervention: false, monsoon: false, maxS: spline.totalLengthM,
      brakeFactor: fx.brakeFactor, tractionShare: fx.tractionShare, dragMs2: fx.dragMs2,
    });
    if (rules.step(ctx(), FIXED_DT) === 'done') break;
  }
  return rules;
}

/** The first rival. */
export function paceGhost(spline: TrackSpline, stations: StationData[]): Ghost {
  return { ...driveRace(spline, stations, PACE_STYLE).ghost(), pace: true };
}
