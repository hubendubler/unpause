/** What the page can ask the engine to do. */

import type { FitProblem } from '../core/fit-file';
import type { Pause } from '../core/pauses';
import type { Repaired } from '../core/repair';
import type { Engine, OpenRide } from './engine';

export type EngineRequest =
  | { type: 'open'; name: string; bytes: Uint8Array }
  | { type: 'openSample' }
  | { type: 'save'; pauses: Pause[] };

export type EngineResult = OpenRide | Repaired;

export type EngineResponse =
  | { type: 'ready' }
  | { type: 'result'; id: number; result: EngineResult }
  | { type: 'error'; id: number; problem: FitProblem | null; message: string };

export function handleRequest(engine: Engine, request: EngineRequest): EngineResult {
  switch (request.type) {
    case 'open':
      return engine.open(request.name, request.bytes);
    case 'openSample':
      return engine.openSample();
    case 'save':
      return engine.save(request.pauses);
  }
}
