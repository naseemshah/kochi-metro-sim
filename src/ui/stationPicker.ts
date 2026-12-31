// SPDX-License-Identifier: GPL-3.0-or-later
//
// The list that From and To open on the home screen.
import type { LockedGroup, StationGroup } from '../progress/stationGroups';
import type { PickSide } from '../sim/tripPick';
import { LOCK, esc, icon, num } from './kit';

export class StationPicker {
  private readonly dialog = document.createElement('dialog');
  private typed = '';
  private typedAt = 0;
  private choose: (code: string) => void = () => undefined;

  constructor(container: HTMLElement) {
    this.dialog.id = 'home-stations';
    container.appendChild(this.dialog);
    this.dialog.addEventListener('click', (e) => {
      const code = (e.target as HTMLElement).closest<HTMLElement>('[data-code]')?.dataset.code;
      if (code) {
        this.dialog.close();
        this.choose(code);
      } else if (e.target === this.dialog) this.dialog.close();
    });
    this.dialog.addEventListener('keydown', (e) => this.onKey(e));
  }

  /** `field` is what was clicked; the list opens over it. */
  open(side: PickSide, field: HTMLElement, now: { from: string; to: string }, lists: { open: StationGroup[]; locked: LockedGroup[] }, choose: (code: string) => void): void {
    this.choose = choose;
    const other = now[side === 'from' ? 'to' : 'from'];
    const row = (s: { code: string; name: string }): string =>
      s.code === other
        ? `<div class="sp-row other"><span>${esc(s.name)}</span><small>${side === 'to' ? 'You start here' : 'You end here'}</small></div>`
        : `<button type="button" class="sp-row" data-code="${s.code}" ${s.code === now[side] ? 'aria-current="true"' : ''}>${esc(s.name)}</button>`;
    this.dialog.setAttribute('aria-label', side === 'from' ? 'Where to start' : 'Where to go');
    this.dialog.innerHTML = `<div class="sp-list slim-scroll">${lists.open.map((g) => `
      <section class="${g.note ? 'sp-line' : 'sp-open'}"><h2><span>${esc(g.title)}</span><small>${esc(g.note)}</small></h2>${g.stations.map(row).join('')}</section>`).join('')}${lists.locked.map((g) => `
      <section class="sp-locked"><h2>Opens at Level ${g.level}, ${num(g.points)} points</h2>${g.lines.map((l) => `<div class="sp-row">${esc(l)}${icon(LOCK, 18, 2.2)}</div>`).join('')}${g.more ? `<div class="sp-more">${esc(g.more)}</div>` : ''}</section>`).join('')}</div>`;
    this.dialog.showModal();
    const box = field.getBoundingClientRect();
    const w = this.dialog.offsetWidth;
    this.dialog.style.left = `${Math.max(14, Math.min(innerWidth - w - 14, box.left + box.width / 2 - w / 2))}px`;
    const current = this.dialog.querySelector<HTMLElement>('[aria-current]') ?? this.rows()[0];
    current?.scrollIntoView({ block: 'center' });
    current?.focus({ preventScroll: true });
  }

  private rows(): HTMLElement[] {
    return [...this.dialog.querySelectorAll<HTMLElement>('[data-code]')];
  }

  private onKey(e: KeyboardEvent): void {
    // Nothing of this is for the train or the page
    e.stopPropagation();
    const rows = this.rows();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      rows[Math.max(0, Math.min(rows.length - 1, to))]?.focus();
    } else if (/^\p{L}$/u.test(e.key) && !e.metaKey && !e.ctrlKey) {
      // Typing a name jumps to it, as in an ordinary list
      this.typed = performance.now() - this.typedAt < 900 ? this.typed + e.key.toLowerCase() : e.key.toLowerCase();
      this.typedAt = performance.now();
      rows.find((r) => r.textContent!.toLowerCase().startsWith(this.typed))?.focus();
    }
  }
}
