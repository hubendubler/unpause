/** One record of the forgotten part, byte by byte, in the original and in the repaired file. */

import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { type Definition, type Field, MessageType, TIMESTAMP } from '../../src/core/fit-file';
import { numberType } from '../../src/core/number-types';
import { type ClimbingFields, RecordField } from '../../src/core/samples';
import type { OpenRide } from '../../src/engine/engine';
import { clock, whole } from '../../src/ui/format';
import { useDrawing } from '../drawing/use-drawing';
import { type Comparison, recordAt } from '../engine/comparison';
import { decimal, toHex } from '../format';
import { BytesDrawing } from './bytes-drawing';

interface FieldText {
  name: string;
  /** The field number, or the name of a field that Wahoo has added. */
  field: number | keyof ClimbingFields;
  format(value: number, openRide: OpenRide): string;
}

/** The fields in the order in which they are stored. */
const FIELDS: FieldText[] = [
  { name: 'Time', field: TIMESTAMP, format: (value, openRide) => clock(openRide, value) },
  { name: 'Latitude', field: RecordField.latitude, format: degrees },
  { name: 'Longitude', field: RecordField.longitude, format: degrees },
  { name: 'GPS accuracy', field: 31, format: value => `${value} m` },
  {
    name: 'Altitude',
    field: RecordField.altitude,
    format: value => `${decimal(value / 5 - 500, 1)} m`,
  },
  { name: 'Slope', field: RecordField.grade, format: value => `${decimal(value / 100, 1)} %` },
  {
    name: 'Distance',
    field: RecordField.distance,
    format: value => `${decimal(value / 100, 1)} m`,
  },
  { name: 'Heart rate', field: RecordField.heartRate, format: value => `${value} bpm` },
  { name: 'Calories', field: RecordField.calories, format: value => `${value} kcal` },
  { name: 'Cadence', field: RecordField.cadence, format: value => `${value} rpm` },
  { name: 'Speed', field: RecordField.speed, format: value => `${decimal(value / 1000, 2)} m/s` },
  { name: 'Power', field: RecordField.power, format: value => `${value} W` },
  { name: 'Temperature', field: RecordField.temperature, format: value => `${value} °C` },
  { name: 'Climbed', field: 'ascent', format: value => `${value} m` },
  { name: 'Descended', field: 'descent', format: value => `${value} m` },
];

function degrees(semicircles: number): string {
  return `${decimal((semicircles * 180) / 2 ** 31, 5)}°`;
}

interface Props {
  comparison: Comparison;
  openRide: OpenRide;
}

export function Bytes({ comparison, openRide }: Props) {
  const { before, after, count, rideAt, resumeAt, climbingFields } = comparison;
  const index = useSignal(rideAt + 260);
  const i = index.value;
  const [canvas, drawing] = useDrawing(element => {
    const bytes = new BytesDrawing(element, comparison);
    bytes.onChoose = chosen => {
      index.value = chosen;
    };
    return bytes;
  });
  useEffect(() => {
    drawing.current!.index = i;
    drawing.current!.repaint();
  }, [i]);

  const { layout, bytes: original } = recordAt(comparison, before, i);
  const { bytes: repaired } = recordAt(comparison, after, i);
  const readField = (message: Uint8Array, { field, format }: FieldText): Value => {
    const { offset, size, typeCode } = findField(layout, climbingFields, field);
    const view = new DataView(message.buffer, message.byteOffset);
    const value = numberType(typeCode)!.read(view, offset, layout.littleEndian);
    return { bytes: message.subarray(offset, offset + size), text: format(value, openRide) };
  };
  const time = clock(openRide, comparison.startTime + i);
  const isRestored = i >= rideAt && i < resumeAt;
  return (
    <>
      <canvas
        ref={canvas}
        class="drawing messages-in-rows"
        role="img"
        aria-label="The messages of the ride in two rows. In the original file, all messages of the pause have the type 65280. In the repaired file, only the messages of the break at the café still have it. All others have the type 20."
      />
      <div class="slider">
        <input
          type="range"
          min={0}
          max={count - 1}
          value={i}
          aria-label="Second of the ride"
          aria-valuetext={time}
          onInput={event => {
            index.value = Number(event.currentTarget.value);
          }}
        />
      </div>
      <p class="caption">
        <b>{time}</b> {explain(i, comparison)}
      </p>
      <div class="scroll" tabIndex={0} role="group" aria-label="Bytes of the message">
        <table class="bytes">
          <thead>
            <tr>
              <th>Field</th>
              <th>Original file</th>
              <th>Repaired file</th>
              <th class="n">Value</th>
            </tr>
          </thead>
          <tbody>
            <Row before={toValue(before.types[i])} after={toValue(after.types[i])}>
              Type <small>in the definition</small>
            </Row>
            {FIELDS.map(field => (
              <Row
                key={field.name}
                before={readField(original, field)}
                after={readField(repaired, field)}
              >
                {field.name}
              </Row>
            ))}
          </tbody>
        </table>
      </div>
      {isRestored && (
        <p class="note">
          The rider covered {comparison.speed[i].toFixed(1)} metres in this second, and{' '}
          {whole(after.distance[i] - before.distance[i])} metres since setting off.
        </p>
      )}
    </>
  );
}

function explain(index: number, { pauseAt, rideAt, resumeAt }: Comparison): string {
  if (index < pauseAt) return 'Before the pause. The repair changes nothing here.';
  if (index < rideAt) return 'At the café. This is the real pause, so the message keeps its type.';
  if (index < resumeAt) {
    return 'The rider is on the way again, but the recording is still paused. The message becomes a record, and its counters are corrected.';
  }
  return 'After the pause. The message was a record already, but the counters have to include the restored part.';
}

function findField(layout: Definition, climbing: ClimbingFields, field: FieldText['field']): Field {
  if (typeof field === 'number') return layout.field(field)!;
  const { developer, fieldNumber } = climbing[field]!;
  return layout.developerField(developer, fieldNumber)!;
}

interface Value {
  bytes: Uint8Array;
  text: string;
}

/** The type is not a field of the message. It is a part of the definition. */
function toValue(type: number): Value {
  const text = type === MessageType.record ? `${type} (record)` : String(type);
  return { bytes: Uint8Array.of(type >> 8, type & 0xff), text };
}

/** The bytes and the value in both files. Everything that differs is marked. */
function Row({
  before,
  after,
  children,
}: Record<'before' | 'after', Value> & { children: ComponentChildren }) {
  return (
    <tr>
      <th scope="row">{children}</th>
      <BytesCell bytes={before.bytes} other={after.bytes} change="old" />
      <BytesCell bytes={after.bytes} other={before.bytes} change="new" />
      <td class="n">
        {before.text !== after.text && <s>{before.text}</s>} {after.text}
      </td>
    </tr>
  );
}

interface BytesCellProps {
  bytes: Uint8Array;
  /** The same bytes in the other file. */
  other: Uint8Array;
  change: 'old' | 'new';
}

function BytesCell({ bytes, other, change }: BytesCellProps) {
  return (
    <td>
      <code>
        {[...bytes].map((byte, i) => (
          <span key={i} class={byte === other[i] ? '' : change}>
            {toHex(byte)}
          </span>
        ))}
      </code>
    </td>
  );
}
