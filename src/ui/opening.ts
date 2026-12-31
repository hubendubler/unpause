/** Reads files and switches between the start page and a ride. */

import { batch } from '@preact/signals';
import { FitError } from '../core/fit-file';
import { engine } from '../engine/client';
import type { OpenRide } from '../engine/engine';
import { show } from './edit';
import { prefersReducedMotion } from './motion';
import { animate } from './render-loop';
import { setNextDuration, wide } from './stage';
import {
  lead,
  mainGroups,
  opening,
  pauses,
  problem,
  pausesAsRecorded,
  ride,
  selected,
  pausesAsSuggested,
} from './store';
import { showAround } from './view';

export async function openFile(file: File) {
  const openRide = await read(file);
  if (openRide) changePage(() => present(openRide));
}

export async function openSample() {
  opening.value = 'sample';
  try {
    const openRide = await engine.openSample();
    changePage(() => present(openRide));
  } catch (error) {
    problem.value = { name: 'The sample ride', kind: 'unknown', detail: (error as Error).message };
  } finally {
    opening.value = null;
  }
}

/** Goes back to the start page. */
export function leave() {
  finishPresentation?.();
  wide.value = false;
  changePage(() => {
    ride.value = null;
    problem.value = null;
  });
}

let lastReadId = 0;

/** Returns null if the file cannot be used. The reason is then in `problem`. */
async function read(file: File): Promise<OpenRide | null> {
  const id = ++lastReadId;
  // If another file is opened in the meantime, this one is ignored.
  const isLast = () => id === lastReadId;
  // Most files are read so quickly that a message would only flicker.
  const showMessage = setTimeout(() => {
    if (isLast()) opening.value = file.name;
  }, 250);
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const openRide = await engine.open(file.name, bytes);
    if (!isLast()) return null;
    if (openRide.ride.isWahoo || openRide.ride.hasPausedSamples) return openRide;
    problem.value = { name: file.name, kind: 'other-device' };
  } catch (error) {
    const kind = error instanceof FitError ? error.problem : 'unknown';
    if (isLast()) problem.value = { name: file.name, kind, detail: (error as Error).message };
  } finally {
    clearTimeout(showMessage);
    if (isLast()) opening.value = null;
  }
  return null;
}

/** Switches between the start page and a ride, with an animation if the browser can do that. */
function changePage(change: () => void) {
  const changeAndScroll = () => {
    change();
    scrollTo(0, 0);
  };
  if (!document.startViewTransition || prefersReducedMotion()) {
    changeAndScroll();
    return;
  }
  document.startViewTransition(async () => {
    changeAndScroll();
    await new Promise(resolve => setTimeout(resolve)); // until Preact has rendered the page
  });
}

/** Set while the presentation runs. Skips the rest of it. */
let finishPresentation: (() => void) | null = null;

/**
 * Ends the presentation because the rider has touched something. The view stays where it is, and
 * the result is shown at once.
 */
export function interrupt() {
  finishPresentation?.();
}

/** Shows the ride as it was recorded, moves to the forgotten pause and then animates its repair. */
function present(openRide: OpenRide) {
  finishPresentation?.();
  wide.value = false;

  const repaired = pausesAsSuggested(openRide);
  const isAnimated = !prefersReducedMotion();
  const source = batch(() => {
    show(openRide, repaired);
    const found = lead.value === 'ridden' ? mainGroups.value[0]?.source : undefined;
    if (found !== undefined && isAnimated) show(openRide, pausesAsRecorded(openRide));
    return found;
  });
  if (source === undefined) return;

  const { start, end } = openRide.ride.recorded[source];
  const focusPause = (duration: number) =>
    showAround(start - openRide.t0, end - openRide.t0, duration);
  const selectPause = () => {
    selected.value = pauses.value.find(pause => pause.source === source)?.id ?? null;
  };
  if (!isAnimated) {
    focusPause(0);
    selectPause();
    return;
  }

  let cancelNextStep = after(900, () => {
    focusPause(1100);
    cancelNextStep = after(1250, () => {
      setNextDuration(1300);
      pauses.value = repaired;
      cancelNextStep = after(1300, () => {
        finishPresentation = null;
        selectPause();
      });
    });
  });
  finishPresentation = () => {
    finishPresentation = null;
    cancelNextStep();
    setNextDuration(200);
    pauses.value = repaired;
    selectPause();
  };
}

/**
 * Like setTimeout, but it does not run while the page is in the background. Returns a function that
 * cancels it.
 */
function after(milliseconds: number, run: () => void): () => void {
  let start: number | null = null;
  return animate(now => {
    start ??= now;
    if (now - start < milliseconds) return true;
    run();
    return false;
  });
}
