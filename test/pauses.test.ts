import { expect, test } from 'vitest';
import { findMovement, findStops, type Pause, standstills } from '../src/core/pauses';
import { MISSING, type Samples } from '../src/core/samples';
import { createRandom } from '../src/demo/synth';

/** One second of a made-up recording: speed in m/s, position in metres, altitude, whether the pedals turn. */
interface Second {
  v: number;
  x: number;
  y: number;
  alt: number;
  pedals?: boolean;
}

const SEMI = 2 ** 31 / 180 / 111195; // semicircles per metre
function samples(seconds: Second[]): Samples {
  const count = seconds.length;
  const integers = (valueOf: (s: Second) => number) => Int32Array.from(seconds, valueOf);
  const missing = () => new Int32Array(count).fill(MISSING);
  return {
    count,
    message: new Uint32Array(count),
    time: Float64Array.from(seconds, (_, i) => 1e9 + i),
    active: new Uint8Array(count),
    distance: new Float64Array(count),
    speed: integers(s => s.v * 1000),
    cadence: integers(s => (s.pedals ? 80 : 0)),
    altitude: integers(s => (s.alt + 500) * 5),
    latitude: integers(s => s.y * SEMI),
    longitude: integers(s => s.x * SEMI),
    power: missing(),
    heartRate: missing(),
    grade: missing(),
    temperature: missing(),
    calories: missing(),
    ascent: missing(),
    descent: missing(),
  };
}
const whole = (s: Samples): Pause => ({
  start: s.time[0],
  end: s.time[s.count - 1] + 1,
  open: false,
  manual: true,
  endManual: true,
});
const still = (n: number, at: Partial<Second> = {}): Second[] =>
  Array.from({ length: n }, () => ({ v: 0, x: 0, y: 0, alt: 100, ...at }));
/** Straight on, at `v` m/s, climbing by `slope`. */
const moving = (n: number, v: number, slope = 0, pedals = false): Second[] =>
  Array.from({ length: n }, (_, i) => ({ v, x: i * v, y: 0, alt: 100 + i * v * slope, pedals }));
const search = (list: Second[], pedalData = true) => {
  const s = samples(list);
  return findMovement(s, whole(s), 1, pedalData);
};

test('a position that wanders about indoors is not riding', () => {
  const rnd = createRandom(4);
  let x = 0,
    y = 0;
  const drift = Array.from({ length: 600 }, (): Second => {
    const a = rnd() * 6.28;
    x = x * 0.93 + 6 * Math.cos(a);
    y = y * 0.93 + 6 * Math.sin(a);
    return { v: 3 + rnd() * 2, x, y, alt: 100 };
  });
  expect(search([...still(60), ...drift, ...still(60)])).toHaveLength(0);
  expect(search([...still(60), ...drift, ...still(60)], false)).toHaveLength(0);
});

test('a ferry is a question, not a suggestion', () => {
  const [m, ...rest] = search([...still(60), ...moving(520, 5.5), ...still(60)]);
  expect(rest).toHaveLength(0);
  expect(m.doubt).toBe('no-pedalling');
  expect(m.metres).toBeCloseTo(2860, 0);
});

test('a descent without pedalling is riding', () => {
  expect(search([...still(60), ...moving(200, 9, -0.05), ...still(5)])[0].doubt).toBeNull();
});

test('a climb at walking pace is riding while the pedals turn', () => {
  expect(search([...still(60), ...moving(400, 1.5, 0.1, true), ...still(5)])[0].doubt).toBeNull();
  expect(search([...still(60), ...moving(400, 1.5, 0.1), ...still(5)])[0].doubt).toBe('walking');
});

test('rolling the bike a few metres in the middle of a pause is ignored', () => {
  expect(search([...still(60), ...moving(30, 3), ...still(60)])).toHaveLength(0);
});

test('a stop stays in its place, pushing uphill does not', () => {
  const at = { x: 3000 },
    before = moving(300, 10, 0, true);
  const [stop, ...rest] = findStops(
    samples([
      ...before,
      ...still(420, at),
      ...moving(300, 8, 0, true).map(s => ({ ...s, x: s.x + 3000 })),
    ]),
  );
  expect(rest).toHaveLength(0);
  expect(stop.end - stop.start).toBe(420);
  const pushing = Array.from({ length: 900 }, (_, i): Second => ({
    v: i % 40 < 15 ? 0.7 : 0.2,
    x: 3000 + i * 0.35,
    y: 0,
    alt: 100 + i * 0.08,
  }));
  expect(findStops(samples([...before, ...pushing]))).toHaveLength(0);
  expect(findStops(samples([...before, ...still(200, at)]))).toHaveLength(0);
});

test('standstills run from coming to rest to riding off', () => {
  const at = (...v: number[]) => standstills(v).map(q => [q.start, q.end]);
  expect(at(6, 3, 0.3, 0, 0, 0, 0.7, 2.4, 6)).toEqual([[2, 7]]);
  expect(at(6, 0, 0, 6, 0, 0, 0, 6)).toEqual([[4, 7]]); // two seconds are too short
  expect(at(6, 0, 0, 0.8, 0, 0, 6)).toEqual([[1, 6]]); // a wobble
  expect(at(6, 0, 0, 0, 0.7, 0.8, 0.7, 0.8, 0.7, 0.8, 6)).toEqual([[1, 4]]); // walking on slowly
  expect(at(0, 0, 0, 5, 5, 0, 0, 0, 0)).toEqual([
    [0, 3],
    [5, 9],
  ]); // at both ends of the ride
  expect(at()).toEqual([]);
});
