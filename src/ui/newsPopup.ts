// SPDX-License-Identifier: GPL-3.0-or-later
//
// Announces a level that has just opened: its route and its challenges.
import { challenge } from '../challenges/registry';
import type { Level } from '../progress/levels';
import type { TripPick } from '../sim/tripPick';
import { KeyTrap, pictureOf } from './challengeKit';
import { button, esc } from './kit';

export class NewsPopup {
  private readonly root = document.createElement('div');
  private queue: Level[] = [];
  private back: HTMLElement | null = null;
  private act: { seen: (level: number) => void; go: (pick: TripPick) => void } = { seen: () => undefined, go: () => undefined };
  private readonly keys = new KeyTrap((e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    this.press('later');
  });

  constructor(container: HTMLElement) {
    this.root.id = 'news-popup';
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => {
      const what = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do;
      if (what) this.press(what);
    });
    container.appendChild(this.root);
  }

  /** One popup for each level, lowest first. `seen` is told of each as it comes up. */
  show(levels: readonly Level[], act: { seen: (level: number) => void; go: (pick: TripPick) => void }): void {
    if (!levels.length) return;
    if (this.root.hidden) this.back = document.activeElement as HTMLElement | null;
    this.act = act;
    this.queue = [...levels];
    this.draw();
    this.root.hidden = false;
    this.keys.set(true);
    this.root.querySelector<HTMLElement>('.kc-btn.main')!.focus();
  }

  private draw(): void {
    const l = this.queue[0];
    this.act.seen(l.n);
    const tile = (src: string, name: string, line: string): string => `<li><img src="${src}" alt=""><span><b>${esc(name)}</b><small>${esc(line)}</small></span></li>`;
    const list = l.challenges.map(challenge);
    this.root.innerHTML = /* html */ `
      <div class="np" role="dialog" aria-modal="true" aria-labelledby="np-title">
        <div class="np-picture"><img src="${l.picture}" alt=""><span class="np-level">Level ${l.n}</span></div>
        <div class="np-body"><h2 id="np-title">${esc(l.news.title)}</h2><p>${esc(l.news.text)}</p>
          <h3>${l.extra ? 'New to do' : list.length > 1 ? 'New challenges' : 'New challenge'}</h3>
          <ul>${list.map((c) => tile(pictureOf(c), c.name, c.line)).join('')}${l.extra ? tile('/challenges/rescue.webp', 'Muttom Yard', 'Take trains in and out of the depot') : ''}</ul>
          <div class="np-buttons">${button('go', l.news.go, 'main', true)}${button('later', this.queue.length > 1 ? 'Next' : 'Later', 'quiet', true)}</div></div>
      </div>`;
  }

  private press(what: string): void {
    const level = this.queue.shift();
    if (what === 'later' && this.queue.length) {
      this.draw();
      this.root.querySelector<HTMLElement>('.kc-btn.main')!.focus();
      return;
    }
    // Whoever drives off at once has still reached the levels after this one
    this.queue.forEach((l) => this.act.seen(l.n));
    this.root.hidden = true;
    this.keys.set(false);
    if (what === 'go' && level) this.act.go(level.routes[0]);
    else if (this.back?.isConnected) this.back.focus();
  }
}
