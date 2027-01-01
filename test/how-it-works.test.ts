/** Tests for the examples on the page "How Unpause works". */

import { expect, test } from 'vitest';
import { addUp } from '../how-it-works/engine/add-up';
import { ExampleEngine } from '../how-it-works/engine/example-engine';
import { forgottenPart } from '../how-it-works/engine/forgotten-part';
import { SAMPLE_RIDE } from '../src/engine/engine';
import { liveTotals } from '../src/engine/live';

test('the cyclist and the walker in the race calculate the same totals', () => {
  const openRide = new ExampleEngine().open(SAMPLE_RIDE);
  const { source, pause } = forgottenPart(openRide.ride);

  for (let end = pause.start + 10; end <= pause.end; end += 10) {
    const pauses = openRide.ride.recorded.with(source, { ...pause, end });
    const totals = liveTotals(openRide, pauses);
    expect(addUp(openRide, pauses, totals.ascent)).toEqual(totals);
  }
});

test('the example with the desk counts the messages that the repair changes', () => {
  const engine = new ExampleEngine();
  const { ride } = engine.open(SAMPLE_RIDE);
  const { pause, rideStart } = forgottenPart(ride);

  const nothing = { retyped: 0, adjusted: 0, replaced: 0, removed: 0, inserted: 0 };
  expect(engine.save(ride.recorded).counts).toMatchObject(nothing);

  const repair = { retyped: pause.end - rideStart, removed: 1, inserted: 1 };
  expect(engine.save(ride.suggested.flat()).counts).toMatchObject(repair);
});
