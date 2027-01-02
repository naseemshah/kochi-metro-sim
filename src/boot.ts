// SPDX-License-Identifier: GPL-3.0-or-later
//
// The first script of the page. Phones get the page to read in index.html instead of the game, so little more is
// fetched there. The phone controls are used only in the copy with everything open (`--mode unlocked`).

// First, as the others read what is saved as soon as they are there
import './moveIn';
import { COUNTS_VISITS, followAnswer } from './analytics';

const phonePage = document.documentElement.classList.contains('use-laptop') ? document.getElementById('phone-page') : null;
if (phonePage) void import('./ui/sendLink').then((m) => m.offerLink(phonePage));
else void import('./home').then((m) => m.openHome());

if (COUNTS_VISITS) {
  followAnswer();
  if (phonePage) void import('./ui/cookieNotice').then((m) => m.askOnPhone(phonePage));
}
