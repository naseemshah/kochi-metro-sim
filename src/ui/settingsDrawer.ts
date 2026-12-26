import type { CameraMode, TrainsetInfo, WeatherMode } from '../types';
import type { AnnouncementLangMode } from '../audio/announcements';

export interface SettingsCallbacks {
  onChangeWeather: (w: WeatherMode) => void;
  onChangeTrainset: (t: TrainsetInfo) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeAnnouncementMode: (mode: AnnouncementLangMode) => void;
  onRestart: () => void;
  onBackToLaunch: () => void;
}

/**
 * Slide-in frosted-glass settings & keybind drawer.
 */
export class SettingsDrawer {
  readonly root: HTMLElement;
  private panel: HTMLElement;
  private isOpen = false;
  private trainsets: TrainsetInfo[];
  private cb: SettingsCallbacks;

  constructor(container: HTMLElement, trainsets: TrainsetInfo[], cb: SettingsCallbacks) {
    this.trainsets = trainsets;
    this.cb = cb;

    this.root = document.createElement('div');
    this.root.className = 'fixed inset-0 z-40 pointer-events-none hidden';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);
    this.panel = this.root.querySelector('#settings-panel')!;
    this.bind();
  }

  private template(): string {
    const trainOpts = this.trainsets
      .map((t) => `<option value="${t.id}" class="bg-slate-900">${t.id} — ${t.name}</option>`)
      .join('');

    return /* html */ `
      <div id="settings-backdrop" class="pointer-events-auto absolute inset-0 bg-black/45 backdrop-blur-[2px]"></div>
      <aside id="settings-panel" class="pointer-events-auto absolute top-0 right-0 h-full w-80 max-w-[90vw] glass-pill-light border-l border-white/15 p-5 flex flex-col gap-4 overflow-y-auto slim-scroll">
        <div class="flex items-center justify-between">
          <h3 class="text-base font-extrabold text-white tracking-wide">Settings</h3>
          <button id="settings-close" class="cursor-pointer w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center text-lg leading-none">×</button>
        </div>

        <div>
          <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">Weather / Time</div>
          <div class="grid grid-cols-3 gap-1.5 bg-black/35 rounded-xl p-1">
            <button data-sw="day" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Day</button>
            <button data-sw="night" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Night</button>
            <button data-sw="monsoon" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold text-slate-200 hover:bg-white/10">Monsoon</button>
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

        <div>
          <label class="block text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">Trainset</label>
          <select id="settings-trainset" class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-xs font-semibold text-white cursor-pointer outline-none focus:border-teal-400">
            ${trainOpts}
          </select>
        </div>

        <div>
          <label class="block text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1.5">In-Train PA Announcements</label>
          <select id="settings-pa-mode" class="w-full rounded-xl bg-slate-900/90 border border-white/15 px-3 py-2 text-xs font-semibold text-white cursor-pointer outline-none focus:border-teal-400">
            <option value="trilingual" class="bg-slate-900">Trilingual (ML · EN · HI)</option>
            <option value="english" class="bg-slate-900">English Only</option>
            <option value="off" class="bg-slate-900">Off</option>
          </select>
        </div>

        <div class="rounded-2xl bg-black/30 border border-white/10 p-3 text-xs text-slate-300 space-y-1.5">
          <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300 mb-1">Keybinds</div>
          <div class="flex justify-between"><span>Throttle Up / Brake</span><kbd class="text-white font-mono">W/S or ↑/↓</kbd></div>
          <div class="flex justify-between"><span>Coast (Neutral)</span><kbd class="text-white font-mono">X</kbd></div>
          <div class="flex justify-between"><span>Reverse / Set back</span><kbd class="text-amber-300 font-mono">R</kbd></div>
          <div class="flex justify-between"><span>Emergency Brake</span><kbd class="text-red-300 font-mono">Space</kbd></div>
          <div class="flex justify-between"><span>Doors Open / Close</span><kbd class="text-white font-mono">E</kbd></div>
          <div class="flex justify-between"><span>Horn</span><kbd class="text-white font-mono">H</kbd></div>
          <div class="flex justify-between"><span>Cycle Camera</span><kbd class="text-white font-mono">C</kbd></div>
          <div class="flex justify-between"><span>Toggle ATO Autopilot</span><kbd class="text-white font-mono">A</kbd></div>
          <div class="flex justify-between"><span>Mute Audio</span><kbd class="text-white font-mono">M</kbd></div>
        </div>

        <div class="flex gap-2 mt-auto pt-2">
          <button id="settings-restart" class="cursor-pointer flex-1 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs">Restart Run</button>
          <button id="settings-menu" class="cursor-pointer px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs">Title</button>
        </div>

        <div class="text-[10px] leading-relaxed text-slate-400 border-t border-white/10 pt-3">
          Unofficial Fan Prototype · Entertainment Only.<br />
          © OpenStreetMap contributors (ODbL), Microsoft footprints (ODbL),<br />
          Copernicus GLO-30 © DLR and Airbus, ESA WorldCover.<br />
          Weather: Open-Meteo.com · Geometry: Kochi Metro DPR (Aug 2011).
        </div>
      </aside>
    `;
  }

  private bind(): void {
    this.root.querySelector('#settings-backdrop')?.addEventListener('click', () => this.close());
    this.root.querySelector('#settings-close')?.addEventListener('click', () => this.close());
    this.root.querySelectorAll<HTMLButtonElement>('[data-sw]').forEach((b) => {
      b.addEventListener('click', () => this.cb.onChangeWeather(b.dataset.sw as WeatherMode));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-sc]').forEach((b) => {
      b.addEventListener('click', () => this.cb.onChangeCamera(b.dataset.sc as CameraMode));
    });
    this.root.querySelector<HTMLSelectElement>('#settings-trainset')?.addEventListener('change', (e) => {
      const id = (e.target as HTMLSelectElement).value;
      const found = this.trainsets.find((t) => t.id === id);
      if (found) this.cb.onChangeTrainset(found);
    });
    this.root.querySelector<HTMLSelectElement>('#settings-pa-mode')?.addEventListener('change', (e) => {
      this.cb.onChangeAnnouncementMode((e.target as HTMLSelectElement).value as AnnouncementLangMode);
    });
    this.root.querySelector('#settings-restart')?.addEventListener('click', () => {
      this.close();
      this.cb.onRestart();
    });
    this.root.querySelector('#settings-menu')?.addEventListener('click', () => {
      this.close();
      this.cb.onBackToLaunch();
    });
    void this.panel;
  }

  syncState(weather: WeatherMode, camera: CameraMode, trainsetId: string): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-sw]').forEach((b) => {
      const on = b.dataset.sw === weather;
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
    const sel = this.root.querySelector<HTMLSelectElement>('#settings-trainset');
    if (sel) sel.value = trainsetId;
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
