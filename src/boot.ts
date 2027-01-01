// SPDX-License-Identifier: GPL-3.0-or-later
//
// The first script of the page. On a phone index.html asks for a laptop instead, so nothing more is fetched
// there. The phone controls are used only in the copy with everything open (`--mode unlocked`).

// First, as the others read what is saved as soon as they are there
import './moveIn';
import { COUNTS_VISITS, followAnswer } from './analytics';

const phoneNote = document.documentElement.classList.contains('use-laptop') ? document.getElementById('laptop-note') : null;
if (!phoneNote) void import('./home').then((m) => m.openHome());

if (COUNTS_VISITS) {
  followAnswer();
  if (phoneNote) void import('./ui/cookieNotice').then((m) => m.askOnPhone(phoneNote));
}
