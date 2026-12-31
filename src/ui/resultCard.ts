// SPDX-License-Identifier: GPL-3.0-or-later
//
// How a challenge went: the medal, the main figure, a few details and one tip.
import type { ChallengeInfo, ChallengeResult } from '../challenges/types';
import { PHONE, phoneWords } from '../phone';
import { BTN_MAIN, BTN_QUIET, KeyTrap, MEDAL_FILL, MEDAL_NAME, pictureOf } from './challengeKit';

export interface ResultActions {
  retry: () => void;
  next: (() => void) | null;
  back: () => void;
}

export class ResultCard {
  private readonly root = document.createElement('div');
  private back: () => void = () => undefined;
  private readonly keys = new KeyTrap((e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    this.back();
  });

  constructor(container: HTMLElement) {
    this.root.id = 'challenge-result';
    this.root.className = 'pointer-events-auto fixed inset-0 z-30 hidden items-center justify-center overflow-y-auto bg-slate-950/70 p-4 text-white';
    container.appendChild(this.root);
  }

  show(c: ChallengeInfo, r: ChallengeResult, news: { newMedal: boolean; newBest: boolean; points: number }, act: ResultActions): void {
    this.back = () => {
      this.hide();
      act.back();
    };
    const medal = r.medal ? `${MEDAL_NAME[r.medal]} medal` : c.medals ? 'No medal this time' : 'Finished';
    this.root.innerHTML = /* html */ `
      <div role="dialog" aria-modal="true" aria-labelledby="result-title" class="glass-pill-light w-full max-w-lg overflow-hidden rounded-2xl">
        <div class="relative h-28 bg-slate-800"><img src="${pictureOf(c)}" alt="" onerror="this.remove()" class="h-full w-full object-cover" /></div>
        <div class="p-5 sm:p-6">
          <div class="flex items-center gap-4">
            <svg viewBox="0 0 48 48" class="h-14 w-14 shrink-0" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="${r.medal ? MEDAL_FILL[r.medal] : 'none'}" stroke="${r.medal ? 'rgba(255,255,255,.6)' : 'rgba(255,255,255,.4)'}" stroke-width="2.5"/><path d="M12 28h24M15 28l3-9h12l3 9M19 33h0M29 33h0" stroke="${r.medal ? '#1e293b' : 'rgba(255,255,255,.5)'}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>
            <div><p class="text-sm font-bold text-teal-100">${c.name}</p><h2 id="result-title" class="text-2xl font-black leading-tight">${medal}</h2>
            ${news.newMedal || news.newBest ? `<p class="text-sm font-bold text-emerald-300">${news.newMedal ? 'New medal' : 'Your best run'}</p>` : ''}</div>
            ${news.points ? `<p class="ml-auto shrink-0 text-xl font-black text-emerald-300">+${news.points} points</p>` : ''}
          </div>
          <p class="mt-4 flex items-baseline gap-2.5"><span class="text-5xl font-black tabular-nums">${r.figure}</span><span class="text-base text-slate-100">${r.caption}</span></p>
          <ul class="mt-3 space-y-1 text-sm text-slate-100">${r.details.map((d) => `<li>${d}</li>`).join('')}</ul>
          <p class="mt-3 rounded-xl bg-white/8 px-3.5 py-2.5 text-sm font-semibold leading-snug">${PHONE ? phoneWords(r.tip) : r.tip}</p>
          <div class="mt-5 flex flex-wrap gap-2">
            <button data-retry class="${BTN_MAIN} flex-1">Retry</button>
            ${act.next ? `<button data-next class="${BTN_QUIET}">Next challenge</button>` : ''}
            <button data-back class="${BTN_QUIET}">Back to challenges</button>
            <button data-save class="${BTN_QUIET}">Save picture</button>
          </div>
        </div>
      </div>`;
    const on = (sel: string, run: () => void): void => {
      this.root.querySelector(sel)?.addEventListener('click', run);
    };
    on('[data-retry]', () => { this.hide(); act.retry(); });
    on('[data-next]', () => { this.hide(); act.next?.(); });
    on('[data-back]', () => this.back());
    on('[data-save]', () => void savePicture(c, r, medal));
    this.root.classList.replace('hidden', 'flex');
    this.keys.set(true);
    this.root.querySelector<HTMLElement>('[data-retry]')!.focus();
  }

  hide(): void {
    this.root.classList.replace('flex', 'hidden');
    this.keys.set(false);
  }
}

/** Draws the card as a 1200 by 630 PNG and hands it to the browser as a download. */
async function savePicture(c: ChallengeInfo, r: ChallengeResult, medal: string): Promise<void> {
  const cv = document.createElement('canvas');
  cv.width = 1200;
  cv.height = 630;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#071a20';
  g.fillRect(0, 0, 1200, 630);
  const img = new Image();
  img.src = pictureOf(c);
  await img.decode().then(() => g.drawImage(img, 0, 0, 1200, 600), () => undefined);
  const shade = g.createLinearGradient(0, 120, 0, 460);
  shade.addColorStop(0, 'rgba(5,18,23,0.1)');
  shade.addColorStop(1, 'rgba(5,18,23,0.96)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 1200, 630);
  const text = (s: string, x: number, y: number, size: number, weight: number, color = '#ffffff'): void => {
    g.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
    g.fillStyle = color;
    g.fillText(s, x, y);
  };
  if (r.medal) {
    g.beginPath();
    g.arc(110, 330, 46, 0, Math.PI * 2);
    g.fillStyle = MEDAL_FILL[r.medal];
    g.fill();
  }
  const x = r.medal ? 180 : 64;
  text(c.name, x, 322, 54, 900);
  text(medal, x, 366, 30, 700, '#99f6e4');
  text(r.figure, 60, 500, 116, 900);
  const w = g.measureText(r.figure).width;
  text(r.caption, 60 + w + 24, 500, 36, 600);
  text('Kochi Metro Blue Line Sim · unofficial fan game', 64, 580, 24, 500, 'rgba(255,255,255,.75)');
  cv.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kochi-metro-${c.id}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
}
