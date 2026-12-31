// SPDX-License-Identifier: GPL-3.0-or-later
//
// The first script of the page. On a phone index.html asks for a laptop instead, so nothing more is fetched
// there. The phone controls stay in the code, unused for now.
if (!document.documentElement.classList.contains('use-laptop')) {
  void import('./home').then((m) => m.openHome());
}

// The public game only, phones too: not the copy with everything open, nor while developing
if (import.meta.env.MODE === 'production') void import('./analytics').then((m) => m.startAnalytics());

export {};
