/** Rewrites a ride so that exactly the given pauses are paused. */

import {
  ACTIVITY, EVENT, FitFile, HR_ZONE, type Inserted, LAP, Message, PAUSED_RECORD, POWER_ZONE, RECORD, SESSION, TIMESTAMP, type Value, write,
} from './codec';
import { calorieStep, climbSteps, distanceStep, roundEven, type Shift, shiftCounter, sum } from './counters';
import { joined, type Pause } from './pauses';
import { activeUnder, type Ride } from './ride';
import { DIST, indexAt, KCAL, NONE, type Samples } from './samples';

const START = 0, STOP = 1; // timer event types

interface Columns {
  speed: Int32Array; heart: Int32Array; cadence: Int32Array; power: Int32Array; alt: Int32Array; grade: Int32Array; temp: Int32Array;
}

/** Field numbers of the totals in lap and session messages. */
const LAP_FIELDS = {
  avgSpeed: 13, avgPower: 19, ascent: 21, descent: 22, np: 33, work: 41, hrZones: 57, powerZones: 60, tss: -1, intensity: -1,
  enhancedAvgSpeed: 110, enhancedMaxSpeed: 111,
  average: { heart: 15, cadence: 17, alt: 42, grade: 45, temp: 50 },
  highest: { speed: 14, heart: 16, cadence: 18, power: 20, alt: 43, temp: 51 },
  lowest: { heart: 63, alt: 62 },
};
const SESSION_FIELDS: typeof LAP_FIELDS = {
  avgSpeed: 14, avgPower: 20, ascent: 22, descent: 23, np: 34, work: 48, hrZones: 65, powerZones: 68, tss: 35, intensity: 36,
  enhancedAvgSpeed: 124, enhancedMaxSpeed: 125,
  average: { heart: 16, cadence: 18, alt: 49, grade: 52, temp: 57 },
  highest: { speed: 15, heart: 17, cadence: 19, power: 21, alt: 50, temp: 58 },
  lowest: { heart: 64, alt: 71 },
};
const START_TIME = 2, ELAPSED = 7, TIMER = 8, DISTANCE = 9, CALORIES = 11;

interface Stats {
  seconds: number;
  work: number;
  np: number;
  mean: Record<keyof Columns, number>;
  max: Record<keyof Columns, number>;
  min: Record<keyof Columns, number>;
  hrZones: number[];
  powerZones: number[];
}

/** Statistics over the seconds in [from, to) that are on. */
function statsOf(s: Samples, on: Uint8Array, from: number, to: number, hrTops: number[], powerTops: number[]): Stats {
  const cols: Columns = { speed: s.speed, heart: s.heart, cadence: s.cadence, power: s.power, alt: s.alt, grade: s.grade, temp: s.temp };
  const mean = {} as Stats['mean'], max = {} as Stats['max'], min = {} as Stats['min'];
  for (const key of Object.keys(cols) as (keyof Columns)[]) {
    const c = cols[key], skipZero = key === 'cadence';
    let n = 0, total = 0, hi = NaN, lo = NaN;
    for (let i = from; i < to; i++) {
      const v = c[i];
      if (!on[i] || v === NONE || (skipZero && v <= 0)) continue;
      n++; total += v;
      if (!(v <= hi)) hi = v;
      if (!(v >= lo)) lo = v;
    }
    mean[key] = n ? total / n : NaN; max[key] = hi; min[key] = lo;
  }
  const zones = (c: Int32Array, tops: number[]) => {
    const out = tops.map(() => 0);
    if (tops.length) for (let i = from; i < to; i++) {
      if (!on[i] || c[i] === NONE) continue;
      let z = 0;
      while (z < tops.length - 1 && c[i] > tops[z]) z++;
      out[z] += 1000;
    }
    return out;
  };
  // Normalized power: 30 s rolling average over the riding, stops cut out.
  const ring = new Float64Array(30);
  let seconds = 0, work = 0, window = 0, fourth = 0, blocks = 0;
  for (let i = from; i < to; i++) {
    if (!on[i]) continue;
    const p = s.power[i] === NONE ? 0 : s.power[i], slot = seconds % 30;
    window += p - (seconds >= 30 ? ring[slot] : 0);
    ring[slot] = p;
    work += p;
    if (++seconds >= 30) { fourth += (window / 30) ** 4; blocks++; }
  }
  return {
    seconds, work, np: blocks ? (fourth / blocks) ** 0.25 : 0, mean, max, min,
    hrZones: zones(s.heart, hrTops), powerZones: zones(s.power, powerTops),
  };
}

export interface Repaired {
  bytes: Uint8Array;
  /** Seconds that count now but did not before, and the other way round. */
  restored: number;
  removed: number;
}

/** The start of the last pause if the ride ended in it. The device ends the ride there. */
const rideEnd = (pauses: Pause[], lastTime: number) => {
  const open = pauses.find(p => p.open);
  return open ? open.start : lastTime + 1;
};

export function repair(file: FitFile, ride: Ride, wanted: Pause[]): Repaired {
  const pauses = joined(wanted, false);
  const s = ride.samples, n = s.n, old = s.active, on = activeUnder(s.time, pauses), lastTime = s.time[n - 1];

  const shifts = {
    distance: shiftCounter(s.dist, distanceStep(s, ride.estimates), old, on),
    calories: shiftCounter(s.kcal, calorieStep(s, ride.estimates), old, on),
    ascent: shiftCounter(s.ascent, ride.counters.ascent ? climbSteps(s, on, 1) : () => 0, old, on),
    descent: shiftCounter(s.descent, ride.counters.descent ? climbSteps(s, on, -1) : () => 0, old, on),
  };

  // The ride ends where its last pause begins. Restoring riding from that pause moves the end.
  const wasOpen = ride.recorded.some(p => p.open);
  const oldEnd = rideEnd(ride.recorded, lastTime), newEnd = rideEnd(pauses, lastTime);
  const patched = new Map<number, Message>();
  const edit = (i: number) => {
    let m = patched.get(i);
    if (!m) patched.set(i, (m = file.message(i)));
    return m;
  };
  const moved = wasOpen && newEnd !== oldEnd ? newEnd - oldEnd : 0;
  if (moved) moveEnd(file, edit, s.msg[n - 1], oldEnd, moved);

  const tops = (kind: number) => file.find(kind).map(i => file.message(i).get(1) ?? Infinity);
  const hrTops = tops(HR_ZONE), powerTops = tops(POWER_ZONE);
  for (const i of file.find(LAP, SESSION)) {
    const m = patched.get(i) ?? file.message(i);
    // Where the end moved, the window has to cover both the old and the new one.
    const until = Math.max(m.get(TIMESTAMP) ?? 0, file.message(i).get(TIMESTAMP) ?? 0);
    const from = indexAt(s.time, m.get(START_TIME) ?? 0), to = indexAt(s.time, until);
    let same = true;
    for (let k = from; k < to && same; k++) same = old[k] === on[k];
    if (same) continue;
    patched.set(i, m);
    updateTotals(m, m.definition.number === SESSION ? SESSION_FIELDS : LAP_FIELDS, shifts, from, to,
      statsOf(s, old, from, to, hrTops, powerTops), statsOf(s, on, from, to, hrTops, powerTops));
  }

  const { dropped, inserted } = moveTimerEvents(file, s, pauses, patched);

  const sampleOf = new Int32Array(file.count).fill(-1);
  for (let k = 0; k < n; k++) sampleOf[s.msg[k]] = k;
  const { ascent, descent } = ride.counters;
  const bytes = write(file, {
    dropped, patched, inserted,
    layout(i) {
      const d = file.defs[file.def[i]], k = sampleOf[i];
      return k < 0 || on[k] === old[k] ? d : file.renumbered(d, on[k] ? RECORD : PAUSED_RECORD);
    },
    patch(i, view, at) {
      const k = sampleOf[i];
      if (k < 0) return;
      const d = file.defs[file.def[i]];
      const add = (value: number, shift: number, num: number, dev = -1) => {
        const f = d.field(num, dev);
        if (!f || value === NONE || !shift) return;
        if (f.size === 4) view.setUint32(at + f.at, value + shift, d.little);
        else view.setUint16(at + f.at, value + shift, d.little);
      };
      add(s.dist[k], shifts.distance.shift[k], DIST);
      add(s.kcal[k], shifts.calories.shift[k], KCAL);
      if (ascent) add(s.ascent[k], shifts.ascent.shift[k], ascent[1], ascent[0]);
      if (descent) add(s.descent[k], shifts.descent.shift[k], descent[1], descent[0]);
    },
  });
  let restored = 0, removed = 0;
  for (let k = 0; k < n; k++) if (on[k] !== old[k]) on[k] ? restored++ : removed++;
  return { bytes, restored, removed };
}

/** Gives the closing messages of the file (last lap, session, activity, final stop) their new time. */
function moveEnd(file: FitFile, edit: (i: number) => Message, lastSample: number, oldEnd: number, by: number): void {
  let session: { elapsed: Value; timer: Value } | null = null;
  for (let i = lastSample + 1; i < file.count; i++) {
    if (file.isDef[i]) continue;
    const kind = file.defs[file.def[i]].number;
    if (kind !== LAP && kind !== SESSION && kind !== ACTIVITY && kind !== EVENT) continue;
    if (file.message(i).get(TIMESTAMP) !== oldEnd) continue;
    const m = edit(i);
    m.set(TIMESTAMP, oldEnd + by);
    if (kind === LAP || kind === SESSION) {
      if (kind === SESSION) session = { elapsed: m.get(ELAPSED), timer: m.get(TIMER) };
      if (m.get(ELAPSED) !== null) m.set(ELAPSED, m.get(ELAPSED)! + by * 1000);
    }
    if (kind === ACTIVITY) {
      if (m.get(5) !== null) m.set(5, m.get(5)! + by); // local time
      // Wahoo stores the elapsed time in the activity's timer field.
      if (m.get(0) !== null && m.get(0) === session?.elapsed) m.set(0, m.get(0)! + by * 1000);
    }
  }
}

/**
 * New total = stored total + (recomputed after - recomputed before).
 *
 * The device measures more often than once per second, so its totals cannot be recomputed from the samples.
 * Adding only the difference keeps them exact wherever nothing changed.
 */
function updateTotals(m: Message, f: typeof LAP_FIELDS, shifts: Record<'distance' | 'calories' | 'ascent' | 'descent', Shift>,
  from: number, to: number, before: Stats, after: Stats): void {
  const put = (num: number, value: number) => {
    if (num < 0 || value !== value || m.get(num) === null) return;
    const v = roundEven(value);
    if (v !== m.get(num)) m.set(num, v);
  };
  const stored = (num: number) => (num < 0 ? null : m.get(num));

  put(TIMER, stored(TIMER)! + 1000 * (after.seconds - before.seconds));
  for (const [num, shift] of [[DISTANCE, shifts.distance], [CALORIES, shifts.calories], [f.ascent, shifts.ascent], [f.descent, shifts.descent]] as const)
    if (stored(num) !== null) put(num, stored(num)! + sum(shift.change, from, to));
  const seconds = m.get(TIMER)! / 1000;
  if (stored(DISTANCE) !== null && seconds > 0) {
    put(f.avgSpeed, (m.get(DISTANCE)! * 10) / seconds);
    put(f.enhancedAvgSpeed, (m.get(DISTANCE)! * 10) / seconds);
  }
  const work = stored(f.work);
  if (work && before.work) {
    put(f.work, (work * after.work) / before.work);
    if (seconds > 0) put(f.avgPower, m.get(f.work)! / seconds);
  }
  const np = stored(f.np), tss = stored(f.tss), intensity = stored(f.intensity);
  if (np && before.np) {
    const now = np + after.np - before.np;
    put(f.np, now);
    if (intensity) put(f.intensity, (intensity * now) / np);
    if (tss) put(f.tss, (tss * (now / np) ** 2 * after.seconds) / before.seconds);
  }
  for (const [num, a, b] of [[f.hrZones, after.hrZones, before.hrZones], [f.powerZones, after.powerZones, before.powerZones]] as const) {
    const zones = m.list(num);
    if (zones && zones.length === a.length && zones.every(z => z !== null) && a.some((v, z) => v !== b[z]))
      m.setList(num, zones.map((v, z) => roundEven(Math.max(0, v! + a[z] - b[z]))));
  }
  for (const [key, num] of Object.entries(f.average) as [keyof Columns, number][]) {
    const now = stored(num);
    if (now !== null) put(num, now + after.mean[key] - before.mean[key]);
  }
  // The device sees more than one value per second, so its extremes can lie beyond the samples.
  const highest = (num: number, key: keyof Columns) => {
    const now = stored(num), a = after.max[key], b = before.max[key];
    if (now !== null && a === a && b === b) put(num, a >= b ? Math.max(now, a) : a);
  };
  for (const [key, num] of Object.entries(f.highest) as [keyof Columns, number][]) highest(num, key);
  highest(f.enhancedMaxSpeed, 'speed');
  for (const [key, num] of Object.entries(f.lowest) as [keyof Columns, number][]) {
    const now = stored(num), a = after.min[key], b = before.min[key];
    if (now !== null && a === a && b === b) put(num, a <= b ? Math.min(now, a) : a);
  }
}

/** Drops stop and start events that no longer mark a pause and adds the new ones. */
function moveTimerEvents(file: FitFile, s: Samples, pauses: Pause[], patched: Map<number, Message>) {
  const stops = new Map(pauses.map(p => [p.start, p])), starts = new Map(pauses.filter(p => !p.open).map(p => [p.end, p]));
  const dropped = new Set<number>(), inserted: Inserted[] = [];
  const timer = file.find(EVENT).filter(i => file.message(i).get(0) === 0);
  if (!timer.length) return { dropped, inserted };
  const plain = new Set(timer.map(i => file.message(i)).filter(m => m.get(1) === STOP).map(m => m.get(TIMESTAMP)));
  for (const i of timer.slice(1)) {
    const recorded = file.message(i), kind = recorded.get(1), t = (patched.get(i) ?? recorded).get(TIMESTAMP)!;
    if (kind === START) { if (!starts.delete(t)) dropped.add(i); }
    else if (kind === STOP) { if (!stops.delete(t) && t <= s.time[s.n - 1]) dropped.add(i); }
    else if (!plain.has(recorded.get(TIMESTAMP))) stops.delete(t); // a closing "stop all" stays, and marks the pause if nothing else does
  }
  const model = file.message(timer[0]);
  const add = (t: number, kind: number, manual: boolean) => {
    const m = new Message(model.definition, model.raw.slice(), -1), k = indexAt(s.time, t);
    m.set(TIMESTAMP, t);
    m.set(1, kind);
    m.set(3, manual ? 0 : 1);
    inserted.push({ before: k < s.n ? s.msg[k] : s.msg[s.n - 1] + 1, message: m });
  };
  // In order of time. Where one pause ends in the second the next one begins, the start comes first.
  const adding: [t: number, kind: number, manual: boolean][] = [];
  for (const [t, p] of starts) adding.push([t, START, p.endManual]);
  for (const [t, p] of stops) adding.push([t, STOP, p.manual]);
  for (const [t, kind, manual] of adding.sort((a, b) => a[0] - b[0] || a[1] - b[1])) add(t, kind, manual);
  return { dropped, inserted };
}
