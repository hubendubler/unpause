/**
 * The running totals inside the samples: distance, calories, ascent, descent.
 *
 * The device stops them during a pause. For a new list of pauses this works out by how much each
 * second's step changes: a restored second gets an estimated step, a newly paused one loses its step,
 * and all other seconds keep the device's own.
 */

import type { Estimates } from './ride';
import { NONE, type Samples } from './samples';

export type Step = (i: number) => number;

const EARTH = 6371008.8;

function metresBetween(s: Samples, i: number, j: number): number {
  if (s.lat[i] === NONE || s.lat[j] === NONE || s.lon[i] === NONE || s.lon[j] === NONE) return 0;
  const k = Math.PI / 2 ** 31, a = s.lat[i] * k, b = s.lat[j] * k;
  const h = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(((s.lon[j] - s.lon[i]) * k) / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.sqrt(h));
}

/** cm in second i */
export const distanceStep = (s: Samples, e: Estimates): Step => i =>
  s.speed[i] !== NONE ? (s.speed[i] / 10) * e.wheel : metresBetween(s, i - 1, i) * 100;

export const calorieStep = (s: Samples, e: Estimates): Step => i =>
  e.joules && s.power[i] !== NONE ? (s.power[i] * e.kcal) / e.joules : e.seconds ? e.kcal / e.seconds : 0;

/** Climb (sign 1) or descent (sign -1) from altitude, counted once it exceeds one metre. */
export function climbSteps(s: Pick<Samples, 'n' | 'alt'>, on: Uint8Array, sign: 1 | -1): Step {
  const out = new Float64Array(s.n);
  let ref = NaN;
  for (let i = 0; i < s.n; i++) {
    if (!on[i] || s.alt[i] === NONE) continue;
    const alt = (sign * s.alt[i]) / 5;
    if (!(alt >= ref)) ref = alt;
    else if (alt - ref >= 1) { out[i] = alt - ref; ref = alt; }
  }
  return i => out[i];
}

export interface Shift {
  /** The change of each second's step. */
  change: Float64Array;
  /** What each stored value moves by, in whole units. */
  shift: Float64Array;
}

export function shiftCounter(value: Float64Array | Int32Array, estimate: Step, old: Uint8Array, on: Uint8Array): Shift {
  const n = value.length, change = new Float64Array(n), shift = new Float64Array(n);
  let last = NaN, total = 0;
  for (let i = 0; i < n; i++) {
    const known = value[i] !== NONE, step = known && last === last ? value[i] - last : 0;
    if (known) last = value[i];
    const wasOn = i > 0 && old[i - 1] === 1, isOn = i > 0 && on[i - 1] === 1;
    if (on[i] && isOn && !(old[i] && wasOn)) change[i] = Math.max(0, estimate(i) - step); // restored: count it in full
    else if (on[i] && !old[i]) { /* first second after a shortened pause */ }
    else if (!on[i] && old[i]) change[i] = -step;           // newly paused
    else if (on[i] && wasOn && !isOn) change[i] = -step;    // first second after a new pause
    else total = roundEven(total);                          // keep the device's own steps exact
    total += change[i];
    shift[i] = roundEven(total);
  }
  return { change, shift };
}

/** Rounds halves to the even neighbour, as the reference implementation does. */
export function roundEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

export const sum = (a: Float64Array, from: number, to: number) => {
  let x = 0;
  for (let i = from; i < to; i++) x += a[i];
  return x;
};
