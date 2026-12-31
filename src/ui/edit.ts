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
  type Piece,
  problem,
  ride,
  selected,
  toPieces,
} from './store';

const history = new History(pauses);
export const { canUndo, canRedo } = history;

/** Shows a ride. */
export function show(openRide: OpenRide, initialPauses: Piece[]) {
  batch(() => {
    ride.value = openRide;
    pauses.value = initialPauses;
    history.clear();
    problem.value = null;
    pickAt(null);
  });
}

/** Replaces the pauses. Undo leads back to `previous`. */
export function commit(next: Piece[], previous = pauses.value) {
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

/** Moves an end of a pause by a few seconds. Several of these moves in quick succession are undone together. */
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

// --- editing single pauses -------------------------------------------------------------------------------------------

export function remove(id: string) {
  commit(pauses.value.filter(pause => pause.id !== id));
}

/** Adds pauses and returns the one that contains the first of them. */
export function add(...stops: Stop[]): Piece {
  const added = stops.map(stop => createPiece(newId(), stop, MIN_STOP));
  commit(added.reduce(insert, pauses.value));
  return pauses.value.find(pause => pause.start <= added[0].start && pause.end >= added[0].end)!;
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

/** Returns the list with one end of a pause moved. Other pauses that it reaches become a part of it. */
export function moveEdge(list: Piece[], id: string, edge: 'start' | 'end', time: number): Piece[] {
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

  const isReached = (item: Piece) =>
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

/** Returns the list with a new pause between two times, and the pause that covers them in this list. */
export function withNew(
  list: Piece[],
  id: string,
  a: number,
  b: number,
): [list: Piece[], covering: Piece] {
  const added = createPiece(id, { start: Math.min(a, b), end: Math.max(a, b) }, 1);
  const next = insert(list, added);
  return [next, next.find(pause => pause.start <= added.start && pause.end >= added.end)!];
}

let lastId = 0;
export const newId = () => `new${++lastId}`;

/** The ride cannot end with a closed pause, so there has to be at least a second after it. */
export function latestEnd(list = pauses.value): number {
  const { t0, length } = ride.value!;
  const endOfRide = list.find(pause => pause.open)?.start ?? t0 + length;
  return endOfRide - 1;
}

/** Creates a pause of at least `minLength` seconds. If most of it lies in a recorded pause, it counts as a part of that. */
function createPiece(id: string, stop: Stop, minLength: number): Piece {
  const {
    t0,
    ride: { recorded },
  } = ride.value!;
  const latest = latestEnd();
  const start = Math.round(Math.max(t0, Math.min(stop.start, latest - minLength)));
  const end = Math.round(Math.max(start + minLength, Math.min(stop.end, latest)));
  const overlap = (pause: Pause) => Math.min(pause.end, end) - Math.max(pause.start, start);
  const src = recorded.findIndex(pause => overlap(pause) > (end - start) / 2);
  return { id, src, start, end, open: false, manual: true, endManual: true };
}

// --- replacing recorded pauses ---------------------------------------------------------------------------------------

/** Sets a recorded pause to one of the states that the page offers for it. */
export function choose({ src, recorded, suggested, movements }: Group, state: Group['state']) {
  if (state === 'recorded') replaceSource(src, [recorded]);
  else if (state === 'counted') replaceSource(src, shortenPause(recorded, movements));
  else replaceSource(src, suggested);
  selected.value = pauses.value.find(pause => pause.src === src)?.id ?? null;
}

/** Counts movement as riding, even though it did not look like that. */
export function include(src: number, movement: Movement) {
  const pieces = pauses.value.filter(pause => pause.src === src);
  const shortened = pieces.flatMap((pause): Pause[] => {
    if (movement.end <= pause.start || movement.start >= pause.end) return [pause];
    const start = Math.max(movement.start, pause.start);
    const end = Math.min(movement.end, pause.end);
    return shortenPause(pause, [{ ...movement, start, end }]);
  });
  replaceSource(src, shortened);
}

/** Replaces everything that comes from one recorded pause. */
function replaceSource(src: number, replacement: Pause[]) {
  const rest = pauses.value.filter(pause => pause.src !== src);
  commit(mergeTouching([...rest, ...toPieces(replacement, src)]));
}

// --- lists of pauses -------------------------------------------------------------------------------------------------

const sortByStart = (list: Piece[]) => list.sort((a, b) => a.start - b.start);

/** Adds a pause to a list. The pauses that it touches are merged with it, all others stay as they are. */
function insert(list: Piece[], added: Piece): Piece[] {
  const isTouched = (pause: Piece) => pause.end >= added.start && pause.start <= added.end;
  const touched = list.filter(isTouched);
  const rest = list.filter(pause => !isTouched(pause));
  return sortByStart([...rest, ...mergeTouching([...touched, added])]);
}

/** Merges pauses that touch or overlap. The result keeps the id of a recorded pause if there is one among them. */
function mergeTouching(list: Piece[]): Piece[] {
  const merged: Piece[] = [];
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
    if (previous.src < 0 && pause.src >= 0) {
      previous.src = pause.src;
      previous.id = pause.id;
    }
  }
  return merged;
}
