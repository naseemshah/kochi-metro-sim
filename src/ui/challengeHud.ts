// SPDX-License-Identifier: GPL-3.0-or-later
//
// What a challenge shows while it is played: a small panel, short messages, and the cards before a
// run and after a mistake.
import type { ChallengeHudState, ChallengeInfo, StripMark } from '../challenges/types';
import { PHONE, phoneWords } from '../phone';
import { BTN_MAIN, BTN_QUIET, KeyTrap } from './challengeKit';

const words = (text: string): string => (PHONE ? phoneWords(text) : text);

const TONE = { good: 'text-emerald-300', warn: 'text-amber-200', bad: 'text-red-300' };

const FILL = { good: 'bg-emerald-400', warn: 'bg-amber-300', bad: 'bg-red-400' };
const pct = (k: number): number => Math.round(Math.max(0, Math.min(1, k)) * 100);
function bar({ fill, mark }: { fill: number; mark?: number }, tone?: keyof typeof FILL): string {
  const at = mark === undefined ? '' : `<span class="absolute -top-1 h-3.5 w-[3px] -translate-x-1/2 rounded bg-white" style="left:${pct(mark)}%"></span>`;
  return `<div aria-hidden="true" class="relative mb-1.5 mt-0.5 h-1.5 rounded-full bg-white/20"><span class="absolute inset-y-0 left-0 rounded-full ${tone ? FILL[tone] : 'bg-teal-300'}" style="width:${pct(fill)}%"></span>${at}</div>`;
}

/** What each mark on the strip looks like: its row from the top, its height, and its colour. */
const MARK: Record<StripMark['kind'], string> = {
  turn: 'top-0 h-4 rounded-sm bg-slate-100 text-slate-900',
  work: 'top-0 h-4 rounded-sm bg-amber-400 text-slate-900',
  stop: 'top-0 h-8 rounded-sm bg-emerald-400 text-slate-900',
  wet: 'top-[1.2rem] h-[0.45rem] rounded-full bg-sky-400',
  horn: 'top-[1.75rem] h-[0.3rem] rounded-full bg-fuchsia-300',
};
const MARK_NAME: Record<StripMark['kind'], string> = { turn: 'Limit', work: 'Work zone', stop: 'Stop', wet: 'Wet', horn: 'Horn' };

/** The line ahead from the cab, on the left, as far as the strip goes. */
function strip({ spanM, marks }: NonNullable<ChallengeHudState['strip']>): string {
  const x = (m: number): string => ((m / spanM) * 100).toFixed(1);
  const drawn = marks.map((m) => {
    const wide = Math.max(m.text ? 7.5 : 1.2, ((m.to - m.from) / spanM) * 100);
    // Two short limits one after the other would hide each other's figures
    return `<span class="absolute ${MARK[m.kind]} overflow-hidden text-center text-[10px] font-black leading-4" style="left:${x(m.from)}%;width:${wide.toFixed(1)}%">${m.text ?? ''}</span>`;
  });
  const seen = (['wet', 'horn', 'work'] as const).filter((k) => marks.some((m) => m.kind === k));
  const key = seen.map((k) => `<span class="flex items-center gap-1"><span class="inline-block h-1.5 w-3 rounded-full ${MARK[k].split(' ').find((c) => c.startsWith('bg-'))}"></span>${MARK_NAME[k]}</span>`).join('');
  return `<div class="strip mt-2" aria-hidden="true"><div class="relative h-9 overflow-hidden border-b border-white/40">${drawn.join('')}</div>
    <div class="mt-0.5 flex justify-between text-[10px] font-semibold tabular-nums text-slate-200"><span>Here</span><span>${spanM / 1000} km</span></div>
    <div class="flex min-h-4 gap-2.5 text-[10px] font-semibold text-slate-200">${key}</div></div>`;
}

export interface CardButton {
  label: string;
  run: () => void;
}

export class ChallengeHud {
  private readonly panel = document.createElement('div');
  private readonly aside = document.createElement('section');
  private readonly message = document.createElement('div');
  private readonly cardEl = document.createElement('div');
  private readonly keys = new KeyTrap((e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.escape?.();
    }
  });
  private escape: (() => void) | null = null;
  private drawn = '';
  private timer = 0;

  constructor(container: HTMLElement) {
    this.panel.id = 'challenge-panel';
    this.panel.className = 'pointer-events-none fixed right-4 top-36 z-[9] hidden w-60 max-w-[58vw] rounded-2xl glass-pill px-4 py-3 text-white';
    this.message.className = 'pointer-events-none fixed inset-x-0 top-[34%] z-20 mx-auto hidden w-fit max-w-[88vw] rounded-xl bg-slate-950/90 px-4 py-2.5 text-center text-sm font-bold text-white';
    this.message.id = 'challenge-message';
    this.message.setAttribute('role', 'status');
    this.cardEl.id = 'challenge-card';
    this.cardEl.className = 'pointer-events-auto fixed inset-0 z-30 hidden items-center justify-center overflow-y-auto bg-slate-950/65 p-4 text-white';
    this.aside.id = 'challenge-aside';
    this.aside.className = 'pointer-events-none fixed left-4 top-[268px] z-[9] hidden w-[300px] max-w-[40vw] rounded-2xl glass-pill px-4 pb-3.5 pt-3 text-white';
    container.append(this.panel, this.aside, this.message, this.cardEl);
  }

  update(name: string, state: ChallengeHudState | null): void {
    const key = state ? JSON.stringify(state) : '';
    if (key === this.drawn) return;
    this.drawn = key;
    this.panel.classList.toggle('hidden', !state);
    const aside = PHONE ? undefined : state?.aside;
    this.aside.classList.toggle('hidden', !aside);
    if (aside) {
      this.aside.innerHTML = /* html */ `<div class="text-xs font-bold text-teal-200">${aside.title}</div>${aside.items
        .map((i) => `<p class="mt-2 text-sm font-bold leading-snug">${i.name}</p><p class="text-[13px] leading-snug ${i.tone ? TONE[i.tone] : 'text-slate-200'}">${i.line}</p>`).join('')}`;
    }
    if (!state) return;
    this.panel.innerHTML = /* html */ `
      <div class="text-xs font-bold text-teal-200">${name}</div>
      <dl class="mt-1 space-y-0.5">${state.rows
        .map((r) => (typeof r.bar !== 'number'
          ? `<div class="flex items-baseline justify-between gap-3"><dt class="text-xs text-slate-200">${r.label}</dt><dd class="m-0 whitespace-nowrap text-base font-extrabold tabular-nums ${r.tone ? TONE[r.tone] : ''}">${r.value}</dd></div>${r.bar ? bar(r.bar, r.tone) : ''}`
          : `<div class="gauge flex items-center gap-2 py-0.5"><dt class="w-[4.6rem] shrink-0 text-xs text-slate-200">${r.label}</dt><dd class="m-0 flex flex-1 items-center gap-2"><span class="h-2 flex-1 overflow-hidden rounded-full bg-white/15"><span class="block h-full rounded-full ${FILL[r.tone ?? 'good']}" style="width:${Math.round(r.bar * 100)}%"></span></span>${r.value ? `<span class="w-9 text-right text-xs font-bold tabular-nums">${r.value}</span>` : ''}</dd></div>`))
        .join('')}</dl>${state.strip ? strip(state.strip) : ''}
      ${state.note ? `<p class="mt-2 border-t border-white/15 pt-2 text-[13px] font-semibold leading-snug text-amber-100">${words(state.note)}</p>` : ''}`;
  }

  say(text: string): void {
    this.message.textContent = words(text);
    this.message.classList.remove('hidden');
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.message.classList.add('hidden'), 2600);
  }

  briefing(c: ChallengeInfo, start: () => void, back: () => void): void {
    const b = c.play!.briefing;
    const keys = b.keys?.length && !PHONE
      ? `<div class="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">${b.keys.map(([k, does]) => `<span><kbd class="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[13px]">${k}</kbd> ${does}</span>`).join('')}</div>`
      : '';
    this.card(c.name, `<p class="text-base leading-snug">${b.goal}</p><ul class="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-snug text-slate-100">${b.rules.map((r) => `<li>${words(r)}</li>`).join('')}</ul>${keys}`,
      [{ label: 'Start', run: start }, { label: 'Back', run: back }], back);
  }

  /** A card with one main button first. Esc does `escape`. */
  card(title: string, body: string, buttons: CardButton[], escape: () => void): void {
    this.message.classList.add('hidden');
    this.cardEl.innerHTML = /* html */ `
      <div role="dialog" aria-modal="true" aria-label="${title}" class="glass-pill-light w-full max-w-lg rounded-2xl p-5 sm:p-6">
        <h2 class="mb-2 text-2xl font-black leading-tight">${title}</h2>${words(body)}
        <div class="mt-5 flex flex-wrap gap-2">${buttons.map((_, i) => `<button data-i="${i}" class="${i === 0 ? `${BTN_MAIN} flex-1` : BTN_QUIET}"></button>`).join('')}</div>
      </div>`;
    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((el) => {
      const b = buttons[Number(el.dataset.i)];
      el.textContent = b.label;
      el.addEventListener('click', () => {
        this.closeCard();
        b.run();
      });
    });
    this.escape = () => {
      this.closeCard();
      escape();
    };
    this.cardEl.classList.replace('hidden', 'flex');
    this.keys.set(true);
    this.cardEl.querySelector<HTMLButtonElement>('[data-i="0"]')!.focus();
  }

  closeCard(): void {
    this.cardEl.classList.replace('flex', 'hidden');
    this.keys.set(false);
  }

  clear(): void {
    this.update('', null);
    this.message.classList.add('hidden');
    this.closeCard();
  }
}
