// SPDX-License-Identifier: GPL-3.0-or-later
//
// The page where a challenge is picked: three groups of cards, and a panel about the one in focus.
import { CHALLENGES, GROUPS, MEDAL_TOTAL, SOURCES } from '../challenges/registry';
import type { ChallengeStore } from '../challenges/store';
import { MEDALS, type ChallengeId, type ChallengeInfo } from '../challenges/types';
import type { StationData } from '../types';
import { GROUP_DOT, GROUP_NAME, KeyTrap, MEDAL_FILL, MEDAL_NAME, medalDiscs, pictureOf } from './challengeKit';

const LIGHT_FOCUS = 'focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#08212b]';
const TRIP_BTN_MAIN = `cursor-pointer rounded-[10px] bg-[#00696e] hover:bg-[#00585c] px-4 py-2.5 text-[17px] font-bold text-white transition disabled:cursor-not-allowed disabled:bg-[#e3eceb] disabled:text-[#3b5a62] ${LIGHT_FOCUS}`;
const TRIP_BTN_SUB = `cursor-pointer rounded-[10px] bg-[#eef5f5] hover:bg-[#d5e4e4] px-4 py-2 text-[15px] font-bold text-[#08212b] transition ${LIGHT_FOCUS}`;
const TRIP_PILL = `cursor-pointer rounded-[10px] border-2 border-[#a3bfbf] bg-white hover:border-[#00696e] px-3.5 py-1.5 text-sm font-bold text-[#08212b] transition ${LIGHT_FOCUS}`;

export interface ChallengesPageCallbacks {
  onStory: (id: ChallengeId) => void;
  onDrive: (id: ChallengeId) => void;
  /** A card was opened, so its story may be next. */
  onPick: (id: ChallengeId) => void;
  onBack: () => void;
  onFriend: () => void;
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
    this.root.style.fontFamily = "'Manjari', 'Noto Sans Malayalam', system-ui, sans-serif";
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden overflow-y-auto slim-scroll bg-gradient-to-b from-[#eef5f5]/92 via-white/88 to-[#eef5f5]/94 text-[#08212b] backdrop-blur-md';
    this.root.innerHTML = /* html */ `
      <div class="mx-auto flex min-h-full max-w-[1380px] flex-col gap-4 px-4 pb-24 pt-5 lg:px-8 lg:pb-6">
        <header class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div class="min-w-0">
            <button data-back class="mb-1 -ml-2 cursor-pointer rounded-lg px-2 py-1 text-sm font-bold text-[#00696e] hover:bg-[#d5e4e4]/60 hover:underline ${LIGHT_FOCUS}">← Home</button>
            <h1 class="text-4xl font-bold leading-tight tracking-tight text-[#08212b]">Challenges</h1>
            <p class="mt-1 text-[16px] text-[#3b5a62]">Short runs from the real line. Pick one, read its story, then drive. ${CHALLENGES.some((c) => !c.play) ? '<b class="text-[#00696e]">More challenges are coming soon.</b>' : ''}</p>
          </div>
          <div class="flex items-center gap-2.5">
            <button data-sources class="${TRIP_PILL}">Sources</button>
            <div data-count class="rounded-[10px] border-2 border-[#a3bfbf] bg-[#eef5f5] px-3.5 py-1.5 text-sm font-bold tabular-nums text-[#08212b]"></div>
          </div>
        </header>
        <div class="grid flex-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div data-groups class="grid gap-4 lg:grid-cols-3 lg:gap-3.5"></div>
          <aside data-panel aria-live="polite" class="flex flex-col overflow-hidden rounded-[12px] border-2 border-[#a3bfbf] bg-white text-[#08212b] shadow-lg max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-10 max-lg:max-h-[88dvh] max-lg:rounded-b-none max-lg:transition-transform lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]"></aside>
        </div>
      </div>
      <dialog data-dialog class="m-auto w-[min(34rem,92vw)] rounded-[12px] border-2 border-[#a3bfbf] bg-white p-6 text-[#08212b] shadow-xl backdrop:bg-[#08212b]/55">
        <h2 class="text-2xl font-bold leading-tight text-[#08212b]">Sources</h2>
        <p class="mt-1 text-[15px] text-[#3b5a62]">The stories lean on these reports. Ferry times, passengers and scores are made up for the game.</p>
        <ol class="mt-3 max-h-[52vh] space-y-2 overflow-y-auto pr-2 text-sm text-[#08212b] slim-scroll">${SOURCES.map(
          (s) => `<li class="border-b border-[#d5e4e4] pb-1.5 last:border-0"><span class="tabular-nums text-[#3b5a62]">${s.n}.</span> <a class="font-bold text-[#00696e] underline underline-offset-2 hover:text-[#08212b]" href="${s.url}" target="_blank" rel="noopener noreferrer">${s.title}</a></li>`
        ).join('')}</ol>
        <form method="dialog" class="mt-4"><button class="w-full ${TRIP_BTN_MAIN}">Close</button></form>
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
        <h2 id="ch-${g.id}" class="mb-2.5 flex items-center gap-2 text-[17px] font-bold text-[#08212b]"><span class="h-3 w-3 rounded-full border border-[#08212b]/45 ${GROUP_DOT[g.id]}"></span>${g.name}</h2>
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
    const state = c.play
      ? medalDiscs(c, rec.medal, 12, true, rec.seen)
      : '<span class="shrink-0 rounded-full bg-[#d5e4e4] px-2 py-0.5 text-[11px] font-bold text-[#3b5a62]">Coming soon</span>';
    return /* html */ `
      <button data-card="${c.id}" class="group block w-full cursor-pointer overflow-hidden rounded-[10px] border-2 border-[#a3bfbf] bg-white text-left text-[#08212b] shadow-sm transition hover:border-[#00696e] aria-pressed:border-[#00696e] aria-pressed:bg-[#eef5f5] aria-pressed:shadow-md ${LIGHT_FOCUS}">
        <span class="block h-14 overflow-hidden bg-[#d5e4e4]"><img src="${pictureOf(c)}" alt="" loading="lazy" onerror="this.remove()" class="h-full w-full object-cover ${c.play ? '' : 'opacity-65 grayscale'}" /></span>
        <span class="block px-3.5 pb-2.5 pt-2">
          <span class="flex items-center justify-between gap-2"><span class="truncate text-[16px] font-bold leading-snug text-[#08212b]">${c.name}</span>${state}</span>
          <span class="block truncate text-[13px] text-[#08212b]">${c.line}</span>
          <span class="mt-0.5 block truncate text-xs text-[#3b5a62]">${c.place}</span>
          <span class="block truncate text-xs text-[#3b5a62]">${c.minutes} · <span class="font-bold text-[#00696e]">${c.skill}</span></span>
        </span>
      </button>`;
  }

  private select(id: ChallengeId, openSheet: boolean): void {
    this.cb.onPick(id);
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
    const best = rec.best ? `<p class="text-sm text-[#08212b]"><span class="text-[#3b5a62]">Your best:</span> <strong>${rec.best.figure}</strong> ${rec.best.caption}</p>` : '';
    const medals = c.medals
      ? `<div><h3 class="mb-1 text-xs font-bold text-[#00696e]">Medals</h3><ul class="space-y-0.5 text-sm">${MEDALS.map(
          (m) => `<li class="flex items-center gap-2"><span class="h-2.5 w-2.5 shrink-0 rounded-full border border-[#08212b]/30" style="background:${MEDAL_FILL[m]}"></span><span class="w-14 font-bold text-[#08212b]">${MEDAL_NAME[m]}</span><span class="text-[#3b5a62]">${c.medals![m]}</span></li>`
        ).join('')}</ul></div>`
      : `<p class="text-sm text-[#3b5a62]">No medals and no score.${rec.seen ? ' <strong class="text-[#08212b]">Seen.</strong>' : ''}</p>`;
    const main = !c.play ? 'Coming soon' : rec.storySeen ? (c.medals ? 'Drive' : 'Ride') : 'Read the story';
    const second = !c.play ? '' : rec.storySeen ? 'Read the story again' : `Skip the story and ${c.medals ? 'drive' : 'ride'}`;
    this.panel.innerHTML = /* html */ `
      <div class="relative h-28 shrink-0 overflow-hidden bg-[#d5e4e4]">
        <img src="${pictureOf(c)}" alt="" onerror="this.remove()" class="h-full w-full object-cover ${c.play ? '' : 'opacity-70 grayscale'}" />
        <button data-close aria-label="Close" class="absolute right-2 top-2 h-9 w-9 cursor-pointer rounded-full border-2 border-[#a3bfbf] bg-white/90 text-lg font-bold leading-none text-[#08212b] lg:hidden ${LIGHT_FOCUS}">×</button>
      </div>
      <div class="flex min-h-0 flex-col gap-3 overflow-y-auto p-4 slim-scroll">
        <div>
          <div class="flex items-center gap-2 text-xs font-bold text-[#3b5a62]"><span class="h-2.5 w-2.5 rounded-full border border-[#08212b]/40 ${GROUP_DOT[c.group]}"></span>${GROUP_NAME[c.group]} · ${c.minutes} · ${c.skill}</div>
          <h2 class="mt-0.5 text-[22px] font-bold leading-tight text-[#08212b]">${c.name}</h2>
          <p class="mt-1 text-sm leading-snug text-[#08212b]">${c.tale}</p>
        </div>
        ${this.lineMap(c)}
        <div><h3 class="mb-1 text-xs font-bold text-[#00696e]">${c.medals ? 'What makes it hard' : 'What to do'}</h3><ul class="list-disc space-y-0.5 pl-4 text-sm text-[#08212b]">${c.hard.map((h) => `<li>${h}</li>`).join('')}</ul></div>
        ${medals}${best}
      </div>
      <div class="flex shrink-0 flex-col gap-2 border-t border-[#d5e4e4] bg-[#eef5f5] p-3">
        <button data-main class="${TRIP_BTN_MAIN}" ${c.play ? '' : 'disabled'}>${main}</button>
        ${c.friend ? `<button data-friend class="${TRIP_BTN_SUB}">Race a friend</button>` : ''}
        ${second ? `<button data-second class="${TRIP_BTN_SUB}">${second}</button>` : ''}
      </div>`;
    const story = (): void => this.cb.onStory(id);
    const drive = (): void => this.cb.onDrive(id);
    this.panel.querySelector('[data-main]')!.addEventListener('click', rec.storySeen ? drive : story);
    this.panel.querySelector('[data-second]')?.addEventListener('click', rec.storySeen ? story : drive);
    this.panel.querySelector('[data-friend]')?.addEventListener('click', () => this.cb.onFriend());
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
      return `<circle cx="${x(i)}" cy="8" r="${on ? 4 : 2.6}" class="${on ? 'fill-[#00696e]' : 'fill-[#a3bfbf]'}"/>`;
    });
    return /* html */ `
      <figure class="m-0 rounded-[8px] bg-[#eef5f5] px-2.5 py-2"><svg viewBox="0 0 300 16" class="block w-full" role="img" aria-label="${c.place}">
        <path d="M6 8H294" class="stroke-[#a3bfbf]" stroke-width="1.5"/><path d="M${x(a)} 8H${x(b)}" class="stroke-[#00696e]" stroke-width="3"/>${dots.join('')}
      </svg><figcaption class="mt-1 flex justify-between text-xs text-[#3b5a62]"><span>Aluva</span><span class="font-bold text-[#00696e]">${c.place}</span><span>Thrippunithura</span></figcaption></figure>`;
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
