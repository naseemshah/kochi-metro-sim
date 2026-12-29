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
  private readonly planEl: SVGElement;
  private readonly bladeEl: SVGPathElement;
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
      <svg data-plan viewBox="0 0 224 50" class="mt-2 block w-full" fill="none" stroke-width="3.5" stroke-linecap="round" aria-hidden="true">
        <path data-leg="blue" d="M92 38H172" />
        <path data-leg="pink" d="M92 29C112 20 122 12 142 12H160" />
        <path data-entry d="M22 38H60" class="stroke-white" />
        <path data-blade class="stroke-white" />
        <path d="M4 33h12l4 5-4 5H4z" class="fill-white" stroke="none" />
        <g stroke="none" class="fill-slate-200" font-size="10.5" font-weight="700"><text x="179" y="41.5">Aluva</text><text x="167" y="15.5">Infopark</text></g>
      </svg>
      <div data-row class="mt-2.5 grid gap-1.5">
        <button data-line="blue">Blue Line to Aluva (1)</button>
        <button data-line="pink">Pink Line to Infopark (2)</button>
      </div>`;
    this.textEl = this.root.querySelector('[data-text]')!;
    this.stateEl = this.root.querySelector('[data-state]')!;
    this.rowEl = this.root.querySelector('[data-row]')!;
    this.planEl = this.root.querySelector('[data-plan]')!;
    this.bladeEl = this.root.querySelector('[data-blade]')!;
    this.root.querySelectorAll<HTMLButtonElement>('[data-line]').forEach((b) => {
      b.addEventListener('click', () => {
        onChoose(b.dataset.line as JlnLine);
        b.blur();
      });
    });
    container.appendChild(this.root);
  }

  /** `points` is where the points at JLN Stadium lie: 0 for Aluva, 1 for Infopark. */
  update(state: RouteCardState | null, points: number): void {
    if (state?.choice) this.bladeEl.setAttribute('d', `M60 38L88 ${(38 - points * 7.5).toFixed(1)}`);
    const key = JSON.stringify(state);
    if (key === this.shown) return;
    this.shown = key;
    this.root.classList.toggle('hidden', !state);
    if (!state) return;
    this.textEl.textContent = state.text;
    this.stateEl.textContent = state.moving ? 'Points moving. Hold at the red signal.' : 'Points set and locked.';
    this.stateEl.className = `mt-1 text-xs leading-snug ${state.moving ? 'text-red-300' : 'text-emerald-300'}`;
    this.planEl.classList.toggle('hidden', !state.choice);
    this.root.querySelectorAll<SVGPathElement>('[data-leg]').forEach((p) => {
      const set = p.dataset.leg === state.choice;
      p.setAttribute('class', !set ? 'stroke-white/25' : state.moving ? 'stroke-red-300' : 'stroke-emerald-300');
    });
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
