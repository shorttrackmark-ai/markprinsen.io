import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  root: 'web',
  plugins: [svelte()],
  resolve: { alias: { $shared: new URL('./shared', import.meta.url).pathname } },
  build: { outDir: '../dist', emptyOutDir: true, sourcemap: true },
  server: { proxy: { '/api': 'http://localhost:8787' } },
  test: { root: '.', include: ['test/**/*.test.ts'] },
});
