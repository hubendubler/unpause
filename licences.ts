/** Adds the licences of all libraries and fonts to the page, because their terms require it. */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const MODULES = join(import.meta.dirname, 'node_modules');
const FONTS = join(import.meta.dirname, 'src/fonts');
const SEPARATOR = '\n\n==========\n\n';

export function licences(): Plugin {
  const packages = new Set<string>();

  /**
   * Also adds the dependencies of a package, because its published code may already contain them.
   */
  const addPackage = (name: string) => {
    const isInstalled = existsSync(join(MODULES, name, 'package.json'));
    if (packages.has(name) || name.startsWith('@types/') || !isInstalled) return;
    packages.add(name);
    for (const dependency in readPackage(name).dependencies) addPackage(dependency);
  };

  return {
    name: 'licences',
    apply: 'build',
    moduleParsed({ id }) {
      const path = id.replaceAll('\\', '/');
      const name = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1];
      if (name) addPackage(name);
    },
    transformIndexHtml: {
      order: 'post',
      handler: html => {
        const text = [
          'Licences of the software and fonts in this page',
          ...[...packages].sort().map(describePackage),
          ...readFiles(FONTS, /OFL/),
        ].join(SEPARATOR);
        return html.replace('</html>', () => `${toComment(text)}\n</html>`);
      },
    },
  };
}

function describePackage(name: string): string {
  const { version, license } = readPackage(name);
  const texts = readFiles(join(MODULES, name), /^(licen[cs]e|copying)/i);
  const text = texts.join('\n\n') || 'No licence text in the package.';
  return `${name} ${version}, ${license}\n\n${text}`;
}

function readPackage(name: string) {
  return JSON.parse(readFileSync(join(MODULES, name, 'package.json'), 'utf8'));
}

function readFiles(folder: string, name: RegExp): string[] {
  return readdirSync(folder)
    .filter(file => name.test(file))
    .map(file => readFileSync(join(folder, file), 'utf8').trim());
}

function toComment(text: string): string {
  const escaped = text
    .replaceAll('-->', '- ->')
    .replaceAll('<!--', '<! --')
    .replaceAll('--!>', '- -!>');
  return `<!-- ${escaped}\n-->`;
}
