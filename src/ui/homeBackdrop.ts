// SPDX-License-Identifier: GPL-3.0-or-later
import type { WeatherMode } from '../types';

const MODES: readonly WeatherMode[] = ['day', 'night', 'day-rain', 'night-rain'];

/** The dry day in three widths. index.html fetches the first picture early, by the same list. */
const TRAIN_WIDTHS = '/home/train-day-1920.webp 1920w, /home/train-day-2560.webp 2560w, /home/train-day.webp 3840w';
/** The pictures are 16:9 and cover the page, so a tall window needs a wider one than itself. */
const TRAIN_SIZES = 'max(100vw, 177.78vh)';

/**
 * The picture behind the first screen, in the picked weather: a train on the viaduct on a dry day, else the
 * Periyar at Aluva, taken in the game. Until one is there the page's own plain sky stays visible underneath,
 * or the live 3D view once that has been drawn.
 */
export class HomeBackdrop {
  private readonly root = document.createElement('div');
  private readonly pictures = new Map<WeatherMode, HTMLImageElement>();
  /** Upright phones get a narrow cut of each picture, a fraction of the download. */
  private readonly cut = window.matchMedia('(max-width: 700px) and (orientation: portrait)').matches ? '-phone' : '';
  /** On phones and tablets a picture is only fetched once its weather is picked. */
  private readonly sparing = this.cut !== '' || window.matchMedia('(pointer: coarse)').matches;
  private shown = true;
  private started = false;
  private settle!: () => void;
  /** Resolves once the first picture is up, or has turned out to be missing. */
  readonly ready = new Promise<void>((r) => (this.settle = r));
  private weather: WeatherMode = 'day';
  /** When the picture had fully faded in; Infinity until then. */
  private coveredAt = Infinity;

  constructor(container: HTMLElement) {
    this.root.id = 'home-backdrop';
    this.root.setAttribute('aria-hidden', 'true');
    container.appendChild(this.root);
  }

  /** Loads the picked picture, then on computers the others, so that a change of weather is instant. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.show();
    const rest = (): void => {
      this.settle();
      if (!this.sparing) MODES.forEach((m) => this.picture(m));
    };
    const first = this.picture(this.weather);
    if (first.complete) rest();
    else for (const e of ['load', 'error']) first.addEventListener(e, rest, { once: true });
  }

  /** True while the picture fully hides the 3D view, which then need not be drawn. */
  get covers(): boolean {
    return this.shown && performance.now() > this.coveredAt;
  }

  /** The picture that is up, for the loader to show blurred; null while there is none. */
  get picked(): string | null {
    const img = this.pictures.get(this.weather);
    return img?.naturalWidth ? img.currentSrc : null;
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    this.root.classList.toggle('hidden', !visible);
  }

  setWeather(w: WeatherMode): void {
    this.weather = w;
    if (this.started) this.show();
  }

  private picture(m: WeatherMode): HTMLImageElement {
    let img = this.pictures.get(m);
    if (!img) {
      img = new Image();
      img.alt = '';
      img.addEventListener('load', () => this.show());
      if (m !== 'day') img.src = `/home/river-${m}${this.cut}.jpg`;
      else if (this.cut) img.src = '/home/train-day-phone.webp';
      else {
        img.sizes = TRAIN_SIZES;
        img.srcset = TRAIN_WIDTHS;
      }
      // Those for later leave the line to the game
      if (m !== this.weather) img.fetchPriority = 'low';
      this.pictures.set(m, img);
      this.root.appendChild(img);
    }
    return img;
  }

  private show(): void {
    const next = this.picture(this.weather);
    // Keep the last picture up until the new one can replace it
    if (!next.complete || !next.naturalWidth) return;
    // The first picture is there at once, so the 3D view does not show as the loader fades
    const first = this.coveredAt === Infinity;
    if (!next.classList.contains('on')) {
      next.style.transition = first ? 'none' : '';
      // The new picture fades in over the last one, so the 3D view never shows through
      for (const img of this.pictures.values()) {
        img.classList.toggle('under', img.classList.contains('on'));
        img.classList.toggle('on', img === next);
      }
    }
    if (first) this.coveredAt = performance.now();
  }
}
