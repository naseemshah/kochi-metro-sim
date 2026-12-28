import { configDefaults, defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [tailwindcss()],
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
