// SPDX-License-Identifier: GPL-3.0-or-later
//
// Asks once whether visits may be counted. Fetched only where they are, and also by phones, which get
// nothing else of the game: so it brings its own style.
import { answerCookies, cookieAnswer } from '../analytics';
import './cookieNotice.css';

let open: HTMLElement | null = null;

/** Puts the question on the page. Resolves once it is answered. */
export function askCookies(place: (notice: HTMLElement) => void): Promise<void> {
  open?.remove();
  const notice = (open = document.createElement('section'));
  notice.className = 'cookie-notice';
  notice.setAttribute('aria-label', 'Cookies');
  notice.innerHTML = /* html */ `
    <p>May we use cookies from Google Analytics and Microsoft Clarity to see how people play?</p>
    <div><button type="button" data-cookies="yes">Allow</button><button type="button" data-cookies="no">No thanks</button></div>`;
  place(notice);
  return new Promise((done) => {
    notice.addEventListener('click', (e) => {
      const to = (e.target as HTMLElement).closest<HTMLElement>('[data-cookies]')?.dataset.cookies;
      if (to !== 'yes' && to !== 'no') return;
      notice.remove();
      open = null;
      answerCookies(to);
      done();
    });
  });
}

/** On the page that asks a phone's owner to open the game on a laptop: the question, then a way back to it. */
export async function askOnPhone(page: HTMLElement): Promise<void> {
  const again = Object.assign(document.createElement('button'), { type: 'button', className: 'cookie-again', textContent: 'Cookie choices' });
  const ask = async (): Promise<void> => {
    again.remove();
    await askCookies((notice) => page.append(notice));
    page.append(again);
  };
  again.addEventListener('click', () => void ask());
  if (cookieAnswer()) page.append(again);
  else await ask();
}
