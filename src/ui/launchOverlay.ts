import type { GameMode, RouteScope, TrainsetInfo, WeatherMode } from '../types';

export interface LaunchConfig {
  trainset: TrainsetInfo;
  weather: WeatherMode;
  mode: GameMode;
  routeScope: RouteScope;
}

export interface LaunchCallbacks {
  onChangeTrainset: (info: TrainsetInfo) => void;
  onChangeWeather: (w: WeatherMode) => void;
  onStart: (cfg: LaunchConfig) => void;
}

/**
 * Live-background launch overlay rendering directly over the live 3D Aluva station scene.
 * Lets player select Trainset (25 Kochi rivers), Weather (Day/Night/Monsoon),
 * Mode (Drive / ATO Ride), and Route (Vertical Slice / Full 25-station Line).
 */
export class LaunchOverlay {
  readonly root: HTMLElement;
  private config: LaunchConfig;
  private trainsets: TrainsetInfo[];
  private cb: LaunchCallbacks;

  constructor(container: HTMLElement, trainsets: TrainsetInfo[], initial: LaunchConfig, cb: LaunchCallbacks) {
    this.trainsets = trainsets;
    this.config = { ...initial };
    this.cb = cb;

    this.root = document.createElement('div');
    this.root.className =
      'pointer-events-auto fixed inset-0 z-30 flex flex-col justify-between p-5 sm:p-8 bg-gradient-to-r from-slate-950/78 via-slate-950/38 to-transparent';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);
    this.bind();
    this.refreshSelectionUI();
  }

  private template(): string {
    const trainOptions = this.trainsets
      .map(
        (t) =>
          `<option value="${t.id}" class="bg-slate-900 text-white">${t.id} — ${t.name} (${t.nameMl})</option>`
      )
      .join('');

    return /* html */ `
      <div class="flex items-start justify-between">
        <div>
          <span class="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-pill text-[10px] font-bold uppercase tracking-widest text-teal-300">
            <span class="w-1.5 h-1.5 rounded-full bg-teal-400"></span>
            Unofficial Fan Prototype · Entertainment Only
          </span>
        </div>
        <div class="hidden sm:block glass-pill rounded-full px-3 py-1 text-[10px] text-white/70 font-medium">
          OSM · Microsoft Footprints (ODbL) · Copernicus DEM · ESA WorldCover · Open-Meteo
        </div>
      </div>

      <div class="max-w-md w-full my-auto py-4">
        <div class="mb-5">
          <div class="font-ml text-teal-300 text-lg font-bold tracking-wide mb-1">കൊച്ചി മെട്രോ · ബ്ലൂ ലൈൻ</div>
          <h1 class="text-4xl sm:text-5xl font-black tracking-tight text-white leading-[1.02]">
            Kochi Metro<br />
            <span class="bg-gradient-to-r from-teal-300 to-cyan-200 bg-clip-text text-transparent">Blue Line Sim</span>
          </h1>
          <p class="text-sm text-slate-300/90 mt-2.5 leading-relaxed">
            Drive the articulated 3-coach Alstom Metropolis along the elevated viaduct from Aluva to Thrippunithura Terminal.
          </p>
        </div>

        <div class="glass-pill-light rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5">
          <!-- Trainset Selector (25 Official Rivers) -->
          <div>
            <label class="block text-[10px] font-bold uppercase tracking-widest text-teal-300/90 mb-1.5">Trainset (25 Rivers)</label>
            <select id="launch-trainset" class="w-full rounded-xl bg-slate-900/80 border border-white/15 px-3 py-2.5 text-sm font-semibold text-white outline-none focus:border-teal-400 cursor-pointer">
              ${trainOptions}
            </select>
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
                <button data-route="demo" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold transition" title="Aluva to Kalamassery Town (6 stations)">Demo</button>
                <button data-route="full" class="cursor-pointer py-1.5 rounded-lg text-xs font-bold transition" title="Aluva to Thrippunithura Terminal (25 stations)">Full 25</button>
              </div>
            </div>
          </div>

          <button id="launch-start" class="cursor-pointer w-full py-3.5 mt-1 rounded-2xl bg-gradient-to-r from-teal-400 to-cyan-400 hover:from-teal-300 hover:to-cyan-300 text-slate-950 font-black text-base tracking-wide shadow-lg shadow-teal-500/25 transition active:scale-[0.99]">
            Start Run →
          </button>
        </div>
      </div>

      <div class="flex items-center justify-between text-[11px] font-medium">
        <span class="glass-pill rounded-full px-3 py-1 text-white/70">Not affiliated with KMRL · Not a training or navigation tool</span>
        <span class="hidden md:inline glass-pill rounded-full px-3 py-1 text-white/80">Keys: W/S or ↑/↓ Throttle · X Coast · R Reverse · Space EB · E Doors · H Horn · C Camera</span>
      </div>
    `;
  }

  private bind(): void {
    const sel = this.root.querySelector<HTMLSelectElement>('#launch-trainset')!;
    sel.value = this.config.trainset.id;
    sel.addEventListener('change', () => {
      const found = this.trainsets.find((t) => t.id === sel.value);
      if (found) {
        this.config.trainset = found;
        this.cb.onChangeTrainset(found);
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.config.weather = btn.dataset.weather as WeatherMode;
        this.cb.onChangeWeather(this.config.weather);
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
      btn.className = `cursor-pointer py-1.5 rounded-lg text-xs transition ${on ? activeCls : idleCls}`;
    });
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }
}
