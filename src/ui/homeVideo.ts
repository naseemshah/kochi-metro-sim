// SPDX-License-Identifier: GPL-3.0-or-later
import type { WeatherMode } from '../types';

/** Where each kind of weather first fills the picture in public/video/home.mp4, in seconds. */
const CHAPTERS: Record<WeatherMode, number> = { day: 0, monsoon: 21.6, night: 33.9 };

/**
 * The recorded tour behind the launch menu. Until its first picture is there, and if the browser
 * cannot show it, the live 3D view stays visible underneath.
 */
export class HomeVideo {
  private readonly root = document.createElement('div');
  private readonly video = document.createElement('video');
  private readonly poster = new Image();
  /** People who ask for less motion or less data get the still picture. */
  private readonly stillOnly: boolean;
  private shown = true;
  private started = false;
  private hasPicture = false;

  constructor(container: HTMLElement) {
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData ?? false;
    this.stillOnly = saveData || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.root.id = 'home-video';
    this.root.className = 'pointer-events-none fixed inset-0 z-20 overflow-hidden opacity-0 transition-opacity duration-500';
    this.root.setAttribute('aria-hidden', 'true');
    for (const el of [this.poster, this.video]) {
      el.className = 'absolute inset-0 w-full h-full object-cover';
      this.root.appendChild(el);
    }
    this.poster.alt = '';
    const v = this.video;
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.style.opacity = '0';
    v.addEventListener('playing', () => {
      v.style.opacity = '1';
      this.reveal();
    });
    this.poster.addEventListener('load', () => this.reveal());
    container.appendChild(this.root);
  }

  /** Loads the pictures. Called once the game itself has loaded, so that it does not compete. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.poster.src = '/video/home-poster.jpg';
    if (this.stillOnly) return;
    for (const [src, type] of [
      ['/video/home-av1.mp4', 'video/mp4; codecs="av01.0.08M.08"'],
      ['/video/home.mp4', 'video/mp4; codecs="avc1.640028"'],
    ]) {
      const s = document.createElement('source');
      s.src = src;
      s.type = type;
      this.video.appendChild(s);
    }
    this.play();
  }

  /** True while the pictures fully hide the 3D view, which then need not be drawn. */
  get covers(): boolean {
    return this.shown && this.hasPicture && performance.now() - this.revealedAt > 600;
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    this.root.classList.toggle('hidden', !visible);
    if (!visible) this.video.pause();
    else if (this.started) this.play();
  }

  /** Jumps to a scene in the weather that was picked in the menu. */
  showWeather(w: WeatherMode): void {
    if (this.started && !this.stillOnly && this.video.readyState > 0) this.video.currentTime = CHAPTERS[w];
  }

  private revealedAt = 0;

  private reveal(): void {
    if (this.hasPicture) return;
    this.hasPicture = true;
    this.revealedAt = performance.now();
    this.root.classList.remove('opacity-0');
  }

  private play(): void {
    if (this.stillOnly) return;
    // Refused by some battery savers: the still picture stays
    this.video.play().catch(() => undefined);
  }
}
