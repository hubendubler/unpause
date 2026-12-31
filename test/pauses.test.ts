import { describe, expect, test } from 'vitest';
import { findMovement, findStops, standstills } from '../src/core/pauses';
import { MISSING, type Samples } from '../src/core/samples';
import { createRandom } from '../src/demo/synth';

/** One second of a made-up recording. */
interface Second {
  /** In m/s. */
  speed: number;
  /** Position in metres. */
  x: number;
  y: number;
  altitude: number;
  isPedalling: boolean;
}

const START: Second = { speed: 0, x: 0, y: 0, altitude: 100, isPedalling: false };

function still(seconds: number, place: Partial<Second> = {}): Second[] {
  return Array.from({ length: seconds }, () => ({ ...START, ...place }));
}

interface MovingOptions {
  slope?: number;
  isPedalling?: boolean;
  fromX?: number;
}

/** Moves straight to the east. */
function moving(
  seconds: number,
  speed: number,
  { slope = 0, isPedalling = false, fromX = 0 }: MovingOptions = {},
): Second[] {
  return Array.from({ length: seconds }, (_, second) => {
    const metres = second * speed;
    return { speed, x: fromX + metres, y: 0, altitude: 100 + metres * slope, isPedalling };
  });
}

function createSamples(seconds: Second[]): Samples {
  const count = seconds.length;
  const semicirclesPerMetre = 2 ** 31 / 180 / 111195;
  const integers = (valueOf: (second: Second) => number) => Int32Array.from(seconds, valueOf);
  const missing = () => new Int32Array(count).fill(MISSING);
  return {
    count,
    message: new Uint32Array(count),
    time: Float64Array.from(seconds, (_, i) => 1e9 + i),
    active: new Uint8Array(count),
    distance: new Float64Array(count),
    speed: integers(({ speed }) => speed * 1000),
    cadence: integers(({ isPedalling }) => (isPedalling ? 80 : 0)),
    altitude: integers(({ altitude }) => (altitude + 500) * 5),
    latitude: integers(({ y }) => y * semicirclesPerMetre),
    longitude: integers(({ x }) => x * semicirclesPerMetre),
    power: missing(),
    heartRate: missing(),
    grade: missing(),
    temperature: missing(),
    calories: missing(),
    ascent: missing(),
    descent: missing(),
  };
}

describe('movement during a pause', () => {
  /** Looks for movement in a pause that is as long as the recording. */
  function search(seconds: Second[], recordsPedalling = true) {
    const samples = createSamples(seconds);
    const pause = {
      start: samples.time[0],
      end: samples.time[samples.count - 1] + 1,
      open: false,
      manual: true,
      endManual: true,
    };
    const wheelFactor = 1;
    return findMovement(samples, pause, wheelFactor, recordsPedalling);
  }

  test('an inaccurate position indoors is not riding', () => {
    const random = createRandom(4);
    let x = 0;
    let y = 0;
    const drifting = Array.from({ length: 600 }, (): Second => {
      const direction = random() * 6.28;
      x = x * 0.93 + 6 * Math.cos(direction);
      y = y * 0.93 + 6 * Math.sin(direction);
      return { ...START, speed: 3 + random() * 2, x, y };
    });
    const pause = [...still(60), ...drifting, ...still(60)];
    expect(search(pause)).toHaveLength(0);
    expect(search(pause, false)).toHaveLength(0);
  });

  test('a ferry is found, but with a doubt', () => {
    const found = search([...still(60), ...moving(520, 5.5), ...still(60)]);
    expect(found).toHaveLength(1);
    expect(found[0].doubt).toBe('no-pedalling');
    expect(found[0].metres).toBeCloseTo(2860, 0);
  });

  test('a descent without pedalling is riding', () => {
    const [descent] = search([...still(60), ...moving(200, 9, { slope: -0.05 }), ...still(5)]);
    expect(descent.doubt).toBeNull();
  });

  test('a climb at walking pace is riding if the pedals turn', () => {
    const climb = (isPedalling: boolean) =>
      search([...still(60), ...moving(400, 1.5, { slope: 0.1, isPedalling }), ...still(5)])[0];
    expect(climb(true).doubt).toBeNull();
    expect(climb(false).doubt).toBe('walking');
  });

  test('moving the bike by a few metres is not riding', () => {
    expect(search([...still(60), ...moving(30, 3), ...still(60)])).toHaveLength(0);
  });
});

describe('long stops', () => {
  const riding = moving(300, 10, { isPedalling: true });
  const ridingOn = moving(300, 8, { isPedalling: true, fromX: 3000 });
  const place = { x: 3000 };

  test('a long standstill is a stop', () => {
    const found = findStops(createSamples([...riding, ...still(420, place), ...ridingOn]));
    expect(found).toHaveLength(1);
    expect(found[0].end - found[0].start).toBe(420);
  });

  test('a short standstill is not a stop', () => {
    expect(findStops(createSamples([...riding, ...still(200, place)]))).toHaveLength(0);
  });

  test('pushing the bike uphill is not a stop', () => {
    const pushing = Array.from({ length: 900 }, (_, second): Second => {
      const speed = second % 40 < 15 ? 0.7 : 0.2;
      return { ...START, speed, x: 3000 + second * 0.35, altitude: 100 + second * 0.08 };
    });
    expect(findStops(createSamples([...riding, ...pushing]))).toHaveLength(0);
  });
});

describe('standstills', () => {
  const timesOf = (...speeds: number[]) =>
    standstills(speeds).map(({ start, end }) => [start, end]);

  test.each([
    {
      name: 'end when the rider rides off',
      speeds: [6, 3, 0.3, 0, 0, 0, 0.7, 2.4, 6],
      times: [[2, 7]],
    },
    { name: 'last at least three seconds', speeds: [6, 0, 0, 6, 0, 0, 0, 6], times: [[4, 7]] },
    { name: 'may contain a short movement', speeds: [6, 0, 0, 0.8, 0, 0, 6], times: [[1, 6]] },
    {
      name: 'end when the rider walks on',
      speeds: [6, 0, 0, 0, 0.7, 0.8, 0.7, 0.8, 0.7, 0.8, 6],
      times: [[1, 4]],
    },
    {
      name: 'can be at both ends of a ride',
      speeds: [0, 0, 0, 5, 5, 0, 0, 0, 0],
      times: [
        [0, 3],
        [5, 9],
      ],
    },
    { name: 'are not found in an empty ride', speeds: [], times: [] },
  ])('$name', ({ speeds, times }) => {
    expect(timesOf(...speeds)).toEqual(times);
  });
});
