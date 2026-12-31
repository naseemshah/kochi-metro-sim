// SPDX-License-Identifier: GPL-3.0-or-later
//
// The pictures taken on a ride, up to six, to look at and to keep.
import { BTN_MAIN, BTN_QUIET, FOCUS, KeyTrap } from './challengeKit';

export interface AlbumActions {
  again: () => void;
  next: (() => void) | null;
  back: () => void;
}

export class AlbumCard {
  private readonly root = document.createElement('div');
  private back: () => void = () => undefined;
  private readonly keys = new KeyTrap((e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    this.back();
  });

  constructor(container: HTMLElement) {
    this.root.id = 'challenge-album';
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden items-end justify-center overflow-y-auto bg-gradient-to-t from-slate-950/85 to-slate-950/10 p-4 text-white sm:items-center';
    container.appendChild(this.root);
  }

  /** `pictures` are addresses of images. */
  show(name: string, pictures: readonly string[], points: number, act: AlbumActions): void {
    const close = (then: () => void) => (): void => {
      this.root.classList.replace('flex', 'hidden');
      this.keys.set(false);
      then();
    };
    this.back = close(act.back);
    const n = pictures.length;
    const grid = n
      ? `<ul class="mt-4 grid list-none gap-2.5 p-0 ${n === 1 ? '' : n === 2 || n === 4 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}">${pictures.map((src, i) => `
          <li class="group relative overflow-hidden rounded-xl bg-slate-800"><img src="${src}" alt="Picture ${i + 1}" class="block aspect-video w-full object-cover" />
          <a href="${src}" download="diwali-sky-${i + 1}.jpg" class="absolute bottom-1.5 right-1.5 rounded-lg bg-slate-950/80 px-2.5 py-1 text-xs font-bold text-white no-underline hover:bg-slate-950 ${FOCUS}">Save<span class="sr-only"> picture ${i + 1}</span></a></li>`).join('')}</ul>`
      : '<p class="mt-2 text-base text-slate-100">You took no pictures. Press P next time, when the sky is at its best.</p>';
    this.root.innerHTML = /* html */ `
      <div role="dialog" aria-modal="true" aria-labelledby="album-title" class="glass-pill-light w-full ${n > 1 ? 'max-w-3xl' : 'max-w-lg'} rounded-2xl p-5 sm:p-6">
        <p class="flex justify-between gap-4 text-sm font-bold text-teal-100"><span>${name}</span>${points ? `<span class="text-base text-emerald-300">+${points} points</span>` : ''}</p>
        <h2 id="album-title" class="text-2xl font-black leading-tight">${n ? 'Your album' : 'Ernakulam South'}</h2>
        ${grid}
        <div class="mt-5 flex flex-wrap gap-2">
          <button data-again class="${BTN_MAIN} flex-1">Ride again</button>
          ${act.next ? `<button data-next class="${BTN_QUIET}">Next challenge</button>` : ''}
          <button data-back class="${BTN_QUIET}">Back to challenges</button>
        </div>
      </div>`;
    const on = (sel: string, run: () => void): void => void this.root.querySelector(sel)?.addEventListener('click', run);
    on('[data-again]', close(act.again));
    if (act.next) on('[data-next]', close(act.next));
    on('[data-back]', () => this.back());
    this.root.classList.replace('hidden', 'flex');
    this.keys.set(true);
    this.root.querySelector<HTMLElement>('[data-again]')!.focus();
  }
}
