// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Challenges tab on the first screen: what there is, and the way in.
import { CHALLENGES, GROUPS, MEDAL_TOTAL } from '../challenges/registry';
import type { ChallengeId } from '../challenges/types';
import { GROUP_DOT } from './challengeKit';
import type { LaunchTab } from './launchOverlay';

export const medalNote = (won: number): string => `${won} of ${MEDAL_TOTAL} medals`;

export function challengesTab(won: number, open: (id?: ChallengeId) => void): LaunchTab {
  const panel = document.createElement('div');
  panel.id = 'home-challenges';
  panel.innerHTML = /* html */ `
    <div class="home-row">
      ${GROUPS.map((g) => {
        const list = CHALLENGES.filter((c) => c.group === g.id);
        const firstPlayable = list.find((c) => c.play) ?? list[0];
        const links = list
          .map((c) => `<button type="button" class="home-ch-link" data-challenge="${c.id}">${c.name}</button>`)
          .join(', ');
        return `<div class="home-group" data-group-open="${firstPlayable?.id ?? ''}"><div class="home-label"><i class="${GROUP_DOT[g.id]}" aria-hidden="true"></i>${g.name}</div><p>${links}</p></div>`;
      }).join('')}
      <button type="button" id="home-open-challenges">Choose</button>
    </div>
    <p id="home-challenges-about">${CHALLENGES.every((c) => c.play) ? 'Pick one, read its story, then drive.' : `Ready to drive: ${CHALLENGES.filter((c) => c.play).map((c) => c.name).join(', ')}. <b>More challenges are coming soon.</b>`}</p>`;
  panel.querySelector('#home-open-challenges')!.addEventListener('click', () => open());
  panel.querySelectorAll<HTMLButtonElement>('[data-challenge]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      open(btn.dataset.challenge as ChallengeId);
    });
  });
  panel.querySelectorAll<HTMLElement>('[data-group-open]').forEach((card) => {
    card.addEventListener('click', () => open((card.dataset.groupOpen || undefined) as ChallengeId | undefined));
  });
  return {
    id: 'challenges',
    label: 'Challenges',
    note: medalNote(won),
    icon: '<svg width="30" height="36" viewBox="0 0 34 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" aria-hidden="true"><path d="M9 2 L14 15 M25 2 L20 15"/><circle cx="17" cy="26" r="11"/><path d="M17 20.5 L18.8 24.2 L22.8 24.7 L19.9 27.5 L20.6 31.5 L17 29.6 L13.4 31.5 L14.1 27.5 L11.2 24.7 L15.2 24.2 Z" fill="currentColor" stroke="none"/></svg>',
    panel,
  };
}
