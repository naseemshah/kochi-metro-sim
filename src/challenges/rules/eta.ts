// SPDX-License-Identifier: GPL-3.0-or-later
//
// How long a train will take to the stations ahead, driven with care.
import type { Trip } from '../../sim/trips';
import type { RulesContext } from '../types';

const STEP_M = 5;
/** What a careful driver uses: under the limit by this much, and with these rates. */
const PLAN = { marginKmh: 4, topKmh: 76, power: 0.6, brake: 0.5, slowestMs: 0.8 };
/** Seconds from one stop until the train moves again: doors, boarding and the signal. */
const STOP_SEC = 20;

export interface Eta {
  /** Seconds until the train stands at the station with this index. */
  to: (ctx: RulesContext, idx: number) => number;
}

export function etaTable(trip: Trip): Eta {
  const { spline, stations } = trip;
  const legs = stations.slice(1).map((st, i) => {
    const from = stations[i].s;
    const n = Math.ceil((st.s - from) / STEP_M);
    const v = Array.from({ length: n + 1 }, (_, k) => (Math.min(PLAN.topKmh, spline.limitAt(from + k * STEP_M) - PLAN.marginKmh) / 3.6));
    v[0] = v[n] = 0;
    for (let k = 1; k <= n; k++) v[k] = Math.min(v[k], Math.sqrt(v[k - 1] ** 2 + 2 * PLAN.power * STEP_M));
    for (let k = n - 1; k >= 0; k--) v[k] = Math.min(v[k], Math.sqrt(v[k + 1] ** 2 + 2 * PLAN.brake * STEP_M));
    const left = new Float64Array(n + 1);
    for (let k = n - 1; k >= 0; k--) left[k] = left[k + 1] + STEP_M / Math.max(PLAN.slowestMs, (v[k] + v[k + 1]) / 2);
    return { from, v, left };
  });
  return {
    to: (ctx, idx) => {
      const here = ctx.targetIdx;
      // At a platform the way begins with the leg that comes next
      let sum = ctx.called ? STOP_SEC / 2 : 0;
      for (let i = ctx.called ? here : here - 1; i < idx; i++) {
        if (i < 0) continue;
        const { from, v, left } = legs[i];
        if (i > here - 1) {
          sum += left[0] + (i > here || !ctx.called ? STOP_SEC : 0);
          continue;
        }
        const at = Math.max(0, Math.min(left.length - 1.001, (ctx.sim.s - from) / STEP_M));
        const k = Math.floor(at);
        const mix = (a: ArrayLike<number>): number => a[k] + (a[k + 1] - a[k]) * (at - k);
        const plan = Math.max(PLAN.slowestMs, mix(v));
        const slow = Math.max(0, plan - ctx.sim.speedMs);
        sum += mix(left) + slow ** 2 / (2 * PLAN.power * plan);
      }
      return sum;
    },
  };
}
