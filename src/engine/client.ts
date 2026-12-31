/** The page's connection to the engine. */

import { FitError } from '../core/fit-file';
import type { Pause } from '../core/pauses';
import type { Repaired } from '../core/repair';
import { Engine, type OpenRide } from './engine';
import {
  type EngineRequest,
  type EngineResponse,
  type EngineResult,
  handleRequest,
} from './requests';
import EngineWorker from './worker?worker&inline';

/** If the worker is not ready after this time, the engine runs on the page. In milliseconds. */
const START_TIMEOUT = 4000;

interface Call {
  resolve(result: EngineResult): void;
  reject(error: Error): void;
}

class EngineClient {
  /** Calls that the worker has not answered yet. */
  private readonly calls = new Map<number, Call>();
  private lastId = 0;
  /** Null if the browser does not start the worker. */
  private worker: Promise<Worker | null> = this.startWorker();
  private readonly engineOnPage = new Engine();

  open(name: string, bytes: Uint8Array): Promise<OpenRide> {
    return this.call({ type: 'open', name, bytes }, [
      bytes.buffer as ArrayBuffer,
    ]) as Promise<OpenRide>;
  }

  openSample(): Promise<OpenRide> {
    return this.call({ type: 'openSample' }) as Promise<OpenRide>;
  }

  save(pauses: Pause[]): Promise<Repaired> {
    return this.call({ type: 'save', pauses }) as Promise<Repaired>;
  }

  private async call(request: EngineRequest, transfer: Transferable[] = []): Promise<EngineResult> {
    const worker = await this.worker;
    if (!worker) {
      await new Promise(resolve => setTimeout(resolve)); // lets the page paint first
      return handleRequest(this.engineOnPage, request);
    }
    return new Promise((resolve, reject) => {
      const id = ++this.lastId;
      this.calls.set(id, { resolve, reject });
      worker.postMessage({ id, request }, transfer);
    });
  }

  private startWorker(): Promise<Worker | null> {
    return new Promise(resolve => {
      let worker: Worker;
      try {
        worker = new EngineWorker();
      } catch {
        resolve(null);
        return;
      }

      const giveUp = () => {
        worker.terminate();
        this.worker = Promise.resolve(null);
        for (const call of this.calls.values()) call.reject(new Error('the worker has stopped'));
        this.calls.clear();
        resolve(null);
      };
      const timeout = setTimeout(giveUp, START_TIMEOUT);
      worker.onerror = () => {
        clearTimeout(timeout);
        giveUp();
      };
      worker.onmessage = ({ data }: MessageEvent<EngineResponse>) => {
        if (data.type === 'ready') {
          clearTimeout(timeout);
          resolve(worker);
        } else {
          this.finishCall(data);
        }
      };
    });
  }

  private finishCall(response: Exclude<EngineResponse, { type: 'ready' }>) {
    const call = this.calls.get(response.id);
    this.calls.delete(response.id);
    if (response.type === 'result') {
      call?.resolve(response.result);
    } else {
      const { problem, message } = response;
      call?.reject(problem ? new FitError(problem, message) : new Error(message));
    }
  }
}

export const engine = new EngineClient();
