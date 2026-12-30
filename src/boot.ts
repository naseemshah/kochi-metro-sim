// SPDX-License-Identifier: GPL-3.0-or-later
//
// The first script of the page. On a phone index.html asks for a laptop instead, so nothing more is fetched
// there. The phone controls stay in the code, unused for now.
if (!document.documentElement.classList.contains('use-laptop')) {
  void import('./home').then((m) => m.openHome());
}

export {};
