// SPDX-License-Identifier: GPL-3.0-or-later
//
// The cards of a race between two friends: making or joining a room, getting ready, and who won.
import { CODE_LENGTH } from '../net/raceTalk';
import { PHONE, phoneWords } from '../phone';
import { BTN_MAIN, BTN_QUIET, KeyTrap } from './challengeKit';

export interface LobbyPlayer {
  train: string;
  here: boolean;
  ready: boolean;
}

export type LobbyView =
  | { at: 'choose'; wrong?: string }
  | { at: 'joining'; code: string; text: string }
  | { at: 'room'; code: string; link: string; me: LobbyPlayer; friend: LobbyPlayer | null; rules: string[]; lost: boolean }
  | { at: 'result'; title: string; lines: string[]; me: LobbyPlayer; friend: LobbyPlayer | null; lost: boolean }
  | { at: 'trouble'; text: string };

export interface LobbyActions {
  make: () => void;
  join: (typed: string) => void;
  ready: (on: boolean) => void;
  leave: () => void;
}

const safe = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class RaceLobby {
  private readonly root = document.createElement('div');
  private readonly keys = new KeyTrap((e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.act.leave();
    }
  });
  private drawn = '';

  constructor(container: HTMLElement, private readonly act: LobbyActions) {
    this.root.id = 'race-lobby';
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden items-center justify-center overflow-y-auto bg-slate-950/55 p-4 text-white';
    container.append(this.root);
  }

  hide(): void {
    this.drawn = '';
    this.root.classList.replace('flex', 'hidden');
    this.keys.set(false);
  }

  show(v: LobbyView): void {
    const key = JSON.stringify(v);
    if (key === this.drawn) return;
    this.drawn = key;
    const typed = this.root.querySelector<HTMLInputElement>('[data-code]')?.value ?? '';
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.act;
    this.root.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Race a friend" class="glass-pill-light m-auto w-full max-w-lg rounded-2xl p-5 sm:p-6">${this.body(v)}</div>`;
    this.root.classList.replace('hidden', 'flex');
    this.keys.set(true);

    const on = (name: string, run: () => void): void => this.root.querySelector(`[data-act="${name}"]`)?.addEventListener('click', run);
    on('make', () => this.act.make());
    on('leave', () => this.act.leave());
    on('ready', () => this.act.ready(true));
    on('wait', () => this.act.ready(false));
    on('copy', () => v.at === 'room' && void this.copy(v.link));
    const input = this.root.querySelector<HTMLInputElement>('[data-code]');
    if (input) {
      input.value = typed;
      this.root.querySelector('form')!.addEventListener('submit', (e) => {
        e.preventDefault();
        this.act.join(input.value);
      });
    }
    (this.root.querySelector<HTMLElement>(`[data-act="${focused}"]`) ?? this.root.querySelector<HTMLElement>('[data-first]'))?.focus({ preventScroll: true });
  }

  private body(v: LobbyView): string {
    const leave = (label: string): string => `<button data-act="leave" class="${BTN_QUIET}">${label}</button>`;
    const heading = (text: string): string => `<h2 class="text-2xl font-black leading-tight">${text}</h2>`;
    switch (v.at) {
      case 'choose':
        return /* html */ `${heading('Race a friend')}
          <p class="mt-1 text-sm text-slate-100">Two trains, side by side, on two computers or phones. Nobody signs in.</p>
          <button data-act="make" data-first class="${BTN_MAIN} mt-5 w-full">Make a room</button>
          <form class="mt-4 border-t border-white/15 pt-4">
            <label class="text-sm font-bold" for="race-code">Or type the code your friend sent you</label>
            <div class="mt-1.5 flex gap-2">
              <input id="race-code" data-code maxlength="${CODE_LENGTH + 2}" autocomplete="off" autocapitalize="characters" spellcheck="false" class="w-full min-w-0 flex-1 rounded-xl border border-white/30 bg-slate-950/50 px-3 py-2 font-mono text-lg font-bold uppercase tracking-[0.3em] text-white" />
              <button class="${BTN_QUIET}">Join</button>
            </div>
            ${v.wrong ? `<p role="alert" class="mt-2 text-sm font-bold text-amber-200">${safe(v.wrong)}</p>` : ''}
          </form>
          <div class="mt-5">${leave('Back')}</div>`;
      case 'joining':
        return `${heading(`Room ${v.code}`)}<p role="status" class="mt-2 text-sm">${safe(v.text)}</p><div class="mt-5">${leave('Back')}</div>`;
      case 'trouble':
        return `${heading('No race')}<p role="alert" class="mt-2 text-base">${safe(v.text)}</p><div class="mt-5"><button data-act="leave" data-first class="${BTN_MAIN} w-full">Back to challenges</button></div>`;
      case 'room':
        return /* html */ `<div class="flex items-baseline justify-between gap-3">${heading('Night Race')}<span class="font-mono text-2xl font-black tracking-[0.2em] text-teal-200" aria-label="Room code ${[...v.code].join(' ')}">${v.code}</span></div>
          ${v.friend ? '' : `<p class="mt-2 text-sm">Send this link to your friend, or read out the code.</p>
            <div class="mt-2 flex gap-2"><input readonly aria-label="Link to this room" value="${safe(v.link)}" onfocus="this.select()" class="w-full min-w-0 flex-1 rounded-xl border border-white/30 bg-slate-950/50 px-3 py-2 text-sm text-white" /><button data-act="copy" data-first class="${BTN_MAIN}">Copy link</button></div>`}
          ${this.players(v.me, v.friend)}
          <ul class="mt-3 list-disc space-y-1 pl-5 text-[13px] leading-snug text-slate-100">${v.rules.map((r) => `<li>${PHONE ? phoneWords(r) : r}</li>`).join('')}</ul>
          ${this.readyRow(v.me, v.friend, 'Ready', v.lost)}`;
      case 'result':
        return /* html */ `${heading(safe(v.title))}<ul class="mt-2 space-y-1 text-base tabular-nums">${v.lines.map((l) => `<li>${safe(l)}</li>`).join('')}</ul>
          ${this.players(v.me, v.friend)}${this.readyRow(v.me, v.friend, 'Race again', v.lost)}`;
    }
  }

  private players(me: LobbyPlayer, friend: LobbyPlayer | null): string {
    const row = (who: string, p: LobbyPlayer | null): string => {
      const state = !p ? 'Not here yet' : !p.here ? 'Connection lost' : p.ready ? 'Ready' : 'Not ready yet';
      return `<li class="flex items-center justify-between gap-3 rounded-xl bg-white/8 px-3.5 py-2 text-sm"><span><b>${who}</b>${p ? ` · ${safe(p.train)}` : ''}</span><span class="font-bold ${p?.here && p.ready ? 'text-emerald-300' : 'text-slate-200'}">${state}</span></li>`;
    };
    return `<ul role="status" class="mt-4 space-y-1.5">${row('You', me)}${row('Your friend', friend)}</ul>`;
  }

  private readyRow(me: LobbyPlayer, friend: LobbyPlayer | null, label: string, lost: boolean): string {
    const main = lost
      ? `<button class="${BTN_MAIN} flex-1" disabled>Connecting again…</button>`
      : me.ready
        ? `<button data-act="wait" class="${BTN_QUIET} flex-1">Waiting for your friend. Not ready after all?</button>`
        : `<button data-act="ready" ${friend ? 'data-first' : ''} class="${BTN_MAIN} flex-1" ${friend?.here ? '' : 'disabled'}>${label}</button>`;
    return `<div class="mt-5 flex flex-wrap gap-2">${main}<button data-act="leave" class="${BTN_QUIET}">Leave</button></div>`;
  }

  private async copy(link: string): Promise<void> {
    const button = this.root.querySelector<HTMLElement>('[data-act="copy"]');
    try {
      await navigator.clipboard.writeText(link);
      if (button) button.textContent = 'Copied';
    } catch {
      this.root.querySelector<HTMLInputElement>('input[readonly]')?.select();
      if (button) button.textContent = 'Copy it by hand';
    }
  }
}
