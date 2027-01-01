// SPDX-License-Identifier: GPL-3.0-or-later
import { AIRPORT_NOTICE } from '../sim/airportLine';
import { PINK_NOTICE } from '../sim/pinkLine';
import { levelInfo } from '../progress/levels';
import { stationGroups } from '../progress/stationGroups';
import type { ProgressStore } from '../progress/store';
import type { PickRules, PickSide, PickState, TripPick } from '../sim/tripPick';
import { isNight, isRain, weatherOf } from '../sim/weather';
import { YARD_STATION_CODE } from '../sim/yardRoute';
import type { StationData, TrainsetInfo, WeatherMode } from '../types';
import { creditsHtml } from './credits';
import { HomeBackdrop } from './homeBackdrop';
import { LevelCard } from './levelCard';
import { StationPicker } from './stationPicker';

export interface TripFacts {
  stops: number;
  minutes: number;
  /** Runs to and from the yard carry nobody. */
  empty: boolean;
  pink: boolean;
  air?: boolean;
}

export interface LaunchOptions {
  trainset: TrainsetInfo;
  weather: WeatherMode;
  pick: TripPick;
  /** Stations in line order. */
  blue: readonly StationData[];
  pink: readonly StationData[];
  air?: readonly StationData[];
  rules: PickRules;
  describe: (pick: TripPick) => TripFacts | null;
  /** What is open to the player. */
  progress: ProgressStore;
}

export interface LaunchCallbacks {
  onChangeWeather: (w: WeatherMode) => void;
  onChangeNonStop?: (nonStop: boolean) => void;
  onStart: (pick: TripPick) => void;
  onOpenMap: () => void;
  onOpenLevels?: () => void;
  onFirstDrive?: () => void;
  /** Set where visits are counted: asks again whether they may be. */
  onCookies?: () => void;
}

/** Another way to play, shown as a tab beside "Trip". */
export interface LaunchTab {
  id: string;
  label: string;
  /** Small second line, such as how many medals have been won. */
  note?: string;
  /** Markup of a small picture, 34 by 40. */
  icon?: string;
  panel: HTMLElement;
  /** Shown in grey, and cannot be opened. */
  unavailable?: boolean;
}

type Station = Pick<StationData, 'code' | 'name' | 'nameMl'>;

const YARD: Station = { code: YARD_STATION_CODE, name: 'Muttom Yard', nameMl: 'മുട്ടം യാർഡ്' };
const YARD_NOTE = 'Yard trains run to and from Muttom only';
const OPEN_ICON = 'M4 8 L11 15 L18 8';
const LOCK_ICON = 'M5 10 H17 V19 H5 Z M7.5 10 V7 A3.5 3.5 0 0 1 14.5 7 V10';

const KEYS: ReadonlyArray<readonly [string, string]> = [
  ['W or ↑', 'More power, or less brake'],
  ['S or ↓', 'More brake, or less power'],
  ['X', 'Coast'],
  ['Space', 'Emergency brake'],
  ['E', 'Open or close the doors'],
  ['G', 'Open the big map'],
  ['A', 'Let the train drive itself, or take over'],
  ['R', 'Reverse, when stopped'],
  ['C', 'Change the view'],
  ['← →', 'Look round the cab'],
  ['H', 'Horn'],
  ['M', 'Sound on or off'],
  ['1 or 2', 'Choose the line at JLN Stadium'],
  ['Esc', 'Pause and settings'],
];

const icon = (d: string, size = 22, width = 2.8): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"></path></svg>`;

const CODE_URL = 'https://github.com/siddharth2798/kochi-metro-sim';
const GITHUB_MARK =
  '<svg width="28" height="28" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"></path></svg>';

/** Train names are stored in capitals, as painted on the coaches. */
export const properCase = (s: string): string => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());

const CITY_NAMES: ReadonlyArray<{ text: string; lang: string }> = [
  { text: 'കൊച്ചി', lang: 'ml' },
  { text: 'कोच्चि', lang: 'hi' },
  { text: 'Kochi', lang: 'en' },
];
const CITY_CYCLE_MS = 2600;
const CITY_FADE_MS = 300;

/** The first screen: choose where to go and in what conditions, then start. */
export class LaunchOverlay {
  readonly root = document.createElement('div');
  readonly backdrop: HomeBackdrop;
  private pick: PickState;
  private nonStop: boolean;
  private weather: WeatherMode;
  private trainset: TrainsetInfo;
  private readonly stations = new Map<string, Station>();
  private readonly picker: StationPicker;
  private readonly levelCard: LevelCard;
  private readonly tabs: Array<{ id: string; button: HTMLButtonElement; panel: HTMLElement }> = [];
  private cityIdx = 0;
  private cityTimer: number | null = null;
  private cityFadeTimer: number | null = null;

  constructor(container: HTMLElement, private readonly opt: LaunchOptions, private readonly cb: LaunchCallbacks) {
    this.pick = { ...opt.pick };
    this.nonStop = Boolean(opt.pick.nonStop);
    this.weather = opt.weather;
    this.trainset = opt.trainset;
    for (const st of [...opt.blue, YARD, ...opt.pink, ...(opt.air ?? [])]) this.stations.set(st.code, st);
    this.backdrop = new HomeBackdrop(container);
    this.root.id = 'home';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);
    this.picker = new StationPicker(this.root);
    this.levelCard = new LevelCard(opt.progress, () => this.cb.onOpenLevels?.());
    this.q('.home-top').appendChild(this.levelCard.root);
    this.bind();
    this.addTab({ id: 'trip', label: 'Trip', panel: this.q('#home-trip') });
    this.setWeather(opt.weather);
    this.refreshProgress();
    this.startCityCycle();
  }

  private startCityCycle(): void {
    if (this.cityTimer !== null) return;
    const el = this.q('#home-city');
    this.cityTimer = window.setInterval(() => {
      el.classList.add('fading');
      if (this.cityFadeTimer !== null) window.clearTimeout(this.cityFadeTimer);
      this.cityFadeTimer = window.setTimeout(() => {
        this.cityFadeTimer = null;
        this.cityIdx = (this.cityIdx + 1) % CITY_NAMES.length;
        const next = CITY_NAMES[this.cityIdx];
        el.textContent = next.text;
        el.lang = next.lang;
        el.classList.remove('fading');
      }, CITY_FADE_MS);
    }, CITY_CYCLE_MS);
  }

  private stopCityCycle(): void {
    if (this.cityTimer !== null) {
      window.clearInterval(this.cityTimer);
      this.cityTimer = null;
    }
    if (this.cityFadeTimer !== null) {
      window.clearTimeout(this.cityFadeTimer);
      this.cityFadeTimer = null;
    }
  }

  /** Adds a way to play. The row of tabs appears once there is more than one. */
  addTab(tab: LaunchTab): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `home-tab-${tab.id}`;
    button.className = 'home-tab';
    button.disabled = Boolean(tab.unavailable);
    button.setAttribute('role', 'tab');
    button.innerHTML = `${tab.icon ?? ''}<span><span data-label></span><small data-note></small></span>`;
    button.querySelector('[data-label]')!.textContent = tab.label;
    button.querySelector('[data-note]')!.textContent = tab.note ?? '';
    button.addEventListener('click', () => this.showTab(tab.id));
    button.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const open = this.tabs.filter((t) => !t.button.disabled);
      const i = open.findIndex((t) => t.id === tab.id);
      const to = open[(i + step + open.length) % open.length];
      this.showTab(to.id);
      to.button.focus();
    });
    const panel = tab.panel;
    panel.classList.add('home-panel');
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    this.q('#home-tabs').appendChild(button);
    if (!panel.parentElement) this.q('#home-dock').appendChild(panel);
    this.tabs.push({ id: tab.id, button, panel });
    this.q('#home-tabs').hidden = this.tabs.length < 2;
    this.showTab(this.tabs[0].id);
  }

  /** Changes the small second line of a tab. */
  setTabNote(id: string, note: string): void {
    const tab = this.tabs.find((t) => t.id === id);
    if (tab) tab.button.querySelector('[data-note]')!.textContent = note;
  }

  showTab(id: string, focus = false): void {
    if (this.tabs.find((t) => t.id === id)?.button.disabled) return;
    for (const t of this.tabs) {
      const on = t.id === id;
      t.button.setAttribute('aria-selected', String(on));
      t.button.tabIndex = on ? 0 : -1;
      t.panel.hidden = !on;
      if (on && focus) t.button.focus();
    }
  }

  stationName(code: string): string {
    return this.stations.get(code)?.name ?? code;
  }

  get trainName(): string {
    return properCase(this.trainset.name);
  }

  setAssignedTrainset(info: TrainsetInfo): void {
    this.trainset = info;
    this.refreshFacts();
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
    this.backdrop.setVisible(visible);
    if (visible) {
      this.startCityCycle();
    } else {
      this.stopCityCycle();
      this.root.querySelectorAll<HTMLDialogElement>('.home-dialog').forEach((d) => d.close());
    }
  }

  setWeather(w: WeatherMode): void {
    this.weather = w;
    this.backdrop.setWeather(w);
    this.root.dataset.weather = w;
    this.root.querySelectorAll<HTMLButtonElement>('[data-sky]').forEach((b) => {
      b.setAttribute('aria-pressed', String((b.dataset.sky === 'night') === isNight(w)));
    });
    this.q<HTMLInputElement>('#home-rain').checked = isRain(w);
  }

  /** A strip above the last line, where it covers nothing. */
  addStrip(el: HTMLElement): void {
    this.q('.home-foot').before(el);
    el.scrollIntoView({ block: 'nearest' });
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return this.root.querySelector<T>(sel)!;
  }

  private template(): string {
    const field = (side: PickSide, label: string): string => /* html */ `
      <button type="button" class="home-field" data-side="${side}" aria-haspopup="dialog">
        <span class="home-field-text">
          <span class="home-label">${label}</span>
          <span class="home-station" data-name></span>
          <span class="home-sub" data-sub></span>
        </span>
        <span class="home-field-icon" data-icon></span>
      </button>`;
    return /* html */ `
      <header class="home-head">
        <div>
          <h1>Metro Driving Experience</h1>
          <div id="home-city" lang="ml" class="home-ml">കൊച്ചി</div>
        </div>
        <nav class="home-links">
          <button type="button" id="home-map">Map</button>
          <button type="button" id="home-keys">Controls</button>
          <button type="button" id="home-credits-open">Credits</button>
          <a id="home-code" href="${CODE_URL}" target="_blank" rel="noopener" aria-label="Source code on GitHub" title="Source code on GitHub">${GITHUB_MARK}</a>
        </nav>
      </header>
      <div id="home-dock">
        <div class="home-top"><div id="home-tabs" role="tablist" aria-label="Choose how to play" hidden></div></div>
        <div id="home-trip">
          <div class="home-row">
            ${field('from', 'From')}
            <button type="button" id="home-swap" aria-label="Swap From and To">${icon('M4 8 H20 M16 4 L20 8 L16 12 M20 16 H4 M8 12 L4 16 L8 20', 24, 2.4)}</button>
            ${field('to', 'To')}
            <div class="home-conditions" role="group" aria-label="Conditions">
              <div class="home-label">Conditions</div>
              <div class="home-switches">
                <div class="home-sky" role="group" aria-label="Time of day">
                  <button type="button" data-sky="day">Day</button><button type="button" data-sky="night">Night</button>
                </div>
                <label class="home-check"><input type="checkbox" id="home-rain" /><span>Rain</span></label>
                <label class="home-check"><input type="checkbox" id="home-nonstop" /><span>Non-stop</span></label>
              </div>
            </div>
            <button type="button" id="home-start" class="home-go">Start</button>
          </div>
          <div id="home-trip-meta">
            <div id="home-facts" aria-live="polite"><span data-facts></span> Your train is <span data-train></span>, <span lang="ml" data-train-ml></span>.</div>
          </div>
        </div>
      </div>
      <footer class="home-foot">Unofficial fan prototype, not affiliated with KMRL. Map data from OpenStreetMap, Microsoft, Copernicus and ESA. Weather from Open-Meteo.${this.cb.onCookies ? ' <button type="button" id="home-cookies">Cookie choices</button>' : ''}</footer>
      <dialog id="home-controls" class="home-dialog" aria-labelledby="home-controls-title">
        <h2 id="home-controls-title">Controls</h2>
        <dl>${KEYS.map(([k, what]) => `<div><dt>${k}</dt><dd>${what}</dd></div>`).join('')}</dl>
        <button type="button" id="home-first-drive">Take the first drive again, with Latha</button>
        <button type="button" class="home-dialog-close">Close</button>
      </dialog>
      <dialog id="home-credits" class="home-dialog" aria-labelledby="home-credits-title">
        <h2 id="home-credits-title" tabindex="-1" autofocus>Credits</h2>
        ${creditsHtml(CODE_URL)}
        <button type="button" class="home-dialog-close">Close</button>
      </dialog>`;
  }

  private bind(): void {
    this.root.querySelectorAll<HTMLElement>('.home-field').forEach((f) => {
      const side = f.dataset.side as PickSide;
      if (!side) return;
      f.addEventListener('click', () =>
        this.picker.open(side, f, this.pick, this.lists(), (code) => {
          this.pick = this.opt.rules.choose(this.pick, side, code);
          this.refreshTrip();
          f.focus();
        })
      );
    });
    this.q('#home-swap').addEventListener('click', () => {
      this.pick = { ...this.pick, from: this.pick.to, to: this.pick.from };
      this.refreshTrip();
    });
    const change = (w: WeatherMode): void => {
      this.setWeather(w);
      this.cb.onChangeWeather(w);
    };
    this.root.querySelectorAll<HTMLButtonElement>('[data-sky]').forEach((b) => {
      b.addEventListener('click', () => change(weatherOf(b.dataset.sky === 'night', isRain(this.weather))));
    });
    this.q('#home-rain').addEventListener('change', (e) =>
      change(weatherOf(isNight(this.weather), (e.currentTarget as HTMLInputElement).checked))
    );
    this.q<HTMLInputElement>('#home-nonstop').checked = this.nonStop;
    this.q<HTMLInputElement>('#home-nonstop').addEventListener('change', (e) => {
      this.nonStop = (e.currentTarget as HTMLInputElement).checked;
      this.cb.onChangeNonStop?.(this.nonStop);
      this.refreshFacts();
    });
    this.q('#home-start').addEventListener('click', () =>
      this.cb.onStart({ from: this.pick.from, to: this.pick.to, nonStop: this.nonStop })
    );
    this.root.querySelector('#home-cookies')?.addEventListener('click', () => this.cb.onCookies?.());
    this.q('#home-map').addEventListener('click', () => this.cb.onOpenMap());
    const keys = this.q<HTMLDialogElement>('#home-controls');
    const open = (d: HTMLDialogElement): void => {
      d.showModal();
      // Focus can land on a button further down, which on a phone would scroll the title away
      d.scrollTop = 0;
    };
    this.q('#home-keys').addEventListener('click', () => open(keys));
    this.q('#home-credits-open').addEventListener('click', () => open(this.q<HTMLDialogElement>('#home-credits')));
    this.root.querySelectorAll<HTMLDialogElement>('.home-dialog').forEach((d) => {
      d.querySelector('.home-dialog-close')!.addEventListener('click', () => d.close());
      d.addEventListener('click', (e) => {
        if (e.target === d) d.close();
      });
    });
    this.q('#home-first-drive').addEventListener('click', () => {
      keys.close();
      this.cb.onFirstDrive?.();
    });
  }

  private lists(): ReturnType<typeof stationGroups> {
    const { blue, pink, air = [], progress } = this.opt;
    return stationGroups({ blue, pink, air, yard: YARD }, progress.level, (code) => progress.stationLevel(code));
  }

  /** After points were earned: another level may have opened. */
  refreshProgress(): void {
    const { progress } = this.opt;
    this.levelCard.refresh();
    if (!progress.opensTrip(this.pick)) this.pick = { ...levelInfo(progress.level).routes[0] };
    this.refreshTrip();
  }

  private refreshTrip(): void {
    // The code box of the Multiplayer tab has the look of a field, but is no station
    this.root.querySelectorAll<HTMLElement>('.home-field[data-side]').forEach((f) => {
      const side = f.dataset.side as PickSide;
      const st = this.stations.get(this.pick[side])!;
      const locked = this.opt.rules.locked(this.pick, side);
      (f as HTMLButtonElement).disabled = locked;
      f.setAttribute('aria-label', `${side === 'from' ? 'From' : 'To'}: ${st.name}`);
      f.classList.toggle('locked', locked);
      f.querySelector('[data-name]')!.textContent = st.name;
      const sub = f.querySelector<HTMLElement>('[data-sub]')!;
      sub.textContent = locked ? YARD_NOTE : st.nameMl;
      sub.lang = locked ? 'en' : 'ml';
      f.querySelector('[data-icon]')!.innerHTML = icon(locked ? LOCK_ICON : OPEN_ICON);
    });
    this.refreshFacts();
  }

  private refreshFacts(): void {
    const f = this.opt.describe({ ...this.pick, nonStop: this.nonStop });
    const stopsText = !f
      ? ''
      : f.empty
        ? 'Empty train'
        : this.nonStop
          ? 'Non-stop'
          : `${f.stops} stations`;
    this.q('[data-facts]').textContent = !f
      ? ''
      : `${stopsText}, about ${f.minutes} min.${f.pink ? ` ${PINK_NOTICE}` : ''}${f.air ? ` ${AIRPORT_NOTICE}` : ''}`;
    this.q('[data-train]').textContent = this.trainName;
    this.q('[data-train-ml]').textContent = this.trainset.nameMl;
  }
}
