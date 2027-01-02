import { readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';

/**
 * Names the files of the first screen in index.html, which a browser would otherwise only learn of from the
 * script before them. The page itself decides whether to fetch them: a phone does not need them.
 */
function homeFiles(): Plugin {
  const MARK = '[/* home files */]';
  return {
    name: 'home-files',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, path }) {
        if (path !== '/index.html') return html;
        const home = Object.values(bundle ?? {}).find((f) => f.type === 'chunk' && f.moduleIds.some((id) => id.endsWith('/src/home.ts')));
        if (home?.type !== 'chunk' || !html.includes(MARK)) throw new Error('The files of the first screen were not found');
        const files = [home.fileName, ...(home.viteMetadata?.importedCss ?? [])].map((f) => `/${f}`);
        return html.replace(MARK, JSON.stringify(files));
      },
    },
  };
}

/** Every page that is built. One that is only read, such as 404.html, links to src/page.css. New ones also go in public/sitemap.xml. */
const PAGES = ['index.html', '404.html'];
/** Served at /guide/blue-line and so on. They name the public address, so the copy with everything open goes without them. */
const GUIDES = ['how-to-drive', 'blue-line', 'pink-line', 'airport-line', 'trains', 'challenges'].map((name) => `guide/${name}.html`);

/**
 * Puts src/page.css into index.html. The copy with everything open must not pass for the public game: it gets
 * neither the part of index.html that names the public address, nor the files for search engines.
 */
function readPages(): Plugin {
  const STYLE = '/* src/page.css */';
  const PUBLIC = /\s*<!-- public address[\s\S]*?<!-- \/public address -->/g;
  let unlocked = false;
  let out = '';
  return {
    name: 'read-pages',
    configResolved({ mode, root, build }) {
      unlocked = mode === 'unlocked';
      out = resolve(root, build.outDir);
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        if (path !== '/index.html') return html;
        if (!html.includes(STYLE) || html.match(PUBLIC)?.length !== 2) throw new Error('index.html has lost a part that vite.config.ts looks for');
        const page = html.replace(STYLE, () => readFileSync(new URL('./src/page.css', import.meta.url), 'utf8'));
        return unlocked ? page.replace(PUBLIC, '').replace('</title>', '</title>\n    <meta name="robots" content="noindex" />') : page;
      },
    },
    closeBundle() {
      if (unlocked) ['robots.txt', 'sitemap.xml'].forEach((name) => rmSync(join(out, name), { force: true }));
    },
  };
}

/** The ids of src/analytics.ts are not in git, so a build elsewhere can miss them without anyone noticing. */
function visitorIds(): Plugin {
  return {
    name: 'visitor-ids',
    apply: 'build',
    configResolved({ mode, env, logger }) {
      if (mode !== 'production') return;
      const missing = ['VITE_GOOGLE_ID', 'VITE_CLARITY_ID'].filter((name) => !env[name]);
      if (missing.length) logger.warn(`Visitors will not be counted: ${missing.join(' and ')} not set (see README, Visitor counts)`);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss(), readPages(), homeFiles(), visitorIds()],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: { input: mode === 'unlocked' ? PAGES : [...PAGES, ...GUIDES] },
  },
  server: {
    port: 5173,
    open: false,
    // Race rooms need the Worker as well: `npx wrangler dev --port 8787`
    proxy: { '/race': { target: 'ws://localhost:8787', ws: true } },
    // Other checkouts of this repo can live under .claude/worktrees
    watch: { ignored: ['**/.claude/**', '**/graphify-out/**'] },
  },
  test: {
    exclude: [...configDefaults.exclude, '**/.claude/**'],
  },
}));
