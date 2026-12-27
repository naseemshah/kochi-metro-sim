// SPDX-License-Identifier: GPL-3.0-or-later
//
// Diwali Sky: a ride to look out of. Nothing to win and nothing to get wrong. The only rule is when
// it ends: a little after the train has come to a stand at Ernakulam South.
import type { ChallengeResult, ChallengeRules, RulesContext, RulesStatus } from '../types';

export const DIWALI = {
  /** The driver keeps to this. */
  autoKmh: 50,
  /** Seconds of finale after the train has stopped. */
  finaleSec: 16,
  /** Pictures in the album, and seconds between fireworks of one's own. */
  pictures: 6,
};

export class DiwaliRules implements ChallengeRules {
  private stood = 0;

  step(ctx: RulesContext, dt: number): RulesStatus {
    const last = ctx.stations[ctx.stations.length - 1];
    // At the platform, or anywhere past it: overrunning must not keep the ride from ending
    if (ctx.sim.speedMs < 0.1 && ctx.sim.s >= last.s - 45) this.stood += dt;
    return this.stood >= DIWALI.finaleSec ? 'done' : 'running';
  }

  /** Nobody is waiting: the doors stay as they are. */
  dwellSec(): number {
    return Infinity;
  }

  /** Driven on past the last station: the ride is over, and nothing is wrong. */
  missed(): RulesStatus {
    return 'done';
  }

  hud(): null {
    return null;
  }

  result(): ChallengeResult {
    return { medal: null, figure: 'Seen', caption: '', details: [], tip: '', score: 0 };
  }

  save(): unknown {
    return { stood: 0 };
  }

  load(): void {
    this.stood = 0;
  }
}
