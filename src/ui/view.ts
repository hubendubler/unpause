/**
 * The part of the ride that the timeline shows, and how it moves. Times are in seconds since the
 * start of the ride.
 */

import { signal } from '@preact/signals';
import { clamp, easeInOut, flight, mix, prefersReducedMotion } from './motion';
import { repaint } from './painters';
import { animate } from './render-loop';
import { type Range, ride } from './store';

export const view: Range = { from: 0, to: 1 };

/** Whether the timeline shows less than the whole ride. */
export const zoomed = signal(false);

/** The timeline always shows at least this many seconds. */
export const MIN_SPAN = 20;

/** The largest possible view: the whole ride with a little space on both sides. */
export function limits(): Range {
  const openRide = ride.value;
  if (!openRide) return { from: 0, to: 1 };
  const space = Math.max(4, openRide.length * 0.012);
  return { from: -space, to: openRide.length + space };
}

export function setView(from: number, to: number) {
  const next = fitIntoLimits(from, to);
  view.from = next.from;
  view.to = next.to;
  const { from: first, to: last } = limits();
  const isZoomed = next.span < (last - first) * 0.98;
  if (isZoomed !== zoomed.peek()) zoomed.value = isZoomed;
  repaint();
}

/** Changes a range as little as possible, so that it is a view that the timeline can show. */
function fitIntoLimits(from: number, to: number): Range & { span: number } {
  const { from: first, to: last } = limits();
  const span = clampSpan(to - from);
  const start = clamp((from + to) / 2 - span / 2, first, last - span);
  return { from: start, to: start + span, span };
}

function clampSpan(span: number): number {
  const { from: first, to: last } = limits();
  return clamp(span, Math.min(MIN_SPAN, last - first), last - first);
}

// --- animated movements --------------------------------------------------------------------------

let stopMovement = () => {};

/** Stops a movement of the view. */
export function holdView() {
  stopMovement();
  stopMovement = () => {};
}

/**
 * Moves smoothly to another part of the ride. If it is far away, the view zooms out on the way
 * there.
 */
export function glide(from: number, to: number, milliseconds?: number) {
  holdView();
  const target = fitIntoLimits(from, to);
  if (prefersReducedMotion()) {
    setView(target.from, target.to);
    return;
  }

  const startCentre = (view.from + view.to) / 2;
  const targetCentre = (target.from + target.to) / 2;
  const trip = flight(view.to - view.from, target.span, targetCentre - startCentre);
  const duration = milliseconds ?? clamp(260 + trip.length * 110, 300, 1200);
  let startTime: number | null = null;
  stopMovement = animate(now => {
    startTime ??= now;
    const progress = Math.min(1, (now - startTime) / duration);
    if (progress === 1) {
      setView(target.from, target.to);
      return false;
    }
    const [place, span] = trip.at(easeInOut(progress));
    const centre = mix(startCentre, targetCentre, place);
    setView(centre - span / 2, centre + span / 2);
    return true;
  });
}

/** Shows a pause with some riding on both sides. */
export function showAround(from: number, to: number, milliseconds?: number) {
  const space = Math.max(45, (to - from) * 0.28);
  glide(from - space, to + space, milliseconds);
}

export function showAll() {
  const { from, to } = limits();
  glide(from, to);
}

/**
 * Multiplies the length of the view. The place at `share` of its width, from 0 to 1, stays where it
 * is.
 */
export function zoom(factor: number, share = 0.5) {
  const span = view.to - view.from;
  const fixed = view.from + span * share;
  const nextSpan = span * factor;
  glide(fixed - nextSpan * share, fixed + nextSpan * (1 - share), 260);
}

/** Where the view is moving to because the wheel was turned. */
let wheelTarget: Range | null = null;

/** Like `zoom`, but for the wheel: several small steps in a row become one smooth movement. */
export function wheelZoom(factor: number, share: number) {
  const { from: first, to: last } = limits();
  const { from, to } = wheelTarget ?? view;
  const fixed = view.from + (view.to - view.from) * share;
  const span = clampSpan((to - from) * factor);
  const start = clamp(fixed - span * share, first, last - span);
  const target = { from: start, to: start + span };

  if (prefersReducedMotion()) {
    setView(target.from, target.to);
  } else if (wheelTarget) {
    wheelTarget = target;
  } else {
    holdView();
    wheelTarget = target;
    followWheelTarget();
  }
}

function followWheelTarget() {
  let lastFrame: number | null = null;
  const stop = animate(now => {
    if (!wheelTarget) return false;
    const { from, to } = wheelTarget;
    const elapsed = lastFrame === null ? 16 : Math.min(50, now - lastFrame);
    lastFrame = now;
    const share = 1 - Math.exp(-elapsed / 55);
    setView(mix(view.from, from, share), mix(view.to, to, share));

    const distance = Math.abs(view.from - from) + Math.abs(view.to - to);
    if (distance > (to - from) * 0.001) return true;
    setView(from, to);
    wheelTarget = null;
    return false;
  });
  stopMovement = () => {
    stop();
    wheelTarget = null;
  };
}

/** Lets the view slow down after a swipe. The speed is in seconds of the ride per millisecond. */
export function coast(speed: number) {
  holdView();
  if (prefersReducedMotion()) return;
  let lastFrame: number | null = null;
  stopMovement = animate(now => {
    if (lastFrame !== null) {
      const elapsed = Math.min(40, now - lastFrame);
      const before = view.from;
      setView(view.from + speed * elapsed, view.to + speed * elapsed);
      const isAtLimit = view.from === before;
      if (isAtLimit) return false;
      speed *= 0.9965 ** elapsed;
    }
    lastFrame = now;
    return Math.abs(speed) > (view.to - view.from) * 0.00002;
  });
}
