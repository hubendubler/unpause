import { FitError } from '../core/codec';
import type { Pause } from '../core/pauses';
import { Engine } from './engine';

export type Request =
  | { id: number; do: 'open'; name: string; bytes: Uint8Array }
  | { id: number; do: 'sample' }
  | { id: number; do: 'save'; pauses: Pause[] };
export type Response = { id: number; ok: true; value: unknown } | { id: number; ok: false; problem: string; detail: string };

const engine = new Engine();

/** All typed arrays in a value. They are handed over instead of copied, which takes no time at all. */
function buffersOf(value: unknown, found = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) found.add(value.buffer as ArrayBuffer);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) buffersOf(v, found);
  return found;
}

self.onmessage = (e: MessageEvent<Request>) => {
  const q = e.data;
  try {
    const value = q.do === 'open' ? engine.open(q.name, q.bytes) : q.do === 'sample' ? engine.sample() : engine.save(q.pauses);
    postMessage({ id: q.id, ok: true, value } satisfies Response, { transfer: [...buffersOf(value)] });
  } catch (error) {
    const problem = error instanceof FitError ? error.problem : 'unknown';
    postMessage({ id: q.id, ok: false, problem, detail: String((error as Error)?.message ?? error) } satisfies Response);
  }
};
postMessage({ id: 0, ok: true, value: 'ready' } satisfies Response);
