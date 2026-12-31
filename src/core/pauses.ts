/** Pauses, and the search for riding inside them. */

import { indexAt, NONE, type Samples } from './samples';

/** The timer stands still from `start` up to, not including, `end` (FIT seconds). */
export interface Pause {
  start: number;
  end: number;
  /** The ride was ended while still paused: this pause runs to the end of the file. */
  open: boolean;
  /** Who stopped and who started the timer: the rider or auto-pause. */
  manual: boolean;
  endManual: boolean;
}

export type Doubt = 'walking' | 'no-pedalling';

/** Movement found inside a pause. */
export interface Movement {
  start: number;
  end: number;
  metres: number;
  /** Short standstills inside the movement. */
  stops: [start: number, end: number][];
  /** Why this might not be riding. Doubtful movement is shown but not suggested. */
  doubt: Doubt | null;
}

// Thresholds, checked against real Wahoo rides, from short trips in town to several days in the mountains.
const V_ON = 1000, V_OFF = 500;             // mm/s: start and stop of movement
export const MIN_STOP = 3;                  // s: shorter standstills stay part of the ride
const MIN_RIDE_S = 20, MIN_RIDE_M = 50;     // anything smaller is moving the bike
export const LONG_STOP = 300;               // s: a stop worth pausing
const STILL = 20, SAME_PLACE = 60;          // s, m: standstills this long and this close belong to one stop
const SAME_RIDE_GAP = 30;                   // s: runs closer together belong to one ride
const PEDALLING = 0.1;                      // share of seconds with cadence or power
const WALKING = 2;                          // m/s on average, without pedalling: probably pushing the bike
const DOWNHILL = 0.02;                      // average slope that explains moving without pedalling
const DRIFT_AREA = 250, DRIFT_SHARE = 0.65; // indoors the position wanders: much distance, small area
const WORTH_ASKING = 250;                   // m: less without pedalling is moving the bike, unless it runs up to the resume

const pedalling = (s: Samples, i: number) => s.cadence[i] > 0 || s.power[i] > 0;

export function hasPedalData(s: Samples): boolean {
  let riding = 0, pedals = 0;
  for (let i = 0; i < s.n; i++) if (s.active[i]) { riding++; if (pedalling(s, i)) pedals++; }
  return pedals > PEDALLING * riding;
}

/** How far apart the positions in [i, j) lie: the diagonal of the area they cover, in metres. Null without positions. */
function spread(s: Samples, i: number, j: number): number | null {
  let south = Infinity, north = -Infinity, west = Infinity, east = -Infinity, fixes = 0;
  for (let k = i; k < j; k++) {
    if (s.lat[k] === NONE || s.lon[k] === NONE) continue;
    fixes++;
    south = Math.min(south, s.lat[k]); north = Math.max(north, s.lat[k]);
    west = Math.min(west, s.lon[k]); east = Math.max(east, s.lon[k]);
  }
  if (fixes < (j - i) / 2) return null;
  const unit = Math.PI / 2 ** 31;
  return 6371008.8 * unit * Math.hypot(north - south, (east - west) * Math.cos(((south + north) / 2) * unit));
}

/** Drop in altitude over [i, j), in metres. */
function drop(s: Samples, i: number, j: number): number {
  while (i < j && s.alt[i] === NONE) i++;
  while (j > i && s.alt[j - 1] === NONE) j--;
  return i < j ? (s.alt[i] - s.alt[j - 1]) / 5 : 0;
}

/** Riding inside a pause. `wheel` corrects speed × time to what the device itself counts as distance. */
export function findMovement(s: Samples, p: Pause, wheel: number, pedalData: boolean): Movement[] {
  let a = indexAt(s.time, p.start), b = p.open ? s.n : indexAt(s.time, p.end);
  while (a < b && s.active[a]) a++;
  while (b > a && s.active[b - 1]) b--;
  return a < b ? movements(s, a, b, wheel, pedalData) : [];
}

export interface Stop {
  start: number;
  end: number;
}

/** Longer stops, whether the timer ran or not. A stop stays in its place; slowly pushing the bike uphill does not. */
export function findStops(s: Samples): Stop[] {
  const stops: [number, number][] = [];
  for (let i = 0; i < s.n; i++) {
    if (moving(s, i)) continue;
    let j = i + 1;
    while (j < s.n && !moving(s, j)) j++;
    if (s.time[j - 1] - s.time[i] >= STILL) {
      const last = stops[stops.length - 1];
      if (last && samePlace(s, last[0], i) && samePlace(s, last[0], j - 1)
        && (s.time[i] - s.time[last[1] - 1] < 3 * STILL || (spread(s, last[1], i) ?? Infinity) < DRIFT_AREA)) last[1] = j;
      else stops.push([i, j]);
    }
    i = j;
  }
  return stops.filter(([i, j]) => samePlace(s, i, j - 1)).map(([i, j]) => ({ start: s.time[i], end: s.time[j - 1] + 1 })).filter(q => q.end - q.start >= LONG_STOP);
}

/**
 * Every standstill in speeds taken once a second, in m/s. Start and end are places in `speed`.
 * As above, riding off takes more speed than coming to rest, and a brief wobble does not end a standstill.
 */
export function standstills(speed: ArrayLike<number>): Stop[] {
  const out: Stop[] = [];
  let start = -1, last = 0;
  const close = (end: number) => { if (end - start >= MIN_STOP) out.push({ start, end }); start = -1; };
  for (let i = 0; i < speed.length; i++) {
    const v = speed[i] * 1000;
    if (v < V_OFF) { if (start < 0) start = i; last = i; }
    else if (start >= 0 && (v >= V_ON || i - last > MIN_STOP)) close(i - last > MIN_STOP ? last + 1 : i);
  }
  if (start >= 0) close(last + 1);
  return out;
}

/** Same position and altitude, give or take. Air pressure alone can shift the altitude by several metres an hour. */
function samePlace(s: Samples, i: number, j: number): boolean {
  if (s.alt[i] !== NONE && s.alt[j] !== NONE && Math.abs(s.alt[i] - s.alt[j]) / 5 > 8 + (s.time[j] - s.time[i]) / 400) return false;
  return s.lat[i] === NONE || s.lat[j] === NONE || ends(s, i, j) < SAME_PLACE;
}

const moving = (s: Samples, i: number) => s.speed[i] >= V_OFF || pedalling(s, i);

/** Distance between two samples in metres. */
function ends(s: Samples, i: number, j: number): number {
  const unit = Math.PI / 2 ** 31;
  return 6371008.8 * unit * Math.hypot(s.lat[j] - s.lat[i], (s.lon[j] - s.lon[i]) * Math.cos(s.lat[i] * unit));
}

function movements(s: Samples, a: number, b: number, wheel: number, pedalData: boolean): Movement[] {
  const time = (i: number) => (i < b ? s.time[i] : s.time[b - 1] + 1);
  const speed = (i: number) => (s.speed[i] === NONE ? 0 : s.speed[i]);
  const metres = (i: number, j: number) => { let sum = 0; for (; i < j; i++) sum += speed(i) / 1000; return sum; };

  const pedalled = (i: number, j: number) => { let n = 0; for (let k = i; k < j; k++) if (pedalling(s, k)) n++; return n >= PEDALLING * (j - i); };
  /** The position wandered about while the bike stood still. */
  const drift = (i: number, j: number) => {
    const area = spread(s, i, j);
    return area !== null && area < DRIFT_AREA && area < DRIFT_SHARE * metres(i, j) && !pedalled(i, j);
  };

  const runs: [number, number][] = [];
  let start = -1;
  for (let i = a; i <= b; i++) {
    const v = i < b ? speed(i) : 0;
    if (start < 0 && v >= V_ON) start = i;
    else if (start >= 0 && v < V_OFF) {
      const last = runs[runs.length - 1];
      if (last && time(start) - time(last[1]) < MIN_STOP) last[1] = i; else runs.push([start, i]);
      start = -1;
    }
  }

  const found: Movement[] = [];
  for (let g = 0; g < runs.length;) {
    let h = g + 1;
    while (h < runs.length && time(runs[h][0]) - time(runs[h - 1][1]) < SAME_RIDE_GAP) h++;
    const solid = ([i, j]: [number, number]) => time(j) - time(i) >= MIN_RIDE_S && metres(i, j) >= MIN_RIDE_M && !drift(i, j);
    let first = g, last = h - 1;
    while (first < h && !solid(runs[first])) first++;
    while (last >= first && !solid(runs[last])) last--;
    g = h;
    if (first > last) continue;
    const i = runs[first][0], j = runs[last][1], t0 = time(i), t1 = time(j), dist = metres(i, j) * wheel;
    let doubt: Doubt | null = null;
    // Turning pedals mean riding, however slow. Without them, it takes speed and a slope or a way that leads on.
    if (!pedalled(i, j)) {
      if (dist / (t1 - t0) < WALKING) doubt = 'walking';
      else if (pedalData && drop(s, i, j) < DOWNHILL * dist) doubt = 'no-pedalling';
      if (dist < WORTH_ASKING && (doubt || t1 < time(b) - 5)) continue;
    }
    const stops: [number, number][] = [];
    for (let k = first; k < last; k++) stops.push([time(runs[k][1]), time(runs[k + 1][0])]);
    found.push({ start: t0, end: t1, metres: dist, stops, doubt });
  }
  return found;
}

/** What a pause should have been, given the riding inside it. */
export function shorten(p: Pause, rides: Movement[]): Pause[] {
  const out: Pause[] = [];
  let at = p.start, manual = p.manual;
  for (const r of rides) {
    if (r.start - at >= MIN_STOP) out.push({ start: at, end: r.start, open: false, manual, endManual: false });
    for (const [a, b] of r.stops) out.push({ start: a, end: b, open: false, manual: false, endManual: false });
    at = r.end;
    manual = false;
  }
  if (p.open || p.end - at >= MIN_STOP) out.push({ start: at, end: p.end, open: p.open, manual, endManual: p.endManual });
  return out;
}

/**
 * Sorts pauses and joins those that overlap, so that the timer always stops before it starts again.
 * Pauses that merely touch come from pressing twice within a second; they are joined only if asked to.
 */
export function joined<P extends Pause>(pauses: P[], touching = true): P[] {
  const out: P[] = [];
  for (const p of [...pauses].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (p.end <= p.start) continue;
    const last = out[out.length - 1];
    if (!last || p.start > last.end || (p.start === last.end && !touching)) out.push({ ...p });
    else if (p.end > last.end || p.open) { last.end = Math.max(last.end, p.end); last.open ||= p.open; last.endManual = p.endManual; }
  }
  return out;
}
