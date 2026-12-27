// SPDX-License-Identifier: GPL-3.0-or-later
//
// Short stories told over the live 3D scene. The reader moves on; nothing moves on by itself.
import type { StoryShot } from '../challenges/types';
import { BTN_MAIN, BTN_QUIET, KeyTrap } from './challengeKit';

export class StoryPlayer {
  private readonly root = document.createElement('div');
  private readonly keys = new KeyTrap((e) => this.onKey(e));
  private shots: StoryShot[] = [];
  private i = 0;
  private lastLabel = '';
  private done: () => void = () => undefined;
  private turn = 0;

  /** `onShot` sets the scene for a shot; it runs while the picture is dark. */
  constructor(container: HTMLElement, private readonly onShot: (shot: StoryShot) => void) {
    this.root.id = 'story-player';
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden text-white';
    this.root.innerHTML = /* html */ `
      <div data-dark class="absolute inset-0 bg-black transition-opacity duration-300"></div>
      <div class="absolute inset-x-0 top-0 mx-auto flex max-w-3xl items-center gap-3 p-4">
        <div data-bars class="flex flex-1 gap-1.5" role="img"></div>
        <button data-skip class="${BTN_QUIET} !bg-slate-950/70 !py-1.5">Skip</button>
      </div>
      <div class="absolute inset-x-0 bottom-0 bg-slate-950/85 px-5 pb-6 pt-5">
        <div class="mx-auto flex max-w-3xl flex-wrap items-end justify-between gap-4">
          <div data-lines aria-live="polite" class="min-h-[4.2rem] min-w-[15rem] flex-1 text-lg font-semibold leading-snug sm:text-xl"></div>
          <div class="flex gap-2"><button data-prev class="${BTN_QUIET}">Back</button><button data-next class="${BTN_MAIN} min-w-24"></button></div>
        </div>
      </div>`;
    this.q('[data-skip]').addEventListener('click', () => this.finish());
    this.q('[data-prev]').addEventListener('click', () => this.go(this.i - 1));
    this.q('[data-next]').addEventListener('click', () => this.go(this.i + 1));
    container.appendChild(this.root);
  }

  private q(sel: string): HTMLElement {
    return this.root.querySelector(sel)!;
  }

  play(shots: StoryShot[], lastLabel: string, done: () => void): void {
    this.shots = shots;
    this.lastLabel = lastLabel;
    this.done = done;
    this.root.classList.remove('hidden');
    this.q('[data-dark]').style.opacity = '1';
    this.keys.set(true);
    this.go(0);
  }

  hide(): void {
    this.turn++;
    this.root.classList.add('hidden');
    this.keys.set(false);
  }

  private finish(): void {
    this.hide();
    this.done();
  }

  private go(i: number): void {
    if (i < 0) return;
    if (i >= this.shots.length) return this.finish();
    this.i = i;
    const shot = this.shots[i];
    const turn = ++this.turn;
    const dark = this.q('[data-dark]');
    dark.style.opacity = '1';
    this.q('[data-lines]').innerHTML = shot.lines.map((l) => `<p>${l}</p>`).join('');
    const bars = this.q('[data-bars]');
    bars.setAttribute('aria-label', `Part ${i + 1} of ${this.shots.length}`);
    bars.innerHTML = this.shots.map((_, k) => `<span class="h-1 flex-1 rounded-full ${k <= i ? 'bg-teal-300' : 'bg-white/35'}"></span>`).join('');
    this.q('[data-prev]').classList.toggle('invisible', i === 0);
    const next = this.q('[data-next]');
    next.textContent = i === this.shots.length - 1 ? this.lastLabel : 'Next';
    next.focus({ preventScroll: true });
    window.setTimeout(() => {
      if (turn !== this.turn) return;
      this.onShot(shot);
      // Two frames, so the new place is drawn before the light comes back
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (turn === this.turn) dark.style.opacity = '0';
      }));
    }, 300);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return e.preventDefault();
    const onButton = document.activeElement instanceof HTMLButtonElement && this.root.contains(document.activeElement);
    if (e.key === 'Escape') this.finish();
    else if (e.key === 'ArrowRight') this.go(this.i + 1);
    else if (e.key === 'ArrowLeft') this.go(this.i - 1);
    else if ((e.key === ' ' || e.key === 'Enter') && !onButton) this.go(this.i + 1);
    else return;
    e.preventDefault();
  }
}
