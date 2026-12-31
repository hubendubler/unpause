/**
 * The state of the page: the open ride, its pauses, and everything that is calculated from them.
 */

import { batch, computed, signal } from '@preact/signals';
import type { FitProblem } from '../core/fit-file';
import {
  LONG_STOP,
  type Movement,
  type Pause,
  shortenPause,
  standstills,
  type Stop,
} from '../core/pauses';
import type { Totals } from '../core/ride';
import type { OpenRide } from '../engine/engine';
import { liveTotals, restoredDistance } from '../engine/live';

/** A part of the ride, in seconds since its start. */
export interface Range {
  from: number;
  to: number;
}

/**
 * A pause that the rider can edit. Its times are in FIT seconds, like those of all pauses in the
 * core.
 */
export interface EditablePause extends Pause {
  id: string;
  /** Index of the recorded pause that it comes from, or -1 if the rider has added it. */
  source: number;
}

export type Problem = FitProblem | 'other-device' | 'unknown';

export const ride = signal<OpenRide | null>(null);
/**
 * The pauses as the rider wants them. The lists in this signal are never changed, only replaced.
 */
export const pauses = signal<EditablePause[]>([]);
/** The id of the selected pause. */
export const selected = signal<string | null>(null);
/**
 * Set if something was selected on the timeline or the map. It then gets a card of its own, because
 * its row in the lists may be out of sight. `stop` is set if it is a long stop that was not paused
 * at that time.
 */
export const picked = signal<{ stop: Stop | null } | null>(null);
/** While this is true, dragging over the timeline adds a pause instead of moving the view. */
export const adding = signal(false);
/** True while a pause is being dragged. */
export const dragging = signal(false);
/** The name of the file that is being read. */
export const opening = signal<string | null>(null);
export const problem = signal<{ name: string; kind: Problem; detail?: string } | null>(null);

/** Selects a pause, a stop or nothing on the timeline or the map. */
export function pickAt(id: string | null, stop: Stop | null = null) {
  batch(() => {
    adding.value = false;
    selected.value = id;
    picked.value = id || stop ? { stop } : null;
  });
}

// --- totals --------------------------------------------------------------------------------------

/**
 * Rides with more seconds than this only update their climbing after a pause was dragged, because
 * it takes too long.
 */
const LONG_RIDE = 100_000;
let lastAscent: { ride: OpenRide; ascent: number } | null = null;

export const totals = computed<Totals | null>(() => {
  const openRide = ride.value;
  if (!openRide) return null;
  const skipsClimbing =
    dragging.value && openRide.length > LONG_RIDE && lastAscent?.ride === openRide;
  const result = liveTotals(openRide, pauses.value, skipsClimbing ? lastAscent!.ascent : undefined);
  lastAscent = { ride: openRide, ascent: result.ascent };
  return result;
});

export function haveSameTimes(a: Pause[], b: Pause[]): boolean {
  return (
    a.length === b.length &&
    a.every((pause, i) => pause.start === b[i].start && pause.end === b[i].end)
  );
}

/** Whether the pauses differ from the recording, so that there is something to save. */
export const changed = computed(
  () => ride.value !== null && !haveSameTimes(pauses.value, ride.value.ride.recorded),
);

// --- pauses with riding in them ------------------------------------------------------------------

/**
 * The pauses that a recorded pause is replaced by. The first one keeps its id, so that it stays the
 * same pause on screen.
 */
export function toEditable(list: Pause[], source: number): EditablePause[] {
  return list.map((pause, i) => ({ ...pause, source, id: i ? `${source}.${i}` : `${source}` }));
}
export const pausesAsRecorded = (openRide: OpenRide) =>
  openRide.ride.recorded.flatMap((pause, i) => toEditable([pause], i));
export const pausesAsSuggested = (openRide: OpenRide) =>
  openRide.ride.suggested.flatMap((list, i) => toEditable(list, i));

/** A recorded pause with movement in it. */
export interface Group {
  source: number;
  recorded: Pause;
  suggested: Pause[];
  /** The pauses that it consists of after the edits of the rider. */
  current: EditablePause[];
  movements: Movement[];
  /** Whether at least a part of the movement is certainly riding. */
  sure: boolean;
  /** Metres that the suggestion restores. */
  metres: number;
  state: 'recorded' | 'suggested' | 'counted' | 'custom';
}

export const forgotten = computed<Group[]>(() => {
  const openRide = ride.value;
  if (!openRide) return [];
  const withMovement = new Set(openRide.ride.found.map(({ pause }) => pause));
  return [...withMovement].map(source => createGroup(openRide, source));
});

function createGroup(openRide: OpenRide, source: number): Group {
  const recorded = openRide.ride.recorded[source];
  const suggested = openRide.ride.suggested[source];
  const movements = openRide.ride.found
    .filter(({ pause }) => pause === source)
    .map(({ movement }) => movement);
  const current = pauses.value.filter(pause => pause.source === source);
  const sure = movements.some(movement => !movement.doubt);

  let state: Group['state'] = 'custom';
  if (haveSameTimes(current, [recorded])) state = 'recorded';
  else if (sure && haveSameTimes(current, suggested)) state = 'suggested';
  else if (!sure && haveSameTimes(current, shortenPause(recorded, movements))) state = 'counted';
  return {
    source,
    recorded,
    suggested,
    current,
    movements,
    sure,
    metres: restoredMetres(openRide, recorded, suggested),
    state,
  };
}

/** Metres that are restored if a recorded pause is replaced by others. */
function restoredMetres(openRide: OpenRide, recorded: Pause, replacement: Pause[]): number {
  let metres = 0;
  let from = recorded.start;
  for (const pause of replacement) {
    if (pause.start > from) metres += restoredDistance(openRide, from, pause.start);
    from = Math.max(from, pause.end);
  }
  if (from < recorded.end) metres += restoredDistance(openRide, from, recorded.end);
  return metres;
}

// --- stops ---------------------------------------------------------------------------------------

/**
 * Long stops, or parts of them, during which the timer was running. They stay the same while the
 * ride is edited.
 */
export const stops = computed<Stop[]>(() => {
  const openRide = ride.value;
  if (!openRide) return [];
  let unpaused: Stop[] = openRide.ride.stops;
  for (const pause of openRide.ride.suggested.flat()) {
    unpaused = unpaused.flatMap(stop => cutOut(stop, pause));
  }

  const lastSecond = openRide.t0 + openRide.length - 1;
  return unpaused
    .map(({ start, end }) => ({ start, end: Math.min(end, lastSecond) }))
    .filter(stop => stop.end - stop.start >= LONG_STOP);
});

/** What is left of a stop on both sides of a pause. */
function cutOut(stop: Stop, pause: Pause): Stop[] {
  if (pause.end <= stop.start || pause.start >= stop.end) return [stop];
  return [
    { start: stop.start, end: pause.start },
    { start: pause.end, end: stop.end },
  ];
}

/** The pause that covers a stop, give or take a minute. */
export function pauseOver(stop: Stop, list = pauses.value): EditablePause | undefined {
  return list.find(pause => pause.start <= stop.start + 60 && pause.end >= stop.end - 60);
}

/** Every standstill of the ride, even the short ones, in order. */
const allStandstills = computed<Range[]>(() => {
  const speeds = ride.value?.speed.levels[0];
  return speeds ? standstills(speeds).map(({ start, end }) => ({ from: start, to: end })) : [];
});

/** The standstills that are at most `reach` seconds away from a second of the ride. */
export function standstillsNear(second: number, reach: number): Range[] {
  const all = allStandstills.value;
  let low = 0;
  let high = all.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (all[middle].to < second - reach) low = middle + 1;
    else high = middle;
  }
  let end = low;
  while (end < all.length && all[end].from <= second + reach) end++;
  return all.slice(low, end);
}

// --- what the page shows first -------------------------------------------------------------------

/** The most important finding: riding during pauses, long stops without a pause, or neither. */
export const lead = computed<'ridden' | 'stops' | 'none'>(() => {
  const metres = forgotten.value.reduce((sum, group) => sum + group.metres, 0);
  const hasStops = stops.value.length > 0;
  if (metres >= 500 || (metres > 0 && !hasStops)) return 'ridden';
  return hasStops ? 'stops' : 'none';
});

/** The pauses that the page shows first. */
export const mainGroups = computed(() => {
  if (lead.value === 'stops') return [];
  if (lead.value === 'none') return forgotten.value;
  const isFew = forgotten.value.length < 3;
  return forgotten.value.filter(({ metres }) => metres >= 250 || (metres > 0 && isFew));
});
export const minorGroups = computed(() =>
  forgotten.value.filter(group => !mainGroups.value.includes(group)),
);

/** The pauses that are in none of the other lists. */
export const others = computed(() => {
  const inGroups = new Set(forgotten.value.map(({ source }) => source));
  const overStops = new Set(stops.value.map(stop => pauseOver(stop)));
  return pauses.value.filter(pause => !inGroups.has(pause.source) && !overStops.has(pause));
});

/** A pause, or a stop without one, as it is marked on the map. */
export interface Mark extends Range {
  /** The id of the pause, or null for a stop. */
  id: string | null;
  stop: Stop | null;
  kind: 'found' | 'pause' | 'stop';
  /** Where marks overlap, the one with the lowest rank is drawn. */
  rank: number;
}

export const marks = computed<Mark[]>(() => {
  const openRide = ride.value;
  if (!openRide) return [];
  const { t0 } = openRide;
  const pauseMarks = pauses.value.map((pause): Mark => {
    const rank = rankOf(pause);
    return {
      id: pause.id,
      stop: null,
      from: pause.start - t0,
      to: pause.end - t0,
      kind: rank <= 2 ? 'found' : 'pause',
      rank,
    };
  });
  const stopMarks = stops.value
    .filter(stop => !pauseOver(stop))
    .map((stop): Mark => ({
      id: null,
      stop,
      from: stop.start - t0,
      to: stop.end - t0,
      kind: 'stop',
      rank: 3,
    }));
  return [...pauseMarks, ...stopMarks];
});

function rankOf(pause: EditablePause): number {
  const isFirstOf = ({ source }: Group) => String(source) === pause.id;
  if (mainGroups.value.some(isFirstOf)) return 1;
  if (minorGroups.value.some(isFirstOf)) return 2;
  const isAddedByRider = pause.source < 0;
  return isAddedByRider ? 3 : 4;
}
