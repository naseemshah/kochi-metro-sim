// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { NEW_ORIGIN, OLD_HOST, fromOldAddress } from '../../worker/oldAddress';
import { CARRY_MARK, CARRY_MAX, carryIn } from '../carry';
import { GhostBook } from '../challenges/ghost';
import { ChallengeStore } from '../challenges/store';
import { ProgressStore } from '../progress/store';

const P = 'kochi_metro_progress_v1';
const C = 'kochi_metro_challenges_v1';
const S = 'kochi_metro_prefs_v1';
const COOKIES = 'kochi_metro_cookies_v1';
const BEST = 'kochi_metro_best_pct_v1_';

function memory(start: Record<string, string> = {}) {
  const all = new Map(Object.entries(start));
  return {
    all,
    get length() { return all.size; },
    key: (i: number) => [...all.keys()][i] ?? null,
    getItem: (k: string) => all.get(k) ?? null,
    setItem: (k: string, v: string) => void all.set(k, v),
  };
}
type Memory = ReturnType<typeof memory>;
const json = JSON.stringify;
const link = (kept: unknown): string => CARRY_MARK + Buffer.from(typeof kept === 'string' ? kept : json(kept)).toString('base64url');
const take = (kept: unknown, there: Memory = memory()): Memory => {
  expect(carryIn(link(kept), there, () => true)).toBe('');
  return there;
};
const old = (path: string, host = OLD_HOST): Response | null => fromOldAddress(new URL(`https://${host}${path}`));

/** Runs the page of the old address in a browser with this much saved, and says where it leads. */
async function leads(kept: Memory | null, search = '', hash = ''): Promise<URL> {
  const script = (await old('/')!.text()).split('<script>')[1].split('</script>')[0];
  let to = '';
  const location = { search, hash, replace: (url: string) => void (to = url) };
  // A browser that keeps nothing throws as soon as it is asked
  new Function('location', 'window', `with (window) {${script}}`)(location, { get localStorage() { if (!kept) throw new Error('denied'); return kept; } });
  return new URL(to);
}

const progress = { points: 2150, started: true, stops: ['ALVA', 'EDAP'], goals: { within2: 1, ontime3: 3 }, challenges: { boat: 450 }, announced: 3 };
const medals = { boat: { medal: 'silver', best: { figure: '31', caption: 'people caught the boat', score: 31020 }, storySeen: true, seen: false } };
const settings = { weather: 'night-rain', paMode: 'ml', muted: true, graphics: { quality: 'ultra', powerSaver: false, maxFps: 120, detailPct: 150, shadows: true, autoResolution: false } };

describe('the old address', () => {
  it('hands over what is saved, and it arrives whole', async () => {
    const ghost = { version: 1, totalSec: 301.5, s: [0, 12, 30], v: [0, 200, 400], f: [0, 0, 1] };
    const kept = {
      [P]: json(progress), [C]: json(medals), [S]: json(settings), [`${BEST}full`]: '88', [`${BEST}ALVA_EDAP_nonstop`]: '100',
      kochi_metro_ghost_v1: json(ghost), kochi_metro_facts_v1: '["cbtc","rivers"]', kochi_metro_cab_hint_v1: '1', [COOKIES]: 'no',
    };
    const to = await leads(memory({ ...kept, other: 'not ours' }), '?start=1&from=ALVA&to=EDAP');
    expect(to.origin + to.pathname + to.search).toBe(`${NEW_ORIGIN}/?start=1&from=ALVA&to=EDAP`);
    expect(Buffer.from(to.hash.slice(CARRY_MARK.length), 'base64url').toString()).not.toContain('other');
    const there = memory();
    expect(carryIn(to.hash, there)).toBe('');
    expect(Object.fromEntries([...there.all].map(([k, v]) => [k, v === 'no' ? v : JSON.parse(v)])))
      .toEqual(Object.fromEntries(Object.entries(kept).map(([k, v]) => [k, v === 'no' ? v : JSON.parse(v)])));
    expect(new ProgressStore(() => 1, { storage: there }).level).toBe(3);
    expect(new ChallengeStore(there).get('boat')).toEqual(medals.boat);
    expect(new GhostBook(there).best?.totalSec).toBe(301.5);
  });

  it('only leads on when nothing is saved or nothing can be read', async () => {
    for (const kept of [memory(), memory({ other: 'x' }), null]) {
      expect((await leads(kept, '?weather=night')).href).toBe(`${NEW_ORIGIN}/?weather=night`);
      expect((await leads(kept, '', '#race=ABCDE')).href).toBe(`${NEW_ORIGIN}/#race=ABCDE`);
    }
  });

  it('keeps the code of a race room, and no other part behind the #', async () => {
    const kept = memory({ [P]: json(progress) });
    const there = memory();
    expect(carryIn((await leads(kept, '', '#race=ABCDE')).hash, there)).toBe('#race=ABCDE');
    expect(there.all.has(P)).toBe(true);
    expect((await leads(kept, '', link({ [P]: json({ ...progress, points: 9999 }) }))).hash).toBe((await leads(kept)).hash);
  });

  it('leaves the recorded race behind when the link would be too long', async () => {
    const to = await leads(memory({ [P]: json(progress), kochi_metro_ghost_v1: 'x'.repeat(CARRY_MAX) }));
    const there = memory();
    carryIn(to.hash, there);
    expect([...there.all.keys()]).toEqual([P]);
  });

  it('sends pages on for good, and goes on serving files to games that are still open', () => {
    for (const path of ['/guide/?a=1&b=2', '/guide', '/a.b/c', '/guide.html', '//evil.example/x']) {
      const res = old(path)!;
      expect([res.status, res.headers.get('Location')]).toEqual([301, NEW_ORIGIN + path]);
    }
    for (const path of ['/data/stations.json', '/assets/main-x1.js', '/robots.txt']) expect(old(path)).toBeNull();
    for (const path of ['/', '/index.html', '/?route=full']) expect(old(path)!.status).toBe(200);
  });

  it('is no other address', () => {
    for (const host of ['metrodriving.in', 'localhost', 'kochi-metro-unlocked.siddharthshiv2798.workers.dev', `1a2b3c4d-${OLD_HOST}`, `${OLD_HOST}.evil.example`]) {
      for (const path of ['/', '/guide', '/index.html']) expect(old(path, host)).toBeNull();
    }
  });
});

describe('taking in what a link brings', () => {
  it('leaves other links alone', () => {
    for (const hash of ['', '#race=ABCDE', '#x']) expect(carryIn(hash, memory())).toBeNull();
  });

  it('throws away damaged and oversized loads, and clears them from the address', () => {
    const good = link({ [P]: json(progress) });
    const big = link({ [P]: json({ ...progress, pad: 'x'.repeat(CARRY_MAX) }) });
    const bytes = CARRY_MARK + Buffer.from([0x7b, 0x22, 0xff, 0xfe]).toString('base64url');
    for (const hash of [CARRY_MARK, `${CARRY_MARK}%%%`, good.slice(0, -9), big, bytes, link('null'), link('[1]'), link('"x"'), link({ [P]: 5, [C]: null }), link({ [P]: '{oops', [S]: 'oops', [C]: '[]' })]) {
      const there = memory();
      expect(carryIn(hash, there)).toBe('');
      expect(there.getItem(P)).toBeNull();
      expect(there.getItem(S)).toBeNull();
      expect(new ChallengeStore(there).medalCount()).toBe(0);
    }
    expect(carryIn(good, null)).toBe('');
    expect(carryIn(good, { getItem: () => null, setItem: () => { throw new Error('full'); } })).toBe('');
  });

  it('takes only known names and proper values', () => {
    const there = take({
      other: '1', kochi_metro_new_v9: '1', [`${BEST}<b>`]: '50', [`${BEST}full`]: '101', [`${BEST}pink`]: '-5', [`${BEST}return`]: '1e2',
      kochi_metro_facts_v1: '["<img>", 4]', kochi_metro_cab_hint_v1: '<b>', [COOKIES]: 'maybe', kochi_metro_ghost_v1: json({ version: 1, totalSec: 1, s: [1], v: ['x'], f: [] }),
      [S]: json({ weather: 'snow', paMode: '<b>', muted: 'yes', graphics: { quality: 'max', maxFps: 7, detailPct: 1e9, shadows: true, x: 1 }, more: 1 }),
      [P]: '{"points":700.5,"started":"yes","stops":["ALVA","<b>",5,"ALVA"],"goals":{"within2":1,"__proto__":{"a":1},"<i>":2,"rain":"x"},"challenges":{"boat":450,"tea":1e9,"nope":5},"announced":-3,"more":"x"}',
    });
    expect([...there.all.keys()].sort()).toEqual([S, P].sort());
    expect(JSON.parse(there.getItem(S)!)).toEqual({ graphics: { shadows: true } });
    expect(JSON.parse(there.getItem(P)!)).toEqual({ points: 700, started: false, stops: ['ALVA'], goals: { within2: 1 }, challenges: { boat: 450 }, announced: 1 });
    for (const points of [-1, 1e99, '5', null]) expect(take({ [P]: json({ ...progress, points }) }).all.size).toBe(0);
  });

  it('lets no HTML through to the challenges page', () => {
    const evil = '<img src=x onerror=alert(1)>';
    for (const best of [{ figure: evil, caption: '', score: 5 }, { figure: '5', caption: evil, score: 5 }, { figure: '5', caption: '&lt;b', score: 5 }, { figure: [evil], caption: '', score: 5 }]) {
      const there = take({ [C]: json({ boat: { medal: 'gold', best }, [evil]: { medal: 'gold' }, tea: { medal: evil, storySeen: evil } }) });
      expect(JSON.parse(there.getItem(C)!)).toEqual({
        boat: { medal: 'gold', best: null, storySeen: false, seen: false },
        tea: { medal: null, best: null, storySeen: false, seen: false },
      });
    }
  });

  it('keeps the words that the challenges themselves save', () => {
    for (const [figure, caption] of [['7:32', 'total time (3/5 found)'], ['7:32', 'total time, all 5 found'], ['93.4%', 'of the tea is left'], ['4:12.3', 'to Vyttila'], ['140', 'of 140 people brought out'], ['Seen', '']]) {
      const there = take({ [C]: json({ tea: { medal: null, best: { figure, caption, score: 1 } } }) });
      expect(new ChallengeStore(there).get('tea').best).toEqual({ figure, caption, score: 1 });
    }
  });

  it('asks again about cookies unless the answer was no', () => {
    expect(take({ [COOKIES]: 'yes' }).getItem(COOKIES)).toBeNull();
    expect(take({ [COOKIES]: 'no' }).getItem(COOKIES)).toBe('no');
    expect(take({ [COOKIES]: 'no' }, memory({ [COOKIES]: 'yes' })).getItem(COOKIES)).toBe('yes');
  });
});

describe('progress that is already at the new address', () => {
  it('stays if it is as good or better, and its settings with it', () => {
    for (const points of [2150, 5000]) {
      const here = { [P]: json({ ...progress, points, stops: ['TRPT'] }), [S]: json({ muted: false }), [`${BEST}full`]: '91' };
      const there = take({ [P]: json(progress), [S]: json(settings), [`${BEST}full`]: '88' }, memory(here));
      expect(Object.fromEntries(there.all)).toEqual(here);
    }
  });

  it('gives way to better progress, with the settings that go with it', () => {
    for (const mine of [{ points: 300, started: true }, { points: 0, started: false }, 'oops']) {
      const there = take({ [P]: json(progress), [S]: json(settings), [`${BEST}full`]: '88' }, memory({ [P]: json(mine), [S]: json({ muted: false }), [`${BEST}full`]: '70' }));
      expect(JSON.parse(there.getItem(P)!)).toEqual(progress);
      expect(JSON.parse(there.getItem(S)!)).toEqual(settings);
      expect(there.getItem(`${BEST}full`)).toBe('88');
    }
    const skipped = take({ [P]: json({ points: 0, started: true }) }, memory({ [P]: json({ points: 0, started: false }) }));
    expect(new ProgressStore(() => 1, { storage: skipped }).isNew).toBe(false);
  });

  it('keeps the better medal and the better run from either side', () => {
    const run = (score: number) => ({ figure: String(score), caption: '', score });
    const there = take(
      { [C]: json({ boat: { medal: 'gold', best: run(5), seen: true }, tea: { medal: 'bronze', best: run(9) } }) },
      memory({ [C]: json({ boat: { medal: 'bronze', best: run(8), storySeen: true }, tea: { medal: 'silver', best: run(3) }, rescue: { medal: 'gold', best: run(1) } }) })
    );
    const store = new ChallengeStore(there);
    expect(store.get('boat')).toEqual({ medal: 'gold', best: run(8), storySeen: true, seen: true });
    expect(store.get('tea')).toMatchObject({ medal: 'silver', best: run(9) });
    expect(store.get('rescue').medal).toBe('gold');
  });

  it('is not touched by opening the same link again after playing on', () => {
    const hash = link({ [P]: json(progress), [C]: json(medals), [S]: json(settings) });
    const there = memory();
    carryIn(hash, there);
    const store = new ProgressStore(() => 1, { storage: there });
    store.finishChallenge('tea', 'gold', true);
    there.setItem(S, json({ ...settings, muted: false }));
    const before = new Map(there.all);
    const asked: unknown[] = [];
    carryIn(hash, there, (...points) => asked.push(points) > 0);
    expect(there.all).toEqual(before);
    expect(asked).toEqual([]);
  });

  it('is replaced only if the player says so, and a no leaves all of it alone', () => {
    const run = (score: number) => ({ figure: String(score), caption: '', score });
    const ghost = (totalSec: number): string => json({ version: 1, totalSec, s: [0, 12], v: [0, 200], f: [0, 0] });
    const cases: Array<[mine: Record<string, string>, came: Record<string, string>, points: [number, number]]> = [
      [{ [P]: json({ ...progress, points: 1200 }) }, { [P]: json({ ...progress, points: 9_999_999, stops: [] }), [S]: json(settings), [COOKIES]: 'no' }, [9_999_999, 1200]],
      [{ [P]: json(progress), [`${BEST}full`]: '70' }, { [`${BEST}full`]: '100' }, [0, 2150]],
      [{ [C]: json({ tea: { medal: 'bronze', best: run(3) } }) }, { [C]: json({ tea: { medal: 'bronze', best: run(9) } }) }, [0, 0]],
      [{ [C]: json({ tea: { medal: 'bronze', best: null } }) }, { [C]: json({ tea: { medal: 'gold' } }) }, [0, 0]],
      [{ kochi_metro_ghost_v1: ghost(300) }, { kochi_metro_ghost_v1: ghost(0.1) }, [0, 0]],
    ];
    for (const [mine, came, points] of cases) {
      const there = memory(mine);
      const asked: number[][] = [];
      expect(carryIn(link(came), there, (...p) => asked.push(p) < 0)).toBe('');
      expect(asked).toEqual([points]);
      expect(Object.fromEntries(there.all)).toEqual(mine);
      carryIn(link(came), there);
      expect(Object.fromEntries(there.all)).toEqual(mine);
      for (const key of Object.keys(came)) expect(take(came, there).getItem(key)).not.toBe(mine[key] ?? null);
    }
  });

  it('is not asked about where nothing of it would be lost', () => {
    const never = (): boolean => { throw new Error('asked'); };
    const there = memory({ [P]: json({ points: 0, started: true }), [`${BEST}pink`]: '50' });
    carryIn(link({ [P]: json(progress), [C]: json(medals), [`${BEST}full`]: '88', [`${BEST}pink`]: '40' }), there, never);
    expect(JSON.parse(there.getItem(P)!)).toEqual(progress);
    expect([there.getItem(`${BEST}full`), there.getItem(`${BEST}pink`)]).toEqual(['88', '50']);
  });
});
