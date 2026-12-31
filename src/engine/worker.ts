/** Runs the engine in a web worker, so that long calculations do not block the page. */

import { FitError } from '../core/fit-file';
import { Engine } from './engine';
import { type EngineRequest, type EngineResponse, handleRequest } from './requests';

const engine = new Engine();

self.onmessage = (event: MessageEvent<{ id: number; request: EngineRequest }>) => {
  const { id, request } = event.data;
  try {
    const result = handleRequest(engine, request);
    respond({ type: 'result', id, result }, findBuffers(result));
  } catch (error) {
    const problem = error instanceof FitError ? error.problem : null;
    const message = error instanceof Error ? error.message : String(error);
    respond({ type: 'error', id, problem, message });
  }
};

/** The buffers in `transfer` are moved to the page instead of being copied. */
function respond(response: EngineResponse, transfer: ArrayBuffer[] = []) {
  postMessage(response, { transfer });
}

/** Finds the buffers of all typed arrays in an object. */
function findBuffers(value: unknown): ArrayBuffer[] {
  if (ArrayBuffer.isView(value)) return [value.buffer as ArrayBuffer];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(child => findBuffers(child));
}

respond({ type: 'ready' });
