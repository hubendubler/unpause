/** A bike computer writes one message per second. The reader pauses the recording and repairs it. */

import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { MessageType } from '../../src/core/fit-file';
import { RecordField } from '../../src/core/samples';
import type { OpenRide } from '../../src/engine/engine';
import { clock, whole } from '../../src/ui/format';
import { isPaused as drawingsArePaused } from '../drawing/playback';
import { useDrawing } from '../drawing/use-drawing';
import { type Comparison, recordAt } from '../engine/comparison';
import { RecorderDrawing, ROW_COUNT } from './recorder-drawing';

interface Row {
  id: number;
  type: number;
  /** Seconds since the start of the example. */
  second: number;
  /** What a record contains. The distance is in metres and the speed in m/s. */
  speed: number;
  heartRate: number;
  distance: number;
  /** What an event says. */
  text?: string;
  /** What the repair has changed. */
  change?: 'type' | 'distance' | 'removed';
}

/** At the start, there are this many rows. After as many more, the finger pauses the recording. */
const ROWS_AT_START = 2;
/** After every press, it writes this many rows. Then it waits for the reader. */
const ROWS_PER_PRESS = 4;

let lastId = 0;

interface Props {
  comparison: Comparison;
  openRide: OpenRide;
}

export function Recorder({ comparison, openRide }: Props) {
  const rows = useSignal<Row[]>([]);
  const isPaused = useSignal(false);
  const isRepaired = useSignal(false);
  /** Rows that the computer still writes before it waits. */
  const due = useSignal(0);
  const progress = useRef({ second: 0, distance: 0 });

  /** The example takes its values from the forgotten part of the made-up ride. */
  const first = comparison.rideAt + 40;
  const measure = (second: number) => {
    const i = first + (second % 400);
    const { layout, bytes } = recordAt(comparison, comparison.before, i);
    const { offset } = layout.field(RecordField.heartRate)!;
    return { speed: comparison.speed[i], heartRate: bytes[offset] };
  };

  const addRow = (row: Omit<Row, 'id'>) => {
    rows.value = [...rows.value, { ...row, id: ++lastId }].slice(-ROW_COUNT);
  };

  const writeRecord = () => {
    const { second } = progress.current;
    const { speed, heartRate } = measure(second);
    if (!isPaused.value) progress.current.distance += speed;
    const { distance } = progress.current;
    const type = isPaused.value ? MessageType.pausedRecord : MessageType.record;
    addRow({ type, second, speed, heartRate, distance });
    progress.current.second++;
    due.value--;
  };

  const writeDueRecords = () => {
    while (due.value > 0) writeRecord();
  };

  const pauseOrResume = () => {
    isPaused.value = !isPaused.value;
    const text = isPaused.value ? 'recording paused' : 'recording resumed';
    const { second } = progress.current;
    addRow({ type: MessageType.event, second, speed: 0, heartRate: 0, distance: 0, text });
    due.value = ROWS_PER_PRESS;
    drawing.current?.press();
    if (drawingsArePaused.value) writeDueRecords();
  };

  const start = () => {
    rows.value = [];
    isPaused.value = false;
    isRepaired.value = false;
    progress.current = { second: 0, distance: comparison.before.distance[comparison.pauseAt] };
    for (let i = 0; i < ROWS_AT_START; i++) writeRecord();
    due.value = ROWS_AT_START;
    if (drawingsArePaused.value) pauseOrResume();
    else drawing.current?.pressAfter(ROWS_AT_START);
  };

  /** Does the same as the app: another type for the paused records, and a distance that goes on. */
  const repair = () => {
    let missing = 0;
    rows.value = rows.value.map((row): Row => {
      if (row.type === MessageType.event) return { ...row, change: 'removed' };
      if (row.type === MessageType.record) {
        return missing ? { ...row, distance: row.distance + missing, change: 'distance' } : row;
      }
      missing += row.speed;
      const distance = row.distance + missing;
      return { ...row, type: MessageType.record, distance, change: 'type' };
    });
    due.value = 0;
    isRepaired.value = true;
  };

  const [canvas, drawing] = useDrawing(element => {
    const recorder = new RecorderDrawing(element);
    recorder.onPress = pauseOrResume;
    recorder.onRowDue = () => {
      if (due.value > 0) writeRecord();
    };
    return recorder;
  });
  useEffect(() => {
    start();
    drawingsArePaused.subscribe(paused => {
      if (paused) writeDueRecords();
    });
  }, []);

  const lastRecord = rows.value.findLast(({ type }) => type !== MessageType.event);
  const hasPausedRecords = rows.value.some(({ type }) => type === MessageType.pausedRecord);
  useEffect(() => {
    drawing.current!.state = {
      canPress: !isRepaired.value,
      isPaused: isPaused.value && !isRepaired.value,
      isRepaired: isRepaired.value,
      isWriting: due.value > 0,
      speed: lastRecord?.speed ?? 0,
    };
    drawing.current!.repaint();
  });

  return (
    <>
      <div class="recorder">
        <canvas
          ref={canvas}
          class="drawing"
          role="img"
          aria-label="A bike computer with arms and legs writes rows on a sheet of paper. A finger presses its button to pause and resume the recording."
        />
        <div class="sheet">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th class="n">Time</th>
                <th class="n">Speed</th>
                <th class="n heart">Heart rate</th>
                <th class="n">Distance</th>
              </tr>
            </thead>
            <tbody>
              {rows.value.map(row => (
                <MessageRow
                  key={row.id}
                  row={row}
                  time={clock(openRide, comparison.startTime + first + row.second)}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p class="caption" aria-live="polite">
        {explain(isPaused.value, isRepaired.value, hasPausedRecords)}
      </p>
      <div class="actions">
        <button type="button" class="action" onClick={pauseOrResume} disabled={isRepaired.value}>
          {isPaused.value ? 'Resume the recording' : 'Pause the recording'}
        </button>
        <button
          type="button"
          class="action main"
          onClick={repair}
          disabled={isRepaired.value || !hasPausedRecords}
        >
          Repair the file
        </button>
        <button type="button" class="action" onClick={start}>
          Reset
        </button>
      </div>
    </>
  );
}

function explain(isPaused: boolean, isRepaired: boolean, hasPausedRecords: boolean): string {
  if (isRepaired) {
    return 'The measurements are the same as before. Only the type and the distance have changed, and the events are removed.';
  }
  if (isPaused) {
    return 'The recording is paused, but the rider is on the way. The device writes the same values with type 65280, and the distance stands still.';
  }
  if (hasPausedRecords) {
    return 'The device is recording again. The part in between is missing from the distance.';
  }
  return 'The device is recording. It writes one record every second.';
}

function MessageRow({ row, time }: { row: Row; time: string }) {
  const { type, text, change, speed, heartRate, distance } = row;
  if (text) {
    return (
      <tr class={`event ${change ?? ''}`}>
        <td>
          <code>{type}</code> event
        </td>
        <td class="n">{time}</td>
        <td colSpan={3}>{text}</td>
      </tr>
    );
  }
  const name = type === MessageType.record ? 'record' : 'unknown';
  return (
    <tr class={name}>
      <td class={change === 'type' ? 'changed' : ''}>
        <code>{type}</code> {name}
      </td>
      <td class="n">{time}</td>
      <td class="n">{(speed * 3.6).toFixed(1)} km/h</td>
      <td class="n heart">{heartRate}</td>
      <td class={`n ${change ? 'changed' : ''}`}>{whole(distance)} m</td>
    </tr>
  );
}
