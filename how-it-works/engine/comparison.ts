/**
 * Compares the records around the forgotten pause before and after the repair, for the examples with
 * the bike computer and the bytes.
 */

import { Definition, type FitFile } from '../../src/core/fit-file';
import { readRide } from '../../src/core/ride';
import type { ClimbingFields, Samples } from '../../src/core/samples';
import { forgottenPart } from './forgotten-part';

export interface Comparison {
  /** Number of records. */
  count: number;
  /** Time of the first one in FIT seconds. There is one record per second. */
  startTime: number;
  /** In seconds. */
  utcOffset: number;
  /** Index of the first record in the pause, of the first one with riding, and of the first one after the pause. */
  pauseAt: number;
  rideAt: number;
  resumeAt: number;
  /** In m/s. */
  speed: Float32Array;
  /** The layout of the records, as bytes from the file. It is the same for all of them. */
  definition: Uint8Array;
  climbingFields: ClimbingFields;
  before: Version;
  after: Version;
}

/** The records in one of the two files. */
export interface Version {
  /** The message type of every record. */
  types: Uint16Array;
  /** In metres. */
  distance: Float64Array;
  /** The bytes of all records, one after another. */
  messages: Uint8Array;
}

/** Number of records before and after the pause. */
const MARGIN = 150;

export function compareRecords(recording: FitFile, repaired: FitFile): Comparison {
  const ride = readRide(recording);
  const { samples, utcOffset, climbingFields } = ride;
  const { pause, rideStart } = forgottenPart(ride);
  const indexOf = (seconds: number) => samples.time.findIndex(time => time >= seconds);
  const from = indexOf(pause.start) - MARGIN;
  const to = indexOf(pause.end) + MARGIN;
  const rideAt = indexOf(rideStart) - from;
  return {
    count: to - from,
    startTime: samples.time[from],
    utcOffset,
    pauseAt: MARGIN,
    rideAt,
    resumeAt: to - from - MARGIN,
    speed: Float32Array.from(samples.speed.subarray(from, to), speed => speed / 1000),
    definition: recording.definitionOf(samples.message[from + rideAt]).bytes.slice(),
    climbingFields,
    before: readVersion(recording, samples, from, to),
    after: readVersion(repaired, readRide(repaired).samples, from, to),
  };
}

function readVersion(file: FitFile, samples: Samples, from: number, to: number): Version {
  const messages = [...samples.message.subarray(from, to)].map(number => file.message(number));
  const { messageSize } = messages[0].definition;
  const bytes = new Uint8Array(messages.length * messageSize);
  messages.forEach((message, i) => bytes.set(message.bytes, i * messageSize));
  return {
    types: Uint16Array.from(messages, ({ definition }) => definition.messageType),
    distance: samples.distance.slice(from, to).map(centimetres => centimetres / 100),
    messages: bytes,
  };
}

/** Returns one record of a version and its layout. */
export function recordAt({ definition }: Comparison, { messages }: Version, index: number) {
  const layout = new Definition(definition, 0);
  const start = index * layout.messageSize;
  return { layout, bytes: messages.slice(start, start + layout.messageSize) };
}
