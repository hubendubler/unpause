/** All ways to change the pauses. Every edit creates a new list and leaves the old one as it is. */

import { batch } from '@preact/signals';
import { MIN_STOP, type Movement, type Pause, shortenPause, type Stop } from '../core/pauses';
import type { OpenRide } from '../engine/engine';
import { History } from './history';
import {
  type Group,
  haveSameTimes,
  pauses,
  pickAt,
  type EditablePause,
  problem,
  ride,
  selected,
  toEditable,
} from './store';

const history = new History(pauses);
export const { canUndo, canRedo } = history;

/** Shows a ride. */
export function show(openRide: OpenRide, initialPauses: EditablePause[]) {
  batch(() => {
    ride.value = openRide;
    pauses.value = initialPauses;
    history.clear();
    problem.value = null;
    pickAt(null);
  });
}

/** Replaces the pauses. Undo leads back to `previous`. */
export function commit(next: EditablePause[], previous = pauses.value) {
  if (haveSameTimes(next, previous)) {
    pauses.value = next;
    return;
  }
  batch(() => {
    history.commit(next, previous);
    const isSelectionGone = !next.some(pause => pause.id === selected.value);
    if (isSelectionGone) selected.value = null;
  });
}

export function undo() {
  lastNudge = null;
  history.undo();
}

export function redo() {
  history.redo();
}

/** The end that was moved last with `nudge`, and when. */
let lastNudge: { key: string; time: number } | null = null;

/**
 * Moves an end of a pause by a few seconds. Several of these moves in quick succession are undone
 * together.
 */
export function nudge(id: string, edge: 'start' | 'end', time: number) {
  const next = moveEdge(pauses.value, id, edge, time);
  if (haveSameTimes(next, pauses.value)) return;

  const key = id + edge;
  const now = performance.now();
  const continuesLast = lastNudge?.key === key && now - lastNudge.time < 1200 && canUndo.value;
  if (continuesLast) pauses.value = next;
  else commit(next);
  lastNudge = { key, time: now };
}

// --- editing single pauses -----------------------------------------------------------------------

export function remove(id: string) {
  commit(pauses.value.filter(pause => pause.id !== id));
}

/** Adds pauses and returns the one that contains the first of them. */
export function add(...stops: Stop[]): EditablePause {
  const added = stops.map(stop => createPause(newId(), stop, MIN_STOP));
  commit(added.reduce(insert, pauses.value));
  return findAround(pauses.value, added[0]);
}

/** Ends the pauses during a stop, so that the timer runs through it again. */
export function release(stop: Stop) {
  const released = pauses.value.flatMap(pause => {
    if (pause.end <= stop.start || pause.start >= stop.end) return [pause];
    const before = { ...pause, end: Math.min(pause.end, stop.start), open: false };
    const after = { ...pause, start: Math.max(pause.start, stop.end) };
    const remaining = [before, after].filter(part => part.end - part.start >= MIN_STOP);
    return remaining.map((part, i) => (i ? { ...part, id: `${pause.id}+` } : part));
  });
  commit(mergeTouching(released));
}

/**
 * Returns the list with one end of a pause moved. Other pauses that it reaches become a part of it.
 */
export function moveEdge(
  list: EditablePause[],
  id: string,
  edge: 'start' | 'end',
  time: number,
): EditablePause[] {
  const pause = list.find(item => item.id === id);
  if (!pause) return list;

  const { t0, minEnd } = ride.value!;
  const moved = { ...pause };
  if (edge === 'start') {
    const earliest = pause.open ? minEnd : t0;
    moved.start = Math.round(Math.max(earliest, Math.min(time, pause.end - 1)));
  } else if (!pause.open) {
    moved.end = Math.round(Math.min(latestEnd(list), Math.max(time, pause.start + 1)));
  }

  const isReached = (item: EditablePause) =>
    item.end >= moved.start && item.start <= moved.end && item.open === moved.open;
  const others = list.filter(item => item !== pause);
  const reached = others.filter(isReached);
  const rest = others.filter(item => !reached.includes(item));
  for (const { start, end } of reached) {
    moved.start = Math.min(moved.start, start);
    moved.end = Math.max(moved.end, end);
  }
  return sortByStart([...rest, moved]);
}

/**
 * Returns the list with a new pause between two times. If the new pause touches others, it is
 * merged with them, so the returned pause can be longer.
 */
export function withNewPause(
  before: EditablePause[],
  id: string,
  a: number,
  b: number,
): { list: EditablePause[]; pause: EditablePause } {
  const added = createPause(id, { start: Math.min(a, b), end: Math.max(a, b) }, 1);
  const list = insert(before, added);
  return { list, pause: findAround(list, added) };
}

/** Finds the pause that contains a stop. */
function findAround(list: EditablePause[], { start, end }: Stop): EditablePause {
  return list.find(pause => pause.start <= start && pause.end >= end)!;
}

let lastId = 0;
export const newId = () => `new${++lastId}`;

/** The ride cannot end with a closed pause, so there has to be at least a second after it. */
export function latestEnd(list = pauses.value): number {
  const { t0, length } = ride.value!;
  const endOfRide = list.find(pause => pause.open)?.start ?? t0 + length;
  return endOfRide - 1;
}

/**
 * Creates a pause of at least `minLength` seconds. If most of it lies in a recorded pause, it
 * counts as a part of that.
 */
function createPause(id: string, stop: Stop, minLength: number): EditablePause {
  const {
    t0,
    ride: { recorded },
  } = ride.value!;
  const latest = latestEnd();
  const start = Math.round(Math.max(t0, Math.min(stop.start, latest - minLength)));
  const end = Math.round(Math.max(start + minLength, Math.min(stop.end, latest)));
  const overlap = (pause: Pause) => Math.min(pause.end, end) - Math.max(pause.start, start);
  const source = recorded.findIndex(pause => overlap(pause) > (end - start) / 2);
  return { id, source, start, end, open: false, manual: true, endManual: true };
}

// --- replacing recorded pauses -------------------------------------------------------------------

/** Sets a recorded pause to one of the states that the page offers for it. */
export function choose({ source, recorded, suggested, movements }: Group, state: Group['state']) {
  if (state === 'recorded') replaceSource(source, [recorded]);
  else if (state === 'counted') replaceSource(source, shortenPause(recorded, movements));
  else replaceSource(source, suggested);
  selected.value = pauses.value.find(pause => pause.source === source)?.id ?? null;
}

/** Counts movement as riding, even though it did not look like that. */
export function include(source: number, movement: Movement) {
  const current = pauses.value.filter(pause => pause.source === source);
  const shortened = current.flatMap((pause): Pause[] => {
    if (movement.end <= pause.start || movement.start >= pause.end) return [pause];
    const start = Math.max(movement.start, pause.start);
    const end = Math.min(movement.end, pause.end);
    return shortenPause(pause, [{ ...movement, start, end }]);
  });
  replaceSource(source, shortened);
}

/** Replaces everything that comes from one recorded pause. */
function replaceSource(source: number, replacement: Pause[]) {
  const rest = pauses.value.filter(pause => pause.source !== source);
  commit(mergeTouching([...rest, ...toEditable(replacement, source)]));
}

// --- lists of pauses -----------------------------------------------------------------------------

const sortByStart = (list: EditablePause[]) => list.sort((a, b) => a.start - b.start);

/**
 * Adds a pause to a list. The pauses that it touches are merged with it, all others stay as they
 * are.
 */
function insert(list: EditablePause[], added: EditablePause): EditablePause[] {
  const isTouched = (pause: EditablePause) => pause.end >= added.start && pause.start <= added.end;
  const touched = list.filter(isTouched);
  const rest = list.filter(pause => !isTouched(pause));
  return sortByStart([...rest, ...mergeTouching([...touched, added])]);
}

/**
 * Merges pauses that touch or overlap. The result keeps the id of a recorded pause if there is one
 * among them.
 */
function mergeTouching(list: EditablePause[]): EditablePause[] {
  const merged: EditablePause[] = [];
  const sorted = [...list].sort((a, b) => a.start - b.start || b.end - a.end);
  for (const pause of sorted) {
    const previous = merged.at(-1);
    if (!previous || pause.start > previous.end) {
      merged.push({ ...pause });
      continue;
    }
    if (pause.end > previous.end || pause.open) {
      previous.end = Math.max(previous.end, pause.end);
      previous.open ||= pause.open;
      previous.endManual = pause.endManual;
    }
    if (previous.source < 0 && pause.source >= 0) {
      previous.source = pause.source;
      previous.id = pause.id;
    }
  }
  return merged;
}
