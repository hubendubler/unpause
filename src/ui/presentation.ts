/** Shows what the repair of an opened ride has changed, step by step. */

import { batch } from '@preact/signals';
import type { OpenRide } from '../engine/engine';
import { show } from './edit';
import { prefersReducedMotion } from './motion';
import { animate } from './render-loop';
import { setNextDuration, wide } from './stage';
import { lead, mainGroups, pauses, pausesAsRecorded, pausesAsSuggested, selected } from './store';
import { showAround } from './view';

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
export function present(openRide: OpenRide) {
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
