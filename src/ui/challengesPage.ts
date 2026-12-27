// SPDX-License-Identifier: GPL-3.0-or-later
//
// The page where a challenge is picked: three groups of cards, and a panel about the one in focus.
import { CHALLENGES, GROUPS, MEDAL_TOTAL, SOURCES } from '../challenges/registry';
import type { ChallengeStore } from '../challenges/store';
import { MEDALS, type ChallengeId, type ChallengeInfo } from '../challenges/types';
import type { StationData } from '../types';
import { BTN_MAIN, BTN_QUIET, FOCUS, GROUP_DOT, GROUP_NAME, KeyTrap, MEDAL_FILL, MEDAL_NAME, medalDiscs, pictureOf } from './challengeKit';

export interface ChallengesPageCallbacks {
  onStory: (id: ChallengeId) => void;
  onDrive: (id: ChallengeId) => void;
  onBack: () => void;
}

export class ChallengesPage {
  private readonly root = document.createElement('div');
  private readonly panel: HTMLElement;
  private readonly keys: KeyTrap;
  /** The card that stays shown when the pointer leaves. */
  private selected: ChallengeId = CHALLENGES[0].id;
  private shown: ChallengeId | null = null;

  constructor(
    container: HTMLElement,
    private readonly stations: StationData[],
    private readonly store: ChallengeStore,
    private readonly cb: ChallengesPageCallbacks
  ) {
    this.root.id = 'challenges-page';
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden overflow-y-auto slim-scroll bg-slate-950/72 text-white';
    this.root.innerHTML = /* html */ `
      <div class="mx-auto flex min-h-full max-w-[1380px] flex-col gap-3 px-4 pb-24 pt-4 lg:px-6 lg:pb-5">
        <header class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div class="min-w-0">
            <button data-back class="mb-1 -ml-2 cursor-pointer rounded-lg px-2 py-1 text-xs font-bold text-teal-200 hover:bg-white/10 ${FOCUS}">← Home</button>
            <h1 class="text-3xl font-black leading-none tracking-tight">Challenges</h1>
            <p class="mt-1.5 text-sm text-slate-200">Short runs from the real line. Pick one, read its story, then drive. ${CHALLENGES.some((c) => !c.play) ? '<b class="text-teal-200">More challenges are coming soon.</b>' : ''}</p>
          </div>
          <div class="flex items-center gap-2">
            <button data-sources class="${BTN_QUIET} !py-1.5 !text-xs">Sources</button>
            <div data-count class="glass-pill rounded-full px-3.5 py-1.5 text-sm font-bold tabular-nums"></div>
          </div>
        </header>
        <div class="grid flex-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21.5rem]">
          <div data-groups class="grid gap-4 lg:grid-cols-3 lg:gap-3"></div>
          <aside data-panel aria-live="polite" class="glass-pill-light flex flex-col overflow-hidden rounded-2xl max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-10 max-lg:max-h-[88dvh] max-lg:rounded-b-none max-lg:transition-transform lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]"></aside>
        </div>
      </div>
      <dialog data-dialog class="m-auto w-[min(34rem,92vw)] rounded-2xl border border-white/20 bg-slate-900 p-5 text-white backdrop:bg-black/60">
        <h2 class="text-lg font-extrabold">Sources</h2>
        <p class="mt-1 text-sm text-slate-200">The stories lean on these reports. Ferry times, passengers and scores are made up for the game.</p>
        <ol class="mt-3 max-h-[52vh] space-y-1.5 overflow-y-auto pr-2 text-sm slim-scroll">${SOURCES.map(
          (s) => `<li><span class="tabular-nums text-slate-300">${s.n}.</span> <a class="text-teal-200 underline underline-offset-2 hover:text-white" href="${s.url}" target="_blank" rel="noopener noreferrer">${s.title}</a></li>`
        ).join('')}</ol>
        <form method="dialog" class="mt-4 text-right"><button class="${BTN_QUIET}">Close</button></form>
      </dialog>`;
    this.panel = this.root.querySelector('[data-panel]')!;
    this.root.querySelector('[data-back]')!.addEventListener('click', () => this.cb.onBack());
    this.root.querySelector('[data-sources]')!.addEventListener('click', () => this.dialog.showModal());
    this.keys = new KeyTrap((e) => this.onKey(e));
    container.appendChild(this.root);
  }

  private get dialog(): HTMLDialogElement {
    return this.root.querySelector('[data-dialog]')!;
  }

  show(id?: ChallengeId): void {
    if (id) this.selected = id;
    this.shown = null;
    this.root.querySelector('[data-count]')!.textContent = `${this.store.medalCount()} of ${MEDAL_TOTAL} medals`;
    this.root.querySelector('[data-groups]')!.innerHTML = GROUPS.map(
      (g) => /* html */ `
      <section aria-labelledby="ch-${g.id}">
        <h2 id="ch-${g.id}" class="mb-2 flex items-center gap-2 text-base font-extrabold"><span class="h-2.5 w-2.5 rounded-full ${GROUP_DOT[g.id]}"></span>${g.name}</h2>
        <div class="grid gap-2.5">${CHALLENGES.filter((c) => c.group === g.id).map((c) => this.card(c)).join('')}</div>
      </section>`
    ).join('');
    this.cards().forEach((b) => {
      const cid = b.dataset.card as ChallengeId;
      b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.detail(cid));
      b.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && this.detail(this.selected));
      b.addEventListener('focus', () => this.detail(cid));
      b.addEventListener('click', () => this.select(cid, true));
    });
    this.root.classList.remove('hidden');
    this.keys.set(true);
    this.select(this.selected, false);
    this.root.scrollTop = 0;
    this.root.querySelector<HTMLElement>(`[data-card="${this.selected}"]`)?.focus({ preventScroll: true });
  }

  hide(): void {
    this.root.classList.add('hidden');
    this.keys.set(false);
    this.dialog.close();
  }

  private cards(): HTMLButtonElement[] {
    return [...this.root.querySelectorAll<HTMLButtonElement>('[data-card]')];
  }

  private card(c: ChallengeInfo): string {
    const rec = this.store.get(c.id);
    const state = c.play ? medalDiscs(c, rec.medal) : '<span class="text-xs font-bold text-slate-200">Coming soon</span>';
    return /* html */ `
      <button data-card="${c.id}" class="group block w-full cursor-pointer overflow-hidden rounded-xl border border-white/14 bg-slate-950/70 text-left transition hover:border-teal-200/70 aria-pressed:border-teal-300 aria-pressed:bg-teal-950/80 ${FOCUS}">
        <span class="block h-14 overflow-hidden bg-slate-800"><img src="${pictureOf(c)}" alt="" loading="lazy" onerror="this.remove()" class="h-full w-full object-cover ${c.play ? '' : 'opacity-55 grayscale'}" /></span>
        <span class="block px-3 pb-2 pt-1.5">
          <span class="flex items-center justify-between gap-2"><span class="truncate text-[15px] font-extrabold">${c.name}</span>${state}</span>
          <span class="block truncate text-[13px] text-slate-100">${c.line}</span>
          <span class="mt-0.5 block truncate text-xs text-slate-300">${c.place}</span>
          <span class="block truncate text-xs text-slate-300">${c.minutes} · <span class="font-bold text-teal-200">${c.skill}</span></span>
        </span>
      </button>`;
  }

  private select(id: ChallengeId, openSheet: boolean): void {
    this.selected = id;
    this.cards().forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.card === id)));
    this.detail(id);
    this.sheet(openSheet);
  }

  /** On a narrow screen the panel is a sheet that slides up from the bottom. */
  private sheet(open: boolean): void {
    this.panel.classList.toggle('max-lg:translate-y-full', !open);
    this.panel.classList.toggle('max-lg:invisible', !open);
  }

  private detail(id: ChallengeId): void {
    if (this.shown === id) return;
    this.shown = id;
    const c = CHALLENGES.find((x) => x.id === id)!;
    const rec = this.store.get(id);
    const best = rec.best ? `<p class="text-sm"><span class="text-slate-300">Your best:</span> <strong>${rec.best.figure}</strong> ${rec.best.caption}</p>` : '';
    const medals = c.medals
      ? `<div><h3 class="mb-1 text-xs font-bold text-teal-200">Medals</h3><ul class="space-y-0.5 text-sm">${MEDALS.map(
          (m) => `<li class="flex items-center gap-2"><span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:${MEDAL_FILL[m]}"></span><span class="w-14 font-bold">${MEDAL_NAME[m]}</span><span class="text-slate-100">${c.medals![m]}</span></li>`
        ).join('')}</ul></div>`
      : '<p class="text-sm text-slate-200">No medals and no score.</p>';
    const main = !c.play ? 'Coming soon' : rec.storySeen ? 'Drive' : 'Read the story';
    const second = !c.play ? '' : rec.storySeen ? 'Read the story again' : 'Skip the story and drive';
    this.panel.innerHTML = /* html */ `
      <div class="relative h-24 shrink-0 overflow-hidden bg-slate-800 min-[1280px]:h-28">
        <img src="${pictureOf(c)}" alt="" onerror="this.remove()" class="h-full w-full object-cover" />
        <button data-close aria-label="Close" class="absolute right-2 top-2 h-9 w-9 cursor-pointer rounded-full bg-slate-950/80 text-lg leading-none lg:hidden ${FOCUS}">×</button>
      </div>
      <div class="flex min-h-0 flex-col gap-2.5 overflow-y-auto p-4 slim-scroll">
        <div>
          <div class="flex items-center gap-2 text-xs font-bold text-slate-200"><span class="h-2 w-2 rounded-full ${GROUP_DOT[c.group]}"></span>${GROUP_NAME[c.group]} · ${c.minutes} · ${c.skill}</div>
          <h2 class="text-xl font-black leading-tight">${c.name}</h2>
          <p class="mt-1 text-sm leading-snug text-slate-100">${c.tale}</p>
        </div>
        ${this.lineMap(c)}
        <div><h3 class="mb-1 text-xs font-bold text-teal-200">What makes it hard</h3><ul class="list-disc space-y-0.5 pl-4 text-sm text-slate-100">${c.hard.map((h) => `<li>${h}</li>`).join('')}</ul></div>
        ${medals}${best}
      </div>
      <div class="flex shrink-0 flex-col gap-1.5 border-t border-white/12 p-3">
        <button data-main class="${BTN_MAIN}" ${c.play ? '' : 'disabled'}>${main}</button>
        ${second ? `<button data-second class="cursor-pointer rounded-lg py-1.5 text-sm font-bold text-teal-100 hover:bg-white/10 ${FOCUS}">${second}</button>` : ''}
      </div>`;
    const story = (): void => this.cb.onStory(id);
    const drive = (): void => this.cb.onDrive(id);
    this.panel.querySelector('[data-main]')!.addEventListener('click', rec.storySeen ? drive : story);
    this.panel.querySelector('[data-second]')?.addEventListener('click', rec.storySeen ? story : drive);
    this.panel.querySelector('[data-close]')!.addEventListener('click', () => {
      this.sheet(false);
      this.root.querySelector<HTMLElement>(`[data-card="${id}"]`)?.focus({ preventScroll: true });
    });
  }

  private lineMap(c: ChallengeInfo): string {
    const at = (code: string): number => this.stations.findIndex((s) => s.code === code);
    const [a, b] = c.stretch.map(at).sort((p, q) => p - q);
    const x = (i: number): number => 6 + i * 12;
    const dots = this.stations.map((_, i) => {
      const on = i >= a && i <= b;
      return `<circle cx="${x(i)}" cy="8" r="${on ? 4 : 2.6}" class="${on ? 'fill-teal-300' : 'fill-white/40'}"/>`;
    });
    return /* html */ `
      <figure class="m-0"><svg viewBox="0 0 300 16" class="block w-full" role="img" aria-label="${c.place}">
        <path d="M6 8H294" class="stroke-white/25" stroke-width="1.5"/><path d="M${x(a)} 8H${x(b)}" class="stroke-teal-300" stroke-width="3"/>${dots.join('')}
      </svg><figcaption class="flex justify-between text-xs text-slate-300"><span>Aluva</span><span class="font-bold text-teal-100">${c.place}</span><span>Thrippunithura</span></figcaption></figure>`;
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dialog.open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      const sheetOpen = window.innerWidth < 1024 && !this.panel.classList.contains('max-lg:invisible');
      if (sheetOpen) this.panel.querySelector<HTMLElement>('[data-close]')!.click();
      else this.cb.onBack();
      return;
    }
    const card = (document.activeElement as HTMLElement | null)?.dataset.card as ChallengeId | undefined;
    if (!card) return;
    if (e.key === 'Enter') {
      // Keeps the card, then offers its button: a second Enter goes on
      e.preventDefault();
      this.select(card, true);
      this.panel.querySelector<HTMLButtonElement>('[data-main]:not(:disabled)')?.focus();
      return;
    }
    const cols = GROUPS.map((g) => CHALLENGES.filter((c) => c.group === g.id).map((c) => c.id));
    let col = cols.findIndex((ids) => ids.includes(card));
    let row = cols[col].indexOf(card);
    if (e.key === 'ArrowDown') row++;
    else if (e.key === 'ArrowUp') row--;
    else if (e.key === 'ArrowRight') col++;
    else if (e.key === 'ArrowLeft') col--;
    else return;
    e.preventDefault();
    const ids = cols[Math.max(0, Math.min(cols.length - 1, col))];
    const to = ids[Math.max(0, Math.min(ids.length - 1, row))];
    this.root.querySelector<HTMLElement>(`[data-card="${to}"]`)?.focus();
  }
}
