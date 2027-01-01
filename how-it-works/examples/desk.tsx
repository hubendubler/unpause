/** Saves the made-up ride and counts what the writer does with its messages. */

import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { Pause } from '../../src/core/pauses';
import type { OpenRide } from '../../src/engine/engine';
import { whole } from '../../src/ui/format';
import { useDrawing } from '../drawing/use-drawing';
import type { Connection } from '../engine/connection';
import type { SaveReport } from '../engine/example-engine';
import { forgottenPart } from '../engine/forgotten-part';
import { DeskDrawing, type Kind } from './desk-drawing';

const ROWS: [kind: Kind, text: string][] = [
  ['unchanged', 'Copied unchanged'],
  ['retyped', 'New type, counters corrected'],
  ['adjusted', 'Only counters corrected'],
  ['replaced', 'Totals replaced'],
  ['removed', 'Events removed'],
  ['inserted', 'Events inserted'],
];

/** The app also waits for this long after an edit before it creates the file. In milliseconds. */
const DELAY = 700;

interface Props {
  engine: Connection;
  openRide: OpenRide;
}

export function Desk({ engine, openRide }: Props) {
  const { source, pause: recorded, rideStart } = forgottenPart(openRide.ride);
  const end = useSignal(rideStart);
  const report = useSignal<SaveReport | null>(null);
  const currentKind = useSignal<Kind>('retyped');
  const [canvas] = useDrawing(element => {
    const desk = new DeskDrawing(element);
    desk.onArrive = kind => {
      currentKind.value = kind;
    };
    return desk;
  });

  const save = async () => {
    const pauseEnd = end.value;
    const pauses = openRide.ride.recorded.map((pause, i): Pause => {
      const isChanged = i === source && pauseEnd !== pause.end;
      return isChanged ? { ...pause, end: pauseEnd, endManual: true } : pause;
    });
    const result = await engine.call('save', pauses);
    // The reader may have moved the slider in the meantime.
    if (pauseEnd === end.value) report.value = result;
  };
  const timer = useRef(0);
  const change = (pauseEnd: number) => {
    end.value = pauseEnd;
    report.value = null;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(save, DELAY);
  };
  useEffect(() => void save(), []);

  const length = formatMinutes(end.value - recorded.start);
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing"
        role="img"
        aria-label="Sheets of paper lie on a conveyor belt, one for each message of the file. Most of them pass the desk unchanged. A person with glasses gives others a new label, throws one away and adds a new one."
      />
      <label class="slider">
        <span>
          Length of the pause: <b>{length}</b>
        </span>
        <input
          type="range"
          min={rideStart}
          max={recorded.end}
          value={end.value}
          aria-valuetext={length}
          onInput={event => change(Number(event.currentTarget.value))}
        />
      </label>
      <table class="results-table desk">
        <thead>
          <tr>
            <th>What happens</th>
            <th class="n">Messages</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([kind, text]) => (
            <tr key={kind} class={currentKind.value === kind ? 'now' : ''}>
              <td>{text}</td>
              <td class="n">{report.value ? whole(report.value.counts[kind]) : '…'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="caption" role="status">
        {describe(report.value)}
      </p>
    </>
  );
}

function describe(report: SaveReport | null): string {
  if (!report) return 'The file is created 0.7 seconds after the last change.';
  const { size, duration, counts } = report;
  const isOriginal = ROWS.every(([kind]) => kind === 'unchanged' || counts[kind] === 0);
  if (isOriginal) return 'Nothing has to be changed. The new file is identical to the original.';
  const milliseconds = Math.max(1, Math.round(duration));
  return `The new file has ${whole(size)} bytes. Creating and checking it took ${milliseconds} ms.`;
}

const formatMinutes = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
