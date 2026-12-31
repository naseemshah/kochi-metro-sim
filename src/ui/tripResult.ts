// SPDX-License-Identifier: GPL-3.0-or-later
//
// The end of a trip: the points it brought, every stop on the line, a word from Latha, and the way to the next level.
import { TOP_LEVEL, levelAt, levelInfo, onTime } from '../progress/levels';
import type { TripPoints } from '../progress/store';
import { GOAL_POINTS } from '../progress/levels';
import { bestStop, tipFor } from '../progress/tips';
import type { StationScore } from '../types';
import { KeyTrap, reducedMotion } from './challengeKit';
import { TICK, button, esc, icon, num } from './kit';

export interface TripView {
  from: string;
  to: string;
  stops: readonly StationScore[];
  autoStops: ReadonlySet<string>;
  points: TripPoints;
  /** What the main button starts, as in "Muttom to Edappally". */
  next: string;
}

export interface TripActions {
  next: () => void;
  again: () => void;
  home: () => void;
}

/** Stops in rows short enough to read. */
export function rowsOf<T>(stops: readonly T[], most = 6): T[][] {
  const n = Math.max(1, Math.ceil(stops.length / most));
  const size = Math.ceil(stops.length / n);
  return Array.from({ length: n }, (_, i) => stops.slice(i * size, (i + 1) * size)).filter((r) => r.length);
}

/** The bar towards the next level: what there was, and what this trip added. */
export function climb(before: number, earned: number): { had: number; added: number; next: number | null; left: number } {
  const level = levelAt(before);
  if (level >= TOP_LEVEL) return { had: 1, added: 0, next: null, left: 0 };
  const [a, b] = [levelInfo(level).points, levelInfo(level + 1).points];
  const had = (before - a) / (b - a);
  return { had, added: Math.min(1 - had, earned / (b - a)), next: level + 1, left: Math.max(0, b - before - earned) };
}

const when = (s: StationScore): string => {
  if (onTime(s)) return '<span class="tr-when">on time</span>';
  const sec = Math.round(Math.abs(s.scheduleDeltaSec));
  return `<span class="tr-when late">${sec < 100 ? `${sec} s` : `${Math.round(sec / 60)} min`} ${s.scheduleDeltaSec > 0 ? 'late' : 'early'}</span>`;
};

export class TripResult {
  private readonly root = document.createElement('div');
  private act: TripActions | null = null;
  private readonly keys = new KeyTrap((e) => {
    if (e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    this.press('home');
  });

  constructor(container: HTMLElement) {
    this.root.id = 'trip-result';
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => {
      const what = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do;
      if (what) this.press(what as keyof TripActions);
    });
    container.appendChild(this.root);
  }

  show(v: TripView, act: TripActions): void {
    this.act = act;
    const own = v.stops.filter((s) => !v.autoStops.has(s.stationCode));
    const best = own.length > 1 ? bestStop(own) : null;
    const { points: p } = v;
    const to = climb(p.before, p.earned);
    const target = to.next ? levelInfo(to.next) : null;
    const rows = rowsOf(v.stops, v.stops.length > 12 ? 8 : 6);
    const stop = (s: StationScore): string => {
      const auto = v.autoStops.has(s.stationCode);
      const off = Math.abs(s.stopErrorM);
      const under = auto ? '<span class="tr-when">autopilot</span>' : s.missed ? '<span class="tr-when late">missed</span>' : `<span>${off.toFixed(1)} m off</span>${when(s)}`;
      return `<li class="${s === best ? 'best' : ''} ${auto ? 'auto' : ''}">${s === best ? '<em>Best stop</em>' : ''}
        <div class="tr-ring" style="--p:${auto ? 0 : s.totalPts}"><b>${auto ? 'A' : s.totalPts}</b></div><strong>${esc(s.stationName)}</strong>${under}</li>`;
    };
    const notes = [
      ...p.goals.map((g) => `<span class="tr-goal"><i>${icon(TICK, 17, 3.4)}</i><span>Goal done: ${esc(g.done)} <b>+${GOAL_POINTS}</b></span></span>`),
      ...(p.halved ? ['<span class="tr-goal plain"><span>Stops you had made before earned half</span></span>'] : []),
    ];
    this.root.innerHTML = /* html */ `
      <div class="tr-latha"><img src="/onboarding/latha-platform.webp" alt="Latha"><p>“${esc(tipFor(own.length ? own : v.stops, v.stops.length > 0 && !own.length))}”</p></div>
      <div class="tr-main" role="dialog" aria-modal="true" aria-labelledby="tr-title">
        <div class="tr-head"><div><h2 id="tr-title">${esc(v.from)} to ${esc(v.to)}</h2><p class="tr-points"><b>${num(p.earned)}</b><span>points</span></p></div><div class="tr-goals">${notes.join('')}</div></div>
        <div class="tr-stops slim-scroll ${rows.length > 1 ? 'many' : ''} ${rows[0].length > 6 ? 'wide' : ''}">${rows.map((r, i) => `
          <ol style="--n:${rows[0].length + 1}">${i ? '<li class="tr-from more" aria-hidden="true"></li>' : `<li class="tr-from"><i></i><strong>${esc(v.from)}</strong></li>`}${r.map(stop).join('')}</ol>`).join('')}</div>
        ${target ? `<div class="tr-next"><img src="${target.picture}" alt=""><div>
          <b>${to.left ? `${num(to.left)} more points to open ${esc(target.opens)}` : `Level ${target.n} reached`}</b>
          <div class="kc-bar two" role="progressbar" aria-label="Points to the next level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((to.had + to.added) * 100)}"><i style="width:${to.had * 100}%"></i><i class="new" style="width:0"></i></div>
          <span><span>${num(p.before + p.earned)} points</span><span>Level ${target.n} at ${num(target.points)}</span></span></div></div>` : `<div class="tr-next"><div><b>Every route is open</b><span><span>${num(p.before + p.earned)} points</span></span></div></div>`}
        <div class="tr-buttons">${button('next', `Next trip: ${v.next}`, 'main', true)}${button('again', 'Drive it again', 'quiet', true)}${button('home', 'Home', 'quiet', true)}</div>
      </div>`;
    this.root.hidden = false;
    this.keys.set(true);
    this.root.querySelector<HTMLElement>('.kc-btn.main')!.focus();
    const fresh = this.root.querySelector<HTMLElement>('.kc-bar .new');
    // The bar grows by what the trip brought
    const fill = (): void => void (fresh && (fresh.style.width = `${to.added * 100}%`));
    if (reducedMotion()) fill();
    else window.setTimeout(fill, 350);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  hide(): void {
    this.root.hidden = true;
    this.keys.set(false);
  }

  private press(what: keyof TripActions): void {
    this.hide();
    this.act?.[what]();
  }
}
