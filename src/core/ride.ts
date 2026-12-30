/** A ride as recorded: its samples, pauses and what the device knew about distance and calories. */

import { ACTIVITY, DEVICE_INFO, EVENT, FIELD_DESCRIPTION, FILE_ID, FitFile, FIT_EPOCH, SESSION, TIMESTAMP } from './codec';
import { findMovement, findStops, hasPedalData, type Movement, type Pause, shorten, type Stop } from './pauses';
import { type CounterFields, indexAt, NONE, readSamples, type Samples } from './samples';

const WAHOO = 32; // manufacturer number

export interface Found {
  /** Index of the recorded pause. */
  pause: number;
  movement: Movement;
}

export interface Ride {
  samples: Samples;
  counters: CounterFields;
  /** Pauses as the device wrote them. */
  recorded: Pause[];
  /** What each recorded pause should have been. Unchanged pauses hold a copy of themselves. */
  suggested: Pause[][];
  /** All movement inside pauses, including the doubtful kind. */
  found: Found[];
  /** Stops of five minutes or more, paused or not. */
  stops: Stop[];
  estimates: Estimates;
  /** Seconds to add to UTC for the rider's local time. */
  utcOffset: number;
  device: string;
  /** Whether a Wahoo wrote the file. Others leave out what happens during a pause. */
  wahoo: boolean;
  /** Whether the file holds any paused seconds. */
  keepsPaused: boolean;
}

/** How to fill in seconds in which the device did not count, learnt from the seconds in which it did. */
export interface Estimates {
  /** Device distance per speed × time. */
  wheel: number;
  /** Calories, joules at the pedals and seconds while the device counted. */
  kcal: number;
  joules: number;
  seconds: number;
}

function learnEstimates(s: Samples): Estimates {
  const ratios: number[] = [];
  let distance = 0, bySpeed = 0, block = 0, burned = 0, joules = 0, spent = 0;
  const close = () => {
    if (bySpeed / 10 > 12000) ratios.push(distance / (bySpeed / 10)); // at least 120 m in the minute
    distance = bySpeed = block = 0;
  };
  for (let i = 1; i < s.n; i++) {
    if (!s.active[i] || !s.active[i - 1] || s.dist[i] === NONE || s.dist[i - 1] === NONE) continue;
    distance += s.dist[i] - s.dist[i - 1];
    bySpeed += s.speed[i] === NONE ? 0 : s.speed[i];
    if (++block === 60) close();
    if (s.kcal[i] !== NONE && s.kcal[i - 1] !== NONE) {
      burned++;
      joules += s.power[i] === NONE ? 0 : s.power[i];
      spent += s.kcal[i] - s.kcal[i - 1];
    }
  }
  if (block) close();
  ratios.sort((a, b) => a - b);
  return {
    wheel: ratios.length ? ratios[ratios.length >> 1] : 1,
    kcal: spent, joules, seconds: burned,
  };
}

/** Reads the pauses from the timer's stop and start events. */
function readPauses(file: FitFile, s: Samples): Pause[] {
  const pauses: Pause[] = [], lastTime = s.time[s.n - 1];
  let stop: { t: number; manual: boolean } | null = null;
  for (const i of file.find(EVENT)) {
    const m = file.message(i);
    if (m.get(0) !== 0) continue; // timer events only
    const kind = m.get(1), t = m.get(TIMESTAMP)!, manual = m.get(3) !== 1;
    if (kind === 0) {
      if (stop) pauses.push({ start: stop.t, end: t, open: false, manual: stop.manual, endManual: manual });
      stop = null;
    } else if (!stop && (kind === 1 || kind === 4 || kind === 8 || kind === 9)) stop = { t, manual };
  }
  // A stop after the last sample is just the end of the ride.
  if (stop && stop.t <= lastTime) pauses.push({ start: stop.t, end: lastTime + 1, open: true, manual: stop.manual, endManual: false });

  const on = activeUnder(s.time, pauses);
  if (!s.active.includes(0) || on.every((v, i) => v === s.active[i])) return pauses;
  // Events and samples disagree. The samples decide; the events only say who pressed pause.
  const out: Pause[] = [];
  for (let i = 0; i < s.n; i++) {
    if (s.active[i]) continue;
    let j = i;
    while (j < s.n && !s.active[j]) j++;
    const near = pauses.find(p => Math.abs(p.start - s.time[i]) <= 2);
    out.push({ start: s.time[i], end: j < s.n ? s.time[j] : lastTime + 1, open: j === s.n, manual: near?.manual ?? false, endManual: near?.endManual ?? false });
    i = j;
  }
  return out;
}

export function readRide(file: FitFile): Ride {
  const counters: CounterFields = { ascent: null, descent: null };
  for (const i of file.find(FIELD_DESCRIPTION)) {
    const m = file.message(i), name = m.text(3);
    if ((name === 'ascent' || name === 'descent') && !counters[name]) counters[name] = [m.get(0)!, m.get(1)!];
  }
  const wahoo = file.find(FILE_ID).map(i => file.message(i).get(1))[0] === WAHOO;
  const samples = readSamples(file, counters, wahoo);
  const recorded = readPauses(file, samples);
  const estimates = learnEstimates(samples);
  const pedals = hasPedalData(samples);

  const found: Found[] = [];
  const suggested = recorded.map((p, pause) => {
    const movements = findMovement(samples, p, estimates.wheel, pedals);
    for (const movement of movements) found.push({ pause, movement });
    const rides = movements.filter(m => !m.doubt);
    return rides.length ? shorten(p, rides) : [{ ...p }];
  });

  const activity = file.find(ACTIVITY).map(i => file.message(i))[0];
  const local = activity?.get(5), utc = activity?.get(TIMESTAMP);
  let device = '';
  for (const i of file.find(DEVICE_INFO)) {
    const m = file.message(i);
    if (m.get(0) === 0 && (device = m.text(27))) break;
  }
  return {
    samples, counters, recorded, suggested, found, estimates,
    stops: findStops(samples),
    utcOffset: local && utc ? local - utc : 0,
    device: device || (wahoo ? 'Wahoo' : ''),
    wahoo,
    keepsPaused: samples.active.includes(0),
  };
}

/** Marks which seconds count under a list of pauses. */
export function activeUnder(time: Float64Array, pauses: Pause[]): Uint8Array {
  const on = new Uint8Array(time.length).fill(1);
  for (const p of pauses) on.fill(0, indexAt(time, p.start), p.open ? time.length : indexAt(time, p.end));
  return on;
}

export interface Totals {
  /** m */
  distance: number;
  /** s */
  timer: number;
  /** s */
  elapsed: number;
  kcal: number;
  ascent: number;
}

export function storedTotals(file: FitFile): Totals {
  const sum: Totals = { distance: 0, timer: 0, elapsed: 0, kcal: 0, ascent: 0 };
  for (const i of file.find(SESSION)) {
    const m = file.message(i);
    sum.distance += (m.get(9) ?? 0) / 100;
    sum.timer += (m.get(8) ?? 0) / 1000;
    sum.elapsed += (m.get(7) ?? 0) / 1000;
    sum.kcal += m.get(11) ?? 0;
    sum.ascent += m.get(22) ?? 0;
  }
  return sum;
}

export const toUnix = (fit: number) => fit + FIT_EPOCH;
