import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';
import { codeQuotes } from './build/code-quotes.ts';
import { licences } from './build/licences.ts';
import { policy } from './build/policy.ts';
import { secondCopy } from './build/second-copy.ts';

/**
 * The project has two pages. Each one is built into a single file, and for that they need separate
 * builds: `vite build` creates the app and `vite build --mode how-it-works` the explanation.
 */
export default defineConfig(({ mode }) => {
  const isExplanation = mode === 'how-it-works';
  return {
    base: './',
    plugins: [
      codeQuotes(),
      secondCopy(),
      viteSingleFile({ removeViteModuleLoader: true }),
      licences(),
      // Nothing is loaded from the map service until the rider switches the street map on.
      isExplanation ? policy() : policy(['https://tiles.openfreemap.org']),
    ],
    build: {
      target: 'es2022',
      rolldownOptions: { input: isExplanation ? 'how-it-works/index.html' : 'index.html' },
      emptyOutDir: !isExplanation, // it contains the app already
      assetsInlineLimit: 1e8,
      cssCodeSplit: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 4000,
    },
    worker: { format: 'iife' }, // a classic worker also starts when the page is opened from disk
    test: { include: ['test/**/*.test.ts'] },
  };
});
