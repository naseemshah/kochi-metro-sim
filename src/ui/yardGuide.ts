// SPDX-License-Identifier: GPL-3.0-or-later
import type { YardInterlocking, YardRoute } from '../sim/yardRoute';
import { YARD_LIMITS } from '../sim/yardRoute';

export interface YardGuideState {
  s: number;
  muttomDone: boolean;
  atMuttom: boolean;
  secured: boolean;
  interlocking: YardInterlocking;
}

/** Small card that briefs the driver and says what comes next on the run into the depot. */
export class YardGuide {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly textEl: HTMLElement;
  private shown = '';

  constructor(
    container: HTMLElement,
    private readonly route: YardRoute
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
    this.textEl.textContent = text;
  }

  private message(d: YardGuideState): [string, string] {
    const r = this.route;
    if (d.secured) return ['Train secured', 'Stabled on line 1 at Muttom Yard.'];
    if (d.atMuttom) return ['Muttom', 'The train is empty and nobody gets on. Shut the doors and wait for the signal.'];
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
    if (d.s < r.turnoutS + 66) return ['Yard turnout', `The points are set for the yard. Keep to ${YARD_LIMITS.spur} km/h.`];
    if (d.s < r.rampTopS) return ['Yard spur', 'The viaduct crosses over the Indian Railways main line.'];
    if (d.s < r.washS - 30) return ['Ramp down', `About 3% downhill. Slow to ${YARD_LIMITS.yard}, then ${YARD_LIMITS.wash} km/h for the train washer.`];
    if (d.s < r.washClearS) return ['Train washer', `The brushes start on their own. Hold ${YARD_LIMITS.wash} km/h until the last coach is clear.`];
    if (d.s < r.rampFootS) return ['Washer clear', `You can go up to ${YARD_LIMITS.yard} km/h into the yard.`];
    if (d.s < r.canopyS) return ['Yard throat', `Cross to the stabling lines at ${YARD_LIMITS.yard} km/h or less.`];
    return ['Stabling line 1', `${YARD_LIMITS.stabling} km/h. Stop at the 3C board, then press E to secure the train.`];
  }
}
