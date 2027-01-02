// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest';

const ROOM = 'https://metrodriving.in/race/ABCDE?as=host&id=0123456789abcdef&train=0';
const join = (): Request => new Request(ROOM, { headers: { Upgrade: 'websocket', Origin: 'https://metrodriving.in' } });

/** The server with multiplayer open or closed, and how often it went to a room. */
async function server(open?: boolean) {
  vi.resetModules();
  vi.doMock('../net/raceTalk', async (real) => ({ ...(await real<typeof import('../net/raceTalk')>()), ...(open === undefined ? {} : { MULTIPLAYER_OPEN: open }) }));
  const { default: worker } = await import('../../worker/index');
  const room = vi.fn(async () => new Response('room'));
  const env = { ASSETS: { fetch: async () => new Response('file') }, RACE_ROOM: { idFromName: (name: string) => name, get: () => ({ fetch: room }) } };
  return { ask: (request: Request) => worker.fetch(request, env), room };
}

describe('the race rooms', () => {
  afterEach(() => vi.doUnmock('../net/raceTalk'));

  it('are closed on the server whenever the game does not offer them', async () => {
    const { ask, room } = await server(false);
    expect((await ask(join())).status).toBe(503);
    expect(room).not.toHaveBeenCalled();
    expect(await (await ask(new Request('https://metrodriving.in/'))).text()).toBe('file');
  });

  it('open for the game itself, and for no other site', async () => {
    const { ask, room } = await server(true);
    expect(await (await ask(join())).text()).toBe('room');
    expect((await ask(new Request(ROOM, { headers: { Upgrade: 'websocket', Origin: 'https://evil.example' } }))).status).toBe(403);
    expect(room).toHaveBeenCalledTimes(1);
  });

  it('follow the same switch as the tab on the first screen', async () => {
    const { ask } = await server();
    const { MULTIPLAYER_OPEN } = await import('../net/raceTalk');
    expect((await ask(join())).status).toBe(MULTIPLAYER_OPEN ? 200 : 503);
  });
});
