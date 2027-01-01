/** Derived values. A bell rings when its value is calculated or shown again. */

import { type ReadonlySignal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { OpenRide } from '../../src/engine/engine';
import { commit, nudge } from '../../src/ui/edit';
import { distance } from '../../src/ui/format';
import { changed, marks, pauses, pausesAsRecorded, totals } from '../../src/ui/store';
import { useDrawing } from '../drawing/use-drawing';
import { forgottenPart } from '../engine/forgotten-part';
import { BellsDrawing } from './bells-drawing';

export function Bells({ openRide }: { openRide: OpenRide }) {
  /** Whether the last edit has led to another value of `changed`. Null before the first edit. */
  const hasNewValue = useSignal<boolean | null>(null);
  const [canvas, drawing] = useDrawing(element => new BellsDrawing(element));

  useEffect(() => {
    const bells = drawing.current!;
    onChange(totals, () => {
      bells.ring('totals');
      bells.ring('distance and times');
    });
    onChange(marks, () => {
      bells.ring('marks');
      bells.ring('map');
    });
    let lastChanged = changed.value;
    onChange(pauses, () => {
      bells.pull();
      // This value depends on the pauses, so it is always calculated again. But often it stays true.
      bells.ring('changed');
      hasNewValue.value = changed.value !== lastChanged;
      if (hasNewValue.value) bells.ring('Save button');
      lastChanged = changed.value;
    });
  }, []);

  const { source } = forgottenPart(openRide.ride);
  const pause = pauses.value.find(item => item.source === source);
  const isChanged = changed.value;
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="A rope with the name pauses. Wires lead from it to three bells called totals, marks and changed, and from there to three more bells for the parts of the page."
      />
      <dl class="readout">
        <div>
          <dt>
            <code>totals</code>
          </dt>
          <dd>{totals.value && `${distance(totals.value.distance)} km`}</dd>
        </div>
        <div>
          <dt>
            <code>marks</code>
          </dt>
          <dd>{marks.value.length} on the map</dd>
        </div>
        <div>
          <dt>
            <code>changed</code>
          </dt>
          <dd>{String(isChanged)}</dd>
        </div>
      </dl>
      <p class="caption" aria-live="polite">
        {hasNewValue.value === null &&
          'Change the pause and see which values are calculated again.'}
        {hasNewValue.value === false && (
          <>
            All three values were calculated again. But <code>changed</code> is still{' '}
            {String(isChanged)}, so the bell for the Save button stays quiet.
          </>
        )}
        {hasNewValue.value === true && (
          <>
            This time <code>changed</code> has become {String(isChanged)}, so the Save button is
            updated as well.
          </>
        )}
      </p>
      <div class="actions">
        <button
          type="button"
          class="action main"
          disabled={!pause}
          onClick={() => pause && nudge(pause.id, 'end', pause.end + 10)}
        >
          Move the end by 10 seconds
        </button>
        <button
          type="button"
          class="action"
          disabled={!isChanged}
          onClick={() => commit(pausesAsRecorded(openRide))}
        >
          Back to the original
        </button>
      </div>
    </>
  );
}

/** Calls the function with every change, but not with the current value. */
function onChange<T>(signal: ReadonlySignal<T>, run: () => void) {
  let isFirst = true;
  signal.subscribe(() => {
    if (!isFirst) run();
    isFirst = false;
  });
}
