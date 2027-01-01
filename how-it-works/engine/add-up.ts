import { roundHalfToEven } from '../../src/core/counters';
import type { Pause } from '../../src/core/pauses';
import { activeSamples, type Totals } from '../../src/core/ride';
import type { OpenRide } from '../../src/engine/engine';
import type { CounterSums } from '../../src/engine/live';
import { sumBetween } from '../../src/engine/prefix-sums';

/** Calculates the same totals as `liveTotals`, but adds up all samples one by one. */
export function addUp({ ride, live, stored }: OpenRide, pauses: Pause[], ascent: number): Totals {
  const active = activeSamples(ride.samples.time, pauses);
  let seconds = 0;
  let distance = 0;
  let calories = 0;
  for (let i = 0; i < active.length; i++) {
    seconds += active[i];
    distance += changeOf(live.distance, active, i);
    calories += changeOf(live.calories, active, i);
  }
  return {
    distance: roundHalfToEven(stored.distance * 100 + distance) / 100,
    calories: roundHalfToEven(stored.calories + calories),
    timer: stored.timer + seconds - live.countedSeconds,
    elapsed: stored.elapsed,
    ascent,
  };
}

/** How much more or less one sample adds to a counter than in the recording. */
function changeOf(sums: CounterSums, active: Uint8Array, i: number): number {
  if (!active[i]) return sumBetween(sums.paused, i, i + 1);
  const isFirst = i === 0 || !active[i - 1];
  return isFirst ? sums.firstAfterPause[i] : sumBetween(sums.counted, i, i + 1);
}
