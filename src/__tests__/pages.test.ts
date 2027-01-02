import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../challenges/registry';
import { AIRPORT_STOPS } from '../sim/airportLine';
import { PINK_STOPS } from '../sim/pinkLine';
import { sendLink, shortAddress } from '../ui/sendLink';

const read = (name: string): string => readFileSync(name, 'utf8');
const html = read('index.html');
const page = html.slice(html.indexOf('<main id="phone-page"'), html.indexOf('</main>'));
const stationsOf = (line: string): string[] => {
  const part = page.slice(page.indexOf(`<h3>${line}</h3>`));
  return [...part.slice(0, part.indexOf('</ol>')).matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
};

describe('the page that phones and search engines get', () => {
  it('names the stations that the game has', () => {
    const blue = (JSON.parse(read('public/data/stations.json')) as { name: string }[]).map((s) => s.name);
    expect(stationsOf('Blue Line')).toEqual(blue);
    expect(stationsOf('Pink Line')).toEqual(PINK_STOPS.map((s) => s.name));
    expect(stationsOf('Airport Line')).toEqual(AIRPORT_STOPS.map((s) => s.name));
    for (const line of ['Blue Line', 'Pink Line', 'Airport Line']) expect(page).toContain(`All ${stationsOf(line).length} stations`);
  });

  it('counts the challenges that can be played', () => {
    expect(CHALLENGES.filter((c) => c.play && !c.unavailable)).toHaveLength(10);
    expect(page).toContain('ten challenges');
  });

  it('has one heading, says it is unofficial, and does not make a laptop fetch its pictures', () => {
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(page).toContain('unofficial');
    for (const [img] of page.matchAll(/<img[^>]*>/g)) expect(img).toContain('loading="lazy"');
  });

  it('points only to pictures that exist', () => {
    const files = [...html.matchAll(/(?:https:\/\/metrodriving\.in|(?:src|srcset)=")(\/[\w/.-]+\.(?:webp|jpg))/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect(existsSync(`public${f}`), f).toBe(true);
  });

  it('has an icon that search engines can fetch', () => {
    const guides = readdirSync('guide').map((name) => `guide/${name}`);
    for (const text of ['index.html', '404.html', ...guides].map(read)) {
      const icons = [...text.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
      expect(icons).toHaveLength(3);
      for (const f of icons) expect(existsSync(`public${f}`), f).toBe(true);
    }
  });

  it('describes the game to machines without made-up ratings', () => {
    const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]) as { '@graph': Record<string, unknown>[] };
    expect(data['@graph'].map((g) => g['@type'])).toEqual(['WebSite', ['VideoGame', 'WebApplication']]);
    expect(JSON.stringify(data)).not.toMatch(/aggregateRating|"review/i);
  });

  it('is listed in the sitemap by its canonical address', () => {
    const canonical = /rel="canonical" href="([^"]+)"/.exec(html)![1];
    expect(read('public/sitemap.xml')).toContain(`<loc>${canonical}</loc>`);
    expect(read('public/robots.txt')).toContain('Sitemap: https://metrodriving.in/sitemap.xml');
  });

  it('gives one date of change, to readers and to machines', () => {
    const day = /<time datetime="([\d-]+)">(.*?)<\/time>/.exec(page)!;
    expect(new Date(day[1]).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })).toBe(day[2]);
    expect(html).toContain(`"dateModified": "${day[1]}"`);
    expect(read('public/sitemap.xml')).toContain(`<loc>https://metrodriving.in/</loc>\n    <lastmod>${day[1]}</lastmod>`);
  });
});

describe('sending the link to a laptop', () => {
  const clipboard = (writeText: (t: string) => Promise<void>) => ({ writeText }) as unknown as Clipboard;
  const copied: string[] = [];
  const works = clipboard(async (t) => void copied.push(t));
  const share = (name?: string) => (async () => { if (name) throw Object.assign(new Error(), { name }); }) as Navigator['share'];

  it('uses the share sheet, and says nothing when it is closed again', async () => {
    expect(await sendLink('u', 't', { share: share(), clipboard: works })).toBe('');
    expect(await sendLink('u', 't', { share: share('AbortError'), clipboard: works })).toBe('');
    expect(copied).toEqual([]);
  });

  it('copies where there is no share sheet or it fails, and says so if that fails too', async () => {
    const none = undefined as unknown as Navigator['share'];
    expect(await sendLink('a', 't', { share: none, clipboard: works })).toMatch(/copied/);
    expect(await sendLink('b', 't', { share: share('NotAllowedError'), clipboard: works })).toMatch(/copied/);
    expect(copied).toEqual(['a', 'b']);
    expect(await sendLink('c', 't', { share: none, clipboard: clipboard(() => Promise.reject(new Error())) })).toMatch(/could not/);
  });

  it('shows an address that can be typed', () => {
    expect(shortAddress({ host: 'metrodriving.in', pathname: '/', search: '' })).toBe('metrodriving.in');
    expect(shortAddress({ host: 'metrodriving.in', pathname: '/', search: '?route=pink' })).toBe('metrodriving.in/?route=pink');
  });
});
