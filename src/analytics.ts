// SPDX-License-Identifier: GPL-3.0-or-later
//
// Visitor counts for the public game: Google Analytics and Microsoft Clarity. src/boot.ts loads this in the
// public build only, so it is not in the copy made with `--mode unlocked`, nor there while developing.

/** From .env.production, which git ignores. A service without an id is left out. */
const GOOGLE_ID: string = import.meta.env.VITE_GOOGLE_ID ?? '';
const CLARITY_ID: string = import.meta.env.VITE_CLARITY_ID ?? '';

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
  gtag('js', new Date());
  // Without the part after #, which can hold the code of a friend's race room
  gtag('config', id, { page_location: location.origin + location.pathname + location.search });
  addScript(`https://www.googletagmanager.com/gtag/js?id=${id}`);
}

function startClarity(id: string): void {
  const w = window as unknown as { clarity?: Queue };
  const queue: Queue = (...args) => void (queue.q ??= []).push(args);
  w.clarity ??= queue;
  addScript(`https://www.clarity.ms/tag/${id}`);
}

/** Starts once the page has loaded, so that the first screen does not wait for it. */
export function startAnalytics(): void {
  // A build tried out on this computer is not a visitor
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
  const start = (): void => {
    if (GOOGLE_ID) startGoogle(GOOGLE_ID);
    if (CLARITY_ID) startClarity(CLARITY_ID);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
