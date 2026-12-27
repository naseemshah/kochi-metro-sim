// SPDX-License-Identifier: GPL-3.0-or-later
import type { JlnLine } from '../sim/trips';

export interface RouteCardState {
  /** What is set now, in the driver's words. */
  text: string;
  /** Points still moving: the starter signal is red. */
  moving: boolean;
  /** Set where the driver may choose the line; null where the card only reports the route. */
  choice: JlnLine | null;
}

/** Shows the route that is set, and at JLN Stadium lets the driver choose the line. */
export class RouteCard {
  private readonly root: HTMLElement;
  private readonly textEl: HTMLElement;
  private readonly stateEl: HTMLElement;
  private readonly rowEl: HTMLElement;
  private shown = '';

  constructor(container: HTMLElement, onChoose: (line: JlnLine) => void) {
    this.root = document.createElement('div');
    this.root.id = 'route-card';
    this.root.className =
      'pointer-events-auto fixed right-4 top-36 z-[9] hidden w-64 max-w-[62vw] glass-pill rounded-2xl px-4 py-3';
    this.root.innerHTML = /* html */ `
      <div class="text-xs font-bold text-teal-300">Route set</div>
      <div data-text class="mt-1 text-sm font-bold leading-snug text-white"></div>
      <div data-state class="mt-1 text-xs leading-snug"></div>
      <div data-row class="mt-2.5 grid gap-1.5">
        <button data-line="blue">Blue Line to Aluva (1)</button>
        <button data-line="pink">Pink Line to Infopark (2)</button>
      </div>`;
    this.textEl = this.root.querySelector('[data-text]')!;
    this.stateEl = this.root.querySelector('[data-state]')!;
    this.rowEl = this.root.querySelector('[data-row]')!;
    this.root.querySelectorAll<HTMLButtonElement>('[data-line]').forEach((b) => {
      b.addEventListener('click', () => {
        onChoose(b.dataset.line as JlnLine);
        b.blur();
      });
    });
    container.appendChild(this.root);
  }

  update(state: RouteCardState | null): void {
    const key = JSON.stringify(state);
    if (key === this.shown) return;
    this.shown = key;
    this.root.classList.toggle('hidden', !state);
    if (!state) return;
    this.textEl.textContent = state.text;
    this.stateEl.textContent = state.moving ? 'Points moving. Hold at the red signal.' : 'Points set and locked.';
    this.stateEl.className = `mt-1 text-xs leading-snug ${state.moving ? 'text-red-300' : 'text-emerald-300'}`;
    this.rowEl.classList.toggle('hidden', !state.choice);
    this.rowEl.classList.toggle('grid', !!state.choice);
    this.root.querySelectorAll<HTMLButtonElement>('[data-line]').forEach((b) => {
      const on = b.dataset.line === state.choice;
      b.setAttribute('aria-pressed', String(on));
      b.className = `cursor-pointer rounded-lg px-3 py-2 text-left text-xs font-bold transition ${
        on ? 'bg-teal-400 text-slate-950' : 'bg-white/10 text-white hover:bg-white/20'
      }`;
    });
  }
}
