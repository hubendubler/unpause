/** Calculates the totals of a ride for any list of pauses, quickly enough to do it while a pause is being dragged. */

import {
  counterChange,
  type Estimate,
  estimateAscent,
  estimateCalories,
  estimateDistance,
  recordedSteps,
  roundHalfToEven,
  stateAt,
} from '../core/counters';
import type { Pause } from '../core/pauses';
import { activeSamples, type Ride, type Totals } from '../core/ride';
import { sampleIndexAt } from '../core/samples';
import type { OpenRide } from './engine';
import { prefixSums, sumBetween } from './prefix-sums';

/** How the samples change a counter, compared with the recording. */
export interface CounterSums {
  /** Prefix sums of what the samples add if they are counted. */
  counted: Float64Array;
  /** Prefix sums of what the samples add if they are paused. Zero or negative. */
  paused: Float64Array;
  /** What each sample adds if it is the first one after a pause. Zero or negative, and not summed up. */
  firstAfterPause: Float64Array;
}

export interface LiveData {
  distance: CounterSums;
  calories: CounterSums;
  /** Seconds that the device counted. */
  countedSeconds: number;
}

export function prepareLiveTotals({ samples, estimates }: Ride): LiveData {
  return {
    distance: sumChanges(samples.distance, estimateDistance(samples, estimates), samples.active),
    calories: sumChanges(samples.calories, estimateCalories(samples, estimates), samples.active),
    countedSeconds: samples.active.reduce((sum, active) => sum + active, 0),
  };
}

function sumChanges(
  counter: Float64Array | Int32Array,
  estimate: Estimate,
  active: Uint8Array,
): CounterSums {
  const count = counter.length;
  const steps = recordedSteps(counter);
  return {
    counted: prefixSums(count, i =>
      counterChange(stateAt(active, i), 'counted', steps[i], estimate(i)),
    ),
    paused: prefixSums(count, i => counterChange(stateAt(active, i), 'paused', steps[i], 0)),
    firstAfterPause: steps.map((step, i) =>
      counterChange(stateAt(active, i), 'firstAfterPause', step, 0),
    ),
  };
}

/**
 * Climbing is the slow part, because it needs a pass over all altitudes.
 * To save this time, a known value can be passed as `ascent`.
 */
export function liveTotals(
  openRide: OpenRide,
  pauses: Pause[],
  ascent = calculateAscent(openRide, pauses),
): Totals {
  const { ride, live, stored } = openRide;
  const ranges = splitByPauses(ride.samples.time, pauses);
  return {
    distance: roundHalfToEven(stored.distance * 100 + changeIn(ranges, live.distance)) / 100,
    calories: roundHalfToEven(stored.calories + changeIn(ranges, live.calories)),
    timer: stored.timer + countSeconds(ranges) - live.countedSeconds,
    elapsed: stored.elapsed + endShift(ride, pauses),
    ascent,
  };
}

/** Samples from index `from` up to, but not including, `to`. */
interface Range {
  from: number;
  to: number;
  isPaused: boolean;
}

/** How much a counter changes compared with the recording if the ride is paused in these ranges. */
function changeIn(ranges: Range[], sums: CounterSums): number {
  let change = 0;
  for (const { from, to, isPaused } of ranges) {
    if (isPaused) {
      change += sumBetween(sums.paused, from, to);
    } else {
      change += sums.firstAfterPause[from] + sumBetween(sums.counted, from + 1, to);
    }
  }
  return change;
}

/** Splits the samples into alternating ranges of riding and pausing. */
function splitByPauses(time: Float64Array, pauses: Pause[]): Range[] {
  const ranges: Range[] = [];
  let ridingFrom = 0;
  for (const pause of pauses) {
    const from = sampleIndexAt(time, pause.start);
    const to = pause.open ? time.length : sampleIndexAt(time, pause.end);
    if (from === to) continue;
    ranges.push({ from: ridingFrom, to: from, isPaused: false }, { from, to, isPaused: true });
    ridingFrom = to;
  }
  ranges.push({ from: ridingFrom, to: time.length, isPaused: false });
  return ranges.filter(range => range.from < range.to);
}

function countSeconds(ranges: Range[]): number {
  let seconds = 0;
  for (const { from, to, isPaused } of ranges) {
    if (!isPaused) seconds += to - from;
  }
  return seconds;
}

/** A ride that was ended while it was paused ends where this pause begins. Moving the beginning moves the end. */
function endShift({ samples, recorded }: OpenRide['ride'], pauses: Pause[]): number {
  if (!recorded.some(pause => pause.open)) return 0;
  const lastTime = samples.time[samples.count - 1];
  const endOf = (list: Pause[]) => list.find(pause => pause.open)?.start ?? lastTime + 1;
  return endOf(pauses) - endOf(recorded);
}

function calculateAscent({ ride, stored }: OpenRide, pauses: Pause[]): number {
  if (!ride.climbingFields.ascent) return stored.ascent;
  const { samples } = ride;
  const active = activeSamples(samples.time, pauses);
  const estimate = estimateAscent(samples, active);
  const steps = recordedSteps(samples.ascent);
  let change = 0;
  for (let i = 0; i < samples.count; i++) {
    change += counterChange(stateAt(samples.active, i), stateAt(active, i), steps[i], estimate(i));
  }
  return roundHalfToEven(stored.ascent + change);
}

/** Metres that are added to the ride if a part of a recorded pause is counted. Both times are in FIT seconds. */
export function restoredDistance({ ride, live }: OpenRide, start: number, end: number): number {
  const { time, count } = ride.samples;
  const from = Math.min(sampleIndexAt(time, start) + 1, count);
  const to = Math.min(sampleIndexAt(time, end) + 1, count);
  return sumBetween(live.distance.counted, from, to) / 100;
}
