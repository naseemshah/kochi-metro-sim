// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const file = (url: string): Response => new Response(new Uint8Array(readFileSync(`public${url}`)));

describe('the figures of the people', () => {
  let asked: string[] = [];
  let down = false;
  beforeEach(() => {
    asked = [];
    down = false;
    vi.resetModules();
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return down ? new Response('', { status: 503 }) : file(url);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are fetched once, however many lines ask', async () => {
    const { peopleData } = await import('../peopleData');
    const [a, b] = await Promise.all([peopleData(), peopleData()]);
    expect(await peopleData()).toBe(a);
    expect(b).toBe(a);
    expect(asked.sort()).toEqual(['/people/people.bin.gzip', '/people/people.json']);
  });

  it('are asked for again after a failure', async () => {
    const { peopleData } = await import('../peopleData');
    down = true;
    await expect(peopleData()).rejects.toThrow('503');
    down = false;
    expect((await peopleData()).people.length).toBeGreaterThan(0);
  });

  it('unpack to what the index describes, also where the browser cannot unpack', async () => {
    const { peopleData } = await import('../peopleData');
    const { people, bin } = await peopleData();
    const ends = people.flatMap((p) => p.lod.flatMap((l) => {
      // Every triangle joins corners that its figure has
      expect(Math.max(...new Uint16Array(bin, l.idx, l.tris * 3))).toBeLessThan(l.count);
      return [l.pos + l.count * 6, l.nor + l.count * 4, l.uv + l.count * 4, l.mask + l.count * 2, l.idx + l.tris * 6];
    }));
    expect(Math.max(...ends)).toBe(bin.byteLength);

    vi.resetModules();
    vi.stubGlobal('DecompressionStream', undefined);
    const plain = await (await import('../peopleData')).peopleData();
    expect(Buffer.from(plain.bin).equals(Buffer.from(bin))).toBe(true);
  });

  it('are also read from a host that has unpacked them on the way', async () => {
    const { peopleData } = await import('../peopleData');
    const { bin } = await peopleData();
    vi.resetModules();
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('.gzip') ? new Response(new Uint8Array(gunzipSync(readFileSync(`public${url}`)))) : file(url)
    );
    const open = await (await import('../peopleData')).peopleData();
    expect(Buffer.from(open.bin).equals(Buffer.from(bin))).toBe(true);
  });
});
