// SPDX-License-Identifier: GPL-3.0-or-later
//
// Driving on a phone: round see-through buttons on the cab's pillars, information on its header, and
// one place at the bottom for what to do next. The look is in touchControls.css.
import type { CameraMode, Notch, StationScore } from '../types';
import type { JlnLine } from '../sim/trips';
import { nudge } from './challengeKit';
import { speedWords, type HudCallbacks } from './hud';
import { touchPrompt, type TouchData, type TouchNeed } from './touchPrompt';

export interface TouchCallbacks extends HudCallbacks {
  /** The step that is asked for, which the train may not follow yet. */
  getNotch: () => Notch;
  onChooseLine: (line: JlnLine) => void;
}

const STEP: Record<Notch, string> = {
  [-4]: 'Emergency', [-3]: 'Brake 3', [-2]: 'Brake 2', [-1]: 'Brake 1', 0: 'Coast', 1: 'Power 1', 2: 'Power 2', 3: 'Power 3',
};
const VIEW: Record<CameraMode, string> = { cab: 'Cab', chase: 'Chase', trackside: 'Trackside' };
const ICON = {
  coast: 'M5 12 H19',
  camera: 'M4 8 H7.5 L9 5.5 H15 L16.5 8 H20 V18.5 H4 Z M15.2 13 A3.2 3.2 0 1 1 8.8 13 A3.2 3.2 0 1 1 15.2 13',
  direction: 'M8 19.5 V5 M4 9 L8 5 L12 9 M16 4.5 V19 M12 15 L16 19 L20 15',
  emergency: 'M8.5 3 H15.5 L21 8.5 V15.5 L15.5 21 H8.5 L3 15.5 V8.5 Z M12 7.5 V12.5 M12 16.3 V16.4',
  horn: 'M3 10 V14 H7 L17 18 V6 L7 10 Z M21 9.5 V14.5',
  menu: 'M4 6.5 H20 M4 12 H20 M4 17.5 H20',
  key: 'M12.5 8 A4.5 4.5 0 1 1 3.5 8 A4.5 4.5 0 1 1 12.5 8 M11.2 11.2 L20 20 M17 17 L14.5 19.5',
  open: 'M12 4 V20 M8 8.5 L4 12 L8 15.5 M16 8.5 L20 12 L16 15.5',
  shut: 'M12 4 V20 M4 8.5 L8 12 L4 15.5 M20 8.5 L16 12 L20 15.5',
  up: 'M5 15 L12 8 L19 15',
  down: 'M5 9 L12 16 L19 9',
  map: 'M3 6 L9 3.5 L15 6 L21 3.5 V18 L15 20.5 L9 18 L3 20.5 Z M9 3.5 V18 M15 6 V20.5',
  settings: 'M4 7 H13 M19 7 H20 M4 17 H5 M11 17 H20 M16 4.5 V9.5 M8 14.5 V19.5',
};
const HOLD_FIRST_MS = 480;
const HOLD_NEXT_MS = 320;
const EMERGENCY_MS = 600;
/** The speed line runs from 0 to this. */
const LINE_KMH = 90;

const icon = (name: keyof typeof ICON, size: number, width = 2.6): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[name]}"/></svg>`;

/** Three steps drawn over the top of a pad, so nothing else has to repeat them. */
const arcs = [0, 1, 2].map((i) => {
  const at = (deg: number): string => {
    const a = (deg * Math.PI) / 180;
    return `${(60 + 53 * Math.cos(a)).toFixed(2)} ${(60 + 53 * Math.sin(a)).toFixed(2)}`;
  };
  const from = -161 + i * 52;
  return `<path d="M${at(from)} A53 53 0 0 1 ${at(from + 38)}"/>`;
}).join('');

const pad = (id: string, label: string, name: keyof typeof ICON): string => /* html */ `
  <button type="button" id="touch-${id}" class="t-btn t-pad" aria-label="${label}"><span class="t-face"></span>
    <svg class="t-arcs" viewBox="0 0 120 120" aria-hidden="true">${arcs}</svg>
    <span class="t-pad-label">${icon(name, 32, 3)}<span>${label}</span></span></button>`;
const small = (id: string, label: string, name: keyof typeof ICON, extra = ''): string => /* html */ `
  <button type="button" id="touch-${id}" class="t-btn t-small"><span class="t-face"></span>${extra}
    <span class="t-icon">${icon(name, 26)}</span><span class="t-label">${label}</span></button>`;
const round = (id: string, label: string, name: keyof typeof ICON): string => /* html */ `
  <button type="button" id="touch-${id}" class="t-btn t-round" aria-label="${label}"><span class="t-face"></span><span class="t-icon">${icon(name, 26)}</span></button>`;
const half = (line: JlnLine, name: string, to: string): string => /* html */ `
  <button type="button" data-line="${line}"><span class="t-line-name"><i class="t-dot-${line}"></i>${name}</span><span class="t-line-to">to ${to}</span></button>`;
const toggle = (id: string, label: string): string => /* html */ `
  <button type="button" id="touch-${id}" class="t-switch" role="switch"><span>${label}</span><small></small><i></i></button>`;

export class TouchControls {
  private readonly root = document.createElement('div');
  private readonly turnCard = document.createElement('div');
  private data: TouchData | null = null;
  private on = false;
  private driven = false;
  private tip = '';
  private tipTimer = 0;
  private resultTimer = 0;
  private repeat = 0;
  private emergency = 0;
  private hornHeld = false;
  private shownAction = '';
  /** The game waits while the menu is open. */
  menuOpen = false;

  constructor(container: HTMLElement, private readonly cb: TouchCallbacks) {
    this.root.id = 'touch';
    this.root.hidden = true;
    this.root.innerHTML = this.template();
    container.append(this.root);
    // Upright to the reader while the game lies on its side, so it stands outside the turned picture
    this.turnCard.id = 'touch-turn';
    this.turnCard.hidden = true;
    this.turnCard.innerHTML = `<svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3 H10 V14 H4 Z M10 15 H21 V21 H10 Z M14 5 A6 6 0 0 1 19 11 M16.5 9.5 L19 11.5 L21 9"/></svg>Turn your phone sideways`;
    document.body.append(this.turnCard);
    this.bind();
  }

  private template(): string {
    return /* html */ `
      <div class="t-drive">
        <div class="t-shade"></div>
        <div class="t-stop"><span class="t-dist"><b data-dist></b> <span data-unit></span></span>
          <span class="t-names"><span data-station></span><span data-station-ml lang="ml"></span></span></div>
        <div class="t-speed"><div class="t-speed-row"><span><b data-kmh></b> km/h</span><span data-step></span></div>
          <div class="t-line" role="img" data-line-label><i></i><i data-fill></i><b data-limit class="t-sign"></b></div></div>
        <div class="t-signal" data-signal><i></i>Signal red</div>
        <button type="button" id="touch-speed" class="t-btn t-round"><span class="t-face"></span><span class="t-times"><b>1x</b><small></small></span></button>
        ${round('horn', 'Horn', 'horn')}${round('menu', 'Pause and menu', 'menu')}
        <div class="t-pads">
          ${small('direction', 'Forward', 'direction')}
          ${small('emergency', 'Emergency', 'emergency', '<svg class="t-ring" viewBox="0 0 66 66" aria-hidden="true"><circle cx="33" cy="33" r="30" pathLength="100"/></svg>')}
          ${pad('brake', 'Brake', 'down')}
          ${small('camera', 'Cab', 'camera')}${small('coast', 'Coast', 'coast')}${pad('power', 'Power', 'up')}
        </div>
        <div class="t-prompt">
          <div data-text role="status"></div>
          <div data-next class="t-next"><b class="t-sign"></b><span></span></div>
          <div data-bar class="t-bar" role="img"><i></i><i class="t-box"></i><i data-dot class="t-dot"></i></div>
          <button type="button" id="touch-action" class="t-btn"><i data-boarding></i><span data-action-icon></span><span data-action-label></span><span data-action-pct></span></button>
        </div>
        <div class="t-top">
          <div data-result role="status" class="t-result"><b></b><span></span></div>
          <div data-route class="t-route"></div>
          <div data-lines class="t-lines"><div data-points></div><div class="t-halves">${half('blue', 'Blue Line', 'Aluva')}${half('pink', 'Pink Line', 'Infopark')}</div></div>
        </div>
      </div>
      <div class="t-menu" hidden>
        <button type="button" class="t-out" aria-label="Drive on" data-resume></button>
        <div class="t-panel" role="dialog" aria-modal="true" aria-label="Paused">
          <div class="t-panel-head"><h2>Paused</h2><span data-score></span></div>
          <div>${toggle('auto', 'Autopilot')}${toggle('sound', 'Sound')}</div>
          <div class="t-links"><button type="button" id="touch-map">${icon('map', 22, 2.4)}Map</button><button type="button" id="touch-settings">${icon('settings', 22, 2.4)}Settings</button><button type="button" id="touch-end">End trip</button></div>
          <button type="button" class="t-resume" data-resume>Drive on</button>
          <p class="t-credits">Unofficial fan prototype. © OpenStreetMap contributors and Microsoft footprints (ODbL), Copernicus GLO-30 © DLR and Airbus, ESA WorldCover. Weather: Open-Meteo.com</p>
        </div>
      </div>`;
  }

  private el<T extends HTMLElement = HTMLElement>(sel: string): T {
    let found = this.found.get(sel);
    if (!found) this.found.set(sel, (found = this.root.querySelector<HTMLElement>(sel)!));
    return found as T;
  }
  private readonly found = new Map<string, HTMLElement>();

  // ---- what each control does ------------------------------------------------------------------

  private bind(): void {
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.press('#touch-power', () => this.hold(1), () => this.letGo(), () => this.step(1));
    this.press('#touch-brake', () => this.hold(-1), () => this.letGo(), () => this.step(-1));
    this.press('#touch-horn', () => this.horn(true), () => this.horn(false));
    this.press('#touch-emergency', () => this.emergencyDown(), () => this.emergencyUp());
    this.click('#touch-coast', () => this.cb.onSelectNotch(0));
    this.click('#touch-speed', () => this.cb.onChangeSpeed());
    this.click('#touch-camera', () => this.cb.onCycleCamera());
    this.click('#touch-direction', () => this.changeDirection());
    this.click('#touch-action', () => {
      if (this.shownAction === 'key') this.cb.onTurnKey();
      else if (this.shownAction === 'drive') this.cb.onToggleAto();
      else this.cb.onToggleDoors();
    });
    this.click('#touch-menu', () => this.setMenu(true));
    this.root.querySelectorAll('[data-resume]').forEach((b) => b.addEventListener('click', () => this.setMenu(false)));
    this.click('#touch-auto', () => this.cb.onToggleAto());
    this.click('#touch-sound', () => this.cb.onToggleMute());
    this.click('#touch-map', () => this.cb.onOpenMap());
    this.click('#touch-settings', () => this.cb.onOpenSettings());
    this.click('#touch-end', () => {
      this.setMenu(false);
      this.cb.onBackToLaunch();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-line]').forEach((b) => {
      b.addEventListener('click', () => this.cb.onChooseLine(b.dataset.line as JlnLine));
    });
    window.addEventListener('blur', () => this.letGoAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.letGoAll();
    });
  }

  private click(sel: string, run: () => void): void {
    this.el(sel).addEventListener('click', run);
  }

  /** A control that acts for as long as it is held. `key` is for a keyboard or a screen reader. */
  private press(sel: string, down: () => void, up: () => void, key?: () => void): void {
    const b = this.el(sel);
    let finger = -1;
    b.addEventListener('pointerdown', (e) => {
      if (finger !== -1 || e.button !== 0) return;
      finger = e.pointerId;
      b.setPointerCapture(e.pointerId);
      b.classList.add('down');
      down();
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      b.addEventListener(ev, (e) => {
        if (e.pointerId !== finger) return;
        finger = -1;
        b.classList.remove('down');
        up();
      });
    }
    b.addEventListener('click', (e) => {
      if (e.detail === 0) key?.();
    });
  }

  private step(by: 1 | -1): void {
    const now = this.cb.getNotch();
    const d = this.data;
    if (d?.switchedOff) return this.say('Turn the key first');
    if (by > 0 && now >= 0 && d) {
      if (d.doorsOpen || d.doorsClosing) return this.say('Close the doors first');
      if (d.signalState === 'red') return this.say('Wait for the green signal');
    }
    if (by < 0 && now <= -3) return;
    if (by > 0 && now >= 3) return;
    this.driven = true;
    this.cb.onSelectNotch((now + by) as Notch);
  }

  /** One step at once, then more while held. A hold stops at Coast, so braking never runs on into power. */
  private hold(by: 1 | -1): void {
    const from = this.cb.getNotch();
    window.clearTimeout(this.repeat);
    this.step(by);
    const again = (): void => {
      if (this.cb.getNotch() === 0 && from * by < 0) return;
      this.step(by);
      this.repeat = window.setTimeout(again, HOLD_NEXT_MS);
    };
    this.repeat = window.setTimeout(again, HOLD_FIRST_MS);
  }

  private letGo(): void {
    window.clearTimeout(this.repeat);
  }

  private horn(down: boolean): void {
    if (down === this.hornHeld) return;
    this.hornHeld = down;
    this.cb.onHorn(down);
  }

  private emergencyDown(): void {
    if (this.cb.getNotch() === -4) return this.cb.onSelectNotch(-3);
    this.emergency = window.setTimeout(() => {
      this.emergency = 0;
      this.driven = true;
      this.cb.onEmergencyBrake();
    }, EMERGENCY_MS);
  }

  private emergencyUp(): void {
    if (!this.emergency) return;
    window.clearTimeout(this.emergency);
    this.emergency = 0;
    this.say('Keep holding for the emergency brake');
  }

  private letGoAll(): void {
    this.letGo();
    this.horn(false);
    window.clearTimeout(this.emergency);
    this.emergency = 0;
    this.root.querySelectorAll('.down').forEach((b) => b.classList.remove('down'));
  }

  private changeDirection(): void {
    const d = this.data;
    if (!d) return;
    if (d.switchedOff) return this.say('Turn the key first');
    if (d.doorsOpen || d.doorsClosing) return this.say('Close the doors first');
    if (d.speedKmh > 0.5) return this.say('Stop the train to change direction');
    this.cb.onToggleDirection();
  }

  private say(text: string): void {
    this.tip = text;
    window.clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => {
      this.tip = '';
      if (this.data) this.drawPrompt(this.data);
    }, 2200);
    if (this.data) this.drawPrompt(this.data);
  }

  /** Something was pressed that needs the key first. */
  nudgeKey(): void {
    nudge(this.el('#touch-action'));
  }

  closeMenu(): void {
    this.setMenu(false);
  }

  private setMenu(open: boolean): void {
    this.menuOpen = open;
    this.letGoAll();
    if (open && this.data) this.drawMenu(this.data);
    this.el('.t-menu').hidden = !open;
    this.el('.t-drive').hidden = open;
  }

  // ---- drawing -----------------------------------------------------------------------------------

  /** Called every frame. The layout is drawn for 780 px and more across, and shrinks to fit below that. */
  setVisible(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.root.hidden = !on;
    this.setMenu(false);
    if (on) return;
    this.data = null;
    this.tip = '';
    this.el('[data-result]').classList.remove('on');
  }

  setTurned(turned: boolean): void {
    this.turnCard.hidden = !(turned && this.on && !this.driven && !this.menuOpen);
  }

  resize(w: number, h: number): void {
    const z = Math.min(1, w / 780, h / 312);
    this.root.style.setProperty('--z', z.toFixed(4));
    this.root.classList.toggle('short', h / z < 376);
    this.root.classList.toggle('narrow', w / z < 832);
  }

  showStop(score: StationScore): void {
    const late = Math.round(score.scheduleDeltaSec);
    const time = Math.abs(late) <= 10 ? 'on time' : `${Math.abs(late)} s ${late > 0 ? 'late' : 'early'}`;
    const off = Math.abs(score.stopErrorM).toFixed(1);
    const box = this.el('[data-result]');
    box.querySelector('b')!.textContent = score.missed ? 'Missed stop' : `${score.totalPts} points`;
    box.querySelector('span')!.textContent = score.missed
      ? `The train ran through ${score.stationName}`
      : `Stopped ${off} m ${score.stopErrorM > 0 ? 'past' : 'short'}, ${time}`;
    box.classList.add('on');
    window.clearTimeout(this.resultTimer);
    this.resultTimer = window.setTimeout(() => box.classList.remove('on'), 4200);
  }

  update(d: TouchData): void {
    this.data = d;
    const m = d.distToStopM;
    const far = m >= 1000;
    this.text('[data-dist]', d.boardHidden ? '' : far ? (m / 1000).toFixed(2) : m >= 200 ? String(Math.round(m / 10) * 10) : m > 10 ? String(Math.round(m)) : Math.abs(m).toFixed(1));
    this.text('[data-unit]', d.boardHidden ? 'Out of sight' : far ? 'km' : m < -0.05 ? 'm over' : 'm');
    this.text('[data-station]', d.nextStation.name);
    this.text('[data-station-ml]', d.nextStation.nameMl);

    const hot = d.interventionActive || d.overspeedWarning;
    const limit = String(Math.round(d.permittedKmh));
    const share = (kmh: number): number => Math.max(0, Math.min(100, (kmh / LINE_KMH) * 100));
    this.root.classList.toggle('hot', hot);
    this.text('[data-kmh]', String(Math.round(d.speedKmh)));
    this.text('[data-step]', d.atoEnabled ? 'Autopilot' : STEP[d.notch]);
    this.text('[data-limit]', limit);
    this.el('[data-limit]').style.left = `${Math.max(8.7, Math.min(91.3, share(d.permittedKmh)))}%`;
    this.el('[data-fill]').style.width = `${share(d.speedKmh)}%`;
    this.el('[data-line-label]').setAttribute('aria-label', `Speed limit ${limit} km/h`);
    this.el('[data-signal]').classList.toggle('on', (d.signalState === 'red' || d.redAheadM != null) && !d.finished);

    const eb = d.notch === -4;
    const still = d.speedKmh <= 0.5 && !d.doorsOpen && !d.doorsClosing;
    this.root.classList.toggle('outside', d.cameraMode !== 'cab');
    this.root.classList.toggle('finished', d.finished);
    this.steps('#touch-brake', 'Brake', Math.min(3, Math.max(0, -d.notch)));
    this.steps('#touch-power', 'Power', Math.max(0, d.notch));
    this.el('#touch-brake').classList.toggle('eb', eb);
    this.label('#touch-emergency', eb ? 'Release' : 'Emergency', eb ? 'Release the emergency brake' : 'Emergency brake, press and hold');
    this.el('#touch-emergency').classList.toggle('set', eb);
    this.el('#touch-coast').classList.toggle('set', d.notch === 0 && !d.atoEnabled);
    this.label('#touch-camera', VIEW[d.cameraMode], `Camera, ${VIEW[d.cameraMode]} view`);
    const way = d.direction === 1 ? 'Forward' : 'Reverse';
    this.label('#touch-direction', way, `${way}, change direction`);
    this.el('#touch-direction').classList.toggle('off', !still);

    this.text('#touch-speed b', `${d.gameSpeed}x`);
    this.text('#touch-speed small', !d.speedLock && d.chosenSpeed > d.gameSpeed ? `then ${d.chosenSpeed}x` : '');
    const speed = this.el('#touch-speed');
    speed.classList.toggle('set', d.gameSpeed > 1);
    speed.setAttribute('aria-disabled', String(!!d.speedLock));
    speed.setAttribute('aria-label', d.speedLock ?? speedWords(d.chosenSpeed));

    this.drawPrompt(d);
    this.drawRoute(d);
    if (this.menuOpen) this.drawMenu(d);
  }

  private drawPrompt(d: TouchData): void {
    const p = touchPrompt(d, this.tip);
    this.show('[data-text]', !!p.text);
    if (p.text) this.text('[data-text]', p.text);
    this.show('[data-next]', !!p.limit);
    if (p.limit) {
      this.text('[data-next] b', String(p.limit.kmh));
      this.text('[data-next] span', `in ${p.limit.inM} m`);
    }
    this.show('[data-bar]', p.barM !== undefined);
    if (p.barM !== undefined) {
      this.el('[data-dot]').style.left = `${Math.max(3, Math.min(97, 83 - (p.barM / 60) * 80))}%`;
      this.el('[data-bar]').setAttribute('aria-label', `${p.barM.toFixed(0)} metres to the board`);
    }
    const a = p.action;
    this.show('#touch-action', !!a);
    if (a) {
      const key = `${a.label} ${a.icon}`;
      if (this.el('#touch-action').dataset.shown !== key) {
        this.el('#touch-action').dataset.shown = key;
        this.text('[data-action-label]', a.label);
        this.el('[data-action-icon]').innerHTML = a.icon ? icon(a.icon, 28, 2.4) : '';
      }
      this.shownAction = a.do;
      this.el('#touch-action').classList.toggle('main', !!a.main);
      this.text('[data-action-pct]', a.fillPct === undefined ? '' : `${Math.round(a.fillPct)}%`);
      this.el('[data-boarding]').style.width = `${a.fillPct ?? 0}%`;
    }
    for (const id of ['brake', 'power', 'direction', 'horn', 'emergency'] satisfies TouchNeed[]) {
      this.el(`#touch-${id}`).classList.toggle('need', p.need === id);
    }
  }

  /** The line to take at JLN Stadium, or the route that is set where there is no choice. */
  private drawRoute(d: TouchData): void {
    const r = d.route;
    const busy = this.el('[data-result]').classList.contains('on');
    this.show('[data-lines]', !!r?.choice && !busy);
    this.show('[data-route]', !!r && !r.choice && !busy);
    if (!r) return;
    this.text('[data-route]', r.moving ? `${r.text}. Points moving` : r.text);
    this.text('[data-points]', r.moving ? 'Points moving' : 'Which way next?');
    for (const line of ['blue', 'pink']) this.el(`button[data-line="${line}"]`).setAttribute('aria-pressed', String(line === r.choice));
  }

  private drawMenu(d: TouchData): void {
    const late = Math.round(d.scheduleDeltaSec);
    this.text('[data-score]', d.challenge ? '' : `${d.scoreTotal} points, ${Math.abs(late) <= 10 ? 'on time' : `${Math.abs(late)} s ${late > 0 ? 'late' : 'early'}`}`);
    this.el('#touch-auto').setAttribute('aria-checked', String(d.atoEnabled));
    this.el<HTMLButtonElement>('#touch-auto').disabled = d.challenge;
    this.text('#touch-auto small', d.challenge ? 'Not in challenges' : '');
    this.el('#touch-sound').setAttribute('aria-checked', String(!d.muted));
    this.show('#touch-map', !d.challenge);
  }

  private steps(sel: string, name: string, lit: number): void {
    const b = this.el(sel);
    if (b.dataset.lit === String(lit)) return;
    b.dataset.lit = String(lit);
    b.setAttribute('aria-label', lit ? `${name}, step ${lit}` : name);
  }

  private label(sel: string, text: string, aria: string): void {
    this.text(`${sel} .t-label`, text);
    if (this.el(sel).getAttribute('aria-label') !== aria) this.el(sel).setAttribute('aria-label', aria);
  }

  private text(sel: string, text: string): void {
    const el = this.el(sel);
    if (el.textContent !== text) el.textContent = text;
  }

  private show(sel: string, on: boolean): void {
    this.el(sel).classList.toggle('on', on);
  }
}
