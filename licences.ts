/** Collects the licences of everything that ends up in the page. Their terms ask for that, and nobody has to keep a list by hand. */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const modules = join(import.meta.dirname, 'node_modules'),
  fonts = join(import.meta.dirname, 'src/fonts');
const text = (dir: string, name: RegExp) =>
  readdirSync(dir)
    .filter(f => name.test(f))
    .map(f => readFileSync(join(dir, f), 'utf8').trim());

export function licences(): Plugin {
  const names = new Set<string>();
  /** A package with everything it builds on, because libraries come with those already mixed in. */
  const add = (name: string) => {
    const dir = join(modules, name);
    if (names.has(name) || name.startsWith('@types/') || !existsSync(join(dir, 'package.json')))
      return;
    names.add(name);
    for (const d of Object.keys(
      JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies ?? {},
    ))
      add(d);
  };
  return {
    name: 'licences',
    apply: 'build',
    moduleParsed({ id }) {
      const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll('\\', '/'));
      if (m) add(m[1]);
    },
    transformIndexHtml: {
      order: 'post',
      handler: html => {
        const all = [...names].sort().map(name => {
          const { version, license } = JSON.parse(
            readFileSync(join(modules, name, 'package.json'), 'utf8'),
          );
          return `${name} ${version}, ${license}\n\n${text(join(modules, name), /^(licen[cs]e|copying)/i).join('\n\n') || 'No licence text in the package.'}`;
        });
        const note = [
          'Licences of the software and fonts in this page',
          ...all,
          ...text(fonts, /OFL/),
        ].join('\n\n==========\n\n');
        return html.replace(
          '</html>',
          () =>
            `<!-- ${note.replaceAll('-->', '- ->').replaceAll('<!--', '<! --').replaceAll('--!>', '- -!>')}\n-->\n</html>`,
        );
      },
    },
  };
}
