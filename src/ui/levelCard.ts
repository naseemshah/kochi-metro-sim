// SPDX-License-Identifier: GPL-3.0-or-later
//
// How far the player is: the level, the points and what the next level opens.
import type { ProgressStore } from '../progress/store';
import { bar, esc, num } from './kit';

const POINTS: ReadonlyArray<readonly [string, string]> = [
  ['Up to 100', 'for each station stop'],
  ['Half', 'when you repeat a stop'],
  ['50', 'for each easy goal'],
  ['300 to 600', 'for a challenge medal'],
  ['0', 'for stops the autopilot makes'],
];

/** The words of the card, also used on the challenges page. */
export function levelWords(p: ProgressStore): { points: string; next: string } {
  const { next } = p;
  return next
    ? { points: `${num(p.points)} of ${num(next.points)} points`, next: `${num(next.points - p.points)} more opens ${next.opens}` }
    : { points: `${num(p.points)} points`, next: 'Every route is open' };
}

const inside = (p: ProgressStore, gap: boolean): string => {
  const w = levelWords(p);
  return `<span class="lc-top"><b class="${gap ? 'gap' : ''}">Level ${p.level}</b><b>${esc(w.points)}</b></span>${bar(p.share(), 'Points to the next level')}<span class="lc-next">${esc(w.next)}</span>`;
};

export const levelBox = (p: ProgressStore): string => `<div class="level-card">${inside(p, false)}</div>`;

/** The card on the home screen: it leads to the levels, and explains the points. */
export class LevelCard {
  readonly root = document.createElement('div');

  constructor(private readonly progress: ProgressStore, onOpen: () => void) {
    this.root.id = 'home-level';
    this.root.innerHTML = /* html */ `
      <button type="button" class="level-card" data-open></button>
      <button type="button" class="lc-help" aria-label="How you earn points" aria-describedby="lc-tip">?</button>
      <div id="lc-tip" role="tooltip" class="lc-tip"><b>How you earn points</b>${POINTS.map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</div>`;
    this.root.querySelector('[data-open]')!.addEventListener('click', onOpen);
    const help = this.root.querySelector<HTMLElement>('.lc-help')!;
    const show = (on: boolean): void => void this.root.classList.toggle('explain', on);
    help.addEventListener('pointerenter', () => show(true));
    help.addEventListener('pointerleave', () => show(document.activeElement === help));
    help.addEventListener('focus', () => show(true));
    help.addEventListener('blur', () => show(false));
    help.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') show(false);
    });
    this.refresh();
  }

  refresh(): void {
    this.root.querySelector('[data-open]')!.innerHTML = inside(this.progress, true);
  }
}
