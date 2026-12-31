/**
 * Everything that is drawn on a canvas and has to be painted again when the ride or the view
 * changes.
 */

import { invalidate, type Painter } from './render-loop';

const painters = new Set<Painter>();

/** Returns a function that removes the painter again. */
export function addPainter(painter: Painter): () => void {
  painters.add(painter);
  invalidate(painter);
  return () => painters.delete(painter);
}

/**
 * Changes with every call of `repaint`. Cached layers compare it to find out whether they are
 * outdated.
 */
export let version = 0;

export function repaint() {
  version++;
  painters.forEach(invalidate);
}

/** The second of the ride under the pointer. */
export const hover: { second: number | null } = { second: null };

/**
 * Moves the mark for the pointer. The mark is drawn over the cached layers, so these do not become
 * outdated.
 */
export function setHover(second: number | null) {
  hover.second = second;
  painters.forEach(invalidate);
}
