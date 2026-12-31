/** Checks a repaired file before the rider gets it. */

import { FitFile } from './fit-file';
import { mergeOverlapping, type Pause } from './pauses';
import type { Repaired } from './repair';
import { readRide, storedTotals } from './ride';

/**
 * Reads the repaired file again and throws an error unless it contains the wanted pauses and its
 * totals add up.
 */
export function verify(original: FitFile, wantedPauses: Pause[], repaired: Repaired): void {
  const file = new FitFile(repaired.bytes);
  const { recorded, samples } = readRide(file);

  const expected = mergeOverlapping(wantedPauses);
  const isAsExpected = (pause: Pause, i: number) =>
    pause.start === expected[i].start && pause.end === expected[i].end;
  if (recorded.length !== expected.length || !recorded.every(isAsExpected)) {
    throw new Error('the pauses in the repaired file are not the ones asked for');
  }

  const addedSeconds = storedTotals(file).timer - storedTotals(original).timer;
  if (Math.abs(addedSeconds - (repaired.restored - repaired.removed)) > 1) {
    throw new Error('the ride time in the repaired file does not add up');
  }

  for (let i = 1; i < samples.count; i++) {
    if (samples.distance[i] < samples.distance[i - 1] && samples.distance[i] >= 0) {
      throw new Error('the distance in the repaired file runs backwards');
    }
  }
}
