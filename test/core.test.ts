import { describe, expect, test } from 'vitest';
import { crc16 } from '../src/core/crc';
import { FitError, FitFile, MessageType } from '../src/core/fit-file';
import type { Pause } from '../src/core/pauses';
import { repair } from '../src/core/repair';
import { readRide, storedTotals, type Totals } from '../src/core/ride';
import { type SynthOptions, synthRide } from '../src/demo/synth';

function open(bytes: Uint8Array) {
  const file = new FitFile(bytes);
  return { file, ride: readRide(file) };
}

function repairWith(bytes: Uint8Array, pauses: Pause[]) {
  const { file, ride } = open(bytes);
  return open(repair(file, ride, pauses).bytes);
}

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);
const byStart = (a: Pause, b: Pause) => a.start - b.start;

/** A ride without a forgotten pause. The repaired rides are compared with its totals. */
const CORRECT: SynthOptions = {
  seconds: 5400,
  start: '2026-06-14T09:12:00',
  utcOffset: 7200,
  stops: [
    { at: 700, rest: 35 },
    { at: 2400, rest: 900 },
    { at: 4300, rest: 22 },
  ],
};
/** The same ride, but the timer was started 500 seconds too late after the second stop. */
const FORGOTTEN: SynthOptions = {
  ...CORRECT,
  stops: [
    { at: 700, rest: 35 },
    { at: 2400, rest: 900, forgot: 500 },
    { at: 4300, rest: 22 },
  ],
};
const correctTotals = storedTotals(open(synthRide(CORRECT)).file);

describe('reading and writing', () => {
  test('a file without edits stays the same, byte for byte', () => {
    const bytes = synthRide(CORRECT);
    const { file, ride } = open(bytes);
    expect(repair(file, ride, ride.recorded).bytes).toEqual(bytes);
  });

  test('files that are not usable lead to an error with the reason', () => {
    const findProblem = (bytes: Uint8Array) => {
      try {
        open(bytes);
        return 'none';
      } catch (error) {
        return (error as FitError).problem;
      }
    };
    const good = synthRide({ ...CORRECT, seconds: 60, stops: [] });
    const damaged = good.slice();
    damaged[200] ^= 1;
    const gpx = new TextEncoder().encode('<gpx></gpx> not a fit file at all');
    expect(findProblem(good)).toBe('none');
    expect(findProblem(gpx)).toBe('not-fit');
    expect(findProblem(damaged)).toBe('damaged');
    expect(findProblem(good.slice(0, -40))).toBe('damaged');
  });

  test('paused samples in an unknown layout are not touched', () => {
    const bytes = synthRide(CORRECT).slice();
    const definition = new FitFile(bytes).definitions.find(
      ({ messageType }) => messageType === MessageType.pausedRecord,
    )!;
    const start = bytes.findIndex((_, i) =>
      definition.bytes.every((byte, k) => bytes[i + k] === byte),
    );
    // In a definition, every field has three bytes after the header: number, size and type.
    const powerField = start + 6 + 3 * 11;
    expect(bytes[powerField]).toBe(7);
    const sint16 = 0x83;
    bytes[powerField + 2] = sint16;
    const checksumOffset = bytes.length - 2;
    const checksum = crc16(bytes, 0, checksumOffset);
    new DataView(bytes.buffer).setUint16(checksumOffset, checksum, true);
    expect(() => open(bytes)).toThrow(expect.objectContaining({ problem: 'unsupported' }));
  });

  test('the checksum is correct', () => {
    // This is the usual test value for this kind of checksum.
    expect(crc16(new TextEncoder().encode('123456789'), 0, 9)).toBe(0xbb3d);
  });
});

describe('finding forgotten pauses', () => {
  test('ordinary stops do not lead to a suggestion', () => {
    const { ride } = open(synthRide(CORRECT));
    expect(ride.recorded).toHaveLength(3);
    expect(ride.found).toHaveLength(0);
  });

  test('the suggested pause ends when the rider rode off', () => {
    const { ride } = open(synthRide(FORGOTTEN));
    const { start } = ride.recorded[1];
    expect(ride.found).toHaveLength(1);
    const rodeOff = ride.found[0].movement.start;
    expect(Math.abs(rodeOff - (start + 900))).toBeLessThanOrEqual(2);
    expect(ride.suggested[1][0]).toMatchObject({ start, manual: true, open: false });
  });
});

describe('repairing', () => {
  function expectCorrect(totals: Totals, metres: number, seconds: number) {
    const difference = (key: keyof Totals) => Math.abs(totals[key] - correctTotals[key]);
    expect(difference('distance')).toBeLessThan(metres);
    expect(difference('timer')).toBeLessThanOrEqual(seconds);
    expect(difference('calories')).toBeLessThanOrEqual(3);
    expect(difference('ascent')).toBeLessThanOrEqual(4);
  }

  test('a pause that was ended too late', () => {
    const bytes = synthRide(FORGOTTEN);
    const { file, ride } = open(bytes);
    expect(correctTotals.distance - storedTotals(file).distance).toBeGreaterThan(2000);

    const repaired = repairWith(bytes, ride.suggested.flat());
    const totals = storedTotals(repaired.file);
    expectCorrect(totals, 15, 3);
    expect(totals.elapsed).toBe(correctTotals.elapsed);
    expect(repaired.ride.found).toHaveLength(0);
  });

  test('a pause that was never ended', () => {
    // The ride goes on for 18 minutes after the last stop.
    const bytes = synthRide({ ...CORRECT, neverResumes: true });
    const { ride } = open(bytes);
    expect(ride.recorded.at(-1)!.open).toBe(true);

    const totals = storedTotals(repairWith(bytes, ride.suggested.flat()).file);
    expectCorrect(totals, 25, 4);
    expect(Math.abs(totals.elapsed - correctTotals.elapsed)).toBeLessThanOrEqual(4);
  });

  test('the totals, the samples and the pauses match', () => {
    const bytes = synthRide(FORGOTTEN);
    const { file, ride } = repairWith(bytes, open(bytes).ride.suggested.flat());
    const { samples, recorded } = ride;
    const activeSeconds = sum(samples.active);
    const pausedSeconds = sum(recorded.map(({ start, end }) => end - start));
    expect(storedTotals(file).timer).toBe(activeSeconds);
    expect(activeSeconds + pausedSeconds).toBe(samples.count);
    const { distance } = samples;
    for (let i = 1; i < distance.length; i++) {
      expect(distance[i]).toBeGreaterThanOrEqual(distance[i - 1]);
    }
  });

  test('a pause can be added and removed again', () => {
    const bytes = synthRide(CORRECT);
    const { ride } = open(bytes);
    const t0 = ride.samples.time[0];
    const kind = { open: false, manual: true, endManual: true };
    const added = { start: t0 + 1500, end: t0 + 1800, ...kind };
    const withPause = repairWith(bytes, [...ride.recorded, added].sort(byStart));
    expect(storedTotals(withPause.file).timer).toBe(correctTotals.timer - 300);

    const withoutPause = repairWith(withPause.file.bytes, ride.recorded);
    expect(storedTotals(withoutPause.file).timer).toBe(correctTotals.timer);
    expectCorrect(storedTotals(withoutPause.file), 15, 0);
  });

  test('two pauses that touch stay two pauses', () => {
    const bytes = synthRide(CORRECT);
    const { ride } = open(bytes);
    const t0 = ride.samples.time[0];
    const kind = { open: false, manual: true, endManual: true };
    const pauses = [
      ...ride.recorded,
      { start: t0 + 1500, end: t0 + 1620, ...kind },
      { start: t0 + 1620, end: t0 + 1700, ...kind },
    ].sort(byStart);
    const repaired = repairWith(bytes, pauses);
    const timesOf = (list: Pause[]) => list.map(({ start, end }) => [start, end]);
    expect(timesOf(repaired.ride.recorded)).toEqual(timesOf(pauses));
    const again = repairWith(repaired.file.bytes, repaired.ride.recorded);
    expect(again.file.bytes).toEqual(repaired.file.bytes);
  });
});
