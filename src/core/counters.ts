/**
 * Recalculates the counters in a ride: distance, calories, ascent and descent.
 *
 * The device counts them up from sample to sample while the timer is running and stops during a
 * pause. If another part of the ride is paused, some samples add more to a counter than recorded
 * and others less.
 */

import type { Estimates } from './ride';
import { MISSING, type Samples } from './samples';

type Column = Float64Array | Int32Array;
/** What sample i adds to a counter if the timer is running. */
export type Estimate = (i: number) => number;

/**
 * How the device treats a sample. It hardly adds anything for the first sample after a pause,
 * because the distance since the sample before it belongs to the pause.
 */
export type SampleState = 'counted' | 'firstAfterPause' | 'paused';

export function stateAt(active: Uint8Array, i: number): SampleState {
  if (!active[i]) return 'paused';
  return i > 0 && active[i - 1] ? 'counted' : 'firstAfterPause';
}

/** How much more or less a sample adds to a counter if its state changes. */
export function counterChange(
  before: SampleState,
  after: SampleState,
  recorded: number,
  estimated: number,
): number {
  if (after === before) return 0;
  if (after === 'counted') return Math.max(0, estimated - recorded);
  return before === 'paused' ? 0 : -recorded;
}

/** What each sample added to a counter in the recording. */
export function recordedSteps(counter: Column): Float64Array {
  const steps = new Float64Array(counter.length);
  let previous = MISSING;
  for (let i = 0; i < counter.length; i++) {
    if (counter[i] === MISSING) continue;
    if (previous !== MISSING) steps[i] = counter[i] - previous;
    previous = counter[i];
  }
  return steps;
}

export interface RecalculatedCounter {
  /** The change of each sample. */
  changes: Float64Array;
  /** The sum of the changes up to each sample, in whole units like the counter itself. */
  shifts: Float64Array;
}

/** Compares two states of a ride and works out how a counter differs between them. */
export function recalculate(
  counter: Column,
  estimate: Estimate,
  activeBefore: Uint8Array,
  activeAfter: Uint8Array,
): RecalculatedCounter {
  const steps = recordedSteps(counter);
  const changes = new Float64Array(counter.length);
  const shifts = new Float64Array(counter.length);
  let shift = 0;
  for (let i = 0; i < counter.length; i++) {
    const before = stateAt(activeBefore, i);
    const after = stateAt(activeAfter, i);
    if (before === after) {
      // Whole numbers keep the steps of the device as they are.
      shift = roundHalfToEven(shift);
    } else {
      changes[i] = counterChange(before, after, steps[i], estimate(i));
      shift += changes[i];
    }
    shifts[i] = roundHalfToEven(shift);
  }
  return { changes, shifts };
}

/** Distance in cm. */
export function estimateDistance(samples: Samples, { wheelFactor }: Estimates): Estimate {
  return i => {
    const speed = samples.speed[i];
    return speed === MISSING ? metresBetween(samples, i - 1, i) * 100 : (speed / 10) * wheelFactor;
  };
}

export function estimateCalories(
  samples: Samples,
  { calories, joules, seconds }: Estimates,
): Estimate {
  return i => {
    const power = samples.power[i];
    if (joules && power !== MISSING) return (power * calories) / joules;
    return seconds ? calories / seconds : 0;
  };
}

/**
 * Climbing in metres. It only counts once the altitude has risen by a metre since the last low
 * point.
 */
export function estimateAscent(
  samples: Pick<Samples, 'count' | 'altitude'>,
  active: Uint8Array,
): Estimate {
  return estimateClimbing(samples, active, 1);
}

export function estimateDescent(
  samples: Pick<Samples, 'count' | 'altitude'>,
  active: Uint8Array,
): Estimate {
  return estimateClimbing(samples, active, -1);
}

function estimateClimbing(
  { count, altitude }: Pick<Samples, 'count' | 'altitude'>,
  active: Uint8Array,
  direction: 1 | -1,
): Estimate {
  const climbed = new Float64Array(count);
  let reference = Infinity;
  for (let i = 0; i < count; i++) {
    if (!active[i] || altitude[i] === MISSING) continue;
    const metres = (direction * altitude[i]) / 5;
    if (metres < reference) {
      reference = metres;
    } else if (metres - reference >= 1) {
      climbed[i] = metres - reference;
      reference = metres;
    }
  }
  return i => climbed[i];
}

const EARTH_RADIUS = 6371008.8;
const RADIANS_PER_SEMICIRCLE = Math.PI / 2 ** 31;

/** Great-circle distance between two samples. */
function metresBetween({ latitude, longitude }: Samples, i: number, j: number): number {
  const hasPosition = (k: number) => latitude[k] !== MISSING && longitude[k] !== MISSING;
  if (!hasPosition(i) || !hasPosition(j)) return 0;
  const fromLatitude = latitude[i] * RADIANS_PER_SEMICIRCLE;
  const toLatitude = latitude[j] * RADIANS_PER_SEMICIRCLE;
  const northward = Math.sin((toLatitude - fromLatitude) / 2);
  const eastward = Math.sin(((longitude[j] - longitude[i]) * RADIANS_PER_SEMICIRCLE) / 2);
  const haversine = northward ** 2 + Math.cos(fromLatitude) * Math.cos(toLatitude) * eastward ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(haversine));
}

/** Rounds to the nearest whole number, and halves to the nearest even one. */
export function roundHalfToEven(x: number): number {
  const rounded = Math.round(x);
  const isHalf = Math.abs(x % 1) === 0.5;
  return isHalf && rounded % 2 !== 0 ? rounded - 1 : rounded;
}
