import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { licences } from './licences';

/** The only outside address the page may ever talk to, and only for the street map the rider switches on. */
const TILES = 'https://tiles.openfreemap.org';

/** The browser enforces this policy, so a ride cannot be sent anywhere else. */
const policy = (streets: boolean) => [
  "default-src 'none'", "script-src 'unsafe-inline' blob:", 'worker-src blob:', "style-src 'unsafe-inline'", 'font-src data:', 'img-src data: blob:',
  `connect-src ${streets ? TILES : "'none'"}`, "form-action 'none'", "base-uri 'none'",
].join('; ');

export default defineConfig(({ mode }) => {
  // Pages on claude.ai may not load anything from elsewhere, so that build leaves the street map out.
  const streets = mode !== 'claude';
  return {
    base: './',
    define: { __STREETS__: JSON.stringify(streets) },
    plugins: [
      viteSingleFile({ removeViteModuleLoader: true }),
      licences(),
      { name: 'policy', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy(streets) }, injectTo: 'head-prepend' }] },
    ],
    build: { target: 'es2022', assetsInlineLimit: 1e8, cssCodeSplit: false, reportCompressedSize: false, outDir: streets ? 'dist' : 'dist/claude', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
    worker: { format: 'iife' }, // a classic worker also starts when the page is opened from disk
    test: { include: ['test/**/*.test.ts'] },
  };
});
