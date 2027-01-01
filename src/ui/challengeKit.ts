// SPDX-License-Identifier: GPL-3.0-or-later
//
// Small pieces shared by the challenge screens.
import { MEDALS, type ChallengeGroup, type ChallengeInfo, type Medal } from '../challenges/types';
import { medalRank } from '../challenges/store';

export const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-200';
export const BTN_MAIN = `cursor-pointer rounded-xl bg-teal-400 hover:bg-teal-300 px-4 py-2.5 text-sm font-extrabold text-slate-950 transition disabled:cursor-not-allowed disabled:bg-white/12 disabled:text-slate-300 ${FOCUS}`;
export const BTN_QUIET = `cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2.5 text-sm font-bold text-white transition ${FOCUS}`;

/** The same two buttons on the light screens: the first one, the challenges and the race room. */
export const LIGHT_FOCUS = 'focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#08212b]';
export const TRIP_BTN_MAIN = `cursor-pointer rounded-[10px] bg-[#00696e] hover:bg-[#00585c] px-4 py-2.5 text-[17px] font-bold text-white transition disabled:cursor-not-allowed disabled:bg-[#e3eceb] disabled:text-[#3b5a62] ${LIGHT_FOCUS}`;
export const TRIP_BTN_SUB = `cursor-pointer rounded-[10px] bg-[#eef5f5] hover:bg-[#d5e4e4] px-4 py-2 text-[15px] font-bold text-[#08212b] transition ${LIGHT_FOCUS}`;

export const GROUP_DOT: Record<ChallengeGroup, string> = { easy: 'bg-emerald-400', medium: 'bg-amber-300', hard: 'bg-rose-400' };
/** The same colours, dark enough to read as text on white. */
export const GROUP_TEXT: Record<ChallengeGroup, string> = { easy: 'text-[#047857]', medium: 'text-[#8a5a00]', hard: 'text-[#be123c]' };
export const GROUP_NAME: Record<ChallengeGroup, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const MEDAL_NAME: Record<Medal, string> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };
export const MEDAL_FILL: Record<Medal, string> = { bronze: '#d08a55', silver: '#cdd6df', gold: '#f2c14b' };

export const pictureOf = (c: ChallengeInfo): string => `/challenges/${c.id}.webp`;
export const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Draws the eye to a button that has to be pressed first. */
export const nudge = (el: HTMLElement): void => {
  if (!reducedMotion()) el.animate([{ scale: 1 }, { scale: 1.16 }, { scale: 1 }], { duration: 260, easing: 'ease-out' });
};

/** Three discs, filled up to the medal won, with the same in words for screen readers. */
export function medalDiscs(c: ChallengeInfo, medal: Medal | null, size = 12, light = false, seen = false): string {
  if (!c.medals) return `<span class="text-xs ${light ? 'text-[#3b5a62]' : 'text-slate-300'}">${seen ? 'Seen' : 'No medals'}</span>`;
  const won = medalRank(medal);
  const ring = light ? 'rgba(8,33,43,.32)' : 'rgba(255,255,255,.45)';
  const discs = MEDALS.map((m, i) => {
    const on = i < won;
    return `<circle cx="${8 + i * 15}" cy="8" r="6" fill="${on ? MEDAL_FILL[m] : 'none'}" stroke="${on ? MEDAL_FILL[m] : ring}" stroke-width="1.5"/>`;
  }).join('');
  return `<svg viewBox="0 0 46 16" height="${size}" width="${(size * 46) / 16}" role="img" aria-label="${medal ? `${MEDAL_NAME[medal]} medal won` : 'No medal yet'}">${discs}</svg>`;
}

/** Takes the keyboard while a screen is up, so that nothing reaches the train. */
export class KeyTrap {
  /** The screens that are up, the last one on top. Only that one is given the key. */
  private static readonly up: KeyTrap[] = [];
  private on = false;
  private readonly handler = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (KeyTrap.up[KeyTrap.up.length - 1] !== this) return;
    // A key that closes this screen must not reach the one below it as well
    e.stopImmediatePropagation();
    this.onKey(e);
  };

  constructor(private readonly onKey: (e: KeyboardEvent) => void) {}

  set(active: boolean): void {
    if (active === this.on) return;
    this.on = active;
    if (active) {
      KeyTrap.up.push(this);
      window.addEventListener('keydown', this.handler, true);
    } else {
      KeyTrap.up.splice(KeyTrap.up.indexOf(this), 1);
      window.removeEventListener('keydown', this.handler, true);
    }
  }
}
