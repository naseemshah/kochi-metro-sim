// SPDX-License-Identifier: GPL-3.0-or-later
//
// The end of the first drive: the two stops, the first points, and what is open from now on.
import { KeyTrap } from '../ui/challengeKit';
import { button, esc, num } from '../ui/kit';
import type { StationScore } from '../types';

export class FinishCard {
  private readonly root = document.createElement('div');
  private done: () => void = () => undefined;
  private readonly keys = new KeyTrap((e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    this.close();
  });

  constructor(container: HTMLElement) {
    this.root.id = 'first-finish';
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-do]')) this.close();
    });
    container.appendChild(this.root);
  }

  show(stops: readonly StationScore[], points: number, done: () => void): void {
    this.done = done;
    this.root.innerHTML = /* html */ `
      <img src="/onboarding/edappally.webp" alt="">
      <div class="ff" role="dialog" aria-modal="true" aria-labelledby="ff-title"><small>Edappally</small><h2 id="ff-title">Your first drive is done</h2>
        <p>“Next time you will not need me. Take any train from here to Aluva.”</p>
        <ul>${stops.map((s) => `<li><b>${esc(s.stationName)}</b><span>${s.missed ? 'missed' : `${Math.abs(s.stopErrorM).toFixed(1)} m from the board`}</span><i>${s.totalPts}</i></li>`).join('')}</ul>
        <div class="ff-sum"><b>Your points</b><i>${num(points)}</i></div>
        <div class="ff-open"><b>Open for you now</b><p>Aluva to Edappally, 9 stations, both ways</p><p>Diwali Sky, a night ride past the fireworks</p></div>
        ${button('home', 'Go to the home screen', 'main', true)}</div>`;
    this.root.hidden = false;
    this.keys.set(true);
    this.root.querySelector<HTMLElement>('.kc-btn')!.focus();
  }

  private close(): void {
    this.root.hidden = true;
    this.keys.set(false);
    this.done();
  }
}
