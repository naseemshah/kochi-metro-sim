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
      handler(html, { bundle }) {
        const home = Object.values(bundle ?? {}).find((f) => f.type === 'chunk' && f.moduleIds.some((id) => id.endsWith('/src/home.ts')));
        if (home?.type !== 'chunk' || !html.includes(MARK)) throw new Error('The files of the first screen were not found');
        const files = [home.fileName, ...(home.viteMetadata?.importedCss ?? [])].map((f) => `/${f}`);
        return html.replace(MARK, JSON.stringify(files));
      },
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

export default defineConfig({
  plugins: [tailwindcss(), homeFiles(), visitorIds()],
  build: {
    target: 'es2022',
    sourcemap: false,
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
});
