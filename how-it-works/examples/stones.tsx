/** Prefix sums as kilometre stones. The distance between two of them is a single subtraction. */

import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { prefixSums, sumBetween } from '../../src/engine/prefix-sums';
import type { Range } from '../../src/ui/store';
import { useDrawing } from '../drawing/use-drawing';
import { StonesDrawing } from './stones-drawing';

/** Metres in every second. */
const METRES = [5, 6, 4, 0, 3, 7, 8, 6, 7];
const SUMS = prefixSums(METRES.length, i => METRES[i]);

export function Stones() {
  const range = useSignal<Range>({ from: 2, to: 5 });
  const [canvas, drawing] = useDrawing(element => {
    const stones = new StonesDrawing(element, SUMS, METRES);
    stones.onMove = next => {
      range.value = next;
    };
    return stones;
  });
  useEffect(() => {
    drawing.current!.range = range.value;
    drawing.current!.repaint();
  }, [range.value]);

  const { from, to } = range.value;
  const distance = sumBetween(SUMS, from, to);
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing stones"
        role="img"
        aria-label="A road with kilometre stones. Every stone shows the distance from the start. Two flags mark the beginning and the end of a part."
      />
      <div class="pair">
        <label class="slider">
          <span>From second {from}</span>
          <input
            type="range"
            min={0}
            max={METRES.length - 1}
            value={from}
            onInput={({ currentTarget }) => {
              range.value = { from: Math.min(Number(currentTarget.value), to - 1), to };
            }}
          />
        </label>
        <label class="slider">
          <span>To second {to}</span>
          <input
            type="range"
            min={1}
            max={METRES.length}
            value={to}
            onInput={({ currentTarget }) => {
              range.value = { from, to: Math.max(Number(currentTarget.value), from + 1) };
            }}
          />
        </label>
      </div>
      <dl class="readout">
        <div>
          <dt>Adding up</dt>
          <dd>
            {METRES.slice(from, to).join(' + ')} = {distance} m
          </dd>
        </div>
        <div>
          <dt>With prefix sums</dt>
          <dd>
            {SUMS[to]} − {SUMS[from]} = {distance} m
          </dd>
        </div>
      </dl>
    </>
  );
}
