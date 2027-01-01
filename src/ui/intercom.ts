// SPDX-License-Identifier: GPL-3.0-or-later
//
// The intercom on the left of the screen: which coach calls, what is said, and what can be replied.
// Every reply has a key, and can also be clicked or tapped.
import type { CallKey, IntercomView } from '../challenges/types';

const KEY = 'ic-key inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md border px-1.5 text-[13px] font-extrabold';
const COACH = { ring: 'bg-amber-400 text-slate-950 motion-safe:animate-pulse', line: 'bg-teal-400 text-slate-950', done: 'bg-emerald-400 text-slate-950' };
const FILL = ['bg-emerald-400', 'bg-teal-300'];

export class Intercom {
  readonly root = document.createElement('section');
  /** Says the words once to a screen reader, without the seconds that run beside them. */
  private readonly spoken = document.createElement('div');
  private drawn = '';

  constructor(container: HTMLElement, press: (key: CallKey) => void) {
    this.root.id = 'intercom';
    this.root.setAttribute('aria-label', 'Intercom');
    this.root.className = 'pointer-events-auto fixed left-4 top-[268px] z-[12] hidden max-h-[calc(100%-284px)] w-[360px] overflow-y-auto max-w-[calc(100vw-2rem)] flex-col gap-2.5 rounded-2xl border border-[#7fffd4]/20 bg-[#0a1c22]/90 px-4 pb-4 pt-3.5 text-white shadow-2xl backdrop-blur-lg';
    this.spoken.className = 'sr-only';
    this.spoken.setAttribute('role', 'status');
    container.append(this.root, this.spoken);
    const keyOf = (e: Event): CallKey | undefined => (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key as CallKey | undefined;
    // On the way down, for the panel may be drawn anew before the finger is up. Nor may a button keep
    // the focus: Space is the emergency brake.
    this.root.addEventListener('pointerdown', (e) => {
      const key = keyOf(e);
      if (!key || e.button !== 0) return;
      e.preventDefault();
      press(key);
    });
    this.root.addEventListener('mousedown', (e) => e.preventDefault());
    this.root.addEventListener('click', (e) => {
      const key = keyOf(e);
      if (key && e.detail === 0) press(key);
    });
  }

  update(v: IntercomView | null): void {
    const key = v ? JSON.stringify(v) : '';
    if (key === this.drawn) return;
    this.drawn = key;
    this.root.classList.toggle('hidden', !v);
    this.root.classList.toggle('flex', !!v);
    const words = v ? [v.head, v.text].filter(Boolean).join(' ') : '';
    if (this.spoken.textContent !== words) this.spoken.textContent = words;
    if (v) this.root.innerHTML = this.template(v);
  }

  private template(v: IntercomView): string {
    const coaches = ([1, 2, 3] as const).map((n) => {
      const ends = n === 1 ? 'rounded-l-[14px] rounded-r-[5px]' : n === 3 ? 'rounded-l-[5px] rounded-r-[14px]' : 'rounded-[5px]';
      return `<div class="flex h-[34px] flex-1 items-center justify-center text-[13px] font-extrabold ${ends} ${n === v.coach ? COACH[v.tone] : 'bg-white/12 text-slate-200'}">Coach ${n}</div>`;
    }).join('');
    const stations = v.stations && /* html */ `
      <div class="ic-stations flex gap-1.5">${v.stations.map((s) => `
        <button type="button" ${s.on ? '' : 'data-key="T"'} aria-pressed="${s.on}" class="min-h-[50px] flex-1 rounded-[10px] border-2 px-1.5 py-1 leading-tight ${s.on ? 'border-teal-400 bg-teal-400/15' : 'cursor-pointer border-white/20 hover:border-white/45'}">
          <strong class="block text-[13.5px]">${s.name}</strong><span class="text-[12.5px] tabular-nums text-slate-200">${s.in}</span></button>`).join('')}</div>
      ${v.stations.length > 1 ? `<p class="ic-hint -mt-0.5 flex items-center gap-2 text-[12.5px] text-slate-200"><span class="${KEY} border-white/25 bg-white/14">T</span>changes the station</p>` : ''}`;
    const options = v.options && /* html */ `
      <div class="ic-options grid gap-1.5 ${v.options.length === 4 ? 'grid-cols-2' : 'grid-cols-1'}">${v.options.map((o) => `
        <button type="button" data-key="${o.key}" class="flex w-full cursor-pointer items-center gap-[11px] rounded-xl px-3 py-1.5 text-left ${o.main ? 'min-h-11 bg-teal-400 text-slate-950 hover:bg-teal-300' : 'min-h-12 bg-white/8 hover:bg-white/15'}">
          <span class="${KEY} ${o.main ? 'border-slate-950/35 bg-slate-950/15' : 'border-white/25 bg-white/14'}">${o.key}</span>
          <span class="leading-tight"><span class="block text-sm font-extrabold">${o.label}</span>${o.hint ? `<span class="ic-hint block text-[12.5px] text-slate-300">${o.hint}</span>` : ''}</span></button>`).join('')}</div>`;
    const gauges = v.gauges && `<div class="ic-gauges flex flex-col gap-1.5">${v.gauges.map((g, i) => `
      <div><div class="flex justify-between text-[13.5px]"><span>${g.label}</span><strong class="tabular-nums">${g.value}</strong></div>
      <div aria-hidden="true" class="mt-1 h-2 overflow-hidden rounded-full bg-white/18"><div class="h-full rounded-full ${FILL[i % 2]}" style="width:${Math.round(Math.max(0, Math.min(1, g.k)) * 100)}%"></div></div></div>`).join('')}</div>`;
    const rows = v.rows && `<dl class="m-0 flex flex-col gap-1 border-t border-white/15 pt-2.5">${v.rows.map((r) => `
      <div class="flex items-baseline justify-between gap-2.5"><dt class="text-[13px] text-slate-200">${r.label}</dt><dd class="m-0 text-[15px] font-extrabold tabular-nums ${r.good ? 'text-emerald-300' : 'text-amber-200'}">${r.value}</dd></div>`).join('')}</dl>`;
    return [
      `<div class="flex items-center justify-between gap-2"><h2 class="m-0 text-xs font-bold text-teal-200">Intercom</h2><span class="text-xs font-bold text-amber-200">${v.state}</span></div>`,
      `<div class="ic-coaches flex gap-1">${coaches}</div>`,
      v.head && `<p class="m-0 text-xl font-extrabold leading-tight">${v.head}</p>`,
      v.native && `<p lang="${v.native.lang}" class="ic-native -mb-1.5 text-[13.5px] text-slate-300">${v.native.text}</p>`,
      v.text && `<p class="m-0 text-[17px] font-bold leading-snug">${v.text}</p>`,
      v.small && `<p class="m-0 text-sm font-semibold text-slate-200">${v.small}</p>`,
      stations, options, gauges, rows,
      v.note && `<p class="m-0 border-t border-white/15 pt-2 text-[13.5px] font-semibold text-amber-100">${v.note}</p>`,
    ].filter(Boolean).join('');
  }
}
