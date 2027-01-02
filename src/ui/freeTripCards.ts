// SPDX-License-Identifier: GPL-3.0-or-later
//
// What a free trip shows: a small card on how to take over from the autopilot, and the end.
import { num, button, esc, keyRow, keycap } from './kit';
import { KeyTrap } from './challengeKit';
import type { Level } from '../progress/levels';
import type { StationScore } from '../types';

/** How long the keys stay up after the player has taken over. */
const KEYS_SEC = 25;

export interface FreeTripEnd {
  from: string;
  to: string;
  stops: readonly StationScore[];
  autoStops: ReadonlySet<string>;
  /** The first drive is still to come. */
  isNew: boolean;
  /** The level that opens this line for good, or null if it is open already. */
  opens: Level | null;
}

export class FreeTripCards {
  private readonly note = document.createElement('div');
  private readonly end = document.createElement('div');
  private shown = '';
  private drivenSince: number | null = null;
  private done: () => void = () => undefined;
  private readonly keys = new KeyTrap((e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    this.done();
  });

  constructor(container: HTMLElement) {
    this.note.id = 'free-trip';
    this.note.className = 'fd-card';
    this.note.setAttribute('role', 'status');
    this.end.id = 'free-finish';
    this.note.hidden = this.end.hidden = true;
    this.end.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-do]')) this.done();
    });
    container.append(this.note, this.end);
  }

  /** `hide` while something lies over the game, or the trip is over. */
  update(auto: boolean, hide: boolean): void {
    this.drivenSince = auto ? null : (this.drivenSince ?? performance.now());
    const old = this.drivenSince !== null && performance.now() - this.drivenSince > KEYS_SEC * 1000;
    this.note.hidden = hide || old;
    const now = auto ? 'auto' : 'own';
    if (now === this.shown) return;
    this.shown = now;
    this.note.innerHTML = auto
      ? `<h2>The train drives itself</h2><p>Press ${keycap('A')} when you want to drive.</p>`
      : `<h2>You are driving</h2><p>Stop with the front of the train at the 3C board.</p>${keyRow([['W', 'Power'], ['S', 'Brake'], ['E', 'Doors'], ['A', 'Autopilot']])}`;
  }

  finish(v: FreeTripEnd, done: () => void): void {
    this.done = done;
    const { opens } = v;
    const next = v.isNew ? 'Next comes a short first drive with Latha, who shows you the controls. ' : '';
    const later = opens ? `Your own trips earn points, and ${num(opens.points)} points open ${esc(opens.opens)}.` : 'This route is open to you already, so you can drive it at any time.';
    this.end.innerHTML = /* html */ `
      <div class="ff" role="dialog" aria-modal="true" aria-labelledby="free-title"><small>Your free trip is over</small><h2 id="free-title">${esc(v.from)} to ${esc(v.to)}</h2>
        <ul>${v.stops.map((s) => `<li><b>${esc(s.stationName)}</b>${v.autoStops.has(s.stationCode) ? '<span>autopilot</span>' : `<span>${s.missed ? 'missed' : `${Math.abs(s.stopErrorM).toFixed(1)} m from the board`}</span><i>${s.totalPts}</i>`}</li>`).join('')}</ul>
        <div class="ff-open"><b>A free trip brings no points</b><p>${next}${later}</p></div>
        ${button('home', 'Go to the home screen', 'main', true)}</div>`;
    this.note.hidden = true;
    this.end.hidden = false;
    this.keys.set(true);
    this.end.querySelector<HTMLElement>('.kc-btn')!.focus();
  }
}
