import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { licences } from './licences';

/**
 * The browser enforces this policy, so a ride cannot be sent anywhere. The one outside address
 * is that of the street map, and nothing is loaded from there until the rider switches it on.
 */
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' blob:",
  'worker-src blob:',
  "style-src 'unsafe-inline'",
  'font-src data:',
  'img-src data: blob:',
  'connect-src https://tiles.openfreemap.org',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

export default defineConfig({
  base: './',
  plugins: [
    viteSingleFile({ removeViteModuleLoader: true }),
    licences(),
    {
      name: 'policy',
      apply: 'build',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
          injectTo: 'head-prepend',
        },
      ],
    },
  ],
  build: {
    target: 'es2022',
    assetsInlineLimit: 1e8,
    cssCodeSplit: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 4000,
  },
  worker: { format: 'iife' }, // a classic worker also starts when the page is opened from disk
  test: { include: ['test/**/*.test.ts'] },
});
