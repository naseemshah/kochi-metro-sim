// SPDX-License-Identifier: GPL-3.0-or-later
//
// On the page that phones get: the button that sends the game's address to a laptop.

/** What is shown of an address, and can be typed on a laptop. */
export const shortAddress = (at: Pick<Location, 'host' | 'pathname' | 'search'>): string =>
  (at.host + at.pathname + at.search).replace(/\/$/, '');

/** Opens the phone's own share sheet, or copies the link where there is none. Returns what to tell the visitor. */
export async function sendLink(url: string, title: string, nav: Pick<Navigator, 'share' | 'clipboard'> = navigator): Promise<string> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ title, url });
      return '';
    } catch (e) {
      // Closed again without sending
      if ((e as Error).name === 'AbortError') return '';
    }
  }
  try {
    await nav.clipboard.writeText(url);
    return 'Link copied. Paste it into a message or an email to yourself.';
  } catch {
    return 'The link could not be copied. Type the address above on your laptop.';
  }
}

export function offerLink(page: HTMLElement): void {
  // The whole address, so that a link to a trip or a race still leads there
  page.querySelector('.page-address')!.textContent = shortAddress(location);
  const button = page.querySelector<HTMLButtonElement>('#send-link')!;
  const said = page.querySelector('.page-said')!;
  if (typeof navigator.share !== 'function') button.textContent = 'Copy the link';
  // Only now, as it does nothing without this script
  button.hidden = false;
  button.addEventListener('click', () => void sendLink(location.href, document.title).then((text) => (said.textContent = text)));
}
