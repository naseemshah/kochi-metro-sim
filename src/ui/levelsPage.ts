// SPDX-License-Identifier: GPL-3.0-or-later
//
// All five levels side by side: what each opens and what it takes.
import { challenge } from '../challenges/registry';
import { LEVELS } from '../progress/levels';
import type { ProgressStore } from '../progress/store';
import { KeyTrap } from './challengeKit';
import { LOCK, TICK, esc, icon, num } from './kit';

export class LevelsPage {
  private readonly root = document.createElement('div');
  private back: HTMLElement | null = null;
  private readonly keys = new KeyTrap((e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.hide();
    }
  });

  constructor(container: HTMLElement, private readonly progress: ProgressStore) {
    this.root.id = 'levels-page';
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-back]')) this.hide();
    });
    container.appendChild(this.root);
  }

  show(): void {
    const p = this.progress;
    const share = (p.level - 1 + (p.next ? p.share() : 0)) / (LEVELS.length - 1);
    this.root.innerHTML = /* html */ `
      <div class="lp">
        <header><div><button type="button" data-back class="lp-back">Back to home</button><h1>Levels</h1></div>
          <p>${num(p.points)} points, ${p.next ? `${num(p.next.points - p.points)} to Level ${p.next.n}` : 'every route is open'}</p></header>
        <div class="lp-line" aria-hidden="true"><i style="width:${Math.min(1, share) * 80}%"></i>${LEVELS.map((l) => `<span class="${l.n <= p.level ? 'on' : ''}"></span>`).join('')}</div>
        <ol>${LEVELS.map((l) => {
          const open = l.n <= p.level;
          const names = l.challenges.map((id) => challenge(id).name);
          return `<li class="${open ? 'open' : ''}"><img src="${l.picture}" alt="">
            <div class="lp-text"><span class="lp-small">Level ${l.n}, Phase ${l.phase}</span><h2>${esc(l.name)}</h2><p>${esc(l.about)}</p>
              <span class="lp-small bold">${names.length > 1 ? 'Challenges' : 'Challenge'}</span>${names.map((n) => `<p>${esc(n)}</p>`).join('')}${l.extra ? `<p>${esc(l.extra)}</p>` : ''}
              <div class="lp-state">${icon(open ? TICK : LOCK, 18, open ? 3 : 2.2)}<span>${open ? 'Open now' : `${num(l.points)} points`}</span></div></div></li>`;
        }).join('')}</ol>
      </div>`;
    this.back = document.activeElement as HTMLElement | null;
    this.root.hidden = false;
    this.root.scrollTop = 0;
    this.keys.set(true);
    this.root.querySelector<HTMLElement>('[data-back]')!.focus();
  }

  hide(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.keys.set(false);
    this.back?.focus();
  }
}
