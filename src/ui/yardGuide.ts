// SPDX-License-Identifier: GPL-3.0-or-later
import type { YardInterlocking, YardRoute } from '../sim/yardRoute';
import { YARD_LIMITS } from '../sim/yardRoute';
import type { YardExit } from '../sim/yardExit';
import { PHONE, phoneWords } from '../phone';
import { CROSSOVER_KMH } from '../sim/pinkLine';

export interface YardGuideState {
  way: 'in' | 'out';
  s: number;
  muttomDone: boolean;
  atMuttom: boolean;
  /** The key has not been turned yet. */
  off: boolean;
  /** Points are being set, so the train may not leave yet. */
  waiting: boolean;
  secured: boolean;
  interlocking: YardInterlocking;
}

/** Small card that briefs the driver and says what comes next on the runs into and out of the depot. */
export class YardGuide {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly textEl: HTMLElement;
  private shown = '';

  constructor(
    container: HTMLElement,
    private readonly route: YardRoute,
    private readonly exit: YardExit
  ) {
    this.root = document.createElement('div');
    this.root.id = 'yard-guide';
    this.root.className =
      'pointer-events-none fixed right-4 top-36 z-[9] hidden w-64 max-w-[62vw] glass-pill rounded-2xl px-4 py-3';
    this.root.innerHTML = /* html */ `
      <div data-title class="text-xs font-bold text-teal-300"></div>
      <div data-text class="mt-1 text-sm leading-snug text-white"></div>`;
    this.titleEl = this.root.querySelector('[data-title]')!;
    this.textEl = this.root.querySelector('[data-text]')!;
    container.appendChild(this.root);
  }

  update(state: YardGuideState | null): void {
    this.root.classList.toggle('hidden', !state);
    if (!state) return;
    const [title, text] = this.message(state);
    if (title + text === this.shown) return;
    this.shown = title + text;
    this.titleEl.textContent = title;
    this.textEl.textContent = PHONE ? phoneWords(text) : text;
    // On a phone the text fades after a while, so new text has to start again
    this.textEl.getAnimations().forEach((a) => {
      a.cancel();
      a.play();
    });
  }

  private message(d: YardGuideState): [string, string] {
    if (d.way === 'out') return this.wayOut(d);
    const r = this.route;
    if (d.secured) return ['Train secured', 'Stabled on line 1 at Muttom Yard.'];
    if (d.atMuttom) return ['Muttom', 'The train is empty and nobody gets on. Shut the doors and wait for the signal.'];
    if (d.waiting && d.s < r.turnoutS) return ['Muttom', 'The points for the yard are being set. Wait for the green signal.'];
    if (!d.muttomDone) {
      if (d.s < r.stations[0].s + 60) {
        return [
          'Taking the empty train to the yard',
          `Stop at Muttom, then follow the spur right and down the ramp. Limits: ${YARD_LIMITS.spur} km/h on the spur, ${YARD_LIMITS.wash} through the washer, ${YARD_LIMITS.yard} in the yard, ${YARD_LIMITS.stabling} on the stabling line.`,
        ];
      }
      return ['To Muttom', 'Stop at the 3C board. The train is out of service, so it carries no passengers.'];
    }
    const red = d.interlocking.nextRed(d.s);
    if (red && red.s - d.s < (d.s < r.washClearS ? 60 : 230)) {
      return [`Signal ${red.id} is red`, 'Slow down. It clears once the points ahead are set.'];
    }
    if (d.s < r.crossoverClearS) return ['Crossing over', `The points take you to the other track, then onto the spur. Keep to ${CROSSOVER_KMH} km/h.`];
    if (d.s < r.turnoutS + 66) return ['Yard turnout', `The points are set for the yard. Keep to ${YARD_LIMITS.spur} km/h.`];
    if (d.s < r.rampTopS) return ['Yard spur', 'The viaduct crosses over the Indian Railways main line.'];
    if (d.s < r.washS - 30) return ['Ramp down', `About 3% downhill. Slow to ${YARD_LIMITS.yard}, then ${YARD_LIMITS.wash} km/h for the train washer.`];
    if (d.s < r.washClearS) return ['Train washer', `The brushes start on their own. Hold ${YARD_LIMITS.wash} km/h until the last coach is clear.`];
    if (d.s < r.rampFootS) return ['Washer clear', `You can go up to ${YARD_LIMITS.yard} km/h into the yard.`];
    if (d.s < r.canopyS) return ['Yard throat', `Cross to the stabling lines at ${YARD_LIMITS.yard} km/h or less.`];
    return ['Stabling line 1', `${YARD_LIMITS.stabling} km/h. Stop at the 3C board, then press E to secure the train.`];
  }

  private wayOut(d: YardGuideState): [string, string] {
    const x = this.exit;
    if (d.secured || d.atMuttom) return ['Muttom', 'The train is in service. Passengers can get on.'];
    if (d.off) return ['Leaving Muttom Yard', 'The train has stood here switched off. Turn the key (K) to wake it up.'];
    if (d.waiting) return ['Leaving Muttom Yard', 'The way out is being set. Wait for the green signal.'];
    const red = d.interlocking.nextRed(d.s);
    if (red && red.s - d.s < 230) return [`Signal ${red.id} is red`, 'Slow down. It clears once the points onto the main line are set.'];
    if (d.s < x.canopyClearS) return ['Stabling line 1', `Take the empty train to Muttom. ${YARD_LIMITS.stabling} km/h until the last coach is out from under the roof.`];
    if (d.s < x.rampFootS) return ['Yard throat', `Keep to ${YARD_LIMITS.yard} km/h, and take the ramp beside the train washer.`];
    if (d.s < x.rampTopS) return ['Ramp up', `About 3% uphill, so it needs power. ${YARD_LIMITS.spur} km/h once the last coach is on the ramp.`];
    if (d.s < x.turnoutS - 40) return ['Yard spur', 'The viaduct crosses over the Indian Railways main line.'];
    if (d.s < x.turnoutClearS) return ['Joining the main line', `The points take you onto the track towards Thrippunithura. Keep to ${YARD_LIMITS.spur} km/h.`];
    return ['Muttom', 'Stop at the 3C board, then open the doors.'];
  }
}
