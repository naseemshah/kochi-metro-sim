// SPDX-License-Identifier: GPL-3.0-or-later
//
// Small pieces shared by the light cards: the first drive, levels, the end of a trip. Styled in onboarding.css.
export const TICK = 'M5 12.5 L10 17.5 L19 7';
export const LOCK = 'M6 11 H18 V20 H6 Z M8.5 11 V8 A3.5 3.5 0 0 1 15.5 8 V11';
export const LATHA = '/onboarding/latha-face.webp';

export const icon = (d: string, size = 20, width = 2.4): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"></path></svg>`;

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ENTITIES[c]);

export const button = (id: string, label: string, kind: 'main' | 'quiet' = 'main', big = false): string =>
  `<button type="button" data-do="${id}" class="kc-btn ${kind}${big ? ' big' : ''}">${esc(label)}</button>`;

export const keycap = (k: string): string => `<kbd class="kc-key">${esc(k)}</kbd>`;
export const keyRow = (keys: ReadonlyArray<readonly [string, string]>): string =>
  keys.length ? `<div class="kc-keys">${keys.map(([k, what]) => `<span>${keycap(k)}<span>${esc(what)}</span></span>`).join('')}</div>` : '';

export const bar = (share: number, label: string): string => {
  const pct = Math.round(Math.max(0, Math.min(1, share)) * 100);
  return `<div class="kc-bar" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>`;
};
export const num = (n: number): string => n.toLocaleString('en-US');
