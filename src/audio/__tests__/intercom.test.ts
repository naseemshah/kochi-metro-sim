// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CALLS, VOICE_LINES } from '../../challenges/rules/coach2';
import { IntercomVoice } from '../intercom';

const DIR = 'public/audio/intercom';

describe('intercom recordings', () => {
  it('has one for every line, and none left over', () => {
    const ids = VOICE_LINES.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !existsSync(`${DIR}/${id}.mp3`))).toEqual([]);
    expect(readdirSync(DIR).filter((f) => !ids.includes(f.replace('.mp3', '')))).toEqual([]);
  });

  it('gives a voice to every caller, and to control and the station wherever they speak', () => {
    for (const c of CALLS) expect(VOICE_LINES.some((l) => l.id === c.id && l.who === 'caller')).toBe(true);
    const spoken = CALLS.flatMap((c) => Object.values(c.then)).filter((t) => /^(Control|The station):/.test(t));
    expect(VOICE_LINES.filter((l) => l.who !== 'caller' && !l.id.endsWith('_ok'))).toHaveLength(spoken.length);
  });
});

describe('intercom voice', () => {
  interface Source { id: string; stopped: boolean; onended: (() => void) | null }
  const started: Source[] = [];
  const talk: boolean[] = [];
  let muted = false;
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  const ctx = {
    decodeAudioData: (id: string) => Promise.resolve(id),
    createGain: () => ({ gain: { value: 1 }, connect: (x: unknown) => x }),
    createBufferSource: () => {
      const s = {
        id: '', stopped: false, onended: null,
        set buffer(b: string) { s.id = b; },
        connect: (x: unknown) => x, disconnect: () => undefined,
        start: () => void started.push(s), stop: () => void (s.stopped = true),
      };
      return s;
    },
  };
  const make = (): IntercomVoice => new IntercomVoice({ mixer: () => ({ ctx, out: {} }) as never, muted: () => muted, speaking: (on) => talk.push(on) });

  beforeEach(() => {
    started.length = talk.length = 0;
    muted = false;
    vi.stubGlobal('fetch', (url: string) => Promise.resolve({ ok: !url.includes('missing'), status: 404, arrayBuffer: () => Promise.resolve(url.replace(/.*\/|\.mp3/g, '')) }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('plays a line once, and lets it finish when the line goes quiet', async () => {
    const v = make();
    for (let i = 0; i < 3; i++) v.update('chest', false);
    await tick();
    v.update(null, false);
    expect(started.map((s) => [s.id, s.stopped])).toEqual([['chest', false]]);
    started[0].onended!();
    expect(talk).toEqual([true, false]);
  });

  it('has one voice at a time, and a new ring ends the last', async () => {
    const v = make();
    v.update('chest', false);
    await tick();
    v.update('chest_ok', false);
    await tick();
    expect(started.map((s) => s.stopped)).toEqual([true, false]);
    v.update(null, true);
    expect(started[1].stopped).toBe(true);
    expect(talk.at(-1)).toBe(false);
  });

  it('is silent when muted, and does not start late for somebody who is gone', async () => {
    const v = make();
    v.update('chest', false);
    v.end();
    await tick();
    muted = true;
    v.update('fight', false);
    await tick();
    expect(started).toEqual([]);
  });

  it('goes on without a recording that does not load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const v = make();
    v.update('missing', false);
    await tick();
    v.update('fight', false);
    await tick();
    expect(started.map((s) => s.id)).toEqual(['fight']);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
