/** Adds a pause without drawing it, for the keyboard and for a tap on the timeline. */

import { add } from './edit';
import { clamp } from './motion';
import { ridingRanges } from './stage';
import { type EditablePause, type Range, ride } from './store';
import { view } from './view';

/**
 * Adds a pause close to a second of the ride. Its size depends on how much the timeline shows and
 * on the free space.
 */
export function addInView(second: number): EditablePause {
  const free = findFreeRange(second);
  const halfLength = Math.min(
    clamp((view.to - view.from) * 0.1, 5, 300),
    (free.to - free.from) * 0.4,
  );
  const space = halfLength * 1.2;
  const centre = ride.peek()!.t0 + clamp(second, free.from + space, free.to - space);
  return add({ start: centre - halfLength, end: centre + halfLength });
}

/** Finds the closest visible range between two pauses that is long enough for another one. */
function findFreeRange(second: number): Range {
  const distance = ({ from, to }: Range) => Math.max(from - second, second - to, 0);
  const free = ridingRanges()
    .map(({ from, to }) => ({ from: Math.max(from, view.from), to: Math.min(to, view.to) }))
    .filter(({ from, to }) => to - from > 12)
    .sort((a, b) => distance(a) - distance(b));
  return free[0] ?? { from: view.from, to: view.to };
}
