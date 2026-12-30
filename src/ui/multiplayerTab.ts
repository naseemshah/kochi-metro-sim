// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Multiplayer tab on the first screen: make a room for a friend, or go into theirs.
import { CODE_LENGTH, readCode } from '../net/raceTalk';
import type { LaunchTab } from './launchOverlay';

export interface MultiplayerTab {
  tab: LaunchTab;
  /** Says what is wrong with a code. */
  wrong: (text: string) => void;
}

/** What was typed or pasted, as a code: a whole link will do. */
export const codeIn = (typed: string): string | null => readCode(/#race=([^&\s]*)/i.exec(typed)?.[1] ?? typed);

const HELP = `${CODE_LENGTH} letters, or paste the link`;
const ICON = '<svg width="36" height="36" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + [2, 22].map((x) => `<path d="M${x + 1} 30 V11 Q${x + 1} 4 ${x + 8} 4 Q${x + 15} 4 ${x + 15} 11 V30 Z M${x + 1} 19 H${x + 15} M${x + 4.5} 25 H${x + 5} M${x + 11} 25 H${x + 11.5} M${x + 3} 36 L${x + 5} 31 M${x + 13} 36 L${x + 11} 31"/>`).join('') + '</svg>';

export function multiplayerTab(cb: { make: () => void; join: (code: string) => void }): MultiplayerTab {
  const panel = document.createElement('div');
  panel.id = 'home-multiplayer';
  panel.innerHTML = /* html */ `
    <div class="home-row">
      <p class="home-about">Race a friend by night, side by side from Maharaja’s College to Vyttila. Make a room and send the link. About 5 minutes, and nobody signs in.</p>
      <form class="home-field home-code" novalidate>
        <label class="home-field-text">
          <span class="home-label">Have a code?</span>
          <input name="code" aria-describedby="home-code-help" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCDE" />
          <span class="home-sub" id="home-code-help" role="status">${HELP}</span>
        </label>
        <button type="submit">Join</button>
      </form>
      <button type="button" id="home-make-room" class="home-go">Make a room</button>
    </div>`;
  const form = panel.querySelector('form')!;
  const input = panel.querySelector('input')!;
  const help = panel.querySelector<HTMLElement>('#home-code-help')!;
  const wrong = (text: string | null): void => {
    help.textContent = text ?? HELP;
    form.classList.toggle('wrong', text !== null);
    input.setAttribute('aria-invalid', String(text !== null));
  };
  input.addEventListener('input', () => {
    wrong(null);
    // A pasted link becomes its code
    if (input.value.includes('#')) input.value = codeIn(input.value) ?? input.value;
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = codeIn(input.value);
    if (!code) {
      wrong(`A code has ${CODE_LENGTH} letters`);
      input.focus();
      return;
    }
    input.value = '';
    cb.join(code);
  });
  panel.querySelector('#home-make-room')!.addEventListener('click', () => cb.make());
  // Multiplayer is unavailable for now. To bring it back, use the first line again in place of the second.
  // return { tab: { id: 'multiplayer', label: 'Multiplayer', note: 'Race a friend', icon: ICON, panel }, wrong };
  return { tab: { id: 'multiplayer', label: 'Multiplayer', note: 'Unavailable for now', icon: ICON, panel, unavailable: true }, wrong };
}
