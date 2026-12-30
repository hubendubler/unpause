import { FitError, type FitProblem } from '../core/codec';
import type { Pause } from '../core/pauses';
import type { Repaired } from '../core/repair';
import { Engine, type OpenRide } from './engine';
import type { Request, Response } from './worker';
import EngineWorker from './worker?worker&inline';

type Call = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

/** Talks to the engine in a worker. Falls back to the page itself if the worker cannot start. */
class Client {
  private worker: Worker | null = null;
  private local: Engine | null = null;
  private next = 1;
  private waiting = new Map<number, { resolve(v: unknown): void; reject(e: unknown): void }>();
  private readonly ready: Promise<void>;

  constructor() {
    this.ready = new Promise(resolve => {
      const giveUp = () => { this.worker?.terminate(); this.worker = null; this.local = new Engine(); resolve(); };
      const timer = setTimeout(giveUp, 4000);
      try {
        this.worker = new EngineWorker();
        this.worker.onerror = () => { clearTimeout(timer); if (!this.local) giveUp(); };
        this.worker.onmessage = (e: MessageEvent<Response>) => {
          const r = e.data;
          if (r.id === 0) { clearTimeout(timer); resolve(); return; }
          const w = this.waiting.get(r.id);
          this.waiting.delete(r.id);
          if (r.ok) w?.resolve(r.value);
          else w?.reject(r.problem === 'unknown' ? new Error(r.detail) : new FitError(r.problem as FitProblem, r.detail));
        };
      } catch { clearTimeout(timer); giveUp(); }
    });
  }

  private async call<T>(q: Call, transfer: Transferable[] = []): Promise<T> {
    await this.ready;
    if (this.local) {
      await new Promise(r => setTimeout(r)); // let the page paint first
      return (q.do === 'open' ? this.local.open(q.name, q.bytes) : q.do === 'sample' ? this.local.sample() : this.local.save(q.pauses)) as T;
    }
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker!.postMessage({ ...q, id }, transfer);
    });
  }

  open(name: string, bytes: Uint8Array): Promise<OpenRide> { return this.call({ do: 'open', name, bytes }, [bytes.buffer as ArrayBuffer]); }
  sample(): Promise<OpenRide> { return this.call({ do: 'sample' }); }
  save(pauses: Pause[]): Promise<Repaired> { return this.call({ do: 'save', pauses }); }
}

export const engine = new Client();
