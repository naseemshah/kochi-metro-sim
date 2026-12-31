// SPDX-License-Identifier: GPL-3.0-or-later
//
// Visitor counts for the public game: Google Analytics and Microsoft Clarity. Neither is fetched, and no
// cookie is set, before the player allows it in src/ui/cookieNotice.ts.

const PUBLIC = import.meta.env.MODE === 'production';
/** From .env.production, which git ignores. A service without an id is left out. */
const GOOGLE_ID: string = PUBLIC ? (import.meta.env.VITE_GOOGLE_ID ?? '') : '';
const CLARITY_ID: string = PUBLIC ? (import.meta.env.VITE_CLARITY_ID ?? '') : '';

/**
 * Whether visits are counted here at all, and so whether to ask. Not in the copy made with `--mode unlocked`,
 * nor while developing, nor for a build tried out on this computer.
 */
export const COUNTS_VISITS =
  (GOOGLE_ID !== '' || CLARITY_ID !== '') && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);

const KEY = 'kochi_metro_cookies_v1';
const COOKIES = /^(_ga|_gid|_clck|_clsk)/;

type Answer = 'yes' | 'no';
let answer: Answer | null = null;
let started = false;

try {
  const saved = localStorage.getItem(KEY);
  if (saved === 'yes' || saved === 'no') answer = saved;
} catch {
  // Not readable here: the player is asked again on the next visit
}

export const cookieAnswer = (): Answer | null => answer;

type Queue = ((...args: unknown[]) => void) & { q?: unknown[] };

function addScript(src: string): void {
  document.head.append(Object.assign(document.createElement('script'), { async: true, src }));
}

function startGoogle(id: string): void {
  const w = window as unknown as { dataLayer?: unknown[] };
  const layer = (w.dataLayer ??= []);
  // Google's script takes the arguments object itself and passes over a plain array
  const gtag: (...args: unknown[]) => void = function () {
    layer.push(arguments);
  };
  // The player was asked about counting visits, not about advertising
  gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  gtag('js', new Date());
  // Without the part after #, which can hold the code of a friend's race room
  gtag('config', id, { page_location: location.origin + location.pathname + location.search });
  addScript(`https://www.googletagmanager.com/gtag/js?id=${id}`);
}

function startClarity(id: string): void {
  const w = window as unknown as { clarity?: Queue };
  const queue: Queue = (...args) => void (queue.q ??= []).push(args);
  w.clarity ??= queue;
  w.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' });
  addScript(`https://www.clarity.ms/tag/${id}`);
}

/** Removes what the two services have left, which may be on this address or on the one above it. */
function forget(): void {
  const parts = location.hostname.split('.');
  const domains = ['', ...parts.map((_, i) => `; domain=${parts.slice(i).join('.')}`)];
  for (const name of document.cookie.split('; ').map((c) => c.split('=')[0])) {
    if (COOKIES.test(name)) domains.forEach((d) => (document.cookie = `${name}=; path=/; max-age=0${d}`));
  }
}

/** Does as the player has answered. Starts once the page has loaded, so that the first screen does not wait. */
export function followAnswer(): void {
  if (answer === 'no') return forget();
  if (answer !== 'yes' || started) return;
  started = true;
  const start = (): void => {
    if (GOOGLE_ID) startGoogle(GOOGLE_ID);
    if (CLARITY_ID) startClarity(CLARITY_ID);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

export function answerCookies(to: Answer): void {
  answer = to;
  try {
    localStorage.setItem(KEY, to);
  } catch {
    // It then lasts until the page closes
  }
  // Neither service can be taken out of a page it runs in. The fresh page removes its cookies.
  if (to === 'no' && started) return location.reload();
  followAnswer();
}
