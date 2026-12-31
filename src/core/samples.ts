/** The samples of a ride: what the device recorded, usually once per second. */

import {
  type Definition,
  type Field,
  type FitFile,
  FitError,
  MessageType,
  TIMESTAMP,
} from './fit-file';
import { numberType, TypeCode } from './number-types';

/** Stands for a value that the file does not contain. */
export const MISSING = -0x80000000;

/** One array per field. The same index stands for the same sample in all of them. */
export interface Samples {
  count: number;
  /** Number of the message in the file. */
  message: Uint32Array;
  /** Seconds since the FIT epoch. */
  time: Float64Array;
  /** 1 while the timer was running, 0 while it was paused. */
  active: Uint8Array;
  /** Distance since the start in cm. */
  distance: Float64Array;
  /** mm/s */
  speed: Int32Array;
  /** Watts */
  power: Int32Array;
  heartRate: Int32Array;
  cadence: Int32Array;
  /** In steps of 0.2 m, starting at -500 m. */
  altitude: Int32Array;
  grade: Int32Array;
  temperature: Int32Array;
  /** Calories since the start. */
  calories: Int32Array;
  /** In semicircles: 2³¹ semicircles are 180 degrees. */
  latitude: Int32Array;
  longitude: Int32Array;
  /** Metres climbed and descended since the start, in fields that Wahoo added. */
  ascent: Int32Array;
  descent: Int32Array;
}

/** Field numbers in record messages. */
export const RecordField = {
  latitude: 0,
  longitude: 1,
  altitude: 2,
  heartRate: 3,
  cadence: 4,
  distance: 5,
  speed: 6,
  power: 7,
  grade: 9,
  temperature: 13,
  calories: 33,
  enhancedSpeed: 73,
  enhancedAltitude: 78,
} as const;

export interface DeveloperFieldId {
  developer: number;
  fieldNumber: number;
}

export interface ClimbingFields {
  ascent: DeveloperFieldId | null;
  descent: DeveloperFieldId | null;
}

type Column = Float64Array | Int32Array;

interface ColumnReader {
  column: Column;
  /** Reads the value for this column from the message at `offset`. */
  read(view: DataView, offset: number): number;
}

/**
 * Only a Wahoo stores samples in paused records. Other manufacturers may use that message type for
 * something else.
 */
export function readSamples(file: FitFile, climbing: ClimbingFields, isWahoo: boolean): Samples {
  if (isWahoo) checkPausedRecords(file);
  const messages = isWahoo
    ? file.find(MessageType.record, MessageType.pausedRecord)
    : file.find(MessageType.record);
  if (!messages.length) throw new FitError('no-ride');

  const samples = createSamples(messages.length);
  const readers = file.definitions.map(definition =>
    createColumnReaders(definition, samples, climbing),
  );

  messages.forEach((message, i) => {
    const definition = file.definitionOf(message);
    const offset = file.offsetOf(message);
    for (const { column, read } of readers[definition.id]) {
      column[i] = read(file.view, offset);
    }
    samples.message[i] = message;
    samples.active[i] = definition.messageType === MessageType.record ? 1 : 0;
  });

  removeBackwardJumps(samples.time);
  return samples;
}

/**
 * Wahoo does not document its paused records. They are only used if their fields are stored like
 * those of normal records.
 */
function checkPausedRecords({ definitions }: FitFile) {
  const records = definitions.filter(definition => definition.messageType === MessageType.record);
  const pausedRecords = definitions.filter(
    definition => definition.messageType === MessageType.pausedRecord,
  );
  const isKnown = (definition: Definition) =>
    definition.field(TIMESTAMP)?.size === 4 &&
    records.every(record => definition.isCompatibleWith(record));
  if (!pausedRecords.every(isKnown)) {
    throw new FitError('unsupported', 'unknown layout of paused samples');
  }
}

function createSamples(count: number): Samples {
  const integers = () => new Int32Array(count).fill(MISSING);
  return {
    count,
    message: new Uint32Array(count),
    time: new Float64Array(count),
    active: new Uint8Array(count),
    distance: new Float64Array(count).fill(MISSING),
    speed: integers(),
    power: integers(),
    heartRate: integers(),
    cadence: integers(),
    altitude: integers(),
    grade: integers(),
    temperature: integers(),
    calories: integers(),
    latitude: integers(),
    longitude: integers(),
    ascent: integers(),
    descent: integers(),
  };
}

/** Finds out which columns can be filled from messages with this definition. */
function createColumnReaders(
  definition: Definition,
  samples: Samples,
  { ascent, descent }: ClimbingFields,
): ColumnReader[] {
  const field = (number: number) => definition.field(number);
  const developerField = (id: DeveloperFieldId | null) =>
    id ? definition.developerField(id.developer, id.fieldNumber) : undefined;

  const columns: [Column, Field | undefined][] = [
    [samples.time, field(TIMESTAMP)],
    [samples.distance, field(RecordField.distance)],
    [samples.speed, field(RecordField.speed) ?? field(RecordField.enhancedSpeed)],
    [samples.power, field(RecordField.power)],
    [samples.heartRate, field(RecordField.heartRate)],
    [samples.cadence, field(RecordField.cadence)],
    [samples.altitude, field(RecordField.altitude) ?? field(RecordField.enhancedAltitude)],
    [samples.grade, field(RecordField.grade)],
    [samples.temperature, field(RecordField.temperature)],
    [samples.calories, field(RecordField.calories)],
    [samples.latitude, field(RecordField.latitude)],
    [samples.longitude, field(RecordField.longitude)],
    [samples.ascent, developerField(ascent)],
    [samples.descent, developerField(descent)],
  ];

  const readers: ColumnReader[] = [];
  for (const [column, field] of columns) {
    const read = field && createReader(field, definition.littleEndian);
    if (read) readers.push({ column, read });
  }
  return readers;
}

/**
 * Looks up the type of a field once and returns a function that reads this field from any message.
 */
function createReader(field: Field, littleEndian: boolean): ColumnReader['read'] | null {
  const type = numberType(field.typeCode);
  if (!type || field.typeCode === TypeCode.byte) return null;
  return (view, offset) => {
    const value = type.read(view, offset + field.offset, littleEndian);
    return value === type.invalid ? MISSING : value;
  };
}

/** The clock can be set back while recording. Searching by time needs times that never decrease. */
function removeBackwardJumps(time: Float64Array) {
  for (let i = 1; i < time.length; i++) {
    if (time[i] < time[i - 1]) time[i] = time[i - 1];
  }
}

/** Index of the first sample at or after a point in time. */
export function sampleIndexAt(time: Float64Array, seconds: number): number {
  let low = 0;
  let high = time.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (time[middle] < seconds) low = middle + 1;
    else high = middle;
  }
  return low;
}
