/**
 * The pauses and totals as they are on screen. After an edit, the store holds the new values at
 * once, and the ones in this module move there in a short animation. Times are in seconds since the
 * start of the ride.
 */

import { effect, signal } from '@preact/signals';
import type { Totals } from '../core/ride';
import type { OpenRide } from '../engine/engine';
import { easeOut, mix, prefersReducedMotion } from './motion';
import { hover, repaint } from './painters';
import { animate } from './render-loop';
import { dragging, type EditablePause, pauses, type Range, ride, totals } from './store';
import { holdView, limits, setView } from './view';

export interface ShownPause extends Range {
  id: string;
  /** The ride was ended during this pause. */
  open: boolean;
  opacity: number;
}

/** Every change replaces this list with a new one. */
export let shownPauses: ShownPause[] = [];
export const shownTotals = signal<Totals | null>(null);

/** Whether the timeline and the map fill the page. */
export const wide = signal(false);

// --- the animation after an edit -----------------------------------------------------------------

const USUAL_DURATION = 420;
let nextDuration = USUAL_DURATION;
let stopAnimation = () => {};

/** Sets how many milliseconds the animation of the next edit takes. */
export function setNextDuration(milliseconds: number) {
  nextDuration = milliseconds;
}

let shownRide: OpenRide | null = null;

effect(() => {
  const openRide = ride.value;
  const list = pauses.value;
  const newTotals = totals.value;
  if (!openRide || !newTotals) {
    shownRide = null;
  } else if (openRide === shownRide) {
    showEdit(toShownPauses(openRide, list), newTotals);
  } else {
    shownRide = openRide;
    showRide(toShownPauses(openRide, list), newTotals);
  }
});

function toShownPauses({ t0 }: OpenRide, list: EditablePause[]): ShownPause[] {
  return list.map(({ id, start, end, open }) => ({
    id,
    from: start - t0,
    to: end - t0,
    open,
    opacity: 1,
  }));
}

function showRide(list: ShownPause[], newTotals: Totals) {
  stopAnimation();
  holdView();
  hover.second = null;
  shownPauses = list;
  shownTotals.value = newTotals;
  const { from, to } = limits();
  setView(from, to);
}

function showEdit(list: ShownPause[], newTotals: Totals) {
  stopAnimation();
  const show = (pausesNow: ShownPause[], totalsNow: Totals) => {
    shownPauses = pausesNow;
    shownTotals.value = totalsNow;
    repaint();
  };

  const oldTotals = shownTotals.peek();
  if (dragging.peek() || prefersReducedMotion() || !oldTotals) {
    show(list, newTotals);
    return;
  }

  const duration = nextDuration;
  nextDuration = USUAL_DURATION;
  const changes = findChanges(shownPauses, list);
  let startTime: number | null = null;
  stopAnimation = animate(now => {
    startTime ??= now;
    const progress = Math.min(1, (now - startTime) / duration);
    if (progress === 1) {
      show(list, newTotals);
      return false;
    }
    const share = easeOut(progress);
    show(
      changes.map(({ before, after }) => mixPauses(before, after, share)),
      mixTotals(oldTotals, newTotals, share),
    );
    return true;
  });
}

/** Finds out how every pause changes from one list to the other. */
function findChanges(oldList: ShownPause[], newList: ShownPause[]) {
  const ids = new Set([...oldList, ...newList].map(pause => pause.id));
  return [...ids].map(id => {
    const before = oldList.find(pause => pause.id === id);
    const after = newList.find(pause => pause.id === id);
    return {
      before: before ?? { ...after!, opacity: 0 },
      // A pause that was removed shrinks towards its start.
      after: after ?? { ...before!, to: before!.from, opacity: 0 },
    };
  });
}

function mixPauses(before: ShownPause, after: ShownPause, share: number): ShownPause {
  return {
    id: after.id,
    open: after.open,
    from: mix(before.from, after.from, share),
    to: mix(before.to, after.to, share),
    opacity: mix(before.opacity, after.opacity, share),
  };
}

function mixTotals(before: Totals, after: Totals, share: number): Totals {
  const mixRounded = (key: keyof Totals) => Math.round(mix(before[key], after[key], share));
  return {
    distance: mix(before.distance, after.distance, share),
    timer: mixRounded('timer'),
    elapsed: mixRounded('elapsed'),
    calories: mixRounded('calories'),
    ascent: mixRounded('ascent'),
  };
}

// --- what lies between the pauses ----------------------------------------------------------------

let ranges: { pauses: ShownPause[]; riding: Range[]; restored: Range[] } | null = null;

/** The parts of the ride between the pauses on screen. */
export function ridingRanges(): Range[] {
  return calculateRanges().riding;
}

/** The parts that were paused in the recording and are not any more. */
export function restoredRanges(): Range[] {
  return calculateRanges().restored;
}

/** Only calculates something if the pauses have changed since the last call. */
function calculateRanges() {
  if (ranges?.pauses === shownPauses) return ranges;
  const openRide = ride.peek();
  const { t0, length } = openRide ?? { t0: 0, length: 0 };
  const recorded = openRide?.ride.recorded ?? [];
  const visible = shownPauses.filter(pause => pause.opacity > 0.5).sort((a, b) => a.from - b.from);
  ranges = {
    pauses: shownPauses,
    riding: withoutPauses({ from: 0, to: length }, visible),
    restored: recorded.flatMap(({ start, end }) =>
      withoutPauses({ from: start - t0, to: end - t0 }, visible),
    ),
  };
  return ranges;
}

/** Returns the parts of a range that are outside of all pauses. The pauses have to be sorted. */
function withoutPauses({ from, to }: Range, sorted: ShownPause[]): Range[] {
  const parts: Range[] = [];
  let next = from;
  for (const pause of sorted) {
    if (pause.to <= next) continue;
    if (pause.from >= to) break;
    if (pause.from > next) parts.push({ from: next, to: pause.from });
    next = pause.to;
  }
  if (next < to) parts.push({ from: next, to });
  return parts;
}
