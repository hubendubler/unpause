/** Measures the steps of opening a ride, for the table in the section about the web worker. */

import { FitFile } from '../../src/core/fit-file';
import { readRide } from '../../src/core/ride';
import { prepareLiveTotals } from '../../src/engine/live';
import { createRoute } from '../../src/engine/route';
import { createSpeedCurve } from '../../src/engine/speed-curve';

/** Milliseconds for each step. */
export type Steps = Record<'file' | 'ride' | 'sums' | 'speed' | 'route', number>;

/** Calls the same functions as the app's engine, in the same order. */
export function measureSteps(bytes: Uint8Array): Steps {
  const steps: Steps = { file: 0, ride: 0, sums: 0, speed: 0, route: 0 };
  const measure = <T>(step: keyof Steps, run: () => T): T => {
    const start = performance.now();
    const result = run();
    steps[step] = performance.now() - start;
    return result;
  };

  const file = measure('file', () => new FitFile(bytes));
  const ride = measure('ride', () => readRide(file));
  measure('sums', () => prepareLiveTotals(ride));
  const { samples } = ride;
  const length = samples.time[samples.count - 1] - samples.time[0] + 1;
  measure('speed', () => createSpeedCurve(samples, length));
  measure('route', () => createRoute(samples, length));
  return steps;
}
