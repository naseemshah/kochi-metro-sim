// SPDX-License-Identifier: GPL-3.0-or-later
//
// The game's first address, which sends everyone on to the new one. What a player has saved stays with the
// address in their browser, so the page there has to hand it over itself: src/carry.ts takes it in.
import { CARRY_MARK, CARRY_MAX } from '../src/carry';

/** Only this very name. Previews and the copy with everything open run the same Worker on names of their own. */
export const OLD_HOST = 'kochi-metro.siddharthshiv2798.workers.dev';
export const NEW_ORIGIN = 'https://metrodriving.in';

/** Behind the #, which a browser sends to no server. Too long a load goes without the recorded race, the one large part. */
const SCRIPT = /* js */ `
(() => {
  let hash = /^#race=[\\w-]+$/.test(location.hash) ? location.hash : '';
  try {
    const kept = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith('kochi_metro_')) kept[key] = localStorage.getItem(key);
    }
    const pack = () => {
      let text = '';
      for (const byte of new TextEncoder().encode(JSON.stringify(kept))) text += String.fromCharCode(byte);
      return btoa(text).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    };
    if (Object.keys(kept).length) {
      let load = pack();
      if (load.length > ${CARRY_MAX}) {
        delete kept.kochi_metro_ghost_v1;
        load = pack();
      }
      hash = '${CARRY_MARK}' + load + hash.replace('#', '&');
    }
  } catch {
    // Nothing can be read here, so there is nothing to bring
  }
  location.replace('${NEW_ORIGIN}/' + location.search + hash);
})();`;

const PAGE = /* html */ `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Moved to metrodriving.in</title>
    <link rel="canonical" href="${NEW_ORIGIN}/" />
    <script>${SCRIPT}</script>
    <noscript><meta http-equiv="refresh" content="0; url=${NEW_ORIGIN}/" /></noscript>
    <style>body { margin: 20vh 24px; font: 18px/1.5 system-ui, sans-serif; text-align: center; color: #08212b; background: #e9eff3; } a { color: #00696e; }</style>
  </head>
  <body>
    <p>The game has moved to <a href="${NEW_ORIGIN}/">metrodriving.in</a>.</p>
  </body>
</html>
`;

/** The answer at the old address; null where the request is to be served as ever. */
export function fromOldAddress(url: URL): Response | null {
  if (url.hostname !== OLD_HOST) return null;
  if (url.pathname === '/' || url.pathname === '/index.html') {
    // public/_headers is only for files, so this page brings its own
    return new Response(PAGE, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
    });
  }
  // A game still open from before the move goes on fetching its files here, and may not get them from elsewhere
  if (/\.(?!html$)[^/.]+$/.test(url.pathname)) return null;
  return Response.redirect(NEW_ORIGIN + url.pathname + url.search, 301);
}
