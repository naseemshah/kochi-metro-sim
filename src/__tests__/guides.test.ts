import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../challenges/registry';
import { LEVELS, challengeLevel } from '../progress/levels';
import { MEDAL_POINTS } from '../progress/store';
import { AIRPORT_STOPS, buildAirportLine } from '../sim/airportLine';
import { PINK_STOPS } from '../sim/pinkLine';
import { stopPoints } from '../sim/scoring';
import { TrackSpline } from '../sim/spline';
import type { StationData, TrackData, TrainsetInfo } from '../types';
import { KEY_LIST } from '../ui/keyList';

const read = (name: string): string => readFileSync(name, 'utf8');
const json = <T>(name: string): T => JSON.parse(read(`public/data/${name}.json`)) as T;
const names = readdirSync('guide').map((f) => f.replace('.html', ''));
const pages = Object.fromEntries(names.map((n) => [n, read(`guide/${n}.html`)]));
const plain = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
/** Rows of a page's tables that begin with a name and its Malayalam. */
const rows = (page: string) =>
  [...pages[page].matchAll(/<tr><th scope="row">([^<]+)<span lang="ml">([^<]+)<\/span><\/th>(.*?)<\/tr>/g)].map((m) => ({
    name: plain(m[1]), ml: m[2], km: Number(/([\d.]+) km<\/td>$/.exec(m[3])?.[1]),
  }));
/** The data has an old way of writing the last letter of "Town". */
const ml = (s: string): string => s.replace('ടൗണ് ', 'ടൗൺ ');
const expectStations = (page: string, stations: { name: string; nameMl: string; km: number }[]): void => {
  const got = rows(page);
  expect(got.map((r) => [r.name, r.ml])).toEqual(stations.map((s) => [s.name, ml(s.nameMl)]));
  got.forEach((r, i) => expect(Math.abs(r.km - stations[i].km), r.name).toBeLessThan(0.0501));
};

describe('the guide pages', () => {
  it('link to each other, to the game and from the front page, and are in the sitemap and the build', () => {
    expect(names).toHaveLength(6);
    for (const n of names) {
      const url = `https://metrodriving.in/guide/${n}`;
      expect(pages[n]).toContain(`<link rel="canonical" href="${url}" />`);
      expect(read('public/sitemap.xml')).toContain(`<loc>${url}</loc>`);
      expect(read('index.html')).toContain(`<a href="/guide/${n}">`);
      expect(read('vite.config.ts')).toContain(`'${n}'`);
      for (const other of names.filter((o) => o !== n)) expect(pages[n], `${n} to ${other}`).toContain(`<a href="/guide/${other}">`);
      expect(pages[n]).toContain('href="/">Play');
      for (const [, to] of pages[n].matchAll(/href="\/guide\/([^"]+)"/g)) expect(names).toContain(to);
    }
  });

  it('have their own title, description and one heading, and say they are unofficial', () => {
    const own = (re: RegExp) => new Set(names.map((n) => re.exec(pages[n])![1]));
    expect(own(/<title>(.*?)<\/title>/).size).toBe(6);
    expect(own(/name="description" content="(.*?)"/).size).toBe(6);
    for (const n of names) {
      expect(pages[n].match(/<h1/g), n).toHaveLength(1);
      expect(pages[n]).toContain('unofficial fan project, not affiliated with Kochi Metro Rail Limited (KMRL)');
      expect(pages[n]).not.toContain('<script');
    }
  });

  it('show pictures that exist', () => {
    for (const n of names) for (const [, src] of pages[n].matchAll(/<img src="([^"]+)"/g)) expect(existsSync(`public${src}`), src).toBe(true);
  });

  it('give the stations and distances that the game has', () => {
    const blue = json<StationData[]>('stations');
    expectStations('blue-line', blue.map((s) => ({ ...s, km: (s.s - blue[0].s) / 1000 })));
    expectStations('pink-line', PINK_STOPS.map((s) => ({ ...s, km: s.c / 1000 })));
    const line = buildAirportLine(new TrackSpline(json<TrackData>('track_blue_line')), blue);
    expectStations('airport-line', AIRPORT_STOPS.map((s) => ({ ...s, km: line.stationC(s.code) / 1000 })));
  });

  it('say first what is not built', () => {
    for (const [n, said] of [['pink-line', 'the Kochi Metro Pink Line is under construction'], ['airport-line', 'An airport line is only a proposal']]) {
      const first = plain(/<p class="guide-status">(.*?)<\/p>/s.exec(pages[n])![1]);
      expect(first).toMatch(/^As of \w+ 20\d\d, /);
      expect(first).toContain(said);
    }
  });

  it('show the date of the last change, the same as in the sitemap', () => {
    for (const n of names) {
      const [, date, shown] = /Last updated <time datetime="([\d-]+)">(.*?)<\/time>/.exec(pages[n])!;
      expect(new Date(`${date}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })).toBe(shown);
      expect(read('public/sitemap.xml')).toContain(`<loc>https://metrodriving.in/guide/${n}</loc>\n    <lastmod>${date}</lastmod>`);
    }
  });

  it('name all the trains', () => {
    const trains = json<TrainsetInfo[]>('trainsets');
    expect(trains).toHaveLength(25);
    expect(rows('trains').map((r) => [r.name.toUpperCase(), r.ml])).toEqual(trains.map((t) => [t.name, t.nameMl]));
  });

  it('list the challenges that can be played, each under its level', () => {
    const parts = pages.challenges.split('<h2>').slice(1);
    const at = (name: string) => parts.find((p) => p.includes(`<h3>${name}</h3>`));
    const open = CHALLENGES.filter((c) => c.play && !c.unavailable);
    expect(pages.challenges.match(/<h3>/g)).toHaveLength(open.length);
    for (const c of open) {
      const level = challengeLevel(c.id);
      expect(at(c.name), c.name).toContain(level === 1 ? 'Open from the start' : `Level ${level}, from ${LEVELS[level - 1].points.toLocaleString('en')} points`);
      if (c.medals) expect(plain(at(c.name)!).toLowerCase()).toContain(`gold: ${c.medals.gold.toLowerCase()}.`);
    }
    for (const points of Object.values(MEDAL_POINTS)) expect(pages.challenges).toContain(String(points));
  });

  it('explain the keys, points and levels as they are', () => {
    const page = plain(pages['how-to-drive']);
    for (const k of KEY_LIST) expect(page).toContain(`${k.or ? `${k.key} or ${k.or}` : k.key} ${k.does}`);
    expect([0.5, 2, 7, 20.1].map(stopPoints)).toEqual([25, 20, 11, 0]);
    for (const l of LEVELS) expect(page).toContain(`${l.n} ${l.name} ${l.points.toLocaleString('en')}`);
  });
});
