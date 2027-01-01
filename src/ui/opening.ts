/** Reads files and switches between the start page and a ride. */

import { FitError } from '../core/fit-file';
import { engine } from '../engine/client';
import type { OpenRide } from '../engine/engine';
import { prefersReducedMotion } from './motion';
import { interrupt, present } from './presentation';
import { wide } from './stage';
import { opening, problem, ride } from './store';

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
  interrupt();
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
