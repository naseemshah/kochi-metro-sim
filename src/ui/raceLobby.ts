// SPDX-License-Identifier: GPL-3.0-or-later
//
// The cards of a race between two friends: the room, getting ready, and who won. They look like the
// first screen, where the way in is.
import { PHONE, phoneWords } from '../phone';
import { KeyTrap, TRIP_BTN_MAIN, TRIP_BTN_SUB } from './challengeKit';

export interface LobbyPlayer {
  train: string;
  here: boolean;
  ready: boolean;
}

export type LobbyView =
  | { at: 'joining'; code: string; text: string }
  | { at: 'room'; code: string; link: string; me: LobbyPlayer; friend: LobbyPlayer | null; rules: string[]; lost: boolean }
  | { at: 'result'; title: string; lines: string[]; me: LobbyPlayer; friend: LobbyPlayer | null; lost: boolean }
  | { at: 'trouble'; text: string };

export interface LobbyActions {
  ready: (on: boolean) => void;
  leave: () => void;
}

const safe = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Phones have their own way to send a link to somebody. */
const canShare = (): boolean => PHONE && typeof navigator.share === 'function';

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
    this.root.style.fontFamily = "'Manjari', 'Noto Sans Malayalam', system-ui, sans-serif";
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden overflow-y-auto bg-[#08212b]/35 p-4 text-[#08212b]';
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
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.act;
    this.root.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Race a friend" class="m-auto w-full max-w-lg overflow-hidden rounded-[12px] border-2 border-[#a3bfbf] bg-white shadow-xl">${this.body(v)}</div>`;
    this.root.classList.replace('hidden', 'flex');
    this.keys.set(true);

    const on = (name: string, run: () => void): void => this.root.querySelector(`[data-act="${name}"]`)?.addEventListener('click', run);
    on('leave', () => this.act.leave());
    on('ready', () => this.act.ready(true));
    on('wait', () => this.act.ready(false));
    on('send', () => v.at === 'room' && void this.send(v.link));
    (this.root.querySelector<HTMLElement>(`[data-act="${focused}"]:not(:disabled)`) ?? this.root.querySelector<HTMLElement>('[data-first]'))?.focus({ preventScroll: true });
  }

  private body(v: LobbyView): string {
    const card = (inside: string, buttons: string): string => /* html */ `
      <img src="/challenges/race.webp" alt="" class="h-24 w-full bg-[#d5e4e4] object-cover [@media(max-height:560px)]:hidden" />
      <div class="p-5 pb-4">${inside}</div>
      <div class="flex flex-wrap gap-2 border-t border-[#d5e4e4] bg-[#eef5f5] p-3">${buttons}</div>`;
    const heading = (text: string): string => `<h2 class="text-[26px] font-bold leading-tight">${text}</h2>`;
    const leave = (label: string, main = false): string =>
      `<button data-act="leave" ${main ? 'data-first' : ''} class="${main ? `${TRIP_BTN_MAIN} flex-1` : TRIP_BTN_SUB}">${label}</button>`;
    switch (v.at) {
      case 'joining':
        return card(`${heading(`Room ${safe(v.code)}`)}<p role="status" class="mt-1 text-[17px] text-[#3b5a62]">${safe(v.text)}</p>`, leave('Leave'));
      case 'trouble':
        return card(`${heading('No race')}<p role="alert" class="mt-1 text-[17px]">${safe(v.text)}</p>`, leave('Back', true));
      case 'room':
        return card(
          /* html */ `<div class="flex items-baseline justify-between gap-3">${heading(v.friend ? 'Night Race' : 'Your room is open')}${v.friend ? `<span class="text-[17px] font-bold text-[#3b5a62]">Room ${safe(v.code)}</span>` : ''}</div>
          ${v.friend ? '' : this.invite(v.code)}${this.players(v.me, v.friend)}
          <h3 class="mt-4 text-[15px] font-bold text-[#00696e]">Before you start</h3>
          <ul class="mt-1 list-disc space-y-1 pl-5 text-[15px] leading-snug">${v.rules.map((r) => `<li>${PHONE ? phoneWords(r) : r}</li>`).join('')}</ul>`,
          this.buttons(v.me, v.friend, 'Ready', v.lost) + leave('Leave')
        );
      case 'result':
        return card(
          `${heading(safe(v.title))}<ul class="mt-1 text-[18px] tabular-nums">${v.lines.map((l) => `<li>${safe(l)}</li>`).join('')}</ul>${this.players(v.me, v.friend)}`,
          this.buttons(v.me, v.friend, 'Race again', v.lost) + leave('Leave')
        );
    }
  }

  private invite(code: string): string {
    const letters = [...code].map((c) => `<span class="grid h-14 flex-1 place-items-center rounded-[8px] bg-[#08212b] pt-1.5 text-[30px] font-bold leading-none text-white">${safe(c)}</span>`).join('');
    return /* html */ `<p class="mt-1 text-[17px] text-[#3b5a62]">Send your friend the link, or read out the code.</p>
      <div class="mt-3 flex flex-wrap gap-2">
        <div role="img" aria-label="Room code ${safe([...code].join(' '))}" class="flex min-w-[15rem] flex-[3] gap-1.5">${letters}</div>
        <button data-act="send" data-first class="${TRIP_BTN_MAIN} min-h-14 flex-[2]">${canShare() ? 'Send link' : 'Copy link'}</button>
      </div>`;
  }

  private players(me: LobbyPlayer, friend: LobbyPlayer | null): string {
    const row = (who: string, p: LobbyPlayer | null): string => {
      const state = !p ? 'Not here yet' : !p.here ? 'Connection lost' : p.ready ? 'Ready' : 'Not ready';
      const on = p?.here && p.ready;
      return /* html */ `<li class="flex items-center justify-between gap-3 rounded-[10px] border-2 px-3 pb-1.5 pt-2.5 text-[16px] sm:px-4 sm:text-[17px] ${on ? 'border-[#00696e] bg-[#eef5f5]' : 'border-[#a3bfbf]'}">
        <span class="min-w-0 truncate"><b>${who}</b>${p ? `<span class="text-[#3b5a62]"> · ${safe(p.train)}</span>` : ''}</span><span class="shrink-0 ${on ? 'font-bold text-[#00696e]' : 'text-[#3b5a62]'}">${state}</span></li>`;
    };
    return `<ul role="status" class="mt-3 space-y-2">${row('You', me)}${row('Your friend', friend)}</ul>`;
  }

  private buttons(me: LobbyPlayer, friend: LobbyPlayer | null, label: string, lost: boolean): string {
    if (lost) return `<button class="${TRIP_BTN_MAIN} flex-1" disabled>Connecting again…</button>`;
    if (me.ready) return `<button data-act="wait" class="${TRIP_BTN_SUB} flex-1">Waiting for your friend. Not ready after all?</button>`;
    if (!friend?.here) return `<button class="${TRIP_BTN_MAIN} flex-1" disabled>Waiting for your friend</button>`;
    return `<button data-act="ready" data-first class="${TRIP_BTN_MAIN} flex-1">${label}</button>`;
  }

  private async send(link: string): Promise<void> {
    if (canShare()) {
      // Closing the phone's own list of apps counts as a failure, and needs no answer
      await navigator.share({ title: 'Night Race', text: 'Race me on the Kochi Metro', url: link }).catch(() => undefined);
      return;
    }
    const button = this.root.querySelector<HTMLElement>('[data-act="send"]');
    try {
      await navigator.clipboard.writeText(link);
      if (button) button.textContent = 'Copied';
    } catch {
      window.prompt('Copy this link', link);
    }
  }
}
