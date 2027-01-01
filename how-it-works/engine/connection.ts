/** Runs an example engine in a web worker, or on the page if the browser doesn't allow a worker. */

import { answer, type Input, type Method, type Output } from './calls';
import { ExampleEngine } from './example-engine';
import ExampleWorker from './worker?worker&inline';

export interface Connection {
  readonly usesWorker: boolean;
  /** Calls a method of the engine. */
  call<Name extends Method>(name: Name, ...input: Input<Name>): Promise<Output<Name>>;
  close(): void;
}

/** If the worker is not ready after this time, the engine runs on the page. In milliseconds. */
const START_TIMEOUT = 4000;

export async function connect(): Promise<Connection> {
  const worker = await startWorker();
  return worker ? connectTo(worker) : runOnPage();
}

function connectTo(worker: Worker): Connection {
  /** The calls that have no answer yet. The worker answers them in the same order. */
  const waiting: ((output: never) => void)[] = [];
  worker.onmessage = ({ data }) => waiting.shift()!(data as never);
  return {
    usesWorker: true,
    call(name, ...input) {
      worker.postMessage({ name, input });
      return new Promise(resolve => waiting.push(resolve));
    },
    close: () => worker.terminate(),
  };
}

function runOnPage(): Connection {
  const engine = new ExampleEngine();
  return {
    usesWorker: false,
    async call(name, ...input) {
      await new Promise(resolve => setTimeout(resolve, 50)); // lets the page paint first
      return answer(engine, { name, input });
    },
    close() {},
  };
}

/** Returns null if the browser does not start the worker. */
function startWorker(): Promise<Worker | null> {
  return new Promise(resolve => {
    setTimeout(() => resolve(null), START_TIMEOUT);
    try {
      const worker = new ExampleWorker();
      worker.onerror = () => resolve(null);
      // Its first message says that it is ready.
      worker.onmessage = () => resolve(worker);
    } catch {
      resolve(null);
    }
  });
}
