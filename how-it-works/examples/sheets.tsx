/** Undo with lists that are never modified. Every list is a sheet of paper. */

import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { noise } from '../drawing/noise';
import { useDrawing } from '../drawing/use-drawing';
import { type Sheet, SheetsDrawing } from './sheets-drawing';

export function Sheets() {
  /** All lists that are kept, in the order in which they were made. */
  const sheets = useSignal<readonly Sheet[]>([1, 2, 3, 4, 5].map(createSheet));
  /** Index of the current list. */
  const current = useSignal(4);
  const lastId = useRef(5);
  const [canvas, drawing] = useDrawing(element => new SheetsDrawing(element));
  useEffect(() => {
    drawing.current!.show(sheets.value, current.value);
  }, [sheets.value, current.value]);

  const change = () => {
    const kept = sheets.value.slice(0, current.value + 1);
    sheets.value = [...kept, createSheet(++lastId.current)];
    current.value++;
  };
  const old = current.value;
  const undone = sheets.value.length - 1 - current.value;
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="Three piles of paper: old lists on the left, the current list in the middle, and undone lists on the right. A cat sleeps on the left pile."
      />
      <p class="caption" aria-live="polite">
        List {sheets.value[current.value].id} is the current one. {old} old{' '}
        {old === 1 ? 'list is' : 'lists are'} kept for undo, and {undone} for redo.
      </p>
      <div class="actions">
        <button type="button" class="action main" onClick={change}>
          Change the pause
        </button>
        <button type="button" class="action" disabled={!old} onClick={() => current.value--}>
          Undo
        </button>
        <button type="button" class="action" disabled={!undone} onClick={() => current.value++}>
          Redo
        </button>
      </div>
    </>
  );
}

/** A list with a pause somewhere. */
function createSheet(id: number): Sheet {
  const from = 0.25 + 0.17 * noise(41, id * 1.9);
  return { id, from, to: from + 0.31 + 0.15 * noise(43, id * 2.3) };
}
