/** Suggests a pause where the rider stood still while the timer was running. */

import { MIN_STOP } from '../../core/pauses';
import { latestEnd } from '../edit';
import { pauses, type Range, ride, standstillsNear, stops } from '../store';

/** A standstill has to be at least this wide on screen to be suggested, in pixels. */
const MIN_WIDTH = 5;

/**
 * Returns the standstill at a second of the ride, or the closest one that is at most `reach` pixels
 * away.
 */
export function suggestPause(second: number, reach: number, secondsPerPixel: number): Range | null {
  const openRide = ride.peek();
  const gap = openRide && findGap(second, openRide.t0);
  if (!gap) return null;

  const reachInSeconds = reach * secondsPerPixel;
  const { t0 } = openRide;
  const longStops = stops.peek().map(({ start, end }) => ({ from: start - t0, to: end - t0 }));
  const standstills = standstillsNear(second, reachInSeconds).filter(
    ({ from, to }) => to - from > MIN_WIDTH * secondsPerPixel,
  );
  // Long stops are marked on the timeline, so they are suggested even if they are narrow.
  const stop =
    closestRange(longStops, second, reachInSeconds) ??
    closestRange(standstills, second, reachInSeconds);
  if (!stop) return null;

  const from = Math.max(gap.from, stop.from);
  const to = Math.min(gap.to, stop.to);
  return to - from >= MIN_STOP ? { from, to } : null;
}

/** Returns the free time between two pauses, or null if there is a pause at this second. */
function findGap(second: number, t0: number): Range | null {
  let from = 0;
  let to = latestEnd() - t0;
  for (const { start, end } of pauses.peek()) {
    const pause = { from: start - t0, to: end - t0 };
    if (pause.to <= second) from = Math.max(from, pause.to);
    else if (pause.from > second) to = Math.min(to, pause.from);
    else return null;
  }
  return { from, to };
}

/**
 * Returns the range that contains a second, or the closest one that is less than `reach` seconds
 * away.
 */
export function closestRange<T extends Range>(
  ranges: T[],
  second: number,
  reach: number,
): T | undefined {
  const distance = ({ from, to }: T) => Math.max(from - second, second - to, 0);
  const distanceToCentre = ({ from, to }: T) => Math.abs(from + to - 2 * second);
  return ranges
    .filter(range => distance(range) < reach)
    .sort((a, b) => distance(a) - distance(b) || distanceToCentre(a) - distanceToCentre(b))[0];
}
