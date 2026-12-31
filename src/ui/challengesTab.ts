// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Challenges tab on the first screen: what there is, and the way in.
import { CHALLENGES } from '../challenges/registry';
import type { ProgressStore } from '../progress/store';
import type { LaunchTab } from './launchOverlay';

/** How many can be driven at the player's level, of all that are ready. */
export function openNote(progress: ProgressStore): string {
  const ready = CHALLENGES.filter((c) => c.play && !c.unavailable);
  return `${ready.filter((c) => progress.opensChallenge(c.id)).length} of ${ready.length} open`;
}

export function challengesTab(progress: ProgressStore, open: () => void): LaunchTab {
  const panel = document.createElement('div');
  panel.id = 'home-challenges';
  panel.innerHTML = /* html */ `
    <div class="home-row">
      <p class="home-about">Step into a moment on or around the Kochi Metro. Each challenge is a short, story-led experience with its own situation—from a relaxed ride to a test of timing, control or judgement. Choose one to read its story and see what you’ll do before you begin.</p>
      <button type="button" id="home-open-challenges" class="home-go">Choose</button>
    </div>`;
  panel.querySelector('#home-open-challenges')!.addEventListener('click', () => open());
  return {
    id: 'challenges',
    label: 'Challenges',
    note: openNote(progress),
    icon: '<svg width="30" height="36" viewBox="0 0 34 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" aria-hidden="true"><path d="M9 2 L14 15 M25 2 L20 15"/><circle cx="17" cy="26" r="11"/><path d="M17 20.5 L18.8 24.2 L22.8 24.7 L19.9 27.5 L20.6 31.5 L17 29.6 L13.4 31.5 L14.1 27.5 L11.2 24.7 L15.2 24.2 Z" fill="currentColor" stroke="none"/></svg>',
    panel,
  };
}
