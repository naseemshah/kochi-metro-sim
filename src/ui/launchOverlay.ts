// SPDX-License-Identifier: GPL-3.0-or-later
import { MEDAL_TOTAL } from '../challenges/registry';
import { HomeVideo } from './homeVideo';
import { PINK_NOTICE } from '../sim/pinkLine';
import type { GameMode, RouteScope, StationData, TrainsetInfo, WeatherMode } from '../types';

export interface LaunchConfig {
  trainset: TrainsetInfo;
  weather: WeatherMode;
  mode: GameMode;
  routeScope: RouteScope;
}

export interface LaunchCallbacks {
  onChangeWeather: (w: WeatherMode) => void;
  onStart: (cfg: LaunchConfig) => void;
  onQuickStartStation: (stationCode: string, cfg: LaunchConfig) => void;
  onOpenMap: () => void;
  onOpenChallenges: () => void;
}

const QUICK_STATIONS: Array<{ code: string; name: string; sub: string }> = [
  { code: 'ALVA', name: 'Aluva', sub: 'Periyar River' },
  { code: 'EDAP', name: 'Edappally', sub: 'NH-66 Hub' },
  { code: 'MGRD', name: 'M. G. Road', sub: 'Sharp Curve' },
  { code: 'VYTL', name: 'Vyttila', sub: 'Mobility Hub' },
  { code: 'TRPT', name: 'Thrippunithura', sub: 'Return Run' },
];

const ROUTE_INFO: Record<RouteScope, string> = {
  demo: 'Aluva to Kalamassery Town, 6 stations.',
  full: 'Aluva to Thrippunithura Terminal, 25 stations.',
  return: 'Thrippunithura Terminal to Aluva, 25 stations.',
  yard: 'An empty train from Kalamassery Town to Muttom, then down the spur and through the train washer to Muttom Yard. About 7 minutes.',
  pink: `JLN Stadium to Infopark, 11 stations. ${PINK_NOTICE}`,
  pinkReturn: `Infopark to JLN Stadium, 11 stations. ${PINK_NOTICE}`,
};

/**
 * Launch menu over the recorded tour of the line, or over the live 3D Aluva station scene where the
 * recording cannot play.
 * Shows the randomly assigned river trainset, Weather, Mode, Route (Demo / Full / Return / Yard),
 * Quick Start Station cards, and full-screen interactive corridor Map launcher.
 */
export class LaunchOverlay {
  readonly root: HTMLElement;
  readonly video: HomeVideo;
  private config: LaunchConfig;
  private cb: LaunchCallbacks;
  private assignedEl!: HTMLElement;

  constructor(container: HTMLElement, initial: LaunchConfig, cb: LaunchCallbacks) {
    this.config = { ...initial };
    this.cb = cb;

    this.video = new HomeVideo(container);
    this.root = document.createElement('div');
    this.root.className =
      'pointer-events-auto fixed inset-0 z-30 flex flex-col justify-between p-4 sm:p-7 bg-gradient-to-r from-slate-950/78 via-slate-950/38 to-transparent';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);
    this.assignedEl = this.root.querySelector('#launch-assigned-train')!;
    this.bind();
    this.refreshSelectionUI();
  }

  private template(): string {
    const t = this.config.trainset;
    const quickCards = QUICK_STATIONS.map(
      (q) => /* html */ `
      <button data-qst="${q.code}" class="cursor-pointer group rounded-2xl bg-slate-950/65 hover:bg-teal-500/20 border border-white/12 hover:border-teal-300/60 px-3 py-2 text-left transition flex items-center justify-between gap-2 min-w-[132px]">
        <div class="min-w-0">
          <div class="text-xs font-extrabold text-white truncate">${q.name}</div>
          <div class="text-[10px] text-slate-300/80 truncate">${q.sub}</div>
        </div>
        <span class="w-6 h-6 rounded-full bg-teal-400/20 group-hover:bg-teal-400 text-teal-300 group-hover:text-slate-950 flex items-center justify-center text-[10px] font-black shrink-0">▶</span>
      </button>`
    ).join('');

    return /* html */ `
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2">
          <span class="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-pill text-[10px] font-bold uppercase tracking-widest text-teal-300">
            <span class="w-1.5 h-1.5 rounded-full bg-teal-400"></span>
            Unofficial Fan Prototype
          </span>
          <button id="launch-map-btn" class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-pill hover:bg-white/15 text-[11px] font-bold text-white transition">
            <span>Map</span>
          </button>
        </div>
        <div class="hidden sm:block glass-pill rounded-full px-3 py-1 text-[10px] text-white/70 font-medium">
          OSM · Microsoft Footprints (ODbL) · Copernicus DEM · ESA WorldCover · Open-Meteo
        </div>
      </div>

      <div class="max-w-md w-full my-auto py-2">
        <div class="mb-4">
          <div class="font-ml text-teal-300 text-lg font-bold tracking-wide mb-1">കൊച്ചി മെട്രോ · ബ്ലൂ ലൈൻ</div>
          <h1 class="text-4xl sm:text-5xl font-black tracking-tight text-white leading-[1.02]">
            Kochi Metro<br />
            <span class="bg-gradient-to-r from-teal-300 to-cyan-200 bg-clip-text text-transparent">Blue Line Sim</span>
          </h1>
          <p class="text-sm text-slate-300/90 mt-2 leading-relaxed">
            Drive the articulated 3-coach Alstom Metropolis both ways along the elevated viaduct between Aluva and Thrippunithura Terminal.
          </p>
        </div>

        <div class="glass-pill-light rounded-3xl p-4 sm:p-5 flex flex-col gap-3">
          <!-- Randomly Assigned Trainset Badge -->
          <div class="rounded-xl bg-slate-900/70 border border-teal-400/25 px-3 py-2 flex items-center justify-between gap-2">
            <span class="text-[10px] font-bold uppercase tracking-widest text-teal-300/90">Assigned Trainset</span>
            <span id="launch-assigned-train" class="text-xs font-extrabold text-white tracking-wide">${t.id} · ${t.name} <span class="font-ml text-teal-200 font-bold">(${t.nameMl})</span></span>
          </div>

          <!-- Time / Weather -->
          <div>
            <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300/90 mb-1.5">Conditions</div>
            <div class="grid grid-cols-3 gap-1.5 bg-black/35 rounded-xl p-1 border border-white/10">
              <button data-weather="day" class="cursor-pointer py-2 rounded-lg text-xs font-bold transition">Day</button>
              <button data-weather="night" class="cursor-pointer py-2 rounded-lg text-xs font-bold transition">Night</button>
              <button data-weather="monsoon" class="cursor-pointer py-2 rounded-lg text-xs font-bold transition">Monsoon</button>
            </div>
          </div>

          <!-- Mode & Route -->
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300/90 mb-1.5">Mode</div>
              <div class="grid grid-cols-2 gap-1 bg-black/35 rounded-xl p-1 border border-white/10">
                <button data-mode="drive" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold transition">Drive</button>
                <button data-mode="ato" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold transition">ATO Ride</button>
              </div>
            </div>
            <div>
              <div class="text-[10px] font-bold uppercase tracking-widest text-teal-300/90 mb-1.5">Route</div>
              <div class="grid grid-cols-2 gap-1 bg-black/35 rounded-xl p-1 border border-white/10">
                <button data-route="demo" class="cursor-pointer py-1.5 rounded-lg text-[11px] font-bold transition" title="Aluva → Kalamassery Town (6 stations)">Demo</button>
                <button data-route="full" class="cursor-pointer py-1.5 rounded-lg text-[11px] font-bold transition" title="Aluva → Thrippunithura Terminal (25 stations)">Full 25</button>
                <button data-route="return" class="cursor-pointer py-1.5 rounded-lg text-[11px] font-bold transition" title="Thrippunithura → Aluva (Return 25)">Return</button>
                <button data-route="yard" class="cursor-pointer py-1.5 rounded-lg text-[11px] font-bold transition" title="Kalamassery Town → Muttom → Muttom Yard (depot run)">Yard</button>
                <button data-route="pink" class="cursor-pointer col-span-2 py-1.5 rounded-lg text-[11px] font-bold transition" title="JLN Stadium → Infopark (Pink Line, under construction)">Pink Line preview</button>
              </div>
            </div>
          </div>

          <p id="launch-route-info" class="text-xs leading-snug text-slate-200"></p>

          <div class="mt-0.5 flex gap-2">
          <button id="launch-start" class="cursor-pointer flex-1 py-3 rounded-2xl bg-gradient-to-r from-teal-400 to-cyan-400 hover:from-teal-300 hover:to-cyan-300 text-slate-950 font-black text-base tracking-wide shadow-lg shadow-teal-500/25 transition active:scale-[0.99]">
            Start Run →
          </button>
          <button id="launch-challenges" class="cursor-pointer flex-1 rounded-2xl border border-teal-300/50 bg-teal-950/70 px-3 py-1.5 text-white hover:bg-teal-900 transition active:scale-[0.99]">
            <span class="block text-base font-black leading-tight">Challenges</span>
            <span id="launch-medals" class="block text-xs font-semibold text-teal-100 tabular-nums"></span>
          </button>
          </div>
        </div>
      </div>

      <!-- Quick Start Station Picker Strip + Attribution Footer -->
      <div class="flex flex-col gap-2">
        <div class="glass-pill rounded-2xl p-2.5 flex flex-col gap-2 max-w-[900px]">
          <div class="flex items-center justify-between px-1">
            <span class="text-[10px] font-bold uppercase tracking-widest text-teal-300">Quick Start Station</span>
            <button id="launch-view-all-map" class="cursor-pointer text-[10px] font-bold text-slate-200 hover:text-teal-300 transition">View All 25 on Map →</button>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5">${quickCards}</div>
        </div>

        <div class="flex items-center justify-between text-[11px] font-medium">
          <span class="glass-pill rounded-full px-3 py-1 text-white/70">Not affiliated with KMRL · Not a training or navigation tool</span>
          <span class="hidden md:inline glass-pill rounded-full px-3 py-1 text-white/80">Keys: W/S Throttle · X Coast · R Reverse · Space EB · E Doors · A ATO · C View</span>
        </div>
      </div>
    `;
  }

  private bind(): void {
    this.root.querySelector('#launch-challenges')?.addEventListener('click', () => this.cb.onOpenChallenges());
    this.root.querySelector('#launch-map-btn')?.addEventListener('click', () => this.cb.onOpenMap());
    this.root.querySelector('#launch-view-all-map')?.addEventListener('click', () => this.cb.onOpenMap());

    this.root.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.config.weather = btn.dataset.weather as WeatherMode;
        this.cb.onChangeWeather(this.config.weather);
        this.video.showWeather(this.config.weather);
        this.refreshSelectionUI();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.config.mode = btn.dataset.mode as GameMode;
        this.refreshSelectionUI();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.config.routeScope = btn.dataset.route as RouteScope;
        this.refreshSelectionUI();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-qst]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.qst!;
        const cfg: LaunchConfig = {
          ...this.config,
          routeScope: code === 'TRPT' ? 'return' : this.config.routeScope === 'return' ? 'return' : 'full',
        };
        this.cb.onQuickStartStation(code, cfg);
      });
    });

    this.root.querySelector('#launch-start')?.addEventListener('click', () => {
      this.cb.onStart({ ...this.config });
    });
  }

  private refreshSelectionUI(): void {
    const activeCls = 'bg-teal-400 text-slate-950 shadow font-extrabold';
    const idleCls = 'text-slate-300 hover:text-white hover:bg-white/10 font-bold';

    this.root.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((btn) => {
      const on = btn.dataset.weather === this.config.weather;
      btn.className = `cursor-pointer py-2 rounded-lg text-xs transition ${on ? activeCls : idleCls}`;
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      const on = btn.dataset.mode === this.config.mode;
      btn.className = `cursor-pointer py-1.5 rounded-lg text-xs transition ${on ? activeCls : idleCls}`;
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-route]').forEach((btn) => {
      const on = btn.dataset.route === this.config.routeScope;
      btn.className = `cursor-pointer py-1.5 rounded-lg text-[11px] transition ${btn.dataset.route === 'pink' ? 'col-span-2 ' : ''}${on ? activeCls : idleCls}`;
    });
    this.root.querySelector('#launch-route-info')!.textContent = ROUTE_INFO[this.config.routeScope];
  }

  setChallenges(medals: number): void {
    this.root.querySelector('#launch-medals')!.textContent = `${medals} of ${MEDAL_TOTAL} medals`;
  }

  setAssignedTrainset(t: TrainsetInfo): void {
    this.config.trainset = t;
    this.assignedEl.innerHTML = `${t.id} · ${t.name} <span class="font-ml text-teal-200 font-bold">(${t.nameMl})</span>`;
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
    this.video.setVisible(visible);
  }
}

export type { StationData };
