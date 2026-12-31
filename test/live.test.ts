import { expect, test } from 'vitest';
import { FitFile } from '../src/core/fit-file';
import { mergeOverlapping, type Pause } from '../src/core/pauses';
import { repair } from '../src/core/repair';
import { readRide, storedTotals } from '../src/core/ride';
import { verify } from '../src/core/verify';
import { createRandom, synthRide } from '../src/demo/synth';
import { Engine, type OpenRide } from '../src/engine/engine';
import { liveTotals } from '../src/engine/live';

/** Removes, moves and adds some pauses. */
function changeAtRandom({ ride, t0, length }: OpenRide, random: () => number): Pause[] {
  const lastSecond = t0 + length - 1;
  const between = (low: number, high: number) => Math.round(low + random() * (high - low));
  const limit = (time: number) => Math.max(t0, Math.min(lastSecond, time));

  const kept = ride.recorded.filter(() => random() < 0.8);
  const moved = kept.map(pause => ({
    ...pause,
    start: limit(pause.start + between(-200, 200)),
    end: limit(pause.end + between(-200, 200)),
  }));
  const added = Array.from({ length: between(0, 3) }, () => {
    const start = between(t0, lastSecond);
    return {
      start,
      end: limit(start + between(1, 600)),
      open: false,
      manual: true,
      endManual: true,
    };
  });
  return mergeOverlapping([...moved, ...added]);
}

test('the totals on screen are the same as in the saved file', () => {
  const engine = new Engine();
  const openRide = engine.open(
    'ride.fit',
    synthRide({
      seconds: 5400,
      start: '2026-06-14T09:12:00',
      utcOffset: 7200,
      stops: [
        { at: 700, rest: 35 },
        { at: 2400, rest: 300, forgot: 400 },
        { at: 4300, rest: 22 },
      ],
    }),
  );
  const random = createRandom(5);

  for (let round = 0; round < 60; round++) {
    const pauses = changeAtRandom(openRide, random);
    const onScreen = liveTotals(openRide, pauses);
    const savedFile = new FitFile(engine.save(pauses).bytes);
    expect(onScreen).toEqual(storedTotals(savedFile));
  }
});

test('a file with other pauses than wanted is not accepted', () => {
  const file = new FitFile(
    synthRide({
      seconds: 1200,
      start: '2026-06-14T09:12:00',
      utcOffset: 7200,
      stops: [{ at: 700, rest: 35 }],
    }),
  );
  const ride = readRide(file);
  const repaired = repair(file, ride, ride.recorded);
  expect(() => verify(file, ride.recorded, repaired)).not.toThrow();
  expect(() => verify(file, [], repaired)).toThrow('not the ones asked for');
});
