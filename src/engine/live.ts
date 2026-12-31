/**
 * Totals for any list of pauses, fast enough to follow a finger.
 *
 * Prefix sums hold what every second would add or take away, so a list of pauses costs a few lookups
 * instead of a pass over the file. The results equal what `repair` writes.
 */

import { calorieStep, climbSteps, distanceStep, roundEven } from '../core/counters';
import type { Pause } from '../core/pauses';
import { activeUnder, type Ride, type Totals } from '../core/ride';
import { indexAt, NONE } from '../core/samples';
import type { SlimRide, SlimSamples } from './engine';

export interface Prefix {
  /** Sum of what restored seconds add. Entry i covers seconds before i. */
  gain: Float64Array;
  /** Sum of the device's own steps in counted seconds. */
  own: Float64Array;
  /** The device's own step per second. */
  step: Float64Array;
}

export interface LiveData {
  distance: Prefix;
  kcal: Prefix;
  /** Seconds the device counted. */
  counted: number;
}

function prefixOf(value: Float64Array | Int32Array, estimate: (i: number) => number, old: Uint8Array): Prefix {
  const n = value.length, gain = new Float64Array(n + 1), own = new Float64Array(n + 1), step = new Float64Array(n);
  let last = NaN;
  for (let i = 0; i < n; i++) {
    if (value[i] !== NONE) { if (last === last) step[i] = value[i] - last; last = value[i]; }
    gain[i + 1] = gain[i] + (i && !(old[i] && old[i - 1]) ? Math.max(0, estimate(i) - step[i]) : 0);
    own[i + 1] = own[i] + (old[i] ? step[i] : 0);
  }
  return { gain, own, step };
}

export function liveData(ride: Ride): LiveData {
  const s = ride.samples;
  return {
    distance: prefixOf(s.dist, distanceStep(s, ride.estimates), s.active),
    kcal: prefixOf(s.kcal, calorieStep(s, ride.estimates), s.active),
    counted: s.active.reduce((a, b) => a + b, 0),
  };
}

function climbChange(s: SlimSamples, on: Uint8Array): number {
  const up = climbSteps(s, on, 1), old = s.active;
  let change = 0, last = NaN;
  for (let i = 0; i < s.n; i++) {
    const known = s.ascent[i] !== NONE, step = known && last === last ? s.ascent[i] - last : 0;
    if (known) last = s.ascent[i];
    if (on[i] && i && on[i - 1]) { if (!(old[i] && old[i - 1])) change += Math.max(0, up(i) - step); }
    else if (old[i] && (!on[i] || (i > 0 && old[i - 1]))) change -= step;
  }
  return change;
}

/** Climbing needs a pass over all altitudes. With `ascent` given, that value is taken instead. */
export function liveTotals(ride: SlimRide, data: LiveData, stored: Totals, pauses: Pause[], ascent?: number): Totals {
  const s = ride.samples, old = s.active, n = s.n;
  let seconds = 0, cm = 0, kcal = 0;
  const running = (a: number, b: number) => {
    if (b <= a) return;
    seconds += b - a;
    for (const [p, add] of [[data.distance, (x: number) => (cm += x)], [data.kcal, (x: number) => (kcal += x)]] as const) {
      add(p.gain[b] - p.gain[a + 1]);
      if (a > 0 && old[a] && old[a - 1]) add(-p.step[a]);
    }
  };
  const standing = (a: number, b: number) => {
    cm -= data.distance.own[b] - data.distance.own[a];
    kcal -= data.kcal.own[b] - data.kcal.own[a];
  };
  let at = 0;
  for (const p of pauses) {
    const a = indexAt(s.time, p.start), b = p.open ? n : indexAt(s.time, p.end);
    running(at, a);
    standing(a, b);
    at = b;
  }
  running(at, n);

  const last = s.time[n - 1] + 1, endOf = (list: Pause[]) => list.find(p => p.open)?.start ?? last;
  return {
    distance: roundEven(stored.distance * 100 + cm) / 100,
    timer: stored.timer + seconds - data.counted,
    elapsed: stored.elapsed + (ride.recorded.some(p => p.open) ? endOf(pauses) - endOf(ride.recorded) : 0),
    kcal: roundEven(stored.kcal + kcal),
    ascent: ascent !== undefined ? ascent : ride.counters.ascent ? roundEven(stored.ascent + climbChange(s, activeUnder(s.time, pauses))) : stored.ascent,
  };
}
