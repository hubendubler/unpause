import type { Plugin } from 'vite';

/**
 * Adds a Content Security Policy to a page. The browser enforces it, so a ride cannot be sent
 * anywhere. `connections` are the only outside addresses that the page can load something from.
 */
export function policy(connections: string[] = []): Plugin {
  const content = [
    "default-src 'none'",
    "script-src 'unsafe-inline' blob:",
    'worker-src blob:',
    "style-src 'unsafe-inline'",
    'font-src data:',
    'img-src data: blob:',
    ...(connections.length ? [`connect-src ${connections.join(' ')}`] : []),
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');

  return {
    name: 'policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content },
        injectTo: 'head-prepend',
      },
    ],
  };
}
