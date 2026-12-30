// SPDX-License-Identifier: GPL-3.0-or-later
//
// What Diwali Sky puts on the screen: a few buttons, the name of the place, and fingers and mouse on
// the picture. All of it goes for a moment while a picture is taken.
import { PHONE, viewPoint, viewSize } from '../phone';
import { FOCUS } from './challengeKit';

export interface DiwaliBarActions {
  view: () => void;
  photo: () => void;
  driver: () => void;
  sound: () => void;
  leave: () => void;
  /** Dragged by so many pixels. */
  drag: (dx: number, dy: number) => void;
  /** A tap on the picture, from -1 to 1 each way. */
  tap: (x: number, y: number) => void;
}

export interface DiwaliBarState {
  view: string;
  auto: boolean;
  soft: boolean;
  pictures: number;
  place: string;
  /** The usual HUD is up, so the bar keeps out of its way. */
  driving: boolean;
}

const BTN = `pointer-events-auto cursor-pointer rounded-xl px-3 py-2 text-left text-[13px] font-bold leading-tight text-white transition hover:bg-white/15 ${FOCUS}`;
const KEY = PHONE ? 'hidden' : 'ml-1.5 rounded bg-white/15 px-1 py-px font-mono text-[11px] font-normal';

export class DiwaliBar {
  private readonly root = document.createElement('div');
  private readonly bar: HTMLElement;
  private readonly place: HTMLElement;
  private readonly shutter: HTMLElement;
  private drawn = '';
  private placeShown = '';
  private timer = 0;
  private on = false;
  private held: { id: number; x: number; y: number; x0: number; y0: number; moved: boolean } | null = null;

  constructor(container: HTMLElement, canvas: HTMLCanvasElement, private readonly act: DiwaliBarActions) {
    this.root.id = 'diwali-bar';
    this.root.className = 'pointer-events-none fixed inset-0 z-[11] hidden text-white';
    this.root.innerHTML = /* html */ `
      <div data-shutter class="absolute inset-0 bg-black opacity-0 transition-opacity duration-150"></div>
      <p data-place role="status" class="absolute inset-x-0 bottom-36 text-center text-lg font-bold opacity-0 transition-opacity duration-700 [text-shadow:0_1px_8px_rgba(0,0,0,.9)]"></p>
      <div data-bar class="absolute flex w-max max-w-[96%] flex-wrap justify-center gap-0.5 rounded-2xl glass-pill p-1">
        <button data-do="view" class="${BTN}"></button>
        <button data-do="photo" class="${BTN}"></button>
        <button data-do="driver" class="${BTN}"></button>
        <button data-do="sound" class="${BTN}"></button>
        <button data-do="leave" class="${BTN}">Leave</button>
      </div>`;
    this.bar = this.root.querySelector('[data-bar]')!;
    this.place = this.root.querySelector('[data-place]')!;
    this.shutter = this.root.querySelector('[data-shutter]')!;
    this.root.querySelectorAll<HTMLButtonElement>('[data-do]').forEach((b) => b.addEventListener('click', () => {
      this.act[b.dataset.do as 'view' | 'photo' | 'driver' | 'sound' | 'leave']();
      // Space and Enter belong to the train
      b.blur();
    }));
    container.appendChild(this.root);

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.on || this.held || e.button !== 0) return;
      const p = viewPoint(e);
      this.held = { id: e.pointerId, ...p, x0: p.x, y0: p.y, moved: false };
    });
    window.addEventListener('pointermove', (e) => {
      const h = this.held;
      if (!h || h.id !== e.pointerId) return;
      const p = viewPoint(e);
      if (Math.hypot(p.x - h.x0, p.y - h.y0) > 8) h.moved = true;
      if (h.moved) this.act.drag(p.x - h.x, p.y - h.y);
      h.x = p.x;
      h.y = p.y;
    });
    window.addEventListener('pointerup', (e) => {
      const h = this.held;
      if (!h || h.id !== e.pointerId) return;
      this.held = null;
      if (h.moved || !this.on) return;
      const [w, tall] = viewSize();
      this.act.tap((h.x / w) * 2 - 1, 1 - (h.y / tall) * 2);
    });
    window.addEventListener('pointercancel', () => { this.held = null; });
  }

  setVisible(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.held = null;
    this.placeShown = '';
    this.place.style.opacity = '0';
    this.root.classList.toggle('hidden', !on);
  }

  update(s: DiwaliBarState): void {
    if (s.place !== this.placeShown) {
      this.placeShown = s.place;
      window.clearTimeout(this.timer);
      this.place.style.opacity = '0';
      if (s.place) {
        this.place.textContent = s.place;
        this.place.style.opacity = '1';
        this.timer = window.setTimeout(() => { this.place.style.opacity = '0'; }, 4500);
      }
    }
    const key = JSON.stringify([s.view, s.auto, s.soft, s.pictures, s.driving]);
    if (key === this.drawn) return;
    this.drawn = key;
    const set = (name: string, text: string, k: string): void => {
      this.root.querySelector(`[data-do="${name}"]`)!.innerHTML = `${text}<kbd class="${KEY}">${k}</kbd>`;
    };
    set('view', s.view, 'C');
    set('photo', `Picture ${s.pictures}/6`, 'P');
    set('driver', s.auto ? 'Take the lever' : 'Give back the lever', 'A');
    this.root.querySelector('[data-do="sound"]')!.textContent = s.soft ? 'Bangs: soft' : 'Bangs: full';
    // Over the desk the bar would hide the displays
    Object.assign(this.bar.style, s.driving
      ? { left: '50%', bottom: '', top: 'var(--over-desk, 8.6rem)', transform: 'translateX(-50%)' }
      : { left: '50%', top: '', bottom: '1.4rem', transform: 'translateX(-50%)' });
  }

  /** A blink, dark and never white. */
  blink(): void {
    this.shutter.style.transitionDuration = '0ms';
    this.shutter.style.opacity = '0.75';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      this.shutter.style.transitionDuration = '350ms';
      this.shutter.style.opacity = '0';
    }));
  }
}
