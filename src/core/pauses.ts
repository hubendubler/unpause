/** Pauses, and the search for riding inside them. */

import { MISSING, sampleIndexAt, type Samples } from './samples';

/**
 * The timer stands still from `start` up to, but not including, `end`. Both are seconds since the
 * FIT epoch.
 */
export interface Pause {
  start: number;
  end: number;
  /** The ride was ended while it was paused, so the pause lasts until the end of the file. */
  open: boolean;
  /** Whether the rider stopped the timer. Otherwise it was auto-pause. */
  manual: boolean;
  /** The same for starting the timer again. */
  endManual: boolean;
}

/** Why movement is probably not riding. */
export type Doubt = 'walking' | 'no-pedalling';

/** Movement during a pause. */
export interface Movement {
  start: number;
  end: number;
  metres: number;
  /** Short stops during the movement. */
  stops: [start: number, end: number][];
  doubt: Doubt | null;
}

export interface Stop {
  start: number;
  end: number;
}

// These thresholds were checked with real rides from a Wahoo, from short trips in town to several
// days in the mountains.

/**
 * Movement starts at the higher speed and ends at the lower one, so that small changes do not split
 * it. In mm/s.
 */
const START_SPEED = 1000;
const STOP_SPEED = 500;
/** Shorter stops count as part of the ride. In seconds. */
export const MIN_STOP = 3;
/** A stop that is long enough to be suggested as a pause. In seconds. */
export const LONG_STOP = 300;

/** Shorter movement is just the bike being moved around. */
const MIN_RIDE_SECONDS = 20;
const MIN_RIDE_METRES = 50;
/**
 * Movement without pedalling has to be longer than this, unless it lasts until the timer was
 * started.
 */
const MIN_COASTING_METRES = 250;
/** Movements with a shorter break in between belong to one ride. In seconds. */
const SAME_RIDE_GAP = 30;

/** Standing still for this long, at places this close together, is one stop. */
const STANDSTILL_SECONDS = 20;
const SAME_PLACE_METRES = 60;

/** Share of the samples with cadence or power from which movement counts as pedalling. */
const PEDALLING_SHARE = 0.1;
/** Slower movement without pedalling is probably somebody pushing the bike. In m/s. */
const WALKING_SPEED = 2;
/** A slope that explains movement without pedalling. */
const DOWNHILL_SLOPE = 0.02;
/** Indoors the recorded position drifts: it covers much distance in a small area. */
const DRIFT_AREA_METRES = 250;
const DRIFT_SHARE = 0.65;

const METRES_PER_SEMICIRCLE = (6371008.8 * Math.PI) / 2 ** 31;
const RADIANS_PER_SEMICIRCLE = Math.PI / 2 ** 31;

const speedOf = (samples: Samples, i: number) =>
  samples.speed[i] === MISSING ? 0 : samples.speed[i];
const hasPosition = (samples: Samples, i: number) =>
  samples.latitude[i] !== MISSING && samples.longitude[i] !== MISSING;
const isPedalling = (samples: Samples, i: number) => samples.cadence[i] > 0 || samples.power[i] > 0;
const isMoving = (samples: Samples, i: number) =>
  samples.speed[i] >= STOP_SPEED || isPedalling(samples, i);

export function hasPedalData(samples: Samples): boolean {
  let active = 0;
  let pedalling = 0;
  for (let i = 0; i < samples.count; i++) {
    if (!samples.active[i]) continue;
    active++;
    if (isPedalling(samples, i)) pedalling++;
  }
  return pedalling > PEDALLING_SHARE * active;
}

/**
 * Finds riding inside a pause. `wheelFactor` turns speed × time into the distance that the device
 * would have counted.
 */
export function findMovement(
  samples: Samples,
  pause: Pause,
  wheelFactor: number,
  hasPedals: boolean,
): Movement[] {
  let from = sampleIndexAt(samples.time, pause.start);
  let to = pause.open ? samples.count : sampleIndexAt(samples.time, pause.end);
  while (from < to && samples.active[from]) from++;
  while (to > from && samples.active[to - 1]) to--;
  if (from === to) return [];

  const runs = findRuns(samples, from, to);
  const movements = groupRuns(samples, runs, to).map(group => {
    const solid = trimToSolidRuns(samples, group, to);
    return solid.length ? describeMovement(samples, solid, to, wheelFactor, hasPedals) : null;
  });
  return movements.filter(movement => movement !== null);
}

/** Samples from index `from` up to, but not including, `to`. */
interface Range {
  from: number;
  to: number;
}

/** Finds the stretches in which the bike moves without stopping. */
function findRuns(samples: Samples, from: number, to: number): Range[] {
  const runs: Range[] = [];
  let start = -1;
  for (let i = from; i <= to; i++) {
    const speed = i < to ? speedOf(samples, i) : 0;
    if (start < 0 && speed >= START_SPEED) {
      start = i;
    } else if (start >= 0 && speed < STOP_SPEED) {
      const previous = runs.at(-1);
      const isShortStop =
        previous && timeAt(samples, start, to) - timeAt(samples, previous.to, to) < MIN_STOP;
      if (isShortStop) previous.to = i;
      else runs.push({ from: start, to: i });
      start = -1;
    }
  }
  return runs;
}

/** Puts runs with only a short break in between into one group. */
function groupRuns(samples: Samples, runs: Range[], end: number): Range[][] {
  const groups: Range[][] = [];
  for (const run of runs) {
    const previous = groups.at(-1)?.at(-1);
    const isClose =
      previous &&
      timeAt(samples, run.from, end) - timeAt(samples, previous.to, end) < SAME_RIDE_GAP;
    if (isClose) groups.at(-1)!.push(run);
    else groups.push([run]);
  }
  return groups;
}

/**
 * Drops runs at the beginning and end that are too short for riding, or only a drifting position.
 */
function trimToSolidRuns(samples: Samples, runs: Range[], end: number): Range[] {
  const isSolid = ({ from, to }: Range) =>
    timeAt(samples, to, end) - samples.time[from] >= MIN_RIDE_SECONDS &&
    metresBySpeed(samples, from, to) >= MIN_RIDE_METRES &&
    !isDrift(samples, from, to);
  return runs.slice(runs.findIndex(isSolid), runs.findLastIndex(isSolid) + 1);
}

function describeMovement(
  samples: Samples,
  runs: Range[],
  end: number,
  wheelFactor: number,
  hasPedals: boolean,
): Movement | null {
  const { from } = runs[0];
  const { to } = runs.at(-1)!;
  const start = samples.time[from];
  const stop = timeAt(samples, to, end);
  const metres = metresBySpeed(samples, from, to) * wheelFactor;

  const doubt = findDoubt(samples, from, to, metres / (stop - start), metres, hasPedals);
  if (metres < MIN_COASTING_METRES && !isPedalled(samples, from, to)) {
    const lastsUntilStart = stop >= timeAt(samples, end, end) - 5;
    if (doubt || !lastsUntilStart) return null;
  }

  const stops = runs
    .slice(1)
    .map((run, i): [number, number] => [timeAt(samples, runs[i].to, end), samples.time[run.from]]);
  return { start, end: stop, metres, stops, doubt };
}

/**
 * Turning pedals mean riding at any speed. Without them, it takes speed, and a slope if the bike
 * records pedalling.
 */
function findDoubt(
  samples: Samples,
  from: number,
  to: number,
  speed: number,
  metres: number,
  hasPedals: boolean,
): Doubt | null {
  if (isPedalled(samples, from, to)) return null;
  if (speed < WALKING_SPEED) return 'walking';
  const isDownhill = descentBetween(samples, from, to) >= DOWNHILL_SLOPE * metres;
  return hasPedals && !isDownhill ? 'no-pedalling' : null;
}

/**
 * Time of sample `i`. If that is the end of the pause, it is the second after the last sample
 * before it.
 */
function timeAt(samples: Samples, i: number, end: number): number {
  return i < end ? samples.time[i] : samples.time[end - 1] + 1;
}

function metresBySpeed(samples: Samples, from: number, to: number): number {
  let metres = 0;
  for (let i = from; i < to; i++) metres += speedOf(samples, i) / 1000;
  return metres;
}

function isPedalled(samples: Samples, from: number, to: number): boolean {
  let pedalling = 0;
  for (let i = from; i < to; i++) {
    if (isPedalling(samples, i)) pedalling++;
  }
  return pedalling >= PEDALLING_SHARE * (to - from);
}

/** Whether only the recorded position moved and not the bike. */
function isDrift(samples: Samples, from: number, to: number): boolean {
  const area = areaDiagonal(samples, from, to);
  if (area === null || isPedalled(samples, from, to)) return false;
  return area < DRIFT_AREA_METRES && area < DRIFT_SHARE * metresBySpeed(samples, from, to);
}

/**
 * The diagonal of the area that the positions cover, in metres. Null if too few samples have a
 * position.
 */
function areaDiagonal(samples: Samples, from: number, to: number): number | null {
  const { latitude, longitude } = samples;
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  let positions = 0;
  for (let i = from; i < to; i++) {
    if (!hasPosition(samples, i)) continue;
    positions++;
    south = Math.min(south, latitude[i]);
    north = Math.max(north, latitude[i]);
    west = Math.min(west, longitude[i]);
    east = Math.max(east, longitude[i]);
  }
  if (positions < (to - from) / 2) return null;
  const width = (east - west) * Math.cos(((south + north) / 2) * RADIANS_PER_SEMICIRCLE);
  return METRES_PER_SEMICIRCLE * Math.hypot(north - south, width);
}

/** How far the altitude falls from the first to the last sample, in metres. */
function descentBetween({ altitude }: Samples, from: number, to: number): number {
  let first = from;
  let last = to - 1;
  while (first < to && altitude[first] === MISSING) first++;
  while (last >= first && altitude[last] === MISSING) last--;
  return first <= last ? (altitude[first] - altitude[last]) / 5 : 0;
}

/** Finds long stops, whether the timer was running or not. */
export function findStops(samples: Samples): Stop[] {
  const standstills = findStandstills(samples);
  const stops: Range[] = [];
  for (const standstill of standstills) {
    const previous = stops.at(-1);
    if (previous && belongsTo(samples, previous, standstill)) previous.to = standstill.to;
    else stops.push(standstill);
  }
  return stops
    .filter(({ from, to }) => isSamePlace(samples, from, to - 1))
    .map(({ from, to }) => ({ start: samples.time[from], end: samples.time[to - 1] + 1 }))
    .filter(stop => stop.end - stop.start >= LONG_STOP);
}

function findStandstills(samples: Samples): Range[] {
  const standstills: Range[] = [];
  let i = 0;
  while (i < samples.count) {
    if (isMoving(samples, i)) {
      i++;
      continue;
    }
    const from = i;
    while (i < samples.count && !isMoving(samples, i)) i++;
    const seconds = samples.time[i - 1] - samples.time[from];
    if (seconds >= STANDSTILL_SECONDS) standstills.push({ from, to: i });
  }
  return standstills;
}

/**
 * Whether a standstill continues a stop: at the same place and soon after, or with little movement
 * in between.
 */
function belongsTo(samples: Samples, stop: Range, standstill: Range): boolean {
  const isAtSamePlace =
    isSamePlace(samples, stop.from, standstill.from) &&
    isSamePlace(samples, stop.from, standstill.to - 1);
  if (!isAtSamePlace) return false;

  const gap = samples.time[standstill.from] - samples.time[stop.to - 1];
  if (gap < 3 * STANDSTILL_SECONDS) return true;
  const areaInBetween = areaDiagonal(samples, stop.to, standstill.from);
  return areaInBetween !== null && areaInBetween < DRIFT_AREA_METRES;
}

/**
 * Compares position and altitude. The altitude may drift by a few metres per hour, because it comes
 * from the air pressure.
 */
function isSamePlace(samples: Samples, i: number, j: number): boolean {
  const { altitude, time } = samples;
  if (altitude[i] !== MISSING && altitude[j] !== MISSING) {
    const tolerance = 8 + (time[j] - time[i]) / 400;
    if (Math.abs(altitude[i] - altitude[j]) / 5 > tolerance) return false;
  }
  if (samples.latitude[i] === MISSING || samples.latitude[j] === MISSING) return true;
  return distanceBetween(samples, i, j) < SAME_PLACE_METRES;
}

/** Distance between two samples in metres, for short distances. */
function distanceBetween({ latitude, longitude }: Samples, i: number, j: number): number {
  const width = (longitude[j] - longitude[i]) * Math.cos(latitude[i] * RADIANS_PER_SEMICIRCLE);
  return METRES_PER_SEMICIRCLE * Math.hypot(latitude[j] - latitude[i], width);
}

/**
 * Finds every standstill of at least `MIN_STOP` seconds in a list of speeds, one per second in m/s.
 * The results are positions in this list.
 */
export function standstills(speeds: ArrayLike<number>): Stop[] {
  const found: Stop[] = [];
  let start = -1;
  let lastSlow = 0;
  const close = (end: number) => {
    if (end - start >= MIN_STOP) found.push({ start, end });
    start = -1;
  };

  for (let i = 0; i < speeds.length; i++) {
    const speed = speeds[i] * 1000;
    if (speed < STOP_SPEED) {
      if (start < 0) start = i;
      lastSlow = i;
    } else if (start >= 0) {
      // A short slow movement does not end a standstill. A longer one does, and the standstill
      // ended where it began.
      const isWalkingOn = i - lastSlow > MIN_STOP;
      if (isWalkingOn) close(lastSlow + 1);
      else if (speed >= START_SPEED) close(i);
    }
  }
  if (start >= 0) close(lastSlow + 1);
  return found;
}

/** Cuts the riding out of a pause. What remains are the stops before, between and after it. */
export function shortenPause(pause: Pause, rides: Movement[]): Pause[] {
  if (!rides.length) return [{ ...pause }];

  const pauses: Pause[] = [];
  let start = pause.start;
  let manual = pause.manual;
  for (const ride of rides) {
    if (ride.start - start >= MIN_STOP) {
      pauses.push({ start, end: ride.start, open: false, manual, endManual: false });
    }
    for (const [stopStart, stopEnd] of ride.stops) {
      pauses.push({ start: stopStart, end: stopEnd, open: false, manual: false, endManual: false });
    }
    start = ride.end;
    manual = false;
  }
  if (pause.open || pause.end - start >= MIN_STOP) {
    pauses.push({ start, end: pause.end, open: pause.open, manual, endManual: pause.endManual });
  }
  return pauses;
}

/**
 * Sorts pauses and merges those that overlap.
 * Pauses that only touch are kept apart: they come from pressing the button twice within a second.
 */
export function mergeOverlapping(pauses: Pause[]): Pause[] {
  const merged: Pause[] = [];
  const sorted = [...pauses].sort((a, b) => a.start - b.start || b.end - a.end);
  for (const pause of sorted) {
    if (pause.end <= pause.start) continue;
    const previous = merged.at(-1);
    if (!previous || pause.start >= previous.end) {
      merged.push({ ...pause });
    } else if (pause.end > previous.end || pause.open) {
      previous.end = Math.max(previous.end, pause.end);
      previous.open ||= pause.open;
      previous.endManual = pause.endManual;
    }
  }
  return merged;
}
