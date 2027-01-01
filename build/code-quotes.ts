/**
 * Fills in the passages of the code that the page "How Unpause works" quotes. They are read from the
 * current files, so they cannot be out of date. If a passage doesn't exist any more, the build fails.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { type Passage, type Quote, quotes } from '../how-it-works/quotes.ts';

const ROOT = join(import.meta.dirname, '..');
const REPOSITORY = 'https://github.com/hubendubler/unpause';
/** The line numbers in the links belong to this version. GitHub sets the variable. */
const COMMIT = process.env.GITHUB_SHA ?? 'main';

const KEYWORDS =
  'abstract as async await break case catch class const constructor continue default else export ' +
  'extends false finally for function if implements import in instanceof interface let new null of ' +
  'override private protected readonly return static super switch this throw true try type typeof ' +
  'undefined void while';
const TOKENS = new RegExp(
  [
    String.raw`(?<comment>/\*.*?\*/|//.*|^\s*/?\*.*)`,
    String.raw`(?<text>'[^']*'|\`[^\`]*\`)`,
    String.raw`(?<keyword>\b(?:${KEYWORDS.replaceAll(' ', '|')})\b)`,
  ].join('|'),
  'g',
);

export function codeQuotes(): Plugin {
  return {
    name: 'code-quotes',
    transformIndexHtml: {
      order: 'pre',
      handler: html =>
        html
          .replace(/<!-- code: ([\w-]+) -->/g, (_, name: string) => {
            if (!quotes[name]) throw new Error(`There is no quote with the name ${name}`);
            return renderQuote(quotes[name]);
          })
          .replace(/<!-- lines: ([\w/-]+) -->/g, (_, folder: string) =>
            countLines(join(ROOT, folder)).toLocaleString('en'),
          ),
    },
  };
}

function renderQuote({ file, passages }: Quote): string {
  const lines = readFileSync(join(ROOT, file), 'utf8').split('\n');
  const ranges = findPassages(lines, passages, file);
  const quoted = ranges.flatMap(([first, last], i) => [
    ...(i ? gap(lines, ranges[i - 1][1], first) : []),
    ...lines.slice(first, last + 1),
  ]);
  const indent = Math.min(...quoted.filter(line => line.trim()).map(indentOf));
  const code = quoted.map(line => highlight(line.slice(indent))).join('\n');
  const position = `#L${ranges[0][0] + 1}-L${ranges.at(-1)![1] + 1}`;
  return [
    '<figure class="code">',
    `<figcaption><a href="${REPOSITORY}/blob/${COMMIT}/${file}${position}">${file}</a></figcaption>`,
    `<pre tabindex="0"><code>${code}</code></pre>`,
    '</figure>',
  ].join('');
}

type Range = [first: number, last: number];

/** Finds the passages one after the other, each one below the one before. */
function findPassages(lines: string[], passages: Passage[], file: string): Range[] {
  let next = 0;
  const find = (text: string) => {
    // A line with nothing but brackets has to be the same. Of other lines, a part is enough.
    const isBracket = /^[\s)}\];]+$/.test(text);
    const i = lines.findIndex(
      (line, i) => i >= next && (isBracket ? line === text : line.includes(text)),
    );
    if (i < 0) throw new Error(`${file} doesn't contain this line any more: ${text}`);
    next = i;
    return i;
  };
  return passages.map((passage): Range => {
    const [from, to] = typeof passage === 'string' ? [passage, passage] : passage;
    const first = find(from);
    const last = find(to);
    next = last + 1;
    return [first, last];
  });
}

/** What stands for the lines between two passages. */
function gap(lines: string[], last: number, next: number): string[] {
  const skipped = lines.slice(last + 1, next);
  if (skipped.every(line => !line.trim())) return skipped.length ? [''] : [];
  const isEndOfBlock = lines[next].trim() === '}';
  const indent = indentOf(lines[next]) + (isEndOfBlock ? 2 : 0);
  return indent ? [`${' '.repeat(indent)}…`] : ['', '…', ''];
}

const indentOf = (line: string) => line.length - line.trimStart().length;

function highlight(line: string): string {
  let html = '';
  let end = 0;
  for (const match of line.matchAll(TOKENS)) {
    const [kind] = Object.entries(match.groups!).find(([, token]) => token !== undefined)!;
    html += escape(line.slice(end, match.index));
    html += `<span class="${kind}">${escape(match[0])}</span>`;
    end = match.index + match[0].length;
  }
  html += escape(line.slice(end));
  return line.trim() === '…' ? `<span class="comment">${html}</span>` : html;
}

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Counts the lines of all TypeScript files in a folder. */
function countLines(folder: string): number {
  return readdirSync(folder)
    .map(name => join(folder, name))
    .map(path => {
      if (statSync(path).isDirectory()) return countLines(path);
      return /\.tsx?$/.test(path) ? readFileSync(path, 'utf8').split('\n').length - 1 : 0;
    })
    .reduce((sum, lines) => sum + lines, 0);
}
