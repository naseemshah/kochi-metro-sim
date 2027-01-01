// SPDX-License-Identifier: GPL-3.0-or-later
//
// What really happened, after a challenge that tells of something real: a few quiet words, then the facts
// and where each of them comes from.
import { SOURCES } from '../challenges/registry';
import type { TrueStory } from '../challenges/types';
import { BTN_MAIN, FOCUS, KeyTrap } from './challengeKit';

export class FactsCard {
  private readonly root = document.createElement('div');
  private done: () => void = () => undefined;
  private readonly keys = new KeyTrap((e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    this.done();
  });

  constructor(container: HTMLElement) {
    this.root.id = 'challenge-facts';
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden overflow-y-auto bg-slate-950/78 p-4 text-white';
    container.appendChild(this.root);
  }

  show(t: TrueStory, done: () => void): void {
    this.done = () => {
      this.hide();
      done();
    };
    const facts = t.facts.map(({ text, source }) => {
      const s = SOURCES.find((x) => x.n === source)!;
      return `<li>${text} <a href="${s.url}" target="_blank" rel="noopener noreferrer" class="rounded font-bold text-teal-300 underline-offset-2 hover:text-teal-200 hover:underline ${FOCUS}">${s.title.split(',')[0]}</a></li>`;
    });
    this.root.innerHTML = /* html */ `
      <div role="dialog" aria-modal="true" aria-labelledby="facts-words" class="mx-auto flex min-h-full w-full max-w-[720px] flex-col justify-center gap-6">
        <div id="facts-words" class="text-xl font-semibold leading-snug sm:text-2xl">${t.words.map((w) => `<p>${w}</p>`).join('')}</div>
        <section class="glass-pill-light rounded-2xl p-5 sm:p-6">
          <h2 class="text-lg font-extrabold">What is true</h2>
          <ul class="mt-3 list-disc space-y-2 pl-5 text-[15px] leading-normal text-slate-100">${facts.join('')}</ul>
          <button data-go class="${BTN_MAIN} mt-5 min-h-11 min-w-40">Go on</button>
        </section>
      </div>`;
    const go = this.root.querySelector<HTMLElement>('[data-go]')!;
    go.addEventListener('click', () => this.done());
    this.root.classList.remove('hidden');
    this.root.scrollTop = 0;
    this.keys.set(true);
    go.focus({ preventScroll: true });
  }

  hide(): void {
    this.root.classList.add('hidden');
    this.keys.set(false);
  }
}
