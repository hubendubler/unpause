// Turns the page built for claude.ai into the form that is published there: a fragment without <html>, <head> and <body>.
import { readFileSync, writeFileSync } from 'node:fs';

const page = readFileSync('dist/claude/index.html', 'utf8');
const between = (open, close) => { const a = page.indexOf(open), b = page.indexOf(close, a); if (a < 0 || b < 0) throw new Error(`no ${open} in dist/claude/index.html`); return page.slice(a, b + close.length); };
const style = between('<style', '</style>').replace(/^<style[^>]*>/, '<style>'), script = between('<script', '</script>').replace(' crossorigin', '');

writeFileSync('dist/claude/page.html', `<title>Unpause your ride</title>
<meta name="claude:search" content="Repairs Wahoo ELEMNT bike rides (.fit files) in which the rider forgot to press resume or pause. Finds the riding recorded during a pause, moves the ends of the pause, adds missing pauses and saves a corrected file. Everything runs in the browser and no file is uploaded.">
<meta name="claude:viewport-fit-sides" content="cover">
${style}
<div id="app"></div>
${script}
${between('<!-- Licences', '-->')}
`);
console.log('dist/claude/page.html', Math.round(readFileSync('dist/claude/page.html').length / 1000), 'kB');
