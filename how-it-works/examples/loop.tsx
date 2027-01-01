/** The render loop in slow motion. */

import { useSignal } from '@preact/signals';
import { useDrawing } from '../drawing/use-drawing';
import { LoopDrawing, type PartName } from './loop-drawing';

export function Loop() {
  const calls = useSignal(0);
  const frames = useSignal(0);
  const paintings = useSignal(0);
  const outdated = useSignal<PartName[]>([]);
  const secondsToFrame = useSignal<number | null>(null);
  const message = useSignal(
    'Nobody is waiting, so no bus comes. Press a button, and press it again before the bus arrives.',
  );

  const [canvas, drawing] = useDrawing(element => {
    const loop = new LoopDrawing(element);
    loop.onChange = () => {
      outdated.value = loop.outdated;
      secondsToFrame.value = loop.secondsToFrame;
    };
    loop.onFrame = count => {
      frames.value++;
      const parts = count === 1 ? 'One part is' : `${count} parts are`;
      message.value = `The frame is here. ${parts} painted, each of them once. After that, no frame is requested until something changes again.`;
    };
    loop.onPaint = count => {
      paintings.value += count;
    };
    return loop;
  });

  const invalidate = (...names: PartName[]) => {
    const loop = drawing.current!;
    message.value = explain(names, loop.outdated, loop.isFrameRequested);
    for (const name of names) loop.invalidate(name);
    calls.value += names.length;
  };
  const movePause = () => {
    const { state } = drawing.current!;
    state.pause = state.pause > 0.66 ? 0.06 : state.pause + 0.09;
    invalidate('timeline', 'overview', 'map');
  };
  const moveMap = () => {
    drawing.current!.state.map++;
    invalidate('map');
  };

  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="A bus stop. Painters who carry the names timeline, overview and map wait for the bus. It takes them to a billboard, where they paint the new pictures."
      />
      <dl class="readout">
        <div>
          <dt>
            <code>outdated</code>
          </dt>
          <dd>{outdated.value.join(', ') || 'empty'}</dd>
        </div>
        <div>
          <dt>Next frame</dt>
          <dd>
            {secondsToFrame.value === null
              ? 'not requested'
              : `in ${secondsToFrame.value.toFixed(1)} s`}
          </dd>
        </div>
        <div>
          <dt>
            Calls of <code>invalidate</code>
          </dt>
          <dd>{calls.value}</dd>
        </div>
        <div>
          <dt>Frames</dt>
          <dd>{frames.value}</dd>
        </div>
        <div>
          <dt>Paintings</dt>
          <dd>{paintings.value}</dd>
        </div>
      </dl>
      <p class="caption" aria-live="polite">
        {message.value}
      </p>
      <div class="actions">
        <button type="button" class="action main" onClick={movePause}>
          Move the pause
        </button>
        <button type="button" class="action" onClick={moveMap}>
          Move the map
        </button>
      </div>
    </>
  );
}

/** What happens if `invalidate` is called for these parts. */
function explain(names: PartName[], outdated: PartName[], isFrameRequested: boolean): string {
  const isOnlyMap = names.length === 1;
  if (!isFrameRequested) {
    return `${isOnlyMap ? 'The map goes' : 'All three parts go'} to the stop, and the first one requests a frame.`;
  }
  if (names.every(name => outdated.includes(name))) {
    return `${isOnlyMap ? 'The map is' : 'They are'} waiting already, so nothing else happens. The bus takes the latest state along.`;
  }
  return 'The parts that were not waiting yet join the others. A second frame is not requested.';
}
