/** The same work in the worker and on the page. On the page, the whole drawing stands still. */

import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { SAMPLE_RIDE } from '../../src/engine/engine';
import { useDrawing } from '../drawing/use-drawing';
import type { Connection } from '../engine/connection';
import { ExampleEngine } from '../engine/example-engine';
import { KitchenDrawing } from './kitchen-drawing';

/** For how long the ride is opened again and again, in milliseconds. */
const WORK = 1500;

interface Result {
  /** How often the ride was opened. */
  count: number;
  /** In milliseconds. */
  longestWait: number;
}

export function Kitchen({ engine }: { engine: Connection }) {
  const isBusy = useSignal(false);
  const worker = useSignal<Result | null>(null);
  const page = useSignal<Result | null>(null);
  const [canvas, drawing] = useDrawing(element => new KitchenDrawing(element));

  const openInWorker = async () => {
    const scene = drawing.current!;
    const { cook, waiter } = scene;
    isBusy.value = true;
    scene.startWork();
    scene.dish = null;
    scene.cooking = 'worker';
    // The waiter goes on with his work in the meantime.
    const walk = waiter.walkTo(1).then(() => waiter.walkTo(0));
    const count = await engine.call('keepOpening', WORK);
    worker.value = { count, longestWait: scene.longestWait };
    scene.cooking = null;
    scene.dish = 'cook';
    await cook.walkTo(1);
    scene.dish = 'hatch';
    void cook.walkTo(0);
    await walk;
    await serve();
  };

  const openOnPage = async () => {
    const scene = drawing.current!;
    isBusy.value = true;
    scene.startWork();
    scene.dish = null;
    await scene.waiter.walkTo(scene.placeAtTrolley);
    scene.cooking = 'page';
    await nextFrames(24);
    const engineOnPage = new ExampleEngine();
    engineOnPage.open(SAMPLE_RIDE);
    const count = engineOnPage.keepOpening(WORK);
    await nextFrames(24);
    page.value = { count, longestWait: scene.longestWait };
    scene.cooking = null;
    await serve();
  };

  const serve = async () => {
    const scene = drawing.current!;
    scene.dish = 'waiter';
    await scene.waiter.walkTo(1);
    scene.dish = 'table';
    scene.finishWork();
    isBusy.value = false;
  };

  useEffect(() => {
    if (engine.usesWorker) drawing.current!.onFirstView = openInWorker;
  }, []);

  /** The button for the next step is yellow. */
  const isPageNext = worker.value !== null && page.value === null;
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="A café. The cook is called worker and stands in the kitchen, the waiter is called page and walks to the guests. They pass the plates through a hatch in the wall. The waiter also has a trolley with a small stove."
      />
      <div class="actions">
        {engine.usesWorker && (
          <button
            type="button"
            class={`action ${isPageNext ? '' : 'main'}`}
            disabled={isBusy.value}
            onClick={openInWorker}
          >
            Open the ride in the worker
          </button>
        )}
        <button
          type="button"
          class={`action ${isPageNext ? 'main' : ''}`}
          disabled={isBusy.value}
          onClick={openOnPage}
        >
          Open it on the page
        </button>
      </div>
      <table class="results-table">
        <thead>
          <tr>
            <td />
            <th class="n">Rides opened</th>
            <th class="n">Longest wait for a frame</th>
          </tr>
        </thead>
        <tbody>
          <ResultRow title="Worker" result={worker.value} />
          <ResultRow title="Page" result={page.value} />
        </tbody>
      </table>
      <p class="note">
        {engine.usesWorker
          ? 'Opening the short ride only takes a few milliseconds. In both cases it is therefore opened again and again for 1.5 seconds.'
          : 'This browser does not allow a worker on this page, so the ride can only be opened on the page.'}
      </p>
    </>
  );
}

function ResultRow({ title, result }: { title: string; result: Result | null }) {
  return (
    <tr>
      <th scope="row">{title}</th>
      <td class="n">{result ? result.count : '–'}</td>
      <td class="n">{result ? formatWait(result.longestWait) : '–'}</td>
    </tr>
  );
}

function formatWait(milliseconds: number): string {
  if (milliseconds < 100) return `${Math.round(milliseconds)} ms`;
  return `${(milliseconds / 1000).toFixed(1)} s`;
}

async function nextFrames(count: number) {
  for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
}
