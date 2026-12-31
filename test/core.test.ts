import { describe, expect, test } from 'vitest';
import { crc16 } from '../src/core/crc';
import { FitError, FitFile, MessageType } from '../src/core/fit-file';
import type { Pause } from '../src/core/pauses';
import { repair } from '../src/core/repair';
import { readRide, storedTotals } from '../src/core/ride';
import { type SynthOptions, synthRide } from '../src/demo/synth';

const open = (bytes: Uint8Array) => {
  const file = new FitFile(bytes);
  return { file, ride: readRide(file) };
};
const base: SynthOptions = {
  seconds: 5400,
  start: '2026-06-14T09:12:00',
  utcOffset: 7200,
  stops: [
    { at: 700, rest: 35 },
    { at: 2400, rest: 900 },
    { at: 4300, rest: 22 },
  ],
};
const with2nd = (extra: object, o: object = {}): SynthOptions => ({
  ...base,
  ...o,
  stops: base.stops.map((s, i) => (i === 1 ? { ...s, ...extra } : s)),
});
const truth = storedTotals(open(synthRide(base)).file);

describe('reading and writing', () => {
  test('a file without edits comes out byte for byte', () => {
    const bytes = synthRide(base),
      { file, ride } = open(bytes);
    expect(repair(file, ride, ride.recorded).bytes).toEqual(bytes);
  });
  test('says what is wrong with a file it cannot use', () => {
    const problem = (b: Uint8Array) => {
      try {
        open(b);
      } catch (e) {
        return (e as FitError).problem;
      }
      return 'none';
    };
    const good = synthRide({ ...base, seconds: 60, stops: [] }),
      damaged = good.slice();
    damaged[200] ^= 1;
    expect(problem(new TextEncoder().encode('<gpx></gpx> not a fit file at all'))).toBe('not-fit');
    expect(problem(damaged)).toBe('damaged');
    expect(problem(good.slice(0, -40))).toBe('damaged');
  });
  test('paused samples in an unknown layout are not touched', () => {
    const bytes = synthRide(base).slice(),
      layout = new FitFile(bytes).definitions.find(
        d => d.messageType === MessageType.pausedRecord,
      )!.bytes;
    const at = bytes.findIndex((_, i) => layout.every((b, k) => bytes[i + k] === b)),
      power = 6 + 3 * 11;
    expect(bytes[at + power]).toBe(7);
    bytes[at + power + 2] = 0x83; // the same size, but another type of number
    new DataView(bytes.buffer).setUint16(bytes.length - 2, crc16(bytes, 0, bytes.length - 2), true);
    expect(() => open(bytes)).toThrow(expect.objectContaining({ problem: 'unsupported' }));
  });
});

describe('finding forgotten pauses', () => {
  test('ordinary stops lead to no suggestion', () => {
    const { ride } = open(synthRide(base));
    expect(ride.recorded).toHaveLength(3);
    expect(ride.found).toHaveLength(0);
  });
  test('finds the second the rider rode off', () => {
    const { ride } = open(synthRide(with2nd({ forgot: 500 })));
    const start = ride.recorded[1].start;
    expect(ride.found).toHaveLength(1);
    expect(Math.abs(ride.found[0].movement.start - (start + 900))).toBeLessThanOrEqual(2);
    expect(ride.suggested[1][0]).toMatchObject({ start, manual: true, open: false });
  });
});

describe('repairing', () => {
  const close = (t: ReturnType<typeof storedTotals>, metres: number, seconds: number) => {
    expect(Math.abs(t.distance - truth.distance)).toBeLessThan(metres);
    expect(Math.abs(t.timer - truth.timer)).toBeLessThanOrEqual(seconds);
    expect(Math.abs(t.calories - truth.calories)).toBeLessThanOrEqual(3);
    expect(Math.abs(t.ascent - truth.ascent)).toBeLessThanOrEqual(4);
  };
  test('a pause that was ended too late', () => {
    const { file, ride } = open(synthRide(with2nd({ forgot: 500 })));
    expect(truth.distance - storedTotals(file).distance).toBeGreaterThan(2000);
    const fixed = open(repair(file, ride, ride.suggested.flat()).bytes);
    close(storedTotals(fixed.file), 15, 3);
    expect(storedTotals(fixed.file).elapsed).toBe(truth.elapsed);
    expect(fixed.ride.found).toHaveLength(0);
  });
  test('a pause that was never ended', () => {
    const { file, ride } = open(
      synthRide({
        ...with2nd({}, { neverResumes: true }),
        stops: base.stops.slice(0, 2).concat({ at: 4300, rest: 22 }),
      }),
    );
    // The last stop is the open one here; the ride goes on for 18 minutes after it.
    const last = ride.recorded[ride.recorded.length - 1];
    expect(last.open).toBe(true);
    const fixed = open(repair(file, ride, ride.suggested.flat()).bytes);
    close(storedTotals(fixed.file), 25, 4);
    expect(Math.abs(storedTotals(fixed.file).elapsed - truth.elapsed)).toBeLessThanOrEqual(4);
  });
  test('the timer, the samples and the events agree', () => {
    const { file, ride } = open(synthRide(with2nd({ forgot: 500 })));
    const fixed = open(repair(file, ride, ride.suggested.flat()).bytes),
      on = fixed.ride.samples.active.reduce((a, b) => a + b, 0);
    const paused = fixed.ride.recorded.reduce((a, p) => a + p.end - p.start, 0);
    expect(storedTotals(fixed.file).timer).toBe(on);
    expect(on + paused).toBe(fixed.ride.samples.count);
    const { distance } = fixed.ride.samples;
    for (let i = 1; i < distance.length; i++)
      expect(distance[i]).toBeGreaterThanOrEqual(distance[i - 1]);
  });
  test('a pause can be added, and taken away again', () => {
    const { file, ride } = open(synthRide(base)),
      t0 = ride.samples.time[0];
    const extra: Pause = {
      start: t0 + 1500,
      end: t0 + 1800,
      open: false,
      manual: true,
      endManual: true,
    };
    const added = open(
      repair(
        file,
        ride,
        [...ride.recorded, extra].sort((a, b) => a.start - b.start),
      ).bytes,
    );
    expect(storedTotals(added.file).timer).toBe(truth.timer - 300);
    const back = open(repair(added.file, added.ride, ride.recorded).bytes);
    expect(storedTotals(back.file).timer).toBe(truth.timer);
    expect(Math.abs(storedTotals(back.file).distance - truth.distance)).toBeLessThan(15);
  });
  test('pressing resume and pause within the same second gives two pauses that touch', () => {
    const { file, ride } = open(synthRide(base)),
      t0 = ride.samples.time[0],
      extra = { open: false, manual: true, endManual: true };
    const wanted = [
      ...ride.recorded,
      { ...extra, start: t0 + 1500, end: t0 + 1620 },
      { ...extra, start: t0 + 1620, end: t0 + 1700 },
    ].sort((a, b) => a.start - b.start);
    const twice = open(repair(file, ride, wanted).bytes);
    expect(twice.ride.recorded.map(p => [p.start, p.end])).toEqual(
      wanted.map(p => [p.start, p.end]),
    );
    expect(repair(twice.file, twice.ride, twice.ride.recorded).bytes).toEqual(twice.file.bytes);
  });
});

test('checksum', () => expect(crc16(new TextEncoder().encode('123456789'), 0, 9)).toBe(0xbb3d));
