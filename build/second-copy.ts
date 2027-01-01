/**
 * `import … from './module?second-copy'` loads a module a second time, together with all modules of
 * this project that it imports. The app keeps its state in variables of its modules, because it
 * only shows one ride at a time. So a page with two timelines needs two copies of them.
 */

import type { Plugin } from 'vite';

const QUERY = '?second-copy';

export function secondCopy(): Plugin {
  return {
    name: 'second-copy',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const isInCopy = importer?.endsWith(QUERY) && source.startsWith('.');
      if (!source.endsWith(QUERY) && !isInCopy) return null;
      const resolved = await this.resolve(
        source.replace(QUERY, ''),
        importer?.replace(QUERY, ''),
        options,
      );
      return resolved && { ...resolved, id: resolved.id + QUERY };
    },
  };
}
