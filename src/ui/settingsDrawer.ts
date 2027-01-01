// SPDX-License-Identifier: GPL-3.0-or-later
import type { CameraMode, GraphicsQuality, GraphicsSettings, TrainsetInfo, WeatherMode } from '../types';
import type { AnnouncementLangMode } from '../audio/announcements';
import { isNight, isRain, weatherOf } from '../sim/weather';

export interface SettingsCallbacks {
  onChangeWeather: (w: WeatherMode) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeAnnouncementMode: (mode: AnnouncementLangMode) => void;
  onChangeGraphics: (g: GraphicsSettings) => void;
  onOpenMap: () => void;
  onRestart: () => void;
  onBackToLaunch: () => void;
}

type TabKey = 'graphics' | 'general' | 'controls';

/**
 * Tabbed frosted-glass settings drawer inspired by modern web driving sims:
 * Graphics (presets, Power Saver, FPS cap, detail distance, shadows),
 * General (weather, camera, assigned trainset, PA mode), and Controls (keybinds).
 */
export class SettingsDrawer {
  private weather: WeatherMode = 'day';
  readonly root: HTMLElement;
  private isOpen = false;
  private activeTab: TabKey = 'graphics';
  private graphics: GraphicsSettings;
  private assignedEl!: HTMLElement;
  private cb: SettingsCallbacks;

  constructor(container: HTMLElement, initialGraphics: GraphicsSettings, announcements: AnnouncementLangMode, cb: SettingsCallbacks) {
    this.graphics = { ...initialGraphics };
    this.cb = cb;

    this.root = document.createElement('div');
    this.root.className = 'fixed inset-0 z-40 pointer-events-none hidden';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);
    this.assignedEl = this.root.querySelector('#settings-trainset-label')!;
    this.root.querySelector<HTMLSelectElement>('#settings-pa-mode')!.value = announcements;
    this.bind();
    this.refreshGraphicsUI();
    this.refreshTabUI();
  }

  private template(): string {
    return /* html */ `
      <div id="settings-backdrop" class="pointer-events-auto absolute inset-0 bg-black/45 backdrop-blur-[2px]"></div>
      <aside class="pointer-events-auto absolute top-0 right-0 h-full w-84 max-w-[92vw] glass-pill-light border-l border-white/15 p-5 flex flex-col gap-3.5 overflow-y-auto slim-scroll">
        <div class="flex items-center justify-between">
          <h3 class="text-base font-extrabold text-white tracking-wide">Settings</h3>
          <button id="settings-close" class="cursor-pointer w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center text-lg leading-none">×</button>
        </div>

        <!-- Tabs -->
        <div class="grid grid-cols-3 gap-1 bg-black/35 rounded-xl p-1 text-[11px] font-bold">
          <button data-tab="graphics" class="cursor-pointer py-1.5 rounded-lg transition">Graphics</button>
          <button data-tab="general" class="cursor-pointer py-1.5 rounded-lg transition">General</button>
          <button data-tab="controls" class="cursor-pointer py-1.5 rounded-lg transition">Controls</button>
        </div>

        <!-- GRAPHICS TAB -->
        <div data-pane="graphics" class="flex flex-col gap-3">
          <div>
            <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">Picture Quality</div>
            <div class="flex flex-col gap-1.5">
              <button data-q="performance" class="cursor-pointer text-left rounded-xl p-2.5 border transition">
                <div class="text-xs font-extrabold text-white">Performance</div>
                <div class="text-[10px] text-slate-300/80">Smooth on integrated GPUs & laptops</div>
              </button>
              <button data-q="balanced" class="cursor-pointer text-left rounded-xl p-2.5 border transition">
                <div class="text-xs font-extrabold text-white">Balanced</div>
                <div class="text-[10px] text-slate-300/80">Crisp shadows & PBR reflections</div>
              </button>
              <button data-q="ultra" class="cursor-pointer text-left rounded-xl p-2.5 border transition">
                <div class="text-xs font-extrabold text-white">Ultra</div>
                <div class="text-[10px] text-slate-300/80">Full resolution, soft 2K shadows & max view</div>
              </button>
            </div>
          </div>

          <label class="flex items-center justify-between rounded-xl bg-black/30 border border-white/10 px-3 py-2 cursor-pointer">
            <div>
              <div class="text-xs font-bold text-white">Power Saver</div>
              <div class="text-[10px] text-slate-400">Caps at 30 FPS for cooler laptops</div>
            </div>
            <input id="g-powersaver" type="checkbox" class="accent-teal-400 w-4 h-4 cursor-pointer" />
          </label>

          <label class="flex items-center justify-between rounded-xl bg-black/30 border border-white/10 px-3 py-2 cursor-pointer">
            <span class="text-xs font-bold text-white">Sun Shadows</span>
            <input id="g-shadows" type="checkbox" class="accent-teal-400 w-4 h-4 cursor-pointer" />
          </label>

          <label class="flex items-center justify-between rounded-xl bg-black/30 border border-white/10 px-3 py-2 cursor-pointer">
            <div>
              <div class="text-xs font-bold text-white">Automatic Resolution</div>
              <div class="text-[10px] text-slate-400">A softer picture when the game runs slowly</div>
            </div>
            <input id="g-autores" type="checkbox" class="accent-teal-400 w-4 h-4 cursor-pointer" />
          </label>

          <div>
            <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">Max FPS Cap</div>
            <div class="grid grid-cols-6 gap-1 bg-black/35 rounded-xl p-1 text-[11px] font-bold">
              <button data-fps="30" class="cursor-pointer py-1.5 rounded-lg transition">30</button>
              <button data-fps="45" class="cursor-pointer py-1.5 rounded-lg transition">45</button>
              <button data-fps="60" class="cursor-pointer py-1.5 rounded-lg transition">60</button>
              <button data-fps="90" class="cursor-pointer py-1.5 rounded-lg transition">90</button>
              <button data-fps="120" class="cursor-pointer py-1.5 rounded-lg transition">120</button>
              <button data-fps="0" class="cursor-pointer py-1.5 rounded-lg transition" title="Unlimited">∞</button>
            </div>
          </div>

          <div>
            <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">
              <span>Detail Distance</span>
              <span id="g-detail-val" class="text-white tabular-nums">100%</span>
            </div>
            <input id="g-detail" type="range" min="50" max="150" step="10" class="w-full accent-teal-400 cursor-pointer" />
          </div>
        </div>

        <!-- GENERAL TAB -->
        <div data-pane="general" class="hidden flex-col gap-3">
          <div>
            <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">Weather / Time</div>
            <div class="grid grid-cols-3 gap-1.5 bg-black/35 rounded-xl p-1">
              <button data-sky="day" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Day</button>
              <button data-sky="night" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Night</button>
              <button data-rain aria-pressed="false" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Rain</button>
            </div>
          </div>

          <div>
            <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">Camera View</div>
            <div class="grid grid-cols-3 gap-1.5 bg-black/35 rounded-xl p-1">
              <button data-sc="cab" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Cab</button>
              <button data-sc="chase" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Chase</button>
              <button data-sc="trackside" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Track</button>
            </div>
          </div>

          <div class="rounded-xl bg-black/30 border border-white/10 px-3 py-2 flex items-center justify-between">
            <span class="text-[10px] font-bold uppercase tracking-widest text-teal-300">Current Trainset</span>
            <span id="settings-trainset-label" class="text-xs font-extrabold text-white">—</span>
          </div>

          <div>
            <label for="settings-pa-mode" class="block text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">Announcements</label>
            <select id="settings-pa-mode" class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-xs font-semibold text-white cursor-pointer outline-none focus:border-teal-400">
              <option value="ml" class="bg-slate-900">Malayalam only</option>
              <option value="ml_en" class="bg-slate-900">English + Malayalam</option>
              <option value="ml_en_hi" class="bg-slate-900">English + Malayalam + Hindi</option>
              <option value="off" class="bg-slate-900">Off</option>
            </select>
          </div>

          <button id="settings-open-map" class="cursor-pointer w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-teal-200 font-bold text-xs border border-teal-400/25">
            Open Interactive Corridor Map
          </button>
        </div>

        <!-- CONTROLS TAB -->
        <div data-pane="controls" class="hidden flex-col gap-3">
          <div class="rounded-2xl bg-black/30 border border-white/10 p-3 text-xs text-slate-300 space-y-1.5">
            <div class="flex justify-between"><span>Throttle Up / Brake</span><kbd class="text-white font-mono">W/S or ↑/↓</kbd></div>
            <div class="flex justify-between"><span>Coast (Neutral)</span><kbd class="text-white font-mono">X</kbd></div>
            <div class="flex justify-between"><span>Reverse / Set back</span><kbd class="text-amber-300 font-mono">R</kbd></div>
            <div class="flex justify-between"><span>Emergency Brake</span><kbd class="text-red-300 font-mono">Space</kbd></div>
            <div class="flex justify-between"><span>Doors Open / Close</span><kbd class="text-white font-mono">E</kbd></div>
            <div class="flex justify-between"><span>Horn</span><kbd class="text-white font-mono">H</kbd></div>
            <div class="flex justify-between"><span>Big Map</span><kbd class="text-white font-mono">G</kbd></div>
            <div class="flex justify-between"><span>Cycle Camera</span><kbd class="text-white font-mono">C</kbd></div>
            <div class="flex justify-between"><span>Toggle ATO Autopilot</span><kbd class="text-white font-mono">A</kbd></div>
            <div class="flex justify-between"><span>Mute Audio</span><kbd class="text-white font-mono">M</kbd></div>
            <div class="flex justify-between"><span>Settings Drawer</span><kbd class="text-white font-mono">Esc</kbd></div>
          </div>
        </div>

        <div class="flex gap-2 mt-auto pt-2">
          <button id="settings-restart" class="cursor-pointer flex-1 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs">Restart Run</button>
          <button id="settings-menu" class="cursor-pointer px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs">Home</button>
        </div>

        <div class="text-[10px] leading-relaxed text-slate-400 border-t border-white/10 pt-2.5">
          Unofficial Fan Prototype · GPL-3.0-or-later Code · See THIRD_PARTY_LICENSES.md<br />
          © OpenStreetMap (ODbL), Microsoft footprints (ODbL),<br />
          Copernicus GLO-30 © DLR & Airbus, ESA WorldCover, Open-Meteo.
        </div>
      </aside>
    `;
  }

  private emitGraphics(): void {
    this.refreshGraphicsUI();
    this.cb.onChangeGraphics({ ...this.graphics });
  }

  private bind(): void {
    this.root.querySelector('#settings-backdrop')?.addEventListener('click', () => this.close());
    this.root.querySelector('#settings-close')?.addEventListener('click', () => this.close());

    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        this.activeTab = b.dataset.tab as TabKey;
        this.refreshTabUI();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => {
      b.addEventListener('click', () => {
        const q = b.dataset.q as GraphicsQuality;
        this.graphics.quality = q;
        if (q === 'performance') {
          this.graphics.shadows = false;
          this.graphics.detailPct = 70;
        } else if (q === 'balanced') {
          this.graphics.shadows = true;
          this.graphics.detailPct = 100;
        } else {
          this.graphics.shadows = true;
          this.graphics.detailPct = 130;
        }
        this.emitGraphics();
      });
    });

    this.root.querySelector<HTMLInputElement>('#g-powersaver')?.addEventListener('change', (e) => {
      this.graphics.powerSaver = (e.target as HTMLInputElement).checked;
      this.emitGraphics();
    });
    this.root.querySelector<HTMLInputElement>('#g-shadows')?.addEventListener('change', (e) => {
      this.graphics.shadows = (e.target as HTMLInputElement).checked;
      this.emitGraphics();
    });
    this.root.querySelector<HTMLInputElement>('#g-autores')?.addEventListener('change', (e) => {
      this.graphics.autoResolution = (e.target as HTMLInputElement).checked;
      this.emitGraphics();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-fps]').forEach((b) => {
      b.addEventListener('click', () => {
        this.graphics.maxFps = Number(b.dataset.fps) as GraphicsSettings['maxFps'];
        this.emitGraphics();
      });
    });
    this.root.querySelector<HTMLInputElement>('#g-detail')?.addEventListener('input', (e) => {
      this.graphics.detailPct = Number((e.target as HTMLInputElement).value);
      this.emitGraphics();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-sky]').forEach((b) => {
      b.addEventListener('click', () => this.cb.onChangeWeather(weatherOf(b.dataset.sky === 'night', isRain(this.weather))));
    });
    this.root.querySelector('[data-rain]')?.addEventListener('click', () => {
      this.cb.onChangeWeather(weatherOf(isNight(this.weather), !isRain(this.weather)));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-sc]').forEach((b) => {
      b.addEventListener('click', () => this.cb.onChangeCamera(b.dataset.sc as CameraMode));
    });
    this.root.querySelector<HTMLSelectElement>('#settings-pa-mode')?.addEventListener('change', (e) => {
      this.cb.onChangeAnnouncementMode((e.target as HTMLSelectElement).value as AnnouncementLangMode);
    });
    this.root.querySelector('#settings-open-map')?.addEventListener('click', () => {
      this.close();
      this.cb.onOpenMap();
    });
    this.root.querySelector('#settings-restart')?.addEventListener('click', () => {
      this.close();
      this.cb.onRestart();
    });
    this.root.querySelector('#settings-menu')?.addEventListener('click', () => {
      this.close();
      this.cb.onBackToLaunch();
    });
  }

  private refreshTabUI(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
      const on = b.dataset.tab === this.activeTab;
      b.className = on
        ? 'cursor-pointer py-1.5 rounded-lg bg-teal-400 text-slate-950 font-extrabold transition'
        : 'cursor-pointer py-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition';
    });
    this.root.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => {
      const show = p.dataset.pane === this.activeTab;
      p.classList.toggle('hidden', !show);
      p.classList.toggle('flex', show);
    });
  }

  private refreshGraphicsUI(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => {
      const on = b.dataset.q === this.graphics.quality;
      b.className = on
        ? 'cursor-pointer text-left rounded-xl p-2.5 border bg-teal-500/22 border-teal-400/70 transition'
        : 'cursor-pointer text-left rounded-xl p-2.5 border bg-black/25 border-white/10 hover:bg-white/10 transition';
    });
    const ps = this.root.querySelector<HTMLInputElement>('#g-powersaver');
    if (ps) ps.checked = this.graphics.powerSaver;
    const sh = this.root.querySelector<HTMLInputElement>('#g-shadows');
    if (sh) sh.checked = this.graphics.shadows;
    const ar = this.root.querySelector<HTMLInputElement>('#g-autores');
    if (ar) ar.checked = this.graphics.autoResolution;
    const det = this.root.querySelector<HTMLInputElement>('#g-detail');
    if (det) det.value = String(this.graphics.detailPct);
    const dv = this.root.querySelector('#g-detail-val');
    if (dv) dv.textContent = `${this.graphics.detailPct}%`;

    this.root.querySelectorAll<HTMLButtonElement>('[data-fps]').forEach((b) => {
      const on = Number(b.dataset.fps) === this.graphics.maxFps;
      b.className = on
        ? 'cursor-pointer py-1.5 rounded-lg bg-teal-400 text-slate-950 font-extrabold transition'
        : 'cursor-pointer py-1.5 rounded-lg text-slate-300 hover:bg-white/10 transition';
    });
  }

  syncState(weather: WeatherMode, camera: CameraMode, trainset: TrainsetInfo): void {
    this.weather = weather;
    this.root.querySelectorAll<HTMLButtonElement>('[data-sky], [data-rain]').forEach((b) => {
      const on = b.dataset.sky ? (b.dataset.sky === 'night') === isNight(weather) : isRain(weather);
      b.setAttribute('aria-pressed', String(on));
      b.className = on
        ? 'cursor-pointer py-1.5 rounded-lg text-xs font-extrabold bg-teal-400 text-slate-950'
        : 'cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10';
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-sc]').forEach((b) => {
      const on = b.dataset.sc === camera;
      b.className = on
        ? 'cursor-pointer py-1.5 rounded-lg text-xs font-extrabold bg-teal-400 text-slate-950'
        : 'cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10';
    });
    this.assignedEl.textContent = `${trainset.id} · ${trainset.name}`;
  }

  open(): void {
    this.isOpen = true;
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.add('hidden');
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }
}
